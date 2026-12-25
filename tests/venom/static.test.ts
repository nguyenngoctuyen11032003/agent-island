import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
const read = (p: string) => readFileSync(p, "utf8");

describe("nối dây venom", () => {
  it("vite có trang venom-overlay và trang đó không có media-src", () => {
    const v = read("vite.config.ts");
    expect(v).toMatch(/venomOverlay:\s*resolve\(__dirname,\s*"src\/renderer\/venom-overlay\.html"\)/);
    expect(v).toContain("launcher|cu-pointer|venom-overlay");
  });
  it("trang phủ không tự đặt CSP, không script nội tuyến, trỏ đúng tệp vào", () => {
    const h = read("src/renderer/venom-overlay.html");
    expect(h).not.toMatch(/Content-Security-Policy/i); expect(h).not.toMatch(/<script(?![^>]*src=)/);
    expect(h).toContain('src="./venom-overlay-main.ts"');
  });
  it("cửa sổ phủ: trong suốt, không nhận chuột và không chuyển tiếp, không lấy tiêu điểm, giữ trong suốt", () => {
    const w = read("src/main/venom/overlay-window.ts");
    for (const s of ["transparent: true", "focusable: false", "skipTaskbar: true", "hasShadow: false", "keepTransparent(", "secureWebPreferences(", '"screen-saver"']) expect(w, s).toContain(s);
    expect(w).toMatch(/setIgnoreMouseEvents\(true\)/); expect(w).not.toMatch(/forward:\s*true/);
    expect(w).not.toContain("setContentProtection");
  });
  it("feature không gọi Electron ở mức module và không tạo cửa sổ khi đăng ký", () => {
    const f = read("src/main/features/venom.ts");
    const top = f.split(/export function register/)[0]!;
    expect(top).not.toMatch(/\b(new BrowserWindow|screen\.|powerMonitor\.|app\.)/);
    for (const ch of ['"venom:body"', '"venom:ask"']) expect(f).toContain(ch);
  });
  it("tên sự kiện gửi xuống lớp phủ là chuỗi nguyên văn (cổng ipc-contract đòi vậy)", () => {
    const w = read("src/main/venom/overlay-window.ts");
    expect(w).toContain('"venom:scene"'); expect(w).toContain('"venom:cursor"');
  });
});

describe("nét vẽ venom", () => {
  it("mã vẽ không viết cứng màu, không dùng bộ lọc hay bóng nhòe", () => {
    for (const p of ["src/renderer/venom/draw.ts", "src/renderer/venom/loop.ts", "src/renderer/venom-overlay-main.ts", "src/renderer/venom/overlay.css"]) {
      const t = read(p).replace(/\/\/.*$/gm, "").replace(/\/\*[\s\S]*?\*\//g, "");
      expect(t, p).not.toMatch(/#[0-9a-fA-F]{3,8}\b|\b(?:rgba?|hsla?)\(/);
      expect(t, p).not.toMatch(/shadowBlur|\.filter\s*=|@keyframes|backdrop-filter/);
    }
  });
  it("trang phủ không dùng lại tệp vào của con trỏ trợ lý", () => expect(read("src/renderer/venom-overlay-main.ts")).not.toContain("cu-pointer"));
});

describe("đảo báo thân", () => {
  it("không observe() lại phần tử đang theo dõi (tránh vòng lặp ResizeObserver)", () => {
    expect(read("src/renderer/venom/useVenomBody.ts")).toMatch(/if \(!watched\.has\(el\)\) \{ watched\.add\(el\); ro\.observe\(el\); \}/);
  });
  it("bong bóng bị thay được theo dõi lại; đổi giao diện thì đo lại màu; đang kéo bóng nhỏ thì tự đo lại", () => {
    const h = read("src/renderer/venom/useVenomBody.ts");
    expect(h).toMatch(/for \(const el of \[\.\.\.bubbleEls\(\),/); expect(h.match(/ro\.observe\(el\)/g)).toHaveLength(1);
    expect(h).toMatch(/mo\.observe\(refs\.box\.current, \{ childList: true, subtree: true \}\)/);
    expect(h).toMatch(/theme\.observe\(refs\.stage\.current, \{ attributes: true, attributeFilter: \["style", "class"\] \}\)/);
    expect(h).toMatch(/if \(i\.mini && orbDragState\.active && settle === null\)/);
  });
  it("bóng nói nhỏ: sợi mọc từ viên .mb-pill, tránh thẻ và câu trả lời", () => {
    const h = read("src/renderer/venom/useVenomBody.ts");
    for (const c of [".mb-pill", ".mb-card", ".mb-say"]) expect(h).toContain(c);
    expect(read("src/renderer/App.tsx")).toMatch(/mini: mini && orb\.view\.windowed && orb\.view\.orbShown/);
  });
  it("App.tsx gọi useVenomBody đúng một lần và đọc công tắc venom", () => {
    const a = read("src/renderer/App.tsx");
    expect(a.match(/useVenomBody\(/g)).toHaveLength(1);
    expect(a).toContain('from "./venom/useVenomBody"'); expect(a).toMatch(/on:\s*uiState\.ui\.venom/);
  });
  it("hook: công tắc tắt thì không gắn bộ quan sát nào; gửi bằng kênh nguyên văn; nghe venom:ask", () => {
    const h = read("src/renderer/venom/useVenomBody.ts");
    expect(h).toMatch(/island\??\.venom\??\.invoke\(\s*"body"/); expect(h).toMatch(/\.on\(\s*"ask"/);
    expect(h).toMatch(/if\s*\(\s*!i\.on\s*\)/);
    expect(h).not.toMatch(/screenX|screenY/); // main cộng gốc cửa sổ, renderer chỉ gửi toạ độ trong cửa sổ
  });
});
