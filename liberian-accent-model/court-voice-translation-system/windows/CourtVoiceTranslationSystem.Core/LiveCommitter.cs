using System.Text.Json;
using System.Text.RegularExpressions;

namespace CourtVoiceTranslationSystem.Core;

public enum ItemKind { Text, Key }

/// <summary>Something to output: text to type, or a key action. Attach = glue to the previous text with no space.</summary>
public sealed record OutputItem(ItemKind Kind, string Value, string Label = "", bool Attach = false)
{
    public static OutputItem Text(string value, bool attach = false) => new(ItemKind.Text, value, "", attach);
    public static OutputItem Key(string action, string label) => new(ItemKind.Key, action, label);
}

/// <summary>
/// Turns the recognizer's growing hypothesis into words typed one at a time
/// (port of src/speech/live-committer.js).
///
/// The streaming model only ever appends to its output, so a word is final as
/// soon as the next word starts (or the speaker pauses). A word's trailing
/// punctuation depends on the following word, so it is typed one word behind.
/// Words that could begin a command or correction ("new" -> "new line") wait
/// until the next word decides it.
/// </summary>
public sealed class LiveCommitter
{
    private enum PatternKind { Key, Punct, Fix }

    private sealed record Pattern(string[] Words, PatternKind Kind, string Value, string Label = "", bool Standalone = false, bool EndOnly = false);

    private static readonly Regex TrailingPunct = new(@"[.,?!:;]+$", RegexOptions.Compiled);
    private static readonly char[] Space = { ' ', '\t', '\n', '\r' };

    private readonly List<Pattern> _patterns = new();
    private readonly Func<string, string>? _punctuate;

    private int _done;           // raw words already handled
    private int _lastTextWord;   // index of the last word typed as text (owes a trailing mark)
    private string? _lastTextRaw; // that word as typed, to detect late extensions
    private string[] _pending = Array.Empty<string>();

    public int CorrectionCount { get; }

    public LiveCommitter(IReadOnlyDictionary<string, string>? corrections = null, Func<string, string>? punctuate = null)
    {
        foreach (var cmd in Commands.Keys)
        {
            foreach (var p in cmd.Embedded) Add(p, PatternKind.Key, cmd.Action, cmd.Label);
            foreach (var p in cmd.Standalone) Add(p, PatternKind.Key, cmd.Action, cmd.Label, standalone: true);
        }
        foreach (var mark in Commands.Punctuation)
        {
            foreach (var p in mark.Words) Add(p, PatternKind.Punct, mark.Mark, endOnly: mark.EndOnly);
        }
        if (corrections != null)
        {
            foreach (var (heard, fixedText) in corrections)
            {
                if (heard.StartsWith('_')) continue; // "_comment" keys
                if (Add(heard, PatternKind.Fix, fixedText)) CorrectionCount++;
            }
        }
        _punctuate = punctuate;
        Reset();
    }

    /// <summary>Reads corrections.json (keys starting with "_" are comments).</summary>
    public static Dictionary<string, string> LoadCorrections(string path)
    {
        var result = new Dictionary<string, string>();
        using var doc = JsonDocument.Parse(File.ReadAllText(path));
        foreach (var prop in doc.RootElement.EnumerateObject())
        {
            if (prop.Value.ValueKind == JsonValueKind.String) result[prop.Name] = prop.Value.GetString()!;
        }
        return result;
    }

    private bool Add(string phrase, PatternKind kind, string value, string label = "", bool standalone = false, bool endOnly = false)
    {
        var words = Split(phrase.ToLowerInvariant());
        if (words.Length == 0) return false;
        _patterns.Add(new Pattern(words, kind, value, label, standalone, endOnly));
        return true;
    }

    private static string[] Split(string text) => text.Split(Space, StringSplitOptions.RemoveEmptyEntries);

    public void Reset()
    {
        _done = 0;
        _lastTextWord = -1;
        _lastTextRaw = null;
        _pending = Array.Empty<string>();
    }

    /// <summary>Words heard but not typed yet.</summary>
    public string Pending => string.Join(' ', _pending);

