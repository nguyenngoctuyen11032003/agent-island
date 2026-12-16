; Agent Island — tùy biến trình cài/gỡ NSIS (Agent G).
; Dùng bằng electron-builder.yml:  nsis: { include: packaging/installer.nsh }  (đề xuất trong NOTES/release.md).
; Macro customInstall / customUnInstall và cờ ${isUpdated} do mẫu NSIS của electron-builder cung cấp
; (node_modules/app-builder-lib/templates/nsis/{installSection,uninstaller}.nsh).

!macro customInstall
  ; Script dọn hook dùng khi gỡ cài đặt (chạy bằng chính Agent Island.exe ở chế độ Node).
  File "/oname=$INSTDIR\resources\uninstall-cleanup.cjs" "${PROJECT_DIR}\packaging\uninstall-cleanup.cjs"
!macroend

!macro customUnInstall
  ; Khi CẬP NHẬT, electron-builder chạy trình gỡ của bản cũ với --updated: không đụng tự khởi động, hook hay dữ liệu.
  ${ifNot} ${isUpdated}
    ; Tự khởi động: Electron ghi HKCU\...\Run với tên = AppUserModelId (= appId).
    DeleteRegValue HKCU "Software\Microsoft\Windows\CurrentVersion\Run" "${APP_ID}"
    DeleteRegValue HKCU "Software\Microsoft\Windows\CurrentVersion\Explorer\StartupApproved\Run" "${APP_ID}"

    ; Hỏi trước khi gỡ hook (mặc định: KHÔNG). Gỡ im lặng (/S) → giữ nguyên.
    ${If} ${Cmd} `MessageBox MB_YESNO|MB_ICONQUESTION|MB_DEFBUTTON2 "Gỡ cả hook của Agent Island khỏi Claude Code (~/.claude/settings.json) và Codex (~/.codex/hooks.json)?$\r$\n$\r$\nChỉ gỡ đúng mục của Agent Island, có bản sao lưu.$\r$\n$\r$\nRemove Agent Island hooks from Claude Code and Codex too?" /SD IDNO IDYES`
      System::Call 'Kernel32::SetEnvironmentVariable(t "ELECTRON_RUN_AS_NODE", t "1")'
      nsExec::ExecToLog '"$INSTDIR\${APP_EXECUTABLE_FILENAME}" "$INSTDIR\resources\uninstall-cleanup.cjs" --hooks'
      Pop $0
      System::Call 'Kernel32::SetEnvironmentVariable(t "ELECTRON_RUN_AS_NODE", i 0)'
      DetailPrint "Gỡ hook: mã thoát $0"
    ${EndIf}

    ; Hỏi trước khi xóa dữ liệu (mặc định: GIỮ).
    ${If} ${Cmd} `MessageBox MB_YESNO|MB_ICONQUESTION|MB_DEFBUTTON2 "Xóa cả dữ liệu của Agent Island (cài đặt, lịch sử, nhật ký trong ~/.agent-island)?$\r$\n$\r$\nChọn Không để giữ lại khi cài lại sau này.$\r$\n$\r$\nAlso delete Agent Island data (~/.agent-island)?" /SD IDNO IDYES`
      RMDir /r "$PROFILE\.agent-island"
      SetShellVarContext current
      RMDir /r "$APPDATA\${PRODUCT_NAME}"
    ${EndIf}
  ${endIf}
!macroend
