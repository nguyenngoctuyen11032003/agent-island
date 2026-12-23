/**
 * Kiểm tra đầu vào CHẶT của một lời gọi công cụ → CuAction. THUẦN. Mọi thứ từ model là không tin cậy:
 * từ chối trường lạ, kiểu sai, số không nguyên/âm/vượt biên, chuỗi quá dài, ký tự điều khiển. Thông báo lỗi bằng tiếng Anh, cụ thể để model tự sửa.
 *
 * Công cụ `computer` khớp công cụ computer-use của Anthropic (computer_20251124): `action` + `coordinate` [x,y], `start_coordinate`, `text`,
 * `scroll_direction`, `scroll_amount`, `duration` (giây), `region` [x1,y1,x2,y2]. Toạ độ là pixel của ẢNH CHỤP gần nhất.
 */
import { parseStrokes } from "./draw";
import { isModifier, parseKeyCombo, parseKeySequence } from "./keys";
import { COMPUTER_ACTIONS, CU_TOOL_NAMES, LIMITS, type ComputerActionName, type CuAction, type CuToolName, type MouseButton, type UiTarget } from "./types";
import { hasHiddenChars } from "./untrusted";

export type ParseResult = { ok: true; action: CuAction } | { ok: false; message: string };
const bad = (message: string): ParseResult => ({ ok: false, message });

const isPlain = (v: unknown): v is Record<string, unknown> => {
  if (!v || typeof v !== "object" || Array.isArray(v)) return false;
  const p = Object.getPrototypeOf(v);
  return p === Object.prototype || p === null;
};

function check(args: Record<string, unknown>, allowed: readonly string[], required: readonly string[]): string | null {
  for (const k of Object.keys(args)) if (!allowed.includes(k)) return `unknown field "${k.slice(0, 30)}" (this call accepts: ${allowed.join(", ")})`;
  for (const k of required) if (args[k] === undefined) return `missing field "${k}"`;
  return null;
}
function int(v: unknown, name: string, lo: number, hi: number): number | string {
  if (typeof v !== "number" || !Number.isFinite(v)) return `${name} must be a number`;
  if (!Number.isInteger(v)) return `${name} must be an integer`;
  if (v < lo || v > hi) return `${name} must be between ${lo} and ${hi}`;
  return v;
}
function text(v: unknown, name: string, min: number, max: number): string | { err: string } {
  if (typeof v !== "string") return { err: `${name} must be a string` };
  if (v.length < min) return { err: `${name} must not be empty` };
  if (v.length > max) return { err: `${name} is too long (max ${max} characters)` };
  if (v.includes("\0")) return { err: `${name} must not contain NUL characters` };
  return v;
}

export function isToolName(v: unknown): v is CuToolName {
  return typeof v === "string" && (CU_TOOL_NAMES as readonly string[]).includes(v);
}
export const isComputerAction = (v: unknown): v is ComputerActionName => typeof v === "string" && (COMPUTER_ACTIONS as readonly string[]).includes(v);

/** `[x, y]` số nguyên không âm. */
function point(v: unknown, name: string): { x: number; y: number } | string {
  if (!Array.isArray(v) || v.length !== 2) return `${name} must be an array [x, y] of two integers`;
  const x = int(v[0], `${name}[0]`, 0, LIMITS.maxCoord); if (typeof x !== "number") return x;
  const y = int(v[1], `${name}[1]`, 0, LIMITS.maxCoord); if (typeof y !== "number") return y;
  return { x, y };
}

/** Phím bổ trợ giữ trong lúc nhấp/cuộn/kéo: `text` = "shift" | "ctrl" | "ctrl+shift"… */
function modifiers(v: unknown): string[] | string {
  if (v === undefined) return [];
  const t = text(v, "text", 1, 64); if (typeof t !== "string") return t.err;
  const r = parseKeyCombo(t);
  if (!r.ok) return r.message;
  if (!r.keys.every(isModifier)) return 'for mouse actions "text" holds modifier keys only (shift, ctrl, alt, super), e.g. "shift" or "ctrl+shift"';
  return r.keys;
}

