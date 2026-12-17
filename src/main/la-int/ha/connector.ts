/**
 * Connector `ha` (13.4): đọc trạng thái các thực thể người dùng liệt kê qua Home Assistant WebSocket API (chính thức).
 * CHỈ ĐỌC: lệnh gửi đi duy nhất là auth, get_states, subscribe_events(state_changed); KHÔNG BAO GIỜ call_service.
 * Danh sách thực thể rỗng → không kết nối, không timer, không đẩy gì.
 * Timer: (1) hạn bắt tay / lùi dần thử lại (một ô `timer` dùng lần lượt), (2) hàng đợi đẩy có gộp 500 ms (chỉ khi có thay đổi chờ).
 * Token chỉ ở bộ nhớ lúc gửi `auth`, không bao giờ vào log.
 */
import { backoffMs } from "../../../core/lai-obs-retry";
import { createPushQueue, type PushQueue } from "../../../core/lai-ha-queue";
import {
  HA_LIST_ID, buildHaAuth, buildHaGetStates, buildHaSubscribe, haAlerts, haListActivity, haUrlOk, isEntityId, parseHaMessage, parseHaState, type HaEntityState,
} from "../../../core/lai-ha-map";
import type { LaConnector, LaConnectorDeps, LaHaSettings } from "../../../core/m9-types";

export const HA_SECRET_KEY = "la.ha.token";
export const HA_HANDSHAKE_TIMEOUT_MS = 15_000;

export function createHaConnector(getConfig: () => LaHaSettings): LaConnector {
  let deps: LaConnectorDeps | null = null;
  let sock: WebSocket | null = null;
  let timer: ReturnType<typeof setTimeout> | null = null;
  let queue: PushQueue | null = null;
  let running = false;
  let attempt = 0;
  let authed = false;
  let loaded = false;
  let nextId = 0;
  let statesReqId = -1;
  let order: string[] = [];
  let tracked = new Set<string>();
  let store = new Map<string, HaEntityState>();
  let eventSeen = new Set<string>();
  /** Id có thể đang hiện trên island (để gỡ khi mất kết nối/dừng). */
  const maybeShown = new Set<string>();
  const alertIds = new Set<string>();

  const clearTimer = () => { if (timer) { clearTimeout(timer); timer = null; } };
  const setTimer = (fn: () => void, ms: number) => { clearTimer(); timer = setTimeout(() => { timer = null; fn(); }, ms); };
  const log = (m: string) => { try { deps?.log(m); } catch { /* bỏ */ } };

  const clearView = () => {
    queue?.cancel();
    for (const id of maybeShown) deps?.remove(id);
    maybeShown.clear(); alertIds.clear();
    store = new Map(); eventSeen = new Set(); loaded = false; authed = false; statesReqId = -1;
  };

  const teardownSocket = () => {
    const s = sock;
    sock = null;
    if (s) { try { s.close(); } catch { /* đã đóng */ } }
  };

  const halt = (reason: string) => {
    log(reason);
    running = false;
    clearTimer(); teardownSocket(); clearView();
    deps?.fail(reason);
  };

  const scheduleRetry = () => {
    if (!running) return;
    const ms = backoffMs(attempt++);
    log(`Home Assistant: thử lại sau ${Math.round(ms / 1000)} s`);
    setTimer(connect, ms);
  };

  const recompute = () => {
    if (!loaded || !queue) return;
    const want = haAlerts(order, store);
    for (const id of [...alertIds]) {
      if (!want.has(id)) { alertIds.delete(id); maybeShown.delete(id); queue.drop(id); deps?.remove(id); }
    }
    for (const [id, a] of want) { alertIds.add(id); maybeShown.add(id); queue.enqueue(a, 0); }
    maybeShown.add(HA_LIST_ID);
    queue.enqueue(haListActivity(order, store), 1);
  };

  /** Cổng gửi duy nhất: chỉ nhận khung do các hàm build* ở lõi dựng (auth/get_states/subscribe_events). */
  const send = (frame: string) => { try { sock?.send(frame); } catch { log("Home Assistant: gửi thất bại"); } };

  const onMessage = (s: WebSocket, data: unknown) => {
    if (sock !== s || !running) return;
    const m = parseHaMessage(data);
    if (!m) return;
    switch (m.kind) {
      case "auth_required": {
        const token = deps?.secrets.get(HA_SECRET_KEY) ?? "";
        if (!token) { halt("Home Assistant: chưa có token"); return; }
        send(buildHaAuth(token));
        return;
      }
      case "auth_invalid": halt("Home Assistant: token không hợp lệ"); return;
      case "auth_ok":
        authed = true; attempt = 0; clearTimer();
        log("Home Assistant: đã xác thực");
        statesReqId = ++nextId; send(buildHaGetStates(statesReqId));
        send(buildHaSubscribe(++nextId));
        return;
      case "result":
        if (!authed || m.id !== statesReqId) return;
        if (!m.success || !Array.isArray(m.result)) { halt("Home Assistant: không đọc được trạng thái"); return; }
        for (const raw of m.result) {
          const st = parseHaState(raw);
          if (st && tracked.has(st.id) && !eventSeen.has(st.id)) store.set(st.id, st);
        }
        loaded = true;
        recompute();
        return;
      case "state_changed": {
        if (!authed || !tracked.has(m.entityId)) return;
        const st = parseHaState(m.newState);
        if (st) store.set(st.id, st);
        else { const old = store.get(m.entityId); if (old) store.set(m.entityId, { ...old, state: "unavailable" }); } // new_state = null: thực thể bị xóa
        eventSeen.add(m.entityId);
        recompute();
        return;
      }
      default: return;
    }
  };

  function connect() {
    if (!running || !deps) return;
    const cfg = getConfig();
    if (!haUrlOk(cfg.url)) { halt("Home Assistant: địa chỉ không hợp lệ"); return; }
    const WS = deps.WebSocket;
    if (!WS) { halt("Home Assistant: môi trường không có WebSocket"); return; }
    let s: WebSocket;
    try { s = new WS(cfg.url); } catch { log("Home Assistant: không tạo được kết nối"); scheduleRetry(); return; }
    sock = s;
    s.addEventListener("message", (e: MessageEvent) => onMessage(s, e.data));
    s.addEventListener("close", () => {
      if (sock !== s) return;
      sock = null; clearTimer(); clearView();
      scheduleRetry();
    });
    s.addEventListener("error", () => { /* luôn kèm `close`; không ghi chi tiết */ });
    setTimer(() => {
      if (sock !== s || authed) return;
      log("Home Assistant: quá hạn bắt tay");
      sock = null;
      try { s.close(); } catch { /* bỏ */ }
      clearView();
      scheduleRetry();
    }, HA_HANDSHAKE_TIMEOUT_MS);
  }

  return {
    id: "ha",
    start(d) {
      if (running) return;
      deps = d;
      const cfg = getConfig();
      order = [...new Set(cfg.entities.filter(isEntityId))];
      tracked = new Set(order);
      if (order.length === 0) { log("Home Assistant: chưa chọn thiết bị, không theo dõi"); return; }
      running = true; attempt = 0; nextId = 0;
      queue = createPushQueue({
        now: () => d.now(),
        push: (input) => {
          const r = d.push(input);
          if (!r.ok) log(`Home Assistant: đẩy activity bị từ chối (${r.error.code})`);
          return r.ok;
        },
      });
      connect();
    },
    stop() {
      running = false;
      clearTimer();
      teardownSocket();
      clearView();
      queue = null;
    },
  };
}
