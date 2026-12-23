import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { buildSnapshot, type HealthAlert, type HealthSnapshot } from "../../../src/core/health-diag";
import { HealthView, createHealthApi, healthDict, makeHealthTp, parseExport, parsePreview, parseSnapshot, type HealthViewProps } from "../../../src/renderer/health";
import { FpsMeter, alertText, formatAgo, formatKB, formatMB, formatMs, levelOf, moduleStatusKey, reasonKey, sourceStatusKey } from "../../../src/renderer/health/model";

const ROOT = resolve(__dirname, "..", "..", "..");
const APP = { version: "1.0.0", electron: "45", chrome: "140", node: "24", platform: "win32", osRelease: "10", arch: "x64", locale: "vi", uptimeSec: 5 };
const SNAP: HealthSnapshot = buildSnapshot({
  generatedAt: 1_000_000, app: APP, fps: 58.5,
  processes: [{ pid: 4, type: "Browser", workingSetMB: 90.4, cpuPercent: 0.2, idleWakeups: 1 }, { pid: 9, type: "Tab", workingSetMB: 80, cpuPercent: 0.1 }],
  modules: [{ id: "agents", status: "running", busyMsPerMin: 12, permissions: [] }, { id: "calendar", status: "error", error: "mất kết nối", busyMsPerMin: 0, permissions: [] }],
  sources: [{ id: "zalo", label: "Zalo", status: "degraded", reason: "app-notifications-off", lastSuccessAt: 1_000_000 - 3 * 3600_000 }, { id: "x", label: "Nguồn X", status: "ok" }],
  recoveries: [{ at: 1, label: "settings", kind: "restored", from: "bak", problem: "truncated" }],
});
const noop = () => undefined;
const props = (over: Partial<HealthViewProps> = {}, vi = true): HealthViewProps => ({
  t: makeHealthTp(vi), vi, now: 1_000_000, snap: { state: "ok", data: SNAP }, fps: null, includeLogs: true, onIncludeLogs: noop, preview: { state: "closed" }, exp: { state: "idle" },
  onRefresh: noop, onPreview: noop, onExport: noop, ...over,
});
const html = (p: HealthViewProps) => renderToStaticMarkup(createElement(HealthView, p));

describe("i18n vi/en tự chứa", () => {
  const vi = healthDict.vi as Record<string, string>, en = healthDict.en as Record<string, string>;
  const vars = (s: string) => [...s.matchAll(/\{(\w+)\}/g)].map((m) => m[1]).sort().join(",");
  it("cùng khóa, không rỗng, cùng biến {…} ở hai ngôn ngữ", () => {
    expect(Object.keys(en).sort()).toEqual(Object.keys(vi).sort());
    for (const k of Object.keys(vi)) { expect(vi[k]!.trim(), k).not.toBe(""); expect(en[k]!.trim(), k).not.toBe(""); expect(vars(en[k]!), k).toBe(vars(vi[k]!)); }
  });
  it("đủ khóa cho mọi thứ lõi/main phát ra: cảnh báo, lý do hỏng nguồn, trạng thái nguồn/module, lỗi xuất", () => {
    const alertIds: HealthAlert["id"][] = ["ram-total", "process-count", "module-error", "source-failing", "source-needs-auth", "data-recovered", "data-lost", "fps-low"];
    const t = makeHealthTp(true), te = makeHealthTp(false);
    for (const id of alertIds) { const a = { id, level: "warn" as const, subject: "x", value: 1, limit: 2 }; expect(alertText(a, t, true), id).not.toMatch(/^al_/); expect(alertText(a, te, false), id).not.toMatch(/^al_/); }
    for (const r of ["permission-revoked", "app-notifications-off", "source-app-not-running", "token-expired", "offline", "rate-limited", "helper-died", "unsupported-os", "sync-stalled", "no-data-24h", "bad-config", "unknown"]) expect(vi, r).toHaveProperty(reasonKey(r));
    for (const s of ["ok", "degraded", "failing", "needs-auth", "disabled", "starting"]) expect(vi).toHaveProperty(sourceStatusKey(s)!);
    for (const s of ["running", "off", "error"]) expect(vi).toHaveProperty(moduleStatusKey(s)!);
    for (const e of ["write-failed", "busy", "bad-arg", "no-dialog", "other"]) expect(vi).toHaveProperty(`exportErr_${e.replace(/-/g, "_")}`);
    expect(sourceStatusKey("lạ")).toBeNull();
  });
});

