using System.Drawing.Drawing2D;

namespace CourtVoiceTranslationSystem;

/// <summary>
/// Small "● Listening" pill above the taskbar while dictating. It never takes
/// focus, so the cursor stays in the user's document; clicking it stops.
/// </summary>
internal sealed class ListeningOverlay : Form
{
    private const int WS_EX_TOPMOST = 0x8, WS_EX_TOOLWINDOW = 0x80, WS_EX_NOACTIVATE = 0x08000000;

    private static readonly Color Live = Color.FromArgb(225, 29, 72);
    private static readonly Color Bg = Color.FromArgb(24, 26, 32);
    private readonly System.Windows.Forms.Timer _flashTimer = new() { Interval = 1200 };
    private float _level;
    private string? _flash;

    public event Action? StopRequested;

    public ListeningOverlay()
    {
        FormBorderStyle = FormBorderStyle.None;
        ShowInTaskbar = false;
        StartPosition = FormStartPosition.Manual;
        TopMost = true;
        BackColor = Color.Magenta;
        TransparencyKey = Color.Magenta; // rounded corners
        DoubleBuffered = true;
        Size = new Size(Scale(196), Scale(40));
        Cursor = Cursors.Hand;
        _flashTimer.Tick += (_, _) => { _flash = null; _flashTimer.Stop(); Invalidate(); };
        MouseClick += (_, _) => StopRequested?.Invoke();
    }

    private int Scale(int px) => (int)Math.Round(px * DeviceDpi / 96.0);

    protected override bool ShowWithoutActivation => true;

    protected override CreateParams CreateParams
    {
        get
        {
            var cp = base.CreateParams;
            cp.ExStyle |= WS_EX_TOPMOST | WS_EX_TOOLWINDOW | WS_EX_NOACTIVATE;
            return cp;
        }
    }

    public void ShowAtBottom()
    {
        var area = Screen.PrimaryScreen?.WorkingArea ?? new Rectangle(0, 0, 1280, 720);
        Location = new Point(area.Left + (area.Width - Width) / 2, area.Bottom - Height - Scale(16));
        _flash = null;
        _level = 0;
        Show();
    }

    public void SetLevel(float peak)
    {
        // Fast attack, slow release, so the meter looks alive but not jittery
        _level = Math.Max(Math.Min(1f, peak * 1.6f), _level * 0.8f);
        Invalidate();
    }

    public void FlashCommand(string label)
    {
        _flash = label;
        _flashTimer.Stop();
        _flashTimer.Start();
        Invalidate();
    }

    protected override void OnPaint(PaintEventArgs e)
    {
        var g = e.Graphics;
        g.SmoothingMode = SmoothingMode.AntiAlias;
        var r = new Rectangle(0, 0, Width - 1, Height - 1);
        using (var path = RoundedRect(r, Height / 2))
        using (var bg = new SolidBrush(Bg))
        {
            g.FillPath(bg, path);
        }

        int dot = Scale(10);
        int cy = Height / 2;
        int x = Scale(16);
        using (var live = new SolidBrush(Live)) g.FillEllipse(live, x, cy - dot / 2, dot, dot);

        x += dot + Scale(10);
        using var font = new Font("Segoe UI", 9.5f, FontStyle.Bold);
        var text = _flash != null ? $"⚡ {_flash}" : "Listening";
        TextRenderer.DrawText(g, text, font, new Point(x, cy - font.Height / 2), Color.White);

        if (_flash == null)
        {
            // Level meter: five bars that light up with the voice
            int bars = 5, bw = Scale(4), gap = Scale(3), maxH = Scale(18);
            int bx = Width - Scale(18) - bars * (bw + gap);
            for (int i = 0; i < bars; i++)
            {
                float on = _level * bars - i;
                int h = (int)(maxH * (0.3f + 0.7f * Math.Clamp(on, 0, 1)));
                using var b = new SolidBrush(on > 0 ? Color.FromArgb(52, 211, 153) : Color.FromArgb(70, 74, 84));
                g.FillRectangle(b, bx + i * (bw + gap), cy - h / 2, bw, h);
            }
        }
    }

    private static GraphicsPath RoundedRect(Rectangle r, int radius)
    {
        var p = new GraphicsPath();
        int d = radius * 2;
        p.AddArc(r.X, r.Y, d, d, 90, 180);
        p.AddArc(r.Right - d, r.Y, d, d, 270, 180);
        p.CloseFigure();
        return p;
    }

    protected override void Dispose(bool disposing)
    {
        if (disposing) _flashTimer.Dispose();
        base.Dispose(disposing);
    }
}
