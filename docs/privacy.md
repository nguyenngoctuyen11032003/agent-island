# Chính sách riêng tư của Agent Island / Agent Island Privacy Policy

**Tiếng Việt** ở phần 1, **English** ở phần 2 (nội dung tương đương).

> **Dành cho người phát hành, đọc trước khi công bố:**
> - Ngày hiệu lực: `<điền khi phát hành>`. Tên pháp nhân/người chịu trách nhiệm và địa chỉ liên hệ: `<điền khi phát hành>`.
> - Văn bản này mô tả **đúng những gì mã nguồn hiện làm** (đối chiếu từng câu với `NOTES/sec-privacy.md` và danh sách kết nối trong `src/core/priv-connections.ts`). Mã đổi thì văn bản phải đổi; test `tests/priv/net-scan.test.ts` sẽ báo đỏ khi có kết nối mạng mới chưa được khai báo, đó là lúc cập nhật mục 3.
> - **Cần tham khảo ý kiến pháp lý** (luật bảo vệ dữ liệu cá nhân của nơi bạn phát hành: GDPR, CCPA, Nghị định 13/2023/NĐ-CP…) trước khi phát hành thương mại hoặc rộng rãi. Văn bản này không phải tư vấn pháp lý.
> - Các câu có dấu đã kiểm chứng bằng test; xem `NOTES/sec-privacy.md`.

---

# 1. Tiếng Việt

**Ngày hiệu lực:** `<điền khi phát hành>`

## 1.1. Tóm tắt trong một phút

- Agent Island **không có telemetry**: không gửi thống kê sử dụng, không gửi báo cáo lỗi tự động, không có SDK phân tích, không có quảng cáo.
- **Dữ liệu của bạn nằm trên máy bạn**, trong một thư mục riêng (mặc định `C:\Users\<tên bạn>\.agent-island`).
- Island **chỉ kết nối ra Internet khi bạn bật tính năng cần nó** (cập nhật, lịch trực tuyến, lời bài hát, trợ lý AI dùng khóa API, connector Live Activity…). Trang **Cài đặt, Riêng tư & dữ liệu** liệt kê đầy đủ từng kết nối, tên máy chủ, lý do, dữ liệu gửi ra, và nút tắt.
- Bạn có thể **xuất** dữ liệu của mình và **xóa toàn bộ** dữ liệu của mình ngay trong ứng dụng.
- Mật khẩu, token đăng nhập, khóa API **được mã hóa bằng kho khóa của Windows** (DPAPI, qua `safeStorage` của Electron) khi nằm trên đĩa. Có vài ngoại lệ, nói thẳng ở mục 5.

## 1.2. Island lưu gì trên máy bạn

Tất cả nằm trong thư mục dữ liệu của Island, trừ khi ghi khác. Danh sách thật, kèm dung lượng, xem ở **Cài đặt, Riêng tư & dữ liệu, Dữ liệu trên máy bạn**.

| Nhóm | Nội dung | Lưu ở đâu | Giữ bao lâu |
|---|---|---|---|
| Cài đặt | Lựa chọn của bạn | Tệp trong thư mục dữ liệu | Tới khi bạn xóa |
| Hộp thư hợp nhất | Thông báo Windows và tin từ agent gom lại | Mặc định **chỉ trong bộ nhớ**. Nếu bạn bật lưu: cơ sở dữ liệu trên máy, nội dung mã hóa | Theo cài đặt (mặc định 7 ngày khi bật lưu) |
| Mã xác thực (OTP) | Mã một lần nhận ra trong thông báo | **Chỉ trong bộ nhớ**, không ghi đĩa, không đưa vào trợ lý AI, không vào nhật ký | Tự xóa sau thời gian bạn đặt (mặc định 5 phút) |
| Lịch | Tiêu đề, giờ, địa điểm, link họp | Bản lưu tạm mã hóa; link iCal và token đăng nhập mã hóa | Cửa sổ 7 ngày qua đến 14 ngày tới |
| Clipboard | Văn bản bạn sao chép (tắt sẵn) | Bộ nhớ, hoặc tệp mã hóa nếu bạn bật lưu; bỏ qua trình quản lý mật khẩu và chuỗi giống mật khẩu/khóa | Theo cài đặt |
| Việc cần làm, ghi chú, tập trung, Kệ | Những gì bạn tự nhập | Tệp trên máy. Ghi chú Markdown nằm trong thư mục **bạn chọn** | Tới khi bạn xóa |
| Theo dõi agent AI | Sự kiện hook của Claude Code/Codex: tên công cụ, lệnh (đã che bí mật), trạng thái; kể cả khi không có hook: sổ phiên và transcript của Claude Code, rollout của Codex (chỉ đọc: trạng thái, tên phiên, bản rút gọn của prompt và câu trả lời cuối) | Phiên và nhật ký quyết định trong thư mục dữ liệu | Nhật ký quyết định: theo cài đặt (mặc định 30 ngày) |
| Trợ lý | Câu hỏi và trả lời | Lịch sử trò chuyện trong thư mục dữ liệu | Tới khi bạn xóa |
| Ghép đôi điện thoại | Thiết bị đã ghép | Chỉ lưu **dạng băm**; nhật ký kết nối | Nhật ký theo cài đặt |
| Live Activity | Trạng thái do công cụ của bạn đẩy lên | Trạng thái trong bộ nhớ; plugin lưu băm token; mật khẩu/token connector mã hóa | Tới khi bạn xóa |

