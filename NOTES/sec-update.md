# sec-update: cập nhật an toàn, ký số, khóa phụ, rollback (M10, Prompt 14.1)

Nhánh `feat/sec-update`. Không tạo/commit khóa thật: `UPDATE_PUBLIC_KEY` và `UPDATE_BACKUP_PUBLIC_KEY` vẫn là `""` (test khóa điều này). Mọi khóa trong test sinh tạm bằng `node:crypto`. Hướng dẫn người phát hành: `docs/releases/SIGNING.md` (viết lại: tạo, bảo quản, đưa khóa vào build, xoay khóa).

Kiểm chứng đã chạy: `npx vitest run tests/release` → **13 file, 311 test xanh** (159 test cũ nguyên văn + 152 test mới); `npm run typecheck` sạch. Không sửa dòng nào trong test cũ.

## 1. Đã làm

### Manifest v2 (`agent-island-update/2`) — ✅ có test
- Thêm `scheme`, `seq`, `expiresAt`, `releasedAt` (bắt buộc ở v2). **Ký cả** `notes`, `releasedAt`, `seq`, `expiresAt`.
- Chuỗi ký v2 đúng 9 dòng: `agent-island-update/2`, version, url, sha256, size, seq, expiresAt, releasedAt, `JSON.stringify(notes ?? "")`. `notes` có xuống dòng hợp lệ nên dùng dạng chuỗi JSON (xuống dòng thành `\n` hai ký tự): không thể làm ranh giới trường nhập nhằng. Các trường còn lại cấm `\r`/`\n` (ném lỗi, cả app lẫn script).
- Chữ ký v1/v2 không dùng lẫn được: khác tiền tố, khác số trường (test).
- App hiểu cả v1 lẫn v2. v1 kiểm đúng như trước nhưng `available`/`ready` mang `warnings: ["legacy-scheme"]` và `scheme: 1` (log cảnh báo). Scheme lạ → `unsupported-scheme` (không đoán). v1 mang `seq`/`expiresAt` → `bad-manifest` (nhập nhằng). v2 giữ nguyên `notes` (không cắt như v1 vì đã ký; quá 20000 ký tự → từ chối).
- `make-update-manifest.mjs`: mặc định v2; `--scheme 1` cho tương thích; `--seq`, `--valid-days` (1–90, mặc định 60; vượt → script từ chối), `--released-at`; `--refresh latest.json` ký lại đúng bản đang phát hành (seq tăng, hạn mới, không cần tệp cài). `seq` mặc định = số giây Unix của `releasedAt`.

### Chống phát lại / đóng băng — ✅ có test
- `core/update-policy.ts` (thuần): `checkValidity`, `checkReplay`, `checkSchemeAllowed`, `commitSeen`, `parseSeenState`.
- Trạng thái "đã thấy" lưu tệp riêng `DATA_DIR/update-seen.json`, ghi nguyên tử (tmp + fsync + rename, 0600), **chỉ ghi sau khi chữ ký + hạn dùng + seq đều qua** (kẻ tấn công không đầu độc được bằng manifest sai chữ ký). Không ghi được → lỗi `io` (không cập nhật khi mất bảo vệ).
- Mã từ chối riêng: `replay`, `expired`, `bad-validity`, `clock-skew`, `scheme-downgrade`, `unsupported-scheme`, (giữ `downgrade` = `up-to-date` + `refused`, vì test cũ khóa trạng thái đó).
- **Lệch nhỏ so với yêu cầu "từ chối seq ≤ đã thấy":** `seq` *bằng* seq đã thấy được nhận **khi cùng version + sha256** (đúng chính manifest đã thấy). Nếu từ chối thì kiểm định kỳ mỗi 24 giờ khi đang có bản chờ cài sẽ báo lỗi `replay` oan. Cùng seq khác nội dung vẫn là `replay`.
- Người dùng tự chọn cài lại: `UpdateService.check({ reinstall: true })` (bỏ qua seq, cho phép cùng phiên bản; vẫn bắt buộc chữ ký + hạn dùng; không vượt qua chống hạ cấp phiên bản). Kênh IPC `update:reinstall` đã đăng ký trong `features/release.ts`; **chưa có nút trên UI** (YÊU CẦU 3).
- Hạn: `expiresAt` ≤ `releasedAt` + 90 ngày (`UPDATE_MAX_VALIDITY_DAYS`), `expiresAt` > `releasedAt`, `now < expiresAt`.
- Đồng hồ: lệch > 1 ngày so với header `Date` của máy chủ (cả hai chiều), bị chỉnh lùi so với mốc xác thực trước (`maxNow`), hoặc `releasedAt` ở tương lai > 1 ngày → `clock-skew` kèm thông điệp "chỉnh lại ngày giờ". Kiểm trước `expired` vì đồng hồ sai làm kết luận hết hạn vô nghĩa.
- **Chống hạ cấp lược đồ**: (1) chữ ký phủ tiền tố lược đồ nên không đổi `scheme` mà giữ chữ ký được; (2) đổi `scheme` v2→v1 nhưng để lại `seq`/`expiresAt` → `bad-manifest`; bỏ cả `seq`/`expiresAt` → `bad-signature`; (3) app **nhớ đã thấy v2** (`maxScheme`) và từ chối mọi v1 sau đó (`scheme-downgrade`), kể cả v1 ký hợp lệ do khóa thật ký trước đây (kịch bản phát lại manifest v1 cũ); (4) hằng `UPDATE_MIN_SCHEME` (và dep `minScheme`) để bản build đòi v2 ngay từ lần cài đầu.
- Khi chưa cấu hình khóa (chế độ chỉ SHA-256): v2 vẫn bị kiểm hạn dùng/đồng hồ nhưng KHÔNG ghi seq (dữ liệu chưa xác thực).

