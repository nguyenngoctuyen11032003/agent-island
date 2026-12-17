import { describe, expect, it } from "vitest";
import { isReservedName, isSafeNoteFileName, noteFileNames, safeStem, stamp, uniqueAmong } from "../../src/core/note-name";
import { appTag, buildNote, cleanAppName, extractTags, isTagOnlyLine, mergeTags, normalizeTag, parseNote, serializeNote, stripTags, titleOf } from "../../src/core/note-format";
import { foldText, matchesQuery, snippet } from "../../src/core/note-search";
import { extractCards } from "../../src/core/ent-study";

describe("note-name: tên file an toàn trên Windows", () => {
  it("bỏ ký tự cấm và gộp khoảng trắng", () => {
    expect(safeStem('a<b>c:d"e/f\\g|h?i*j')).toBe("a-b-c-d-e-f-g-h-i-j");
    expect(safeStem("  nhiều   khoảng   trắng ")).toBe("nhiều-khoảng-trắng");
  });
  it("tên dành riêng của Windows được đổi tên", () => {
    for (const n of ["CON", "nul", "Aux", "PRN", "COM1", "lpt9", "con.txt"]) expect(isReservedName(n)).toBe(true);
    expect(safeStem("CON")).toBe("CON-note");
    expect(safeStem("nul")).toBe("nul-note");
    expect(isReservedName("console")).toBe(false);
  });
  it("không kết thúc bằng dấu chấm/khoảng trắng, không bắt đầu bằng dấu chấm", () => {
    expect(safeStem("xong...")).toBe("xong");
    expect(safeStem("...ẩn")).toBe("ẩn");
    expect(safeStem("..")).toBe("");
    expect(safeStem("\u0000\u0001")).toBe("");
  });
  it("cắt độ dài theo ký tự Unicode, không cắt đôi cặp thay thế", () => {
    const s = safeStem("😀".repeat(100), 10);
    expect(Array.from(s).length).toBeLessThanOrEqual(10);
    expect(s.includes("\ufffd")).toBe(false);
    expect(safeStem("a".repeat(500)).length).toBeLessThanOrEqual(60);
  });
  it("bỏ ký tự định dạng/đảo chiều chữ", () => {
    expect(safeStem("abc\u202Efdp.exe")).toBe("abcfdp.exe");
  });
  it("tên ứng viên: có mốc thời gian, hậu tố -2…, luôn hợp lệ", () => {
    const now = new Date(2026, 11, 7, 9, 5, 3);
    expect(stamp(now)).toBe("2026-12-07-090503");
    const it = noteFileNames(now, "Họp nhóm: kế hoạch?");
    const names = [it.next().value, it.next().value, it.next().value];
    expect(names).toEqual(["2026-12-07-090503-Họp-nhóm-kế-hoạch.md", "2026-12-07-090503-Họp-nhóm-kế-hoạch-2.md", "2026-12-07-090503-Họp-nhóm-kế-hoạch-3.md"]);
    for (const n of names) expect(isSafeNoteFileName(n)).toBe(true);
    expect([...noteFileNames(now, "x")].length).toBe(99);
  });
  it("tiêu đề rỗng: chỉ mốc thời gian", () => {
    expect(noteFileNames(new Date(2026, 0, 1, 0, 0, 0), "").next().value).toBe("2026-01-01-000000.md");
  });
  it("đường dẫn thư mục dài làm tên ngắn lại để không vượt MAX_PATH", () => {
    const n = noteFileNames(new Date(2026, 0, 1), "x".repeat(200), 200).next().value as string;
    expect(200 + 1 + n.length).toBeLessThanOrEqual(260);
  });
  it("isSafeNoteFileName chặn đường dẫn, '..', đuôi lạ, tên dành riêng", () => {
    for (const bad of ["../a.md", "a/b.md", "a\\b.md", "..md", "a.txt", "a.md.exe", "con.md", "nul.md", "a.md ", "a.md.", "C:a.md", "", ".md.md\u0000", "a:b.md"]) expect(isSafeNoteFileName(bad), bad).toBe(false);
    expect(isSafeNoteFileName("2026-01-01-000000-ok.md")).toBe(true);
    expect(isSafeNoteFileName("Ghi chú của tôi.MD")).toBe(true);
    expect(isSafeNoteFileName(42)).toBe(false);
    expect(isSafeNoteFileName("a".repeat(300) + ".md")).toBe(false);
  });
  it("uniqueAmong thêm hậu tố cho đến khi trống", () => {
    const taken = new Set(["a.md", "a-2.md"]);
    expect(uniqueAmong("a.md", (c) => taken.has(c))).toBe("a-3.md");
    expect(uniqueAmong("b.md", (c) => taken.has(c))).toBe("b.md");
  });
});

