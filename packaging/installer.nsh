; Agent Island — tùy biến trình cài/gỡ NSIS (Agent G; Gói 12 / g12-install rà lại và bổ sung).
; Dùng bằng electron-builder.yml:  nsis: { include: packaging/installer.nsh }  (đề xuất trong NOTES/release.md).
; Macro customUnInstall và cờ ${isUpdated} do mẫu NSIS của electron-builder cung cấp
; (node_modules/app-builder-lib/templates/nsis/{installSection,uninstaller}.nsh). Hành vi và cách kiểm: docs/uninstall.md, NOTES/g12-install.md.
;
; Gỡ cài đặt (KHÔNG chạy khi cập nhật):
;   1. Xóa mục khởi động cùng Windows (HKCU\...\Run và StartupApproved\Run, tên giá trị = AppUserModelId = appId).
;   2. HỎI gỡ hook khỏi Claude Code / Codex (mặc định KHÔNG). Gỡ im lặng (/S): giữ, trừ khi truyền --remove-hooks.
;   3. HỎI xóa dữ liệu ~/.agent-island và %APPDATA%\Agent Island (mặc định GIỮ). Gỡ im lặng: giữ, trừ khi truyền --delete-app-data.
;   4. Chọn xóa dữ liệu mà giữ hook → để lại "bia mộ" ~/.agent-island/hook.js, codex-hook.js và hook.ps1 (thoát 0, không in gì) để agent không báo lỗi mỗi sự kiện.
; Tiến trình của app được trình gỡ của electron-builder đóng TRƯỚC macro này (CHECK_APP_RUNNING); các helper PowerShell tự thoát khi stdin đóng.

; Cài / cập nhật (sau khi chép tệp): nén tại chỗ bằng nén sẵn có của Windows (compact /EXE, Windows 10+): tệp giữ nguyên nội dung, chữ ký và mã băm,
; chỉ chiếm ít đĩa hơn (~287 MB còn ~164 MB); Windows tự giải nén khi đọc. Ổ không phải NTFS / Windows cũ: lệnh báo lỗi, bỏ qua, cài vẫn thành công.
; "\." ở cuối: $INSTDIR có thể kết thúc bằng "\" (cài im lặng /D=D:\X\), khi đó dấu ngoặc kép sẽ bị nuốt. /TIMEOUT: thời gian chờ không có đầu ra, không phải tổng.
!macro customInstall
  nsExec::Exec /TIMEOUT=120000 '"$SYSDIR\compact.exe" /C /A /I /F /EXE:XPRESS8K "/S:$INSTDIR\."'
  Pop $0
!macroend

!macro customUnInstall
  ; Khi CẬP NHẬT, electron-builder chạy trình gỡ của bản cũ với --updated: không đụng tự khởi động, hook hay dữ liệu.
  ${ifNot} ${isUpdated}
    ; Tự khởi động: Electron ghi HKCU\...\Run với tên = AppUserModelId (= appId), kèm cờ --autostart (src/main/autostart.ts).
    DeleteRegValue HKCU "Software\Microsoft\Windows\CurrentVersion\Run" "${APP_ID}"
    DeleteRegValue HKCU "Software\Microsoft\Windows\CurrentVersion\Explorer\StartupApproved\Run" "${APP_ID}"

    Var /GLOBAL aiHooksGone
    Var /GLOBAL aiDataGone
    StrCpy $aiHooksGone "0"
    StrCpy $aiDataGone "0"
    ${GetParameters} $R6

    ; Hook của agent: hỏi (mặc định KHÔNG). Có --remove-hooks (gỡ im lặng cho winget/IT) thì gỡ không hỏi.
    ClearErrors
    ${GetOptions} $R6 "--remove-hooks" $R7
    ${IfNot} ${Errors}
      StrCpy $aiHooksGone "1"
    ${ElseIf} ${Cmd} `MessageBox MB_YESNO|MB_ICONQUESTION|MB_DEFBUTTON2 "Gỡ cả hook của Agent Island khỏi Claude Code (~/.claude/settings.json) và Codex (~/.codex/hooks.json)?$\r$\n$\r$\nChỉ gỡ đúng mục của Agent Island, có bản sao lưu.$\r$\n$\r$\nRemove Agent Island hooks from Claude Code and Codex too?" /SD IDNO IDYES`
      StrCpy $aiHooksGone "1"
    ${EndIf}
    ${If} $aiHooksGone == "1"
      ; Fuse RunAsNode TẮT: chính app xử lý cờ (src/main/cleanup-cli.ts), gỡ hook rồi thoát.
      nsExec::ExecToLog '"$INSTDIR\${APP_EXECUTABLE_FILENAME}" --agent-island-cleanup-hooks'
      Pop $0
      DetailPrint "Gỡ hook: mã thoát $0"
    ${EndIf}

    ; Dữ liệu: hỏi (mặc định GIỮ). Có --delete-app-data thì xóa không hỏi.
    ClearErrors
    ${GetOptions} $R6 "--delete-app-data" $R7
    ${IfNot} ${Errors}
      StrCpy $aiDataGone "1"
    ${ElseIf} ${Cmd} `MessageBox MB_YESNO|MB_ICONQUESTION|MB_DEFBUTTON2 "Xóa cả dữ liệu của Agent Island (cài đặt, lịch sử, nhật ký trong ~/.agent-island)?$\r$\n$\r$\nChọn Không để giữ lại khi cài lại sau này.$\r$\n$\r$\nAlso delete Agent Island data (~/.agent-island)?" /SD IDNO IDYES`
      StrCpy $aiDataGone "1"
    ${EndIf}
    ${If} $aiDataGone == "1"
      RMDir /r "$PROFILE\.agent-island"
      SetShellVarContext current
      RMDir /r "$APPDATA\${PRODUCT_NAME}"
      ; Giữ hook mà xóa dữ liệu: để lại bia mộ hook.js (khớp TOMBSTONE_HOOK_JS trong src/core/startup-uninstall.ts; tests/install/nsis.test.ts đối chiếu).
      ${If} $aiHooksGone != "1"
        CreateDirectory "$PROFILE\.agent-island"
        ClearErrors
        FileOpen $0 "$PROFILE\.agent-island\hook.js" w
        ${IfNot} ${Errors}
          FileWrite $0 "// Agent Island da duoc go cai dat. Hook nay khong lam gi (thoat 0, khong in gi).$\r$\n"
          FileWrite $0 "process.exit(0);$\r$\n"
          FileClose $0
        ${EndIf}
        ; Codex trỏ tới codex-hook.js: cùng nội dung bia mộ.
        ClearErrors
        FileOpen $2 "$PROFILE\.agent-island\codex-hook.js" w
        ${IfNot} ${Errors}
          FileWrite $2 "// Agent Island da duoc go cai dat. Hook nay khong lam gi (thoat 0, khong in gi).$\r$\n"
          FileWrite $2 "process.exit(0);$\r$\n"
          FileClose $2
        ${EndIf}
        ; Bia mộ hook.ps1 cho máy không có Node.js (khớp TOMBSTONE_HOOK_PS1).
        ClearErrors
        FileOpen $1 "$PROFILE\.agent-island\hook.ps1" w
        ${IfNot} ${Errors}
          FileWrite $1 "# Agent Island da duoc go cai dat. Hook nay khong lam gi (thoat 0, khong in gi).$\r$\n"
          FileWrite $1 "exit 0$\r$\n"
          FileClose $1
        ${EndIf}
      ${EndIf}
    ${EndIf}
  ${endIf}
!macroend
