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

# Asked of Windows itself: the process's MainWindowTitle can be the invisible window that a
# second copy of Tributary sends its folder to (tauri-plugin-single-instance's, "…-siw"), which
# is there before Tributary's own, and without it.
Add-Type -Namespace Native -Name Windows -MemberDefinition @'
[DllImport("user32.dll", CharSet = CharSet.Unicode)]
public static extern IntPtr FindWindowExW(IntPtr parent, IntPtr after, string type, string title);
[DllImport("user32.dll")]
public static extern bool IsWindowVisible(IntPtr window);
[DllImport("user32.dll")]
public static extern uint GetWindowThreadProcessId(IntPtr window, out uint process);
'@
function Test-Window([int]$Process, [string]$Title) {
  $window = [IntPtr]::Zero
  while ($true) {
    $window = [Native.Windows]::FindWindowExW([IntPtr]::Zero, $window, [NullString]::Value, $Title)
    if ($window -eq [IntPtr]::Zero) { return $false }
    [uint32]$owner = 0
    [void][Native.Windows]::GetWindowThreadProcessId($window, [ref]$owner)
    if ($owner -eq $Process -and [Native.Windows]::IsWindowVisible($window)) { return $true }
  }
}

$tributary = Start-Process (Join-Path $folder "tributary.exe") -PassThru
$until = (Get-Date).AddSeconds(60)
while (-not $tributary.HasExited -and -not (Test-Window $tributary.Id "Tributary") -and (Get-Date) -lt $until) {
  Start-Sleep -Milliseconds 500
}
$opened = Test-Window $tributary.Id "Tributary"
Start-Sleep -Seconds 10
if ($tributary.HasExited) {
  Write-Output "::error::Tributary ended by itself (exit code $($tributary.ExitCode))."
  exit 1
}
$open = Test-Window $tributary.Id "Tributary"
Stop-Process -Id $tributary.Id
if (-not $opened) {
  Write-Output "::error::Tributary's window didn't open within a minute."
  exit 1
}
if (-not $open) {
  Write-Output "::error::Tributary's window opened, and was gone 10 seconds later."
  exit 1
}
Write-Output "Tributary's window opened, and was still open 10 seconds later."
