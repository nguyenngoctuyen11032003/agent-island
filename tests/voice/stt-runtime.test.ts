import { closeSync, existsSync, ftruncateSync, mkdirSync, mkdtempSync, openSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { EventEmitter } from "node:events";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { afterEach, describe, expect, it, vi } from "vitest";
import { encodeWav16 } from "../../src/core/audio";
import { formatExit, isMissingRuntimeExit, runtimeText, STT_DEADLINE_MS, sttErrorText, voiceRemovable } from "../../src/core/voice-runtime";
import { TRANSCRIBE_TIMEOUT_MS } from "../../src/renderer/voiceClient";
import { installVcRedist, signedByMicrosoft, VCREDIST_ARGS, VCREDIST_URL } from "../../src/main/modules/vcredist";

const NO_DLL = 0xc0000135;
let dir = "";
afterEach(() => { vi.unstubAllEnvs(); vi.unstubAllGlobals(); vi.doUnmock("node:child_process"); vi.resetModules(); if (dir) rmSync(dir, { recursive: true, force: true }); dir = ""; });

/** Thư mục giọng nói giả: exe rỗng + mô hình thưa. `exit` quyết định mã thoát của từng lần chạy exe. */
async function fakeVoice(exit: (exe: string, args: string[]) => number | "throw" | "hang" | { error: string }, o: { gpu?: boolean; opts?: Record<string, unknown>; onKill?: () => void } = {}) {
  dir = mkdtempSync(join(tmpdir(), "stt-runtime-"));
  for (const sub of o.gpu ? ["whisper", "whisper-cuda"] : ["whisper"]) { mkdirSync(join(dir, sub)); writeFileSync(join(dir, sub, "whisper-cli.exe"), ""); }
  const fd = openSync(join(dir, "ggml-small-q5_1.bin"), "w"); ftruncateSync(fd, 100_000_001); closeSync(fd);
  vi.stubEnv("AGENT_ISLAND_VOICE_DIR", dir);
  vi.resetModules();
  const spawned: Array<{ exe: string; args: string[] }> = [];
  vi.doMock("node:child_process", async (orig) => ({
    ...(await orig<object>()),
    spawn: (exe: string, args: string[]) => {
      spawned.push({ exe, args });
      const code = exit(exe, args);
      if (code === "throw") throw Object.assign(new Error("spawn UNKNOWN"), { code: "UNKNOWN" });
      const c = Object.assign(new EventEmitter(), { stdout: new EventEmitter(), stderr: new EventEmitter(), kill: () => { o.onKill?.(); if (code === "hang") setImmediate(() => c.emit("close", null, "SIGTERM")); return true; } });
      if (code === "hang") return c;
      setImmediate(() => {
        if (typeof code === "object") { c.emit("error", Object.assign(new Error("spawn"), { code: code.error })); return; }
        if (code === 0 && !args.includes("--help")) c.stdout.emit("data", Buffer.from("Mở Notepad"));
        c.emit("close", code, null);
      });
      return c;
    },
  }));
  const { createVoice } = await import("../../src/main/modules/voice");
  const events: Array<{ type: string; status?: { ready: boolean; runtime: { state: string } } }> = [];
  const v = createVoice((e) => events.push(e as never), o.opts);
  return { v, events, spawned };
}
const flush = async () => { for (let i = 0; i < 5; i++) await new Promise((r) => setImmediate(r)); };
const prefs = { lang: "vi", quality: "fast", gpu: false } as const;
function wav(): Buffer {
  const rate = 16000, s = new Int16Array(rate);
  for (let i = 4800; i < 11200; i++) s[i] = Math.round(0.4 * 32767 * Math.sin((2 * Math.PI * 180 * i) / rate));
  return Buffer.from(encodeWav16({ rate, samples: s }));
}

describe("thử chạy bộ nhận dạng (không chỉ kiểm tệp có tồn tại)", () => {
  it("thiếu DLL (0xC0000135): lúc đầu chưa biết (không chặn), thử xong thì hết 'sẵn sàng' và có phát sự kiện", async () => {
    const f = await fakeVoice(() => NO_DLL);
    expect(f.v.status().runtime.state).toBe("unknown");
    expect(f.v.status().ready).toBe(true);
    await flush();
    expect(f.v.status()).toMatchObject({ ready: false, hasBinary: true, hasModel: true, runtime: { state: "missing", code: "0xC0000135" } });
    expect(f.events.some((e) => e.type === "voice" && e.status?.ready === false)).toBe(true);
    // Kết quả được nhớ: status() gọi liên tục không chạy lại tiến trình.
    for (let i = 0; i < 5; i++) f.v.status();
    expect(f.spawned.filter((x) => x.args.includes("--help"))).toHaveLength(1);
  });
  it("chạy được → sẵn sàng", async () => {
    const f = await fakeVoice(() => 0);
    f.v.status(); await flush();
    expect(f.v.status()).toMatchObject({ ready: true, runtime: { state: "ok" } });
  });
  it.each([["mã thoát khác", 1 as const], ["lỗi spawn", { error: "EPERM" }], ["spawn ném ngay", "throw" as const]])("%s → không chạy được (không chỉ riêng thiếu DLL)", async (_n, code) => {
    const f = await fakeVoice(() => code);
    f.v.status(); await flush();
    expect(f.v.status()).toMatchObject({ ready: false, runtime: { state: "broken" } });
  });
});

describe("transcribe(): lỗi có kiểu", () => {
  it("thiếu thư viện → code 'runtime-missing', ghi mã thoát vào log (không có nội dung lời nói), không khoá GPU", async () => {
    const logs: string[] = [];
    const f = await fakeVoice(() => NO_DLL, { gpu: true, opts: { log: (m: string) => logs.push(m) } });
    await expect(f.v.transcribe(wav(), { ...prefs, gpu: true })).rejects.toMatchObject({ code: "runtime-missing" });
    expect(f.v.status()).toMatchObject({ ready: false, runtime: { state: "missing" }, gpu: { failed: false } });
    expect(logs.join("\n")).toMatch(/runtime-missing/);
    expect(logs.join("\n")).toContain("0xC0000135");
    expect(logs.join("\n")).not.toContain("Notepad");
  });
  it("chỉ bản GPU lỗi, CPU chạy được → vẫn có chữ và đánh dấu GPU lỗi", async () => {
    const f = await fakeVoice((exe) => (exe.includes("whisper-cuda") ? NO_DLL : 0), { gpu: true });
    expect(await f.v.transcribe(wav(), { ...prefs, gpu: true })).toMatchObject({ text: "Mở Notepad", gpu: false });
    expect(f.v.status()).toMatchObject({ ready: true, gpu: { failed: true } });
  });
  it("chạy được nhưng nhận dạng hỏng → 'stt-failed'", async () => {
    const f = await fakeVoice((_e, a) => (a.includes("--help") ? 0 : 3));
    await expect(f.v.transcribe(wav(), prefs)).rejects.toMatchObject({ code: "stt-failed" });
    expect(f.v.status().ready).toBe(true);
  });
  it("chưa cài → 'not-installed'; âm thanh hỏng → 'bad-audio'", async () => {
    const f = await fakeVoice(() => 0);
    await expect(f.v.transcribe(Buffer.from("x"), prefs)).rejects.toMatchObject({ code: "bad-audio" });
    rmSync(join(dir, "whisper"), { recursive: true, force: true });
    await expect(f.v.transcribe(wav(), prefs)).rejects.toMatchObject({ code: "not-installed" });
  });
});

describe("sửa thư viện thiếu: chỉ khi người dùng bấm", () => {
  const setup = async (result: unknown, fixes = true) => {
    let installed = false;
    const repairRuntime = vi.fn(async (onStep: (s: string, p: number) => void) => { onStep("download", 50); onStep("install", 0); if (fixes) installed = true; return result; });
    const f = await fakeVoice(() => (installed ? 0 : NO_DLL), { opts: { repairRuntime } });
    f.v.status(); await flush();
    return { ...f, repairRuntime };
  };
  it("repair(): tải + cài rồi thử lại → sẵn sàng", async () => {
    const f = await setup({ ok: true, reboot: false });
    expect(await f.v.repair()).toMatchObject({ ready: true, runtime: { state: "ok" } });
    expect(f.repairRuntime).toHaveBeenCalledTimes(1);
  });
  it("người dùng không cho cài → giữ lỗi kèm lý do; bấm hai lần liền chỉ chạy một trình cài", async () => {
    const f = await setup({ ok: false, problem: "cancelled" }, false);
    const [a] = await Promise.all([f.v.repair(), f.v.repair()]);
    expect(f.repairRuntime).toHaveBeenCalledTimes(1);
    expect(f.v.status().runtime).toMatchObject({ state: "missing", problem: { kind: "cancelled" } });
    expect(a.ready).toBe(false);
  });
  it("cài xong vẫn không chạy: cần khởi động lại (3010) hoặc báo còn lỗi", async () => {
    const f = await setup({ ok: true, reboot: true }, false);
    expect((await f.v.repair()).runtime.problem?.kind).toBe("reboot");
  });
  it("install() không có cờ repair (tự tải nền) KHÔNG chạy trình cài; có cờ (bấm Tải về) thì có", async () => {
    const f = await setup({ ok: true, reboot: false });
    writeFileSync(join(dir, "ggml-silero-v6.2.0.bin"), "x");
    expect((await f.v.install("fast", false)).ready).toBe(false);
    expect(f.repairRuntime).not.toHaveBeenCalled();
    expect((await f.v.install("fast", false, { repair: true })).ready).toBe(true);
    expect(f.repairRuntime).toHaveBeenCalledTimes(1);
  });
});

describe("installVcRedist: chỉ chạy tệp có chữ ký Microsoft hợp lệ", () => {
  const good = { status: "Valid", subject: "CN=Microsoft Corporation, O=Microsoft Corporation, L=Redmond, S=Washington, C=US" };
  const go = async (o: { sig?: typeof good; exit?: number; download?: () => Promise<void> } = {}) => {
    dir = mkdtempSync(join(tmpdir(), "vcrt-test-"));
    const run = vi.fn(async (_f: string, _a: string[]) => o.exit ?? 0), steps: string[] = [];
    const download = vi.fn(async (_url: string, dest: string) => { await o.download?.(); writeFileSync(dest, "MZ"); });
    const r = await installVcRedist((s) => steps.push(s), { download, signature: async () => o.sig ?? good, run, tmpRoot: dir });
    return { r, run, steps, download };
  };
  it("đúng liên kết Microsoft, đúng tham số /install /passive /norestart", async () => {
    const x = await go();
    expect(x.r).toEqual({ ok: true, reboot: false });
    expect(x.download.mock.calls[0]![0]).toBe(VCREDIST_URL);
    expect(x.run.mock.calls[0]![1]).toEqual(VCREDIST_ARGS);
    expect(VCREDIST_ARGS).toEqual(["/install", "/passive", "/norestart"]);
    expect(x.steps).toEqual(["download", "verify", "install"]);
  });
  it.each([
    ["chưa ký", { status: "NotSigned", subject: "" }],
    ["ký hỏng", { ...good, status: "HashMismatch" }],
    ["người ký khác", { status: "Valid", subject: "CN=Microsoft Corporation Evil, O=Someone, C=US" }],
  ])("%s → không chạy", async (_n, sig) => {
    const x = await go({ sig });
    expect(x.r).toEqual({ ok: false, problem: "signature" });
    expect(x.run).not.toHaveBeenCalled();
  });
  it("mã thoát: 1602 = không cho phép, 3010 = cần khởi động lại, 1638 = đã có bản mới hơn, khác = lỗi kèm mã", async () => {
    expect((await go({ exit: 1602 })).r).toEqual({ ok: false, problem: "cancelled" });
    rmSync(dir, { recursive: true, force: true });
    expect((await go({ exit: 3010 })).r).toEqual({ ok: true, reboot: true });
    rmSync(dir, { recursive: true, force: true });
    expect((await go({ exit: 1638 })).r).toEqual({ ok: true, reboot: false });
    rmSync(dir, { recursive: true, force: true });
    expect((await go({ exit: 1603 })).r).toEqual({ ok: false, problem: "install", code: "1603" });
  });
  it("tải lỗi → 'download', không chạy gì", async () => {
    const x = await go({ download: async () => { throw new Error("offline"); } });
    expect(x.r).toEqual({ ok: false, problem: "download" });
    expect(x.run).not.toHaveBeenCalled();
  });
  it("signedByMicrosoft đọc đúng chủ thể chứng chỉ", () => {
    expect(signedByMicrosoft(good)).toBe(true);
    expect(signedByMicrosoft({ status: "Valid", subject: "CN=Fake, O=Microsoft Corporation" })).toBe(false);
  });
});

describe("chữ báo lỗi vi/en", () => {
  it("mã thoát", () => {
    expect(isMissingRuntimeExit(-1073741515)).toBe(true);
    expect(isMissingRuntimeExit(1)).toBe(false);
    expect(formatExit(NO_DLL)).toBe("0xC0000135");
    expect(formatExit(1)).toBe("1");
  });
  it("thiếu thư viện: có lời giải thích và nút sửa; đang sửa: có dòng tiến độ; chạy được: không báo gì", () => {
    for (const lang of ["vi", "en"] as const) {
      const t = runtimeText({ state: "missing", code: "0xC0000135" }, lang)!;
      expect(t.text).toContain("Visual C++");
      expect(t.button).toBe(lang === "vi" ? "Sửa ngay" : "Fix now");
      expect(t.busy).toBeNull();
      expect(runtimeText({ state: "missing", repairing: { step: "download", pct: 40 } }, lang)!.busy).toContain("40%");
      expect(runtimeText({ state: "broken", code: "EPERM" }, lang)!.text).toContain("EPERM");
      expect(runtimeText({ state: "ok" }, lang)).toBeNull();
      expect(sttErrorText("runtime-missing", lang)).toContain("Visual C++");
      expect(sttErrorText(undefined, lang).length).toBeGreaterThan(10);
    }
  });
});

describe("sửa trong lúc đang tải mô hình (luồng máy mới)", () => {
  it("repair() vẫn chạy trình cài khi install() còn đang tải", async () => {
    let installed = false;
    const repairRuntime = vi.fn(async () => { installed = true; return { ok: true as const, reboot: false }; });
    const f = await fakeVoice(() => (installed ? 0 : NO_DLL), { opts: { repairRuntime } });
    f.v.status(); await flush();
    // Tải bản "chính xác" treo cho tới khi bài này cắt.
    let abort: (e: Error) => void = () => undefined;
    vi.stubGlobal("fetch", () => new Promise((_r, rej) => { abort = rej; }));
    const installing = f.v.install("accurate", false);
    await flush();
    expect(f.v.status().installing).toBe(true);
    expect(await f.v.repair()).toMatchObject({ installing: true, ready: true, runtime: { state: "ok" } });
    expect(repairRuntime).toHaveBeenCalledTimes(1);
    abort(new Error("mạng đứt"));
    await installing;
  });
});

describe("hạn tổng của một lượt nhận dạng: main tự dừng tiến trình, không để lượt sau xếp hàng sau nó", () => {
  it("whisper-cli treo → bị tắt, lỗi 'timeout', không đổ cho GPU, không chạy lại bằng CPU", async () => {
    const f = await fakeVoice((_e, a) => (a.includes("--help") ? 0 : "hang"), { gpu: true, opts: { sttDeadlineMs: 50 } });
    await expect(f.v.transcribe(wav(), { ...prefs, gpu: true })).rejects.toMatchObject({ code: "timeout" });
    expect(f.spawned.filter((x) => !x.args.includes("--help"))).toHaveLength(1);
    expect(f.v.status()).toMatchObject({ ready: true, gpu: { failed: false } });
  });
  it("whisper-server không trả lời → tắt server, lỗi 'timeout', không quay sang whisper-cli", async () => {
    let killed = 0;
    const f = await fakeVoice((exe, a) => (exe.includes("whisper-server") ? "hang" : a.includes("--help") ? 0 : 3), { opts: { sttDeadlineMs: 300 }, onKill: () => { killed++; } });
    writeFileSync(join(dir, "whisper", "whisper-server.exe"), "");
    vi.stubGlobal("fetch", (url: string, init: { signal: AbortSignal }) => String(url).endsWith("/health")
      ? Promise.resolve({ ok: true })
      : new Promise((_r, rej) => init.signal.addEventListener("abort", () => rej(new Error("aborted")))));
    await expect(f.v.transcribe(wav(), prefs)).rejects.toMatchObject({ code: "timeout" });
    expect(killed).toBe(1);
    expect(f.spawned.filter((x) => x.exe.includes("whisper-cli") && !x.args.includes("--help"))).toHaveLength(0);
  });
  it("giao diện chờ lâu hơn hạn của main (main là bên quyết định và dọn tiến trình)", () => {
    expect(TRANSCRIBE_TIMEOUT_MS).toBeGreaterThan(STT_DEADLINE_MS);
  });
});

describe("nút gỡ nhận dạng giọng nói", () => {
  it("còn hiện khi tệp đã tải nhưng không chạy được (nếu không thì không xóa được hàng trăm MB)", () => {
    expect(voiceRemovable({ ready: true })).toBe(true);
    expect(voiceRemovable({ ready: false, runtime: { state: "broken" } })).toBe(true);
    expect(voiceRemovable({ ready: false, runtime: { state: "missing" } })).toBe(true);
    expect(voiceRemovable({ ready: false, installing: true, runtime: { state: "missing" } })).toBe(false);
    expect(voiceRemovable({ ready: false, runtime: { state: "unknown" } })).toBe(false);
    expect(voiceRemovable(null)).toBe(false);
  });
});

describe("DLL Visual C++ đi kèm app", () => {
  /** Exe giả chỉ chạy được khi đủ DLL cạnh nó (giống Windows mới cài). */
  const needsDll = (exe: string) => (existsSync(join(dirname(exe), "vcomp140.dll")) ? 0 : NO_DLL);
  const bundle = () => { const d = mkdtempSync(join(tmpdir(), "vcrt-src-")); writeFileSync(join(d, "vcomp140.dll"), "bundled"); return d; };

  it("chép vào cả whisper CPU lẫn GPU trước khi thử chạy: sẵn sàng ngay, không cần trình cài", async () => {
    const vcrtDir = bundle();
    const repairRuntime = vi.fn();
    const f = await fakeVoice(needsDll, { gpu: true, opts: { vcrtDir, repairRuntime } });
    f.v.status(); await flush();
    expect(f.v.status()).toMatchObject({ ready: true, runtime: { state: "ok" }, gpu: { failed: false } });
    for (const sub of ["whisper", "whisper-cuda"]) expect(readFileSync(join(dir, sub, "vcomp140.dll"), "utf8")).toBe("bundled");
    expect(repairRuntime).not.toHaveBeenCalled();
    rmSync(vcrtDir, { recursive: true, force: true });
  });
  it("DLL đã có cạnh whisper thì giữ nguyên", async () => {
    const vcrtDir = bundle();
    const f = await fakeVoice(needsDll, { opts: { vcrtDir } });
    writeFileSync(join(dir, "whisper", "vcomp140.dll"), "cu");
    f.v.status(); await flush();
    expect(readFileSync(join(dir, "whisper", "vcomp140.dll"), "utf8")).toBe("cu");
    rmSync(vcrtDir, { recursive: true, force: true });
  });
  it("không có DLL đi kèm (chạy từ mã nguồn chưa fetch) → vẫn báo thiếu để dùng nút Sửa ngay", async () => {
    const f = await fakeVoice(needsDll, { opts: { vcrtDir: join(tmpdir(), "khong-co-vcrt") } });
    f.v.status(); await flush();
    expect(f.v.status()).toMatchObject({ ready: false, runtime: { state: "missing" } });
  });
});
