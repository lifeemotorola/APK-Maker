using Microsoft.Win32;

namespace CourtVoiceTranslationSystem;

/// <summary>The product name shown to users, and the id used for files, registry and the .exe.</summary>
internal static class AppInfo
{
    public const string Name = "Court Voice Translation System";
    public const string Id = "CourtVoiceTranslationSystem";
}

internal static class AppPaths
{
    public static readonly string AppDir = AppContext.BaseDirectory;
    public static readonly string Models = Path.Combine(AppDir, "models");
    public static readonly string AsrModel = Path.Combine(Models, "asr");
    public static readonly string PunctModel = Path.Combine(Models, "punct");

    /// <summary>%APPDATA%\CourtVoiceTranslationSystem: the user's editable word list lives here and survives updates.</summary>
    public static readonly string UserDir = Path.Combine(Environment.GetFolderPath(Environment.SpecialFolder.ApplicationData), AppInfo.Id);

    public static readonly string[] RequiredModelFiles =
    {
        @"asr\encoder.int8.onnx", @"asr\decoder.int8.onnx", @"asr\joiner.int8.onnx", @"asr\tokens.txt",
    };

    /// <summary>Copies the default corrections.json to the user folder the first time.</summary>
    public static string UserCorrections()
    {
        Directory.CreateDirectory(UserDir);
        var user = Path.Combine(UserDir, "corrections.json");
        var defaults = Path.Combine(AppDir, "resources", "corrections.json");
        if (!File.Exists(user) && File.Exists(defaults)) File.Copy(defaults, user);
        return user;
    }

    public static string? ModelName()
    {
        var info = Path.Combine(AsrModel, "MODEL_INFO.json");
        if (!File.Exists(info)) return null;
        try
        {
            using var doc = System.Text.Json.JsonDocument.Parse(File.ReadAllText(info));
            return doc.RootElement.TryGetProperty("name", out var n) ? n.GetString() : null;
        }
        catch (Exception) { return null; }
    }
}

/// <summary>"Start with Windows" via the per-user Run key (no admin rights needed).</summary>
internal static class Autostart
{
    private const string RunKey = @"Software\Microsoft\Windows\CurrentVersion\Run";
    private const string Name = AppInfo.Id;

    public static bool Enabled
    {
        get
        {
            using var key = Registry.CurrentUser.OpenSubKey(RunKey);
            return key?.GetValue(Name) is string;
        }
        set
        {
            using var key = Registry.CurrentUser.CreateSubKey(RunKey);
            if (value) key.SetValue(Name, $"\"{Environment.ProcessPath}\"");
            else key.DeleteValue(Name, throwOnMissingValue: false);
        }
    }
}
