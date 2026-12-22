# Checks the portable version for Windows as someone gets it: unpacked into a folder of their
# own (with a space in its name), it's the program and the licences, and its window opens and
# stays open.
#
#   .github/scripts/portable-starts.ps1 <the .zip>
param([Parameter(Mandatory)][string]$Zip)
$ErrorActionPreference = "Stop"

$folder = Join-Path ([IO.Path]::GetTempPath()) "My programs\Tributary"
Expand-Archive -LiteralPath $Zip -DestinationPath $folder
$files = (Get-ChildItem $folder -Recurse | Sort-Object Name).Name -join ", "
Write-Output "In it: $files"
if ($files -ne "LICENSE, THIRD_PARTY_NOTICES.txt, tributary.exe") {
  Write-Output "::error::That isn't the program and the licences."
  exit 1
}

$tributary = Start-Process (Join-Path $folder "tributary.exe") -PassThru
$until = (Get-Date).AddSeconds(60)
while (-not $tributary.HasExited -and -not $tributary.MainWindowTitle -and (Get-Date) -lt $until) {
  Start-Sleep -Milliseconds 500
  $tributary.Refresh()
}
$title = $tributary.MainWindowTitle
Start-Sleep -Seconds 10
if ($tributary.HasExited) {
  Write-Output "::error::Tributary ended by itself (exit code $($tributary.ExitCode))."
  exit 1
}
Stop-Process -Id $tributary.Id
if (-not $title) {
  Write-Output "::error::Tributary's window didn't open within a minute."
  exit 1
}
Write-Output "Its window opened ($title), and was still open 10 seconds later."
