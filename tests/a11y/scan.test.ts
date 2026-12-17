import { describe, expect, it } from "vitest";
import { existsSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { emptyCounts, scanSource, scanTree, type Counts, type Kind } from "./scan-lib";

const ROOT = join(__dirname, "..", "..");
const BASELINE = join(__dirname, "baseline.json");
const kinds = (src: string) => scanSource("x.tsx", src).map((v) => v.kind);

describe("quét tĩnh a11y: bộ quét hiểu đúng các mẫu", () => {
  it("a: nút chỉ icon", () => {
    expect(kinds(`const A = () => <button onClick={f}><Icon name="x" /></button>;`)).toEqual(["a"]);
    expect(kinds(`const A = () => <button><svg><path/></svg></button>;`)).toEqual(["a"]);
    expect(kinds(`const A = () => <button aria-label="Đóng"><Icon name="x" /></button>;`)).toEqual([]);
    expect(kinds(`const A = () => <button title="Đóng"><Icon name="x" /></button>;`)).toEqual([]);
    expect(kinds(`const A = () => <button><Icon name="x" />{t.close}</button>;`)).toEqual([]);
    expect(kinds(`const A = () => <button><Icon name="x" /> Đóng</button>;`)).toEqual([]);
    expect(kinds(`const A = () => <button><Icon name="x" /><span className="ai-sr">Đóng</span></button>;`)).toEqual([]);
    expect(kinds(`const A = () => <button>{busy && <Icon name="x" />}</button>;`)).toEqual(["a"]);
    expect(kinds(`const A = () => <button {...rest}><Icon name="x" /></button>;`)).toEqual([]);
    expect(kinds(`const A = () => <button>Chỉ chữ</button>;`)).toEqual([]);
  });
  it("b: img thiếu alt", () => {
    expect(kinds(`const A = () => <img src="a.png" />;`)).toEqual(["b"]);
    expect(kinds(`const A = () => <img src="a.png" alt="" />;`)).toEqual([]);
    expect(kinds(`const A = () => <img src="a.png" alt={t.x} />;`)).toEqual([]);
  });
  it("c: onClick trên thẻ không tương tác", () => {
    expect(kinds(`const A = () => <div onClick={f}>x</div>;`)).toEqual(["c"]);
    expect(kinds(`const A = () => <span onClick={f}>x</span>;`)).toEqual(["c"]);
    expect(kinds(`const A = () => <div role="button" tabIndex={0} onClick={f}>x</div>;`)).toEqual(["c"]);
    expect(kinds(`const A = () => <div role="button" tabIndex={0} onClick={f} onKeyDown={k}>x</div>;`)).toEqual([]);
    expect(kinds(`const A = () => <div onClick={(e) => e.stopPropagation()}>x</div>;`)).toEqual([]);
    expect(kinds(`const A = () => <button onClick={f}>x</button>;`)).toEqual([]);
  });
  it("d: ô nhập thiếu nhãn", () => {
    expect(kinds(`const A = () => <input type="text" />;`)).toEqual(["d"]);
    expect(kinds(`const A = () => <input placeholder="Tên" />;`)).toEqual(["d"]);
    expect(kinds(`const A = () => <input aria-label="Tên" />;`)).toEqual([]);
    expect(kinds(`const A = () => <label>Tên <input /></label>;`)).toEqual([]);
    expect(kinds(`const A = () => <><label htmlFor="n">Tên</label><input id="n" /></>;`)).toEqual([]);
    expect(kinds(`const A = () => <input type="hidden" />;`)).toEqual([]);
    expect(kinds(`const A = () => <select><option>1</option></select>;`)).toEqual(["d"]);
  });
});

/** Baseline: {đường dẫn: {a,b,c,d}} — chỉ được GIẢM. Tạo lại: `A11Y_UPDATE_BASELINE=1 npx vitest run tests/a11y/scan`. */
const load = (): Record<string, Counts> => (existsSync(BASELINE) ? JSON.parse(readFileSync(BASELINE, "utf8")).files : {});

describe("quét tĩnh a11y: src/renderer/**/*.tsx so với đường cơ sở", () => {
  const { byFile, counts } = scanTree(ROOT);
  if (process.env.A11Y_UPDATE_BASELINE === "1") {
    const total = emptyCounts();
    for (const c of Object.values(counts)) for (const k of Object.keys(total) as Kind[]) total[k] += c[k];
    writeFileSync(BASELINE, JSON.stringify({ note: "Đường cơ sở vi phạm a11y tĩnh (a nút icon thiếu nhãn, b img thiếu alt, c onClick trên div/span, d ô nhập thiếu nhãn). Chỉ được giảm.", total, files: counts }, null, 2) + "\n");
  }
  const base = load();
  it("có đường cơ sở", () => { expect(existsSync(BASELINE)).toBe(true); });
  it("không file nào vượt đường cơ sở ở bất kỳ loại nào (thêm vi phạm mới là đỏ)", () => {
    const bad: string[] = [];
    for (const [file, list] of Object.entries(byFile)) {
      const b = base[file] ?? emptyCounts();
      for (const k of ["a", "b", "c", "d"] as Kind[]) {
        const now = list.filter((v) => v.kind === k);
        if (now.length > b[k]) bad.push(`${file} loại ${k}: ${now.length} > cơ sở ${b[k]}\n    ` + now.map((v) => `dòng ${v.line}: ${v.text}`).join("\n    "));
      }
    }
    expect(bad, bad.join("\n")).toEqual([]);
  });
  it("tổng hiện trạng không vượt tổng cơ sở", () => {
    const sum = (m: Record<string, Counts>) => Object.values(m).reduce((s, c) => s + c.a + c.b + c.c + c.d, 0);
    expect(sum(counts)).toBeLessThanOrEqual(sum(base));
  });
});
