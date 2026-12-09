; Installer for the tray app. Build the app first (windows\build.ps1), then
; compile this with Inno Setup 6 (free: https://jrsoftware.org/isinfo.php):
;   "C:\Program Files (x86)\Inno Setup 6\ISCC.exe" windows\installer.iss
; Output: dist\CourtVoiceTranslationSystem-Setup.exe. Installs per user (no admin password).

#define AppName "Court Voice Translation System"
#define AppVersion "2.0.0"
#define SourceDir "..\dist\windows-win-x64"

[Setup]
AppId={{6B0D2E4A-7C1F-4F53-9B7E-3A1C5D2E8F10}
AppName={#AppName}
AppVersion={#AppVersion}
AppPublisher=Court Voice Translation System
DefaultDirName={localappdata}\Programs\CourtVoiceTranslationSystem
DefaultGroupName={#AppName}
PrivilegesRequired=lowest
OutputDir=..\dist
OutputBaseFilename=CourtVoiceTranslationSystem-Setup
Compression=lzma2/max
SolidCompression=yes
ArchitecturesAllowed=x64compatible
ArchitecturesInstallIn64BitMode=x64compatible
UninstallDisplayIcon={app}\CourtVoiceTranslationSystem.exe
DisableProgramGroupPage=yes

[Tasks]
Name: "autostart"; Description: "Start {#AppName} when Windows starts"; GroupDescription: "Options:"

[Files]
Source: "{#SourceDir}\*"; DestDir: "{app}"; Flags: ignoreversion recursesubdirs createallsubdirs

[Icons]
Name: "{group}\{#AppName}"; Filename: "{app}\CourtVoiceTranslationSystem.exe"
Name: "{userdesktop}\{#AppName}"; Filename: "{app}\CourtVoiceTranslationSystem.exe"

[Registry]
Root: HKCU; Subkey: "Software\Microsoft\Windows\CurrentVersion\Run"; ValueType: string; ValueName: "CourtVoiceTranslationSystem"; \
    ValueData: """{app}\CourtVoiceTranslationSystem.exe"""; Flags: uninsdeletevalue; Tasks: autostart

[Run]
Filename: "{app}\CourtVoiceTranslationSystem.exe"; Description: "Start {#AppName} now"; Flags: nowait postinstall skipifsilent

[UninstallRun]
Filename: "taskkill.exe"; Parameters: "/im CourtVoiceTranslationSystem.exe /f"; Flags: runhidden; RunOnceId: "StopApp"
