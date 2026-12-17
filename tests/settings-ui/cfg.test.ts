import { describe, expect, it, vi } from "vitest";
import { CfgUnsupported, checkImportText, createCfgApi, downloadText, exportFileName, normalizeImportReport, resetFlowReducer, runResetAll, windowCfgTransport, type CfgTransport, type ResetFlow } from "../../src/renderer/settings-cfg";

const fake = (handlers: Record<string, (...a: unknown[]) => unknown>): CfgTransport & { calls: Array<[string, unknown[]]> } => {
  const calls: Array<[string, unknown[]]> = [];
  return { calls, invoke: async (ch: string, ...args: unknown[]) => { calls.push([ch, args]); const h = handlers[ch]; if (!h) throw new Error(`no ${ch}`); return h(...args) as never; } };
};

describe("cfgApi", () => {
  it("gọi đúng kênh không tiền tố ns và đúng đối số", async () => {
    const t = fake({ export: () => ({ ok: true, path: "C:\\x.json", count: 3 }), import: () => ({ ok: true, patch: {}, accepted: ["a", "b"], skipped: [{ key: "x", reason: "lạ" }] }), resetSection: () => ({ ok: true, patch: {}, changed: [] }), resetAll: () => ({ ok: true, patch: {}, changed: [] }), sections: () => [{ id: "general", label: "Chung", keywords: ["a"] }, { nope: 1 }] });
    const api = createCfgApi(() => t, async () => undefined);
    expect(await api.exportConfig()).toEqual({ status: "saved", path: "C:\\x.json", count: 3 });
    const rep = await api.importJson('{"v":1}');
    expect(rep).toEqual({ accepted: 2, skippedCount: 1, skipped: ["x (lạ)"] });
    await api.resetSection("hotkeys");
    await api.resetAll();
    expect((await api.sections()).map((s) => s.id)).toEqual(["general"]);
    expect(t.calls.map((c) => c[0])).toEqual(["export", "import", "resetSection", "resetAll", "sections"]);
    expect(t.calls[1]![1]).toEqual([{ text: '{"v":1}' }]);
    expect(t.calls[2]![1]).toEqual(["hotkeys"]);
    expect(t.calls[3]![1]).toEqual([true]);
  });
  it("không có cầu nối cfg → CfgUnsupported, available() = false", async () => {
    const api = createCfgApi(() => null);
    expect(api.available()).toBe(false);
    await expect(api.resetAll()).rejects.toBeInstanceOf(CfgUnsupported);
    await expect(api.exportConfig()).rejects.toBeInstanceOf(CfgUnsupported);
  });
  it("xuất phải là chuỗi; nhập kiểm sơ bộ trước khi gửi (không gửi tệp hỏng/quá lớn)", async () => {
    const t = fake({ export: () => ({ not: "string" }), import: () => ({}) });
    const api = createCfgApi(() => t);
    await expect(api.exportConfig()).rejects.toThrow();
    await expect(api.importJson("không phải json")).rejects.toThrow("bad-json");
    await expect(api.importJson("[1,2]")).rejects.toThrow("bad-json");
    await expect(api.importJson(`{"a":"${"x".repeat(1024 * 1024)}"}`)).rejects.toThrow("too-big");
    expect(t.calls.filter((c) => c[0] === "import")).toHaveLength(0);
  });
  it("windowCfgTransport nhận window.island.cfg và bỏ qua khi thiếu", () => {
    expect(windowCfgTransport({ island: {} })).toBeNull();
    expect(windowCfgTransport({})).toBeNull();
    const cfg = { invoke: async () => 1 };
    expect(windowCfgTransport({ island: { cfg } })).toBe(cfg);
  });
});

