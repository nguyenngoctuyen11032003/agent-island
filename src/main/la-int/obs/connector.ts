/**
 * Connector `obs` (13.4): đọc trạng thái ghi hình/phát trực tiếp của OBS qua obs-websocket v5 (ws://host:port, giao thức chính thức).
 * Chỉ ĐỌC (Identify + GetRecordStatus/GetStreamStatus + sự kiện Outputs); không bao giờ điều khiển OBS.
 * Một ô timer duy nhất (`timer`), dùng lần lượt cho: hạn bắt tay → lùi dần thử lại → nhịp làm mới 5 s (chỉ khi đang ghi/phát).
 * Không timer nào chạy trước `start()` hay sau `stop()`. Mật khẩu chỉ nằm trong bộ nhớ lúc Identify, không bao giờ vào log.
 */
import { createHash } from "node:crypto";
import { backoffMs } from "../../../core/lai-obs-retry";
import {
  OBS_CLOSE_AUTH_FAILED, OBS_IDS, OBS_OFF, OBS_REQUEST_OF, OBS_TICK_MS, applyObsEvent, applyObsStatus, buildIdentify, buildRequest, obsActivity, obsAuthString,
  obsHostOk, obsPortOk, obsUrl, parseObsMessage, type ObsOutputKind, type ObsOutputState, type Sha256B64,
} from "../../../core/lai-obs-proto";
import { LA_LIMITS, type LaConnector, type LaConnectorDeps, type LaObsSettings } from "../../../core/m9-types";

export const OBS_SECRET_KEY = "la.obs.password";
/** Quá hạn này mà chưa Identified → đóng và thử lại. */
export const OBS_HANDSHAKE_TIMEOUT_MS = 15_000;
const KINDS: readonly ObsOutputKind[] = ["record", "stream"];

export const nodeSha256B64: Sha256B64 = (s) => createHash("sha256").update(s, "utf8").digest("base64");