    /// <param name="rawText">The recognizer's current hypothesis for this phrase.</param>
    /// <param name="final">The phrase ended (pause or stop): commit everything.</param>
    /// <param name="includeLast">The speaker paused: treat the last word as complete.</param>
    public List<OutputItem> Update(string rawText, bool final = false, bool includeLast = false)
    {
        var words = Split(rawText.ToLowerInvariant());
        var items = new List<OutputItem>();
        int complete = final || includeLast ? words.Length : Math.Max(0, words.Length - 1);

        // A word typed during a pause can still grow ("monro" -> "monrovia")
        int j = _lastTextWord;
        if (j >= 0 && j == _done - 1 && j < words.Length && _lastTextRaw != null &&
            words[j] != _lastTextRaw && words[j].StartsWith(_lastTextRaw, StringComparison.Ordinal))
        {
            items.Add(OutputItem.Text(words[j][_lastTextRaw.Length..], attach: true));
            _lastTextRaw = words[j];
        }

        string[]? cased = null;
        bool casedComputed = false;
        string[]? CasedWords()
        {
            if (!casedComputed)
            {
                casedComputed = true;
                if (_punctuate != null && words.Length > 0)
                {
                    var outWords = Split(_punctuate(string.Join(' ', words)));
                    if (outWords.Length == words.Length) cased = outWords; // only trust a 1:1 alignment
                }
            }
            return cased;
        }

        void FlushTrailing(bool atPhraseEnd = false)
        {
            if (_lastTextWord < 0) return;
            var outWords = CasedWords();
            var mark = outWords != null && _lastTextWord < outWords.Length ? TrailingPunct.Match(outWords[_lastTextWord]).Value : "";
            // "yesterday," at a pause looks broken: only sentence-ending marks end a phrase
            if (atPhraseEnd) mark = mark.Replace(",", "").Replace(";", "").Replace(":", "");
            if (mark.Length > 0) items.Add(OutputItem.Text(mark));
            _lastTextWord = -1;
        }

        int i = _done;
        while (i < complete)
        {
            var (wait, match) = MatchAt(words, i, complete, final);
            if (wait) break;

            if (match is { Kind: PatternKind.Key })
            {
                FlushTrailing();
                items.Add(OutputItem.Key(match.Value, match.Label));
                i += match.Words.Length;
            }
            else if (match is { Kind: PatternKind.Punct })
            {
                // A spoken mark replaces whatever the punctuation model would have added
                _lastTextWord = -1;
                items.Add(OutputItem.Text(match.Value));
                i += match.Words.Length;
            }
            else
            {
                FlushTrailing();
                int len = match?.Words.Length ?? 1;
                var outWords = CasedWords();
                var modelWord = outWords != null ? TrailingPunct.Replace(outWords[i], "") : words[i];
                var value = modelWord;
                if (match != null)
                {
                    // Correction: keep the model's sentence-start capital
                    value = modelWord.Length > 0 && char.IsUpper(modelWord[0]) && match.Value.Length > 0
                        ? char.ToUpperInvariant(match.Value[0]) + match.Value[1..]
                        : match.Value;
                }
                items.Add(OutputItem.Text(value));
                _lastTextWord = i + len - 1;
                _lastTextRaw = words[i + len - 1];
                i += len;
            }
        }
        _done = i;

        if (final)
        {
            FlushTrailing(atPhraseEnd: true);
            Reset();
        }
        else
        {
            _pending = words[_done..];
        }
        return items;
    }

    // The pattern starting at words[i], null for a plain word, or wait=true
    // if more words are needed to decide.
    private (bool Wait, Pattern? Match) MatchAt(string[] words, int i, int complete, bool final)
    {
        int avail = complete - i;
        Pattern? best = null;
        foreach (var p in _patterns)
        {
            int n = Math.Min(p.Words.Length, avail);
            bool ok = true;
            for (int k = 0; k < n; k++)
            {
                if (p.Words[k] != words[i + k]) { ok = false; break; }
            }
            if (!ok) continue;

            if (p.Words.Length > avail)
            {
                if (!final) return (true, null); // could still become this pattern
                continue;
            }
            bool endsPhrase = i + p.Words.Length == complete;
            if (p.Standalone)
            {
                if (i != 0) continue;
                if (!final)
                {
                    if (endsPhrase) return (true, null); // the phrase may end here
                    continue;
                }
                if (!endsPhrase) continue;
            }
            if (p.EndOnly)
            {
                if (!endsPhrase) continue;
                if (!final) return (true, null);
            }
            if (best == null || p.Words.Length > best.Words.Length) best = p;
        }
        return (false, best);
    }
}
