namespace CourtVoiceTranslationSystem;

internal static class Program
{
    [STAThread]
    private static void Main()
    {
        // One copy only: a second one would fight over the hotkey and microphone
        using var mutex = new Mutex(true, @"Local\" + AppInfo.Id, out bool firstInstance);
        if (!firstInstance)
        {
            MessageBox.Show($"{AppInfo.Name} is already running. Look for the microphone icon near the clock.",
                AppInfo.Name, MessageBoxButtons.OK, MessageBoxIcon.Information);
            return;
        }

        ApplicationConfiguration.Initialize();
        Application.Run(new TrayApp());
    }
}
