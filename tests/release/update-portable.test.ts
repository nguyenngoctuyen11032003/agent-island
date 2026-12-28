// Gói H (h-portable): nhận biết bản portable, tên tài sản Release, luồng cập nhật portable (không tải/chạy bộ cài), zip portable.
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { afterEach, describe, expect, it } from "vitest";
import {
  detectPortable, installerAssetName, isPortableAssetName, NSIS_UNINSTALLER, PORTABLE_MARKER, portableAssetName, portableReleasePageUrl, releaseTag,
} from "../../src/core/update-portable";
import { UPDATE_ERROR_CODES, UPDATE_ERROR_TEXT } from "../../src/core/update-messages";
import { UpdateService, type UpdateStatus } from "../../src/main/updater";
import { noticeModel } from "../../src/renderer/UpdateNotice";
// @ts-expect-error script .mjs không có khai báo kiểu
import { checkArtifacts, checkPackaging, checkPortableZip, checkReleaseWorkflow, listZipEntries, PORTABLE_MARKER_NAME, PORTABLE_ZIP_RE } from "../../scripts/release-check.mjs";

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), "..", "..");
const dirs: string[] = [];
const tmp = () => { const d = mkdtempSync(join(tmpdir(), "ai-port-")); dirs.push(d); return d; };
afterEach(() => { for (const d of dirs.splice(0)) rmSync(d, { recursive: true, force: true }); });

const probe = (files: string[], packaged = true) => ({ packaged, exeDir: "C:\\Apps\\Agent Island", hasFile: (n: string) => files.includes(n) });

describe("detectPortable: tệp đánh dấu, không registry", () => {
  it("có portable.marker, không có trình gỡ → portable", () => {
    expect(detectPortable(probe([PORTABLE_MARKER, "Agent Island.exe"]))).toBe(true);
  });
  it("bản cài NSIS (có trình gỡ, không có dấu) → không phải portable", () => {
    expect(detectPortable(probe([NSIS_UNINSTALLER, "Agent Island.exe"]))).toBe(false);
  });
  it("giải nén zip đè lên thư mục đã cài (có cả dấu và trình gỡ) → vẫn coi là bản cài", () => {
    expect(detectPortable(probe([PORTABLE_MARKER, NSIS_UNINSTALLER]))).toBe(false);
  });
  it("thư mục win-unpacked/không dấu → không phải portable; bản dev không bao giờ là portable", () => {
    expect(detectPortable(probe(["Agent Island.exe"]))).toBe(false);
    expect(detectPortable(probe([PORTABLE_MARKER], false))).toBe(false);
  });
  it("không đọc được thư mục (ném lỗi) → false, không ném", () => {
    expect(detectPortable({ packaged: true, exeDir: "x", hasFile: () => { throw new Error("EACCES"); } })).toBe(false);
  });
  it("hằng khớp cấu hình đóng gói: tệp đánh dấu có trong packaging/portable/files, trình gỡ do NSIS đặt theo productName", () => {
    const d = tmp();
    mkdirSync(join(d, "x"));
    writeFileSync(join(d, "x", PORTABLE_MARKER), "x");
    expect(detectPortable({ packaged: true, exeDir: join(d, "x"), hasFile: (n) => readFileSyncExists(join(d, "x", n)) })).toBe(true);
    expect(readFileSync(join(ROOT, "packaging", "portable", "files", PORTABLE_MARKER), "utf8").length).toBeGreaterThan(10);
    const productName = /^productName:\s*(.+)$/m.exec(readFileSync(join(ROOT, "electron-builder.yml"), "utf8"))?.[1]?.trim();
    expect(NSIS_UNINSTALLER).toBe(`Uninstall ${productName}.exe`);
    expect(PORTABLE_MARKER_NAME).toBe(PORTABLE_MARKER);
  });
});
function readFileSyncExists(p: string): boolean { try { readFileSync(p); return true; } catch { return false; } }

