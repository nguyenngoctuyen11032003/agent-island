# Ghép đôi điện thoại — tầng truyền tải (ui-pair-net, Prompt 14.3)

Thay `PhoneLink` (HTTP trần, token trong URL) bằng HTTPS tự ký + thiết bị đã ghép + nonce một lần. Viết theo `PairingCoreApi` (`src/core/m7-types.ts`); lõi do agent ui-pair-core hiện thực ở `src/core/pairing.ts`. **`src/main/phone.ts` cũ chưa bị sửa**: người tích hợp chuyển sang bản mới rồi gỡ bản cũ.

## Đã làm

| File | Việc |
| --- | --- |
| `src/main/phone/tls.ts` | Chứng chỉ TLS tự ký bằng `node:crypto` thuần: khóa ECDSA P-256, X.509 v3 dựng tay (ASN.1 DER tối giản), serial ngẫu nhiên 128 bit, CN "Agent Island", SAN = đúng MỘT IP đã chọn, hiệu lực 365 ngày (lùi `notBefore` 1 ngày cho đồng hồ điện thoại lệch), ký ECDSA-SHA256. Dấu vân tay SHA-256 nhóm 4 hex. Kho khóa riêng trong DATA_DIR (`SecretFiles`, tiêm vào để test): ghi nguyên tử, `0600` trên POSIX, `icacls` một người dùng trên Windows (best-effort). Tái sinh khi IP đổi, còn < 30 ngày, khóa không khớp hoặc file hỏng. Thất bại → `{ok:false}`, không ném. |
| `src/main/phone/net.ts` | Liệt kê giao diện (`likelyVirtual` theo tên: vEthernet/VMware/VirtualBox/WSL/Hyper-V/Docker/Tailscale… và theo OUI của MAC); `resolveListenAddress` (chỉ nhận địa chỉ có thật trên máy và thuộc mạng riêng/loopback; `""`, `0.0.0.0`, `::` bị từ chối); `assertListenable`; nhận diện mạng "Công cộng" bằng MỘT lần `powershell.exe -NoProfile -NonInteractive` (timeout 6 s, thất bại/không phải Windows → `unknown`, bộ nhớ đệm 30 s); `shouldListen`. |
| `src/main/phone/server.ts` | `createPhoneServer({ core, perms, settings, tls, address, ... })`: HTTPS, một địa chỉ, `Host` phải đúng `IP:cổng`, không CORS (Origin lạ → 403, OPTIONS → 405, `Sec-Fetch-Site: cross-site` → 403), body ≤ 2 KB + hạn đọc, slowloris (hạn header 5 s, hạn yêu cầu 15 s, hạn body 5 s, hạn bắt tay TLS 5 s), giới hạn kết nối/nguồn, tốc độ/nguồn (120/phút) và "yêu cầu lỗi"/nguồn (20/phút), khóa tạm theo lõi (`isLocked`). Điểm cuối ở mục dưới. Theo dõi socket theo `deviceId`; `closeDevices(ids)` đóng ngay; bộ quét 3 s tự đóng socket của thiết bị đã bị thu hồi dù ai gọi `core.revoke`. |
| `src/main/phone/page.ts` | Trang điện thoại (một tài liệu, CSS/JS nội tuyến theo nonce CSP, không tài nguyên ngoài). Việt/Anh theo `Accept-Language`. |
| `src/main/phone/view.ts` | Dạng gọn của yêu cầu quyền + luật `mode` (`tap` / `hold` / `deny` / `pc`). |
| `src/main/phone/controller.ts` | `createPairController(...)`: vòng đời (TLS → cổng → máy chủ), luật "chỉ nghe khi có thiết bị hoặc phiên ghép", cổng ổn định, thu hồi đóng socket, `status(): PairStatus`, và `pairHandlers(ctrl)` cho các kênh `pair:*`. |
| `tests/pair-net/**` | 107 test (xem cuối). |

### Điểm cuối (tất cả qua HTTPS, `Cache-Control: no-store`)