### Bộ khóa chính + phụ (`UpdateKeySet`) — ✅ có test
- `verifyManifestSignature(m, string | UpdateKeySet)`, `matchKeySlot(m, keys, retired?)` → `"primary" | "backup" | null`. `UPDATE_BACKUP_PUBLIC_KEY = ""` (hằng mới trong `updater.ts`), dep `backupPublicKey`.
- Cấu hình sai → `bad-key` (khóa phụ hỏng, khóa phụ trùng khóa chính, có khóa phụ mà thiếu khóa chính), dừng trước khi chạm mạng.
- Xoay khóa: seq đếm **riêng theo khóa** (seq "đầu độc" của khóa chính bị lộ không chặn khóa phụ); **nhận một bản ký bằng khóa phụ thì app thu hồi khóa chính** (`retired`), manifest ký khóa chính sau đó → `bad-signature` ("khóa chính đã bị thu hồi").
- `gen-update-key.mjs --backup`: tạo cặp phụ (in `UPDATE_BACKUP_PUBLIC_KEY`, cảnh báo cất offline, không để vào CI; vẫn từ chối ghi khóa riêng vào repo; cờ lạ → mã 2).
- `release-check.mjs --manifest`: kiểm cấu trúc/hạn dùng v2 như app (lỗi = chặn, kể cả khi chưa có khóa), chữ ký khớp khóa chính hoặc phụ (ký bằng phụ → cảnh báo to "đang xoay khóa"), khóa phụ hỏng/trùng khóa chính/thiếu khóa chính → chặn, khóa phụ còn trống → cảnh báo, hạn < 14 ngày → cảnh báo cần làm mới, v1 → cảnh báo lược đồ cũ.

### Biến môi trường + nguồn cố định — ✅ có test (phần thuần) / ⚠️ phần Electron chưa chạy
- `core/update-config.ts` `resolveUpdateConfig`: `AGENT_ISLAND_UPDATE_PUBKEY`/`_FEED` chỉ áp dụng khi `!packaged`; bản đóng gói bỏ qua và `features/release.ts` ghi **một dòng log chỉ tên biến** (test: giá trị không có trong kết quả; quét mã: `lg.write` không chứa `process.env`).
- `UPDATE_ALLOWED_HOSTS` = `github.com`, `objects.githubusercontent.com`, `release-assets.githubusercontent.com`, `github-releases.githubusercontent.com`. `checkUrl(..., { allowedHosts })` khớp chính xác, cổng mặc định, https; áp cho feed, `url` trình cài trong manifest, và **từng bước chuyển hướng** (ra miền lạ, sang http, `github.com.evil…`, cổng lạ đều bị chặn). Dev ghi đè feed thì bỏ danh sách miền (để thử trên 127.0.0.1).