describe("tên tài sản Release", () => {
  it("quy ước tên: portable ≠ bộ cài, nhận ra đúng loại", () => {
    expect(portableAssetName("1.2.3")).toBe("Agent-Island-Portable-1.2.3-win-x64.zip");
    expect(installerAssetName("1.2.3")).toBe("Agent-Island-Setup-1.2.3.exe");
    expect(isPortableAssetName(portableAssetName("1.2.3-beta.1"))).toBe(true);
    expect(isPortableAssetName(installerAssetName("1.2.3"))).toBe(false);
    expect(isPortableAssetName("Agent-Island-Portable-1.2.3-win-x64.zip.sha256")).toBe(false);
    expect(isPortableAssetName("Agent-Island-Portable--win-x64.zip")).toBe(false);
    expect(PORTABLE_ZIP_RE.exec(portableAssetName("1.2.3-rc.2"))?.[1]).toBe("1.2.3-rc.2");
  });
  it("khớp cấu hình electron-builder (portable + NSIS) và release.yml", () => {
    const portableCfg = readFileSync(join(ROOT, "packaging", "portable", "electron-builder.portable.yml"), "utf8");
    const art = /^\s+artifactName:\s*(.+)$/m.exec(portableCfg)?.[1]?.trim() ?? "";
    expect(art.replace("${version}", "7.8.9")).toBe(portableAssetName("7.8.9"));
    const mainCfg = readFileSync(join(ROOT, "electron-builder.yml"), "utf8");
    expect((/^\s+artifactName:\s*(.+)$/m.exec(mainCfg)?.[1] ?? "").trim().replace("${version}", "7.8.9")).toBe(installerAssetName("7.8.9"));
    const wf = readFileSync(join(ROOT, ".github", "workflows", "release.yml"), "utf8");
    // workflow dùng đúng tên này ở mọi nơi (dựng, băm, đính vào Release)
    expect(wf.split("Agent-Island-Portable-${version}-win-x64.zip").length - 1).toBeGreaterThanOrEqual(4);
    expect(wf).not.toMatch(/Agent-Island-Portable-\$\{version\}(?!-win-x64)/);
    expect(releaseTag("1.2.3")).toBe("v1.2.3");
  });
  it("release.yml: dựng portable, kiểm packaging/artifacts, không đụng khối ký, không tự phát hành ngoài gh release create", () => {
    expect(checkReleaseWorkflow(ROOT)).toEqual([]);
    const wf = readFileSync(join(ROOT, ".github", "workflows", "release.yml"), "utf8");
    expect(wf).toMatch(/npm run dist:portable -- --publish never/);
    expect(wf).toMatch(/release-check\.mjs --artifacts release --require-portable/);
    // thứ tự: build NSIS < khối ký < build portable < kiểm bản dựng < băm/latest.json < Release
    const order = ["Build trình cài NSIS", "Ký trình cài qua SignPath", "Thay trình cài bằng bản đã ký SignPath", "Build bản portable (zip)", "Kiểm bản dựng (bộ cài + portable)", "SHA-256, latest.json", "Tạo GitHub Release"].map((n) => wf.indexOf(`name: ${n}`));
    expect(order.every((i) => i > 0)).toBe(true);
    expect([...order].sort((a, b) => a - b)).toEqual(order);
    // zip không đi qua SignPath (đầu vào SignPath chỉ là bộ cài)
    expect(wf).toMatch(/path: release\/Agent-Island-Setup-\*\.exe/);
  });
});

describe("portableReleasePageUrl: chỉ https GitHub dựng từ feed cố định + semver", () => {
  const feed = "https://github.com/nguyenngoctuyen11032003/agent-island/releases/latest/download/latest.json";
  it("dựng trang tag của đúng phiên bản", () => {
    expect(portableReleasePageUrl(feed, "0.2.0")).toBe("https://github.com/nguyenngoctuyen11032003/agent-island/releases/tag/v0.2.0");
    expect(portableReleasePageUrl(feed, "1.0.0-beta.1")).toBe("https://github.com/nguyenngoctuyen11032003/agent-island/releases/tag/v1.0.0-beta.1");
  });
  it("từ chối phiên bản không phải semver (chèn đường dẫn/truy vấn)", () => {
    for (const v of ["", "1", "1.2", "v1.2.3", "1.2.3/../../x", "1.2.3?x=1", "1.2.3#a", "1.2.3 ", "..", "1.2.3-", "1.2.3-a b"]) expect(portableReleasePageUrl(feed, v), JSON.stringify(v)).toBeNull();
  });
  it("từ chối feed không phải https://github.com/<chủ>/<kho>/releases/…", () => {
    for (const f of [
      "http://github.com/o/r/releases/latest/download/latest.json", "https://evil.example/o/r/releases/latest/download/latest.json",
      "https://github.com.evil.example/o/r/releases/x", "https://user:pw@github.com/o/r/releases/x", "https://github.com:444/o/r/releases/x",
      "https://github.com/o/r/issues/1", "https://github.com/o/releases/x", "https://github.com//r/releases/x", "file:///c:/x", "không phải url", "",
    ]) expect(portableReleasePageUrl(f, "0.2.0"), f).toBeNull();
  });
});

