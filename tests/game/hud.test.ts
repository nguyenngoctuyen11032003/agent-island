import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
  createHudSampler, parseCsvLine, parseNvidiaSmiLine, parseTypeperfHeader, parseTypeperfRow, thermalToCelsius,
  type HudOs, type LineRunner,
} from "../../src/main/game/hud";
import type { GameHudData } from "../../src/core/ent-types";

// Mẫu thật rút gọn từ typeperf trên Windows 11 (tiêu đề + dòng dữ liệu).
const H = (name: string) => `\\\\PC\\${name}`;
const HEADER = `"(PDH-CSV 4.0)","${H("GPU Engine(pid_100_luid_0x00000000_0x000164DA_phys_0_eng_0_engtype_3D)\\Utilization Percentage")}","${H("GPU Engine(pid_200_luid_0x00000000_0x000164DA_phys_0_eng_0_engtype_3D)\\Utilization Percentage")}","${H("GPU Engine(pid_100_luid_0x00000000_0x000164DA_phys_0_eng_3_engtype_VideoDecode)\\Utilization Percentage")}","${H("Thermal Zone Information(\\_TZ.TZ00)\\High Precision Temperature")}","${H("Processor(_Total)\\% Processor Time")}"`;

describe("parseCsvLine", () => {
  it("tách trường có ngoặc kép, dấu phẩy trong ngoặc, ngoặc kép lồng", () => {
    expect(parseCsvLine('"a","b","c"')).toEqual(["a", "b", "c"]);
    expect(parseCsvLine('"a,b","c"')).toEqual(["a,b", "c"]);
    expect(parseCsvLine('"he said ""hi""","x"')).toEqual(['he said "hi"', "x"]);
    expect(parseCsvLine("a,b,,c")).toEqual(["a", "b", "", "c"]);
    expect(parseCsvLine('"x"')).toEqual(["x"]);
    expect(parseCsvLine("")).toEqual([""]);
  });
  it("đường nhanh cho dòng dài cho kết quả giống đường chậm", () => {
    const fields = Array.from({ length: 500 }, (_, i) => `${i}.000000`);
    expect(parseCsvLine(fields.map((f) => `"${f}"`).join(","))).toEqual(fields);
  });
});

describe("typeperf: tiêu đề và dòng dữ liệu", () => {
  it("nhận ra tiêu đề; dòng khác không phải tiêu đề", () => {
    expect(parseTypeperfHeader(HEADER)).toBeDefined();
    expect(parseTypeperfHeader("Error: No valid counters.")).toBeUndefined();
    expect(parseTypeperfHeader('"12/17/2026 14:30:39.300","1"')).toBeUndefined();
  });
  it("GPU: cộng mọi tiến trình theo engine rồi lấy engine cao nhất (như Trình quản lý tác vụ)", () => {
    const cols = parseTypeperfHeader(HEADER)!;
    // engine 3D: 30 + 25 = 55; VideoDecode 10 → gpu = 55
    const r = parseTypeperfRow(cols, '"12/17/2026 14:30:39.300","30.000000","25.000000","10.000000","3172.000000","12.5"');
    expect(r).toEqual({ gpu: 55, cpuTemp: 44 });
  });
  it("GPU vượt 100 bị chặn; trường trống bị bỏ; nhiệt giả bị loại", () => {
    const cols = parseTypeperfHeader(HEADER)!;
    expect(parseTypeperfRow(cols, '"12/17/2026 14:30:39.300","80","70"," ","0","1"')).toEqual({ gpu: 100 });
    expect(parseTypeperfRow(cols, '"12/17/2026 14:30:39.300"," "," "," ","65535","1"')).toEqual({});
  });
  it("không có cột GPU Engine thì không có gpu (không bịa 0)", () => {
    const cols = parseTypeperfHeader(`"(PDH-CSV 4.0)","${H("Thermal Zone Information(\\_TZ.TZ00)\\High Precision Temperature")}"`)!;
    expect(parseTypeperfRow(cols, '"12/17/2026 14:30:39.300","3182.000000"')).toEqual({ cpuTemp: 45 });
  });
  it("nhiều vùng nhiệt: lấy cao nhất", () => {
    const hdr = `"(PDH-CSV 4.0)","${H("Thermal Zone Information(a)\\High Precision Temperature")}","${H("Thermal Zone Information(b)\\High Precision Temperature")}"`;
    expect(parseTypeperfRow(parseTypeperfHeader(hdr)!, '"12/17/2026 14:30:39.300","3132","3232"')).toEqual({ cpuTemp: 50 });
  });
  it("dòng sai số cột hoặc không phải ngày giờ bị bỏ", () => {
    const cols = parseTypeperfHeader(HEADER)!;
    expect(parseTypeperfRow(cols, '"12/17/2026 14:30:39.300","1"')).toBeUndefined();
    expect(parseTypeperfRow(cols, '"Exiting, please wait...","1","2","3","4","5"')).toBeUndefined();
    expect(parseTypeperfRow(cols, "")).toBeUndefined();
  });
  it("thermalToCelsius", () => {
    expect(thermalToCelsius(3182)).toBe(45);
    expect(thermalToCelsius(0)).toBeUndefined();
    expect(thermalToCelsius(65535)).toBeUndefined();
  });
});

