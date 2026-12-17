# M4-ui: hồ sơ ngữ cảnh (giao diện)

Vùng: `src/renderer/profiles/**`, `src/renderer/i18n/profiles.ts`, `src/renderer/styles/profiles.css`, `src/renderer/settings-tabs/profiles.tsx`, `tests/profiles-ui/**`.
Hợp đồng dùng: `src/core/profile-types.ts` (không sửa). Chưa chạy trong cửa sổ Electron thật: kiểm bằng test dựng HTML (react-dom/server), test hàm thuần và `vite build` (CSS đã vào cả hai gói island và Cài đặt).

## Thành phần xuất ra

| Export | File | Props chính |
|---|---|---|
| `ProfileBadge` (nối sẵn), `ProfileBadgeView` (thuần) | `profiles/ProfileBadge.tsx` | `expanded?`, `onClick?`, `open?`, `className?` (View thêm `snap`). Không có `onClick` thì là chỉ báo (`role="img"`), có thì là nút `aria-haspopup="dialog"`. Ẩn khi hồ sơ Bình thường và không có lớp phủ, trừ khi `expanded`. Lớp phủ = chấm nhỏ. |
| `ProfilePopover` (nối sẵn), `ProfilePopoverView` (thuần) | `profiles/ProfilePopover.tsx` | `now`, `foregroundExe?`, `onClose`, `actions?`, `defaultMenuOpen?`. Tên hồ sơ, "Bật vì: …", **Sai rồi**, menu "Đặt hồ sơ trong 1 giờ" (30 phút, 1 giờ, 2 giờ, Đến hết ngày) + "Dừng ghi đè", "Không áp hồ sơ này cho ứng dụng này nữa" (chỉ khi có `foregroundExe`), cảnh báo chia sẻ màn hình chỉ là ước đoán. Esc đóng, focus vào hộp khi mở và trả lại khi đóng. |
| `ProfileHiddenChip` | `profiles/Chips.tsx` | `count`, `onOpen?`, `className?`. 0 tin thì không dựng. |
| `AgentPermissionChip` | `profiles/Chips.tsx` | `agent`, `tool`, `dangerous?`, `busy?`, `onApprove`, `onDeny`, `onOpen`. Không gọi IPC quyền, không tự bung, không phím tắt toàn cục. `dangerous` thì KHÔNG có nút Duyệt (buộc Mở ra xem kỹ). |
| `AftercareCards` (thuần), `AftercareSection` (nối sẵn), `useAftercare()` | `profiles/AftercareCards.tsx`, `profiles/useProfile.ts` | `AftercareSection`: `onOpenInbox`, `max?`, `className?`. Không có thẻ thì không dựng gì. |
| `useProfile()`, `useProfileList()` | `profiles/useProfile.ts` | Snapshot hiện tại (tải + theo dõi `profile:changed`), danh sách hồ sơ. |
| `becauseText(reasons, t)`, `becauseLine(snap, t)` và các hàm thuần khác | `profiles/model.ts` | Xem test `tests/profiles-ui/model.test.ts`. |
| `tab` (trang Cài đặt "Hồ sơ") | `settings-tabs/profiles.tsx` | Theo `SettingsTabDef`. |

IPC đi qua `profiles/client.ts` (cầu `window.island.profile`, kiểu `ProfileApi` khớp `PROFILE_CHANNELS`). Thiếu cầu thì mọi lời gọi reject và giao diện hiện trạng thái lỗi có nút Thử lại (không vỡ).

## YÊU CẦU CHO NGƯỜI TÍCH HỢP