Island **không quét ổ đĩa** của bạn. Launcher chỉ đọc tên tệp trong các thư mục bạn cho phép và thư mục Tệp gần đây của Windows.

**Thông báo của trang web** (chỉ khi bạn bật chép thông báo Windows): để biết một thông báo của trình duyệt đến từ trang nào, Island đọc **chỉ đọc** cơ sở dữ liệu thông báo của Windows (`%LOCALAPPDATA%\Microsoft\Windows\Notifications\wpndatabase.db`), đúng bản ghi của thông báo đang chép, và chỉ lấy: tên nơi gửi, dòng ghi nguồn gốc, liên kết mở (chỉ giữ tên miền) và đường dẫn icon; sau đó đọc tệp icon trang mà Edge đã lưu trong thư mục dữ liệu của Edge. Không sửa, không sao chép cơ sở dữ liệu, không gửi đi đâu và không tải icon từ mạng. Nếu bạn bật lưu hộp thư, tên miền của trang được lưu cùng mục ở dạng không mã hóa, như tên ứng dụng gửi.

## 1.3. Island kết nối tới đâu

Danh sách đầy đủ và cập nhật nằm trong ứng dụng (Cài đặt, Riêng tư & dữ liệu). Tóm tắt:

| Tính năng | Máy chủ | Khi nào | Gửi gì |
|---|---|---|---|
| Kiểm tra cập nhật | `github.com` (và `api.github.com`, `*.githubusercontent.com`) | Khi mở app (nếu bật mục cập nhật) | Không gửi nội dung của bạn; GitHub thấy IP và phiên bản |
| Lịch Google | `accounts.google.com`, `oauth2.googleapis.com`, `www.googleapis.com` | Sau khi **bạn đăng nhập** | Token đăng nhập để đọc lịch (quyền chỉ đọc) |
| Lịch Microsoft | `login.microsoftonline.com`, `graph.microsoft.com` | Sau khi bạn đăng nhập | Token đăng nhập để đọc lịch (chỉ đọc) |
| Lịch iCal | Máy chủ của link bạn dán | Sau khi bạn dán link | Không gửi nội dung của bạn |
| Lịch CalDAV | `caldav.icloud.com`, `caldav.fastmail.com` hoặc máy chủ bạn nhập | Sau khi bạn thêm tài khoản | Tên đăng nhập + mật khẩu ứng dụng |
| Lời bài hát | `lrclib.net` | Chỉ sau khi bạn đồng ý | Tên bài, nghệ sĩ, thời lượng |
| Trợ lý (khóa API) | `api.anthropic.com` | Khi bạn chọn dùng khóa API và đặt câu hỏi | Câu hỏi và ngữ cảnh bạn cho phép, kèm khóa API |
| Trợ lý (CLI) | Không do Island mở | Khi bạn hỏi | Island chuyển câu hỏi cho chương trình CLI của bạn; chương trình đó tự quyết định gửi đi đâu |
| Live Activity: OBS, Home Assistant, Jira, Linear | Địa chỉ bạn nhập; `api.linear.app` | Khi bạn bật Live Activity **và** connector đó | Thông tin đăng nhập của connector tới đúng địa chỉ đó |
| Tải mô hình giọng nói/giọng đọc | `huggingface.co`, `github.com` | Chỉ khi bạn bấm Tải | Không gửi nội dung của bạn |
| Thư viện Microsoft Visual C++ cho nhận dạng giọng nói | `aka.ms`, `download.visualstudio.microsoft.com` | Chỉ khi máy thiếu thư viện và bạn bấm Sửa ngay / Tải về | Không gửi nội dung của bạn |
| Ghép đôi điện thoại, liên kết duyệt quyền, chia sẻ tệp từ Kệ | **Không có máy chủ ngoài**: mở cổng trong mạng nội bộ | Ghép đôi: khi bạn bật. Liên kết duyệt quyền/chia sẻ Kệ: 10 phút khi bạn bấm | Yêu cầu duyệt quyền / tệp bạn chọn. Hai chức năng sau dùng HTTP thường: chỉ dùng ở mạng bạn tin cậy |
| Máy chủ hook, cổng Live Activity | **Không có máy chủ ngoài**: chỉ `127.0.0.1` | Hook luôn chạy; Live Activity khi bạn bật | Không gửi ra ngoài |

