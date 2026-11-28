; DiskLeaf NSIS Installer Hooks

!macro NSIS_HOOK_POSTINSTALL
  DetailPrint "Setting up LaTeX engine (Tectonic) and Overleaf/Prism core libraries..."
  nsExec::ExecToLog 'powershell.exe -NoProfile -ExecutionPolicy Bypass -WindowStyle Hidden -File "$INSTDIR\scripts\install-latex-libs.ps1"'
!macroend
