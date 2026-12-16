import { describe, expect, it } from "vitest";
import { langOf, MAX_HIGHLIGHT, tokenize, type Tok } from "../../src/renderer/assistant/highlight";

const join = (t: Tok[]) => t.map((x) => x.v).join("");
const kinds = (t: Tok[], k: string) => t.filter((x) => x.k === k).map((x) => x.v);

const SAMPLES: Record<string, string> = {
  ts: "// cmt\nconst a: number = 0x1F + 2.5e3; /* b */\nfunction f(x) { return `t${x}` + 'q' + \"d\"; }\nf(a);",
  json: '{ "k": "v", "n": -1.5e2, "b": true, "z": null }',
  bash: "# c\nexport FOO=\"bar $HOME\" && echo ${PATH} --verbose -x 42",
  powershell: "<# block #>\n$x = Get-ChildItem -Path 'C:\\' # c\nif ($true) { Write-Host \"hi $x\" }",
  python: "@dec\ndef f(a, b=None):\n    '''doc'''\n    return f\"{a}\" + 'x'  # c\nprint(1.5)",
};

describe("tokenizer", () => {
  it("ghép lại luôn đúng chuỗi gốc (mọi ngôn ngữ + chuỗi chưa đóng khi đang stream)", () => {
    for (const [l, s] of Object.entries(SAMPLES)) {
      expect(join(tokenize(s, l))).toBe(s);
      for (let n = 0; n < s.length; n += 7) expect(join(tokenize(s.slice(0, n), l))).toBe(s.slice(0, n));
    }
  });
  it("ts/js", () => {
    const t = tokenize(SAMPLES.ts!, "ts");
    expect(kinds(t, "kw")).toEqual(expect.arrayContaining(["const", "function", "return"]));
    expect(kinds(t, "com")).toEqual(["// cmt", "/* b */"]);
    expect(kinds(t, "num")).toEqual(expect.arrayContaining(["0x1F", "2.5e3"]));
    expect(kinds(t, "str")).toEqual(expect.arrayContaining(["`t${x}`", "'q'", '"d"']));
    expect(kinds(t, "fn")).toEqual(expect.arrayContaining(["f"]));
  });
  it("json: khóa khác chuỗi giá trị", () => {
    const t = tokenize(SAMPLES.json!, "json");
    expect(kinds(t, "key")).toEqual(['"k"', '"n"', '"b"', '"z"']);
    expect(kinds(t, "str")).toEqual(['"v"']);
    expect(kinds(t, "lit")).toEqual(["true", "null"]);
  });
  it("bash: biến, cờ, chú thích", () => {
    const t = tokenize(SAMPLES.bash!, "sh");
    expect(kinds(t, "com")).toEqual(["# c"]);
    expect(kinds(t, "var")).toEqual(["${PATH}"]);
    expect(kinds(t, "key")).toEqual(["--verbose", "-x"]);
  });
  it("powershell: cmdlet, biến, khối chú thích, $true", () => {
    const t = tokenize(SAMPLES.powershell!, "ps1");
    expect(kinds(t, "com")).toEqual(["<# block #>", "# c"]);
    expect(kinds(t, "fn")).toEqual(expect.arrayContaining(["Get-ChildItem", "Write-Host"]));
    expect(kinds(t, "var")).toContain("$x");
    expect(kinds(t, "lit")).toContain("$true");
    expect(kinds(t, "kw")).toContain("if");
  });
  it("python: decorator, docstring, f-string, từ khóa", () => {
    const t = tokenize(SAMPLES.python!, "py");
    expect(kinds(t, "fn")).toEqual(expect.arrayContaining(["@dec", "print"]));
    expect(kinds(t, "kw")).toEqual(expect.arrayContaining(["def", "return"]));
    expect(kinds(t, "str").join("")).toContain("'''doc'''");
    expect(kinds(t, "lit")).toContain("None");
  });
  it("ngôn ngữ lạ / quá dài → một token chữ thường; chuỗi rỗng → rỗng", () => {
    expect(tokenize("x <b>", "html")).toEqual([{ k: "txt", v: "x <b>" }]);
    expect(tokenize("a".repeat(MAX_HIGHLIGHT + 1), "ts")).toHaveLength(1);
    expect(tokenize("", "ts")).toEqual([]);
    expect(langOf("TypeScript")).toBe("js");
  });
  it("nhanh: 15k ký tự < 60 ms", () => {
    const big = SAMPLES.ts!.repeat(120);
    const t0 = performance.now();
    tokenize(big, "ts");
    expect(performance.now() - t0).toBeLessThan(60);
  });
});
