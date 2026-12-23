# Gói H · h-secure: safeStorage Async + mã hóa nghỉ cho kho dữ liệu

Nhánh `feat/h-secure` (từ `main` sau PR #121). Ngày 2026-12-18, Windows 11, Electron 45.7.0.

## Tóm tắt

- **(A)** Không còn chỗ nào trong `src/` gọi `safeStorage.encryptString/decryptString/isEncryptionAvailable` (đồng bộ, bị gỡ ở Electron 46). Mọi nơi đi qua một mô-đun duy nhất `src/main/secure/seal.ts`. Có test cổng giữ điều này (`tests/secure/no-sync-api.test.ts`).
- **(B)** `sessions.json` và `conversations.json` được mã hóa nghỉ (`AIENC1:<base64>`), đọc được tệp chữ thường cũ, di chuyển tự động, không mất dữ liệu khi giải mã hỏng.

## Xác minh API (Electron 45.7)

`node_modules/electron/electron.d.ts`: có `isAsyncEncryptionAvailable(): Promise<boolean>`, `encryptStringAsync(plainText): Promise<Buffer>`, `decryptStringAsync(encrypted: Buffer): Promise<{ result: string; shouldReEncrypt: boolean }>`; ba hàm đồng bộ ghi `@deprecated`. Tài liệu ghi rõ: dữ liệu mã hóa bằng `encryptString` giải mã được bằng `decryptStringAsync`.

**Chạy thật trên Electron 45.7 + DPAPI** (`node tests/secure/real/run.mjs`, 14/14): blob từ `encryptString` (đồng bộ) → `decryptStringAsync` ✅ và `seal.open` ✅; blob từ `encryptStringAsync` → `decryptString` ✅ (cùng tiền tố `v10`, cùng định dạng, nên đường lùi cũng đọc được); blob rác → ném lỗi, không trả dữ liệu ✅.

## Quyết định thiết kế (khác gợi ý, có lý do)

**Không gọi safeStorage Async mỗi lần ghi.** Gợi ý ban đầu là `seal()/open()` cho từng lần ghi + hàng đợi. Tôi chọn **khóa dữ liệu (DEK) + AES-256-GCM** (cùng mẫu `inbox/crypto.ts` đã có):

1. Lúc khởi động, một lần: mở DEK 32 byte từ `vault.key` bằng `seal.open` (DPAPI Async), hoặc tạo mới + `seal.seal`.
2. Ghi/đọc sau đó dùng AES-GCM của Node, **đồng bộ**, ~0,4 ms/136 KB.

Lý do: `sessions.json` ghi mỗi ≤5 s, kho hội thoại ~400 ms khi stream, và có các đường ghi **đồng bộ không thể chờ** (`onFatalFlush` khi lỗi chưa bắt, `before-quit`: `store.flush()`/`chatStore.flush()`). Ghi Async per-write sẽ làm mất bản cuối khi thoát/sập hoặc buộc đảo thứ tự. Với DEK thì thứ tự ghi y như cũ (vẫn `writeJsonAtomic`: tmp → fsync → rename), không có hàng đợi để sai, không chặn luồng chính. Độ bảo vệ ngang DPAPI (không đăng nhập đúng tài khoản Windows thì không mở được DEK).

Hệ quả cần biết: dữ liệu mã hóa phụ thuộc thêm `vault.key`. Giảm rủi ro: ghi nguyên tử + `.bak`; nếu `vault.key` bị xóa lúc app chạy (Xóa dữ liệu) thì lần ghi kế ghi lại từ bản trong RAM; ghi `vault.key` lỗi → không mã hóa (không bao giờ mã hóa bằng khóa không lưu được).

## Phần A: những gì đã chuyển

| Nơi | Cách |
|---|---|
| `inbox/crypto.ts` + `inbox/store.ts` + `modules/inbox.ts` | `KeyWrapper` nhận `T \| Promise<T>`; `readKeyFile/createKeyFile` async (`InboxStore.open` vốn đã async). Định dạng `inbox.key` không đổi. |
| `modules/assistant.ts` (`getKey/setKey`) | Async. Cờ `hasKeyCached()` cho `snapshot()` (gọi rất thường) — cập nhật lúc khởi động (`registerAssistantIpc`) và sau `set-key`. `secrets.json` giữ nguyên định dạng (base64 blob `v10…`). |
| `calendar/tokens.ts`, `calendar/engine.ts`, `modules/calendar.ts` | `SecretBox` mã hóa/giải mã được là Promise. Kho token: `ready()` giải mã một lần vào RAM; `put` cập nhật RAM ngay, mã hóa+ghi qua hàng đợi tuần tự (`secure/queue.ts`); `flushed()` chờ. Engine có `ready()`/`flushed()`; `connect` chờ `flushed()` rồi mới báo ok. Liên kết iCal: `secretOf`/`add` async. Token vừa làm mới được đẩy xuống đĩa khi thoát (`registerQuitFlush`, nối vào `will-quit`, chờ ≤1,5 s). Định dạng tệp không đổi. |
| `la/secrets.ts` (kho bí mật Live Activity) và `clip/persist.ts` (clip.bin) | Lõi dùng **đồng bộ sâu** (webhook/connector đọc bí mật trong hàm đồng bộ; clip lưu khi thoát). Dùng `secure/sync-box.ts`: **ghi** bằng DEK (`AIENC1:…`, đồng bộ), **đọc** nhận dạng mới (đồng bộ) và dạng cũ: blob safeStorage cũ được giải mã một lần lúc khởi động bằng `seal` (Async) vào bảng nhớ (`prime`). Hợp đồng `LaSecretStore`/`SecretBox` không đổi, không động test cũ. |

Ghi chú: la-secrets/clip là chỗ DUY NHẤT định dạng blob **mới ghi** đổi (`AIENC1:` thay vì blob DPAPI). Blob cũ vẫn đọc được. Bản Agent Island cũ hơn không đọc được giá trị mới ghi (chỉ ảnh hưởng nếu hạ cấp).

## Phần B: mã hóa nghỉ

Tệp: `src/main/secure/{seal,vault,data-codec,sync-box,queue,quit,boot,electron-seal}.ts`; `src/main/safe-fs.ts` (thêm `FileCodec`, đọc/ghi qua codec, `undecryptable`, `encryptPlainBackup`); `src/core/safe-json.ts` (thêm `undecryptable`); `store.ts`, `chat-store.ts`; `app/context.ts` (ChatStore nạp trễ), `index.ts` (3 dòng: `await initDataVault`, `chatStore.load()`, import); `priv/export.ts`, `core/priv-data.ts`.

- **Định dạng**: `AIENC1:` + base64(nonce12 ‖ tag16 ‖ ct). JSON thường không bao giờ bắt đầu bằng tiền tố này nên phân biệt tuyệt đối.
- **Di chuyển lần đầu**: đọc chữ thường → ghi lại mã hóa ngay khi nạp; `.bak` chữ thường của bản cũ **giữ một lần** (safe-fs xoay từ tệp chính cũ); lần nạp kế tiếp `encryptPlainBackup` thay `.bak` chữ thường bằng bản mã hóa (chỉ khi tệp chính giải mã và parse tốt).
- **Giải mã hỏng / khác tài khoản Windows / DPAPI khả dụng nhưng không mở được DEK**: không ghi đè, không xóa. Tệp → `<tệp>.unreadable-<ts>` (copy nếu còn `.bak` dùng được, đổi tên nếu không); dùng `.bak` nếu giải mã/parse được, không thì khởi động trống; có sự kiện khôi phục (`undecryptable`) để trang Sức khỏe báo. `vault.key` cũ → `vault.key.unreadable-<ts>`, tạo khóa mới. Cứu: đăng nhập lại đúng tài khoản rồi đổi tên các tệp `.unreadable-*` về tên gốc (đã ghi trong `docs/user-guide.md`).
- **Hồ sơ Electron đổi (2026-12-23)**: khoá safeStorage nằm trong `Local State` của `%APPDATA%\Agent Island`, mà thư mục này bị tạo mới khi gỡ sạch, và bị ảo hoá khi app được mở từ một app MSIX. `vault.key` nay giữ thêm bản bọc cho từng hồ sơ (`alt`, tối đa 4) và một bản bọc DPAPI theo tài khoản Windows (`dp`), nên hồ sơ mới vẫn mở được. Mức bảo vệ không đổi: `Local State` cũng chỉ được DPAPI cùng tài khoản bảo vệ. Còn hở: hồ sơ mới bị giết trong vài giây đầu, trước khi ghi xong `dp`.
- **Tự cứu tệp để riêng**: `src/main/secure/rescue.ts` thử khoá hiện tại, `Local State` trong các gói MSIX và `~/.agent-island/key-rescue/`; nhật ký chỉ có số lượng.
- **DPAPI không khả dụng**: `unavailable` → ghi chữ thường như trước khi có tính năng (không mất gì, không đụng `vault.key`); lần sau khả dụng thì tự di chuyển.
- **ChatStore** nạp trễ (`deferLoad`) vì phải đợi DEK; `flush()` bị chặn tới khi đã `load()` (không bao giờ đè tệp thật bằng danh sách trống).
- **Đọc từ ngoài**: không ai ngoài app đọc các tệp này (CLI `island`, hook, `tests/recover` không đụng; `scripts/perf-render.mjs` và `scripts/visual/lib.mjs` chỉ GHI dữ liệu mồi chữ thường, app đọc được). Chỗ duy nhất: **Xuất dữ liệu** (Sao lưu và đặt lại, `priv/export.ts`) — cập nhật để giải mã. **Chọn: xuất dạng chữ thường đọc được** (bản xuất vốn đã là JSON đọc được, đã lọc bí mật, người dùng chọn thư mục; nhờ vậy mang sang máy khác/Windows khác được). README của bản xuất nói rõ và nhắc giữ thư mục an toàn. Không có cơ chế mật khẩu sẵn có nên không thêm; không thêm phụ thuộc. Tệp không giải mã được → bỏ qua với lý do `encrypted`. `vault.key` luôn là bí mật, không bao giờ xuất.
- **`assistant-history.json`** chỉ có trong sổ danh mục `priv-data.ts`; mã nguồn không hề ghi tệp này (lịch sử trợ lý thật nằm ở `conversations.json`). Không có gì để mã hóa ở đó.

## Số đo thật (Electron 45.7 + DPAPI thật, dữ liệu giả 136 KB, 50 lần)

| Phép đo | Kết quả |
|---|---|
| Mã hóa AES-GCM đồng bộ 136 KB (`sessions.json` điển hình) | **trung vị 0,36 ms** (tối đa 1,2 ms) |
| Giải mã 136 KB | trung vị 0,21 ms |
| `writeJsonAtomic` đầy đủ (tmp+fsync+rename): chữ thường vs mã hóa | 4,59 ms vs 5,32 ms → **+0,73 ms mỗi lần ghi** |
| Kích thước tệp | 140 KB → 186 KB (+33 %, base64) |
| Khởi động: `Vault.init` lần đầu (tạo DEK + DPAPI Async + ghi `vault.key`) | 6,5 ms; mở lại 0,8 ms |
| DPAPI Async `seal`+`open` một khóa | trung vị 0,03 ms |

Chi phí chặn luồng chính mỗi chu kỳ ≤5 s: **< 1 ms**. Thêm một `await` ngắn (~7 ms lần đầu) vào đầu `boot()` trước `store.load()`.

## Đã chạy thật (không phải chỉ test)

- `node tests/secure/real/run.mjs` — Electron thật, 14/14 (tương thích blob, Vault thật, số đo ở trên).
- `node tests/secure/real/e2e-app.mjs` — **app cô lập thật** (AGENT_ISLAND_HOME + `--user-data-dir` + CDP tạm, qua `scripts/e2e/lib`), 25/25: **A** dữ liệu cũ chữ thường → mở app → tệp thành `AIENC1:`, `.bak` chữ thường còn, app hiện đúng phiên và hội thoại; **B** hook mới lưu ≤6 s dạng mã hóa, thoát êm (CDP `Browser.close`), mở lại đọc đúng cả cũ lẫn mới, `.bak` đã mã hóa; **C** mất khóa DPAPI (Local State mới = "khác tài khoản"): app không sập, khởi động trống, `sessions/conversations/vault.key` giữ nguyên dạng `.unreadable-<ts>`, vẫn ghi được dữ liệu mới; **D** khóa API trợ lý: lưu (blob `v10…`), `hasApiKey`, khởi động lại vẫn giải mã được, xóa.
- Typecheck sạch. Vitest (chỉ vùng liên quan + cổng): `tests/security tests/rails tests/integrate tests/design-gates tests/priv tests/secure tests/clip tests/la-* tests/assistant* tests/store tests/chat-store tests/chat-controller tests/qa tests/perf-debt tests/calendar* tests/inbox tests/docs tests/startup`: 3347 đạt, 2 đỏ ở lần chạy gộp do **đo thời gian trên máy đang chạy nhiều agent** (`tests/inbox/store-bench` p95 55 ms > 50 ms; `tests/qa/fuzz/la-core` sanitizeSvg 26 ms > 25 ms). Chạy lại riêng hai tệp khi máy bớt tải: **19 đạt, 0 đỏ** (lần chạy riêng đầu tiên vẫn đỏ lúc máy còn tải nặng).
- Tests mới (`tests/secure/`, 6 tệp vitest, 43 ca, + 2 kịch bản thật trong `tests/secure/real/`): seal (đồng bộ↔Async với safeStorage giả có cả hai bản, tài khoản khác, gộp hỏi, stale), vault (tạo/mở lại/khác tài khoản/DPAPI tắt/ghi khóa lỗi/khóa bị xóa/khóa hỏng + .bak/`shouldReEncrypt`), kho phiên + hội thoại (mã hóa, di chuyển, giải mã hỏng + .bak, hai lần ghi nhanh, đồng hồ giả chu kỳ ≤5 s, `deferLoad`), **mất điện giả lập tại MỌI thao tác ghi** (ghi đè tệp mã hóa; di chuyển chữ thường → mã hóa), xuất dữ liệu, sync-box + la-secrets + clip.bin dữ liệu cũ, hàng đợi tuần tự + kho token với mã hóa Async có độ trễ thất thường, cổng "không dùng safeStorage đồng bộ". Test cũ được sửa: `tests/calendar-providers/tokens.test.ts`, `engine.test.ts`, `tests/qa/store/store-calendar-tokens.test.ts` (kho token nay `ready()/flushed()`), `tests/inbox/store-crypto-migrations.test.ts`, `store-durability.test.ts` (`readKeyFile/createKeyFile` async).

## Giới hạn / chưa làm (nói thẳng)

- ⚠️ `phone-tls-key.pem` **chưa** mã hóa (tùy chọn): tệp nằm trong `src/main/phone/tls.ts` thuộc vùng h-deps. Cơ chế sẵn: `dataVault()?.encode` cho nội dung PEM + `FileCodec`-giống; xem YÊU CẦU bên dưới.
- ⚠️ `will-quit` hoãn thoát (≤1,5 s) chỉ khi có việc ghi Async đang chờ (hiện: token tài khoản lịch). Dùng `app.exit(0)` sau đó; chưa thử với `autoUpdater`/`app.relaunch` thật (đường cập nhật đã có logic riêng, không đổi).
- ⚠️ Hai test đo thời gian (`inbox/store-bench`, `qa/fuzz/la-core`) đỏ khi máy tải nặng, đạt khi chạy lại lúc rảnh; không dính mã tôi sửa. Nên giữ ở danh sách nhạy cảm với tải của runner CI.
- ⚠️ la-secrets/clip.bin: bản mới ghi (`AIENC1:`) không đọc được bởi bản Agent Island cũ hơn (hạ cấp). Blob cũ vẫn đọc được bằng bản mới.
- ⚠️ `vault.key` thành điểm phụ thuộc chung. Mất `vault.key` **và** `vault.key.bak` (và không có bản `.unreadable-*`) = mất dữ liệu đã mã hóa; các tệp mã hóa cũ nằm ở `.unreadable-*` để cứu nếu tìm lại khóa.
- ⚠️ Không thử Windows 10, không thử hồ sơ Windows bị roaming/đổi mật khẩu thật (chỉ giả lập "khác tài khoản" bằng cách bỏ khóa DPAPI trong Local State).
- Không động bản đã cài, `~/.agent-island` thật, registry.

## YÊU CẦU CHO NGƯỜI TÍCH HỢP

1. `src/main/index.ts`: tôi thêm đúng 1 import + 4 dòng trong `boot()` ngay trước `onFatalFlush(() => store.flush())` (`await initDataVault(...)`, `chatStore.load()`). Nếu h-ram đổi thứ tự khởi động: **giữ `await initDataVault()` trước `store.load()` và `chatStore.load()`**; không đưa `onFatalFlush(store/chatStore)` lên trước khi kho đã nạp.
2. `src/main/app/context.ts`: `new ChatStore(path, 400, undefined, true)` (nạp trễ). Đừng quay lại nạp trong constructor.
3. `phone-tls-key.pem` (h-deps): có thể mã hóa cùng cơ chế: ghi `dataVault()?.encode(pem)`, đọc: `if (dataCodec.isEncoded(raw)) dataCodec.decode(raw)`; PEM chữ thường cũ phải đọc được và di chuyển. Cần cập nhật `fileSecretFiles` trong `phone/tls.ts` và test `phone`.
4. Nâng Electron 46: không còn chỗ dùng API đồng bộ (cổng `tests/secure/no-sync-api.test.ts` giữ điều đó). Nên chạy lại `node tests/secure/real/run.mjs` và `node tests/secure/real/e2e-app.mjs` trên Electron 46 (script có kiểm "bản đồng bộ cũ còn không" nên sẽ vẫn đạt khi nó bị gỡ: bước tương thích sẽ bị bỏ qua).
5. Thêm một dòng vào `CHANGELOG.md` mục Chưa phát hành: "Phiên và hội thoại được mã hóa nghỉ bằng khóa Windows (DPAPI); safeStorage chuyển hẳn sang Async (sẵn sàng Electron 46)". Tôi không sửa CHANGELOG để tránh xung đột.
6. Nếu có tài liệu bảo mật/`SECURITY.md` liệt kê dữ liệu mã hóa: thêm `sessions.json`, `conversations.json`, `vault.key`.