describe("báo cáo nhập và kiểm tra tệp", () => {
  it("chịu được các dạng báo cáo: số, mảng, rỗng", () => {
    expect(normalizeImportReport({ accepted: 5, skipped: 2 })).toEqual({ accepted: 5, skippedCount: 2, skipped: [] });
    expect(normalizeImportReport({ applied: ["a"], rejected: ["b", "c"] })).toEqual({ accepted: 1, skippedCount: 2, skipped: ["b", "c"] });
    expect(normalizeImportReport(null)).toEqual({ accepted: 0, skippedCount: 0, skipped: [] });
    expect(normalizeImportReport({ accepted: -3, skipped: Number.NaN })).toEqual({ accepted: 0, skippedCount: 0, skipped: [] });
  });
  it("checkImportText: BOM được chấp nhận, mảng/chuỗi trần bị từ chối", () => {
    expect(checkImportText("\uFEFF{\"a\":1}").ok).toBe(true);
    expect(checkImportText("123").ok).toBe(false);
    expect(checkImportText("null").ok).toBe(false);
  });
  it("tên tệp xuất theo ngày", () => { expect(exportFileName(new Date(2026, 0, 5))).toBe("agent-island-config-20260105.json"); });
});

describe("downloadText (Blob, không đường dẫn)", () => {
  it("tạo Blob JSON, đặt tên tệp, bấm thẻ <a> và thu hồi URL", async () => {
    const a = { href: "", download: "", click: vi.fn() };
    const revoked: string[] = [];
    let blob: Blob | undefined;
    downloadText("c.json", '{"x":1}', { createObjectURL: (b) => { blob = b; return "blob:abc"; }, revokeObjectURL: (u) => revoked.push(u), createAnchor: () => a });
    expect(a.href).toBe("blob:abc");
    expect(a.download).toBe("c.json");
    expect(a.click).toHaveBeenCalledOnce();
    expect(blob?.type).toBe("application/json");
    expect(await blob!.text()).toBe('{"x":1}');
    await new Promise((r) => setTimeout(r, 5));
    expect(revoked).toEqual(["blob:abc"]);
  });
});

describe("đặt lại toàn bộ: phải qua hộp thoại xác nhận", () => {
  const idle: ResetFlow = { phase: "idle" };
  it("mở hộp thoại không tự đặt lại; chỉ xác nhận mới chạy", async () => {
    const resetAll = vi.fn(async () => undefined);
    let s = resetFlowReducer(idle, { type: "open" });
    expect(s.phase).toBe("confirming");
    expect(resetAll).not.toHaveBeenCalled();
    // bỏ qua bước mở hộp thoại: confirm ở idle không có hiệu lực
    const skipped = await runResetAll(idle, { resetAll });
    expect(skipped.phase).toBe("idle");
    expect(resetAll).not.toHaveBeenCalled();
    s = await runResetAll(s, { resetAll });
    expect(s.phase).toBe("done");
    expect(resetAll).toHaveBeenCalledOnce();
  });
  it("hủy đưa về idle; lỗi hiện thông điệp; không bấm đúp khi đang chạy", async () => {
    expect(resetFlowReducer({ phase: "confirming" }, { type: "cancel" }).phase).toBe("idle");
    expect(resetFlowReducer({ phase: "running" }, { type: "cancel" }).phase).toBe("running");
    expect(resetFlowReducer({ phase: "running" }, { type: "open" }).phase).toBe("running");
    const s = await runResetAll({ phase: "confirming" }, { resetAll: async () => { throw new Error("hỏng"); } });
    expect(s).toEqual({ phase: "error", message: "hỏng" });
    const u = await runResetAll({ phase: "confirming" }, createCfgApi(() => null));
    expect(u).toEqual({ phase: "error", message: "unsupported" });
  });
});

describe("cfgErrKind", () => {
  it("phân loại lỗi để chọn câu thông báo", async () => {
    const { cfgErrKind } = await import("../../src/renderer/settings-cfg");
    expect(cfgErrKind(new CfgUnsupported()).kind).toBe("unsupported");
    expect(cfgErrKind(new Error("bad-json")).kind).toBe("bad-json");
    expect(cfgErrKind(new Error("too-big")).kind).toBe("too-big");
    expect(cfgErrKind(new Error("Error invoking remote method 'cfg:export': Error: No handler registered for 'cfg:export'")).kind).toBe("unsupported");
    expect(cfgErrKind(new Error("boom"))).toEqual({ kind: "other", message: "boom" });
    expect(cfgErrKind("chuỗi").kind).toBe("other");
  });
});
