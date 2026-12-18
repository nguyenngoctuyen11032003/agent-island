// Khách CDP tối giản + HTTP loopback cho các kịch bản E2E (M11). Không phụ thuộc npm (WebSocket có sẵn từ Node 22).
//
// LƯU Ý ĐÃ BIẾT (đừng "sửa"):
//  - Dùng `http.request`, KHÔNG dùng `fetch` tới máy chủ hook: fetch của Node tự gắn Sec-Fetch-* nên máy chủ trả 403 (đúng thiết kế).
//  - `Browser.close` phải gọi KHÔNG await: Electron đóng kết nối ngay nên lời hứa không bao giờ được trả lời.
import { writeFileSync } from "node:fs";
import { request as httpRequest } from "node:http";

export const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

/** GET văn bản qua loopback (có hạn giờ). */
export function httpGet(port, path, timeoutMs = 5000) {
  return new Promise((res, rej) => {
    const r = httpRequest({ host: "127.0.0.1", port, path, method: "GET" }, (m) => { let b = ""; m.setEncoding("utf8"); m.on("data", (c) => (b += c)); m.on("end", () => res(b)); });
    r.on("error", rej);
    r.setTimeout(timeoutMs, () => r.destroy(new Error("hết giờ " + path)));
    r.end();
  });
}
export const getJson = async (port, path) => JSON.parse(await httpGet(port, path));

/**
 * Yêu cầu HTTP loopback tùy ý (đã mở thân/đầu đề). Trả { status, body, json, headers }; không ném khi mã lỗi HTTP.
 * `host` mặc định 127.0.0.1; tiêu đề `host` giả (DNS rebinding) đặt qua headers.
 */
export function httpCall({ port, path, method = "GET", headers = {}, body, raw, timeoutMs = 15000 }) {
  return new Promise((res, rej) => {
    const data = raw ?? (body === undefined ? undefined : JSON.stringify(body));
    const h = { ...(data !== undefined ? { "content-type": "application/json", "content-length": Buffer.byteLength(data) } : {}), ...headers };
    const q = httpRequest({ host: "127.0.0.1", port, path, method, headers: h }, (r) => {
      let b = ""; r.setEncoding("utf8"); r.on("data", (c) => (b += c));
      r.on("end", () => { let json; try { json = JSON.parse(b); } catch { /* không phải JSON */ } res({ status: r.statusCode, body: b, json, headers: r.headers }); });
      r.on("error", rej);
    });
    q.on("error", rej);
    q.setTimeout(timeoutMs, () => q.destroy(new Error("hết giờ " + method + " " + path)));
    if (data !== undefined) q.write(data);
    q.end();
  });
}

