using System.Diagnostics;
using CourtVoiceTranslationSystem.Core;

namespace CourtVoiceTranslationSystem;

/// <summary>
/// The whole app: a tray icon, a global hotkey and a listening pill. There is
/// no main window, so nothing ever takes the cursor away from the document.
/// </summary>
internal sealed class TrayApp : ApplicationContext
{
    private readonly NotifyIcon _tray;
    private readonly ToolStripMenuItem _toggleItem;
    private readonly ToolStripMenuItem _reloadItem;
    private readonly ToolStripMenuItem _statusItem;
    private readonly GlobalHotkey _hotkey;
    private readonly ListeningOverlay _overlay = new();
    private readonly MicCapture _mic = new();
    private readonly TextSpacer _spacer = new();
    private readonly SynchronizationContext _ui;

    private SpeechEngine? _engine;
    private bool _listening;
    private bool _loading;

    public TrayApp()
    {
        _ui = SynchronizationContext.Current ?? new WindowsFormsSynchronizationContext();

        _statusItem = new ToolStripMenuItem("Loading speech model…") { Enabled = false };
        _toggleItem = new ToolStripMenuItem("Start dictating", null, (_, _) => Toggle()) { ShortcutKeyDisplayString = GlobalHotkey.Label, Enabled = false };
        _reloadItem = new ToolStripMenuItem("Reload word list", null, (_, _) => LoadEngine());
        var autostart = new ToolStripMenuItem("Start with Windows") { CheckOnClick = true, Checked = Autostart.Enabled };
        autostart.CheckedChanged += (_, _) => Autostart.Enabled = autostart.Checked;

        var menu = new ContextMenuStrip();
        menu.Items.AddRange(new ToolStripItem[]
        {
            _statusItem,
            new ToolStripSeparator(),
            _toggleItem,
            new ToolStripSeparator(),
            new ToolStripMenuItem("Voice commands…", null, (_, _) => ShowCommands()),
            new ToolStripMenuItem("Edit word list…", null, (_, _) => OpenWordList()),
            _reloadItem,
            autostart,
            new ToolStripSeparator(),
            new ToolStripMenuItem("Exit", null, (_, _) => ExitThread()),
        });

        _tray = new NotifyIcon { Icon = TrayIcons.Busy, Text = $"{AppInfo.Name}: loading", ContextMenuStrip = menu, Visible = true };
        _tray.MouseClick += (_, e) => { if (e.Button == MouseButtons.Left) Toggle(); };

        _hotkey = new GlobalHotkey();
        _hotkey.Pressed += Toggle;

        _overlay.StopRequested += StopDictation;
        _mic.Samples += samples => _engine?.AcceptAudio(samples);
        _mic.Level += level => _ui.Post(_ => _overlay.SetLevel(level), null);
        _mic.Stopped += error => { if (error != null) _ui.Post(_ => Fail("Microphone stopped: " + error.Message), null); };

        if (!_hotkey.Registered)
        {
            _tray.ShowBalloonTip(5000, AppInfo.Name, $"{GlobalHotkey.Label} is used by another app. Click the tray icon to start dictating.", ToolTipIcon.Warning);
        }
        LoadEngine();
    }

    // --- Speech engine ---------------------------------------------------------

    private void LoadEngine()
    {
        if (_listening || _loading) return;
        var missing = AppPaths.RequiredModelFiles.Where(f => !File.Exists(Path.Combine(AppPaths.Models, f))).ToList();
        if (missing.Count > 0)
        {
            Fail($"Speech model files are missing ({string.Join(", ", missing)}). Please reinstall.");
            return;
        }

        _loading = true;
        SetState(TrayIcons.Busy, "Loading speech model…", canToggle: false);
        var old = _engine;
        _engine = null;
        var corrections = AppPaths.UserCorrections();

        // Loading takes ~1 s on a fast PC, longer on old ones: keep the UI responsive
        Task.Run(() =>
        {
            old?.Dispose();
            return new SpeechEngine(AppPaths.AsrModel, AppPaths.PunctModel, corrections);
        }).ContinueWith(t => _ui.Post(_ =>
        {
            _loading = false;
            if (t.Exception != null)
            {
                Fail("Could not load the speech model: " + t.Exception.GetBaseException().Message);
                return;
            }
            _engine = t.Result;
            _engine.Output += OnOutput;
            _engine.Error += e => _ui.Post(_ => Fail("Speech engine error: " + e.Message), null);
            var model = AppPaths.ModelName();
            var detail = $"{_engine.CorrectionCount} corrections" + (model != null ? $" · model: {model}" : "");
            SetState(TrayIcons.Ready, $"Ready · {GlobalHotkey.Label} · {detail}", canToggle: true);
        }, null));
    }