export function createObsConnector(getConfig: () => LaObsSettings, hash: Sha256B64 = nodeSha256B64): LaConnector {
  let deps: LaConnectorDeps | null = null;
  let sock: WebSocket | null = null;
  let timer: ReturnType<typeof setTimeout> | null = null;
  let running = false;
  let attempt = 0;
  let identified = false;
  let reqSeq = 0;
  let pending = new Map<string, { kind: ObsOutputKind; gen: number }>();
  const st: Record<ObsOutputKind, ObsOutputState> = { record: OBS_OFF, stream: OBS_OFF };
  const gen: Record<ObsOutputKind, number> = { record: 0, stream: 0 };
  const shown = new Set<ObsOutputKind>();
  /** Mốc các lần đẩy gần đây: giữ ≤ 2 lần/giây (LA_LIMITS.maxUpdatesPerSec) ngay từ phía connector. */
  const sentAt: number[] = [];
  const deferred = new Set<ObsOutputKind>();

  const clearTimer = () => { if (timer) { clearTimeout(timer); timer = null; } };
  const setTimer = (fn: () => void, ms: number) => { clearTimer(); timer = setTimeout(() => { timer = null; fn(); }, ms); };
  const log = (m: string) => { try { deps?.log(m); } catch { /* log không được làm hỏng connector */ } };

  const hide = (k: ObsOutputKind) => { deferred.delete(k); if (shown.delete(k)) deps?.remove(OBS_IDS[k]); };
  const hideAll = () => { for (const k of KINDS) hide(k); };
  const resetState = () => { for (const k of KINDS) { st[k] = OBS_OFF; gen[k]++; } pending = new Map(); identified = false; deferred.clear(); };
  /** 0 = được đẩy ngay; >0 = số ms phải chờ. */
  const waitMs = (): number => {
    const t = deps?.now() ?? 0;
    while (sentAt.length > 0 && t - (sentAt[0] ?? t) >= 1000) sentAt.shift();
    return sentAt.length < LA_LIMITS.maxUpdatesPerSec ? 0 : 1000 - (t - (sentAt[0] ?? t));
  };

  const show = (k: ObsOutputKind) => {
    const input = obsActivity(k, st[k]);
    if (!input) { hide(k); return; }
    if (waitMs() > 0) { deferred.add(k); return; } // đẩy sau, ở lần hẹn giờ kế tiếp
    deferred.delete(k);
    const r = deps?.push(input);
    sentAt.push(deps?.now() ?? 0);
    if (r && r.ok) shown.add(k);
    else if (r) log(`OBS: đẩy activity bị từ chối (${r.error.code})`);
  };

  const send = (frame: string) => { try { sock?.send(frame); } catch { log("OBS: gửi thất bại"); } };
  const request = (k: ObsOutputKind) => {
    const id = `ai-${++reqSeq}`;
    pending.set(id, { kind: k, gen: gen[k] });
    send(buildRequest(OBS_REQUEST_OF[k], id));
  };

  const armTick = () => {
    if (!running || !identified) return;
    if (!(st.record.active || st.stream.active)) { clearTimer(); return; } // không ghi/phát → không timer nào chạy
    setTimer(() => {
      if (deferred.size > 0) for (const k of [...deferred]) show(k); // phần đẩy bị hoãn vì giới hạn tần suất
      else for (const k of KINDS) if (st[k].active) request(k);
      armTick();
    }, deferred.size > 0 ? Math.max(1, waitMs()) : OBS_TICK_MS);
  };

  const halt = (reason: string) => {
    log(reason);
    teardownSocket();
    clearTimer();
    hideAll();
    resetState();
    running = false;
    deps?.fail(reason);
  };

  const teardownSocket = () => {
    const s = sock;
    sock = null;
    if (s) { try { s.close(); } catch { /* đã đóng */ } }
  };

  const scheduleRetry = () => {
    if (!running) return;
    const ms = backoffMs(attempt++);
    log(`OBS: thử lại sau ${Math.round(ms / 1000)} s`);
    setTimer(connect, ms);
  };

  const onClose = (s: WebSocket, code: number) => {
    if (sock !== s) return;
    sock = null;
    clearTimer();
    hideAll();
    resetState();
    if (!running) return;
    if (code === OBS_CLOSE_AUTH_FAILED) { halt("OBS: sai mật khẩu"); return; }
    scheduleRetry();
  };

  const onMessage = (s: WebSocket, data: unknown) => {
    if (sock !== s || !running) return;
    const m = parseObsMessage(data);
    if (!m) return;
    switch (m.kind) {
      case "hello": {
        const pw = deps?.secrets.get(OBS_SECRET_KEY) ?? "";
        send(buildIdentify(m.auth ? obsAuthString(pw, m.auth.salt, m.auth.challenge, hash) : undefined));
        return;
      }
      case "identified":
        identified = true; attempt = 0; clearTimer();
        log("OBS: đã kết nối");
        for (const k of KINDS) request(k);
        return;
      case "event": {
        if (!identified) return;
        const k = m.output;
        gen[k]++;
        st[k] = applyObsEvent(st[k], m);
        if (!st[k].active) hide(k); else request(k); // đẩy khi có phản hồi trạng thái (kèm thời lượng) → một lần đẩy cho mỗi thay đổi
        armTick();
        return;
      }
      case "response": {
        const p = pending.get(m.requestId);
        pending.delete(m.requestId);
        if (!p || !identified) return;
        if (!m.ok || !m.data) { log(`OBS: yêu cầu trạng thái lỗi (mã ${m.code})`); return; }
        if (p.gen !== gen[p.kind]) return; // đã có sự kiện mới hơn
        st[p.kind] = applyObsStatus(m.data);
        show(p.kind);
        armTick();
        return;
      }
      default: return;
    }
  };

  function connect() {
    if (!running || !deps) return;
    const cfg = getConfig();
    // Kiểm lại ở đây dù mảnh cài đặt đã kiểm: connector chỉ kết nối tới đúng địa chỉ do người dùng nhập, dạng ws://tên-máy:cổng.
    const url = obsHostOk(cfg.host) && obsPortOk(cfg.port) ? obsUrl(cfg.host, cfg.port) : null;
    if (!url) { halt("OBS: địa chỉ máy chủ hoặc cổng không hợp lệ"); return; }
    const WS = deps.WebSocket;
    if (!WS) { halt("OBS: môi trường không có WebSocket"); return; }
    let s: WebSocket;
    try { s = new WS(url); } catch { log("OBS: không tạo được kết nối"); scheduleRetry(); return; }
    sock = s;
    s.addEventListener("message", (e: MessageEvent) => onMessage(s, e.data));
    s.addEventListener("close", (e: CloseEvent) => onClose(s, typeof e.code === "number" ? e.code : 0));
    s.addEventListener("error", () => { /* luôn kèm `close`; không ghi chi tiết lỗi */ });
    setTimer(() => {
      if (sock !== s || identified) return;
      log("OBS: quá hạn bắt tay");
      sock = null;
      try { s.close(); } catch { /* bỏ */ }
      hideAll(); resetState();
      scheduleRetry();
    }, OBS_HANDSHAKE_TIMEOUT_MS);
  }

  return {
    id: "obs",
    start(d) {
      if (running) return;
      deps = d; running = true; attempt = 0; reqSeq = 0;
      connect();
    },
    stop() {
      running = false;
      clearTimer();
      teardownSocket();
      hideAll();
      resetState();
    },
  };
}
