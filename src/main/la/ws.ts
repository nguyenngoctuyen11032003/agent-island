/**
 * WebSocket máy chủ tự viết theo RFC 6455 (KHÔNG dùng thư viện `ws`) cho cổng Live Activity.
 *  - Chỉ khung VĂN BẢN (+ ping/pong/close). Khung nhị phân → đóng 1003. Client PHẢI mask (không mask → 1002).
 *  - Giới hạn: kích thước khung/thông điệp (maxMessageBytes), số khung phân mảnh, số kết nối, thời gian chờ xác thực.
 *  - Ping định kỳ CHỈ khi có kết nối (một timer dùng chung, tắt khi hết kết nối).
 * Lõi khung (`createWsConn`) độc lập với giao thức Live Activity; `createWsHub` ghép giao thức LaWsClientMsg/LaWsServerMsg.
 * Không bao giờ ghi nội dung thông điệp/token vào log.
 */
import { createHash } from "node:crypto";
import type { IncomingMessage } from "node:http";
import type { Socket } from "node:net";
import { looksLikeToken } from "../../core/la-token";
import { LA_API_VERSION, type LaError, type LaResult, type LaWsClientMsg, type LaWsServerMsg } from "../../core/m9-types";

export const WS_GUID = "258EAFA5-E914-47DA-95CA-C5AB0DC85B11";
export const WS_CLOSE = { normal: 1000, goingAway: 1001, protocol: 1002, unsupported: 1003, invalidData: 1007, policy: 1008, tooBig: 1009, internal: 1011 } as const;
export const WS_MAX_FRAGMENTS = 8;
export const WS_AUTH_TIMEOUT_MS = 5000;
export const WS_PING_INTERVAL_MS = 30_000;
const MAX_BAD_MESSAGES = 32;
const MAX_WRITE_BACKLOG = 1 << 20;

/** `Sec-WebSocket-Accept` = base64(SHA1(key + GUID)). */
export function wsAccept(key: string): string {
  return createHash("sha1").update(key + WS_GUID, "utf8").digest("base64");
}
/** Khóa hợp lệ: base64 của đúng 16 byte (22 ký tự + "=="). */
export function isValidWsKey(key: unknown): key is string {
  return typeof key === "string" && /^[A-Za-z0-9+/]{22}==$/.test(key);
}

/** Mã đóng hợp lệ để NHẬN từ client (RFC 6455 7.4). */
function validCloseCode(c: number): boolean {
  return (c >= 1000 && c <= 1003) || (c >= 1007 && c <= 1011) || (c >= 3000 && c <= 4999);
}

/** Dựng một khung KHÔNG mask (máy chủ → client). */
export function encodeFrame(opcode: number, payload: Buffer): Buffer {
  const n = payload.length;
  let head: Buffer;
  if (n < 126) { head = Buffer.alloc(2); head[1] = n; }
  else if (n < 65536) { head = Buffer.alloc(4); head[1] = 126; head.writeUInt16BE(n, 2); }
  else { head = Buffer.alloc(10); head[1] = 127; head.writeUInt32BE(0, 2); head.writeUInt32BE(n, 6); }
  head[0] = 0x80 | (opcode & 0x0f);
  return Buffer.concat([head, payload]);
}

// ───────────────────────── Kết nối: bộ phân tích khung ─────────────────────────
export interface WsConnOpts {
  socket: Socket;
  /** Kích thước tối đa của MỘT khung và của cả thông điệp ghép (byte). */
  maxMessageBytes: number;
  maxFragments?: number;
  onMessage(text: string): void;
  onClose(code: number): void;
}
export interface WsConn {
  send(text: string): boolean;
  ping(): void;
  /** Gửi khung close rồi đóng TCP sạch. */
  close(code: number, reason?: string): void;
  /** Hủy ngay. */
  terminate(): void;
  /** Đưa dữ liệu đã đọc trước (phần `head` của upgrade) vào bộ phân tích. */
  feed(chunk: Buffer): void;
  readonly closed: boolean;
  /** Có pong từ lần ping gần nhất chưa. */
  gotPong(): boolean;
  markPinged(): void;
}

