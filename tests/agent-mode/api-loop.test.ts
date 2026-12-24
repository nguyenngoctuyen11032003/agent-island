import { describe, expect, it, vi } from "vitest";
import type { AgentWire } from "../../src/core/agent-mode-parse";
import { BETA_20251124, estCostUsd, mapAction, runApiLoop, toolKindFor, trimOldImages } from "../../src/main/providers/agent/api-loop";
import type { CuActionResult, CuLink } from "../../src/main/providers/agent/cu-link";
import type { ApiRunOpts } from "../../src/main/providers/agent/service";

const shot = (n = 1): CuActionResult => ({ ok: true, text: "Captured", image: { data: `IMG${n}`, mimeType: "image/png", width: 1280, height: 720 } });
const resp = (content: unknown[], usage = { input_tokens: 100, output_tokens: 20 }, stop_reason = "tool_use") => new Response(JSON.stringify({ content, usage, stop_reason }), { status: 200, headers: { "content-type": "application/json" } });
const use = (id: string, name: string, input: Record<string, unknown>, toolset = false) => ({ type: "tool_use", id, name, input, ...(toolset ? { toolset_name: "computer" } : {}) });

function setup(over: Partial<ApiRunOpts> = {}, execImpl?: CuLink["exec"]) {
  const wires: AgentWire[] = [];
  const calls: Array<{ tool: string; args: Record<string, unknown> }> = [];
  const ac = new AbortController();
  const cu: CuLink = { available: () => true, active: () => true, start: async () => ({ ok: true }), startForUser: async () => ({ ok: true }), mcp: () => null, exec: execImpl ?? ((tool, args) => { calls.push({ tool, args }); return Promise.resolve(shot(calls.length)); }) };
  const o: ApiRunOpts = { key: "sk-ant-test-key-0000000000", task: "vẽ ngôi nhà", system: "sys", model: "claude-opus-5-5", signal: ac.signal, maxSteps: 50, maxScreenshots: 50, maxTokens: 400_000, maxCostUsd: 3, emit: (w) => wires.push(w), cu, ...over };
  return { o, wires, calls, ac };
}
const sleep = async () => undefined;

describe("chọn phiên bản công cụ theo tài liệu chính thức", () => {
  it("5.5 + Fable 5.2 → toolset (không beta); Opus 5/Sonnet 5/4.x → computer_20251124 + beta; lạ → null", () => {
    for (const m of ["claude-opus-5-5", "claude-sonnet-5-5", "claude-haiku-5-5", "claude-fable-5-2", "claude-mythos-5-2", "claude-opus-5-5-20260101"]) expect(toolKindFor(m), m).toBe("toolset");
    for (const m of ["claude-opus-5", "claude-sonnet-5", "claude-fable-5-1", "claude-opus-4-8", "claude-opus-4-7", "claude-sonnet-4-6", "claude-opus-4-5"]) expect(toolKindFor(m), m).toBe("legacy");
    for (const m of ["gpt-5", "claude-haiku-4-5", "claude-3-opus", "", "claude-opus-5-5; drop"]) expect(toolKindFor(m), m).toBeNull();
  });
});

describe("ánh xạ hành động → người gác h-cu", () => {
  it("hợp đồng h-cu: công cụ `computer` nhận nguyên trường của computer_20251124, thêm `action`", () => {
    expect(mapAction("left_click", { coordinate: [10, 20] })).toEqual({ tool: "computer", args: { action: "left_click", coordinate: [10, 20] } });
    expect(mapAction("left_click_drag", { start_coordinate: [1, 2], coordinate: [3, 4] })).toEqual({ tool: "computer", args: { action: "left_click_drag", start_coordinate: [1, 2], coordinate: [3, 4] } });
    expect(mapAction("type", { text: "xin chào" })).toEqual({ tool: "computer", args: { action: "type", text: "xin chào" } });
    expect(mapAction("scroll", { scroll_direction: "down", scroll_amount: 3, coordinate: [5, 6] })).toMatchObject({ tool: "computer", args: { action: "scroll", scroll_direction: "down" } });
    expect(mapAction("screenshot", {})).toEqual({ tool: "computer", args: { action: "screenshot" } });
    for (const a of ["zoom", "hold_key", "wait", "key", "triple_click", "cursor_position", "left_mouse_down"]) expect(mapAction(a, {})).toHaveProperty("tool", "computer");
  });
  it("hành động lạ ⇒ lỗi, không gọi người gác (kiểm tra trường do người gác h-cu làm)", () => {
    expect(mapAction("format_disk", {})).toHaveProperty("error");
    expect(mapAction("", {})).toHaveProperty("error");
    expect(mapAction("__proto__", {})).toHaveProperty("error");
  });
});