const FIELDS = {
  none: ["action"], display: ["action", "display"], coord: ["action", "coordinate"], click: ["action", "coordinate", "text"],
  drag: ["action", "coordinate", "start_coordinate", "text"], scroll: ["action", "coordinate", "scroll_direction", "scroll_amount", "text"],
  text: ["action", "text"], hold: ["action", "text", "duration"], wait: ["action", "duration"], zoom: ["action", "region"],
} as const;

export function parseComputer(args: Record<string, unknown>): ParseResult {
  const act = args.action;
  if (!isComputerAction(act)) return bad(`action must be one of: ${COMPUTER_ACTIONS.join(", ")}`);
  const opt = (name: string): { x: number; y: number } | null | string => (args[name] === undefined ? null : point(args[name], name));
  switch (act) {
    case "screenshot": {
      const e = check(args, FIELDS.display, []); if (e) return bad(e);
      let display = 0;
      if (args.display !== undefined) { const d = int(args.display, "display", 0, 7); if (typeof d !== "number") return bad(d); display = d; }
      return { ok: true, action: { type: "screenshot", display } };
    }
    case "cursor_position": { const e = check(args, FIELDS.none, []); return e ? bad(e) : { ok: true, action: { type: "cursor_position" } }; }
    case "mouse_move": {
      const e = check(args, FIELDS.coord, ["coordinate"]); if (e) return bad(e);
      const p = point(args.coordinate, "coordinate"); if (typeof p === "string") return bad(p);
      return { ok: true, action: { type: "move", ...p } };
    }
    case "left_click": case "right_click": case "middle_click": case "double_click": case "triple_click": {
      const e = check(args, FIELDS.click, []); if (e) return bad(e);
      const p = opt("coordinate"); if (typeof p === "string") return bad(p);
      const mods = modifiers(args.text); if (typeof mods === "string") return bad(mods);
      const button: MouseButton = act === "right_click" ? "right" : act === "middle_click" ? "middle" : "left";
      const count = act === "double_click" ? 2 : act === "triple_click" ? 3 : 1;
      return { ok: true, action: { type: "click", x: p?.x ?? null, y: p?.y ?? null, button, count, mods } };
    }
    case "left_mouse_down": case "left_mouse_up": {
      const e = check(args, FIELDS.coord, []); if (e) return bad(e);
      const p = opt("coordinate"); if (typeof p === "string") return bad(p);
      return { ok: true, action: { type: "mouse_button", down: act === "left_mouse_down", x: p?.x ?? null, y: p?.y ?? null } };
    }
    case "left_click_drag": {
      const e = check(args, FIELDS.drag, ["coordinate"]); if (e) return bad(e);
      const to = point(args.coordinate, "coordinate"); if (typeof to === "string") return bad(to);
      const from = opt("start_coordinate"); if (typeof from === "string") return bad(from);
      const mods = modifiers(args.text); if (typeof mods === "string") return bad(mods);
      return { ok: true, action: { type: "drag", fromX: from?.x ?? null, fromY: from?.y ?? null, toX: to.x, toY: to.y, mods } };
    }
    case "scroll": {
      const e = check(args, FIELDS.scroll, ["scroll_direction"]); if (e) return bad(e);
      const dir = args.scroll_direction;
      if (dir !== "up" && dir !== "down" && dir !== "left" && dir !== "right") return bad('scroll_direction must be "up", "down", "left" or "right"');
      let amount = 3;
      if (args.scroll_amount !== undefined) { const a = int(args.scroll_amount, "scroll_amount", 1, LIMITS.maxScroll); if (typeof a !== "number") return bad(a); amount = a; }
      const p = opt("coordinate"); if (typeof p === "string") return bad(p);
      const mods = modifiers(args.text); if (typeof mods === "string") return bad(mods);
      const dx = dir === "left" ? -amount : dir === "right" ? amount : 0;
      const dy = dir === "up" ? -amount : dir === "down" ? amount : 0;
      return { ok: true, action: { type: "scroll", x: p?.x ?? null, y: p?.y ?? null, dx, dy, mods } };
    }
    case "type": {
      const e = check(args, FIELDS.text, ["text"]); if (e) return bad(e);
      const t = text(args.text, "text", 1, LIMITS.maxText); if (typeof t !== "string") return bad(t.err);
      return { ok: true, action: { type: "type_text", text: t } };
    }
    case "key": {
      const e = check(args, FIELDS.text, ["text"]); if (e) return bad(e);
      const k = parseKeySequence(args.text); if (!k.ok) return bad(k.message);
      return { ok: true, action: { type: "key", keys: k.combos[0]!, then: k.combos.slice(1) } };
    }
    case "hold_key": {
      const e = check(args, FIELDS.hold, ["text", "duration"]); if (e) return bad(e);
      const k = parseKeyCombo(args.text); if (!k.ok) return bad(k.message);
      const d = args.duration;
      if (typeof d !== "number" || !Number.isFinite(d) || d < 0) return bad("duration must be a number of seconds (0 to 10)");
      if (d > LIMITS.maxHoldMs / 1000) return bad(`duration is at most ${LIMITS.maxHoldMs / 1000} seconds`);
      return { ok: true, action: { type: "hold_key", keys: k.keys, ms: Math.round(d * 1000) } };
    }
    case "wait": {
      const e = check(args, FIELDS.wait, ["duration"]); if (e) return bad(e);
      const d = args.duration;
      if (typeof d !== "number" || !Number.isFinite(d) || d < 0) return bad("duration must be a number of seconds (0 to 10)");
      if (d > LIMITS.maxWaitMs / 1000) return bad(`duration is at most ${LIMITS.maxWaitMs / 1000} seconds; call wait again if you need longer`);
      return { ok: true, action: { type: "wait", ms: Math.round(d * 1000) } };
    }
    case "zoom": {
      const e = check(args, FIELDS.zoom, ["region"]); if (e) return bad(e);
      const r = args.region;
      if (!Array.isArray(r) || r.length !== 4) return bad("region must be an array [x1, y1, x2, y2] of four integers (screenshot pixels, x2 > x1, y2 > y1)");
      const n: number[] = [];
      for (let i = 0; i < 4; i++) { const v = int(r[i], `region[${i}]`, 0, LIMITS.maxCoord); if (typeof v !== "number") return bad(v); n.push(v); }
      if (n[2]! <= n[0]! || n[3]! <= n[1]!) return bad("region must satisfy x2 > x1 and y2 > y1");
      return { ok: true, action: { type: "zoom", x1: n[0]!, y1: n[1]!, x2: n[2]!, y2: n[3]! } };
    }
  }
}