| Đường | Xác thực | Việc |
| --- | --- | --- |
| `GET /` | không | Trang (CSP có nonce mỗi lần). |
| `POST /pair` `{code,name}` | không (mã ghép) | `core.redeem` → `{deviceId, secret, name}`; secret chỉ đi trong phản hồi này, KHÔNG vào nhật ký. 403 sai mã · 410 hết hạn · 409 chưa mở phiên · 429 khóa. |
| `GET /perms` | `x-device-id` + `Authorization: Bearer <secret>` | `{items, now, allowDanger}`; lệnh che bí mật lần nữa. Điện thoại hỏi lại mỗi 2 giây (không SSE: đơn giản, chịu mạng chập chờn, và thu hồi vẫn có hiệu lực ngay nhờ xác thực từng yêu cầu + đóng socket). |
| `POST /nonce` `{permId}` | như trên | `core.issueNonce(deviceId, permId)`. 409 nếu yêu cầu đã biến mất hoặc là `pc`. |
| `POST /hold` `{permId, nonce}` | như trên | CHỈ lệnh nguy hiểm khi `allowDanger`: đốt nonce 1, cấp nonce 2, ghi mốc theo đồng hồ máy chủ. |
| `POST /decide` `{permId, decision, nonce, hold?}` | như trên | Nonce BẮT BUỘC cho mọi quyết định, `consumeNonce` một lần (đốt cả khi bước sau từ chối). |

## Quyết định thiết kế

1. **Xác nhận lần hai cho lệnh nguy hiểm = giữ nút ≥ 1,5 s, ép ở máy chủ** (không phải nhập 2 chữ số cuối của mã trên island). Lý do: kiểu "nhập số" cần island hiện một mã riêng cho từng yêu cầu (UI + IPC mới, ngoài `PairingCoreApi`); giữ nút làm trọn ở tầng truyền tải. Luồng: `/nonce` → nonce 1 → `/hold` (đốt nonce 1, cấp nonce 2, ghi `t0` theo đồng hồ máy chủ) → `/decide` với nonce 2 và `hold:true` chỉ được nhận khi `1,5 s ≤ now − t0 ≤ 30 s`. Trang đếm 1,6 s kể từ lúc NHẬN nonce 2 (độ trễ mạng chỉ làm thời gian phía máy chủ dài hơn, không ngắn hơn). Luồng chỉ dùng một nonce còn hiệu lực mỗi (thiết bị, yêu cầu) nên đúng với cả lõi cho nhiều nonce lẫn lõi chỉ giữ một (test chạy cả hai).
   - Mục đích: chặn chạm nhầm/phản xạ. KHÔNG chặn điện thoại đã bị chiếm (script giữ đủ 1,5 s được), điều đó nằm ngoài mô hình đe dọa.
   - Từ chối (`deny`) luôn một chạm (vẫn cần nonce).
2. **`mode` thay cho `pc: boolean`**: `tap` (thường), `hold` (nguy hiểm + `allowDanger`), `deny` (nguy hiểm + `allowDanger` tắt: chỉ có nút Từ chối), `pc` (câu hỏi, kế hoạch `ExitPlanMode`, lệnh bị cắt `truncated`: không nút nào; máy chủ trả 409 `pc` dù gọi thẳng với nonce hợp lệ). `allowDanger` được đọc MỖI yêu cầu: tắt trong Cài đặt có hiệu lực ngay.
3. **Cổng ổn định**: `phone-port.txt` trong DATA_DIR (cổng ngẫu nhiên 49152–65000 chọn một lần). Origin của trang gồm cổng; cổng đổi mỗi lần mở sẽ làm điện thoại mất `localStorage` (mất khóa thiết bị) và buộc trình duyệt cảnh báo lại. Cổng bận → chọn cổng khác, lưu, thử lại.
4. **Nhật ký**: server/controller ghi `pair-start`, `pair-ok`, `pair-fail`, `connect` (tối đa 1 lần/10 phút/thiết bị), `decide` (chỉ siêu dữ liệu: `allow #id Tool`, không ghi lệnh), `revoke`, `lockout`, `reject` (giới hạn 1 lần/30 s/nguồn/lý do). Không bao giờ ghi secret/nonce.
5. **Mã ghép qua QR**: trang đọc `#c=123456` ở phần fragment (không gửi lên máy chủ), điền sẵn rồi xóa khỏi URL bằng `history.replaceState`. Mã sống 2 phút, dùng một lần. Bí mật thiết bị KHÔNG bao giờ ở URL: nằm trong `localStorage` (`ai.device`) và gửi qua header.
6. **Không dùng Notification API/service worker**: trên trang có ngoại lệ chứng chỉ tự ký, trình duyệt không bảo đảm ngữ cảnh an toàn; chỉ có rung (`navigator.vibrate`, nếu trình duyệt cho), đổi tiêu đề `(n) Agent Island`, vùng `aria-live`. Trang phải mở thì mới thấy yêu cầu mới.
7. Chỉ nhận nguồn kết nối thuộc mạng riêng/loopback (nếu ai đó chuyển tiếp cổng ra Internet vẫn bị 403).