describe("UpdateService ở bản portable", () => {
  const FEED = "https://github.com/o/r/releases/latest/download/latest.json";
  const SHA = "a".repeat(64);
  function build(over: { portable?: boolean; opened?: string[]; openResult?: boolean | "throw"; feedUrl?: string; version?: string } = {}) {
    const calls: string[] = [];
    const opened = over.opened ?? [];
    const launched: string[] = [];
    let quit = 0;
    const statuses: UpdateStatus[] = [];
    const manifest = { version: over.version ?? "0.2.0", url: "https://github.com/o/r/releases/download/v0.2.0/Agent-Island-Setup-0.2.0.exe", sha256: SHA, size: 1234, notes: "Có gì mới" };
    const s = new UpdateService({
      currentVersion: "0.1.0",
      feedUrl: over.feedUrl ?? FEED,
      downloadDir: join(tmp(), "dl"),
      allowedHosts: ["github.com"],
      publicKey: "",
      portable: over.portable ?? true,
      openExternal: (u) => { opened.push(u); if (over.openResult === "throw") throw new Error("boom"); return over.openResult ?? true; },
      launchInstaller: (f) => { launched.push(f); },
      quit: () => { quit++; },
      onStatus: (st) => statuses.push(st),
      fetch: (async (u: string) => { calls.push(String(u)); return new Response(JSON.stringify(manifest), { status: 200, headers: { "content-type": "application/json" } }); }) as typeof fetch,
    });
    return { s, calls, opened, launched, quit: () => quit, statuses };
  }

  it("kiểm bản mới vẫn chạy (cùng luật), trạng thái available mang cờ portable", async () => {
    const { s, calls } = build();
    const st = await s.check();
    expect(st).toMatchObject({ state: "available", version: "0.2.0", portable: true });
    expect(calls).toEqual([FEED]); // chỉ latest.json, không chạm tệp cài
  });
  it("bản cài thường: không có cờ portable", async () => {
    const st = await build({ portable: false }).s.check();
    expect(st.state).toBe("available");
    expect("portable" in st).toBe(false);
  });
  it("download() bị từ chối (mã portable), KHÔNG gọi mạng, không ghi tệp", async () => {
    const { s, calls } = build();
    await s.check();
    calls.length = 0;
    const st = await s.download();
    expect(st).toMatchObject({ state: "error", code: "portable" });
    expect(calls).toEqual([]);
  });
  it("install() và rollbackTo() bị từ chối, không chạy bộ cài, không thoát app", async () => {
    const { s, launched, quit, calls } = build();
    await s.check();
    calls.length = 0;
    expect(await s.install()).toMatchObject({ state: "error", code: "portable" });
    expect(await s.rollbackTo({ version: "0.0.9", sha256: SHA, size: 1, url: "https://github.com/o/r/releases/download/v0.0.9/Agent-Island-Setup-0.0.9.exe" })).toMatchObject({ state: "error", code: "portable" });
    expect(launched).toEqual([]);
    expect(quit()).toBe(0);
    expect(calls).toEqual([]);
  });
  it("openReleasePage(): mở đúng URL trang tag của bản mới, giữ trạng thái available", async () => {
    const { s, opened, calls } = build();
    await s.check();
    calls.length = 0;
    const st = s.openReleasePage();
    expect(opened).toEqual(["https://github.com/o/r/releases/tag/v0.2.0"]);
    expect(st).toMatchObject({ state: "available", portable: true });
    expect(calls).toEqual([]);
  });
  it("openReleasePage(): chỉ khi đang có bản mới và là portable", async () => {
    const a = build();
    expect(a.s.openReleasePage()).toMatchObject({ state: "error", code: "not-available" }); // chưa kiểm
    const b = build({ portable: false });
    await b.s.check();
    expect(b.s.openReleasePage()).toMatchObject({ state: "error", code: "not-available" });
    expect(a.opened.length + b.opened.length).toBe(0);
  });
  it("mở trình duyệt thất bại (false hoặc ném) → lỗi open-failed, không ném", async () => {
    for (const openResult of [false, "throw"] as const) {
      const { s } = build({ openResult });
      await s.check();
      expect(s.openReleasePage()).toMatchObject({ state: "error", code: "open-failed" });
    }
  });
  it("feed không phải GitHub https (dev/loopback) → không dựng được URL → bad-feed, không mở gì", async () => {
    const { s, opened } = build({ feedUrl: "https://github.com/o/r/issues/latest.json" });
    await s.check();
    expect(s.openReleasePage()).toMatchObject({ state: "error", code: "bad-feed" });
    expect(opened).toEqual([]);
  });
  it("mã lỗi mới có thông điệp vi+en và được UI ánh xạ", () => {
    for (const c of ["portable", "open-failed"] as const) {
      expect(UPDATE_ERROR_CODES).toContain(c);
      expect(UPDATE_ERROR_TEXT[c].vi.length).toBeGreaterThan(10);
      expect(UPDATE_ERROR_TEXT[c].en.length).toBeGreaterThan(10);
      expect(noticeModel({ state: "error", current: "0.1.0", code: c, message: "x" }).body).not.toBe("updates.errOther");
    }
  });
});

