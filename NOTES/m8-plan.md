# M8 — kế hoạch và luật chơi cho các agent

Gói 8 (Prompt mục 12): Launcher, tập trung + việc cần làm + nhắc, ghi chú, clipboard + Shelf, công cụ nhanh. Hợp đồng chung: `src/core/m8-types.ts` (kiểu, hằng, cài đặt, nhóm kênh IPC) — đọc trước. Mảnh cài đặt `lnc/focus/tasks/notes/clip/shelf/quick` (`src/main/settings-fragments/*.ts`), khung feature `src/main/features/{lnc,focus,task,rmd,note,clip,shf,qt}.ts` đã đăng ký sẵn (features/index.ts, preload NAMESPACES, global.d.ts). Mẫu tham khảo: `NOTES/m7-plan.md`.

## Luật chung (mọi agent)
1. Chỉ sửa file trong **vùng của mình**. File chung (`App.tsx`, `Expanded.tsx`, `island.css`, `Settings.tsx`, `main/index.ts`, `preload.ts`, `settings.ts`, `settings-fragments/index.ts`, `features/index.ts`, `modules/index.ts`, `tabs-registry.ts`, `i18n.ts`, `global.d.ts`, `m8-types.ts`, `app/hotkeys.ts`, `app/context.ts`, `package.json`, README…) **do người tích hợp sửa**: ghi đoạn code cần thêm vào mục "YÊU CẦU CHO NGƯỜI TÍCH HỢP" trong `NOTES/<vùng>.md`. Cần thêm trường vào mảnh cài đặt/`m8-types.ts`? Chỉ sửa mảnh cài đặt của vùng mình (file `settings-fragments/<ns>.ts`) nếu cần trường mới và ghi rõ trong NOTES; không đổi tên/xóa trường có sẵn.
2. Tính năng mới mặc định TẮT hoặc nhẹ nhất; giữ nguyên hành vi đang ổn định. **Không tốn CPU khi không dùng** (không timer/poll chạy khi tắt/rảnh; đo hoặc test bằng đồng hồ giả).
3. Không đổi giấy phép, không telemetry, không mạng ngoài trừ khi tính năng đó nói rõ và người dùng bật, không lưu khóa/token vào repo/log, không thêm phụ thuộc npm (nếu thật cần ghi NOTES kèm giấy phép, KHÔNG tự cài), không tự tạo tài khoản/OAuth client. Không quét ổ đĩa chưa được phép.
4. CSS: `var(--ai-*)`; không viết cứng #hex/rgb()/px cho màu/khoảng cách trong code mới; chỉ animate `transform`/`opacity`; lớp CSS mới có tiền tố riêng của vùng (không trùng lớp lõi: `tests/integrate/cross-check.test.ts`). File CSS tính năng đặt ở `src/renderer/styles/<vùng>.css` (tự nạp). Nút chỉ có icon cần `aria-label` + tooltip (`IconButton`). Không emoji/ký tự đặc biệt làm icon. Chuỗi hiển thị qua i18n tự chứa `defineNs` (vi + en), không viết cứng; gate màu/ký tự: `tests/design-gates`.
5. Test: viết test cho lõi thuần trước (lõi không import `electron`; đường dẫn, fs, đồng hồ truyền vào). **Chỉ chạy test của vùng mình + `npm run typecheck`** (không chạy toàn bộ vitest). Lệnh (Bash): `D=$(pwd -W | sed 's#^d:#D:#'); cd "$D" && npx vitest run tests/<vùng>`; ghi kết quả vào file nếu dài.
6. Commit tiếng Việt (`feat(...)`, `test(...)`, `docs(...)`), **không ghi công AI, không Co-Authored-By**. Đẩy: `git push origin HEAD:feat/<tên-nhánh>`. Không mở PR, không merge, không `push --force`.
7. Cuối việc viết `NOTES/<vùng>.md`: đã làm, đã chạy thật (✅) hay chưa (⚠️), API, giới hạn, YÊU CẦU CHO NGƯỜI TÍCH HỢP. Chỉ ghi ✅ khi đã chạy thật và thấy kết quả đúng.
8. Không động bản Agent Island đã cài của người dùng, `~/.claude`, `~/.codex`, `~/.agent-island`, clipboard thật chứa dữ liệu của người dùng (thử clipboard chỉ với dữ liệu giả của bạn và khôi phục sau). Thử app: `AGENT_ISLAND_HOME` + `--user-data-dir` tạm, cổng khác, thoát bằng CDP `Browser.close`.
9. Kênh IPC: `f.handle("<ns>:<tên>", …)` với tham số `unknown` được kiểm chặt (kiểu, độ dài, whitelist). Sự kiện: `f.send/broadcast("<ns>:<tên>", dữ liệu)`.
10. Phím tắt toàn cục mới: theo mẫu `features/input.ts` (`applyXxxHotkey()` idempotent, tự đăng ký lại khi cài đặt đổi; người tích hợp gọi cuối `registerHotkeys()`). Phải báo xung đột (`isValidAccelerator` + thử `globalShortcut.register`).

