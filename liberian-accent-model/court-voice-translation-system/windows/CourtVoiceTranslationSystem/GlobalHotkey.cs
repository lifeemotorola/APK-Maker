using System.Runtime.InteropServices;

namespace CourtVoiceTranslationSystem;

/// <summary>System-wide hotkey (default Ctrl+Alt+Space) via RegisterHotKey.</summary>
internal sealed class GlobalHotkey : NativeWindow, IDisposable
{
    private const int WM_HOTKEY = 0x0312;
    private const uint MOD_ALT = 0x1, MOD_CONTROL = 0x2, MOD_NOREPEAT = 0x4000;
    private const int Id = 0x4C44; // "LD"

    [DllImport("user32.dll", SetLastError = true)]
    private static extern bool RegisterHotKey(IntPtr hWnd, int id, uint fsModifiers, uint vk);

    [DllImport("user32.dll")]
    private static extern bool UnregisterHotKey(IntPtr hWnd, int id);

    public event Action? Pressed;
    public bool Registered { get; }

    // Ctrl+Shift+Space is avoided: it's Word's non-breaking space
    public const string Label = "Ctrl+Alt+Space";

    public GlobalHotkey()
    {
        CreateHandle(new CreateParams());
        Registered = RegisterHotKey(Handle, Id, MOD_CONTROL | MOD_ALT | MOD_NOREPEAT, (uint)Keys.Space);
    }

    protected override void WndProc(ref Message m)
    {
        if (m.Msg == WM_HOTKEY && (int)m.WParam == Id) Pressed?.Invoke();
        base.WndProc(ref m);
    }

    public void Dispose()
    {
        if (Registered) UnregisterHotKey(Handle, Id);
        DestroyHandle();
    }
}
