# Thông báo bên thứ ba — Agent Island

Agent Island phát hành theo **GPL-3.0-or-later** (xem `LICENSE`). Tệp này liệt kê mã và tài liệu bên thứ ba mà bản phát hành dùng hoặc tham khảo.

## Tham khảo thiết kế: Quiera Island

- Nguồn: https://github.com/quierapro/quiera-island
- Giấy phép: GPL-3.0
- Cách dùng: đối chiếu hành vi, giao diện và ý tưởng. Gồm viên thuốc bung/thu, hold-to-allow cho lệnh nguy hiểm, hook Claude/Codex, peeks, lịch, lời bài hát, đóng gói và cập nhật. Mã Agent Island viết lại bằng TypeScript/Electron, không chép mã Rust/Tauri. Vì dựa trên một dự án GPL-3.0, Agent Island cũng theo GPL-3.0-or-later.

## Thư viện đi kèm bản phát hành (dependencies)

Các thư viện dưới đây được đóng gói trong `app.asar` của trình cài. Phiên bản lấy từ `package-lock.json` lúc viết.

| Thư viện | Phiên bản | Giấy phép | Nguồn |
|---|---|---|---|
| react | 19.3.1 | MIT | https://github.com/react/react |
| react-dom | 19.3.1 | MIT | https://github.com/react/react |
| scheduler | 0.28.0 | MIT | https://github.com/react/react |
| motion | 12.43.0 | MIT | https://github.com/motiondivision/motion |
| framer-motion | 12.43.0 | MIT | https://github.com/motiondivision/motion |
| motion-dom | 12.43.0 | MIT | https://github.com/motiondivision/motion |
| motion-utils | 12.39.0 | MIT | https://github.com/motiondivision/motion |
| qrcode-generator | 1.5.2 | MIT | https://github.com/kazuhikoarase/qrcode-generator |
| tslib | 2.9.1 | 0BSD | https://github.com/microsoft/tslib |

## Bộ icon (icon set)

Icon giao diện (`src/renderer/icons.tsx` và các `icons.tsx` của từng khu vực) là SVG **tự thiết kế** trong repo: lưới 24 px, nét 1,5–2 px, đầu nét bo tròn, phát hành cùng giấy phép của dự án. Không có gói icon bên thứ ba nào trong phụ thuộc, không dùng SF Symbols của Apple. Một số hình đơn giản (ví dụ đồng hồ lịch sử, bút soạn thảo, mở rộng/thu nhỏ) giống ý tưởng phổ biến ở các bộ như Lucide (ISC) hay Feather (MIT); nếu sau này sao chép đường nét từ bộ nào thì phải ghi tên bộ, phiên bản và giấy phép vào đây. Icon ứng dụng do `scripts/make-icon.mjs` sinh ra. Icon của ứng dụng/nguồn (Gmail, Zalo, Telegram…) lấy từ chính ứng dụng trên máy người dùng lúc chạy, không đóng gói logo thương hiệu vào repo. Thông báo của trang web dùng icon trang mà Edge đã lưu trên máy (đọc lúc chạy); không có thì vẽ ô hình tự thiết kế (`src/core/web-sites.ts`: một màu gợi nhớ cùng chữ đầu hoặc hình chung như phong bì, bong bóng chat), không phải logo và không chép tệp hình của thương hiệu. Ngoại lệ theo yêu cầu của chủ dự án: Facebook và Messenger vẽ đúng logo chính thức bằng đường vẽ vectơ (theo bộ Simple Icons, CC0; logo là nhãn hiệu của Meta), dùng cả khi Edge đã lưu icon trang vì bản lưu chỉ 16–32 px. Tên các dịch vụ là nhãn hiệu của chủ sở hữu, chỉ dùng để chỉ nơi gửi.

## Mẫu âm thanh của thú cưng