## Giới hạn thật thà

- **TLS tự ký không ghim được trong trình duyệt.** Ngoài việc là chứng chỉ chưa được tin cậy (điện thoại cảnh báo lần đầu, người dùng phải bấm "Vẫn tiếp tục"), trang web không đọc được chứng chỉ của chính nó để ghim. Hệ quả:
  - Dãy dấu vân tay hiện TRÊN TRANG do chính máy chủ gửi, nên kẻ tấn công xen giữa (MITM) có thể in lại đúng dãy của island. Nó chỉ để tham khảo; trang nói rõ điều này. Cách xác minh thật là mở thông tin chứng chỉ trong trình duyệt (biểu tượng khóa / "Không bảo mật") và so SHA-256 với dấu vân tay hiện trên island.
  - Trong lúc ghép, MITM chuyển tiếp được mã ghép nếu người dùng bỏ qua cảnh báo mà không so khớp. Sau khi ghép, nếu chứng chỉ đổi, nhiều trình duyệt sẽ cảnh báo lại (một dạng "ghim bằng ngoại lệ", ⚠️ chưa kiểm).
  - Chứng chỉ tái sinh (IP đổi, sau ~335 ngày) cũng làm điện thoại cảnh báo lại và có thể cần ghép lại nếu origin đổi (IP đổi thì origin đổi, `localStorage` cũ không còn).
- ⚠️ **iOS và Android khác nhau, chưa thử điện thoại thật.** Chỉ chạy được: Chrome desktop headless (xem mục Kiểm). Chưa rõ: Safari iOS có hiển thị SHA-256 trong thông tin chứng chỉ không; Safari iOS (ITP) có thể xóa `localStorage` sau ~7 ngày không dùng (khi đó phải ghép lại); cách từng trình duyệt nhớ ngoại lệ chứng chỉ; việc `navigator.vibrate` bị chặn trước khi người dùng chạm (Chrome ghi log "intervention", vô hại) và iOS không hỗ trợ vibrate.
- **Windows Defender Firewall**: lần đầu `listen`, Windows có thể hiện hộp thoại cho phép `Agent Island.exe` truy cập mạng; phải chọn mạng Riêng. Ở mạng Công cộng, mặc định Windows chặn kết nối vào nên điện thoại không vào được (và chúng ta cũng cảnh báo `publicNetwork`). Không tự thêm luật tường lửa.
- Giữ nút chỉ là rào chống nhầm; người dùng công nghệ hỗ trợ (đọc màn hình) khó giữ nút. Mặc định `allowDanger=false`; họ vẫn trả lời lệnh nguy hiểm trên máy tính.
- Lõi ghép đôi mới giới hạn thử mã THEO NGUỒN; kẻ tấn công có nhiều địa chỉ trong LAN thử được nhiều hơn (mã 6 số, sống 2 phút). Nên để lõi thêm giới hạn toàn cục nếu muốn chặt hơn.
- Không có long-poll/SSE: độ trễ hiển thị yêu cầu mới tối đa 2 giây.
- IPv6 (ULA) được hỗ trợ ở lớp chứng chỉ/chọn địa chỉ và có test đơn vị, nhưng chưa thử bằng điện thoại thật.

