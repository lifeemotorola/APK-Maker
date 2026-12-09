using System.Runtime.InteropServices;

namespace CourtVoiceTranslationSystem;

/// <summary>
/// Types into whatever window has keyboard focus using SendInput Unicode
/// events: no clipboard, no helper process. Works in Word, Notepad, browsers.
/// (Same keystrokes as the Electron app's PowerShell helper, now in-process.)
/// </summary>
internal static class KeyboardTyper
{
    private const uint INPUT_KEYBOARD = 1;
    private const uint KEYEVENTF_EXTENDEDKEY = 0x1, KEYEVENTF_KEYUP = 0x2, KEYEVENTF_UNICODE = 0x4;
    private const ushort VK_BACK = 0x08, VK_RETURN = 0x0D, VK_SHIFT = 0x10, VK_CONTROL = 0x11, VK_MENU = 0x12, VK_SPACE = 0x20, VK_HOME = 0x24;

    [StructLayout(LayoutKind.Sequential)]
    private struct KEYBDINPUT { public ushort wVk; public ushort wScan; public uint dwFlags; public uint time; public IntPtr dwExtraInfo; }

    [StructLayout(LayoutKind.Sequential)]
    private struct MOUSEINPUT { public int dx; public int dy; public uint mouseData; public uint dwFlags; public uint time; public IntPtr dwExtraInfo; }

    [StructLayout(LayoutKind.Explicit)]
    private struct InputUnion { [FieldOffset(0)] public MOUSEINPUT mi; [FieldOffset(0)] public KEYBDINPUT ki; }

    [StructLayout(LayoutKind.Sequential)]
    private struct INPUT { public uint type; public InputUnion U; }

    [DllImport("user32.dll", SetLastError = true)]
    private static extern uint SendInput(uint nInputs, INPUT[] pInputs, int cbSize);

    [DllImport("user32.dll")]
    private static extern short GetAsyncKeyState(int vKey);

    private static INPUT Key(ushort vk, ushort scan, uint flags)
    {
        var i = new INPUT { type = INPUT_KEYBOARD };
        i.U.ki.wVk = vk;
        i.U.ki.wScan = scan;
        i.U.ki.dwFlags = flags;
        return i;
    }

    private static void Tap(List<INPUT> l, ushort vk, uint flags = 0)
    {
        l.Add(Key(vk, 0, flags));
        l.Add(Key(vk, 0, flags | KEYEVENTF_KEYUP));
    }

    private static void Send(List<INPUT> l)
    {
        if (l.Count == 0) return;
        WaitForModifierRelease();
        var a = l.ToArray();
        SendInput((uint)a.Length, a, Marshal.SizeOf<INPUT>());
    }

    // Words typed while the user still holds Ctrl/Alt from the hotkey would
    // become shortcuts (Ctrl+A...), so wait briefly for them to be released.
    private static void WaitForModifierRelease()
    {
        for (int i = 0; i < 20; i++)
        {
            bool held = (GetAsyncKeyState(VK_CONTROL) & 0x8000) != 0 || (GetAsyncKeyState(VK_MENU) & 0x8000) != 0 || (GetAsyncKeyState(VK_SHIFT) & 0x8000) != 0;
            if (!held) return;
            Thread.Sleep(25);
        }
    }

    public static void TypeText(string s)
    {
        var l = new List<INPUT>(s.Length * 2);
        foreach (char c in s)
        {
            if (c == '\r') continue;
            if (c == '\n') { Tap(l, VK_RETURN); continue; }
            l.Add(Key(0, c, KEYEVENTF_UNICODE));
            l.Add(Key(0, c, KEYEVENTF_UNICODE | KEYEVENTF_KEYUP));
        }
        Send(l);
    }

    public static void KeyAction(string action)
    {
        var l = new List<INPUT>();
        switch (action)
        {
            case "enter": Tap(l, VK_RETURN); break;
            case "new_paragraph": Tap(l, VK_RETURN); Tap(l, VK_RETURN); break;
            case "backspace": Tap(l, VK_BACK); break;
            case "space": Tap(l, VK_SPACE); break;
            case "delete_word":
                l.Add(Key(VK_CONTROL, 0, 0)); Tap(l, VK_BACK); l.Add(Key(VK_CONTROL, 0, KEYEVENTF_KEYUP));
                break;
            case "delete_line":
                // Shift+Home selects to line start; Home must be flagged extended or numpad Home is used
                l.Add(Key(VK_SHIFT, 0, 0)); Tap(l, VK_HOME, KEYEVENTF_EXTENDEDKEY); l.Add(Key(VK_SHIFT, 0, KEYEVENTF_KEYUP));
                Tap(l, VK_BACK);
                break;
        }
        Send(l);
    }
}