export function createWsConn(o: WsConnOpts): WsConn {
  const { socket } = o;
  const maxFrags = o.maxFragments ?? WS_MAX_FRAGMENTS;
  let buf: Buffer = Buffer.alloc(0);
  let closed = false; // đã gửi/nhận close hoặc socket hỏng: bỏ qua dữ liệu tới
  let finished = false; // onClose đã gọi
  let fragOpcode = 0;
  let frags: Buffer[] = [];
  let fragBytes = 0;
  let pongOk = true;
  let closeCode: number = WS_CLOSE.normal;
  const utf8 = new TextDecoder("utf-8", { fatal: true });

  const writeRaw = (b: Buffer): boolean => {
    if (socket.destroyed || !socket.writable) return false;
    if (socket.writableLength > MAX_WRITE_BACKLOG) { socket.destroy(); return false; }
    try { socket.write(b); return true; } catch { socket.destroy(); return false; }
  };
  const closeFrame = (code: number, reason = ""): Buffer => {
    const r = Buffer.from(reason, "utf8").subarray(0, 100);
    const p = Buffer.alloc(2 + r.length);
    p.writeUInt16BE(code, 0);
    r.copy(p, 2);
    return encodeFrame(0x8, p);
  };
  const doClose = (code: number, reason?: string): void => {
    if (closed) return;
    closed = true;
    closeCode = code;
    buf = Buffer.alloc(0);
    frags = [];
    writeRaw(closeFrame(code, reason));
    try { socket.destroySoon(); } catch { socket.destroy(); }
  };
  const fail = (code: number, reason: string): void => doClose(code, reason);

  const deliver = (payload: Buffer): void => {
    let text: string;
    try { text = utf8.decode(payload); } catch { fail(WS_CLOSE.invalidData, "utf8"); return; }
    try { o.onMessage(text); } catch { fail(WS_CLOSE.internal, "internal"); }
  };

  const onFrame = (fin: boolean, opcode: number, payload: Buffer): void => {
    switch (opcode) {
      case 0x0: { // continuation
        if (fragOpcode === 0) return fail(WS_CLOSE.protocol, "unexpected continuation");
        if (frags.length + 1 > maxFrags) return fail(WS_CLOSE.tooBig, "too many fragments");
        fragBytes += payload.length;
        if (fragBytes > o.maxMessageBytes) return fail(WS_CLOSE.tooBig, "message too big");
        frags.push(payload);
        if (fin) { const all = Buffer.concat(frags); fragOpcode = 0; frags = []; fragBytes = 0; deliver(all); }
        return;
      }
      case 0x1: { // text
        if (fragOpcode !== 0) return fail(WS_CLOSE.protocol, "interleaved data frame");
        if (fin) return deliver(payload);
        fragOpcode = 0x1; frags = [payload]; fragBytes = payload.length;
        return;
      }
      case 0x2: return fail(WS_CLOSE.unsupported, "binary not supported");
      case 0x8: { // close
        if (payload.length === 1) return fail(WS_CLOSE.protocol, "bad close");
        let code: number = WS_CLOSE.normal;
        if (payload.length >= 2) {
          code = payload.readUInt16BE(0);
          if (!validCloseCode(code)) return fail(WS_CLOSE.protocol, "bad close code");
          try { utf8.decode(payload.subarray(2)); } catch { return fail(WS_CLOSE.invalidData, "utf8"); }
        }
        doClose(code === 1005 ? WS_CLOSE.normal : code);
        return;
      }
      case 0x9: // ping → pong
        writeRaw(encodeFrame(0xa, payload));
        return;
      case 0xa: pongOk = true; return;
      default: return fail(WS_CLOSE.protocol, "bad opcode");
    }
  };

  const pump = (): void => {
    while (!closed) {
      if (buf.length < 2) return;
      const b0 = buf[0] as number, b1 = buf[1] as number;
      const fin = (b0 & 0x80) !== 0;
      const opcode = b0 & 0x0f;
      if ((b0 & 0x70) !== 0) return fail(WS_CLOSE.protocol, "rsv bits");
      if ((b1 & 0x80) === 0) return fail(WS_CLOSE.protocol, "client frames must be masked");
      let len = b1 & 0x7f;
      let off = 2;
      if (len === 126) {
        if (buf.length < 4) return;
        len = buf.readUInt16BE(2); off = 4;
        if (len < 126) return fail(WS_CLOSE.protocol, "non-minimal length");
      } else if (len === 127) {
        if (buf.length < 10) return;
        const hi = buf.readUInt32BE(2), lo = buf.readUInt32BE(6);
        if (hi !== 0) return fail(WS_CLOSE.tooBig, "frame too big");
        len = lo; off = 10;
        if (len < 65536) return fail(WS_CLOSE.protocol, "non-minimal length");
      }
      const control = opcode >= 0x8;
      if (control && (!fin || len > 125)) return fail(WS_CLOSE.protocol, "bad control frame");
      if (len > o.maxMessageBytes) return fail(WS_CLOSE.tooBig, "frame too big"); // chặn TRƯỚC khi đọc thân
      const total = off + 4 + len;
      if (buf.length < total) return;
      const mask = buf.subarray(off, off + 4);
      const payload = Buffer.allocUnsafe(len);
      for (let i = 0; i < len; i++) payload[i] = (buf[off + 4 + i] as number) ^ (mask[i & 3] as number);
      buf = buf.subarray(total);
      onFrame(fin, opcode, payload);
    }
  };

  const feed = (chunk: Buffer): void => {
    if (closed || chunk.length === 0) return;
    buf = buf.length === 0 ? chunk : Buffer.concat([buf, chunk]);
    try { pump(); } catch { fail(WS_CLOSE.internal, "internal"); }
  };

  const finish = (): void => {
    if (finished) return;
    finished = true;
    closed = true;
    buf = Buffer.alloc(0);
    frags = [];
    try { o.onClose(closeCode); } catch { /* người nghe lỗi không được làm hỏng */ }
  };
  socket.on("data", (c: Buffer) => feed(c));
  socket.on("error", () => { closeCode = 1006; socket.destroy(); });
  socket.on("end", () => { try { socket.end(); } catch { /* đã đóng */ } });
  socket.on("close", finish);
  socket.setNoDelay(true);
  socket.setTimeout(0);

  return {
    send(text) { return !closed && writeRaw(encodeFrame(0x1, Buffer.from(text, "utf8"))); },
    ping() { if (!closed) writeRaw(encodeFrame(0x9, Buffer.alloc(0))); },
    close: doClose,
    terminate() { closed = true; closeCode = 1006; socket.destroy(); },
    feed,
    get closed() { return closed; },
    gotPong: () => pongOk,
    markPinged() { pongOk = false; },
  };
}