## Kiểm

Đã chạy thật (✅):
- `npx vitest run tests/pair-net`: 5 file, 107 test, gồm: chứng chỉ (Node `X509Certificate` đọc được; `openssl x509 -text`/`openssl verify` xác nhận độc lập: ECDSA-SHA256, SAN IP, CA:FALSE, serverAuth), `https.createServer` thật + so dấu vân tay, luồng pair → nonce → decide, phát lại nonce, thiết bị thu hồi bị 401 và socket bị đóng (cả qua `closeDevices` lẫn qua bộ quét), nghe sai giao diện bị từ chối (`0.0.0.0`, `::`, địa chỉ không có trên máy, địa chỉ công cộng), không TLS thì không khởi động, Host/Origin/OPTIONS, body quá lớn (content-length và chunked), slowloris (header nhỏ giọt, body treo), khóa tạm khi sai nhiều, lệnh nguy hiểm khi `allowDanger=false`, luồng giữ nút (đủ/thiếu/quá hạn/bỏ qua `/hold`, cả hai kiểu nonce của lõi), tốc độ và số kết nối, trang không có tài nguyên ngoài, CSP, tương phản AA (cả sáng/tối), logic `reconcile`, và luật mở/đóng cổng của controller.
- `npm run typecheck` sạch; `tests/phone.test.ts` và `tests/integrate/cross-check.test.ts` vẫn xanh.
- Chạy tay một kịch bản trình duyệt thật (Chrome headless qua CDP, `--ignore-certificate-errors`, kịch bản nằm ngoài repo): mở `https://127.0.0.1:<cổng>/#c=<mã>` → mã điền sẵn và fragment bị xóa → ghép → `localStorage` có khóa → bấm Cho phép (quyết định đi qua) → lệnh nguy hiểm: nhả sau 0,7 s KHÔNG quyết định, giữ 2,4 s thì quyết định → thu hồi ở lõi, trang tự quay về màn ghép trong ≤ 3,5 s và xóa khóa. Không có lỗi CSP/JS trong console (chỉ log "intervention" của `vibrate`).
- `fileSecretFiles` mặc định trên Windows (ngoài test): `icacls` chạy thật, file khóa riêng chỉ còn một ACE `(F)` cho người dùng hiện tại, ghi lại/đọc lại được.
- `Get-NetConnectionProfile` thật trên máy dev: ~0,9 s, trả `Public` cho Wi-Fi; `likelyVirtual` gắn đúng cho `vEthernet (Default Switch)` và Loopback.

Chưa (⚠️): điện thoại thật (iOS/Android), Safari/Firefox, mạng có tường lửa thật, hai điện thoại cùng lúc, chạy trong Electron đóng gói (đường dẫn DATA_DIR thật, `icacls` trên thư mục người dùng thật; các test dùng `restrictAcl:false`).

## YÊU CẦU CHO NGƯỜI TÍCH HỢP

1. **Khởi tạo ở main** (sau khi có `createPairingCore` từ `src/core/pairing.ts` và `store.ts`; chữ ký theo bản của ui-pair-core):
   ```ts
   import { createPairController, pairHandlers } from "./phone/controller";
   import { fileSecretFiles } from "./phone/tls";
   import { PAIR_CHANNELS } from "../core/m7-types";

   const pairCtrl = createPairController({
     core: pairingCore,                                   // PairingCoreApi thật
     perms: broker,                                       // PermissionBroker: list() + decide(id, d, { by: "phone" })
     settings: () => settingsStore.get().pairing,         // fragment `pairing` (DEFAULT_PAIRING_SETTINGS)
     saveSettings: (patch) => settingsStore.patch("pairing", patch),
     files: fileSecretFiles(DATA_DIR),                    // khóa riêng TLS + cổng ổn định
     onChange: () => mainWindow?.webContents.send("pair:status", pairCtrl.status()), // tùy chọn: renderer có thể poll thay vì nghe
   });
   void pairCtrl.refresh();
   app.on("before-quit", () => void pairCtrl.dispose());
   ```
