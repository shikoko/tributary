# Makes the portable version for Windows: a .zip of the program, the licences installed beside
# it, and the data folder it keeps its settings in (src-tauri/src/data_folder.rs).
#
#   .github/scripts/portable-zip.ps1 <tributary.exe> <the .zip to make>
#
# The folder has a text file that says what it's for, as some programs leave out an empty one.
# Nothing else goes in it, or unpacking a new version over the old one could replace settings.
# Nor does the installers' uninstaller go in the .zip: Tributary tells an installed copy by it
# (src-tauri/src/updates/portable.rs).
param([Parameter(Mandatory)][string]$Program, [Parameter(Mandatory)][string]$Zip)
$ErrorActionPreference = "Stop"

New-Item -ItemType Directory -Force -Path (Split-Path $Zip) | Out-Null
Compress-Archive -Path $Program, LICENSE, THIRD_PARTY_NOTICES.txt, src-tauri/windows/portable/data -DestinationPath $Zip -CompressionLevel Optimal
Get-Item $Zip | Format-Table Name, Length