### Giữ bản cũ + tự rollback — ✅ logic + đĩa có test / ⚠️ phần Electron chưa chạy
Thực tế NSIS (`oneClick:false, perMachine:false`): trình cài **cài đè**, không có bản cũ chạy song song. Thiết kế trung thực:
- `known` = bản đã chạy khỏe ≥ `UPDATE_HEALTHY_AFTER_MS` (60 s), kèm tham chiếu trình cài (url + sha256 + size từ manifest đã xác thực, thêm `file` nếu trình cài đó tải qua app: sau khi khỏe, tệp được chuyển vào `<userData>/updates/keep/`, giữ đúng 1 tệp).
- Điểm quay về cho bản chưa từng cập nhật qua app: lấy từ manifest đã xác thực của **chính phiên bản đang chạy** (`check()` gặp "same" → `noteCurrent`), tải lại khi cần.
- Trước khi chạy trình cài mới: `prepareInstall` ghi `update-rollback.json` (pending: from/to/prev/…); nếu ghi lỗi vẫn cài (đã log).
- Mỗi lần khởi động ở bản `to`: lần chạy trước không đóng sạch và chưa khỏe = 1 crash/thoát bất thường; thoát sạch (before-quit) đứt chuỗi; đủ `UPDATE_ROLLBACK_AFTER_CRASHES` (2) liên tiếp → `offer-rollback`. Ví dụ: crash, crash, lần khởi động thứ 3 hiện đề xuất; crash 1 lần rồi sống 60 s → xóa bản ghi, không đề xuất.
- **Không rollback âm thầm:** `offerRollback` dùng `dialog.showMessageBox` gốc (không phụ thuộc renderer vốn có thể đang crash). Đồng ý → `UpdateService.rollbackTo(prev)`: dùng tệp trong `keep/` (đường dẫn phải nằm trong `keep/`, băm khớp) hoặc tải lại từ URL manifest (miền cho phép, kiểm SHA-256 + size), rồi mở trình cài **có giao diện** và thoát. Từ chối → không hỏi lại trong lần cập nhật đó. Không có tệp/URL → hộp thoại dẫn tới trang Release.
- Chỉ bật ở bản đóng gói (`app.isPackaged`).
- "Để sau": `dismiss()` không xóa tệp đã tải, không cài (test). Báo trước khi cài: dep `beforeInstall` (main dùng hộp thoại hệ thống nói rõ app sẽ đóng, có/không có bản trước để quay về); hủy → quay lại `ready`, không chạy gì (test). Trình cài luôn mở có giao diện, không `/S`.

### Hạ tầng lưu trạng thái
`src/main/updater/state-store.ts` (`readJsonFile`, `writeJsonAtomic`, `createFileSeenStore`), `src/main/updater/rollback.ts` (`RollbackManager`).

## 2. API xuất ra
- `core/update-verify.ts`: `UpdateManifest` (+`scheme?`, `seq?`, `expiresAt?`), `SCHEME_V1/V2`, `schemeOf`, `parseIsoUtc`, `canonicalPayload` (v1/v2), `UrlPolicy.allowedHosts`, `ManifestResult.kind`.
- `core/update-policy.ts`: `UPDATE_CLOCK_SKEW_MS`, `KeySlot`, `UpdateSeenState`, `EMPTY_SEEN`, `parseSeenState`, `checkSchemeAllowed`, `checkValidity`, `checkReplay`, `commitSeen`.
- `core/update-rollback.ts`: `InstallerRef`, `RollbackState`, `BootDecision`, `parseRollbackState`, `noteCurrent`, `prepareInstall`, `onBoot`, `onCleanExit`, `onHealthy`, `onRollbackAccepted`, `onRollbackDeclined`.
- `core/update-config.ts`: `resolveUpdateConfig`, `UPDATE_ALLOWED_HOSTS`, `ENV_FEED`, `ENV_PUBKEY`.
- `core/update-messages.ts`: `UPDATE_ERROR_CODES`, `UPDATE_ERROR_TEXT` (vi/en), `UPDATE_WARNING_TEXT`, `updateErrorText`, `UPDATE_DIALOG_TEXT`.
- `main/updater.ts`: `UPDATE_BACKUP_PUBLIC_KEY`, `UPDATE_MIN_SCHEME`, `matchKeySlot`, `verifyManifestSignature(m, string | UpdateKeySet)`, `SeenStore`, `RollbackHooks`, `UpdaterDeps` (+`backupPublicKey`, `minScheme`, `allowedHosts`, `seenStore`, `rollback`, `beforeInstall`), `UpdateService.check({reinstall})`, `UpdateService.rollbackTo(ref)`, `ErrorCode` mở rộng, `UpdateStatus` (`available`/`ready` có `scheme`, `warnings`).
- IPC: `update:reinstall` (mới); `platform:info` thêm `updateBackupKey: boolean`.

