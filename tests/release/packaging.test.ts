// Gói 12 (g12-pkg): đóng gói — báo cáo dung lượng, manifest winget, kiểm cấu hình/bản dựng.
// Không chạy electron-builder (chậm): dùng thư mục tạm dựng tay + chính cấu hình thật của kho.
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { afterEach, describe, expect, it } from "vitest";
// @ts-expect-error script .mjs không có khai báo kiểu
import { signedByMicrosoft, VCRT_DLLS } from "../../scripts/fetch-vcrt.mjs";
// @ts-expect-error script .mjs không có khai báo kiểu
import { asarGroupKey, buildReport, flattenAsar, formatMB, groupSizes, parseAsarHeader, renderReport, walkDir } from "../../scripts/size-report.mjs";
// @ts-expect-error script .mjs không có khai báo kiểu
import { fillManifests, manifestNames, PLACEHOLDER_SHA, readTemplates, repoSubdir, sha256File, validateManifests } from "../../scripts/make-winget-manifest.mjs";
// @ts-expect-error script .mjs không có khai báo kiểu
import { checkArtifacts, checkPackaging, runtimeExternals, yamlTopList } from "../../scripts/release-check.mjs";

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), "..", "..");
const dirs: string[] = [];
const tmp = () => { const d = mkdtempSync(join(tmpdir(), "ai-pkg-")); dirs.push(d); return d; };
afterEach(() => { for (const d of dirs.splice(0)) rmSync(d, { recursive: true, force: true }); });

/** Dựng tệp asar tối thiểu đúng định dạng pickle của Electron (đủ cho parseAsarHeader). */
function makeAsar(files: Record<string, number>, unpacked: string[] = []): Buffer {
  const root: { files: Record<string, unknown> } = { files: {} };
  let offset = 0;
  for (const [path, size] of Object.entries(files)) {
    const parts = path.split("/");
    let node = root;
    for (const p of parts.slice(0, -1)) node = ((node.files[p] ??= { files: {} }) as typeof root);
    node.files[parts[parts.length - 1]] = unpacked.includes(path) ? { size, unpacked: true } : { size, offset: String(offset) };
    if (!unpacked.includes(path)) offset += size;
  }
  const json = Buffer.from(JSON.stringify(root), "utf8");
  const padded = Math.ceil(json.length / 4) * 4;
  const buf = Buffer.alloc(16 + padded);
  buf.writeUInt32LE(4, 0); buf.writeUInt32LE(8 + padded, 4); buf.writeUInt32LE(4 + padded, 8); buf.writeUInt32LE(json.length, 12);
  json.copy(buf, 16);
  return Buffer.concat([buf, Buffer.alloc(offset)]);
}

function fakeUnpacked(root: string, o: { locales?: string[]; asar?: Record<string, number>; hook?: boolean; vcrt?: boolean } = {}) {
  mkdirSync(join(root, "resources", "vcrt"), { recursive: true });
  if (o.vcrt !== false) for (const f of VCRT_DLLS as string[]) writeFileSync(join(root, "resources", "vcrt", f), "dll");
  mkdirSync(join(root, "locales"), { recursive: true });
  mkdirSync(join(root, "resources", "hook"), { recursive: true });
  writeFileSync(join(root, "Agent Island.exe"), Buffer.alloc(5000));
  for (const l of o.locales ?? ["en-US", "vi"]) writeFileSync(join(root, "locales", `${l}.pak`), Buffer.alloc(100));
  writeFileSync(join(root, "resources", "app.asar"), makeAsar(o.asar ?? { "dist/main/main/index.js": 300, "dist/renderer/assets/a.js": 900, "node_modules/qrcode-generator/qrcode.js": 50, "package.json": 20 }));
  if (o.hook !== false) writeFileSync(join(root, "resources", "hook", "hook.js"), "// hook");
}

