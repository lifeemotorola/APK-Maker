# Court Voice Translation System for Windows (tray app)

A lightweight C#/.NET version of the dictation app. It has no main window,
only a microphone icon next to the clock:

- **Ctrl+Alt+Space** (or left-click the icon) starts and stops dictation.
- While listening, a small **"● Listening"** pill sits above the taskbar. It
  never takes focus, so the cursor stays in Word or Notepad. Click it to stop.
- Words are typed straight into the active window as you speak, using the
  same speech model, punctuation model, voice commands and Liberian word list
  as the Electron app.
- Right-click the icon for: voice commands, **Edit word list** (opens
  `corrections.json` in Notepad), **Reload word list**, **Start with Windows**,
  and Exit.

Compared with the Electron app it drops Chromium, the PowerShell typing
helper and the separate engine process:

| | Electron app | Tray app |
|---|---|---|
| Memory while dictating | ~680 MB (≈270 MB app + ≈410 MB engine) | ~430 MB (measured) |
| App files (without models) | ~250 MB | ~170 MB self-contained (.NET included) |
| Start-up | browser engine + model | model only (~1 s on a fast PC) |

Most of the remaining memory is the speech model itself, which both apps need.

## Folder layout

| Project | What it is |
|---|---|
| `CourtVoiceTranslationSystem.Core` | Speech engine (sherpa-onnx), live word-by-word committer, commands, spacing. Plain .NET 8, runs on any OS. |
| `CourtVoiceTranslationSystem` | The Windows tray app: tray icon, hotkey, microphone (NAudio), SendInput typing, listening pill. |
| `CourtVoiceTranslationSystem.Tests` | Checks for the core; also runs the real engine on a WAV file. |

## Build (on a Windows PC, once)

1. Install the **.NET 8 SDK**: https://dotnet.microsoft.com/download/dotnet/8.0
2. Get the models (from the repository root):
   ```
   npm install
   npm run fetch-models
   ```
   (or copy an existing `models\` folder in; a fine-tuned model installed with
   `scripts\install-model.js` is used automatically).
3. Build:
   ```
   powershell -ExecutionPolicy Bypass -File windows\build.ps1
   ```
   Output: `dist\windows-win-x64\` with `CourtVoiceTranslationSystem.exe`. It is
   self-contained, so client PCs need nothing else installed. For old 32-bit
   Windows add `-Arch x86`.
4. Optional installer: install [Inno Setup 6](https://jrsoftware.org/isinfo.php) and run
   ```
   "C:\Program Files (x86)\Inno Setup 6\ISCC.exe" windows\installer.iss
   ```
   Output: `dist\CourtVoiceTranslationSystem-Setup.exe`. It installs per user (no admin
   password) and can start with Windows.

## Run on a client laptop

1. Copy `CourtVoiceTranslationSystem-Setup.exe` (or the whole `dist\windows-win-x64` folder).
2. Install or run `CourtVoiceTranslationSystem.exe`. SmartScreen may warn because the app
   isn't code-signed: **More info → Run anyway**.
3. If nothing is heard: **Settings → Privacy & security → Microphone → Let
   desktop apps access your microphone**.
4. Click in a document and press **Ctrl+Alt+Space**.

The word list is stored per user in `%APPDATA%\CourtVoiceTranslationSystem\corrections.json`.

## Developing on macOS / Linux

The core and its checks run anywhere:
```
dotnet run --project windows/CourtVoiceTranslationSystem.Tests -- path/to/16khz-mono.wav
```
The tray app compiles on macOS (`dotnet build windows/CourtVoiceTranslationSystem`) but
only runs on Windows.
