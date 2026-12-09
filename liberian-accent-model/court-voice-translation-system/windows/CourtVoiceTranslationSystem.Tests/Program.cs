// Checks the platform-independent core (runs on macOS, Linux and Windows):
//   dotnet run --project windows/CourtVoiceTranslationSystem.Tests -- [path/to/test.wav]
using System.Text;
using CourtVoiceTranslationSystem.Core;

int failures = 0;
void Check(string name, string expected, string actual)
{
    bool ok = expected == actual;
    if (!ok) failures++;
    Console.WriteLine($"{(ok ? "PASS" : "FAIL")}  {name}" + (ok ? "" : $"\n      expected: {expected}\n      actual:   {actual}"));
}

// Plays a sentence the way the recognizer produces it (each word appears in
// two steps, as if half-heard), then ends the phrase. Returns the typed text.
string Play(LiveCommitter c, string sentence, int pauseAfter = -1)
{
    var spacer = new TextSpacer();
    var typed = new StringBuilder();
    void Out(IEnumerable<OutputItem> items)
    {
        foreach (var it in items)
        {
            if (it.Kind == ItemKind.Key) { typed.Append($"[{it.Label}]"); spacer.AfterKey(it.Value); }
            else typed.Append(spacer.Prepare(it));
        }
    }
    c.Reset();
    var words = sentence.Split(' ');
    var heard = "";
    for (int i = 0; i < words.Length; i++)
    {
        foreach (var piece in new[] { words[i][..((words[i].Length + 1) / 2)], words[i] })
        {
            heard = string.Join(' ', words.Take(i).Append(piece));
            Out(c.Update(heard));
        }
        if (i == pauseAfter) Out(c.Update(heard, includeLast: true));
    }
    Out(c.Update(heard, final: true));
    return typed.ToString();
}

var corrections = new Dictionary<string, string> { ["pick in"] = "pikin", ["money rovia"] = "Monrovia", ["_comment"] = "ignored" };
var plain = new LiveCommitter(corrections);

Check("plain words", "please enter the room", Play(plain, "please enter the room"));
Check("standalone enter", "[ENTER]", Play(plain, "enter"));
Check("embedded new line (capital after Enter)", "the pikin went to Monrovia[ENTER]Is it raining?", Play(plain, "the pick in went to money rovia new line is it raining question mark"));
Check("period only at end", "we waited for a long.", Play(plain, "we waited for a long period"));
Check("period mid-sentence stays a word", "a period of time", Play(plain, "a period of time"));
Check("pause commits last word", "i went to monrovia yesterday", Play(plain, "i went to monrovia yesterday", pauseAfter: 2));
Check("corrections counted (comment ignored)", "2", plain.CorrectionCount.ToString());

// A fake punctuation model: capitalise the first word, comma after "hello", "?" at the end
string FakePunct(string t)
{
    var w = t.Split(' ');
    for (int i = 0; i < w.Length; i++) if (w[i] == "hello") w[i] += ",";
    w[0] = char.ToUpper(w[0][0]) + w[0][1..];
    w[^1] += "?";
    return string.Join(' ', w);
}
var punct = new LiveCommitter(corrections, FakePunct);
Check("punctuation trails by one word", "Hello, how are you?", Play(punct, "hello how are you"));
Check("no comma at phrase end", "Hello", Play(new LiveCommitter(null, t => FakePunct(t).TrimEnd('?') + ","), "hello"));

var spacer2 = new TextSpacer();
Check("spacer capitalises after full stop", "Hello. World",
    spacer2.Prepare(OutputItem.Text("Hello")) + spacer2.Prepare(OutputItem.Text(".")) + spacer2.Prepare(OutputItem.Text("world")));

// Real speech engine on a WAV file, fed in 128 ms chunks like the microphone
var models = Path.GetFullPath(Path.Combine(AppContext.BaseDirectory, "../../../../../models"));
var wav = args.Length > 0 ? args[0] : null;
if (wav != null && Directory.Exists(Path.Combine(models, "asr")))
{
    var samples = ReadWav16kMono(wav);
    using var engine = new SpeechEngine(Path.Combine(models, "asr"), Path.Combine(models, "punct"),
        Path.GetFullPath(Path.Combine(models, "../resources/corrections.json")));
    var spacer = new TextSpacer();
    var typed = new StringBuilder();
    var timeline = new List<string>();
    double fed = 0;
    engine.Output += (items, _) =>
    {
        foreach (var it in items)
        {
            var s = it.Kind == ItemKind.Key ? $"[{it.Label}]" : spacer.Prepare(it);
            if (it.Kind == ItemKind.Key) spacer.AfterKey(it.Value);
            typed.Append(s);
            timeline.Add($"{fed:0.00}s {s.Trim()}");
        }
    };
    engine.Error += e => Console.WriteLine("ENGINE ERROR " + e);
    var t0 = DateTime.Now;
    engine.Start();
    for (int i = 0; i < samples.Length; i += 2048)
    {
        var chunk = samples[i..Math.Min(samples.Length, i + 2048)];
        engine.AcceptAudio(chunk);
        engine.Flush();
        fed = Math.Min(samples.Length, i + 2048) / 16000.0;
    }
    engine.Stop();
    engine.Flush();
    Console.WriteLine($"\nEngine: {samples.Length / 16000.0:0.0}s audio processed in {(DateTime.Now - t0).TotalSeconds:0.0}s " +
                      $"(punctuation {(engine.PunctuationEnabled ? "on" : "off")}, {engine.CorrectionCount} corrections)");
    Console.WriteLine("Typed: " + typed);
    Console.WriteLine("First words appeared at: " + string.Join(" | ", timeline.Take(6)));
    if (typed.Length == 0) { failures++; Console.WriteLine("FAIL  engine produced no text"); }
}

Console.WriteLine(failures == 0 ? "\nAll checks passed." : $"\n{failures} check(s) FAILED.");
return failures == 0 ? 0 : 1;

static float[] ReadWav16kMono(string path)
{
    var bytes = File.ReadAllBytes(path);
    int pos = 12, rate = 0, channels = 0, bits = 0;
    while (pos + 8 <= bytes.Length)
    {
        var id = Encoding.ASCII.GetString(bytes, pos, 4);
        int size = BitConverter.ToInt32(bytes, pos + 4);
        if (id == "fmt ") { channels = BitConverter.ToInt16(bytes, pos + 10); rate = BitConverter.ToInt32(bytes, pos + 12); bits = BitConverter.ToInt16(bytes, pos + 22); }
        if (id == "data")
        {
            if (rate != 16000 || channels != 1 || bits != 16) throw new Exception($"{path}: need 16 kHz mono 16-bit, got {rate} Hz {channels} ch {bits}-bit");
            var s = new float[size / 2];
            for (int i = 0; i < s.Length; i++) s[i] = BitConverter.ToInt16(bytes, pos + 8 + i * 2) / 32768f;
            return s;
        }
        pos += 8 + size + (size & 1);
    }
    throw new Exception("no data chunk");
}
