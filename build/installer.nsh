; Registers ViewPDF as a PDF application, so Windows gives it its own page under
; Settings > Apps > Default apps. SHCTX follows the install mode.
; Windows itself decides the default: this only makes ViewPDF eligible.
; Tested on build 26300: a per-user registration did not appear in that list, a
; per-machine one did immediately. That is why package.json sets perMachine.
; Windows caches an app's display name with its ProgId: when the name changes, the
; ProgId must change too (ViewPDF.Document -> ViewPDF.File on 21/11/2026).
!macro customInstall
  WriteRegStr SHCTX "Software\Classes\.pdf\OpenWithProgids" "ViewPDF.File" ""
  WriteRegStr SHCTX "Software\ViewPDF\Capabilities" "ApplicationName" "ViewPDF"
  WriteRegStr SHCTX "Software\ViewPDF\Capabilities" "ApplicationDescription" "Visualizzatore PDF veloce e minimale"
  WriteRegStr SHCTX "Software\ViewPDF\Capabilities" "ApplicationIcon" "$INSTDIR\${APP_EXECUTABLE_FILENAME},0"
  WriteRegStr SHCTX "Software\ViewPDF\Capabilities\FileAssociations" ".pdf" "ViewPDF.File"
  WriteRegStr SHCTX "Software\RegisteredApplications" "ViewPDF" "Software\ViewPDF\Capabilities"
  System::Call 'shell32::SHChangeNotify(i 0x08000000, i 0, p 0, p 0)'
!macroend

!macro customUnInstall
  ; the ProgId used up to 21/11/2026, kept here so an upgrade removes it
  DeleteRegValue SHCTX "Software\Classes\.pdf\OpenWithProgids" "ViewPDF.Document"
  DeleteRegKey SHCTX "Software\Classes\ViewPDF.Document"
  DeleteRegValue SHCTX "Software\Classes\.pdf\OpenWithProgids" "ViewPDF.File"
  DeleteRegValue SHCTX "Software\RegisteredApplications" "ViewPDF"
  DeleteRegKey SHCTX "Software\ViewPDF"
  System::Call 'shell32::SHChangeNotify(i 0x08000000, i 0, p 0, p 0)'
!macroend
