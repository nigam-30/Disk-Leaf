; DiskLeaf NSIS Installer Hooks

!macro NSIS_HOOK_POSTINSTALL
  DetailPrint "Setting up LaTeX compilers (Tectonic, pdfLaTeX, XeLaTeX, LuaLaTeX) and core libraries in $INSTDIR..."
  nsExec::ExecToLog 'powershell.exe -NoProfile -ExecutionPolicy Bypass -WindowStyle Hidden -File "$INSTDIR\scripts\install-latex-libs.ps1" -InstallDir "$INSTDIR"'
!macroend
