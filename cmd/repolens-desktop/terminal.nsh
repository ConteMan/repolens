!macro customInstall
  IfSilent terminal_done
  MessageBox MB_YESNO|MB_DEFBUTTON2 "Enable the repolens command for the current user?" IDNO terminal_done
  ExecWait '"$INSTDIR\Repolens.exe" -terminal enable' $0
  IntCmp $0 0 terminal_done
  MessageBox MB_OK "The terminal command could not be enabled. Open App Settings to see the existing command or retry."
  terminal_done:
!macroend

!macro customUnInstall
  ExecWait '"$INSTDIR\Repolens.exe" -terminal disable' $0
!macroend
