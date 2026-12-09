using System.Drawing.Drawing2D;
using System.Runtime.InteropServices;

namespace CourtVoiceTranslationSystem;

/// <summary>Tray icons drawn in code: a microphone on a coloured circle.</summary>
internal static class TrayIcons
{
    public static readonly Icon Ready = Make(Color.FromArgb(37, 99, 235));
    public static readonly Icon Listening = Make(Color.FromArgb(225, 29, 72));
    public static readonly Icon Busy = Make(Color.FromArgb(217, 119, 6));
    public static readonly Icon Error = Make(Color.FromArgb(107, 114, 128));

    [DllImport("user32.dll")]
    private static extern bool DestroyIcon(IntPtr handle);

    private static Icon Make(Color color)
    {
        int size = Math.Max(16, SystemInformation.SmallIconSize.Width);
        using var bmp = new Bitmap(size, size);
        using (var g = Graphics.FromImage(bmp))
        {
            g.SmoothingMode = SmoothingMode.AntiAlias;
            float s = size / 16f;
            using (var bg = new SolidBrush(color)) g.FillEllipse(bg, 0, 0, size - 1, size - 1);
            using var white = new SolidBrush(Color.White);
            using var pen = new Pen(Color.White, 1.4f * s) { StartCap = LineCap.Round, EndCap = LineCap.Round };
            // capsule
            using (var body = new GraphicsPath())
            {
                float w = 4.2f * s, h = 7f * s, x = (size - w) / 2, y = 2.6f * s;
                body.AddArc(x, y, w, w, 180, 180);
                body.AddArc(x, y + h - w, w, w, 0, 180);
                body.CloseFigure();
                g.FillPath(white, body);
            }
            // holder and stand
            g.DrawArc(pen, 4.2f * s, 5.2f * s, 7.6f * s, 6.4f * s, 0, 180);
            g.DrawLine(pen, 8f * s, 11.6f * s, 8f * s, 13.4f * s);
        }
        // Clone so the GDI handle can be released straight away
        var handle = bmp.GetHicon();
        var icon = (Icon)Icon.FromHandle(handle).Clone();
        DestroyIcon(handle);
        return icon;
    }
}
