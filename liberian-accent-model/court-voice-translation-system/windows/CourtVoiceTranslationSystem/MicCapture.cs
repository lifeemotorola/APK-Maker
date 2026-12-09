using NAudio.Wave;

namespace CourtVoiceTranslationSystem;

/// <summary>Default microphone as 16 kHz mono float chunks of ~100 ms.</summary>
internal sealed class MicCapture : IDisposable
{
    public const int SampleRate = 16000;

    private WaveInEvent? _wave;

    /// <summary>Raised on an audio thread with a fresh array each time.</summary>
    public event Action<float[]>? Samples;
    /// <summary>Peak level 0..1 of the latest chunk, for the level meter.</summary>
    public event Action<float>? Level;
    public event Action<Exception?>? Stopped;

    public static bool HasMicrophone => WaveInEvent.DeviceCount > 0;

    public void Start()
    {
        if (_wave != null) return;
        // Windows resamples the device to 16 kHz mono for us
        _wave = new WaveInEvent
        {
            DeviceNumber = -1, // the Windows default recording device
            WaveFormat = new WaveFormat(SampleRate, 16, 1),
            BufferMilliseconds = 100,
            NumberOfBuffers = 3,
        };
        _wave.DataAvailable += OnData;
        _wave.RecordingStopped += (_, e) => Stopped?.Invoke(e.Exception);
        _wave.StartRecording();
    }

    private void OnData(object? sender, WaveInEventArgs e)
    {
        int n = e.BytesRecorded / 2;
        var samples = new float[n];
        float peak = 0;
        for (int i = 0; i < n; i++)
        {
            float s = BitConverter.ToInt16(e.Buffer, i * 2) / 32768f;
            samples[i] = s;
            peak = Math.Max(peak, Math.Abs(s));
        }
        Samples?.Invoke(samples);
        Level?.Invoke(peak);
    }

    public void Stop()
    {
        if (_wave == null) return;
        var w = _wave;
        _wave = null;
        w.DataAvailable -= OnData;
        w.StopRecording();
        w.Dispose();
    }

    public void Dispose() => Stop();
}
