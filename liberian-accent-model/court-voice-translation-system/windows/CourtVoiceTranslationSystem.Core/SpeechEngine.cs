using System.Collections.Concurrent;
using SherpaOnnx;

namespace CourtVoiceTranslationSystem.Core;

/// <summary>
/// Offline streaming speech recognition (port of src/speech/recognizer-worker.js).
/// All decoding happens on one background thread; audio can be pushed from
/// any thread. Results arrive through <see cref="Output"/> on that thread.
/// </summary>
public sealed class SpeechEngine : IDisposable
{
    // One thread: ~9x faster than real time on an M1 Pro; a second thread only
    // cut latency ~15% while tripling CPU use. Leaves CPU for Word and the UI.
    private const int NumThreads = 1;
    // Silence appended on Stop so the model emits the last word
    private const float TailPaddingSeconds = 0.6f;
    // Words unchanged this long = the speaker paused: type the last word too
    private const float PauseCommitSeconds = 0.4f;

    private readonly OnlineRecognizer _recognizer;
    private readonly OnlinePunctuation? _punctuation;
    private readonly LiveCommitter _committer;
    private readonly BlockingCollection<Action> _work = new();
    private readonly Thread _thread;

    private OnlineStream? _stream;
    private int _sampleRate = 16000;
    private string _lastText = "";
    private string _lastPending = "";
    private int _samplesSinceChange;
    private bool _pauseCommitted;

    /// <summary>Words to type now, plus words still being heard.</summary>
    public event Action<IReadOnlyList<OutputItem>, string>? Output;
    public event Action<Exception>? Error;

    public int CorrectionCount => _committer.CorrectionCount;
    public bool PunctuationEnabled => _punctuation != null;

    public SpeechEngine(string asrDir, string punctDir, string? correctionsPath)
    {
        var config = new OnlineRecognizerConfig();
        config.FeatConfig.SampleRate = 16000;
        config.FeatConfig.FeatureDim = 80;
        config.ModelConfig.Transducer.Encoder = ModelFile(asrDir, "encoder");
        config.ModelConfig.Transducer.Decoder = ModelFile(asrDir, "decoder");
        config.ModelConfig.Transducer.Joiner = ModelFile(asrDir, "joiner");
        config.ModelConfig.Tokens = Path.Combine(asrDir, "tokens.txt");
        config.ModelConfig.NumThreads = NumThreads;
        config.ModelConfig.Provider = "cpu";
        config.ModelConfig.Debug = 0;
        // NeMo transducers only support greedy search in sherpa-onnx (no hotwords);
        // Liberian words are handled by the corrections list instead
        config.DecodingMethod = "greedy_search";
        config.EnableEndpoint = 1;
        config.Rule1MinTrailingSilence = 2.4f;
        config.Rule2MinTrailingSilence = 0.8f; // a phrase ends after this much silence
        config.Rule3MinUtteranceLength = 20f;
        _recognizer = new OnlineRecognizer(config);

        try
        {
            var pc = new OnlinePunctuationConfig();
            pc.Model.CnnBiLstm = ModelFile(punctDir, "model");
            pc.Model.BpeVocab = Path.Combine(punctDir, "bpe.vocab");
            pc.Model.NumThreads = 1;
            pc.Model.Provider = "cpu";
            pc.Model.Debug = 0;
            if (File.Exists(pc.Model.CnnBiLstm) && File.Exists(pc.Model.BpeVocab)) _punctuation = new OnlinePunctuation(pc);
        }
        catch (Exception)
        {
            _punctuation = null; // dictation still works, just without punctuation/capitals
        }

        Dictionary<string, string>? corrections = null;
        if (correctionsPath != null && File.Exists(correctionsPath))
        {
            try { corrections = LiveCommitter.LoadCorrections(correctionsPath); }
            catch (Exception) { corrections = null; } // a typo in the JSON shouldn't stop dictation
        }
        _committer = new LiveCommitter(corrections, _punctuation != null ? _punctuation.AddPunct : null);

        _thread = new Thread(Run) { IsBackground = true, Name = "Speech engine" };
        _thread.Start();
    }

    private static string ModelFile(string dir, string name)
    {
        var int8 = Path.Combine(dir, $"{name}.int8.onnx");
        return File.Exists(int8) ? int8 : Path.Combine(dir, $"{name}.onnx");
    }

    public void Start(int sampleRate = 16000) => _work.Add(() =>
    {
        _stream?.Dispose();
        _sampleRate = sampleRate;
        _stream = _recognizer.CreateStream();
        _committer.Reset();
        _lastText = "";
        _lastPending = "";
        _samplesSinceChange = 0;
        _pauseCommitted = false;
    });

    /// <summary>Thread-safe; the array must not be reused by the caller.</summary>
    public void AcceptAudio(float[] samples) => _work.Add(() =>
    {
        if (_stream == null) return;
        _stream.AcceptWaveform(_sampleRate, samples);
        Decode(samples.Length);
    });

    public void Stop() => _work.Add(() =>
    {
        if (_stream == null) return;
        _stream.AcceptWaveform(_sampleRate, new float[(int)(_sampleRate * TailPaddingSeconds)]);
        _stream.InputFinished();
        while (_recognizer.IsReady(_stream)) _recognizer.Decode(_stream);
        Emit(_committer.Update(_recognizer.GetResult(_stream).Text.Trim(), final: true));
        _stream.Dispose();
        _stream = null;
    });

    /// <summary>Blocks until everything queued so far has been processed (for tests).</summary>
    public void Flush()
    {
        using var done = new ManualResetEventSlim();
        _work.Add(() => done.Set());
        done.Wait();
    }

    private void Decode(int newSamples)
    {
        var stream = _stream!;
        while (_recognizer.IsReady(stream)) _recognizer.Decode(stream);
        var text = _recognizer.GetResult(stream).Text.Trim();

        if (_recognizer.IsEndpoint(stream))
        {
            Emit(_committer.Update(text, final: true));
            _recognizer.Reset(stream);
            _lastText = "";
            return;
        }

        if (text != _lastText)
        {
            _lastText = text;
            _samplesSinceChange = 0;
            _pauseCommitted = false;
            Emit(_committer.Update(text));
            return;
        }

        _samplesSinceChange += newSamples;
        if (!_pauseCommitted && text.Length > 0 && _samplesSinceChange >= _sampleRate * PauseCommitSeconds)
        {
            _pauseCommitted = true;
            Emit(_committer.Update(text, includeLast: true));
        }
    }

    private void Emit(List<OutputItem> items)
    {
        var pending = _committer.Pending;
        if (items.Count == 0 && pending == _lastPending) return;
        _lastPending = pending;
        Output?.Invoke(items, pending);
    }

    private void Run()
    {
        foreach (var job in _work.GetConsumingEnumerable())
        {
            try { job(); }
            catch (Exception e) { Error?.Invoke(e); }
        }
    }

    public void Dispose()
    {
        _work.CompleteAdding();
        _thread.Join(2000);
        _stream?.Dispose();
        _punctuation?.Dispose();
        _recognizer.Dispose();
    }
}