1. `src/main/preload.ts`: thêm `"profile"` vào `NAMESPACES`. Main đăng ký 15 kênh `profile:*` theo `PROFILE_CHANNELS` và đẩy `profile:changed` (kiểu `ProfileSnapshot`) mỗi khi hồ sơ, ghi đè, thẻ aftercare hoặc `hiddenCount` đổi.
2. `src/renderer/global.d.ts`: thêm `"profile"` vào `IslandNsName`. (Tùy chọn: `src/renderer/types/profile.d.ts` khai `IslandApi["profile"]` giống `ProfileApi` trong `profiles/client.ts`; sau đó `client.ts` có thể đổi sang `api("profile")` mà không đổi chỗ gọi.)
3. `src/renderer/i18n.ts`: `import profiles from "./i18n/profiles";` và thêm vào `NAMESPACES = { …, inbox, profiles }`. Sau bước này khóa là `profiles.<khóa>`; có thể bỏ ép kiểu `as Key` ở `settings-tabs/profiles.tsx`. Component trong `profiles/**` tra thẳng từ dict qua `profiles/i18n.ts` (cùng `LangContext`) nên chạy được cả trước bước này.
4. `src/renderer/settings-tabs/index.ts`: `import { tab as profiles } from "./profiles";` và thêm `profiles` vào `SETTINGS_TABS`. Trang mới, id `"profiles"`, nhãn `"profiles.page"`.
5. CSS: không cần làm gì. `styles/profiles.css` tự nạp vào island và Cài đặt qua `import.meta.glob` (đã kiểm bằng `vite build`: có trong cả hai gói).
6. Viên thuốc / island thu gọn (`Pill.tsx` hoặc `App.tsx`), đặt cạnh huy hiệu Hộp thư:
   ```tsx
   import { ProfileBadge } from "./profiles/ProfileBadge";
   import { ProfilePopover } from "./profiles/ProfilePopover";
   const [profOpen, setProfOpen] = useState(false);
   <ProfileBadge expanded={isExpanded} open={profOpen} onClick={() => setProfOpen((v) => !v)} />
   {profOpen && <ProfilePopover now={now} foregroundExe={fgExe} onClose={() => setProfOpen(false)} />}
   ```
   `fgExe` = tên tiến trình tiền cảnh chữ thường bỏ `.exe` mà main đã có (cùng nguồn với `Signals.foreground.exe`); không biết thì bỏ trống, nút "Không áp hồ sơ này cho ứng dụng này nữa" tự ẩn. Popover rộng theo khung chứa (`width:100%`), menu nằm trong luồng (island cắt phần tràn); nên đặt trong vùng cuộn của island mở rộng hoặc một khung rộng ≥ 280px.
7. Edge-reveal (phim): khi `snap.policy.display === "edge-reveal"` và `snap.hiddenCount > 0`, vẽ `<ProfileHiddenChip count={snap.hiddenCount} onOpen={() => openTab("inbox")} />` ở mép; ghép bằng `useProfile()`.
8. Agent xin quyền khi `policy.permission === "chip"`: vẽ `<AgentPermissionChip agent=… tool=… dangerous={isDangerous} onApprove={…} onDeny={…} onOpen={…} />` thay cho thẻ bung; tự nối ba callback vào kênh quyền sẵn có. Chip không tự bung và không giữ focus. `dangerous` lấy từ cờ "Lệnh nguy hiểm" hiện có của luồng quyền.
9. Thẻ tóm tắt sau hồ sơ: gắn `<AftercareSection onOpenInbox={() => openTab("inbox")} />` ở đầu trang Home hoặc tab Hộp thư (không có thẻ thì không chiếm chỗ). Cần main điền `ProfileSnapshot.aftercare` / `profile:aftercare` và tôn trọng `ProfileSettings.aftercare`.
10. Phím tắt đổi hồ sơ: đăng ký ở main theo `ProfileSettings.hotkey` (`profile:cycle`); trang Cài đặt chỉ ghi chuỗi accelerator bằng `HotkeyInput` có sẵn (không truyền `others`, nên không bắt trùng với phím tắt khác; người tích hợp có thể truyền danh sách nếu muốn).

## Quyết định thiết kế cần main biết