describe("UI: thẻ cập nhật ở bản portable (không nút giả)", () => {
  const avail = { state: "available" as const, current: "0.1.0", checkedAt: 0, version: "0.2.0", size: 10, signature: "not-configured" as const };
  it("portable: chỉ 'Mở trang tải' + 'Để sau', KHÔNG có Tải về/Cài đặt", () => {
    const m = noticeModel({ ...avail, portable: true });
    expect(m.actions).toEqual([{ id: "openRelease", primary: true }, { id: "later" }]);
    expect(m.body).toBe("updates.portableBody");
    expect(m.version).toBe("0.2.0");
  });
  it("bản cài: giữ nguyên Tải về + Để sau", () => {
    expect(noticeModel(avail).actions.map((a) => a.id)).toEqual(["download", "later"]);
  });
});

/* ------------------------------------------------------------------ zip portable */

/** Dựng zip tối thiểu (stored, không nén) đủ cho đọc thư mục trung tâm. */
function makeZip(names: string[]): Buffer {
  const locals: Buffer[] = [], cds: Buffer[] = [];
  let off = 0;
  for (const n of names) {
    const nb = Buffer.from(n, "utf8");
    const lh = Buffer.alloc(30); lh.writeUInt32LE(0x04034b50, 0); lh.writeUInt16LE(20, 4); lh.writeUInt16LE(nb.length, 26);
    const local = Buffer.concat([lh, nb]);
    const ch = Buffer.alloc(46); ch.writeUInt32LE(0x02014b50, 0); ch.writeUInt16LE(20, 4); ch.writeUInt16LE(20, 6); ch.writeUInt16LE(nb.length, 28); ch.writeUInt32LE(off, 42);
    cds.push(Buffer.concat([ch, nb])); locals.push(local); off += local.length;
  }
  const cd = Buffer.concat(cds);
  const eocd = Buffer.alloc(22); eocd.writeUInt32LE(0x06054b50, 0); eocd.writeUInt16LE(names.length, 8); eocd.writeUInt16LE(names.length, 10); eocd.writeUInt32LE(cd.length, 12); eocd.writeUInt32LE(off, 16);
  return Buffer.concat([...locals, cd, eocd]);
}
const GOOD = ["Agent Island.exe", "portable.marker", "README-portable.txt", "resources/hook/hook.js", "resources/app.asar", "locales/vi.pak"];