describe("nvidia-smi", () => {
  it("dòng chuẩn (csv,noheader,nounits)", () => {
    expect(parseNvidiaSmiLine("0, 13, 44, 286, 4096")).toEqual({ index: 0, gpu: 13, gpuTemp: 44, vramPct: 7 });
    expect(parseNvidiaSmiLine("1, 100, 83, 8192, 8192")).toEqual({ index: 1, gpu: 100, gpuTemp: 83, vramPct: 100 });
  });
  it("[N/A] và [Not Supported]: bỏ trường, không bịa", () => {
    expect(parseNvidiaSmiLine("0, [N/A], 44, [N/A], [N/A]")).toEqual({ index: 0, gpuTemp: 44 });
    expect(parseNvidiaSmiLine("0, [Not Supported], [Not Supported], 100, 0")).toEqual({ index: 0 });
  });
  it("dòng hỏng", () => {
    expect(parseNvidiaSmiLine("")).toBeUndefined();
    expect(parseNvidiaSmiLine("NVIDIA-SMI has failed because it couldn't communicate with the NVIDIA driver")).toBeUndefined();
    expect(parseNvidiaSmiLine("x, 1, 2, 3, 4")).toBeUndefined();
    expect(parseNvidiaSmiLine("0, 1, 2")).toBeUndefined();
  });
});

// ---------------------------------------------------------------- Bộ lấy mẫu với runner giả

interface FakeProc { file: string; args: string[]; onLine: (l: string) => void; onExit: (e: Error) => void; stopped: boolean }
function fakeRunner() {
  const procs: FakeProc[] = [];
  const run: LineRunner = (file, args, onLine, onExit) => {
    const p: FakeProc = { file, args, onLine, onExit, stopped: false };
    procs.push(p);
    return () => { p.stopped = true; };
  };
  return { procs, run, alive: () => procs.filter((p) => !p.stopped), by: (f: string) => procs.filter((p) => p.file === f) };
}
function fakeOs(): HudOs & { busy(userMs: number, idleMs: number): void; mem(total: number, free: number): void } {
  let user = 0, idle = 0, total = 16e9, free = 4e9;
  return {
    cpus: () => [{ times: { user, nice: 0, sys: 0, idle, irq: 0 } }],
    totalmem: () => total, freemem: () => free,
    busy(u, i) { user += u; idle += i; },
    mem(t, f) { total = t; free = f; },
  };
}
const flush = () => vi.advanceTimersByTimeAsync(0);