const ROLE_RE = /^[a-z][a-z ]{0,29}$/;

/** Đích UIA: `n` (số `#n` của ui_elements) HOẶC `name` (+ `role`, `window_id`). `required`: bắt buộc có đích. */
function uiTarget(args: Record<string, unknown>, required: boolean): UiTarget | null | string {
  const hasN = args.n !== undefined, hasName = args.name !== undefined;
  if (hasN && hasName) return 'give EITHER "n" (the #n from ui_elements) OR "name" (with optional "role"), not both';
  if (!hasN && !hasName) {
    if (args.role !== undefined || args.window_id !== undefined) return 'give "n" or "name" to say which control you mean';
    return required ? 'say which control: "n" (the #n from the latest ui_elements) or "name" (with optional "role")' : null;
  }
  if (hasN) {
    if (args.role !== undefined || args.window_id !== undefined) return '"role" and "window_id" go with "name"; "n" already refers to the latest ui_elements list';
    const n = int(args.n, "n", 1, 500); if (typeof n !== "number") return n;
    return { n };
  }
  const t = text(args.name, "name", 1, LIMITS.maxQuery); if (typeof t !== "string") return t.err;
  if (hasHiddenChars(t)) return "name must be plain text";
  let role: string | null = null;
  if (args.role !== undefined) {
    const r = text(args.role, "role", 1, 30); if (typeof r !== "string") return r.err;
    role = r.trim().toLowerCase();
    if (!ROLE_RE.test(role)) return 'role must be a control type such as "button", "edit", "checkbox", "menuitem", "tabitem", "listitem", "hyperlink", "combobox"';
  }
  let windowId: number | null = null;
  if (args.window_id !== undefined) { const i = int(args.window_id, "window_id", 1, Number.MAX_SAFE_INTEGER); if (typeof i !== "number") return i; windowId = i; }
  return { name: t.trim(), role, windowId };
}

