@echo off
setlocal
cd /d "%~dp0"

set "PYW="
if exist "%LOCALAPPDATA%\Python\pythoncore-3.15-64\pythonw.exe" (
  set "PYW=%LOCALAPPDATA%\Python\pythoncore-3.15-64\pythonw.exe"
) else (
  for /f "delims=" %%I in ('where pythonw 2^>nul') do (
    if not defined PYW set "PYW=%%I"
  )
)

if not defined PYW (
  echo Python 3 with pythonw.exe is required. Install Python from https://www.python.org/downloads/
  pause
  exit /b 1
)

start "" "%PYW%" -m employee_app.main
endlocal
