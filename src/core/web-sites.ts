/**
 * Trang web hay gửi thông báo: tên hiển thị, màu và ô hình TỰ VẼ (chữ đầu hoặc hình đơn giản). Riêng Facebook và Messenger
 * vẽ đúng logo chính thức bằng vectơ (chủ dự án yêu cầu; THIRD_PARTY_NOTICES.md). Thuần, không tải gì từ mạng.
 */
export type Glyph = "mail" | "bubble" | "calendar" | "video" | "play" | "send" | "phone" | "camera" | "note" | "bag";
export interface Site { id: string; name: string; color: string; /** 1–2 chữ, hoặc hình vẽ sẵn. */ letter?: string; glyph?: Glyph; /** Logo vectơ (nội dung SVG 24×24) thay cho cả ô hình và icon Edge đã lưu. */ logo?: string; hosts: readonly string[] }

const s = (id: string, name: string, color: string, mark: { letter: string } | { glyph: Glyph }, ...hosts: string[]): Site => ({ id, name, color, ...mark, hosts });

/** Đường vẽ logo (lưới 24×24, theo bộ Simple Icons, CC0). Facebook: vòng tròn khoét chữ f, nền trắng phía sau cho chữ trắng. */
const FACEBOOK_LOGO = '<circle cx="12" cy="12" r="11.9" fill="#fff"/><path fill="#0866FF" d="M9.101 23.691v-7.98H6.627v-3.667h2.474v-1.58c0-4.085 1.848-5.978 5.858-5.978.401 0 .955.042 1.468.103a8.68 8.68 0 0 1 1.141.195v3.325a8.623 8.623 0 0 0-.653-.036 26.805 26.805 0 0 0-.733-.009c-.707 0-1.259.096-1.675.309a1.686 1.686 0 0 0-.679.622c-.258.42-.374.995-.374 1.752v1.297h3.919l-.386 2.103-.287 1.564h-3.246v8.245C19.396 23.238 24 18.179 24 12.044c0-6.627-5.373-12-12-12s-12 5.373-12 12c0 5.628 3.874 10.35 9.101 11.647Z"/>';
/** Messenger: bong bóng nền chuyển màu, tia chớp trắng (nền trắng nằm dưới phần khoét). */
const MESSENGER_LOGO = '<defs><linearGradient id="m" x1="0" y1="1" x2="1" y2="0"><stop offset="0" stop-color="#0866FF"/><stop offset=".6" stop-color="#A334FA"/><stop offset="1" stop-color="#FF6F8F"/></linearGradient></defs><ellipse cx="12" cy="11.6" rx="9" ry="8" fill="#fff"/><path fill="url(#m)" d="M12 0C5.24 0 0 4.952 0 11.64c0 3.499 1.434 6.521 3.769 8.61a.96.96 0 0 1 .323.683l.065 2.135a.96.96 0 0 0 1.347.85l2.381-1.053a.96.96 0 0 1 .641-.046A13 13 0 0 0 12 23.28c6.76 0 12-4.952 12-11.64S18.76 0 12 0m7.198 8.963-3.525 5.592a1.8 1.8 0 0 1-2.603.48l-2.804-2.102a.72.72 0 0 0-.867 0l-3.785 2.872c-.505.384-1.165-.222-.825-.758l3.525-5.592a1.8 1.8 0 0 1 2.603-.48l2.804 2.102a.72.72 0 0 0 .866 0l3.786-2.872c.505-.384 1.165.222.825.758"/>';

export const SITES: readonly Site[] = [
  { ...s("facebook", "Facebook", "#0866FF", { letter: "f" }, "facebook.com", "fb.com"), logo: FACEBOOK_LOGO },
  { ...s("messenger", "Messenger", "#0866FF", { glyph: "bubble" }, "messenger.com"), logo: MESSENGER_LOGO },
  s("zalo", "Zalo", "#0068FF", { letter: "Z" }, "zalo.me"),
  s("gmail", "Gmail", "#C5221F", { glyph: "mail" }, "mail.google.com"),
  s("google-chat", "Google Chat", "#00832D", { glyph: "bubble" }, "chat.google.com"),
  s("google-calendar", "Google Calendar", "#1A73E8", { glyph: "calendar" }, "calendar.google.com"),
  s("google-meet", "Google Meet", "#00796B", { glyph: "video" }, "meet.google.com"),
  s("teams", "Teams", "#5B5FC7", { letter: "T" }, "teams.microsoft.com", "teams.live.com", "teams.cloud.microsoft"),
  s("youtube", "YouTube", "#CC0000", { glyph: "play" }, "youtube.com"),
  s("telegram", "Telegram", "#1E8BC3", { glyph: "send" }, "web.telegram.org", "telegram.org", "t.me"),
  s("whatsapp", "WhatsApp", "#128C4B", { glyph: "phone" }, "whatsapp.com"),
  s("instagram", "Instagram", "#C13584", { glyph: "camera" }, "instagram.com"),
  s("tiktok", "TikTok", "#161823", { glyph: "note" }, "tiktok.com"),
  s("slack", "Slack", "#4A154B", { letter: "#" }, "slack.com"),
  s("discord", "Discord", "#5865F2", { letter: "D" }, "discord.com"),
  s("outlook", "Outlook", "#0F6CBD", { glyph: "mail" }, "outlook.live.com", "outlook.office.com", "outlook.office365.com", "outlook.cloud.microsoft"),
  s("linkedin", "LinkedIn", "#0A66C2", { letter: "in" }, "linkedin.com"),
  s("github", "GitHub", "#24292F", { letter: "GH" }, "github.com"),
  s("x", "X", "#000000", { letter: "X" }, "x.com", "twitter.com"),
  s("reddit", "Reddit", "#C73A00", { letter: "r" }, "reddit.com"),
  s("chatgpt", "ChatGPT", "#0F7A5F", { letter: "G" }, "chatgpt.com", "chat.openai.com"),
  s("claude", "Claude", "#B4552F", { letter: "C" }, "claude.ai"),
  s("shopee", "Shopee", "#D9411E", { glyph: "bag" }, "shopee.vn", "shopee.com", "shopee.co.id", "shopee.co.th", "shopee.com.my", "shopee.sg", "shopee.ph", "shopee.tw", "shopee.com.br"),
];