describe("note-format: thẻ và tiêu đề", () => {
  it("normalizeTag", () => {
    expect(normalizeTag("#Công Việc")).toBe("công-việc");
    expect(normalizeTag("123")).toBe("");
    expect(normalizeTag("")).toBe("");
    expect(normalizeTag("a!b@c")).toBe("abc");
    expect(normalizeTag("x".repeat(60))).toBe("");
  });
  it("mergeTags bỏ trùng, giữ thứ tự, giới hạn 20", () => {
    expect(mergeTags(["A", "b"], ["a", "c"], undefined)).toEqual(["a", "b", "c"]);
    expect(mergeTags(Array.from({ length: 50 }, (_, i) => `t${i}`))).toHaveLength(20);
  });
  it("extractTags: lấy #thẻ, bỏ tiêu đề, số, code, URL", () => {
    const body = "# Tiêu đề\nhọp #Work và #việc-nhà\n#123 không phải\nxem http://a.com/#anchor và [x](#y)\n`#incode`\n```\n#fenced\n```\n#cuối";
    expect(extractTags(body)).toEqual(["work", "việc-nhà", "cuối"]);
  });
  it("isTagOnlyLine", () => {
    expect(isTagOnlyLine("#a #b")).toBe(true);
    expect(isTagOnlyLine("#a xong")).toBe(false);
    expect(isTagOnlyLine("# Tiêu đề")).toBe(false);
    expect(isTagOnlyLine("")).toBe(false);
  });
  it("titleOf: dòng có chữ đầu tiên, bỏ ký hiệu markdown, bỏ dòng chỉ thẻ", () => {
    expect(titleOf("\n\n## Kế hoạch tuần\nnội dung")).toBe("Kế hoạch tuần");
    expect(titleOf("#todo\n- [ ] mua sữa")).toBe("mua sữa");
    expect(titleOf("**đậm** thường")).toBe("đậm thường");
    expect(titleOf("")).toBe("Ghi chú");
    expect(titleOf("---\n***\n")).toBe("Ghi chú");
    expect(Array.from(titleOf("x".repeat(300))).length).toBeLessThanOrEqual(80);
  });
  it("tên ứng dụng: bỏ .exe và ký tự điều khiển, thẻ từ tên", () => {
    expect(cleanAppName("Code.exe")).toBe("Code");
    expect(cleanAppName("a\nb\u0000c.EXE")).toBe("a b c");
    expect(appTag("Code.exe")).toBe("code");
    expect(appTag("Google Chrome")).toBe("google-chrome");
    expect(appTag("123.exe")).toBe("");
  });
});