describe("HealthView (a11y + nội dung)", () => {
  it("trạng thái ok: tiêu đề h2, bảng có caption + scope, tổng RAM, module lỗi, nguồn kèm lý do tiếng Việt, FPS", () => {
    const h = html(props());
    expect(h).toContain("<h2"); expect(h).toContain("Sức khỏe và hiệu năng");
    expect((h.match(/<caption/g) ?? []).length).toBe(2);
    expect(h).toContain('scope="col"'); expect(h).toContain('scope="row"');
    expect(h).toContain("170.4"); // tổng RAM
    expect(h).toContain("Lỗi"); expect(h).toContain("mất kết nối");
    expect(h).toContain("Ứng dụng đã tắt thông báo trong Windows");
    expect(h).toContain("3 giờ trước");
    expect(h).toContain("58.5 khung/giây");
    expect(h).toContain("khôi phục từ bản sao lưu"); // cảnh báo dữ liệu
    expect(h).toMatch(/role="(status|alert)"/);
  });
  it("tiếng Anh", () => {
    const h = html(props({}, false));
    expect(h).toContain("Health and performance"); expect(h).toContain("Export diagnostics report"); expect(h).toContain("58.5 fps"); expect(h).toContain("restored from the backup copy");
  });
  it("loading / error: Skeleton có aria-busy, ErrorState có role=alert + nút Thử lại", () => {
    expect(html(props({ snap: { state: "loading" } }))).toContain('aria-busy="true"');
    const e = html(props({ snap: { state: "error" } }));
    expect(e).toContain('role="alert"'); expect(e).toContain("Thử lại");
    expect(e).toContain("Báo cáo chẩn đoán"); // phần xuất vẫn dùng được khi không đo được
  });
  it("không có dữ liệu: câu rỗng rõ ràng (không bảng trống)", () => {
    const empty = buildSnapshot({ generatedAt: 1, app: APP });
    const h = html(props({ snap: { state: "ok", data: empty } }));
    expect(h).toContain("Chưa có số đo tiến trình"); expect(h).toContain("Chưa có module nào"); expect(h).toContain("chưa có nguồn nào"); expect(h).toContain("Mọi thứ đang ổn");
  });
  it("phần báo cáo: nói rõ che bí mật + không tự gửi; nút có tên; công tắc có nhãn; trạng thái xuất qua vùng live", () => {
    const h = html(props());
    expect(h).toContain("không bao giờ tự gửi"); expect(h).toContain("tự chọn nơi lưu");
    expect(h).toContain('role="switch"'); expect(h).toContain('aria-label="Kèm nhật ký gần đây"');
    expect(h).toContain('aria-live="polite"');
    const done = html(props({ exp: { state: "done", result: { ok: true, path: "C:\\Users\\x\\Downloads\\agent-island-chan-doan-2026-12-18.json", bytes: 20_480 } } }));
    expect(done).toContain("Đã lưu 20 KB vào agent-island-chan-doan-2026-12-18.json");
    expect(done).not.toContain("C:\\Users"); // chỉ hiện tên tệp
    expect(html(props({ exp: { state: "done", result: { ok: false, canceled: true } } }))).toContain("Đã hủy");
    expect(html(props({ exp: { state: "done", result: { ok: false, error: "write-failed" } } }))).toContain("Không ghi được tệp");
    expect(html(props({ exp: { state: "running" } }))).toContain('aria-busy="true"');
  });
  it("xem trước: số chỗ đã che + đoạn đầu (an toàn với ký tự HTML)", () => {
    const h = html(props({ preview: { state: "ok", data: { ok: true, bytes: 40_000, truncated: true, redaction: { strings: 7, masked: 0, droppedKeys: 2, byKind: {} }, excerpt: '{"a":"<script>x</script>"}' } } }));
    expect(h).toContain("đã che 7 chỗ"); expect(h).toContain("2 khóa"); expect(h).toContain("&lt;script&gt;"); expect(h).not.toContain("<script>");
    expect(h).toContain("Nhật ký quá dài"); expect(h).toContain("Đây là phần đầu");
  });
  it("chuỗi từ main (tên module/nguồn/lỗi) luôn được escape, không chèn HTML", () => {
    const evil = buildSnapshot({ generatedAt: 1, app: APP, modules: [{ id: "<img src=x onerror=alert(1)>", status: "running", busyMsPerMin: 1, permissions: [] }] });
    const h = html(props({ snap: { state: "ok", data: evil } }));
    expect(h).not.toContain("<img"); expect(h).toContain("&lt;img");
  });
});

