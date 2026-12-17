# M9 — kế hoạch và luật chơi cho các agent

Gói 9 (Prompt mục 13): Live Activity API và plugin. Hợp đồng chung: `src/core/m9-types.ts` (kiểu, hằng, giới hạn, mã lỗi, route, kênh IPC, cài đặt) — đọc trước. Mảnh cài đặt `la` (`src/main/settings-fragments/la.ts`), khung feature `src/main/features/la.ts` (tiền tố IPC `la:`) đã đăng ký sẵn. Mẫu tham khảo: `NOTES/m8-plan.md` (luật chung 1–10 áp dụng nguyên văn, đọc lại).

## Thiết kế (đã chốt, đừng đổi)
- Cổng chỉ nghe `127.0.0.1`, mặc định TẮT; token riêng mỗi plugin (`ail_…`, chỉ lưu băm SHA-256), thu hồi được; vượt giới hạn thì loại + ghi log (không chứa token/nội dung), không treo island.
- Chỉ nhận **dữ liệu hiển thị** và trả lại nút người dùng bấm (cần quyền `actions.callback`). Không chạy lệnh, không đọc tệp, không HTML (văn bản thuần), SVG icon qua bộ lọc.
- **Plugin dữ liệu thuần**: M9 KHÔNG chạy mã của plugin trong island (chưa có cách ly thật → ghi rõ giới hạn). "Gói kèm manifest" = `manifest.json` khai tên/quyền, người dùng duyệt quyền rồi nhận token; plugin tự chạy ngoài island và gọi API.
- Tích hợp mẫu = "connector" nội bộ (`LaConnector`), mặc định TẮT, chạy dưới supervisor (tối đa `LA_CONNECTOR_MAX_RESTARTS`, rồi tắt + hiện lý do). Bí mật qua `LaSecretStore` (safeStorage), KHÔNG vào settings/log/báo cáo.
- Không phụ thuộc npm mới (không `ws`, không `fast-check`): WebSocket máy chủ tự viết theo RFC 6455 (chỉ khung văn bản, mask client, giới hạn kích thước), WebSocket client dùng `WebSocket` toàn cục của Node 22; fuzz dùng bộ sinh số giả ngẫu nhiên có hạt giống.
- Trọng tài chỉ cho hai chip **khác module**: mọi activity của Live Activity cùng module `liveactivity`, nên chỉ một cái lên viên thuốc, phần còn lại vào chấm số; danh sách đầy đủ ở tab "Live".

## Giai đoạn
**Giai đoạn 1 (song song):** la-core, la-ui, la-cli, la-int-ci, la-int-obs, la-int-jira.
**Giai đoạn 2 (sau khi la-core đã đẩy):** la-server, la-docs. Hai agent này bắt đầu bằng `git fetch origin && git merge origin/feat/la-core` rồi dùng chính lõi thật.

## Vùng (mỗi vùng một nhánh `feat/la-<tên>`)
| Nhánh | Sở hữu |
| --- | --- |
| la-core | `src/core/la-*.ts` (la-schema, la-svg, la-limits, la-store, la-token, la-manifest, la-url, la-map), `tests/la-core/**` (gồm fuzz), `NOTES/la-core.md` |
| la-server | `src/main/la/**` (server, ws, registry, service, supervisor, protocol, module, secrets), `src/main/features/la.ts`, `tests/la-server/**`, `NOTES/la-server.md` |
| la-cli | `src/cli/island.ts`, `src/cli/island-*.ts`, `tests/la-cli/**`, `NOTES/la-cli.md` (CLI `island push|remove|list|ping`; bin `island` do người tích hợp thêm vào package.json) |
| la-ui | `src/renderer/live/**`, `src/renderer/tabs/live.tsx`, `src/renderer/styles/live.css`, `src/renderer/Pill.tsx` (chỉ phần vẽ `summary.progress`), `tests/la-ui/**`, `NOTES/la-ui.md` |
| la-int-ci | `src/core/lai-ci-*.ts`, `src/core/lai-dl-*.ts`, `src/main/la-int/ci/**`, `src/main/la-int/downloads/**`, `src/renderer/la-int/ci/**`, `src/renderer/la-int/downloads/**`, `tests/la-int-ci/**`, `NOTES/la-int-ci.md` (connector `ci` GitHub Actions + GitLab webhook có kiểm HMAC/token, connector `downloads` theo dõi thư mục) |
| la-int-obs | `src/core/lai-obs-*.ts`, `src/core/lai-ha-*.ts`, `src/main/la-int/obs/**`, `src/main/la-int/ha/**`, `src/renderer/la-int/obs/**`, `src/renderer/la-int/ha/**`, `tests/la-int-obs/**`, `NOTES/la-int-obs.md` (obs-websocket v5, Home Assistant WebSocket API) |
| la-int-jira | `src/core/lai-jira-*.ts`, `src/core/lai-linear-*.ts`, `src/main/la-int/jira/**`, `src/main/la-int/linear/**`, `src/renderer/la-int/jira/**`, `src/renderer/la-int/linear/**`, `tests/la-int-jira/**`, `NOTES/la-int-jira.md` |
| la-docs | `docs/live-activity-api.md`, `docs/integrations/*.md`, `examples/**`, `tests/la-contract/**`, `NOTES/la-docs.md` |

Mỗi connector xuất `createXxxConnector(getConfig: () => LaXxxSettings): LaConnector` (main) và một component cài đặt `src/renderer/la-int/<id>/<Tên>Settings.tsx` (nhận `{ vi, settings, onSettings }` như `PlacementSettings`; bí mật nhập qua kênh `la:setSecret`, KHÔNG hiện lại giá trị đã lưu, chỉ trạng thái "đã lưu"). Chuỗi i18n tự chứa (`defineNs`, vi + en). Connector nhận mọi thứ qua `LaConnectorDeps` (fetch, WebSocket, secrets, now, push): lõi/ánh xạ viết thuần, thử bằng máy chủ giả; KHÔNG kết nối dịch vụ thật, KHÔNG dùng token thật.

## Việc của người tích hợp (không phải agent)
Nối `features/la.ts` + module `liveactivity` vào `modules/index.ts` và `DEFAULTS.modules`, supervisor + connector vào main, `app.setAsDefaultProtocolClient` cho `island://`, bin `island` trong package.json/electron-builder, tab Live trong `tabs-registry.ts`, trang Cài đặt (Live Activity + plugin + tích hợp), `LaSecretStore` bằng safeStorage, test E2E cô lập (đẩy bằng CLI/HTTP thật, đo < 200 ms), báo cáo `NOTES/report-M9.md`.