describe("release-check: zip portable", () => {
  it("listZipEntries đọc đúng tên mục; tệp không phải zip / cụt → ném lỗi rõ", () => {
    const d = tmp();
    writeFileSync(join(d, "a.zip"), makeZip(GOOD));
    expect(listZipEntries(join(d, "a.zip"))).toEqual(GOOD);
    writeFileSync(join(d, "b.zip"), Buffer.from("không phải zip"));
    expect(() => listZipEntries(join(d, "b.zip"))).toThrow(/không phải tệp zip/);
    const z = makeZip(GOOD);
    writeFileSync(join(d, "c.zip"), Buffer.concat([z.subarray(0, 10), z.subarray(z.length - 22)])); // mất thư mục trung tâm
    expect(() => listZipEntries(join(d, "c.zip"))).toThrow();
  });
  it("đạt: tên đúng, phiên bản khớp, đủ tệp ở gốc", () => {
    const d = tmp();
    writeFileSync(join(d, portableAssetName("9.9.9")), makeZip(GOOD));
    expect(checkPortableZip(d, { version: "9.9.9", required: true })).toEqual({ errors: [], warnings: [] });
  });
  it("lỗi: thiếu tệp đánh dấu, có trình gỡ, tên sai, khác phiên bản, thiếu zip khi bắt buộc", () => {
    const d = tmp();
    writeFileSync(join(d, portableAssetName("9.9.9")), makeZip(["Agent Island.exe", "Uninstall Agent Island.exe"]));
    const e = (checkPortableZip(d, { version: "9.9.8" }).errors as string[]).join("\n");
    expect(e).toMatch(/khác phiên bản bộ cài \(9\.9\.8\)/);
    expect(e).toMatch(/thiếu "portable\.marker"/);
    expect(e).toMatch(/trình gỡ cài NSIS/);
    const d2 = tmp();
    writeFileSync(join(d2, "Agent-Island-Portable-1.0.0.zip"), makeZip(GOOD));
    expect((checkPortableZip(d2, {}).errors as string[]).join()).toMatch(/không đúng quy ước/);
    const d3 = tmp();
    expect(checkPortableZip(d3, { required: true }).errors.length).toBe(1);
    expect(checkPortableZip(d3, {}).errors).toEqual([]); // không bắt buộc: chỉ cảnh báo
    expect(checkPortableZip(d3, {}).warnings.length).toBe(1);
  });
  it("checkArtifacts truyền --require-portable và đối chiếu phiên bản bộ cài", () => {
    const d = tmp();
    mkdirSync(join(d, "win-unpacked", "locales"), { recursive: true });
    mkdirSync(join(d, "win-unpacked", "resources", "hook"), { recursive: true });
    writeFileSync(join(d, "win-unpacked", "locales", "en-US.pak"), "x");
    writeFileSync(join(d, "win-unpacked", "locales", "vi.pak"), "x");
    writeFileSync(join(d, "win-unpacked", "resources", "hook", "hook.js"), "//");
    mkdirSync(join(d, "win-unpacked", "resources", "vcrt"), { recursive: true });
    for (const f of ["vcomp140.dll", "msvcp140.dll", "vcruntime140.dll", "vcruntime140_1.dll"]) writeFileSync(join(d, "win-unpacked", "resources", "vcrt", f), "dll");
    // asar tối thiểu hợp lệ cho buildReport
    const json = Buffer.from(JSON.stringify({ files: { "package.json": { size: 1, offset: "0" } } }));
    const pad = Math.ceil(json.length / 4) * 4;
    const hdr = Buffer.alloc(16 + pad); hdr.writeUInt32LE(4, 0); hdr.writeUInt32LE(8 + pad, 4); hdr.writeUInt32LE(4 + pad, 8); hdr.writeUInt32LE(json.length, 12); json.copy(hdr, 16);
    writeFileSync(join(d, "win-unpacked", "resources", "app.asar"), Buffer.concat([hdr, Buffer.alloc(1)]));
    writeFileSync(join(d, installerAssetName("3.0.0")), Buffer.alloc(1000));
    expect((checkArtifacts(d, { requirePortable: true }).errors as string[]).join()).toMatch(/Không thấy Agent-Island-Portable/);
    expect(checkArtifacts(d).errors).toEqual([]);
    writeFileSync(join(d, portableAssetName("3.0.1")), makeZip(GOOD));
    expect((checkArtifacts(d, { requirePortable: true }).errors as string[]).join()).toMatch(/khác phiên bản bộ cài \(3\.0\.0\)/);
    rmSync(join(d, portableAssetName("3.0.1")));
    writeFileSync(join(d, portableAssetName("3.0.0")), makeZip(GOOD));
    expect(checkArtifacts(d, { requirePortable: true }).errors).toEqual([]);
  });
  it("checkPackaging(kho) đạt, và báo lỗi khi cấu hình portable lệch tên/thiếu tệp đánh dấu", () => {
    expect(checkPackaging(ROOT)).toEqual([]);
    const d = tmp();
    mkdirSync(join(d, "packaging", "portable", "files"), { recursive: true });
    mkdirSync(join(d, "src"), { recursive: true });
    writeFileSync(join(d, "package.json"), JSON.stringify({ dependencies: {} }));
    writeFileSync(join(d, "electron-builder.yml"), readFileSync(join(ROOT, "electron-builder.yml"), "utf8"));
    writeFileSync(join(d, "packaging", "portable", "electron-builder.portable.yml"), "extends: electron-builder.yml\nwin:\n  target:\n    - target: zip\n  artifactName: Portable-${version}.zip\n");
    writeFileSync(join(d, "packaging", "portable", "files", "README-portable.txt"), "x");
    const e = (checkPackaging(d) as string[]).join("\n");
    expect(e).toMatch(/artifactName portable phải là Agent-Island-Portable-\$\{version\}-win-x64\.zip/);
    expect(e).toMatch(/Thiếu packaging\/portable\/files\/portable\.marker/);
    expect(e).toMatch(/Thiếu \.github\/workflows\/release\.yml/);
  });
});