/** Khớp đúng miền hoặc miền con (không khớp "facebook.com.evil.com", "notfacebook.com"). */
export function siteOfHost(host: string): Site | undefined {
  const h = host.toLowerCase();
  return SITES.find((x) => x.hosts.some((d) => h === d || h.endsWith(`.${d}`)));
}

/** Chuỗi là một miền / địa chỉ IP trần (tên của trang ngoài bảng): giao diện làm mờ như nội dung ở chế độ riêng tư. */
export const isBareDomain = (s: string): boolean => /^(?:(?:[a-z0-9-]+\.)+[a-z0-9-]*[a-z][a-z0-9-]*|(?:\d{1,3}\.){3}\d{1,3})$/i.test(s);

/** Tên hiển thị: theo bảng; trang lạ thì chính miền đó (bỏ "www."). */
export const siteName = (host: string): string => siteOfHost(host)?.name ?? host.toLowerCase().replace(/^www\./, "");

const line = (d: string) => `<path d="${d}"/>`;
const GLYPHS: Record<Glyph, string> = {
  mail: line("M5 7h14v10H5z") + line("m5.5 7.5 6.5 5 6.5-5"),
  bubble: line("M12 5.5c-4 0-7 2.6-7 6 0 1.7.8 3.200 2.100 4.300L6.500 19l3.400-1.600c.700.200 1.400.200 2.100.200 4 0 7-2.700 7-6.100s-3-6-7-6z"),
  calendar: line("M6 6.500h12a1 1 0 0 1 1 1v10a1 1 0 0 1-1 1H6a1 1 0 0 1-1-1v-10a1 1 0 0 1 1-1z") + line("M5 10.500h14M9 4.500v4M15 4.500v4"),
  video: line("M5 8h9v8H5z") + line("m14 11 5-2.500v7L14 13"),
  play: '<path d="M9 7.5 17 12l-8 4.5z" fill="#fff"/>',
  send: line("M4.5 11.5 19 5.5l-3.5 13.5-4.5-4.5z") + line("m11 14.500 8-9"),
  phone: line("M8 5.5c-1.4.7-2.2 1.6-2 3 .8 5 4.5 8.7 9.5 9.5 1.4.2 2.3-.6 3-2l-3.2-1.9-1.8 1.6c-2.2-1-3.7-2.5-4.7-4.7l1.6-1.8z"),
  camera: line("M7 7h10a2.500 2.500 0 0 1 2.500 2.500V16a2.500 2.500 0 0 1-2.500 2.500H7A2.500 2.500 0 0 1 4.500 16V9.500A2.500 2.500 0 0 1 7 7z") + '<circle cx="12" cy="12.75" r="3"/>',
  note: line("M10 17V6.500l8-1.500v10.500") + '<circle cx="7.8" cy="17" r="2.2"/><circle cx="15.8" cy="15.5" r="2.2"/>',
  bag: line("M6 9h12l-.8 10H6.800z") + line("M9 11V8a3 3 0 0 1 6 0v3"),
};

/** Nền cho trang lạ: chọn theo miền để hai trang khác nhau dễ phân biệt. */
const PLAIN = ["#5B6B82", "#6D5A8C", "#3F7A6E", "#8A5A44", "#4D6A99", "#7A4F63"];

const svgUrl = (body: string) => `data:image/svg+xml;base64,${btoa(`<svg xmlns="http://www.w3.org/2000/svg" width="64" height="64" viewBox="0 0 24 24">${body}</svg>`)}`;

/** Ô hình của một trang: data URL SVG (dùng như ảnh app). Chỉ chữ đầu của miền lạ đi vào ảnh. */
export function siteTileUrl(host: string): string {
  const site = siteOfHost(host);
  if (site?.logo) return svgUrl(site.logo);
  const color = site?.color ?? PLAIN[[...siteName(host)].reduce((n, c) => (n * 31 + c.charCodeAt(0)) >>> 0, 0) % PLAIN.length]!;
  const letter = site ? site.letter : (/[a-z0-9]/i.exec(siteName(host))?.[0] ?? "?").toUpperCase();
  const mark = site?.glyph
    ? `<g fill="none" stroke="#fff" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round">${GLYPHS[site.glyph]}</g>`
    : `<text x="12" y="${(letter?.length ?? 1) > 1 ? 16 : 17}" text-anchor="middle" font-family="Segoe UI,Arial,sans-serif" font-size="${(letter?.length ?? 1) > 1 ? 11 : 14}" font-weight="700" fill="#fff">${letter}</text>`;
  // Viền trắng mờ: ô màu đen/sẫm vẫn thấy rõ trên nền island tối.
  return svgUrl(`<rect width="24" height="24" rx="6" fill="${color}"/><rect x=".5" y=".5" width="23" height="23" rx="5.5" fill="none" stroke="#fff" stroke-opacity=".22"/>${mark}`);
}