## 3. Giới hạn đã biết (trung thực)
- ⚠️ **Phần Electron mỏng chưa được chạy thật** (`features/release.ts`: hộp thoại, hẹn giờ khỏe 60 s, `before-quit`, `offerRollback`): chỉ typecheck + quét mã. Logic lõi, `RollbackManager` (đĩa thật trong thư mục tạm) và `UpdateService` (máy chủ giả 127.0.0.1) có test.
- ⚠️ **Chưa thử cài đè/hạ cấp bằng trình cài NSIS thật** (không được chạm bản cài của người dùng, không có khóa/trình cài thật). Việc NSIS chấp nhận cài bản cũ đè bản mới chưa được kiểm (electron-builder: `allowDowngrade` mặc định cho phép, chưa xác nhận trên máy).
- ⚠️ Danh sách miền CDN của GitHub lấy từ hiểu biết hiện tại, **chưa kiểm với GitHub thật** (không kết nối dịch vụ thật). Fail-closed: nếu GitHub đổi miền, cập nhật bị từ chối (lỗi `network`) cho tới khi sửa `UPDATE_ALLOWED_HOSTS`.
- Rollback chỉ bắt được crash **sau khi chạy tới mã JS** của main (đã qua `register()`); chết sớm hơn (thiếu DLL, hỏng cài đặt, Fuses sai) thì không đếm được. Bản cài thủ công chưa từng được app xác nhận khỏe thì chưa có điểm quay về (app chỉ dẫn tới trang Release); trình cài bản trước tải lại cần mạng nếu chưa giữ tệp.
- Tắt máy/mất điện trong 60 giây đầu sau cập nhật được tính là thoát bất thường (1 lần). Hai lần liên tiếp mới đề xuất, và luôn có hộp thoại hỏi nên rủi ro chỉ là một câu hỏi thừa.
- Tệp trạng thái (`update-seen.json`, `update-rollback.json`) không có chữ ký: kẻ đã ghi được vào thư mục dữ liệu của người dùng chạy được mã rồi nên không thuộc mô hình đe dọa; **"Xóa toàn bộ dữ liệu" của sec-privacy sẽ xóa luôn trạng thái seq** (quay về như app mới cài) — chấp nhận được nhưng nên ghi chú cho người dùng.
- Khởi đầu: manifest v1 hợp lệ vẫn được nhận cho tới khi app thấy v2 lần đầu hoặc `UPDATE_MIN_SCHEME = 2`. Bản đầu tiên có khóa nên ra thẳng v2 và đặt `UPDATE_MIN_SCHEME = 2` (SIGNING.md mục D.3). App cũ (trước M10) không hiểu v2: chúng bỏ qua trường lạ, nhưng nếu đã có khóa sẽ thấy chữ ký v1 sai → dùng `--scheme 1` trong giai đoạn chuyển tiếp nếu còn app cũ có khóa (hiện chưa có app nào được phát hành với khóa).
- Hạn dùng buộc phải làm mới manifest ≤ 90 ngày/lần; quên làm → mọi app báo `expired`. Đã có `--refresh`, cảnh báo của `release-check` (< 14 ngày) và workflow mẫu bên dưới, nhưng cần người/CI chạy.
- `releasedAt` của manifest làm mới = lúc ký lại (không phải ngày phát hành gốc): UI hiện ngày đó nếu có hiển thị `releasedAt`.
- `seq` mặc định theo giờ máy ký: nếu máy CI có đồng hồ lệch về tương lai thì `seq` quá cao (các bản sau với `seq` thấp hơn bị `replay`). Dùng `--seq` thủ công để sửa; `release-check` chặn `releasedAt` quá 1 ngày ở tương lai.
- Xoay khóa vẫn có khoảng hở như đã nêu trong SIGNING.md mục F1 (app chưa nhận bản xoay khóa còn tin khóa chính cũ).

## YÊU CẦU CHO NGƯỜI TÍCH HỢP

### 1. `.github/workflows/release.yml` (sec-supply sở hữu `.github/**`)
Không bắt buộc đổi gì để phát v2 (script mặc định v2, `release-check --manifest` đã nhận v2 và khóa phụ). Đề xuất:

