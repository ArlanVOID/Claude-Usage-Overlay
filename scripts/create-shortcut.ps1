# Creates the "Claude Usage Overlay" launcher (with logo.ico) in the project folder
# and on the Desktop.
$dir = Split-Path -Parent $PSScriptRoot
$sh = New-Object -ComObject WScript.Shell
$targets = @($dir, [Environment]::GetFolderPath('Desktop'))
foreach ($folder in $targets) {
  $path = Join-Path $folder 'Claude Usage Overlay.lnk'
  $lnk = $sh.CreateShortcut($path)
  $lnk.TargetPath = "$env:WINDIR\System32\wscript.exe"
  $lnk.Arguments = "`"$dir\Iniciar Overlay.vbs`""
  $lnk.WorkingDirectory = $dir
  $lnk.IconLocation = "$dir\logo.ico,0"
  $lnk.Description = "Claude Usage Overlay"
  $lnk.Save()
  Write-Host "Atalho criado: $path"
}
# Refresh Explorer's icon cache so the new logo shows up right away.
& "$env:WINDIR\System32\ie4uinit.exe" -show 2>$null