## Vùng (mỗi vùng một nhánh `feat/tools-<tên>`)
| Nhánh | Sở hữu |
| --- | --- |
| tools-launcher | `src/core/lnc-*.ts` (parser tiền tố, đổi đơn vị, múi giờ, frecency, gộp nhóm ≤ 8 dòng), `src/main/launcher*.ts`, `src/main/launcher/**`, `src/main/app/ipc-launcher.ts`, `src/main/features/lnc.ts`, `src/core/launcher.ts`, `tests/launcher*/**` + `tests/launcher*.test.ts`, `NOTES/tools-launcher.md` |
| tools-launcher-ui | `src/renderer/Launcher.tsx`, `src/renderer/launcher/**`, `src/renderer/launcher-main.tsx`, `launcher.html` nếu có, `src/renderer/styles/launcher.css`, `tests/launcher-ui/**`, `NOTES/tools-launcher-ui.md` |
| tools-focus | `src/core/focus-*.ts`, `src/main/focus/**`, `src/main/modules/pomodoro.ts`, `src/main/features/focus.ts`, `src/renderer/focus/**`, `src/renderer/styles/focus.css`, `tests/focus/**`, `NOTES/tools-focus.md` |
| tools-tasks | `src/core/task-*.ts`, `src/main/tasks/**`, `src/main/features/task.ts`, `src/renderer/tasks/**`, `src/renderer/styles/tasks.css`, `tests/tasks/**`, `NOTES/tools-tasks.md` (kèm nguồn Google Tasks/Microsoft To Do dạng adapter + `fetch` truyền vào, thử bằng máy chủ giả; KHÔNG đăng nhập thật) |
| tools-remind | `src/core/rmd-*.ts` (phân tích "nhắc tôi 3 giờ chiều", "nhắc khi tôi mở VS Code", vi + en), `src/main/remind/**`, `src/main/features/rmd.ts`, `src/renderer/remind/**`, `src/renderer/styles/remind.css`, `tests/remind/**`, `NOTES/tools-remind.md` |
| tools-notes | `src/core/note-*.ts`, `src/main/notes/**`, `src/main/modules/notes.ts`, `src/main/features/note.ts`, `src/renderer/notes/**`, `src/renderer/styles/notes.css`, `tests/notes/**`, `NOTES/tools-notes.md` (ghi nhanh, thẻ theo ứng dụng, xuất, ghi âm bằng module voice) |
| tools-clip | `src/core/clip-*.ts` (kể cả `clip-private.ts`), `src/main/clip/**`, `src/main/modules/clipboard.ts`, `src/main/features/clip.ts`, `src/renderer/clip/**`, `src/renderer/styles/clip.css`, `tests/clip/**`, `NOTES/tools-clip.md` |
| tools-shelf | `src/main/shelf.ts`, `src/main/shelf/**`, `src/main/app/ipc-shelf.ts`, `src/main/features/shf.ts`, `src/renderer/ShelfTab.tsx`, `src/renderer/shelf/**`, `src/renderer/styles/shelf.css`, `tests/shelf*/**` + `tests/shelf.test.ts`, `NOTES/tools-shelf.md` |
| tools-quick | `src/core/quick-*.ts` (đăng ký công cụ + nhóm, đổi đơn vị/múi giờ dùng lại từ `lnc-*` nếu có, nếu chưa thì tự có bản riêng), `src/main/quick/**`, `src/main/features/qt.ts`, `src/renderer/quick/**`, `src/renderer/ToolsTab.tsx`, `src/renderer/styles/quick.css`, `tests/quick/**`, `NOTES/tools-quick.md` |

Mỗi vùng cũng xuất một component cài đặt `src/renderer/<vùng>/<Tên>Settings.tsx` (nhận `{ vi, settings, onSettings }` như `PlacementSettings`) để người tích hợp ráp vào trang Cài đặt mới "Công cụ"; chuỗi i18n tự chứa.

## Việc của người tích hợp (không phải agent)
Nối `features/*.ts`, hotkeys, `modules/index.ts`, tabs-registry/dock, trang Cài đặt "Công cụ", dữ liệu `data.*` vào snapshot, `launcher.html` entry, test hiệu năng launcher (< 150 ms, 60 khung) và E2E cô lập, báo cáo `NOTES/report-M8.md`.