Mọi kết nối mạng đều để lộ **địa chỉ IP** của bạn cho máy chủ đầu bên kia, như khi mở một trang web.

Island **không** có phần "hộp thư Gmail/Telegram": mã không có kết nối nào như vậy.

## 1.4. Quyền truy cập (OAuth) tối thiểu

Island chỉ xin quyền **chỉ đọc** theo mặc định:

- Google: `calendar.readonly`, `tasks.readonly`.
- Microsoft: `Calendars.Read`, `Tasks.Read`, `User.Read`, `offline_access`.

Quyền ghi (`calendar.events`, `tasks`, `Calendars.ReadWrite`, `Tasks.ReadWrite`) chỉ được xin khi bạn chủ động bật tính năng ghi. Bạn có thể thu hồi quyền bất cứ lúc nào ở trang quản lý tài khoản Google/Microsoft và xóa tài khoản trong Island.

## 1.5. Chia sẻ màn hình

Island nhận biết khi bạn đang chia sẻ màn hình (từ tín hiệu có sẵn của hộp thư) và, nếu bật **Che số và mã khi chia sẻ màn hình**, che OTP và số thẻ. Đây là lớp che bổ sung, không thay thế việc bạn tự kiểm tra trước khi chia sẻ.

## 1.6. Xuất và xóa dữ liệu của bạn

- **Xuất dữ liệu**: lưu bản sao đọc được (JSON) vào thư mục bạn chọn, kèm `manifest.json` liệt kê từng tệp. Bản xuất **không bao giờ** chứa mật khẩu, token, khóa hay tệp mã hóa.
- **Xóa toàn bộ dữ liệu của tôi**: xem trước danh sách, xác nhận hai bước (gõ từ xác nhận), **không hoàn tác**. Xóa mọi tệp trong thư mục dữ liệu của Island, kể cả token và khóa đã lưu, rồi khởi động lại app. Island **không** xóa tệp của bạn ở nơi khác (ghi chú Markdown, ảnh chụp màn hình, thư mục tải xuống) và **không** sửa `~/.claude`, `~/.codex`. Script hook mà Claude Code/Codex đang trỏ tới được giữ lại để các công cụ đó không bị lỗi; hãy gỡ hook trong Cài đặt trước nếu muốn bỏ.
- Dữ liệu duyệt web nội bộ của khung cửa sổ (do Chromium/Electron giữ ở thư mục riêng của hệ điều hành) nằm ngoài thư mục dữ liệu và không bị xóa bởi nút trên.

## 1.7. Nói thẳng về giới hạn