describe("vòng lặp API (HTTP giả)", () => {
  it("toolset: không header beta, định nghĩa không có name/display_*, tool_result lặp toolset_name; chạy qua người gác; kết thúc có ước lượng token", async () => {
    const { o, wires, calls } = setup();
    const bodies: Array<{ headers: Record<string, string>; body: Record<string, unknown> }> = [];
    const queue = [
      () => resp([{ type: "text", text: "Mở Paint." }, use("u1", "left_click", { coordinate: [100, 200] }, true)]),
      () => resp([{ type: "text", text: "Đã xong." }], { input_tokens: 150, output_tokens: 30 }, "end_turn"),
    ];
    const f = vi.fn(async (_u: unknown, init?: RequestInit) => { bodies.push({ headers: init!.headers as Record<string, string>, body: JSON.parse(String(init!.body)) }); return queue.shift()!(); }) as unknown as typeof fetch;
    await runApiLoop(o, { fetch: f, sleep });
    expect(bodies).toHaveLength(2);
    expect(bodies[0]!.headers["anthropic-beta"]).toBeUndefined();
    expect(bodies[0]!.headers["x-api-key"]).toBe("sk-ant-test-key-0000000000");
    const tools = bodies[0]!.body.tools as Array<Record<string, unknown>>;
    expect(tools[0]).toEqual({ type: "computer_toolset_20260801", configs: { zoom: { enabled: false } } });
    expect(tools.slice(1).map((t) => t.name)).toEqual(["open_app", "draw", "list_windows", "focus_window", "ui_elements", "clipboard", "wait_for", "ui_invoke", "ui_set_value", "read_text", "batch"]);
    expect(bodies[0]!.body.max_tokens).toBeGreaterThanOrEqual(8192);
    expect(calls.map((c) => c.tool)).toEqual(["computer", "computer"]);
    const second = (bodies[1]!.body.messages as Array<{ role: string; content: Array<Record<string, unknown>> }>).at(-1)!;
    expect(second.role).toBe("user");
    expect(second.content[0]).toMatchObject({ type: "tool_result", tool_use_id: "u1", toolset_name: "computer" });
    const end = wires.at(-1)!;
    expect(end).toMatchObject({ w: "turn_end", ok: true, text: "Đã xong.", tokens: 300 });
    expect((end as { costUsd: number }).costUsd).toBeCloseTo(estCostUsd(250, 50), 6);
    expect(wires.filter((w) => w.w === "tool")).toHaveLength(2); // ảnh đầu + click
  });

  it("legacy: header beta đúng, name=computer, kích thước hiển thị lấy từ ảnh thật, hành động theo input.action", async () => {
    const { o, calls } = setup({ model: "claude-opus-5" });
    const seen: Array<{ headers: Record<string, string>; body: Record<string, unknown> }> = [];
    const queue = [() => resp([use("u1", "computer", { action: "mouse_move", coordinate: [5, 6] })]), () => resp([{ type: "text", text: "ok" }], undefined, "end_turn")];
    const f = vi.fn(async (_u: unknown, init?: RequestInit) => { seen.push({ headers: init!.headers as Record<string, string>, body: JSON.parse(String(init!.body)) }); return queue.shift()!(); }) as unknown as typeof fetch;
    await runApiLoop(o, { fetch: f, sleep });
    expect(seen[0]!.headers["anthropic-beta"]).toBe(BETA_20251124);
    expect((seen[0]!.body.tools as Array<Record<string, unknown>>)[0]).toEqual({ type: "computer_20251124", name: "computer", display_width_px: 1280, display_height_px: 720, display_number: 1 });
    expect(calls[1]).toEqual({ tool: "computer", args: { action: "mouse_move", coordinate: [5, 6] } });
    const tr = (seen[1]!.body.messages as Array<{ content: Array<Record<string, unknown>> }>).at(-1)!.content[0]!;
    expect(tr.toolset_name).toBeUndefined();
  });

  it("model không hỗ trợ ⇒ báo lỗi, KHÔNG gọi mạng, KHÔNG chụp màn hình", async () => {
    const { o, wires, calls } = setup({ model: "gpt-5" });
    const f = vi.fn() as unknown as typeof fetch;
    await runApiLoop(o, { fetch: f, sleep });
    expect(f).not.toHaveBeenCalled();
    expect(calls).toHaveLength(0);
    expect(wires.at(-1)).toMatchObject({ w: "turn_end", ok: false });
  });

  it("dừng ở lỗi hành động đầu tiên: các khối còn lại 'Not executed'", async () => {
    // Người gác h-cu từ chối hành động đầu tiên (tọa độ xấu) ⇒ khối thứ hai không được chạy.
    const calls: Array<{ tool: string; args: Record<string, unknown> }> = [];
    const { o } = setup({}, (tool, args) => { calls.push({ tool, args }); return Promise.resolve(args.action === "screenshot" ? shot(calls.length) : { ok: false, text: "invalid coordinate" }); });
    const bodies: Array<Record<string, unknown>> = [];
    const queue = [() => resp([use("a", "left_click", { coordinate: "xấu" }, true), use("b", "left_click", { coordinate: [1, 2] }, true)]), () => resp([{ type: "text", text: "thôi" }], undefined, "end_turn")];
    const f = vi.fn(async (_u: unknown, init?: RequestInit) => { bodies.push(JSON.parse(String(init!.body))); return queue.shift()!(); }) as unknown as typeof fetch;
    await runApiLoop(o, { fetch: f, sleep });
    expect(calls.map((c) => c.args.action)).toEqual(["screenshot", "left_click"]);
    const results = (bodies[1]!.messages as Array<{ content: Array<{ content: Array<{ text?: string }>; is_error?: boolean }> }>).at(-1)!.content;
    expect(results[0]!.is_error).toBe(true);
    expect(results[1]!.content[0]!.text).toMatch(/Not executed/);
  });

  it("trần token ⇒ dừng + báo, không gọi thêm", async () => {
    const { o, wires } = setup({ maxTokens: 500 });
    let n = 0;
    const f = vi.fn(async () => { n++; return resp([use("u", "screenshot", {}, true)], { input_tokens: 400, output_tokens: 200 }); }) as unknown as typeof fetch;
    await runApiLoop(o, { fetch: f, sleep });
    expect(n).toBe(1);
    expect(wires.at(-1)).toMatchObject({ w: "turn_end", ok: false });
    expect((wires.at(-1) as { text: string }).text).toMatch(/Token cap/);
  });

  it("trần chi phí ước lượng ⇒ dừng", async () => {
    const { o, wires } = setup({ maxCostUsd: 0.01 });
    let n = 0;
    const f = vi.fn(async () => { n++; return resp([use("u", "screenshot", {}, true)], { input_tokens: 10_000, output_tokens: 1000 }); }) as unknown as typeof fetch;
    await runApiLoop(o, { fetch: f, sleep });
    expect(n).toBe(1);
    expect((wires.at(-1) as { text: string }).text).toMatch(/cost cap/i);
  });

  it("lỗi mạng/429: thử lại ĐÚNG MỘT lần rồi báo; 401 không thử lại", async () => {
    const a = setup();
    const f429 = vi.fn(async () => new Response(JSON.stringify({ error: { message: "slow down" } }), { status: 429 })) as unknown as typeof fetch;
    await runApiLoop(a.o, { fetch: f429, sleep });
    expect(f429).toHaveBeenCalledTimes(2);
    expect(a.wires.at(-1)).toMatchObject({ w: "turn_end", ok: false, errorTag: "rate_limit", status: 429 });
    const b = setup();
    const f401 = vi.fn(async () => new Response(JSON.stringify({ error: { message: "invalid x-api-key" } }), { status: 401 })) as unknown as typeof fetch;
    await runApiLoop(b.o, { fetch: f401, sleep });
    expect(f401).toHaveBeenCalledTimes(1);
    expect(b.wires.at(-1)).toMatchObject({ ok: false, errorTag: "authentication_failed" });
    const c = setup();
    const fNet = vi.fn(async () => { throw new Error("ECONNRESET"); }) as unknown as typeof fetch;
    await runApiLoop(c.o, { fetch: fNet, sleep });
    expect(fNet).toHaveBeenCalledTimes(2);
  });

  it("hủy giữa chừng ⇒ dừng ngay, không gọi thêm hành động", async () => {
    const { o, ac, calls } = setup();
    const f = vi.fn(async () => { ac.abort(); return resp([use("u", "left_click", { coordinate: [1, 1] }, true)]); }) as unknown as typeof fetch;
    await runApiLoop(o, { fetch: f, sleep });
    expect(calls.map((c) => c.tool)).toEqual(["computer"]);
  });

  it("không có phiên điều khiển máy ⇒ báo, không gọi API", async () => {
    const { o, wires } = setup({}, () => null);
    const f = vi.fn() as unknown as typeof fetch;
    await runApiLoop(o, { fetch: f, sleep });
    expect(f).not.toHaveBeenCalled();
    expect(wires.at(-1)).toMatchObject({ w: "turn_end", ok: false });
  });
});

describe("thu nhỏ ngữ cảnh khi vòng lặp dài", () => {
  it("giữ 3 ảnh gần nhất, ảnh cũ thành chữ", () => {
    const img = (d: string) => ({ type: "image", source: { type: "base64", media_type: "image/png", data: d } });
    const msgs = [
      { role: "user" as const, content: [{ type: "text", text: "task" }, img("0")] },
      ...[1, 2, 3, 4, 5].flatMap((i) => [{ role: "assistant" as const, content: [{ type: "tool_use", id: `u${i}` }] }, { role: "user" as const, content: [{ type: "tool_result", tool_use_id: `u${i}`, content: [img(String(i))] }] }]),
    ];
    expect(trimOldImages(msgs, 3)).toBe(3);
    const json = JSON.stringify(msgs);
    expect(json).not.toContain('"data":"0"');
    expect(json).not.toContain('"data":"1"');
    expect(json).not.toContain('"data":"2"');
    expect(json).toContain('"data":"3"');
    expect(json).toContain('"data":"5"');
    expect(trimOldImages(msgs, 3)).toBe(0);
  });
});