function parseDraw(args: Record<string, unknown>, allowed: readonly string[]): ParseResult {
  const e = check(args, allowed, ["strokes"]); if (e) return bad(e);
  const s = parseStrokes(args.strokes);
  return typeof s === "string" ? bad(s) : { ok: true, action: { type: "draw", strokes: s } };
}

/** tool + args (đúng dạng của MCP server) → CuAction. */
export function parseToolCall(tool: unknown, rawArgs: unknown): ParseResult {
  if (!isToolName(tool)) return bad(`unknown tool (use one of: ${CU_TOOL_NAMES.join(", ")})`);
  const args = rawArgs === undefined || rawArgs === null ? {} : rawArgs;
  if (!isPlain(args)) return bad("arguments must be an object");
  switch (tool) {
    case "computer": return parseComputer(args);
    case "open_app": {
      const e = check(args, ["name", "new_window"], ["name"]); if (e) return bad(e);
      if (args.new_window !== undefined && typeof args.new_window !== "boolean") return bad("new_window must be true or false");
      const t = text(args.name, "name", 1, LIMITS.maxAppName); if (typeof t !== "string") return bad(t.err);
      if (hasHiddenChars(t) || /[\r\n\t]/.test(t)) return bad("name must be a plain application name");
      const name = t.trim();
      if (!name) return bad("name must not be empty");
      return { ok: true, action: { type: "open_app", name, ...(args.new_window === true ? { newWindow: true as const } : {}) } };
    }
    case "list_windows": {
      const e = check(args, [], []); if (e) return bad(e);
      return { ok: true, action: { type: "list_windows" } };
    }
    case "ui_elements": {
      const e = check(args, ["query", "max", "window_id"], []); if (e) return bad(e);
      let query: string | null = null;
      if (args.query !== undefined) {
        const t = text(args.query, "query", 1, LIMITS.maxQuery); if (typeof t !== "string") return bad(t.err);
        if (hasHiddenChars(t)) return bad("query must be plain text");
        query = t.trim() || null;
      }
      let max: number = LIMITS.uiDefaultMax;
      if (args.max !== undefined) { const m = int(args.max, "max", 1, LIMITS.uiMaxMax); if (typeof m !== "number") return bad(m); max = m; }
      let windowId: number | null = null;
      if (args.window_id !== undefined) { const i = int(args.window_id, "window_id", 1, Number.MAX_SAFE_INTEGER); if (typeof i !== "number") return bad(i); windowId = i; }
      return { ok: true, action: { type: "ui_elements", query, max, windowId } };
    }
    case "draw": return parseDraw(args, ["strokes"]);
    case "batch": {
      const e = check(args, ["actions"], ["actions"]); if (e) return bad(e);
      const list = args.actions;
      if (!Array.isArray(list) || list.length < 1) return bad("actions must be a non-empty array of computer actions");
      if (list.length > LIMITS.maxBatch) return bad(`actions has ${list.length} items; at most ${LIMITS.maxBatch} per batch (split it)`);
      const steps: CuAction[] = [];
      for (let i = 0; i < list.length; i++) {
        const it = list[i];
        if (!isPlain(it)) return bad(`actions[${i}] must be an object like {"action":"left_click","coordinate":[x,y]}`);
        if (it.action === "screenshot" || it.action === "zoom") return bad(`actions[${i}]: a batch already returns a screenshot of the final state; call ${String(it.action)} on its own`);
        const r = it.action === "draw" ? parseDraw(it, ["action", "strokes"]) : parseComputer(it);
        if (!r.ok) return bad(`actions[${i}]: ${r.message}`);
        steps.push(r.action);
      }
      return { ok: true, action: { type: "batch", steps } };
    }
    case "clipboard": {
      const e = check(args, ["action", "text"], ["action"]); if (e) return bad(e);
      if (args.action === "get") { if (args.text !== undefined) return bad('"text" is only for action "set"'); return { ok: true, action: { type: "clipboard", op: "get", text: null } }; }
      if (args.action !== "set") return bad('action must be "get" or "set"');
      if (args.text === undefined) return bad('missing field "text" (the text to put on the clipboard)');
      const t = text(args.text, "text", 1, LIMITS.maxClipText); if (typeof t !== "string") return bad(t.err);
      return { ok: true, action: { type: "clipboard", op: "set", text: t } };
    }
    case "wait_for": {
      const e = check(args, ["window_title", "element", "role", "gone", "timeout"], []); if (e) return bad(e);
      if (args.window_title === undefined && args.element === undefined) return bad('give "window_title" (part of a window title) or "element" (part of a control name)');
      if (args.window_title !== undefined && args.element !== undefined) return bad('give EITHER "window_title" OR "element", not both');
      let title: string | null = null, element: string | null = null, role: string | null = null;
      if (args.window_title !== undefined) { const t = text(args.window_title, "window_title", 1, 200); if (typeof t !== "string") return bad(t.err); if (hasHiddenChars(t)) return bad("window_title must be plain text"); title = t.trim(); if (!title) return bad("window_title must not be empty"); }
      if (args.element !== undefined) { const t = text(args.element, "element", 1, LIMITS.maxQuery); if (typeof t !== "string") return bad(t.err); if (hasHiddenChars(t)) return bad("element must be plain text"); element = t.trim(); if (!element) return bad("element must not be empty"); }
      if (args.role !== undefined) {
        if (element === null) return bad('"role" goes with "element"');
        const r = text(args.role, "role", 1, 30); if (typeof r !== "string") return bad(r.err);
        role = r.trim().toLowerCase(); if (!ROLE_RE.test(role)) return bad("role must be a control type such as button, edit, checkbox, menuitem, tabitem");
      }
      if (args.gone !== undefined && typeof args.gone !== "boolean") return bad("gone must be true or false");
      let timeoutMs = 10_000;
      if (args.timeout !== undefined) {
        const d = args.timeout;
        if (typeof d !== "number" || !Number.isFinite(d) || d <= 0) return bad(`timeout must be a number of seconds (1 to ${LIMITS.waitForMaxMs / 1000})`);
        if (d > LIMITS.waitForMaxMs / 1000) return bad(`timeout is at most ${LIMITS.waitForMaxMs / 1000} seconds; call wait_for again if you need longer`);
        timeoutMs = Math.max(1000, Math.round(d * 1000));
      }
      return { ok: true, action: { type: "wait_for", title, element, role, gone: args.gone === true, timeoutMs } };
    }
    case "ui_invoke": {
      const e = check(args, ["n", "name", "role", "window_id"], []); if (e) return bad(e);
      const t = uiTarget(args, true); if (typeof t === "string") return bad(t); if (!t) return bad("missing target");
      return { ok: true, action: { type: "ui_invoke", target: t } };
    }
    case "ui_set_value": {
      const e = check(args, ["n", "name", "role", "window_id", "value"], ["value"]); if (e) return bad(e);
      const t = uiTarget(args, true); if (typeof t === "string") return bad(t); if (!t) return bad("missing target");
      const v = text(args.value, "value", 0, LIMITS.maxClipText); if (typeof v !== "string") return bad(v.err);
      return { ok: true, action: { type: "ui_set_value", target: t, value: v } };
    }
    case "read_text": {
      const e = check(args, ["n", "name", "role", "window_id", "max_chars"], []); if (e) return bad(e);
      const t = uiTarget(args, false); if (typeof t === "string") return bad(t);
      let maxChars: number = LIMITS.readTextDefault;
      if (args.max_chars !== undefined) { const m = int(args.max_chars, "max_chars", 1, LIMITS.readTextMax); if (typeof m !== "number") return bad(m); maxChars = m; }
      return { ok: true, action: { type: "read_text", target: t, maxChars } };
    }
    case "focus_window": {
      const e = check(args, ["id", "title"], []); if (e) return bad(e);
      if ((args.id === undefined) === (args.title === undefined)) return bad("give exactly one of id or title");
      if (args.id !== undefined) { const i = int(args.id, "id", 1, Number.MAX_SAFE_INTEGER); if (typeof i !== "number") return bad(i); return { ok: true, action: { type: "focus_window", id: i, title: null } }; }
      const t = text(args.title, "title", 1, 200); if (typeof t !== "string") return bad(t.err);
      if (hasHiddenChars(t)) return bad("title must be plain text");
      return { ok: true, action: { type: "focus_window", id: null, title: t.trim() } };
    }
  }
}