describe("model", () => {
  it("định dạng số và thời gian", () => {
    expect(formatMB(5)).toBe("5.0"); expect(formatMB(123.46)).toBe("123.5"); expect(formatMB(Number.NaN)).toBe("0");
    expect(formatMs(1234.6)).toBe("1,235"); expect(formatKB(1)).toBe("1"); expect(formatKB(2048)).toBe("2");
    const t = makeHealthTp(true);
    expect(formatAgo(10_000_000, undefined, t)).toBe("chưa lần nào");
    expect(formatAgo(10_000_000, 10_000_000 - 30_000, t)).toBe("vừa xong");
    expect(formatAgo(10_000_000, 10_000_000 - 5 * 60_000, t)).toBe("5 phút trước");
    expect(formatAgo(10_000_000, 10_000_000 + 99_000, t)).toBe("vừa xong"); // đồng hồ lệch về tương lai
  });
  it("vượt mục tiêu RAM/số tiến trình lúc rảnh chỉ là lưu ý (trang đo khi cửa sổ Cài đặt đang mở), không báo có lỗi phải sửa", () => {
    const usage = [{ id: "ram-total" as const, level: "bad" as const, value: 900, limit: 150 }, { id: "process-count" as const, level: "warn" as const, value: 6, limit: 4 }];
    expect(levelOf(usage)).toBe("usage");
    expect(levelOf([...usage, { id: "module-error", level: "bad", subject: "x" }])).toBe("bad");
  });
  it("levelOf", () => {
    expect(levelOf([])).toBe("ok"); expect(levelOf([{ id: "fps-low", level: "warn" }])).toBe("warn"); expect(levelOf([{ id: "fps-low", level: "warn" }, { id: "module-error", level: "bad" }])).toBe("bad");
  });
  it("FpsMeter: 60 khung/giây ổn định → ≈60; 30 → ≈30; mốc lùi → bắt đầu lại, không ném", () => {
    const m = new FpsMeter(); const got: number[] = [];
    for (let i = 0; i <= 180; i++) { const v = m.push(1000 + i * (1000 / 60)); if (v !== null) got.push(v); }
    expect(got.length).toBe(3); for (const v of got) expect(Math.abs(v - 60)).toBeLessThan(1.5);
    const m2 = new FpsMeter(); let last = 0;
    for (let i = 0; i <= 90; i++) { const v = m2.push(i * (1000 / 30)); if (v !== null) last = v; }
    expect(Math.abs(last - 30)).toBeLessThan(1.5);
    expect(m2.push(5)).toBeNull(); expect(() => m2.push(Number.NaN)).not.toThrow();
  });
});