- **Token của máy chủ hook** (`token` trong thư mục dữ liệu) là tệp văn bản thường: Windows không áp dụng quyền `0600`. Bảo vệ của nó là quyền thư mục hồ sơ người dùng (chỉ bạn, quản trị viên và SYSTEM đọc được) và việc máy chủ chỉ nghe ở `127.0.0.1`. Phần mềm khác chạy dưới tài khoản của bạn đọc được tệp này.
- **Khóa riêng TLS của ghép đôi điện thoại** hiện là tệp PEM thường (có thu hẹp quyền bằng `icacls` khi được).
- **Token `island login`** của công cụ dòng lệnh nằm trong tệp thường; thu hồi trong trang Live Activity.
- **Lịch sử trò chuyện với trợ lý và dữ liệu phiên agent** nằm ở tệp thường (không phải thông tin đăng nhập, nhưng là nội dung riêng tư). Ai dùng được tài khoản Windows của bạn đọc được.
- Island **không** đảm bảo an toàn nếu máy bạn đã bị cài mã độc hoặc người khác có quyền truy cập tài khoản Windows của bạn.

## 1.8. Trẻ em, thay đổi, liên hệ

- Island không nhắm tới trẻ em và không thu thập dữ liệu của ai trên máy chủ nào do dự án vận hành (dự án không vận hành máy chủ thu thập dữ liệu).
- Khi chính sách thay đổi, ngày hiệu lực ở đầu trang được cập nhật và thay đổi được ghi trong ghi chú phát hành.
- Liên hệ: `<điền khi phát hành>`.

## 1.9. Hướng dẫn tạo OAuth client của riêng bạn (cho người dựng bản phát hành)

Island **không** kèm sẵn client ID hay khóa nào. Muốn dùng lịch Google/Microsoft, người dùng hoặc người phát hành tự tạo OAuth client. Các bước chi tiết nằm trong `NOTES/calendar-providers.md`, mục "Việc cần bạn làm" (Google khoảng dòng 75 đến 83, Microsoft khoảng dòng 85 đến 90). Tóm tắt:

1. **Google** (Google Cloud Console): tạo project, bật Google Calendar API và Google Tasks API, cấu hình màn hình đồng ý OAuth (External), thêm scope chỉ đọc, tạo OAuth client loại **Desktop app**, dán Client ID/Secret vào Cài đặt Lịch. Với ứng dụng máy tính, "secret" của Google không thực sự bí mật.
2. **Microsoft** (Entra ID): đăng ký ứng dụng, loại tài khoản "mọi thư mục và tài khoản cá nhân", redirect `http://127.0.0.1` (Mobile and desktop), bật public client, quyền ủy quyền chỉ đọc, dán Application (client) ID. Không cần secret.
3. **Lưu ý trạng thái Testing của Google**: ứng dụng ở trạng thái "Testing" có refresh token **hết hạn sau 7 ngày**, tối đa 100 người dùng thử; muốn dùng lâu dài phải xác minh ứng dụng hoặc để mỗi người dùng tự mang client ID.

> **Đối chiếu lại tài liệu hiện hành của Google (và Microsoft) trước khi phát hành**: chính sách OAuth, hạn refresh token, yêu cầu xác minh và tên menu thay đổi theo thời gian; mục này ghi theo `NOTES/calendar-providers.md` tại thời điểm viết.

---

# 2. English

**Effective date:** `<fill in at release>`

> For the release owner: the effective date, the legal entity/responsible person, and the contact address are `<fill in at release>`. This text describes what the source code does today. **Get legal review** (GDPR, CCPA, and your local data-protection law) before any commercial or wide release; this is not legal advice. Statements marked **[verify]** depend on work done in other branches (see `NOTES/sec-privacy.md`); keep them only after you have verified them in the release build.

## 2.1. One-minute summary

- Agent Island has **no telemetry**: no usage statistics, no automatic crash reports, no analytics SDK, no ads.
- **Your data stays on your PC**, in its own folder (default `C:\Users\<you>\.agent-island`).
- Island **connects to the Internet only when you turn on a feature that needs it** (updates, online calendars, lyrics, the AI assistant with an API key, Live Activity connectors…). **Settings, Privacy & data** lists every connection, the server name, the reason, the data sent, and a button to switch it off.
- You can **export** your data and **delete everything** from inside the app.
- Passwords, sign-in tokens and API keys are **encrypted with the Windows keychain** (DPAPI through Electron `safeStorage`) when stored on disk. There are a few exceptions, stated plainly in 2.7.

