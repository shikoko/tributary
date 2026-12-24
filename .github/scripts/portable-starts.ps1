# Checks the portable version for Windows as someone gets it: unpacked into a folder of their
# own (with a space in its name), it's the program, the licences and the data folder, and its
# window opens and stays open. It keeps its settings in the data folder and nothing in the
# user's folder, runs beside a copy whose data folder was deleted, and still has its settings
# once a new version is unpacked over it.
#
#   .github/scripts/portable-starts.ps1 <the .zip>
param([Parameter(Mandatory)][string]$Zip)
$ErrorActionPreference = "Stop"

function Stop-Check([string]$Why) {
  Write-Output "::error::$Why"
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

# Whether something becomes true within this many seconds.
function Wait-Until([int]$Seconds, [scriptblock]$Condition) {
  $until = (Get-Date).AddSeconds($Seconds)
  while (-not (& $Condition)) {
    if ((Get-Date) -gt $until) { return $false }
    Start-Sleep -Milliseconds 500
  }
  return $true
}

# What's in a folder, by name. A copy without its data folder has only the rest.
$rest = "LICENSE, THIRD_PARTY_NOTICES.txt, tributary.exe"
function Get-Contents([string]$Folder) { (Get-ChildItem $Folder | Sort-Object Name).Name -join ", " }

# Where a copy keeps what it does: the icon's theme, once its page has loaded, in the app's
# settings folder, and the page's own settings in WebView2's.
$usual = @("$env:APPDATA\io.github.shikoko.tributary", "$env:LOCALAPPDATA\io.github.shikoko.tributary")
$settings = @("$($usual[0])\icon-theme", "$($usual[1])\EBWebView")
function Test-All([string[]]$Paths) { -not ($Paths | Where-Object { -not (Test-Path $_) }) }

$folder = Join-Path ([IO.Path]::GetTempPath()) "My programs\Tributary"
$carried = Join-Path ([IO.Path]::GetTempPath()) "USB stick\Tributary"
foreach ($copy in $folder, $carried) {
  Expand-Archive -LiteralPath $Zip -DestinationPath $copy
  if ((Get-Contents $copy) -ne "data, $rest") { Stop-Check "In it is $(Get-Contents $copy), not the program, the licences and the data folder." }
  if ((Get-Contents "$copy\data") -ne "README.txt") { Stop-Check "In its data folder is $(Get-Contents "$copy\data"), not only what it's for." }
}
Write-Output "In it: data, $rest"
Remove-Item -Recurse "$folder\data"
if ($usual | Where-Object { Test-Path $_ }) { Stop-Check "Tributary has settings on this machine already, so there's no telling where these copies keep theirs." }

# The one as it's unpacked first, while the user's folder has nothing of Tributary's.
$with = Start-Process "$carried\tributary.exe" -PassThru
if (-not (Wait-Until 60 { $with.HasExited -or (Test-Window $with.Id "Tributary") }) -or $with.HasExited) { Stop-Check "As it's unpacked, Tributary's window didn't open within a minute." }
if (-not (Wait-Until 60 { Test-All "$carried\data\icon-theme", "$carried\data\EBWebView" })) { Stop-Check "Its settings aren't in the data folder, which has: $(Get-Contents "$carried\data")." }
$elsewhere = $usual | Where-Object { Test-Path $_ }
if ($elsewhere) { Stop-Check "As it's unpacked, it still made $elsewhere." }
Write-Output "As it's unpacked: its window opened, and its settings are in the data folder ($(Get-Contents "$carried\data")), with none in the user's folder."

# The one without, while the other is open: a window of its own, and settings in the usual place.
$without = Start-Process "$folder\tributary.exe" -PassThru
if (-not (Wait-Until 60 { $without.HasExited -or (Test-Window $without.Id "Tributary") })) { Stop-Check "Tributary's window didn't open within a minute." }
if ($without.HasExited) { Stop-Check "Tributary ended by itself (exit code $($without.ExitCode))." }
if (-not (Wait-Until 60 { Test-All $settings })) { Stop-Check "Without a data folder, its settings aren't in the user's folder." }
if ((Get-Contents $folder) -ne $rest) { Stop-Check "It left something beside the program: $(Get-Contents $folder)." }

# Started again, a copy shows the window it has open, and ends.
$again = Start-Process "$carried\tributary.exe" -PassThru
if (-not (Wait-Until 30 { $again.HasExited })) { Stop-Check "Started twice from the same folder, it runs twice." }

Start-Sleep -Seconds 10
foreach ($tributary in $with, $without) {
  if ($tributary.HasExited) { Stop-Check "Tributary ended by itself (exit code $($tributary.ExitCode))." }
  if (-not (Test-Window $tributary.Id "Tributary")) { Stop-Check "Tributary's window opened, and was gone 10 seconds later." }
  Stop-Process -Id $tributary.Id
}
Write-Output "Tributary's window opened, and was still open 10 seconds later, with and without its data folder."

# A new version, unpacked over the old one: the settings are as they were, and it opens.
$kept = Get-Contents "$carried\data"
$theme = Get-Content "$carried\data\icon-theme"
if (-not (Wait-Until 30 { try { Expand-Archive -LiteralPath $Zip -DestinationPath $carried -Force -ErrorAction Stop; $true } catch { $false } })) { Stop-Check "It can't be unpacked over the old one." }
if ((Get-Contents "$carried\data") -ne $kept -or (Get-Content "$carried\data\icon-theme") -ne $theme) { Stop-Check "Unpacking it over the old one changed the settings: $(Get-Contents "$carried\data")." }
$updated = Start-Process "$carried\tributary.exe" -PassThru
if (-not (Wait-Until 60 { $updated.HasExited -or (Test-Window $updated.Id "Tributary") }) -or $updated.HasExited) { Stop-Check "Unpacked over the old one, Tributary's window didn't open within a minute." }
Stop-Process -Id $updated.Id
Write-Output "Unpacked over the old one, it opens with the same settings."