// ───────────────────────── Hub: giao thức Live Activity qua WebSocket ─────────────────────────
export interface WsHandler {
  /** Token → id plugin. */
  authenticate(token: string): LaResult<{ pluginId: string }>;
  push(pluginId: string, activity: unknown): LaResult<{ id: string }>;
  remove(pluginId: string, id: string): LaResult<null>;
  /** Plugin còn hiệu lực (kiểm lại ở MỖI thông điệp). */
  isActive(pluginId: string): boolean;
}
export interface WsHubOpts {
  maxConnections: number;
  maxMessageBytes: number;
  maxFragments?: number;
  authTimeoutMs?: number;
  pingIntervalMs?: number;
  handler: WsHandler;
  log(msg: string): void;
}
export interface WsHub {
  size(): number;
  full(): boolean;
  /** Ghi phản hồi 101 và nhận socket. `pluginId` có sẵn nếu đã xác thực bằng header. */
  upgrade(req: IncomingMessage, socket: Socket, head: Buffer, pluginId?: string): void;
  /** Chuyển hành động người dùng bấm tới MỌI kết nối đã xác thực của plugin. Trả true nếu có ít nhất một nơi nhận. */
  sendAction(pluginId: string, activityId: string, actionId: string, at: number): boolean;
  /** Thu hồi/tắt: `revoked` → gửi `{type:"revoked"}` rồi đóng; `disabled` → đóng 1008. */
  kick(pluginId: string, why: "revoked" | "disabled"): void;
  closeAll(code?: number): void;
}

interface Peer { conn: WsConn; pluginId?: string; authTimer?: NodeJS.Timeout; bad: number }

const err = (code: LaError["code"], message: string): LaError => ({ code, message });