describe("createHudSampler", () => {
  beforeEach(() => { vi.useFakeTimers(); });
  afterEach(() => { vi.useRealTimers(); });

  it("chưa start: không timer, không tiến trình", () => {
    const fr = fakeRunner();
    const h = createHudSampler({ runLines: fr.run, os: fakeOs(), detectNvidia: async () => true });
    expect(vi.getTimerCount()).toBe(0);
    expect(fr.procs).toEqual([]);
    expect(h.running()).toBe(false);
    expect(h.read()).toBeUndefined();
  });

  it("có nvidia-smi: cpu/ram từ os, gpu/nhiệt/vram từ nvidia-smi, cpuTemp từ bộ đếm; ghi nguồn", async () => {
    const fr = fakeRunner(), os = fakeOs();
    const got: GameHudData[] = [];
    const h = createHudSampler({ runLines: fr.run, os, now: () => Date.now(), detectNvidia: async () => true, onUpdate: (d) => got.push(d) });
    h.start();
    await flush();
    expect(fr.by("nvidia-smi")).toHaveLength(1);
    expect(fr.by("nvidia-smi")[0]!.args).toContain("-lms");
    const ty = fr.by("typeperf");
    expect(ty).toHaveLength(1);
    expect(ty[0]!.args.join(" ")).not.toContain("GPU Engine"); // đã có nvidia-smi: không cần bộ đếm GPU nặng
    expect(ty[0]!.args.join(" ")).toContain("Thermal Zone Information");

    fr.by("nvidia-smi")[0]!.onLine("0, 42, 61, 2048, 8192");
    ty[0]!.onLine(HEADER_THERMAL);
    ty[0]!.onLine('"12/17/2026 14:30:39.300","3232"');
    os.busy(50, 50); os.mem(16e9, 4e9);
    await vi.advanceTimersByTimeAsync(2000);
    const d = h.read()!;
    expect(d).toMatchObject({ cpu: 50, ramPct: 75, gpu: 42, gpuTemp: 61, vramPct: 25, cpuTemp: 50 });
    expect(d.fps).toBeUndefined();
    expect(d.sources).toEqual({ cpu: "os", ramPct: "os", gpu: "nvidia-smi", gpuTemp: "nvidia-smi", vramPct: "nvidia-smi", cpuTemp: "perf-counter" });
    expect(got.length).toBeGreaterThan(0);
    h.stop();
  });

  it("không có nvidia-smi: gpu từ bộ đếm GPU Engine; không có vramPct/gpuTemp", async () => {
    const fr = fakeRunner(), os = fakeOs();
    const h = createHudSampler({ runLines: fr.run, os, detectNvidia: async () => false });
    h.start();
    await flush();
    expect(fr.by("nvidia-smi")).toEqual([]);
    const ty = fr.by("typeperf")[0]!;
    expect(ty.args.join(" ")).toContain("GPU Engine");
    ty.onLine(HEADER);
    ty.onLine('"12/17/2026 14:30:39.300","30","25","10","3172","1"');
    os.busy(10, 90);
    await vi.advanceTimersByTimeAsync(2000);
    const d = h.read()!;
    expect(d).toMatchObject({ cpu: 10, gpu: 55, cpuTemp: 44 });
    expect(d.gpuTemp).toBeUndefined();
    expect(d.vramPct).toBeUndefined();
    expect(d.sources.gpu).toBe("perf-counter");
    h.stop();
  });

  it("không đọc được trường nào thì bỏ trường đó, không bịa 0", async () => {
    const fr = fakeRunner(), os = fakeOs();
    const h = createHudSampler({ runLines: fr.run, os, detectNvidia: async () => false, maxCounterFailures: 1 });
    h.start();
    await flush();
    fr.by("typeperf")[0]!.onLine("Error: No valid counters.");
    os.busy(20, 80);
    await vi.advanceTimersByTimeAsync(2000);
    const d = h.read()!;
    expect(Object.keys(d).sort()).toEqual(["at", "cpu", "ramPct", "sources"]);
    h.stop();
  });

  it("số liệu quá cũ bị bỏ (tiến trình im lặng)", async () => {
    const fr = fakeRunner(), os = fakeOs();
    const h = createHudSampler({ runLines: fr.run, os, detectNvidia: async () => true, intervalMs: 2000 });
    h.start();
    await flush();
    fr.by("nvidia-smi")[0]!.onLine("0, 42, 61, 2048, 8192");
    os.busy(1, 1);
    await vi.advanceTimersByTimeAsync(2000);
    expect(h.read()!.gpu).toBe(42);
    os.busy(1, 1);
    await vi.advanceTimersByTimeAsync(10_000);
    expect(h.read()!.gpu).toBeUndefined();
    h.stop();
  });

  it("stop(): dừng mọi tiến trình và timer, read() rỗng", async () => {
    const fr = fakeRunner();
    const h = createHudSampler({ runLines: fr.run, os: fakeOs(), detectNvidia: async () => true });
    h.start();
    await flush();
    expect(fr.alive().length).toBe(2);
    h.stop();
    expect(fr.alive()).toEqual([]);
    expect(vi.getTimerCount()).toBe(0);
    expect(h.running()).toBe(false);
    expect(h.read()).toBeUndefined();
  });

  it("stop() trong lúc đang dò nvidia-smi: không khởi động tiến trình nào", async () => {
    const fr = fakeRunner();
    let release!: (v: boolean) => void;
    const h = createHudSampler({ runLines: fr.run, os: fakeOs(), detectNvidia: () => new Promise<boolean>((r) => { release = r; }) });
    h.start();
    h.stop();
    release(true);
    await flush();
    expect(fr.procs).toEqual([]);
    expect(vi.getTimerCount()).toBe(0);
  });

  it("start lại sau stop chạy được và không nhân đôi", async () => {
    const fr = fakeRunner();
    const h = createHudSampler({ runLines: fr.run, os: fakeOs(), detectNvidia: async () => true });
    h.start(); h.start();
    await flush();
    expect(fr.alive().length).toBe(2);
    h.stop(); h.stop();
    h.start();
    await flush();
    expect(fr.alive().length).toBe(2);
    h.stop();
    expect(fr.alive()).toEqual([]);
  });

  it("typeperf hỏng liên tiếp 3 lần khi chưa có dữ liệu thì thôi, không khởi động lại mãi", async () => {
    const fr = fakeRunner();
    const h = createHudSampler({ runLines: fr.run, os: fakeOs(), detectNvidia: async () => false, backoff: { initialMs: 100, maxMs: 100 } });
    h.start();
    await flush();
    for (let i = 0; i < 6; i++) {
      const alive = fr.by("typeperf").filter((p) => !p.stopped);
      for (const p of alive) { p.stopped = true; p.onExit(new Error("thoát")); }
      await vi.advanceTimersByTimeAsync(500);
    }
    expect(fr.by("typeperf")).toHaveLength(3);
    h.stop();
  });

  it("làm mới bộ đếm GPU Engine định kỳ để thấy tiến trình game mới", async () => {
    const fr = fakeRunner();
    const h = createHudSampler({ runLines: fr.run, os: fakeOs(), detectNvidia: async () => false, engineRefreshMs: 45_000 });
    h.start();
    await flush();
    expect(fr.by("typeperf")).toHaveLength(1);
    await vi.advanceTimersByTimeAsync(46_000);
    expect(fr.by("typeperf")).toHaveLength(2);
    expect(fr.by("typeperf")[0]!.stopped).toBe(true);
    h.stop();
  });

  it("nhiều GPU NVIDIA: tải/nhiệt cao nhất, vram theo GPU bận nhất", async () => {
    const fr = fakeRunner(), os = fakeOs();
    const h = createHudSampler({ runLines: fr.run, os, detectNvidia: async () => true });
    h.start();
    await flush();
    const nv = fr.by("nvidia-smi")[0]!;
    nv.onLine("0, 5, 40, 1000, 4000");
    nv.onLine("1, 90, 70, 6000, 8000");
    os.busy(1, 1);
    await vi.advanceTimersByTimeAsync(2000);
    expect(h.read()).toMatchObject({ gpu: 90, gpuTemp: 70, vramPct: 75 });
    h.stop();
  });

  it("người nghe onUpdate ném lỗi không làm sập vòng lấy mẫu", async () => {
    const fr = fakeRunner(), os = fakeOs();
    let n = 0;
    const h = createHudSampler({ runLines: fr.run, os, detectNvidia: async () => false, onUpdate: () => { n++; throw new Error("x"); } });
    h.start();
    await vi.advanceTimersByTimeAsync(6100);
    expect(n).toBeGreaterThanOrEqual(3);
    h.stop();
  });
});

const HEADER_THERMAL = `"(PDH-CSV 4.0)","${H("Thermal Zone Information(\\_TZ.TZ00)\\High Precision Temperature")}"`;