Giọng mèo và chó (`src/renderer/symbi/sounds/`) cắt từ các bản thu dưới đây. Trang của từng tệp ghi [CC0 1.0](https://creativecommons.org/publicdomain/zero/1.0/) (đọc ngày 2026-12-26 và 2026-12-27). CC0 không bắt buộc ghi công; bảng này để truy nguồn. Trang archive.org gồm nhiều tệp thì tên tệp đã lấy ghi ở mục `trong` của `scripts/symbi/nguon-am-thanh.json`.

| Bản thu | Tác giả | Giấy phép | Trang tệp | Dùng làm |
|---|---|---|---|---|
| JorgeTheCatMeowing | người tải lên archive.org, không ghi tên | CC0 1.0 | https://archive.org/details/JorgeTheCatMeowing | meo, đáp lời |
| Tomcat calling.webm | Drummyfish | CC0 1.0 | https://commons.wikimedia.org/wiki/File:Tomcat_calling.webm | meo |
| Tomcats conflict.webm | Drummyfish | CC0 1.0 | https://commons.wikimedia.org/wiki/File:Tomcats_conflict.webm | meo |
| Meow of a Siamese cat - freemaster2.wav | freemaster2 | CC0 1.0 | https://commons.wikimedia.org/wiki/File:Meow_of_a_Siamese_cat_-_freemaster2.wav | meo |
| Cat hissing - Zabuhailo.wav | Zabuhailo | CC0 1.0 | https://commons.wikimedia.org/wiki/File:Cat_hissing_-_Zabuhailo.wav | khè |
| Voice Test Error.wav | Kineticsquid | CC0 1.0 | https://commons.wikimedia.org/wiki/File:Voice_Test_Error.wav | sủa, đáp lời |
| Puppy at a night.ogg | Knites | CC0 1.0 | https://commons.wikimedia.org/wiki/File:Puppy_at_a_night.ogg | ư ử, đáp lời |
| perrojugando | Albert Murillo | CC0 1.0 | https://archive.org/details/perrojugando | thở dốc sau khi chạy |
| Ronroneo gato.WAV | Albert Murillo | CC0 1.0 | https://archive.org/details/ronroneo-gato | mèo gừ khi được vuốt, gừ khi ngủ |
| ANMLCat-Samsung Galaxy Smartphone, CU_Yawn_Nicholas Judy_TDC.wav | Nicholas A. Judy | CC0 1.0 | https://archive.org/details/Designers-Choice-Collection-Animals | mèo ngáp |
| ANMLDog_Mutt, Sniffing, Quickly, Two Long Sniffs_The Designer's Choice_GNRL1.wav | Nicholas A. Judy | CC0 1.0 | https://archive.org/details/Designers-Choice-Collection-Animals | chó đánh hơi |
| R24-17-Fast Dog Panting.wav | USC Cinema / Sunset Editorial | CC0 1.0 | https://archive.org/details/Red_Library_Animals_Dogs | chó thở vui khi được vuốt |
| Gos carlí.wav | Albert Murillo | CC0 1.0 | https://archive.org/details/GosCarl | chó ngáy khẽ khi ngủ |
| HMNSnor-Blue Snowball Microphone_Snoring, Breathing, Nose_Nicholas Judy_TDC.wav | Nicholas A. Judy | CC0 1.0 | https://archive.org/details/Designers-Choice-Collection-Human | hơi thở đều khi chó ngủ (người thở mũi, đã lọc tối) |

Đã sửa: cắt đoạn, khử ồn, đổi cao độ và tốc độ, giãn nhịp, chỉnh âm sắc, hát lại tiếng meo và ăng ẳng (giữ âm sắc và nhịp của bản thu, đặt cao độ mới, có lẫn chút tiếng thật ở tiếng chó), ép phổ và đặt nhịp thở cho các vòng nền, nối thành vòng lặp, cân độ to (`scripts/symbi/lay-mau.py`). Tiếng của Umbra, tiếng vỗ, tiếng chân, tiếng liếm và gãi lông, tiếng lăn, tiếng gió và mọi tiếng còn lại do `src/core/symbi/voice.ts` tổng hợp bằng công thức.

## Môi trường chạy

| Thành phần | Phiên bản | Giấy phép | Nguồn |
|---|---|---|---|
| Electron (gồm Chromium, Node.js) | 38.8.6 | MIT; thành phần Chromium và Node.js theo giấy phép riêng, kèm trong `LICENSES.chromium.html` của bản cài | https://github.com/electron/electron |

## Thư viện Microsoft Visual C++ (đi kèm bản phát hành)

| Tệp (x64, trong `resources/vcrt`) | Phiên bản | Giấy phép | Nguồn |
|---|---|---|---|
| `vcomp140.dll`, `msvcp140.dll`, `vcruntime140.dll`, `vcruntime140_1.dll` | 14.x (≥ 14.40; lấy lúc build) | Microsoft Software License Terms cho Visual C++ 2015–2022 Redistributable / Visual Studio (độc quyền, không phải mã nguồn mở) | https://aka.ms/vs/17/release/vc_redist.x64.exe hoặc thư mục redist của Visual Studio; điều khoản: https://visualstudio.microsoft.com/license-terms/ |

© Microsoft Corporation. Các tệp này được giữ nguyên byte và chữ ký của Microsoft (`scripts/fetch-vcrt.mjs` kiểm chữ ký khi build, không commit vào kho). Chúng không thuộc phạm vi GPL-3.0-or-later của Agent Island: app không liên kết với chúng, chỉ chép cạnh các chương trình nhận dạng và đọc được tải riêng (whisper.cpp, Piper) để Windows mới cài chạy được.

## Công cụ build (không đi kèm bản phát hành)

| Công cụ | Giấy phép |
|---|---|
| TypeScript | Apache-2.0 |
| Vite, @vitejs/plugin-react, Vitest | MIT |
| electron-builder | MIT |
| concurrently, cross-env, wait-on | MIT |

## Dịch vụ bên ngoài (chỉ khi người dùng bật)

- **LRCLIB** (https://lrclib.net): lời bài hát. API công khai, không cần khóa. Chỉ gửi tên bài, nghệ sĩ và thời lượng.
- **GitHub Releases**: kiểm tra và tải bản cập nhật. Chỉ chạy khi người dùng bật hoặc bấm "Kiểm tra ngay".

## Kiểm giấy phép tự động (M10)

`scripts/check-licenses.mjs` đọc `package-lock.json`, đối chiếu từng gói với danh sách giấy phép tương thích GPL-3.0-or-later trong `scripts/license-policy.json` và chạy trong CI (job `supply`) lẫn `release.yml`. Ngoại lệ phải ghi lý do trong chính tệp chính sách. Kết quả lần kiểm 2026-12-18 (488 gói trong lock, gồm công cụ build):

| Giấy phép | Số gói |
|---|---|
| MIT | 395 |
| ISC | 44 |
| BSD-3-Clause | 17 |
| Apache-2.0 | 10 |
| BlueOak-1.0.0 | 9 |
| BSD-2-Clause | 6 |
| 0BSD, Python-2.0, CC-BY-4.0 | 1 mỗi loại |
| Biểu thức OR (`MIT OR CC0-1.0`, `WTFPL OR MIT`, `WTFPL OR ISC`) | 3 |
| WTFPL (chỉ `truncate-utf8-bytes`, phụ thuộc gián tiếp của công cụ build, **không** đi kèm bản phát hành) | 1, có ngoại lệ ghi lý do |

Không có giấy phép lạ, thiếu, hoặc không tương thích (GPL-2.0-only, SSPL, giấy phép "non-commercial"…) trong phụ thuộc chạy thật. SBOM chạy thật (`npm run sbom`, CycloneDX) liệt kê 8 gói; `tslib` (0BSD) nằm trong lock không đánh dấu dev (phụ thuộc tùy chọn của framer-motion) nên vẫn được ghi ở bảng trên.

## Công cụ quét bảo mật (chạy bằng `npx`, không nằm trong dependencies)

| Công cụ | Phiên bản đã dùng | Giấy phép | Dùng để |
|---|---|---|---|
| [Electronegativity](https://github.com/doyensec/electronegativity) (`@doyensec/electronegativity`) | 1.10.3 | Apache-2.0 | Quét cấu hình/mẫu mã không an toàn của Electron (kết quả: `NOTES/sec-supply.md`) |
| `@electron/fuses` | 1.8.0 (đi kèm electron-builder 26) | MIT | Lật và đọc Electron Fuses khi đóng gói |
| `npm audit`, `npm sbom` | npm 11 | Artistic-2.0 (npm) | Khuyến cáo lỗ hổng, SBOM CycloneDX |

Cập nhật bảng này mỗi khi thêm dependency. Danh sách đầy đủ của bản đang cài: `npm ls --omit=dev --all`.
