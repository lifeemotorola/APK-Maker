# Builds the Windows tray app into dist\win-x64 (and optionally win-x86).
#
#   powershell -ExecutionPolicy Bypass -File windows\build.ps1            # 64-bit
#   powershell -ExecutionPolicy Bypass -File windows\build.ps1 -Arch x86  # 32-bit
#
# Needs the .NET 8 SDK (https://dotnet.microsoft.com/download) and the models:
# run "npm run fetch-models" in the repository root first (or copy models\ in).
# The result is self-contained: clients need nothing else installed.
param([ValidateSet("x64", "x86")] [string]$Arch = "x64")

$ErrorActionPreference = "Stop"
$root = Split-Path -Parent $PSScriptRoot
$rid = "win-$Arch"
$out = Join-Path $root "dist\windows-$rid"

foreach ($f in "models\asr\encoder.int8.onnx", "models\asr\tokens.txt", "models\punct\model.int8.onnx") {
    if (-not (Test-Path (Join-Path $root $f))) { throw "Missing $f. Run 'npm run fetch-models' in $root first." }
}

dotnet run --project "$root\windows\CourtVoiceTranslationSystem.Tests" -c Release
if ($LASTEXITCODE -ne 0) { throw "Core checks failed" }

if (Test-Path $out) { Remove-Item -Recurse -Force $out }
dotnet publish "$root\windows\CourtVoiceTranslationSystem\CourtVoiceTranslationSystem.csproj" -c Release -r $rid --self-contained true `
    -p:PublishReadyToRun=true -o $out
if ($LASTEXITCODE -ne 0) { throw "Publish failed" }

$size = (Get-ChildItem $out -Recurse | Measure-Object Length -Sum).Sum / 1MB
Write-Host ("`nBuilt {0} ({1:N0} MB). Run {0}\CourtVoiceTranslationSystem.exe, or make an installer with windows\installer.iss." -f $out, $size)