describe("size-report", () => {
  it("formatMB dùng 1 MB = 1.000.000 byte", () => {
    expect(formatMB(85_000_000)).toBe("85.0 MB");
    expect(formatMB(1_234_567, 2)).toBe("1.23 MB");
  });
  it("đọc đầu asar và làm phẳng cây tệp (kể cả tệp unpacked)", () => {
    const buf = makeAsar({ "a/b/c.js": 10, "a/d.js": 5, "top.json": 7, "a/e.node": 99 }, ["a/e.node"]);
    const flat = flattenAsar(parseAsarHeader(buf)) as { rel: string; size: number; unpacked: boolean }[];
    expect(flat.map((f) => f.rel).sort()).toEqual(["a/b/c.js", "a/d.js", "a/e.node", "top.json"]);
    expect(flat.find((f) => f.rel === "a/e.node")?.unpacked).toBe(true);
    expect(flat.reduce((s, f) => s + f.size, 0)).toBe(121);
  });
  it("asar cụt hoặc rỗng thì ném lỗi rõ ràng", () => {
    expect(() => parseAsarHeader(Buffer.alloc(4))).toThrow(/quá ngắn/);
    const b = makeAsar({ "x.js": 1 }); b.writeUInt32LE(99999, 12);
    expect(() => parseAsarHeader(b)).toThrow(/cụt/);
  });
  it("khóa gộp: gói node_modules (có @scope), thư mục dist", () => {
    expect(asarGroupKey("node_modules/react/index.js")).toBe("node_modules/react");
    expect(asarGroupKey("node_modules/@x/y/z.js")).toBe("node_modules/@x/y");
    expect(asarGroupKey("dist/renderer/assets/a.js")).toBe("dist/renderer/assets");
    expect(asarGroupKey("dist/renderer/index.html")).toBe("dist/renderer");
    expect(asarGroupKey("package.json")).toBe("package.json");
  });
  it("groupSizes sắp giảm dần và đếm tệp", () => {
    const g = groupSizes([{ rel: "a/1", size: 5 }, { rel: "b/1", size: 9 }, { rel: "a/2", size: 6 }], (r: string) => r.split("/")[0]);
    expect(g).toEqual([{ key: "a", size: 11, files: 2 }, { key: "b", size: 9, files: 1 }]);
  });
  it("buildReport/renderReport trên thư mục dựng tay: locale, asar, ngân sách", () => {
    const root = tmp(); fakeUnpacked(root);
    const installer = join(root, "..", `Setup-${Math.random().toString(36).slice(2)}.exe`);
    writeFileSync(installer, Buffer.alloc(2_000_000)); dirs.push(installer);
    const r = buildReport({ root, installer, budgetMB: 1 });
    expect(r.locales).toEqual(["en-US", "vi"]);
    expect(r.asar.files).toBe(4);
    expect(r.asar.modules).toEqual(["qrcode-generator"]);
    expect(r.overBudget).toBe(true);
    expect(r.overByBytes).toBe(1_000_000);
    expect(walkDir(root).some((f: { rel: string }) => f.rel === "resources/app.asar")).toBe(true);
    const text = renderReport(r) as string;
    expect(text).toContain("VƯỢT 1.0 MB");
    expect(text).toContain("dist/renderer/assets");
  });
  it("không có bộ cài thì không kết luận vượt/đạt", () => {
    const root = tmp(); fakeUnpacked(root);
    const r = buildReport({ root, installer: null });
    expect(r.overBudget).toBeNull();
  });
});

