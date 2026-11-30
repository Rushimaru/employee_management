$ErrorActionPreference = "Stop"
$RepoRoot = Split-Path -Parent $PSScriptRoot
Set-Location $RepoRoot

$PythonExe = Join-Path $env:LOCALAPPDATA "Python\pythoncore-3.15-64\python.exe"
if (-not (Test-Path $PythonExe)) {
    $PythonExe = "python"
}

Write-Host "Using Python: $PythonExe"
& $PythonExe -m pip install -r packaging\requirements-desktop.txt

Write-Host "Generating TRIPOLY brand .ico..."
$IconPath = & $PythonExe -c "from tripoly_core.ui_theme import ensure_brand_assets; print(ensure_brand_assets()['ico'])"

Write-Host "Building TRIPOLY_Employee.exe (GUI / System Tray, no CMD window)..."
& $PythonExe -m PyInstaller --noconfirm --clean --onefile --windowed `
    --name TRIPOLY_Employee `
    --icon $IconPath `
    --add-data "$RepoRoot\tripoly_core\assets;tripoly_core\assets" `
    --paths $RepoRoot `
    employee_app\main.py

Write-Host "Building TRIPOLY_Admin.exe (GUI, no CMD window)..."
& $PythonExe -m PyInstaller --noconfirm --clean --onefile --windowed `
    --name TRIPOLY_Admin `
    --icon $IconPath `
    --add-data "$RepoRoot\tripoly_core\assets;tripoly_core\assets" `
    --paths $RepoRoot `
    admin_app\main.py

Write-Host "Done! Executables created in $RepoRoot\dist"