describe("note-format: front matter", () => {
  const sample = "---\ncreated: 2026-12-17T10:20:30.000Z\ntags: [work, code]\napp: Code\nvoice: true\n---\nXin chào\n#work\n";
  it("đọc đủ trường", () => {
    const p = parseNote(sample);
    expect(p.hasFrontMatter).toBe(true);
    expect(p.fields).toEqual({ created: Date.parse("2026-12-17T10:20:30.000Z"), tags: ["work", "code"], app: "Code", voice: true });
    expect(p.body).toBe("Xin chào\n#work\n");
  });
  it("ghi chú người dùng tự viết (không front matter) giữ nguyên từng byte", () => {
    for (const t of ["", "chỉ một dòng", "# Tiêu đề\r\nnội dung\r\n", "\ufeffcó BOM", "---\nxin chào\n---\nthân", "---\n---\nthân", "---\nkhông đóng\nthân"]) {
      const p = parseNote(t);
      expect(p.hasFrontMatter, JSON.stringify(t)).toBe(false);
      expect(p.body).toBe(t.startsWith("\ufeff") ? t.slice(1) : t);
    }
  });
  it("tags dạng danh sách khối, chuỗi phẩy, có #, có nháy", () => {
    expect(parseNote("---\ntags:\n  - a\n  - \"B c\"\n---\nx").fields.tags).toEqual(["a", "b-c"]);
    expect(parseNote("---\ntags: a, #b c\n---\nx").fields.tags).toEqual(["a", "b", "c"]);
    expect(parseNote("---\ntags: ['x', \"y\"]\n---\nx").fields.tags).toEqual(["x", "y"]);
  });
  it("CRLF và BOM", () => {
    const p = parseNote("\ufeff---\r\ncreated: 2026-01-02T03:04:05Z\r\ntags: [a]\r\n---\r\nthân\r\n");
    expect(p.hasFrontMatter).toBe(true);
    expect(p.fields.tags).toEqual(["a"]);
    expect(p.body).toBe("thân\r\n");
  });
  it("giá trị hỏng không làm vỡ: created sai, voice lạ, app rỗng", () => {
    const p = parseNote("---\ncreated: hôm qua\nvoice: maybe\napp:\n---\nx");
    expect(p.fields).toEqual({ tags: [] });
    expect(p.body).toBe("x");
  });
  it("khóa lạ (kể cả nhiều dòng) được giữ khi ghi lại", () => {
    const src = "---\ncreated: 2026-01-01T00:00:00.000Z\naliases:\n  - một\n  - hai\ncssclass: wide\n# chú thích\n---\nthân\n";
    const p = parseNote(src);
    expect(p.extra).toEqual(["aliases:", "  - một", "  - hai", "cssclass: wide", "# chú thích"]);
    const out = serializeNote({ fields: p.fields, body: p.body, extra: p.extra });
    expect(out).toBe(src);
    expect(parseNote(out)).toEqual(p);
  });
  it("khứ hồi: parse(serialize(x)) = x", () => {
    const fields = { created: 1_800_000_000_000, tags: ["a", "việc-nhà"], app: "Visual Studio Code", voice: true };
    const out = serializeNote({ fields, body: "dòng 1\n\ndòng 3" });
    const p = parseNote(out);
    expect(p.fields).toEqual(fields);
    expect(p.body).toBe("dòng 1\n\ndòng 3\n");
  });
  it("app có ký tự đặc biệt được trích dẫn và đọc lại đúng", () => {
    for (const app of ["a: b", "x # y", "true", "123", "dấu \"nháy\"", "Cuối cùng.", "-bắt đầu"]) {
      const out = serializeNote({ fields: { tags: [], app }, body: "x" });
      expect(parseNote(out).fields.app, app).toBe(cleanAppName(app));
    }
  });
  it("front matter không ghi 'created' khi thiếu, không ghi tags rỗng", () => {
    expect(serializeNote({ fields: { tags: [] }, body: "x" })).toBe("---\n---\nx\n");
  });
  it("front matter dài bất thường không bị coi là front matter", () => {
    const long = "---\n" + "k: v\n".repeat(300) + "---\nx";
    expect(parseNote(long).hasFrontMatter).toBe(false);
  });
});

