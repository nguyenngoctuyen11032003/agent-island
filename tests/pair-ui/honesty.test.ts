/**
 * Prompt 14.3 gạch cuối (M10 sec-pair): giao diện/tài liệu KHÔNG hứa "bảo mật tuyệt đối" và mô tả đúng mô hình đe dọa.
 * Quét mọi chuỗi i18n vi/en của ghép đôi, trang điện thoại, các tệp giao diện và mọi tài liệu trong docs/.
 */
import { describe, expect, it } from "vitest";
import { readdirSync, readFileSync, statSync } from "node:fs";
import { join } from "node:path";
import dict from "../../src/renderer/phone/i18n";
import { HOLD_MS } from "../../src/main/phone/page";

const ROOT = join(__dirname, "..", "..");
const read = (p: string) => readFileSync(join(ROOT, p), "utf8");
const walk = (dir: string, re: RegExp, out: string[] = []): string[] => {
  for (const n of readdirSync(join(ROOT, dir))) {
    const rel = `${dir}/${n}`;
    if (statSync(join(ROOT, rel)).isDirectory()) { if (n !== "visual-baseline" && n !== "node_modules") walk(rel, re, out); }
    else if (re.test(n)) out.push(rel);
  }
  return out;
};

/** Lời hứa tuyệt đối: chỉ được xuất hiện trong câu PHỦ ĐỊNH ("không có cách nào đảm bảo bảo mật tuyệt đối"). */
const ABSOLUTE = [
  /(bảo mật|an toàn|riêng tư)\s+(tuyệt đối|100\s*%)/i, /tuyệt đối\s+(an toàn|bảo mật)/i, /hoàn toàn\s+(an toàn|bảo mật|miễn nhiễm)/i,
  /\b(absolute(ly)?|total(ly)?|complete(ly)?|100\s*%|fully|perfect(ly)?)\s+(secure|security|safe|safety|private|privacy|protected)/i,
  /(guarantee[sd]?|đảm bảo)\s+(security|bảo mật|an toàn)/i,
];
/** Lời hứa không bao giờ được viết, kể cả trong câu phủ định. */
const FORBIDDEN = [
  /unhackable|unbreakable|uncrackable|bulletproof|impenetrable|military[- ]grade|chuẩn quân sự/i,
  /không\s+thể\s+(bị\s+)?(hack|tấn công|bẻ khóa|xâm nhập|nghe lén|đọc lén)/i,
  /(cannot|can't|never)\s+be\s+(hacked|breached|intercepted|compromised|cracked)/i,
  /an toàn\s+trước\s+mọi/i, /safe\s+from\s+(all|every)/i,
];
const NEGATION = /\b(không|chưa|đừng|nothing|not|no|cannot|can't|never|nobody|n't)\b/i;

function violations(label: string, text: string): string[] {
  const out: string[] = [];
  for (const sentence of text.split(/(?<=[.!?])\s+|\n+/)) {
    for (const re of FORBIDDEN) if (re.test(sentence)) out.push(`${label}: lời hứa cấm: "${sentence.trim().slice(0, 120)}"`);
    for (const re of ABSOLUTE) if (re.test(sentence) && !NEGATION.test(sentence)) out.push(`${label}: lời hứa tuyệt đối không có phủ định: "${sentence.trim().slice(0, 120)}"`);
  }
  return out;
}

const strings = (lang: "vi" | "en") => Object.entries(dict[lang] as Record<string, string>);

describe("không hứa 'bảo mật tuyệt đối'", () => {
  it("mọi chuỗi i18n vi + en của ghép đôi", () => {
    const bad = (["vi", "en"] as const).flatMap((l) => strings(l).flatMap(([k, v]) => violations(`i18n.${l}.${k}`, v)));
    expect(bad).toEqual([]);
  });

  it("trang web điện thoại (src/main/phone/page.ts) và mọi tệp giao diện ghép đôi", () => {
    const files = ["src/main/phone/page.ts", "src/renderer/PhoneSection.tsx", ...walk("src/renderer/phone", /\.(ts|tsx)$/)];
    const bad = files.flatMap((f) => violations(f, read(f)));
    expect(bad).toEqual([]);
  });

  it("mọi tài liệu trong docs/ (trừ ảnh chuẩn) và mô tả tính năng trong mảnh cài đặt", () => {
    const files = walk("docs", /\.md$/);
    expect(files).toContain("docs/pairing-threat-model.md");
    const bad = [...files.flatMap((f) => violations(f, read(f))), ...violations("settings-fragments/pairing.ts", read("src/main/settings-fragments/pairing.ts"))];
    expect(bad).toEqual([]);
  });

  it("bộ quét tự kiểm: bắt được câu hứa hẹn quá mức, bỏ qua câu phủ định trung thực", () => {
    expect(violations("x", "Kết nối của bạn được bảo mật tuyệt đối.")).not.toEqual([]);
    expect(violations("x", "Your phone link is 100% secure.")).not.toEqual([]);
    expect(violations("x", "Military-grade protection.")).not.toEqual([]);
    expect(violations("x", "Không thể bị hack.")).not.toEqual([]);
    expect(violations("x", "Không có cách nào đảm bảo bảo mật tuyệt đối.")).toEqual([]);
    expect(violations("x", "Nothing can guarantee absolute security.")).toEqual([]);
  });
});

describe("mô tả đúng mô hình đe dọa trong giao diện", () => {
  for (const lang of ["vi", "en"] as const) {
    const d = dict[lang] as Record<string, string>;
    it(`[${lang}] nói rõ KHÔNG bảo vệ khi điện thoại/máy tính bị chiếm hoặc bỏ qua bước so dấu vân tay, và rằng mặc định TẮT`, () => {
      expect(d.threatOut).toMatch(lang === "vi" ? /mất.*mã độc.*mở khóa/s : /lost.*infected.*unlocked/s);
      expect(d.threatOut).toMatch(lang === "vi" ? /tính năng không bảo vệ khi máy tính này đã bị cài mã độc/ : /this PC is already infected/);
      expect(d.threatOut).toMatch(lang === "vi" ? /dấu vân tay/ : /fingerprint/);
      expect(d.threatNote).toMatch(lang === "vi" ? /tuyệt đối/ : /absolute/);
      expect(d.threatNote).toMatch(lang === "vi" ? /TẮT/ : /OFF/);
      expect(d.intro).toMatch(lang === "vi" ? /Mặc định TẮT/ : /OFF by default/);
      expect(d.threatIn).toMatch(lang === "vi" ? /Giảm rủi ro/ : /Reduces the risk/); // "giảm rủi ro", không phải "loại bỏ"
    });
    it(`[${lang}] lệnh nguy hiểm: mô tả đúng cơ chế THẬT (giữ nút ${HOLD_MS / 1000} s), mặc định tắt, nói rõ giới hạn`, () => {
      expect(d.dangerD).not.toMatch(/nhập số|type the number|number shown/i); // cơ chế "nhập số" không tồn tại
      expect(d.dangerD).toMatch(lang === "vi" ? /GIỮ nút ít nhất 1,5 giây/ : /HOLDING the button for at least 1\.5 seconds/);
      expect(d.dangerD).toMatch(lang === "vi" ? /Mặc định TẮT/ : /OFF by default/);
      expect(d.dangerD).toMatch(lang === "vi" ? /không chặn được người đang cầm điện thoại/ : /does not stop someone who is holding a paired phone/);
      expect(d.dangerWarn).toMatch(lang === "vi" ? /tin điện thoại/ : /trust that phone/);
    });
    it(`[${lang}] dấu vân tay: hướng dẫn so với thông tin chứng chỉ của TRÌNH DUYỆT, không phải dãy do trang tự hiện`, () => {
      expect(d.fpHint).toMatch(lang === "vi" ? /thông tin chứng chỉ của trình duyệt/ : /certificate details/);
    });
    it(`[${lang}] nhật ký: nói đúng việc gộp lặp và không ghi nội dung lệnh`, () => {
      expect(d.logIntro).toMatch(lang === "vi" ? /gộp/ : /merged/);
      expect(d.logIntro).toMatch(lang === "vi" ? /nội dung lệnh/ : /command text/);
    });
  }

  it("HOLD_MS (máy chủ ép) khớp với con số nói trong giao diện (1,5 giây)", () => {
    expect(HOLD_MS).toBe(1500);
  });

  it("trang điện thoại tự nói rõ giới hạn (không bảo vệ khi điện thoại/máy tính bị chiếm; dãy dấu vân tay trên trang chỉ để tham khảo)", () => {
    const s = read("src/main/phone/page.ts");
    expect(s).toMatch(/KHÔNG bảo vệ khi điện thoại hoặc máy tính đã bị chiếm quyền/);
    expect(s).toMatch(/does NOT protect you if the phone or the computer is already compromised/);
    expect(s).toMatch(/chỉ để tham khảo, không thay được bước so khớp/);
    expect(s).toMatch(/for reference only and cannot replace that comparison/);
  });
});

describe("docs/pairing-threat-model.md mô tả đúng mô hình đe dọa", () => {
  const doc = read("docs/pairing-threat-model.md");
  it("có đủ các mục bắt buộc", () => {
    for (const h of ["## 1. Tính năng này TẮT theo mặc định", "## 3. Kẻ tấn công và kết quả", "## 4. TLS tự ký và dấu vân tay", "## 6. Giới hạn đã biết", "## 7. Khuyến nghị sử dụng an toàn"]) expect(doc, h).toContain(h);
  });
  it("điều kiện tắt-mặc-định và các điều kiện mở cổng được nêu", () => {
    expect(doc).toMatch(/pairing\.enabled = false/);
    expect(doc).toMatch(/đã chọn một giao diện mạng cụ thể/);
    expect(doc).toMatch(/đang mở phiên ghép đôi \*\*hoặc\*\* đã có ít nhất một thiết bị/);
    expect(doc).toMatch(/`pairing\.allowDanger`\)? cũng TẮT theo mặc định/);
  });
  it("nêu rõ điều KHÔNG được bảo vệ: điện thoại bị chiếm, máy tính bị cài mã độc, bỏ qua so dấu vân tay", () => {
    expect(doc).toMatch(/\*\*KHÔNG được bảo vệ\*\*/);
    expect(doc).toMatch(/Điện thoại đã ghép bị \*\*mất, nhiễm mã độc hoặc người khác cầm lúc đang mở khóa\*\*/);
    expect(doc).toMatch(/Máy tính đã bị cài mã độc/);
    expect(doc).toMatch(/bỏ qua bước so dấu vân tay/);
  });
  it("nêu đúng các biện pháp (mã một lần 2 phút, nonce 30 s, thu hồi tức thời, nhật ký không ghi lệnh) và thừa nhận chưa thử điện thoại thật", () => {
    expect(doc).toMatch(/MỘT lần, sống 2 phút/);
    expect(doc).toMatch(/sống 30 giây theo đồng hồ MÁY CHỦ/);
    expect(doc).toMatch(/Thu hồi\*\*: có hiệu lực ngay/);
    expect(doc).toMatch(/\*\*không\*\* ghi nội dung lệnh/);
    expect(doc).toMatch(/Chưa được thử với điện thoại và mạng Wi-Fi thật/);
    expect(doc).toMatch(/không hứa "bảo mật tuyệt đối"/);
  });
});
