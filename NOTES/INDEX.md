# Mục lục NOTES

Ghi chú theo vùng. Tài liệu đã lưu trữ (lịch sử, không còn là hợp đồng) nằm ở `docs/archive/`.

## Báo cáo và kiểm kê hiện hành
- `ra-soat-chuc-nang.md` — kiểm kê từng nút của island (2026-12-23): đúng, đã sửa, còn lỗi, mức kiểm.
- `final-report.md` — báo cáo cuối của đợt hoàn thiện trước (số liệu test trong đó là của thời điểm viết).
- `ra-soat-cai-dat.md` — rà soát từng điều khiển của trang Cài đặt (2026-12-23): loại, mức đã kiểm, lỗi đã sửa và việc để lại.
- `audit-baseline.md`, `audit-findings.md`, `audit-perf.md` — kiểm kê, phát hiện và số đo của đợt rà soát hiện tại.
- `report-M7.md` … `report-M9.md` — báo cáo các gói gần nhất; `report-M0/M1/M6.md` còn được tài liệu khác trỏ tới.
- `perf-baseline.md`, `visual-regression.md`, `e2e.md`, `a11y.md` — đo hiệu năng, hồi quy hình ảnh, kiểm thử thao tác thật, trợ năng.

## Luật chung và hợp đồng
- `m7-plan.md`, `m8-plan.md`, `m9-plan.md`, `m10-plan.md` — luật chạy song song và bảng vùng file.
- `design-system.md` — token, thang khoảng cách/chữ/chuyển động, bộ icon.
- `phase0-spec.md`, `*-spec.md` — hợp đồng theo tính năng (calendar, controls, codex-monitor, providers, release, assistant-ui, peeks-media).

## Theo vùng
- Agent: `agent-compat`, `agent-roster`, `agents-*`, `permission-robustness`, `ui-agents`, `h-notif`
- Hộp thư và thông báo: `inbox-*`, `ui-inbox`
- Lịch: `calendar*`
- Media và giải trí: `ent-*`, `peeks-media*`, `ui-media`
- Công cụ: `tools-*`, `input`
- Trợ lý: `assistant-ui*`, `providers*`, `ui-assistant`, `g3-tro-ly` (G3: ngữ cảnh agent, trần, trí nhớ, bộ eval)
- Hồ sơ ngữ cảnh: `profile-*`
- Live Activity: `la-*`
- Island và vị trí: `island-state`, `island-views`, `placement`, `ui-island`
- Cài đặt, onboarding, ghép đôi: `cfg`, `onboarding`, `pairing-*`, `ui-settings`
- Phát hành và cập nhật: `release*`, `update-signing`
- Hoạt động đang dùng không bị tự thoát (Live, nháp, kéo thả, quyền): `h-logic`
