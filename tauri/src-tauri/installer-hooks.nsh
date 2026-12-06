; Registers ViewPDF (Tauri build) as a PDF application, so Windows gives it its own
; page under Settings > Apps > Default apps, as build/installer.nsh does for the
; Electron build. Windows itself decides the default: this only makes ViewPDF eligible.
; The names (ViewPDFTauri.File, ViewPDFTauri) differ from the Electron build's, so
; installing or removing one never touches the other. The name shown is "ViewPDF".
!macro NSIS_HOOK_POSTINSTALL
  WriteRegStr SHCTX "Software\Classes\.pdf\OpenWithProgids" "ViewPDFTauri.File" ""
  WriteRegStr SHCTX "Software\ViewPDFTauri\Capabilities" "ApplicationName" "ViewPDF"
  WriteRegStr SHCTX "Software\ViewPDFTauri\Capabilities" "ApplicationDescription" "Visualizzatore PDF veloce e minimale"
  WriteRegStr SHCTX "Software\ViewPDFTauri\Capabilities" "ApplicationIcon" "$INSTDIR\${MAINBINARYNAME}.exe,0"
  WriteRegStr SHCTX "Software\ViewPDFTauri\Capabilities\FileAssociations" ".pdf" "ViewPDFTauri.File"
  WriteRegStr SHCTX "Software\RegisteredApplications" "ViewPDFTauri" "Software\ViewPDFTauri\Capabilities"
  System::Call 'shell32::SHChangeNotify(i 0x08000000, i 0, p 0, p 0)'
!macroend

!macro NSIS_HOOK_POSTUNINSTALL
  DeleteRegValue SHCTX "Software\Classes\.pdf\OpenWithProgids" "ViewPDFTauri.File"
  DeleteRegValue SHCTX "Software\RegisteredApplications" "ViewPDFTauri"
  DeleteRegKey SHCTX "Software\ViewPDFTauri"
  ; the quick start (main.rs) writes this at every start while it is on
  DeleteRegValue HKCU "Software\Microsoft\Windows\CurrentVersion\Run" "ViewPDF Tauri"
  System::Call 'shell32::SHChangeNotify(i 0x08000000, i 0, p 0, p 0)'
!macroend