- Sửa hồ sơ dựng sẵn (bật/tắt, đổi tên, chính sách, giờ ngủ, phút vắng mặt, ngưỡng pin) đều gửi `profile:save(Profile)` với toàn bộ hồ sơ; main phải tự tính `builtinPatch` từ khác biệt (và bỏ qua trường `icon`, vì `builtinPatch` không có icon; giao diện chỉ cho đổi icon hồ sơ riêng).
- Danh sách ứng dụng (game, trình phát, họp), công tắc tổng, quét thư viện, aftercare, phím tắt, `excludedApps`, `corrections` gửi `profile:setSettings(Partial<ProfileSettings>)`; giao diện dùng bản `ProfileSettings` main trả về.
- Thứ tự ưu tiên: `profile:setPriority(ProfileId[])` gửi cả hồ sơ chính (dựng sẵn + riêng) theo thứ tự mới. "Bình thường" luôn là lưới đỡ cuối, không cho chen xuống dưới. "Khôi phục tất cả hồ sơ dựng sẵn" gọi `reset` cho từng hồ sơ có bản vá rồi `setPriority(DEFAULT_PRIORITY)`; hồ sơ riêng được nối cuối.
- "Sai rồi" chỉ gọi `profile:wrong()` (main tự biết hồ sơ hiện tại); "Không áp…" gọi `excludeApp(profileId hiện tại, exe)`; ghi đè gọi `setOverride(id, phút)` với phút 30/60/120 hoặc số phút tới 24:00 giờ máy (kẹp 1..720), `clearOverride()` để dừng.
- "Bật vì" ưu tiên dựng lại ở renderer từ `state.reasons` (đúng ngôn ngữ giao diện, chỉ dùng mã bằng chứng và tên ứng dụng, không bao giờ nội dung riêng tư); nếu `reasons` rỗng mới dùng `snapshot.because` (bỏ tiền tố "Bật vì:" cũ để không lặp). Chỉ đọc tên tiến trình (`detail`) của các mã call-app, meeting-app-foreground, capture-app, player-app, game-app, media-playing, slideshow-window.
- Trung thực về chia sẻ màn hình: popover hiện cảnh báo "Nhận diện chia sẻ màn hình chỉ là ước đoán…" khi có lớp phủ `private-share` hoặc bằng chứng `capture-app`/`qns-presentation`; trang Cài đặt có ghi chú tương tự. Gợi ý dùng che riêng tư thủ công, không hứa nhận diện luôn đúng.
- Tên exe nhập tay: chữ thường, bỏ `.exe`, chỉ chữ, số, dấu cách và `. _ & + ( ) -`, tối đa 64 ký tự; đường dẫn (`\` hoặc `/`) bị từ chối. Tối đa 200 tên mỗi danh sách. Main vẫn phải kiểm lại bằng `validate()`.
- Tên hồ sơ riêng: tối đa 40 ký tự, không trùng (không phân biệt hoa thường) với mọi hồ sơ kể cả dựng sẵn. Id mới `custom:<8 hex>` sinh ở renderer; main có thể thay bằng id của mình trong kết quả `{ ok: true; id }`.
- Menu "Đặt hồ sơ trong…" lấy danh sách từ `profile:list` (hồ sơ chính đang bật); thứ tự sắp theo `priority` nếu truyền prop `priority`, không thì theo thứ tự mặc định.

## Truy cập và giao diện

- Mọi nút có chữ hoặc `aria-label` (kèm tên hồ sơ/ứng dụng); nút lên/xuống dùng `aria-disabled` (không `disabled`) để giữ focus bàn phím sau khi đổi chỗ, kèm vùng `aria-live` báo "Đã đổi thứ tự"; nhóm thời gian là `radiogroup` có phím mũi tên; ngày ngủ là nút `aria-pressed` có tên ngày đầy đủ.
- Nút và hàng bấm cao ≥ 28px; focus ring `outline: 2px solid` thấy được; `prefers-reduced-motion` và lớp `.rm` tắt chuyển màu; `forced-colors` có viền/outline riêng; không hoạt ảnh lặp.
- Chữ dài: `overflow-wrap:anywhere` hoặc cắt `…` kèm `title`; popover/chip `max-width:100%` và cho xuống dòng nên không tràn ở island hẹp.
- Màu: bề mặt trung tính dựng bằng `color-mix(currentColor …)` nên đúng nền tối của island và trang Cài đặt (Cài đặt hiện chỉ có nền tối; nếu sau này thêm theme sáng thì lớp `.prf-s` tự theo màu chữ). Biến `--accent`, `--card`, `--line2` có giá trị dự phòng vì Cài đặt không định nghĩa. Không gradient chữ, không viền trái dày, không kính mờ.
- Hook thiết kế Impeccable không báo cảnh báo CSS cho `profiles.css`.

## Giới hạn đã biết

- Chưa thử bằng tay trong Electron (test dựng HTML tĩnh không chạy được sự kiện bấm). Luồng bấm (Sai rồi, ghi đè, loại ứng dụng, lưu hồ sơ) được kiểm qua kiểu và logic thuần; cần một lượt thử thật khi đã nối main.
- `AgentPermissionChip` không có phím tắt duyệt nhanh (cố ý: tránh chiếm phím khi đang xem phim hoặc chơi game).
- Icon hồ sơ riêng chọn từ 20 icon có sẵn của renderer (`PROFILE_ICONS` trong `model.ts`); hồ sơ dựng sẵn dùng icon do main trả về (tên lạ thì rơi về icon `agent`).
