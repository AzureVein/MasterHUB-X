; The HID transport is a separate program that closes a moment after the application.
; Until then Windows does not allow its file to be replaced or deleted.
!macro WaitForTransport
  !insertmacro CheckIfAppIsRunning "$INSTDIR\${MAINBINARYNAME}.exe" "${PRODUCTNAME}"
  ${If} ${FileExists} "$INSTDIR\hardware-transport-windows.exe"
    ${For} $R8 1 50
      ClearErrors
      FileOpen $R9 "$INSTDIR\hardware-transport-windows.exe" a
      ${IfNot} ${Errors}
        FileClose $R9
        ${Break}
      ${EndIf}
      Sleep 200
    ${Next}
    ClearErrors
  ${EndIf}
!macroend

!macro NSIS_HOOK_PREINSTALL
  !insertmacro WaitForTransport
!macroend

!macro NSIS_HOOK_PREUNINSTALL
  !insertmacro WaitForTransport
  ; An update keeps the start with Windows.
  ${If} $UpdateMode <> 1
    nsExec::Exec '"$INSTDIR\${MAINBINARYNAME}.exe" --forget-autostart'
    Pop $R9
  ${EndIf}
!macroend