2. **Kênh `pair:*`**: `const handlers = pairHandlers(pairCtrl); for (const ch of PAIR_CHANNELS) ipcMain.handle(`pair:${ch}`, (e, arg) => { assertTrustedSender(e); return handlers[ch](arg); });` (kiểm tra nguồn IPC như các kênh khác). Đầu vào đã được kiểm kiểu trong `pairHandlers`. `pair:start` trả `{ok, status}` hoặc `{ok:false, reason: "disabled"|"no-iface"|"iface-invalid"|"no-tls"|"listen-failed", status}`: UI nên dịch `reason` (khóa i18n mới do ui-pair-ui/tích hợp thêm). `pair:network` trả `{category, public, iface}`.
3. **Cài đặt `pairing`**: sau mỗi lần đổi `enabled`/`iface`/`allowDanger` gọi `pairCtrl.refresh()` (cổng mở/đóng ngay). `allowDanger` còn được đọc lại mỗi yêu cầu. Khi `enabled` tắt, máy chủ đóng và mọi kết nối bị cắt.
4. **Mã QR trên island/Cài đặt**: nội dung = `${status.url}#c=${status.code}` (fragment, không gửi lên máy chủ). Hiện đồng thời `status.certFingerprint` để người dùng so khớp trong thông tin chứng chỉ của trình duyệt điện thoại, và cảnh báo `status.publicNetwork === true`. Làm mới khi `codeExpiresAt` tới (hết hạn → controller tự đóng cổng ở lần rà soát ≤ 5 s kế tiếp nếu chưa có thiết bị).
5. **Thay `PhoneLink`**: bỏ `new PhoneLink(...)`, các kênh `phone:*` cũ và UI nút "Phone link" cũ; `tests/phone.test.ts` thử `src/main/phone.ts` cũ nên xóa cùng lúc khi gỡ file đó. Phần còn dùng của `phone.ts` (`phoneAnswerable`, `phoneView`, `qrSvg`) đã có bản thay: `view.ts` (không còn `pc: boolean`; trường mới `mode`) và QR do renderer dựng (`qrcode-generator` đã có trong `package.json`).
6. **Hợp đồng với lõi**: tầng này tự ghi nhật ký `pair-start/pair-ok/pair-fail/connect/decide/revoke/lockout/reject` qua `core.log`, nên `core.redeem/authenticate/revoke` KHÔNG nên tự ghi cùng loại (sẽ trùng). Cần `core.pairingState(now)` tự bỏ `code` khi hết hạn; `core.revoke/revokeAll` hủy mọi nonce của thiết bị; `consumeNonce` phải kiểm cả `deviceId` và `permId`; `authenticate` đếm sai theo `remote`; `isLocked(remote)` phản ánh cả sai mã ghép lẫn sai xác thực.
7. **Đường file** trong DATA_DIR: `phone-tls-key.pem` (khóa riêng, KHÔNG được đưa vào xuất cấu hình/sao lưu/log), `phone-tls-cert.pem`, `phone-port.txt`. "Xóa toàn bộ dữ liệu của tôi" nên xóa cả ba (lần sau sinh lại, điện thoại phải ghép lại).
8. **Chuỗi giao diện của trang điện thoại** nằm trong `page.ts` (trang do máy chủ phục vụ, không đi qua `i18n.ts` của renderer). Cần thêm ngôn ngữ thì sửa `TEXT`/`DANGER_LABELS` ở đó (test `page.test.ts` kiểm hai ngôn ngữ cùng bộ khóa).
9. Không thêm phụ thuộc npm. Cần Node ≥ 20 (dùng `X509Certificate.checkIP`, `connectionsCheckingInterval`); Electron 38 (Node 22) thỏa.