describe("api: kiểm lại dạng dữ liệu từ main", () => {
  it("parseSnapshot: dữ liệu lạ không làm vỡ; từ chối đối tượng rỗng", () => {
    expect(() => parseSnapshot(null)).toThrow(); expect(() => parseSnapshot({})).toThrow();
    const s = parseSnapshot({ at: "x", app: 5, processes: [null, { pid: "a", type: 5, workingSetMB: -3 }], modules: "x", sources: [{ status: {} }], alerts: [{ id: "lạ", level: "warn" }, { id: "fps-low", level: "warn", value: 12 }], recoveries: [{ kind: "lost" }] });
    expect(s.processes).toHaveLength(2); expect(s.processes[1]).toMatchObject({ pid: 0, workingSetMB: 0 });
    expect(s.modules).toEqual([]); expect(s.alerts).toEqual([{ id: "fps-low", level: "warn", value: 12 }]); expect(s.recoveries[0]).toMatchObject({ kind: "lost" });
    expect(parseSnapshot(JSON.parse(JSON.stringify(SNAP))).totalWorkingSetMB).toBe(170.4);
  });
  it("parsePreview/parseExport", () => {
    expect(parsePreview({ ok: false })).toBeNull(); expect(parsePreview("x")).toBeNull();
    expect(parsePreview({ ok: true, excerpt: "e", bytes: 5, redaction: { strings: 2 } })).toMatchObject({ bytes: 5, redaction: { strings: 2, droppedKeys: 0 } });
    expect(parseExport({ ok: true, path: "p", bytes: 3 })).toEqual({ ok: true, path: "p", bytes: 3 });
    expect(parseExport({ canceled: true })).toEqual({ ok: false, canceled: true });
    expect(parseExport({ error: "busy" })).toEqual({ ok: false, error: "busy" });
    expect(parseExport("rác")).toEqual({ ok: false, error: "write-failed" });
  });
  it("createHealthApi gọi đúng tên kênh/đối số; thiếu cầu → reject (giao diện hiện lỗi + Thử lại)", async () => {
    const calls: unknown[][] = [];
    const api = createHealthApi(async (name, ...a) => { calls.push([name, ...a]); return name === "snapshot" ? JSON.parse(JSON.stringify(SNAP)) : name === "preview" ? { ok: true, excerpt: "", bytes: 1, redaction: {} } : { ok: true, path: "p", bytes: 1 }; });
    await api.snapshot(59); await api.snapshot(); await api.preview({ includeLogs: false }); await api.exportReport({ includeLogs: true, fps: 60 });
    expect(calls).toEqual([["snapshot", { fps: 59 }], ["snapshot", {}], ["preview", { includeLogs: false }], ["export", { includeLogs: true, fps: 60 }]]);
    await expect(createHealthApi().snapshot()).rejects.toThrow();
    expect(createHealthApi().onRecovered(() => {})).toBeTypeOf("function");
  });
});

describe("CSS riêng (tiền tố hl-)", () => {
  const css = readFileSync(resolve(ROOT, "src/renderer/styles/health.css"), "utf8");
  it("mọi lớp có tiền tố hl-; không màu viết cứng; khoảng cách/màu qua --ai-*; không animate thuộc tính nặng", () => {
    const body = css.replace(/\/\*[\s\S]*?\*\//g, "");
    const classes = [...body.matchAll(/\.([a-zA-Z][\w-]*)/g)].map((m) => m[1]!);
    expect(classes.length).toBeGreaterThan(20);
    for (const c of classes) expect(c.startsWith("hl-"), c).toBe(true);
    expect(body).not.toMatch(/#[0-9a-fA-F]{3,8}\b/); expect(body).not.toMatch(/\brgba?\(|\bhsla?\(/);
    expect(body).not.toMatch(/(?<![\w-])(?:margin|padding|gap|top|left|right|bottom)\s*:[^;]*\d+(?:\.\d+)?px/); // khoảng cách phải là token
    expect(body).not.toMatch(/transition|animation|@keyframes/); // trang tĩnh: không hoạt ảnh nào
  });
});