    // Runs on the engine thread. SendInput is thread-safe and keeps the order,
    // so typing happens right here without a round trip through the UI thread.
    private void OnOutput(IReadOnlyList<OutputItem> items, string pending)
    {
        foreach (var item in items)
        {
            if (item.Kind == ItemKind.Key)
            {
                KeyboardTyper.KeyAction(item.Value);
                _spacer.AfterKey(item.Value);
                var label = item.Label;
                _ui.Post(_ => _overlay.FlashCommand(label), null);
            }
            else
            {
                KeyboardTyper.TypeText(_spacer.Prepare(item));
            }
        }
    }

    // --- Dictation -------------------------------------------------------------

    private void Toggle()
    {
        if (_listening) StopDictation();
        else StartDictation();
    }

    private void StartDictation()
    {
        if (_listening || _engine == null) return;
        if (!MicCapture.HasMicrophone)
        {
            _tray.ShowBalloonTip(4000, AppInfo.Name, "No microphone found. Plug one in and try again.", ToolTipIcon.Warning);
            return;
        }
        try
        {
            _spacer.Reset();
            _engine.Start(MicCapture.SampleRate);
            _mic.Start();
        }
        catch (Exception e)
        {
            _engine.Stop();
            _tray.ShowBalloonTip(5000, AppInfo.Name, "Could not open the microphone: " + e.Message +
                "\nCheck Settings → Privacy → Microphone → Let desktop apps access your microphone.", ToolTipIcon.Error);
            return;
        }
        _listening = true;
        _overlay.ShowAtBottom();
        SetState(TrayIcons.Listening, "Listening… click or " + GlobalHotkey.Label + " to stop", canToggle: true);
    }

    private void StopDictation()
    {
        if (!_listening) return;
        _listening = false;
        _mic.Stop();
        _engine?.Stop(); // types the last words it heard
        _overlay.Hide();
        SetState(TrayIcons.Ready, "Ready · " + GlobalHotkey.Label, canToggle: _engine != null);
    }

    // --- UI helpers -------------------------------------------------------------

    private void SetState(Icon icon, string status, bool canToggle)
    {
        _tray.Icon = icon;
        // Tooltips are limited to 127 characters
        var tip = AppInfo.Name + ": " + status;
        _tray.Text = tip.Length > 127 ? tip[..127] : tip;
        _statusItem.Text = status;
        _toggleItem.Enabled = canToggle;
        _toggleItem.Text = _listening ? "Stop dictating" : "Start dictating";
        _reloadItem.Enabled = !_listening && !_loading;
    }

    private void Fail(string message)
    {
        if (_listening)
        {
            _listening = false;
            _mic.Stop();
            _overlay.Hide();
        }
        SetState(TrayIcons.Error, message, canToggle: _engine != null);
        _tray.ShowBalloonTip(6000, AppInfo.Name, message, ToolTipIcon.Error);
    }

    private static void OpenWordList()
    {
        var path = AppPaths.UserCorrections();
        Process.Start(new ProcessStartInfo("notepad.exe", $"\"{path}\"") { UseShellExecute = true });
    }

    private static void ShowCommands()
    {
        MessageBox.Show(
            "Say these while dictating:\n" +
            "   new line · new paragraph · delete word · delete line\n" +
            "   comma · period · question mark · exclamation mark\n\n" +
            "Say these on their own, then pause:\n" +
            "   enter · space · backspace\n\n" +
            $"Start / stop: {GlobalHotkey.Label}, or click the tray icon.\n\n" +
            "Word list: fixes words the model often mis-hears (e.g. \"pick in\" → \"pikin\").\n" +
            "Edit it, save, then choose Reload word list.",
            AppInfo.Name, MessageBoxButtons.OK, MessageBoxIcon.Information);
    }

    protected override void ExitThreadCore()
    {
        _mic.Dispose();
        _engine?.Dispose();
        _hotkey.Dispose();
        _overlay.Dispose();
        _tray.Visible = false;
        _tray.Dispose();
        base.ExitThreadCore();
    }
}
