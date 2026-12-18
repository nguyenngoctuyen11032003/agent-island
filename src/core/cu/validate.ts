/**
 * Kiểm tra đầu vào CHẶT của một lời gọi công cụ → CuAction. THUẦN. Mọi thứ từ model là không tin cậy:
 * từ chối trường lạ, kiểu sai, số không nguyên/âm/vượt biên, chuỗi quá dài, ký tự điều khiển. Thông báo lỗi bằng tiếng Anh (model đọc).
 */
import { parseKeyCombo } from "./keys";
import { CU_TOOL_NAMES, LIMITS, type CuAction, type CuToolName, type MouseButton } from "./types";
import { hasHiddenChars } from "./untrusted";

export type ParseResult = { ok: true; action: CuAction } | { ok: false; message: string };
const bad = (message: string): ParseResult => ({ ok: false, message });

const isPlain = (v: unknown): v is Record<string, unknown> => {
  if (!v || typeof v !== "object" || Array.isArray(v)) return false;
  const p = Object.getPrototypeOf(v);
  return p === Object.prototype || p === null;
};

function check(args: Record<string, unknown>, allowed: readonly string[], required: readonly string[]): string | null {
  for (const k of Object.keys(args)) if (!allowed.includes(k)) return `unknown field "${k.slice(0, 30)}"`;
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

/** tool + args (đúng dạng của MCP server) → CuAction. */
export function parseToolCall(tool: unknown, rawArgs: unknown): ParseResult {
  if (!isToolName(tool)) return bad("unknown tool");
  const args = rawArgs === undefined || rawArgs === null ? {} : rawArgs;
  if (!isPlain(args)) return bad("arguments must be an object");
  const C = LIMITS.maxCoord;
  const num = (name: string, lo = 0, hi = C): number | ParseResult => { const r = int(args[name], name, lo, hi); return typeof r === "number" ? r : bad(r); };
  const pair = (): { x: number; y: number } | ParseResult => {
    const x = num("x"); if (typeof x !== "number") return x;
    const y = num("y"); if (typeof y !== "number") return y;
    return { x, y };
  };
  const isErr = (r: unknown): r is ParseResult => !!r && typeof r === "object" && "ok" in (r as object);

  switch (tool) {
    case "screenshot": {
      const e = check(args, ["display"], []); if (e) return bad(e);
      let display = 0;
      if (args.display !== undefined) { const d = int(args.display, "display", 0, 7); if (typeof d !== "number") return bad(d); display = d; }
      return { ok: true, action: { type: "screenshot", display } };
    }
    case "move": case "double_click": case "right_click": {
      const e = check(args, ["x", "y"], ["x", "y"]); if (e) return bad(e);
      const p = pair(); if (isErr(p)) return p;
      if (tool === "move") return { ok: true, action: { type: "move", ...p } };
      return { ok: true, action: { type: "click", ...p, button: tool === "right_click" ? "right" : "left", double: tool === "double_click" } };
    }
    case "click": {
      const e = check(args, ["x", "y", "button"], ["x", "y"]); if (e) return bad(e);
      const p = pair(); if (isErr(p)) return p;
      let button: MouseButton = "left";
      if (args.button !== undefined) {
        if (args.button !== "left" && args.button !== "right" && args.button !== "middle") return bad('button must be "left", "right" or "middle"');
        button = args.button;
      }
      return { ok: true, action: { type: "click", ...p, button, double: false } };
    }
    case "drag": {
      const e = check(args, ["start_x", "start_y", "end_x", "end_y"], ["start_x", "start_y", "end_x", "end_y"]); if (e) return bad(e);
      const a = num("start_x"), b = num("start_y"), c = num("end_x"), d = num("end_y");
      for (const r of [a, b, c, d]) if (typeof r !== "number") return r;
      return { ok: true, action: { type: "drag", fromX: a as number, fromY: b as number, toX: c as number, toY: d as number } };
    }
    case "scroll": {
      const e = check(args, ["direction", "amount", "x", "y"], ["direction"]); if (e) return bad(e);
      const dir = args.direction;
      if (dir !== "up" && dir !== "down" && dir !== "left" && dir !== "right") return bad('direction must be "up", "down", "left" or "right"');
      let amount = 3;
      if (args.amount !== undefined) { const a = int(args.amount, "amount", 1, LIMITS.maxScroll); if (typeof a !== "number") return bad(a); amount = a; }
      if ((args.x === undefined) !== (args.y === undefined)) return bad("x and y must be given together");
      let x: number | null = null, y: number | null = null;
      if (args.x !== undefined) { const p = pair(); if (isErr(p)) return p; x = p.x; y = p.y; }
      const dx = dir === "left" ? -amount : dir === "right" ? amount : 0;
      const dy = dir === "up" ? -amount : dir === "down" ? amount : 0;
      return { ok: true, action: { type: "scroll", x, y, dx, dy } };
    }
    case "type_text": {
      const e = check(args, ["text"], ["text"]); if (e) return bad(e);
      const t = text(args.text, "text", 1, LIMITS.maxText); if (typeof t !== "string") return bad(t.err);
      return { ok: true, action: { type: "type_text", text: t } };
    }
    case "key": {
      const e = check(args, ["keys"], ["keys"]); if (e) return bad(e);
      const k = parseKeyCombo(args.keys); if (!k.ok) return bad(k.message);
      return { ok: true, action: { type: "key", keys: k.keys } };
    }
    case "open_app": {
      const e = check(args, ["name"], ["name"]); if (e) return bad(e);
      const t = text(args.name, "name", 1, LIMITS.maxAppName); if (typeof t !== "string") return bad(t.err);
      if (hasHiddenChars(t) || /[\r\n\t]/.test(t)) return bad("name must be a plain application name");
      const name = t.trim();
      if (!name) return bad("name must not be empty");
      return { ok: true, action: { type: "open_app", name } };
    }
    case "list_windows": {
      const e = check(args, [], []); if (e) return bad(e);
      return { ok: true, action: { type: "list_windows" } };
    }
    case "focus_window": {
      const e = check(args, ["id", "title"], []); if (e) return bad(e);
      if ((args.id === undefined) === (args.title === undefined)) return bad("give exactly one of id or title");
      if (args.id !== undefined) { const i = int(args.id, "id", 1, Number.MAX_SAFE_INTEGER); if (typeof i !== "number") return bad(i); return { ok: true, action: { type: "focus_window", id: i, title: null } }; }
      const t = text(args.title, "title", 1, 200); if (typeof t !== "string") return bad(t.err);
      if (hasHiddenChars(t)) return bad("title must be plain text");
      return { ok: true, action: { type: "focus_window", id: null, title: t.trim() } };
    }
    case "wait": {
      const e = check(args, ["ms"], ["ms"]); if (e) return bad(e);
      const ms = int(args.ms, "ms", 0, LIMITS.maxWaitMs); if (typeof ms !== "number") return bad(ms);
      return { ok: true, action: { type: "wait", ms } };
    }
  }
}
