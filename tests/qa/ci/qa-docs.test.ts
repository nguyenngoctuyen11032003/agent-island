// docs/qa-matrix.md và docs/qa-manual.md phải đầy đủ như Prompt 15.3/15.6 yêu cầu: không ô trống, ⚠️/❌ có lý do,
// ✅ có ngày + bằng chứng, mỗi dòng trỏ tới một bài thử có thật.
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";

const ROOT = join(__dirname, "..", "..", "..");
const matrix = readFileSync(join(ROOT, "docs", "qa-matrix.md"), "utf8");
const manual = readFileSync(join(ROOT, "docs", "qa-manual.md"), "utf8");

interface Row { id: string; cells: string[]; line: number }
const COLS = ["ID", "Điều kiện", "KQ", "Ngày", "Phiên bản", "Người thử", "Bằng chứng hoặc lý do", "Bài thử"];

function rows(): Row[] {
  const out: Row[] = [];
  matrix.split("\n").forEach((line, i) => {
    if (!/^\| [A-Z]{2}-\d+ \|/.test(line)) return;
    // tách theo `|` nhưng không cắt `|` nằm trong `…`
    const cells = line.replace(/^\||\|\s*$/g, "").split(/(?<!\\)\|/).map((c) => c.trim());
    out.push({ id: cells[0]!, cells, line: i + 1 });
  });
  return out;
}