/** Khách CDP trên một trang. */
export class Cdp {
  static async connect(wsUrl, { label = "" } = {}) {
    const c = new Cdp(wsUrl, label);
    await new Promise((res, rej) => { c.ws.onopen = res; c.ws.onerror = () => rej(new Error("Không nối được CDP: " + wsUrl)); });
    return c;
  }
  constructor(wsUrl, label = "") {
    this.label = label;
    this.ws = new WebSocket(wsUrl);
    this.id = 0;
    this.pending = new Map();
    this.listeners = new Map();
    /** Ngoại lệ JS chưa bắt trong trang (Runtime.exceptionThrown) — cổng "không có lỗi console". */
    this.exceptions = [];
    this.ws.onmessage = (ev) => {
      const m = JSON.parse(String(ev.data));
      if (m.id && this.pending.has(m.id)) {
        const { res, rej, method } = this.pending.get(m.id);
        this.pending.delete(m.id);
        if (m.error) rej(new Error(`${method}: ${m.error.message}`)); else res(m.result);
      } else if (m.method) {
        if (m.method === "Runtime.exceptionThrown") this.exceptions.push(`${this.label}:${JSON.stringify(m.params.exceptionDetails).slice(0, 240)}`);
        for (const f of this.listeners.get(m.method) ?? []) f(m.params);
      }
    };
  }
  send(method, params = {}, timeoutMs = 30_000) {
    const id = ++this.id;
    return new Promise((res, rej) => {
      this.pending.set(id, { res, rej, method });
      this.ws.send(JSON.stringify({ id, method, params }));
      setTimeout(() => { if (this.pending.delete(id)) rej(new Error(`${method}: quá hạn ${timeoutMs / 1000} s`)); }, timeoutMs);
    });
  }
  on(method, f) { (this.listeners.get(method) ?? this.listeners.set(method, []).get(method)).push(f); }
  /** Chạy biểu thức trong trang, trả giá trị JSON. `expr` là THÂN hàm async nếu dùng `return` (cùng quy ước các kịch bản M8–M10). */
  async eval(expression, { awaitPromise = true } = {}) {
    const r = await this.send("Runtime.evaluate", { expression, returnByValue: true, awaitPromise });
    if (r.exceptionDetails) throw new Error("Lỗi trong trang: " + (r.exceptionDetails.exception?.description ?? r.exceptionDetails.text).slice(0, 400));
    return r.result.value;
  }
  /** Chạy THÂN hàm async (viết `return …`). */
  body(code) { return this.eval(`(async()=>{ ${code} })()`); }
  async screenshot(file) { const sh = await this.send("Page.captureScreenshot", { format: "png" }); writeFileSync(file, Buffer.from(sh.data, "base64")); }
  close() { try { this.ws.close(); } catch { /* đã đóng */ } }
}

/** Đợi biểu thức trong trang đúng (thăm dò từ Node, có hạn giờ). */
export async function waitFor(c, expr, ms = 15_000, what = expr) {
  const t = Date.now();
  while (Date.now() - t < ms) { try { if (await c.eval(expr)) return true; } catch { /* trang chưa sẵn sàng */ } await sleep(100); }
  throw new Error(`Hết giờ đợi: ${what}`);
}

/** Thoát êm Electron qua CDP `Browser.close` — KHÔNG đợi phản hồi. */
export async function browserClose(cdpPort) {
  try {
    const v = await getJson(cdpPort, "/json/version");
    const ws = new WebSocket(v.webSocketDebuggerUrl);
    await new Promise((r) => { ws.onopen = () => { ws.send(JSON.stringify({ id: 1, method: "Browser.close" })); r(); }; ws.onerror = () => r(); setTimeout(r, 3000); });
  } catch { /* đã thoát */ }
}

// ---- Phím qua CDP (kiểm thử bàn phím) ----
const KEYS = {
  Tab: { key: "Tab", code: "Tab", windowsVirtualKeyCode: 9 },
  Enter: { key: "Enter", code: "Enter", windowsVirtualKeyCode: 13, text: "\r" },
  Space: { key: " ", code: "Space", windowsVirtualKeyCode: 32, text: " " },
  Escape: { key: "Escape", code: "Escape", windowsVirtualKeyCode: 27 },
  ArrowRight: { key: "ArrowRight", code: "ArrowRight", windowsVirtualKeyCode: 39 },
  ArrowLeft: { key: "ArrowLeft", code: "ArrowLeft", windowsVirtualKeyCode: 37 },
  ArrowDown: { key: "ArrowDown", code: "ArrowDown", windowsVirtualKeyCode: 40 },
  ArrowUp: { key: "ArrowUp", code: "ArrowUp", windowsVirtualKeyCode: 38 },
};
export async function pressKey(c, name, { shift = false } = {}) {
  const k = KEYS[name];
  if (!k) throw new Error("phím không hỗ trợ: " + name);
  const modifiers = shift ? 8 : 0;
  await c.send("Input.dispatchKeyEvent", { type: k.text ? "keyDown" : "rawKeyDown", modifiers, ...k });
  await c.send("Input.dispatchKeyEvent", { type: "keyUp", modifiers, key: k.key, code: k.code, windowsVirtualKeyCode: k.windowsVirtualKeyCode });
}