describe("note-format: buildNote / stripTags", () => {
  it("ghi chú mới: created, thẻ trong thân + thẻ ứng dụng, app, voice", () => {
    const r = buildNote("Họp #work\nchi tiết", { now: 1_800_000_000_000, tags: ["code"], app: "Code.exe", voice: true });
    expect(r.title).toBe("Họp #work");
    expect(r.fields).toEqual({ created: 1_800_000_000_000, tags: ["code", "work"], app: "Code", voice: true });
    expect(r.text.startsWith("---\ncreated: 2027-")).toBe(true);
    expect(parseNote(r.text).body).toBe("Họp #work\nchi tiết\n");
  });
  it("chữ đã có front matter được gộp, giữ khóa lạ và created", () => {
    const r = buildNote("---\ncreated: 2020-05-05T00:00:00.000Z\ntags: [cũ]\naliases: [a]\n---\nthân #mới", { now: 5, tags: ["x"] });
    const p = parseNote(r.text);
    expect(p.fields.created).toBe(Date.parse("2020-05-05T00:00:00.000Z"));
    expect(p.fields.tags).toEqual(["cũ", "x", "mới"]);
    expect(p.extra).toEqual(["aliases: [a]"]);
    expect(r.title).toBe("thân #mới");
  });
  it("front matter của ghi chú mới vẫn được study.extractCards bỏ qua (không sinh thẻ rác)", () => {
    const r = buildNote("Câu hỏi :: Trả lời\n", { now: 1_800_000_000_000, tags: ["hoc"], app: "Code", voice: true });
    const cards = extractCards(r.text, "n.md");
    expect(cards.map((c) => [c.q, c.a])).toEqual([["Câu hỏi", "Trả lời"]]);
  });
  it("stripTags bỏ tags/app trong front matter và dòng chỉ thẻ, giữ phần còn lại", () => {
    const src = serializeNote({ fields: { created: 1_800_000_000_000, tags: ["a"], app: "Code", voice: true }, body: "Nội dung #a ở giữa\n#a #b\nhết\n", extra: ["aliases: [z]"] });
    const out = stripTags(src);
    const p = parseNote(out);
    expect(p.fields.tags).toEqual([]);
    expect(p.fields.app).toBeUndefined();
    expect(p.fields.voice).toBe(true);
    expect(p.extra).toEqual(["aliases: [z]"]);
    expect(p.body).toBe("Nội dung #a ở giữa\nhết\n");
  });
  it("stripTags: file thường không đổi nếu không có dòng chỉ thẻ (giữ CRLF)", () => {
    expect(stripTags("a\r\nb\r\n")).toBe("a\r\nb\r\n");
  });
});

describe("note-search", () => {
  const n = { title: "Họp nhóm tuần này", tags: ["công-việc"], app: "Code", body: "Chuẩn bị báo cáo doanh thu quý 4" };
  it("bỏ dấu, không phân biệt hoa/thường", () => {
    expect(foldText("Đường Hồ Chí Minh")).toBe("duong ho chi minh");
    expect(matchesQuery("hop nhom", n)).toBe(true);
    expect(matchesQuery("DOANH THU", n)).toBe(true);
  });
  it("mọi từ phải khớp", () => {
    expect(matchesQuery("báo cáo quý", n)).toBe(true);
    expect(matchesQuery("báo cáo xyz", n)).toBe(false);
  });
  it("#thẻ chỉ khớp thẻ, theo tiền tố", () => {
    expect(matchesQuery("#cong", n)).toBe(true);
    expect(matchesQuery("#doanh", n)).toBe(false);
    expect(matchesQuery("#", n)).toBe(false);
  });
  it("tên ứng dụng và câu rỗng", () => {
    expect(matchesQuery("code", n)).toBe(true);
    expect(matchesQuery("   ", n)).toBe(true);
  });
  it("snippet quanh chỗ khớp, một dòng", () => {
    const body = "dòng đầu\n" + "x ".repeat(100) + "KẾT QUẢ quan trọng " + "y ".repeat(100);
    const s = snippet(body, "ket qua");
    expect(s).toContain("KẾT QUẢ");
    expect(s.includes("\n")).toBe(false);
    expect(Array.from(s).length).toBeLessThanOrEqual(124);
    expect(snippet("abc", "zzz")).toBe("abc");
  });
});