export function createWsHub(o: WsHubOpts): WsHub {
  const peers = new Set<Peer>();
  const authTimeoutMs = o.authTimeoutMs ?? WS_AUTH_TIMEOUT_MS;
  const pingMs = o.pingIntervalMs ?? WS_PING_INTERVAL_MS;
  let pingTimer: NodeJS.Timeout | undefined;

  const sendMsg = (p: Peer, m: LaWsServerMsg): void => { p.conn.send(JSON.stringify(m)); };
  const clearAuth = (p: Peer): void => { if (p.authTimer) { clearTimeout(p.authTimer); p.authTimer = undefined; } };

  const startPing = (): void => {
    if (pingTimer) return;
    pingTimer = setInterval(() => {
      for (const p of peers) {
        if (!p.conn.gotPong()) { p.conn.terminate(); continue; }
        p.conn.markPinged();
        p.conn.ping();
      }
    }, pingMs);
    pingTimer.unref();
  };
  const stopPingIfIdle = (): void => {
    if (peers.size === 0 && pingTimer) { clearInterval(pingTimer); pingTimer = undefined; }
  };

  const badMessage = (p: Peer, e: LaError, ref?: string): void => {
    p.bad++;
    sendMsg(p, { type: "error", error: e, ...(ref !== undefined ? { ref } : {}) });
    if (p.bad > MAX_BAD_MESSAGES) p.conn.close(WS_CLOSE.policy, "too many errors");
  };

  const refOf = (v: unknown): string | undefined => (typeof v === "string" && v.length <= 64 && /^[\x20-\x7e]*$/.test(v) ? v : undefined);

  const onText = (p: Peer, text: string): void => {
    let msg: unknown;
    try { msg = JSON.parse(text); } catch { return badMessage(p, err("bad_json", "Thông điệp không phải JSON hợp lệ")); }
    if (!msg || typeof msg !== "object" || Array.isArray(msg)) return badMessage(p, err("bad_schema", "Thông điệp phải là object"));
    const m = msg as Record<string, unknown>;
    const type = m["type"];

    if (p.pluginId === undefined) { // chưa xác thực: chỉ nhận `auth`
      if (type !== "auth" || typeof m["token"] !== "string") {
        sendMsg(p, { type: "error", error: err("unauthorized", "Cần xác thực trước") });
        p.conn.close(WS_CLOSE.policy, "auth required");
        return;
      }
      const tok = m["token"];
      const r = looksLikeToken(tok) ? o.handler.authenticate(tok) : ({ ok: false, error: err("unauthorized", "Token không hợp lệ") } as const);
      if (!r.ok) {
        sendMsg(p, { type: "error", error: { code: r.error.code, message: r.error.message } });
        p.conn.close(WS_CLOSE.policy, "unauthorized");
        return;
      }
      p.pluginId = r.value.pluginId;
      clearAuth(p);
      sendMsg(p, { type: "ready", v: LA_API_VERSION });
      return;
    }

    if (!o.handler.isActive(p.pluginId)) { sendMsg(p, { type: "revoked" }); p.conn.close(WS_CLOSE.policy, "revoked"); return; }
    const ref = refOf(m["ref"]);
    switch (type) {
      case "push": {
        const r = o.handler.push(p.pluginId, m["activity"]);
        if (r.ok) sendMsg(p, { type: "ack", id: r.value.id, ...(ref !== undefined ? { ref } : {}) });
        else sendMsg(p, { type: "error", error: r.error, ...(ref !== undefined ? { ref } : {}) });
        return;
      }
      case "remove": {
        const id = m["id"];
        if (typeof id !== "string") return badMessage(p, err("bad_schema", "Thiếu id"), ref);
        const r = o.handler.remove(p.pluginId, id);
        if (r.ok) sendMsg(p, { type: "ack", id, ...(ref !== undefined ? { ref } : {}) });
        else sendMsg(p, { type: "error", error: r.error, ...(ref !== undefined ? { ref } : {}) });
        return;
      }
      case "ping": sendMsg(p, { type: "pong" }); return;
      case "auth": return badMessage(p, err("bad_schema", "Đã xác thực rồi"), ref);
      default: return badMessage(p, err("bad_schema", "Loại thông điệp không được hỗ trợ"), ref);
    }
  };

  return {
    size: () => peers.size,
    full: () => peers.size >= o.maxConnections,
    upgrade(req, socket, head, pluginId) {
      const key = req.headers["sec-websocket-key"] as string;
      socket.write(
        "HTTP/1.1 101 Switching Protocols\r\nUpgrade: websocket\r\nConnection: Upgrade\r\n" +
        `Sec-WebSocket-Accept: ${wsAccept(key)}\r\n\r\n`,
      );
      const peer: Peer = { pluginId, bad: 0, conn: undefined as unknown as WsConn };
      peer.conn = createWsConn({
        socket,
        maxMessageBytes: o.maxMessageBytes,
        ...(o.maxFragments !== undefined ? { maxFragments: o.maxFragments } : {}),
        onMessage: (t) => onText(peer, t),
        onClose: () => { clearAuth(peer); peers.delete(peer); stopPingIfIdle(); },
      });
      peers.add(peer);
      startPing();
      if (pluginId === undefined) {
        peer.authTimer = setTimeout(() => { peer.authTimer = undefined; peer.conn.close(WS_CLOSE.policy, "auth timeout"); }, authTimeoutMs);
        peer.authTimer.unref();
      } else {
        sendMsg(peer, { type: "ready", v: LA_API_VERSION });
      }
      if (head && head.length > 0) peer.conn.feed(head);
    },
    sendAction(pluginId, activityId, actionId, at) {
      let n = 0;
      for (const p of peers) if (p.pluginId === pluginId && !p.conn.closed && p.conn.send(JSON.stringify({ type: "action", activityId, actionId, at } satisfies LaWsServerMsg))) n++;
      return n > 0;
    },
    kick(pluginId, why) {
      for (const p of [...peers]) {
        if (p.pluginId !== pluginId) continue;
        if (why === "revoked") sendMsg(p, { type: "revoked" });
        p.conn.close(WS_CLOSE.policy, why);
      }
    },
    closeAll(code = WS_CLOSE.goingAway) {
      for (const p of [...peers]) { clearAuth(p); p.conn.close(code, "shutdown"); p.conn.terminate(); }
      peers.clear();
      stopPingIfIdle();
    },
  };
}

/** Kiểu client đơn giản cho test/tiện ích: không dùng ở máy chủ. */
export type { LaWsClientMsg };
