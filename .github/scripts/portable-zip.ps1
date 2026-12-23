# Makes the portable version for Windows: a .zip of the program and the licences installed
# beside it.
#
#   .github/scripts/portable-zip.ps1 <tributary.exe> <the .zip to make>
#
# Nothing else goes in it: Tributary tells an installed copy by the uninstaller beside it
# (src-tauri/src/updates/portable.rs).
param([Parameter(Mandatory)][string]$Program, [Parameter(Mandatory)][string]$Zip)
$ErrorActionPreference = "Stop"

New-Item -ItemType Directory -Force -Path (Split-Path $Zip) | Out-Null
Compress-Archive -Path $Program, LICENSE, THIRD_PARTY_NOTICES.txt -DestinationPath $Zip -CompressionLevel Optimal
Get-Item $Zip | Format-Table Name, Length
