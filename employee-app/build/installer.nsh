!ifdef BUILD_UNINSTALLER
  Var AdminAuthDialog
  Var AdminAuthInput
  Var AdminAuthStatus
  Var AdminPwValue
  Var AdminVerified

  !macro customUnInit
    StrCpy $AdminVerified "0"
    ${If} ${Silent}
      ${IfNot} ${isUpdated}
        SetErrorLevel 5
        Quit
      ${EndIf}
    ${EndIf}
  !macroend

  !macro customUnWelcomePage
    !include "nsDialogs.nsh"

    UninstPage custom un.AdminAuthPageCreate un.AdminAuthPageLeave
    !insertmacro MUI_UNPAGE_WELCOME

    Function un.AdminAuthPageCreate
      ${If} ${isUpdated}
        Abort
      ${EndIf}
      ${If} $AdminVerified == "1"
        Abort
      ${EndIf}

      !insertmacro MUI_HEADER_TEXT "Admin Authorization Required" "Enter the TRIPOLY Studio Admin Password to uninstall TRIPOLY Employee."

      nsDialogs::Create 1018
      Pop $AdminAuthDialog
      ${If} $AdminAuthDialog == error
        Abort
      ${EndIf}

      ${NSD_CreateLabel} 0 8u 100% 24u "Uninstalling TRIPOLY Employee requires authorization from your studio administrator. Please enter the Admin password below to continue:"
      Pop $0

      ${NSD_CreateLabel} 0 40u 100% 12u "Admin Password:"
      Pop $0

      ${NSD_CreatePassword} 0 54u 100% 14u ""
      Pop $AdminAuthInput

      ${NSD_CreateLabel} 0 76u 100% 24u ""
      Pop $AdminAuthStatus

      ${NSD_SetFocus} $AdminAuthInput
      nsDialogs::Show
    FunctionEnd

    Function un.AdminAuthPageLeave
      ${NSD_GetText} $AdminAuthInput $AdminPwValue
      ${If} $AdminPwValue == ""
        MessageBox MB_ICONEXCLAMATION|MB_OK "Please enter the Admin password to uninstall."
        Abort
      ${EndIf}

      ${NSD_SetText} $AdminAuthStatus "Verifying Admin password with TRIPOLY server..."

      StrCpy $1 $AdminPwValue
      System::Call 'Kernel32::SetEnvironmentVariable(t "TRIPOLY_UNINST_PW", t r1)'
      StrCpy $1 ""

      nsExec::ExecToStack `"$SYSDIR\WindowsPowerShell\v1.0\powershell.exe" -NoProfile -NonInteractive -ExecutionPolicy Bypass -Command "[Net.ServicePointManager]::SecurityProtocol=[Net.SecurityProtocolType]::Tls12; $$pw=$$env:TRIPOLY_UNINST_PW; $$u='https://employee-api.theboxsync.com'; $$p=Join-Path $$env:APPDATA 'tripoly-employee\client_settings.json'; if(Test-Path $$p){try{$$c=Get-Content $$p -Raw|ConvertFrom-Json; if($$c.server_url){$$u=$$c.server_url.TrimEnd('/')}}catch{}}; try{$$r=Invoke-RestMethod -Uri ($$u+'/api/admin/login') -Method Post -ContentType 'application/json' -Body (@{password=$$pw}|ConvertTo-Json -Compress) -TimeoutSec 10; if($$r.token){exit 0}else{exit 2}}catch{$$code=0; try{$$code=[int]$$_.Exception.Response.StatusCode}catch{}; if($$code -eq 401 -or $$code -eq 400){exit 2}; exit 3}"`
      Pop $0
      Pop $1

      System::Call 'Kernel32::SetEnvironmentVariable(t "TRIPOLY_UNINST_PW", i 0)'
      StrCpy $AdminPwValue ""

      ${If} $0 == 0
        StrCpy $AdminVerified "1"
        ${NSD_SetText} $AdminAuthStatus "Verified."
      ${ElseIf} $0 == 2
        ${NSD_SetText} $AdminAuthStatus "Incorrect Admin password."
        MessageBox MB_ICONSTOP|MB_OK "Incorrect Admin password. Uninstall blocked."
        Abort
      ${Else}
        ${NSD_SetText} $AdminAuthStatus "Could not reach TRIPOLY server for verification."
        MessageBox MB_ICONSTOP|MB_OK "Unable to verify Admin password with TRIPOLY server. Please check your network connection and try again."
        Abort
      ${EndIf}
    FunctionEnd
  !macroend
!endif