describe("winget manifest", () => {
  const tpl = () => readTemplates();
  it("3 mẫu đã commit hợp lệ, SHA là giá trị giữ chỗ (bị chặn khi --require-real)", () => {
    expect(validateManifests(tpl())).toEqual([]);
    expect(validateManifests(tpl(), { requireReal: true }).join("|")).toMatch(/giữ chỗ/);
    expect(tpl().installer).toContain(PLACEHOLDER_SHA);
  });
  it("tên tệp và thư mục kho winget-pkgs đúng quy ước", () => {
    expect(manifestNames("A.B")).toEqual({ version: "A.B.yaml", installer: "A.B.installer.yaml", locale: "A.B.locale.en-US.yaml" });
    expect(repoSubdir("NguyenNgocTuyen.AgentIsland", "0.2.0").split(/[\\/]/)).toEqual(["manifests", "n", "NguyenNgocTuyen", "AgentIsland", "0.2.0"]);
  });
  it("fillManifests điền phiên bản/URL/SHA/ngày, bỏ chú thích mẫu, giữ tiêu đề schema và vẫn hợp lệ", () => {
    const sha = "ab".repeat(32);
    const f = fillManifests(tpl(), { version: "0.2.0", url: "https://github.com/o/r/releases/download/v0.2.0/Agent-Island-Setup-0.2.0.exe", sha256: sha, date: "2026-12-31" });
    expect(f.installer).toContain(`InstallerSha256: ${sha.toUpperCase()}`);
    expect(f.installer).toContain("ReleaseDate: 2026-12-31");
    expect(f.installer.split("\n")[0]).toMatch(/^# yaml-language-server: \$schema=.*installer\.1\.9\.0/);
    expect(f.installer).not.toContain("MANIFEST MẪU");
    expect(f.locale).toContain("/releases/tag/v0.2.0");
    expect(validateManifests(f, { requireReal: true })).toEqual([]);
  });
  it("từ chối đầu vào xấu", () => {
    const ok = { version: "0.2.0", url: "https://x/y/Agent-Island-Setup-0.2.0.exe", sha256: "a".repeat(64), date: "2026-01-01" };
    expect(() => fillManifests(tpl(), { ...ok, version: "v0.2" })).toThrow(/Phiên bản/);
    expect(() => fillManifests(tpl(), { ...ok, url: "http://x/y.exe" })).toThrow(/https/);
    expect(() => fillManifests(tpl(), { ...ok, sha256: "zz" })).toThrow(/SHA-256/);
    expect(() => fillManifests(tpl(), { ...ok, date: "1/1/2026" })).toThrow(/YYYY-MM-DD/);
  });
  it("validate bắt lệch phiên bản, sai loại trình cài, sai phạm vi, URL không chứa phiên bản", () => {
    const base = tpl();
    expect(validateManifests({ ...base, locale: base.locale.replace("PackageVersion: 0.1.0", "PackageVersion: 0.1.1") }).join("|")).toMatch(/PackageVersion không khớp/);
    expect(validateManifests({ ...base, installer: base.installer.replace("nullsoft", "exe") }).join("|")).toMatch(/nullsoft/);
    expect(validateManifests({ ...base, installer: base.installer.replace("Scope: user", "Scope: machine") }).join("|")).toMatch(/Scope/);
    expect(validateManifests({ ...base, installer: base.installer.replace("v0.1.0/Agent-Island-Setup-0.1.0", "v9/Agent-Island-Setup") }).join("|")).toMatch(/không chứa phiên bản/);
    expect(validateManifests({ ...base, installer: base.installer.replace(/InstallerSha256: .*/, "InstallerSha256: abc") }).join("|")).toMatch(/InstallerSha256/);
  });
  it("sha256File trả HEX HOA đúng", async () => {
    const d = tmp(); const f = join(d, "x.exe"); writeFileSync(f, "abc");
    expect(await sha256File(f)).toBe("BA7816BF8F01CFEA414140DE5DAE2223B00361A396177A9CB410FF61F20015AD");
  });
});

describe("release-check: cấu hình đóng gói của chính kho này", () => {
  it("checkPackaging(kho) đạt", () => { expect(checkPackaging(ROOT)).toEqual([]); });
  it("chỉ giữ locale vi + en-US, không đặt compression: maximum (không có lợi), đã loại bản đồ nguồn và gói đã gộp vào renderer", () => {
    const cfg = readFileSync(join(ROOT, "electron-builder.yml"), "utf8");
    expect(yamlTopList(cfg, "electronLanguages")).toEqual(["en-US", "vi"]);
    expect(cfg).not.toMatch(/^compression:/m);
    const files = yamlTopList(cfg, "files") as string[];
    for (const f of ["dist/**", "!**/*.map", "!**/*.d.ts", "!node_modules/react/**", "!node_modules/react-dom/**", "!node_modules/motion/**"]) expect(files).toContain(f);
    expect(files).not.toContain("!node_modules/qrcode-generator/**");
  });
  it("runtimeExternals: mã chạy ở tiến trình chính chỉ nạp qrcode-generator (react/motion nằm ở renderer)", () => {
    expect(runtimeExternals(ROOT)).toContain("qrcode-generator");
    expect(runtimeExternals(ROOT)).not.toContain("react");
    expect(runtimeExternals(ROOT)).not.toContain("motion");
  });
  it("gói tiến trình chính nạp mà files lại loại → báo lỗi; gói renderer chưa loại → báo lỗi", () => {
    const d = tmp();
    mkdirSync(join(d, "src", "main"), { recursive: true }); mkdirSync(join(d, "src", "renderer"), { recursive: true });
    mkdirSync(join(d, "packaging", "portable", "files"), { recursive: true });
    writeFileSync(join(d, "src", "main", "a.ts"), 'import q from "qrcode-generator";\nimport p from "node:path";\nimport "./x";');
    writeFileSync(join(d, "src", "renderer", "b.tsx"), 'import R from "react";');
    writeFileSync(join(d, "package.json"), JSON.stringify({ dependencies: { "qrcode-generator": "1", react: "1" } }));
    const base = readFileSync(join(ROOT, "electron-builder.yml"), "utf8");
    writeFileSync(join(d, "electron-builder.yml"), base.replace("  - \"!node_modules/react/**\"\n", "").replace("  - \"!node_modules/qrcode-generator/{test,README.md,qrcode.d.ts,qrcode_SJIS.js,qrcode_UTF8.js}\"\n", "  - \"!node_modules/qrcode-generator/**\"\n"));
    const errs = (checkPackaging(d) as string[]).join("\n");
    expect(errs).toMatch(/"qrcode-generator" được mã chạy/);
    expect(errs).toMatch(/"react" chỉ nằm trong bundle renderer/);
  });
  it("thiếu electronLanguages hoặc locale vi → báo lỗi", () => {
    const d = tmp();
    mkdirSync(join(d, "src"), { recursive: true });
    writeFileSync(join(d, "package.json"), JSON.stringify({ dependencies: {} }));
    const base = readFileSync(join(ROOT, "electron-builder.yml"), "utf8");
    writeFileSync(join(d, "electron-builder.yml"), base.replace(/^electronLanguages:\n(?:  - .*\n)+/m, ""));
    expect((checkPackaging(d) as string[]).join("\n")).toMatch(/thiếu electronLanguages/);
    writeFileSync(join(d, "electron-builder.yml"), base.replace("  - vi\n", "  - fr\n"));
    expect((checkPackaging(d) as string[]).join("\n")).toMatch(/phải có vi/);
  });
});

describe("release-check: bản đã dựng", () => {
  it("đạt: locale vi+en, asar sạch, bộ cài dưới trần; cảnh báo khi chưa đạt mục tiêu 85 MB", () => {
    const d = tmp(); fakeUnpacked(join(d, "win-unpacked"));
    writeFileSync(join(d, "Agent-Island-Setup-9.9.9.exe"), Buffer.alloc(3_000_000));
    const r = checkArtifacts(d, { capMB: 5, budgetMB: 2 });
    expect(r.errors).toEqual([]);
    expect(r.warnings.join("|")).toMatch(/chưa đạt mục tiêu 2 MB/);
  });
  it("lỗi: locale thừa, .map, gói đã gộp, thiếu hook, vượt trần", () => {
    const d = tmp();
    fakeUnpacked(join(d, "win-unpacked"), { locales: ["en-US", "vi", "fr", "de"], asar: { "node_modules/react/index.js": 5, "node_modules/react/index.js.map": 5, "node_modules/qrcode-generator/q.js": 1 }, hook: false });
    writeFileSync(join(d, "Agent-Island-Setup-9.9.9.exe"), Buffer.alloc(3_000_000));
    const e = (checkArtifacts(d, { capMB: 2 }).errors as string[]).join("\n");
    expect(e).toMatch(/Locale Chromium thừa trong bản dựng: de, fr/);
    expect(e).toMatch(/1 tệp \.map/);
    expect(e).toMatch(/gói đã gộp vào renderer: react/);
    expect(e).toMatch(/hook\.js/);
    expect(e).toMatch(/vượt trần/);
  });
  it("thiếu DLL Visual C++ trong resources/vcrt → lỗi", () => {
    const d = tmp(); fakeUnpacked(join(d, "win-unpacked"), { vcrt: false });
    expect((checkArtifacts(d).errors as string[]).join("\n")).toMatch(/resources\/vcrt\/vcomp140\.dll/);
  });
  it("thư mục sai thì báo rõ", () => {
    expect((checkArtifacts(tmp()).errors as string[])[0]).toMatch(/không phải thư mục win-unpacked/);
  });
});

describe("bản portable", () => {
  it("cấu hình portable kế thừa cấu hình chính, đích zip, tên tệp riêng, kèm README", () => {
    const p = readFileSync(join(ROOT, "packaging", "portable", "electron-builder.portable.yml"), "utf8");
    expect(p).toMatch(/^extends:\s*electron-builder\.yml\s*$/m);
    expect(p).toMatch(/target:\s*zip/);
    expect(p).toMatch(/artifactName:\s*Agent-Island-Portable-\$\{version\}-win-x64\.zip/);
    const txt = readFileSync(join(ROOT, "packaging", "portable", "files", "README-portable.txt"), "utf8");
    expect(txt).toMatch(/SmartScreen/);
    expect(txt).toMatch(/%APPDATA%/);
  });
});

describe("DLL Visual C++ đi kèm (scripts/fetch-vcrt.mjs)", () => {
  it("cấu hình đóng gói, lệnh build và workflow đều lấy/kèm build/vcrt; thư mục đó không commit", () => {
    const read = (f: string) => readFileSync(join(ROOT, f), "utf8");
    expect(read("electron-builder.yml")).toMatch(/from: build\/vcrt\r?\n\s+to: vcrt/);
    const scripts = JSON.parse(read("package.json")).scripts as Record<string, string>;
    for (const n of ["dist", "dist:portable"]) expect(scripts[n]).toMatch(/npm run vcrt && electron-builder/);
    expect(read("scripts/dist-all.mjs")).toContain('"fetch-vcrt.mjs"');
    expect(read(".github/workflows/release.yml")).toContain("node scripts/fetch-vcrt.mjs");
    expect(read(".gitignore")).toMatch(/^\/build\/vcrt\r?$/m);
    for (const f of VCRT_DLLS as string[]) expect(read("THIRD_PARTY_NOTICES.md")).toContain(f);
  });
  it("chỉ nhận chữ ký hợp lệ của Microsoft", () => {
    const by = (cn: string, status = "Valid") => signedByMicrosoft({ status, subject: `CN=${cn}, O=Microsoft Corporation, L=Redmond, S=Washington, C=US` });
    for (const cn of ["Microsoft Corporation", "Microsoft Windows", "Microsoft Windows Software Compatibility Publisher"]) expect(by(cn)).toBe(true);
    expect(by("Microsoft Corporation", "HashMismatch")).toBe(false);
    expect(by("Someone Else")).toBe(false);
    expect(signedByMicrosoft({ status: "Valid", subject: "CN=Microsoft Windows, O=Someone Else" })).toBe(false);
  });
});
