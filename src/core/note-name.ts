/**
 * Tên file ghi chú (M8, 12.3). Thuần: không fs, không electron, đồng hồ truyền vào.
 * Mục tiêu: tên luôn hợp lệ trên Windows (ký tự cấm, tên dành riêng CON/NUL…, dấu chấm/khoảng trắng cuối, độ dài),
 * duy nhất (thêm hậu tố -2, -3…) và sắp xếp được theo thời gian.
 */

/** Ký tự Windows cấm trong tên file, cộng ký tự điều khiển. */
// eslint-disable-next-line no-control-regex
const FORBIDDEN = /[<>:"/\\|?*\u0000-\u001f\u007f]/g;
/** Thêm những ký tự Obsidian không cho trong tên ghi chú (# ^ [ ]) và dễ làm hỏng liên kết/URL: bỏ khỏi tên mới (file cũ có chúng vẫn đọc được). */
const STEM_STRIP = /[#^[\]]/g;
const RESERVED = /^(con|prn|aux|nul|com[0-9¹²³]|lpt[0-9¹²³])$/i;

export const NOTE_EXT = ".md";
/** Tên file tối đa (Windows cho 255; chừa chỗ cho hậu tố và đường dẫn dài). */
export const NOTE_NAME_MAX = 120;
/** Đường dẫn đầy đủ nên dưới mức này (MAX_PATH = 260, chừa lề). */
const PATH_BUDGET = 240;
const SUFFIX_TRIES = 99;

/** Phần tên (không đuôi) có tên dành riêng của Windows không? Tính cả dạng "CON.txt" (phần trước dấu chấm đầu). */
export function isReservedName(name: string): boolean {
  const base = name.split(".")[0]!.trim();
  return RESERVED.test(base);
}

/** Làm sạch một đoạn chữ thành tên file: bỏ ký tự cấm, gộp khoảng trắng, cắt dấu chấm/khoảng trắng cuối, tránh tên dành riêng. Có thể trả "". */
export function safeStem(text: string, max = 60): string {
  let s = text.normalize("NFC").replace(FORBIDDEN, " ").replace(STEM_STRIP, " ").replace(/\s+/g, " ").trim();
  // Chữ lạ không in được (định dạng, hướng chữ) làm tên file khó nhìn và dễ giả mạo đuôi: bỏ.
  s = s.replace(/[\p{Cf}\p{Cs}\p{Co}\p{Cn}]/gu, "");
  s = s.replace(/^[.\s-]+/, "");
  s = clip(s, max).replace(/[.\s-]+$/, "");
  s = s.replace(/\s/g, "-");
  if (!s) return "";
  if (isReservedName(s)) s = `${s}-note`;
  return s;
}

/** Cắt theo số ký tự Unicode (không cắt đôi cặp thay thế). */
function clip(s: string, max: number): string {
  const cps = Array.from(s);
  return cps.length <= max ? s : cps.slice(0, max).join("");
}

const p2 = (n: number) => String(n).padStart(2, "0");
/** "2026-12-17-102030" theo giờ địa phương: sắp xếp tên = sắp xếp thời gian. */
export function stamp(d: Date): string {
  return `${d.getFullYear()}-${p2(d.getMonth() + 1)}-${p2(d.getDate())}-${p2(d.getHours())}${p2(d.getMinutes())}${p2(d.getSeconds())}`;
}

/**
 * Các tên file ứng viên, thử lần lượt (người gọi ghi bằng flag "wx" và thử tên kế tiếp khi EEXIST):
 *   "<stamp>[-<tiêu đề>].md", "…-2.md", … "…-99.md".
 * `dirLength` = độ dài đường dẫn thư mục, để cả đường dẫn không vượt MAX_PATH.
 */
export function* noteFileNames(now: Date, title: string, dirLength = 0): Generator<string> {
  const room = Math.max(12, Math.min(60, PATH_BUDGET - dirLength - 1 - 24 - NOTE_EXT.length));
  const stem = safeStem(title, room);
  const base = `${stamp(now)}${stem ? "-" + stem : ""}`;
  yield base + NOTE_EXT;
  for (let i = 2; i <= SUFFIX_TRIES; i++) yield `${base}-${i}${NOTE_EXT}`;
}

/** Tên có thể dùng làm `id` ghi chú (chỉ là tên file trơn trong thư mục ghi chú: không đường dẫn, không "..", đuôi .md/.markdown). */
export function isSafeNoteFileName(name: unknown): name is string {
  if (typeof name !== "string" || name.length === 0 || name.length > 255) return false;
  if (/[<>:"/\\|?*\u0000-\u001f\u007f]/.test(name)) return false;
  if (name === "." || name === ".." || name.startsWith("..")) return false;
  if (/[. ]$/.test(name) || /^\s/.test(name)) return false;
  if (!/\.(md|markdown)$/i.test(name)) return false;
  if (isReservedName(name)) return false;
  return true;
}

/** Tên không trùng trong tập đã có (so sánh không phân biệt hoa/thường như NTFS): "a.md" → "a-2.md" → "a-3.md"… Dùng khi xuất. */
export function uniqueAmong(name: string, taken: (candidate: string) => boolean): string {
  if (!taken(name)) return name;
  const dot = name.lastIndexOf(".");
  const stem = dot > 0 ? name.slice(0, dot) : name;
  const ext = dot > 0 ? name.slice(dot) : "";
  for (let i = 2; i <= SUFFIX_TRIES + 900; i++) {
    const c = `${stem}-${i}${ext}`;
    if (!taken(c)) return c;
  }
  throw new Error("Không tìm được tên file trống");
}
