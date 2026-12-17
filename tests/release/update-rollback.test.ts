import { existsSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, writeFileSync } from "node:fs";
import { rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { UPDATE_HEALTHY_AFTER_MS, UPDATE_ROLLBACK_AFTER_CRASHES } from "../../src/core/m10-types";
import {
  noteCurrent, onBoot, onCleanExit, onHealthy, onRollbackAccepted, onRollbackDeclined, parseRollbackState, prepareInstall,
  type BootDecision, type InstallerRef, type RollbackState,
} from "../../src/core/update-rollback";
import { RollbackManager } from "../../src/main/updater/rollback";
import { EXE, H, installer, keys, makeService, serve, sha, signed, startFeed, v2Manifest, type Feed } from "./v2-helpers";

const ref = (version: string, extra: Partial<InstallerRef> = {}): InstallerRef => ({ version, sha256: sha(version), size: 1000, url: `https://github.com/o/r/releases/download/v${version}/Agent-Island-Setup-${version}.exe`, ...extra });

/** Mô phỏng vòng đời app thuần (đồng hồ truyền vào): mỗi "lần chạy" gọi onBoot rồi kết thúc kiểu khác nhau. */
function sim() {
  let state: RollbackState = { v: 1 };
  let t = 1_000_000;
  const log: BootDecision[] = [];
  return {
    get state() { return state; },
    install(from: string, to: string, prev?: InstallerRef) {
      if (prev) state = noteCurrent(state, prev);
      state = prepareInstall(state, { from, to: ref(to), now: t });
    },
    boot(running: string) { const r = onBoot(state, running, (t += 5_000)); state = r.state; log.push(r.decision); return r.decision; },
    crash() { t += 3_000; /* chết không kịp đóng sạch/không kịp khỏe */ },
    cleanExit() { state = onCleanExit(state); },
    healthy(running: string) { t += UPDATE_HEALTHY_AFTER_MS; const r = onHealthy(state, running); state = r.state; return r.promoted; },
    log,
  };
}

describe("hằng số", () => {
  it("2 lần crash liên tiếp, cửa sổ khỏe 60 giây (theo hợp đồng 14.1)", () => {
    expect(UPDATE_ROLLBACK_AFTER_CRASHES).toBe(2);
    expect(UPDATE_HEALTHY_AFTER_MS).toBe(60_000);
  });
});

describe("rollback: logic thuần (mô phỏng chuỗi crash)", () => {
  it("2 crash liên tiếp sau cập nhật → đề xuất quay về (lần khởi động thứ 3), kèm nguồn trình cài", () => {
    const s = sim();
    s.install("0.1.0", "0.2.0", ref("0.1.0", { file: "C:\\x\\keep\\Agent-Island-Setup-0.1.0.exe" }));
    expect(s.boot("0.2.0")).toMatchObject({ action: "none", reason: "first-boot" });
    s.crash();
    expect(s.boot("0.2.0")).toMatchObject({ action: "none", reason: "below-threshold" }); // đã thấy 1 crash
    s.crash();
    const d = s.boot("0.2.0");
    expect(d).toMatchObject({ action: "offer-rollback", crashes: 2, from: "0.1.0", to: "0.2.0", source: "kept-file" });
  });
  it("1 crash rồi sống ≥ cửa sổ khỏe → KHÔNG rollback; bản ghi bị xóa, bản mới thành điểm quay về", () => {
    const s = sim();
    s.install("0.1.0", "0.2.0", ref("0.1.0"));
    s.boot("0.2.0");
    s.crash();
    expect(s.boot("0.2.0").action).toBe("none");
    expect(s.healthy("0.2.0")).toMatchObject({ version: "0.2.0" });
    expect(s.state.pending).toBeUndefined();
    expect(s.state.known?.version).toBe("0.2.0");
    // sau đó crash bao nhiêu lần cũng không còn đề xuất (đã khỏe)
    s.crash(); expect(s.boot("0.2.0")).toMatchObject({ action: "none", reason: "no-pending" });
    s.crash(); expect(s.boot("0.2.0")).toMatchObject({ action: "none", reason: "no-pending" });
  });
  it("thoát sạch (người dùng tự đóng) làm đứt chuỗi crash 'liên tiếp'", () => {
    const s = sim();
    s.install("0.1.0", "0.2.0", ref("0.1.0"));
    s.boot("0.2.0"); s.crash();
    s.boot("0.2.0"); s.cleanExit();
    expect(s.boot("0.2.0")).toMatchObject({ action: "none" });
    s.crash();
    expect(s.boot("0.2.0")).toMatchObject({ action: "none", reason: "below-threshold" });
  });
  it("nguồn quay về: có tệp → kept-file; chỉ có URL → redownload; không biết → manual", () => {
    for (const [prev, source] of [[ref("0.1.0", { file: "f" }), "kept-file"], [ref("0.1.0"), "redownload"], [undefined, "manual"]] as const) {
      const s = sim();
      s.install("0.1.0", "0.2.0", prev);
      s.boot("0.2.0"); s.crash(); s.boot("0.2.0"); s.crash();
      expect(s.boot("0.2.0")).toMatchObject({ action: "offer-rollback", source });
    }
  });
  it("điểm quay về chỉ dùng khi đúng phiên bản đang chạy (known của bản khác không được dùng)", () => {
    const st = noteCurrent({ v: 1 }, ref("0.0.9"));
    const p = prepareInstall(st, { from: "0.1.0", to: ref("0.2.0"), now: 1 });
    expect(p.pending?.prev).toBeNull();
    expect(prepareInstall(st, { from: "0.0.9", to: ref("0.1.0"), now: 1 }).pending?.prev?.version).toBe("0.0.9");
  });
  it("người dùng từ chối → không hỏi lại trong lần cập nhật này; người dùng đồng ý rồi chạy lại bản cũ → xóa bản ghi, bản trước thành known", () => {
    const s = sim();
    s.install("0.1.0", "0.2.0", ref("0.1.0"));
    s.boot("0.2.0"); s.crash(); s.boot("0.2.0"); s.crash();
    expect(s.boot("0.2.0").action).toBe("offer-rollback");
    const declined = onRollbackDeclined(s.state);
    expect(onBoot(declined, "0.2.0", 9e9).decision).toMatchObject({ action: "none", reason: "declined" });
    const accepted = onRollbackAccepted(s.state);
    const back = onBoot(accepted, "0.1.0", 9e9);
    expect(back.decision).toMatchObject({ action: "none", reason: "rolling-back" });
    expect(back.state.pending).toBeUndefined();
    expect(back.state.known?.version).toBe("0.1.0");
  });
  it("trình cài không áp dụng (người dùng hủy, vẫn chạy bản cũ) hoặc cài một bản khác → xóa bản ghi, không đề xuất gì", () => {
    const s = sim();
    s.install("0.1.0", "0.2.0", ref("0.1.0"));
    expect(s.boot("0.1.0")).toMatchObject({ action: "none", reason: "not-applied" });
    expect(s.state.pending).toBeUndefined();
    s.install("0.1.0", "0.2.0");
    expect(s.boot("0.3.0")).toMatchObject({ action: "none", reason: "foreign-version" });
    expect(s.state.pending).toBeUndefined();
  });
  it("không có bản ghi cập nhật → không bao giờ đề xuất, dù crash nhiều", () => {
    const s = sim();
    for (let i = 0; i < 5; i++) { expect(s.boot("0.1.0")).toMatchObject({ action: "none", reason: "no-pending" }); s.crash(); }
  });
  it("parseRollbackState: dữ liệu rác/độc hại bị loại, không ném", () => {
    for (const junk of [null, 1, "x", [], { pending: 5 }, { known: { version: "1", sha256: "zz", size: 1 } }]) expect(parseRollbackState(junk).known).toBeUndefined();
    const ok = parseRollbackState({ v: 1, known: ref("0.1.0"), pending: { from: "0.1.0", to: "0.2.0", toRef: ref("0.2.0"), prev: { bogus: 1 }, boots: -4, unclean: 2.5, openBootAt: 5 } });
    expect(ok.pending).toMatchObject({ from: "0.1.0", to: "0.2.0", prev: null, boots: 0, unclean: 0, openBootAt: 5 });
  });
});

describe("RollbackManager (đĩa thật trong thư mục tạm) + UpdateService.rollbackTo", () => {
  let f: Feed;
  let dir = "";
  beforeEach(async () => { f = await startFeed(); dir = mkdtempSync(join(tmpdir(), "ai-rb-")); });
  afterEach(async () => { await f.close(); await rm(dir, { recursive: true, force: true, maxRetries: 10, retryDelay: 50 }); });

  const dl = () => join(dir, "updates");
  const mgr = (t = { v: 1000 }) => new RollbackManager({ stateFile: join(dir, "rollback.json"), downloadDir: dl(), now: () => (t.v += 10) });

  it("chu kỳ đầy đủ: cập nhật 1 → khỏe → giữ trình cài vào keep/ → cập nhật 2 → 2 crash → đề xuất dùng tệp đã giữ", async () => {
    mkdirSync(dl(), { recursive: true });
    // Bản 0.2.0 đã cài qua app và chạy khỏe: trình cài của nó còn trong thư mục tải
    writeFileSync(join(dl(), "Agent-Island-Setup-0.2.0.exe"), installer);
    const m1 = mgr();
    m1.prepareInstall({ from: "0.1.0", to: { version: "0.2.0", sha256: H, size: installer.length, url: `${f.base}${EXE}` } });
    expect(m1.startup("0.2.0")).toMatchObject({ action: "none", reason: "first-boot" });
    m1.markHealthy();
    const keptFile = join(dl(), "keep", "Agent-Island-Setup-0.2.0.exe");
    expect(existsSync(keptFile)).toBe(true);
    expect(existsSync(join(dl(), "Agent-Island-Setup-0.2.0.exe"))).toBe(false);
    expect(JSON.parse(readFileSync(join(dir, "rollback.json"), "utf8")).known).toMatchObject({ version: "0.2.0", file: keptFile });
    expect(m1.canRollbackTo("0.2.0")).toBe(true);
    expect(m1.canRollbackTo("0.1.0")).toBe(false);

    // Cập nhật lên 0.3.0 (lần chạy mới của app = đối tượng mới: kiểm tra trạng thái bền)
    const m2 = mgr();
    m2.prepareInstall({ from: "0.2.0", to: { version: "0.3.0", sha256: sha("0.3.0"), size: 5, url: "https://github.com/o/r/releases/download/v0.3.0/Agent-Island-Setup-0.3.0.exe" } });
    expect(mgr().startup("0.3.0").action).toBe("none");     // lần chạy 1 (rồi crash)
    expect(mgr().startup("0.3.0").action).toBe("none");     // lần chạy 2: thấy 1 crash
    const d = mgr().startup("0.3.0");                       // lần chạy 3: thấy 2 crash
    expect(d).toMatchObject({ action: "offer-rollback", crashes: 2, from: "0.2.0", to: "0.3.0", source: "kept-file" });
    if (d.action !== "offer-rollback") throw new Error("không đề xuất");

    // Người dùng đồng ý → dùng tệp đã giữ (băm khớp) → mở trình cài GUI + thoát
    const h = makeService(f, dl());
    const m3 = mgr();
    m3.accepted();
    expect(await h.s.rollbackTo(d.prev!)).toMatchObject({ state: "installing", version: "0.2.0" });
    expect(h.launched).toEqual([keptFile]);
    expect(h.quits()).toBe(1);
    expect(f.hits).toEqual([]); // không cần mạng
    // Bản 0.2.0 chạy lại: bản ghi bị xóa, 0.2.0 vẫn là điểm quay về
    expect(mgr().startup("0.2.0")).toMatchObject({ action: "none", reason: "rolling-back" });
    expect(mgr().load().pending).toBeUndefined();
    expect(mgr().load().known?.version).toBe("0.2.0");
  });

  it("1 crash rồi sống → không đề xuất, tệp trạng thái chỉ còn known", () => {
    const m = mgr();
    m.prepareInstall({ from: "0.1.0", to: { version: "0.2.0", sha256: H, size: 9 } });
    mgr().startup("0.2.0");
    expect(mgr().startup("0.2.0").action).toBe("none");
    const last = mgr(); last.startup("0.2.0"); // (lần khởi động hiện tại) rồi sống đủ lâu:
    last.markHealthy();
    expect(mgr().load().pending).toBeUndefined();
    expect(mgr().startup("0.2.0")).toMatchObject({ action: "none", reason: "no-pending" });
  });

  it("tệp đã giữ bị thay → không dùng; tải lại từ URL của manifest đã xác thực (kiểm SHA-256 + kích thước)", async () => {
    mkdirSync(join(dl(), "keep"), { recursive: true });
    const kept = join(dl(), "keep", "Agent-Island-Setup-0.2.0.exe");
    writeFileSync(kept, "tệp bị thay bằng mã độc");
    f.routes[EXE] = { body: installer };
    const h = makeService(f, dl());
    const st = await h.s.rollbackTo({ version: "0.2.0", sha256: H, size: installer.length, url: `${f.base}${EXE}`, file: kept });
    expect(st).toMatchObject({ state: "installing", version: "0.2.0" });
    expect(h.launched).toHaveLength(1);
    expect(h.launched[0]).toContain("rollback");
    expect(h.launched[0]).not.toBe(kept);
    expect(readFileSync(h.launched[0]!).equals(installer)).toBe(true);
  });

  it("tải lại nhưng máy chủ trả tệp khác (băm sai) → từ chối, KHÔNG chạy trình cài, xóa tệp tải", async () => {
    const evil = Buffer.from(installer); evil[3] ^= 0xff;
    f.routes[EXE] = { body: evil };
    const h = makeService(f, dl());
    const st = await h.s.rollbackTo({ version: "0.2.0", sha256: H, size: installer.length, url: `${f.base}${EXE}` });
    expect(st).toMatchObject({ state: "error", code: "hash-mismatch" });
    expect(h.launched).toEqual([]);
    expect(h.quits()).toBe(0);
    expect(existsSync(join(dl(), "rollback")) ? readdirSync(join(dl(), "rollback")) : []).toEqual([]);
  });

  it("không có tệp lẫn URL hợp lệ → rollback-unavailable (hướng dẫn tải thủ công), không chạy gì", async () => {
    // allowedHosts có mặt: URL ngoài danh sách bị chặn TRƯỚC khi chạm mạng (không có kết nối thật nào trong test)
    const h = makeService(f, dl(), { allowedHosts: ["github.com"], fetch: (async () => { throw new Error("không được gọi mạng"); }) as unknown as typeof fetch });
    expect(await h.s.rollbackTo({ version: "0.2.0", sha256: H, size: 9 })).toMatchObject({ state: "error", code: "rollback-unavailable" });
    expect(await h.s.rollbackTo({ version: "0.2.0", sha256: H, size: 9, url: "https://evil.example/a.exe" })).toMatchObject({ code: "rollback-unavailable" });
    expect(h.launched).toEqual([]);
  });

  it("đường dẫn tệp trong bản ghi nằm NGOÀI thư mục keep/ bị bỏ qua (không chạy tệp tùy ý dù băm khớp)", async () => {
    const outside = join(dir, "Agent-Island-Setup-0.2.0.exe");
    writeFileSync(outside, installer);
    f.routes[EXE] = { body: installer };
    const h = makeService(f, dl());
    await h.s.rollbackTo({ version: "0.2.0", sha256: H, size: installer.length, url: `${f.base}${EXE}`, file: outside });
    expect(h.launched[0]).not.toBe(outside);
  });

  it("tệp trạng thái hỏng → không có điểm quay về nhưng không ném, app khởi động bình thường", () => {
    writeFileSync(join(dir, "rollback.json"), "{rác");
    const logs: string[] = [];
    const m = new RollbackManager({ stateFile: join(dir, "rollback.json"), downloadDir: dl(), log: (_l, t) => logs.push(t) });
    expect(m.startup("0.2.0")).toMatchObject({ action: "none", reason: "no-pending" });
    expect(logs.join()).toMatch(/hỏng/);
  });

  it("cleanOld của UpdateService không xóa thư mục keep/ khi tải bản mới", async () => {
    mkdirSync(join(dl(), "keep"), { recursive: true });
    const kept = join(dl(), "keep", "Agent-Island-Setup-0.2.0.exe");
    writeFileSync(kept, installer);
    const k = keys();
    serve(f, signed(k, v2Manifest(`${f.base}/Agent-Island-Setup-0.3.0.exe`, { version: "0.3.0" })));
    f.routes["/Agent-Island-Setup-0.3.0.exe"] = { body: installer };
    const h = makeService(f, dl(), { publicKey: k.raw });
    await h.s.check();
    expect(await h.s.download()).toMatchObject({ state: "ready" });
    expect(existsSync(kept)).toBe(true);
  });
});