## 2.2. What Island keeps on your PC

Everything lives in Island's data folder unless noted. The real list with sizes is under **Settings, Privacy & data, Data on this PC**.

| Group | Content | Where | How long |
|---|---|---|---|
| Settings | Your choices | A file in the data folder | Until you delete it |
| Unified inbox | Windows notifications and agent messages | **Memory only** by default. If you turn on saving: a local database, content encrypted | Per setting (7 days by default when saving) |
| One-time codes (OTP) | Codes recognised in notifications | **Memory only**; never written to disk, never sent to the AI assistant, never logged | Erased after the time you set (default 5 minutes) **[verify]** |
| Calendar | Title, time, location, meeting link | Encrypted cache; iCal links and sign-in tokens encrypted | Window from 7 days back to 14 days ahead |
| Clipboard | Text you copy (off by default) | Memory, or an encrypted file if you turn saving on; skips password managers and password/key-like strings | Per setting |
| Tasks, notes, focus, Shelf | What you type yourself | Files on this PC. Markdown notes live in a folder **you choose** | Until you delete them |
| AI agent monitoring | Hook events from Claude Code/Codex: tool name, command (secrets masked), status; also without hooks: Claude Code's session registry and transcripts and Codex rollouts (read-only: status, session name, a short form of your prompt and of the last reply) | Sessions and a decision log in the data folder | Decision log: per setting (30 days by default) |
| Assistant | Your questions and the answers | Chat history in the data folder | Until you delete it |
| Phone pairing | Paired devices | **Hashes only**; a connection log | Log per setting |
| Live Activity | Status pushed by your own tools | Status in memory; plugins store token hashes; connector passwords/tokens encrypted | Until you delete them |

Island **does not scan your disk**. The launcher only reads file names in the folders you allow and the Windows Recent folder.

**Website notifications** (only when you turn on mirroring of Windows notifications): to tell which website a browser notification comes from, Island reads the Windows notification database (`%LOCALAPPDATA%\Microsoft\Windows\Notifications\wpndatabase.db`) **read-only**, only the record of the notification being mirrored, and takes only the sender ID, the attribution line, the launch link (only the domain is kept) and the icon path; it then reads the site icon file Edge has saved in its own data folder. The database is never changed or copied, nothing is sent anywhere and no icon is downloaded. If you turn on saving for the inbox, the site's domain is stored with the item unencrypted, like the sending app's name.

## 2.3. Where Island connects

The complete, current list is inside the app (Settings, Privacy & data). Summary:

| Feature | Server | When | What is sent |
|---|---|---|---|
| Update check | `github.com` (and `api.github.com`, `*.githubusercontent.com`) | On start (if updates are on) | None of your content; GitHub sees your IP and the version |
| Google Calendar | `accounts.google.com`, `oauth2.googleapis.com`, `www.googleapis.com` | After **you sign in** | Your sign-in token, to read the calendar (read-only) |
| Microsoft Calendar | `login.microsoftonline.com`, `graph.microsoft.com` | After you sign in | Your sign-in token, to read the calendar (read-only) |
| iCal calendar | The server of the link you pasted | After you paste a link | None of your content |
| CalDAV calendar | `caldav.icloud.com`, `caldav.fastmail.com`, or the server you enter | After you add an account | Username and app password |
| Lyrics | `lrclib.net` | Only after you agree | Track title, artist, duration |
| Assistant (API key) | `api.anthropic.com` | When you choose an API key and ask a question | Your question and the context you allow, plus your API key |
| Assistant (CLI) | None opened by Island | When you ask | Island hands your question to your CLI program; that program decides where data goes |
| Live Activity: OBS, Home Assistant, Jira, Linear | The address you enter; `api.linear.app` | When Live Activity **and** that connector are on | The connector's credentials, to that address only |
| Speech/voice model download | `huggingface.co`, `github.com` | Only when you press Download | None of your content |
| Microsoft Visual C++ runtime for speech recognition | `aka.ms`, `download.visualstudio.microsoft.com` | Only when the runtime is missing and you press Fix now / Download | None of your content |
| Phone pairing, permission link, Shelf file sharing | **No outside server**: opens a port on the local network | Pairing: when you turn it on. Permission link/Shelf sharing: 10 minutes after you press the button | Permission requests / the files you pick. The last two use plain HTTP: use them only on a network you trust |
| Hook server, Live Activity port | **No outside server**: `127.0.0.1` only | Hook always runs; Live Activity when you turn it on | Nothing goes out |