a) Bước tạo `latest.json`: thêm tùy chọn hạn dùng (giữ nguyên các biến hiện có):
```yaml
      - name: Tạo latest.json (ký nếu có khóa)
        env:
          UPDATE_SIGNING_KEY: ${{ secrets.UPDATE_SIGNING_KEY }}   # khóa CHÍNH; KHÔNG đặt khóa phụ vào secret này trừ lúc xoay khóa (SIGNING.md mục F1)
        run: |
          node scripts/make-update-manifest.mjs --file "$installer" --version "$version" --url "$url" \
            --notes "docs/releases/${GITHUB_REF_NAME}.md" --out release/latest.json --valid-days 60
          # (giữ nguyên các tham số khác đang có; bỏ --scheme để dùng v2 mặc định)
```
b) Workflow mới `.github/workflows/refresh-manifest.yml` làm mới hạn dùng hằng tháng (không cần tệp cài):
```yaml
name: refresh-manifest
on:
  schedule: [{ cron: "0 3 5 * *" }]   # ngày 5 mỗi tháng
  workflow_dispatch: {}
permissions:
  contents: write
jobs:
  refresh:
    runs-on: ubuntu-latest
    env:
      UPDATE_SIGNING_KEY: ${{ secrets.UPDATE_SIGNING_KEY }}
      GH_TOKEN: ${{ github.token }}
    steps:
      - uses: actions/checkout@<ghim-SHA>
      - uses: actions/setup-node@<ghim-SHA>
        with: { node-version: 24 }
      - name: Làm mới latest.json của bản mới nhất
        run: |
          if [ -z "$UPDATE_SIGNING_KEY" ]; then echo "Thiếu UPDATE_SIGNING_KEY: bỏ qua (manifest chưa ký không cần làm mới)"; exit 0; fi
          tag=$(gh release view --json tagName -q .tagName)
          mkdir -p release && cd release
          gh release download "$tag" --pattern latest.json --clobber
          node ../scripts/make-update-manifest.mjs --refresh latest.json --valid-days 60
          cd ..
          node scripts/release-check.mjs --manifest release/latest.json
          gh release upload "$tag" release/latest.json --clobber
```
c) Sau khi bản v2 đầu tiên (có khóa) phát hành, đổi `UPDATE_MIN_SCHEME` thành `2` trong `src/main/updater.ts` (đã nêu ở SIGNING.md D.3).

### 2. Renderer — chuỗi hiển thị cho mã lỗi mới (ngoài vùng sec-update)
- `src/renderer/UpdateNotice.tsx`, bảng `ERR`: thêm
```ts
  replay: "updates.errReplay",
  expired: "updates.errExpired",
  "bad-validity": "updates.errValidity",
  "clock-skew": "updates.errClock",
  "scheme-downgrade": "updates.errScheme",
  "unsupported-scheme": "updates.errSchemeNew",
  "rollback-unavailable": "updates.errRollback",
  cancelled: "updates.errOther",
```
- `src/renderer/i18n/updates.ts`: thêm các khóa trên (vi + en), lấy nguyên văn từ `UPDATE_ERROR_TEXT` trong `src/core/update-messages.ts` (`replay`, `expired`, `bad-validity`, `clock-skew`, `scheme-downgrade`, `unsupported-scheme`, `rollback-unavailable`), cộng `sigLegacy` = `UPDATE_WARNING_TEXT["legacy-scheme"]`.
- `UpdateNotice.tsx`: dưới dòng chữ ký, nếu `status.warnings?.includes("legacy-scheme")` hiện thêm dòng `t("updates.sigLegacy")` (class `upd-sub upd-sig`).
- `src/renderer/types/updates.d.ts`: thêm `scheme?: 1 | 2; warnings?: Array<"legacy-scheme">` vào `available`/`ready`; `updateBackupKey: boolean` vào `PlatformInfo`; `reinstall(): Promise<UpdateStatusView>` vào `IslandApi.update.methods`.

### 3. (Tùy chọn) Nút "Cài lại bản này" trong Cài đặt › Cập nhật gọi `window.island.update.invoke("reinstall")` (kênh `update:reinstall` đã có).

### 4. sec-privacy (`describeConnections`/`dataInventory`)
- Kết nối `update`: lấy miền từ `UPDATE_ALLOWED_HOSTS` (`src/core/update-config.ts`), không từ chuỗi cứng; "sends": không gửi nội dung của bạn.
- Tệp dữ liệu mới của vùng này: `DATA_DIR/update-seen.json`, `DATA_DIR/update-rollback.json` (không bí mật), `<userData>/updates/` (trình cài tải về, `keep/` và `rollback/` chứa trình cài công khai, không bí mật). "Xóa dữ liệu" xóa trạng thái seq (xem giới hạn).

### 5. `.gitignore` (từ NOTES/update-signing.md, nếu chưa áp)
```
*.pem
*.key
agent-island-*.pem
```