describe("docs/qa-matrix.md", () => {
  const all = rows();

  it("có đủ các nhóm của Prompt 15.3", () => {
    const prefixes = new Set(all.map((r) => r.id.split("-")[0]));
    for (const p of ["OS", "DP", "PW", "AP", "GM", "WK", "FX"]) expect(prefixes, `thiếu nhóm ${p}`).toContain(p);
  });

  it("đủ mọi hàng được liệt kê trong 15.3", () => {
    const text = matrix;
    // Hệ điều hành
    for (const s of ["Windows 10 22H2", "Windows 11 23H2", "24H2/25H2", "ARM64"]) expect(text, s).toContain(s);
    // Màn hình
    for (const s of ["Một màn hình", "Hai màn hình khác DPI", "Cắm/rút màn hình nóng", "1366×768", "4K", "60 Hz", "120 Hz", "144 Hz", "HDR tắt", "HDR bật"]) expect(text, s).toContain(s);
    // Nguồn điện
    for (const s of ["Cắm sạc", "Dùng pin", "Tiết kiệm pin", "Ngủ", "Đóng nắp", "Khóa máy / chuyển người dùng"]) expect(text, s).toContain(s);
    // Ứng dụng
    for (const s of ["Teams", "Zoom", "Google Meet", "Slack", "Discord", "Telegram Desktop", "Zalo", "Outlook cổ điển", "Outlook mới", "Gmail trong Chrome", "Gmail trong Edge", "Spotify", "YouTube Music", "VLC", "Netflix"]) expect(text, s).toContain(s);
    // Game
    for (const s of ["borderless", "Exclusive Fullscreen", "chống gian lận"]) expect(text, s).toContain(s);
    // Máy yếu
    for (const s of ["8 GB RAM", "HDD", "CPU cấp thấp"]) expect(text, s).toContain(s);
    // Mục ⚠️ cần biến thành ✅/❌
    for (const s of ["**Calls**", "**Voice**", "**Peeks**", "**Controls**", "**Updater**", "**Lyrics**", "renderer sập"]) expect(text, s).toContain(s);
  });

  it("mọi hàng có đủ 8 cột và KHÔNG có ô trống", () => {
    expect(all.length).toBeGreaterThan(60);
    for (const r of all) {
      expect(r.cells.length, `${r.id} (dòng ${r.line}) phải có ${COLS.length} cột`).toBe(COLS.length);
      r.cells.forEach((c, i) => expect(c, `${r.id}: ô "${COLS[i]}" trống`).not.toBe(""));
    }
  });

  it("ID không trùng", () => {
    const ids = all.map((r) => r.id);
    expect(new Set(ids).size).toBe(ids.length);
  });

  it("KQ chỉ là ✅, ⚠️ hoặc ❌", () => {
    for (const r of all) expect(["✅", "⚠️", "❌"], `${r.id}: KQ=${r.cells[2]}`).toContain(r.cells[2]);
  });

  it("✅ phải có ngày thật, phiên bản, người thử và bằng chứng dẫn tới tài liệu hoặc số đo", () => {
    for (const r of all.filter((x) => x.cells[2] === "✅")) {
      const [, , , date, version, who, why] = r.cells;
      if (r.id.startsWith("AU-")) { expect(date, r.id).toMatch(/^\d{4}-\d{2}-\d{2}$/); continue; }
      expect(date, `${r.id}: ✅ cần ngày`).toMatch(/^\d{4}-\d{2}-\d{2}/);
      expect(version, `${r.id}: ✅ cần phiên bản`).toMatch(/\d+\.\d+\.\d+/);
      expect(who, `${r.id}: ✅ cần người thử`).not.toMatch(/^chưa/);
      expect(why.length, `${r.id}: ✅ cần bằng chứng cụ thể`).toBeGreaterThan(60);
      expect(why, `${r.id}: ✅ phải dẫn tài liệu`).toMatch(/NOTES\/|README|`scripts\/|tests\//);
    }
  });

  it("⚠️ và ❌ có lý do dài đủ nghĩa (không để 'chưa thử' trơ trọi)", () => {
    for (const r of all.filter((x) => x.cells[2] !== "✅")) {
      const why = r.cells[6]!;
      expect(why.length, `${r.id}: lý do quá ngắn`).toBeGreaterThan(25);
      expect(why, `${r.id}`).not.toMatch(/^(chưa thử|TODO|TBD|\.\.\.|—)\.?$/i);
    }
  });

  it("dòng chưa thử thật thì ngày ghi rõ 'chưa thử' (không bịa ngày) và người thử là 'chưa có'", () => {
    for (const r of all.filter((x) => /^chưa thử/.test(x.cells[3]!))) {
      expect(r.cells[5], `${r.id}`).toMatch(/^chưa có/);
      expect(r.cells[2], `${r.id}: chưa thử thì không được ✅`).not.toBe("✅");
    }
  });

  it("mỗi dòng trỏ tới bài thử có thật trong qa-manual.md (hoặc 'không cần' với cổng tự động)", () => {
    for (const r of all) {
      const ref = r.cells[7]!;
      if (ref === "không cần") { expect(r.id.startsWith("AU-"), `${r.id}`).toBe(true); continue; }
      expect(manual, `${r.id}: không có bài ${ref}`).toMatch(new RegExp(`^### ${ref}\\.`, "m"));
    }
  });

  it("máy dev: số đo được nêu và nói rõ build 26300, một màn hình, không Modern Standby", () => {
    expect(matrix).toContain("10.0.26300");
    expect(matrix).toMatch(/MỘT màn hình/);
    expect(matrix).toMatch(/không có Modern Standby/);
    expect(matrix).toContain("Electron 45.7.0");
  });
});

describe("docs/qa-manual.md", () => {
  const sections = [...manual.matchAll(/^### ([A-G]\d+)\. /gm)].map((m) => m[1]!);
  it("có bài thử đánh số cho mọi nhóm A–G, mỗi bài có ô dán kết quả", () => {
    for (const g of ["A", "B", "C", "D", "E", "F", "G"]) expect(sections.some((s) => s.startsWith(g)), `thiếu nhóm ${g}`).toBe(true);
    for (const id of sections) {
      const body = manual.slice(manual.indexOf(`### ${id}. `)).split(/\n### |\n## /)[0]!;
      expect(body, `bài ${id} thiếu ô dán kết quả`).toMatch(/```\n\(dán kết quả/);
    }
  });
  it("mọi bài trong hướng dẫn được ma trận tham chiếu (không có bài mồ côi)", () => {
    const refs = new Set(rows().map((r) => r.cells[7]));
    for (const id of sections) expect(refs.has(id), `bài ${id} không có dòng nào trong ma trận`).toBe(true);
  });
  it("các bước thử đánh số 1., 2., 3. và có chuẩn bị chung + mẫu ô kết quả", () => {
    expect(manual).toMatch(/^1\. /m);
    expect(manual).toMatch(/Mẫu ô kết quả/);
    expect(manual).toMatch(/AGENT_ISLAND_HOME/);
  });
  it("không bảo người thử kill tiến trình theo tên hay đụng dữ liệu thật", () => {
    expect(manual).not.toMatch(/taskkill\s+\/im/i);
    expect(manual).toMatch(/đừng kết thúc tiến trình theo tên/);
  });
});