Every network connection reveals your **IP address** to the server on the other end, like opening a web page.

Island has **no** "Gmail/Telegram inbox" feature: there is no such connection in the code.

## 2.4. Minimal OAuth scopes

By default Island asks for **read-only** access:

- Google: `calendar.readonly`, `tasks.readonly`.
- Microsoft: `Calendars.Read`, `Tasks.Read`, `User.Read`, `offline_access`.

Write scopes (`calendar.events`, `tasks`, `Calendars.ReadWrite`, `Tasks.ReadWrite`) are only requested if you deliberately turn on writing. You can revoke access at any time on your Google/Microsoft account page and remove the account inside Island.

## 2.5. Screen sharing

Island notices when you are sharing your screen (using the inbox's existing signal) and, if **Mask numbers and codes while sharing the screen** is on, hides OTPs and card numbers **[verify]**. This is an extra layer; it does not replace checking before you share.

## 2.6. Export and delete your data

- **Export data** saves a readable copy (JSON) into a folder you choose, with a `manifest.json` listing every file. An export **never** contains passwords, tokens, keys or encrypted files.
- **Delete all my data** shows a preview, needs two-step confirmation (type the confirmation word) and **cannot be undone**. It deletes every file in Island's data folder, including stored tokens and keys, then restarts the app. Island does **not** delete your files stored elsewhere (Markdown notes, screenshots, downloads) and does **not** edit `~/.claude` or `~/.codex`. The hook scripts that Claude Code/Codex point to are kept so those tools do not break; remove the hook in Settings first if you want it gone.
- The window frame's own browser data (kept by Chromium/Electron in a separate OS folder) is outside the data folder and is not removed by that button.

## 2.7. Plain statement of limits

- The **hook server token** (`token` in the data folder) is a plain text file: Windows ignores the `0600` mode. Its protection is the permissions of your user profile folder (only you, administrators and SYSTEM can read it) and the fact that the server listens on `127.0.0.1` only. Other software running as your account can read it.
- The **TLS private key for phone pairing** is currently a plain PEM file (permissions narrowed with `icacls` when possible).
- The **`island login` token** of the command-line tool is in a plain file; revoke it on the Live Activity page.
- **Assistant chat history and agent session data** sit in plain files (not credentials, but private content). Anyone who can use your Windows account can read them.
- Island **cannot** keep you safe if your PC already has malware or someone else has access to your Windows account.

## 2.8. Children, changes, contact

- Island is not aimed at children, and the project runs no server that collects anyone's data.
- When this policy changes, the effective date above is updated and the change is listed in the release notes.
- Contact: `<fill in at release>`.

## 2.9. Creating your own OAuth client (for whoever builds a release)

Island ships **no** client ID or key. To use Google/Microsoft calendars, the user or release owner creates their own OAuth client. The detailed steps are in `NOTES/calendar-providers.md`, section "Việc cần bạn làm" (Google around lines 75 to 83, Microsoft around lines 85 to 90). In short:

1. **Google** (Cloud Console): create a project, enable the Google Calendar API and Google Tasks API, set up the OAuth consent screen (External), add the read-only scopes, create an OAuth client of type **Desktop app**, paste the Client ID/Secret into Calendar settings. For desktop apps Google's "secret" is not truly secret.
2. **Microsoft** (Entra ID): register an app, account type "any directory and personal accounts", redirect `http://127.0.0.1` (Mobile and desktop), allow public client flows, delegated read-only permissions, paste the Application (client) ID. No secret needed.
3. **Google "Testing" status**: an app in Testing has refresh tokens that **expire after 7 days** and at most 100 test users; for long-term use, verify the app or let each user bring their own client ID.

> **Re-check Google's (and Microsoft's) current documentation before release**: OAuth policy, refresh-token lifetime, verification requirements and menu names change over time; this section follows `NOTES/calendar-providers.md` as of writing.
