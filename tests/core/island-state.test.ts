import { describe, expect, it } from "vitest";
import {
  DEFAULT_ISLAND_CONFIG, checkInvariants, createIslandState, hitRegionOf, transition,
  type IslandConfig, type IslandEffect, type IslandEvent, type IslandMode, type IslandState,
} from "../../src/core/island-state";

/** Đóng băng sâu: nếu transition lỡ sửa state đầu vào, chạy ở strict mode sẽ ném lỗi. */
function deepFreeze<T>(o: T): T {
  if (o && typeof o === "object" && !Object.isFrozen(o)) { Object.freeze(o); for (const v of Object.values(o as object)) deepFreeze(v); }
  return o;
}

/** Nơi gọi giả: giữ bộ hẹn giờ giả, thực thi effect arm/cancel-timer, kiểm bất biến sau mỗi bước. */
class Sim {
  state: IslandState;
  now = 1_000;
  timers = new Map<string, number>();
  effects: IslandEffect[] = [];
  /** Kiểu sự kiện bị "nuốt" (mô phỏng lỗi Windows không gửi mouseout). */
  swallow = new Set<string>();
  /** true: bỏ qua mọi arm-timer (mô phỏng bộ hẹn bị mất). */
  loseTimers = false;
  constructor(public cfg: Partial<IslandConfig> = {}) { this.state = createIslandState(this.now); }
  get mode(): IslandMode { return this.state.mode; }
  send(ev: IslandEvent): IslandEffect[] {
    if (this.swallow.has(ev.type)) return [];
    const r = transition(deepFreeze(this.state), ev, this.now, this.cfg);
    this.state = r.state;
    for (const e of r.effects) {
      if (e.type === "arm-timer" && !this.loseTimers) this.timers.set(e.id, this.now + e.ms);
      if (e.type === "cancel-timer") this.timers.delete(e.id);
    }
    this.effects.push(...r.effects);
    const bad = checkInvariants(this.state, { ...DEFAULT_ISLAND_CONFIG, ...this.cfg });
    if (bad) throw new Error(`Vi phạm bất biến sau ${JSON.stringify(ev)}: ${bad}`);
    if (!this.loseTimers) {
      expect([...this.timers.keys()].sort(), "bộ hẹn của nơi gọi phải khớp state.timers").toEqual(Object.keys(this.state.timers).sort());
    }
    return r.effects;
  }
  advance(ms: number): void {
    const target = this.now + ms;
    for (;;) {
      let next: [string, number] | undefined;
      for (const [id, at] of this.timers) if (at <= target && (!next || at < next[1])) next = [id, at];
      if (!next) break;
      this.now = Math.max(this.now, next[1]);
      this.timers.delete(next[0]);
      this.send({ type: "timeout", id: next[0] });
    }
    this.now = target;
  }
}

const act = (key: string, priority: 0 | 1 | 2 | 3 | 4, persistent = true, ttlMs?: number): IslandEvent => ({ type: "activity", key, priority, persistent, ...(ttlMs ? { ttlMs } : {}) });
const D = DEFAULT_ISLAND_CONFIG;

describe("island-state: hover cơ bản", () => {
  it("khởi tạo ở idle, không bộ hẹn", () => {
    const s = createIslandState(0);
    expect(s.mode).toBe("idle");
    expect(s.timers).toEqual({});
    expect(checkInvariants(s, D)).toBeNull();
  });
  it("vào → trễ vào → bung; rời → trễ thoát → thu", () => {
    const s = new Sim();
    s.send({ type: "pointer-enter" });
    s.advance(D.enterDelayMs - 1); expect(s.mode).toBe("idle");
    s.advance(1); expect(s.mode).toBe("expanded");
    s.send({ type: "pointer-leave" });
    s.advance(D.leaveDelayMs - 1); expect(s.mode).toBe("expanded");
    s.advance(1); expect(s.mode).toBe("idle");
  });
  it("có hoạt động mức >= 1 thì thu về compact, không phải idle", () => {
    const s = new Sim();
    s.send(act("music", 1));
    expect(s.mode).toBe("compact");
    s.send({ type: "pointer-enter" }); s.advance(D.enterDelayMs); expect(s.mode).toBe("expanded");
    s.send({ type: "pointer-leave" }); s.advance(D.leaveDelayMs); expect(s.mode).toBe("compact");
    s.send({ type: "activity-clear", key: "music" });
    expect(s.mode).toBe("idle");
  });
  it("mức 0 (số liệu nền) không làm hiện viên thuốc", () => {
    const s = new Sim();
    s.send(act("bg", 0));
    expect(s.mode).toBe("idle");
  });
  it("trễ vào cấu hình được (xuyên chuột: 400 ms)", () => {
    const s = new Sim({ enterDelayMs: 400 });
    s.send({ type: "pointer-enter" });
    s.advance(399); expect(s.mode).toBe("idle");
    s.advance(1); expect(s.mode).toBe("expanded");
  });
  it("lướt qua nhanh (vào rồi ra trước trễ vào) không bung", () => {
    const s = new Sim();
    s.send({ type: "pointer-enter" }); s.advance(D.enterDelayMs - 20);
    s.send({ type: "pointer-leave" }); s.advance(5000);
    expect(s.mode).toBe("idle");
  });
  it("chuột lỡ ra rồi vào lại trong trễ thoát thì không thu", () => {
    const s = new Sim();
    s.send({ type: "pointer-enter" }); s.advance(D.enterDelayMs);
    s.send({ type: "pointer-leave" }); s.advance(D.leaveDelayMs - 100);
    s.send({ type: "pointer-enter" }); s.advance(10_000);
    expect(s.mode).toBe("expanded");
  });
  it("tắt openOnHover: rê không bung, bấm mới bung, rời thì thu", () => {
    const s = new Sim({ openOnHover: false });
    s.send({ type: "pointer-enter" }); s.advance(5000);
    expect(s.mode).toBe("idle");
    s.send({ type: "click" }); expect(s.mode).toBe("expanded");
    s.send({ type: "pointer-leave" }); s.advance(D.leaveDelayMs);
    expect(s.mode).toBe("idle");
  });
  it("bấm khi đang bật openOnHover bung ngay, không chờ trễ vào", () => {
    const s = new Sim();
    s.send({ type: "pointer-enter" }); s.send({ type: "click" });
    expect(s.mode).toBe("expanded");
    s.advance(1000); expect(s.mode).toBe("expanded");
  });
  it("expand-full / shrink-full chỉ có nghĩa khi đang mở", () => {
    const s = new Sim();
    s.send({ type: "expand-full" }); expect(s.mode).toBe("idle");
    s.send({ type: "pointer-enter" }); s.advance(D.enterDelayMs);
    s.send({ type: "expand-full" }); expect(s.mode).toBe("full");
    expect(hitRegionOf(s.state)).toBe("full");
    s.send({ type: "shrink-full" }); expect(s.mode).toBe("expanded");
    s.send({ type: "expand-full" });
    s.send({ type: "pointer-leave" }); s.advance(D.leaveDelayMs);
    expect(s.mode).toBe("idle");
    expect(s.state.full).toBe(false);
  });
});

describe("island-state: alert (mức 4)", () => {
  it("lên alert, giữ đến khi xử lý, Esc không tắt được", () => {
    const s = new Sim();
    s.send(act("perm:1", 4, false));
    expect(s.mode).toBe("alert");
    s.advance(10 * 60_000); expect(s.mode).toBe("alert");
    s.send({ type: "esc" }); expect(s.mode).toBe("alert");
    s.send({ type: "activity-clear", key: "perm:1" }); expect(s.mode).toBe("idle");
  });
  it("rê chuột bung thành expanded rồi thu về alert chứ không về idle", () => {
    const s = new Sim();
    s.send(act("perm:1", 4));
    s.send({ type: "pointer-enter" }); s.advance(D.enterDelayMs); expect(s.mode).toBe("expanded");
    s.send({ type: "pointer-leave" }); s.advance(D.leaveDelayMs); expect(s.mode).toBe("alert");
  });
  it("alert không cướp chỗ khi người dùng đang xem (expanded giữ nguyên)", () => {
    const s = new Sim();
    s.send({ type: "pointer-enter" }); s.advance(D.enterDelayMs);
    s.send(act("perm:1", 4));
    expect(s.mode).toBe("expanded");
  });
  it("hai việc mức 4: xử lý một việc vẫn còn alert", () => {
    const s = new Sim();
    s.send(act("a", 4)); s.send(act("b", 4));
    s.send({ type: "activity-clear", key: "a" }); expect(s.mode).toBe("alert");
    s.send({ type: "activity-clear", key: "b" }); expect(s.mode).toBe("idle");
  });
  it("activity-clear không kèm key xóa hết", () => {
    const s = new Sim();
    s.send(act("a", 4)); s.send(act("b", 1));
    s.send({ type: "activity-clear" }); expect(s.mode).toBe("idle");
  });
});

describe("island-state: hoạt động tạm (mức 2) và TTL", () => {
  it("mức 2 không bền: bung ngắn rồi về compact, rồi hết hạn về idle", () => {
    const s = new Sim();
    s.send(act("done:1", 2, false));
    expect(s.mode).toBe("expanded");
    s.advance(D.noticeMs - 1); expect(s.mode).toBe("expanded");
    s.advance(1); expect(s.mode).toBe("compact");
    s.advance(D.transientTtlMs); expect(s.mode).toBe("idle");
  });
  it("chuột rê vào lúc đang bung ngắn thì giữ mở đến khi rời", () => {
    const s = new Sim();
    s.send(act("done:1", 2, false));
    s.send({ type: "pointer-enter" });
    s.advance(D.noticeMs + 5000); expect(s.mode).toBe("expanded");
    s.send({ type: "pointer-leave" }); s.advance(D.leaveDelayMs); expect(s.mode).toBe("compact");
  });
  it("đang kéo thả: mức 2 không tự bung (chỉ thành chip), mức 4 vẫn lên", () => {
    const s = new Sim();
    s.send({ type: "drag-start" });
    s.send(act("done:1", 2, false)); expect(s.mode).toBe("compact");
    s.send(act("perm", 4)); expect(s.mode).toBe("alert");
  });
  it("ttlMs riêng của sự kiện được dùng", () => {
    const s = new Sim();
    s.send(act("t", 1, false, 1000));
    expect(s.mode).toBe("compact");
    s.advance(1000); expect(s.mode).toBe("idle");
  });
  it("gửi lại cùng key làm mới TTL, không để bộ hẹn cũ xóa nhầm", () => {
    const s = new Sim();
    s.send(act("t", 1, false, 1000));
    s.advance(800); s.send(act("t", 1, false, 1000));
    s.advance(800); expect(s.mode).toBe("compact");
    s.advance(200); expect(s.mode).toBe("idle");
  });
});

describe("island-state: kéo thả", () => {
  it("đang kéo: rê không bung; thả xong chuột còn trong island thì bung", () => {
    const s = new Sim();
    s.send({ type: "drag-start" });
    s.send({ type: "pointer-enter" }); s.advance(5000); expect(s.mode).toBe("idle");
    s.send({ type: "drag-end" }); s.advance(D.enterDelayMs); expect(s.mode).toBe("expanded");
  });
  it("kéo bắt đầu lúc hẹn vào đang chạy thì hủy hẹn", () => {
    const s = new Sim();
    s.send({ type: "pointer-enter" }); s.advance(D.enterDelayMs - 10);
    s.send({ type: "drag-start" }); s.advance(1000);
    expect(s.mode).toBe("idle");
  });
});

describe("island-state: toàn màn hình", () => {
  it("fullscreen → hidden, hit region none; hết → trở lại", () => {
    const s = new Sim();
    s.send(act("m", 1));
    s.send({ type: "fullscreen-on" });
    expect(s.mode).toBe("hidden"); expect(hitRegionOf(s.state)).toBe("none");
    s.send({ type: "fullscreen-off" }); expect(s.mode).toBe("compact");
  });
  it("hidden thì rê chuột không bung", () => {
    const s = new Sim();
    s.send({ type: "fullscreen-on" });
    s.send({ type: "pointer-enter" }); s.advance(5000);
    expect(s.mode).toBe("hidden");
  });
  it("đang bung mà vào fullscreen thì thu hẹn giờ và ẩn", () => {
    const s = new Sim();
    s.send({ type: "pointer-enter" }); s.advance(D.enterDelayMs);
    s.send({ type: "fullscreen-on" });
    expect(s.mode).toBe("hidden"); expect(s.timers.size).toBe(0);
  });
  it("việc mức 4 trong fullscreen: vẫn hidden nhưng có effect show-urgent-chip; hết thì hide", () => {
    const s = new Sim();
    s.send({ type: "fullscreen-on" });
    const e = s.send(act("perm:1", 4));
    expect(s.mode).toBe("hidden");
    expect(e).toContainEqual({ type: "show-urgent-chip", key: "perm:1" });
    const e2 = s.send({ type: "activity-clear", key: "perm:1" });
    expect(e2).toContainEqual({ type: "hide-urgent-chip" });
  });
  it("việc mức 4 có từ trước khi vào fullscreen cũng hiện chip; thoát fullscreen thì ẩn chip và lên alert", () => {
    const s = new Sim();
    s.send(act("perm:1", 4));
    expect(s.send({ type: "fullscreen-on" })).toContainEqual({ type: "show-urgent-chip", key: "perm:1" });
    const e = s.send({ type: "fullscreen-off" });
    expect(e).toContainEqual({ type: "hide-urgent-chip" });
    expect(s.mode).toBe("alert");
  });
  it("mức 4 không phát lại chip khi đã hiện (không lặp effect)", () => {
    const s = new Sim();
    s.send({ type: "fullscreen-on" }); s.send(act("p", 4));
    expect(s.send({ type: "heartbeat" }).filter((e) => e.type === "show-urgent-chip")).toHaveLength(0);
  });
  it("mức 1-3 trong fullscreen không có chip khẩn", () => {
    const s = new Sim();
    s.send({ type: "fullscreen-on" });
    expect(s.send(act("c", 3)).some((e) => e.type === "show-urgent-chip")).toBe(false);
  });
  it("ghim thì vẫn hiện trong fullscreen (người dùng chủ động)", () => {
    const s = new Sim();
    s.send({ type: "pin" }); s.send({ type: "fullscreen-on" });
    expect(s.mode).toBe("pinned");
  });
});

describe("island-state: ghim, Esc, phím tắt", () => {
  it("pinned không bị thu bởi rời chuột, pointer-out hay watchdog", () => {
    const s = new Sim();
    s.send({ type: "pin" }); expect(s.mode).toBe("pinned");
    s.send({ type: "pointer-leave" }); s.send({ type: "pointer-out" });
    s.advance(D.focusIdleMs * 3);
    expect(s.mode).toBe("pinned");
    expect(s.timers.size).toBe(0);
  });
  it("unpin khi chuột không ở trong → về idle; khi còn trong → bung rồi rời thì thu", () => {
    const a = new Sim();
    a.send({ type: "pin" }); a.send({ type: "unpin" }); expect(a.mode).toBe("idle");
    const b = new Sim();
    b.send({ type: "pointer-enter" }); b.send({ type: "pin" }); b.send({ type: "unpin" });
    expect(b.mode).toBe("expanded");
    b.send({ type: "pointer-leave" }); b.advance(D.leaveDelayMs); expect(b.mode).toBe("idle");
  });
  it("Esc thu expanded và gỡ ghim; chuột còn trong thì không bung lại cho tới khi ra rồi vào", () => {
    const s = new Sim();
    s.send({ type: "pointer-enter" }); s.advance(D.enterDelayMs);
    s.send({ type: "esc" }); expect(s.mode).toBe("idle");
    s.send({ type: "pointer-move" }); s.advance(5000); expect(s.mode).toBe("idle");
    s.send({ type: "pointer-leave" }); s.send({ type: "pointer-enter" }); s.advance(D.enterDelayMs);
    expect(s.mode).toBe("expanded");
    s.send({ type: "pin" }); s.send({ type: "esc" }); expect(s.state.pinned).toBe(false);
  });
  it("Esc phát release-keyboard khi đóng", () => {
    const s = new Sim();
    s.send({ type: "pointer-enter" }); s.advance(D.enterDelayMs);
    expect(s.send({ type: "esc" })).toContainEqual({ type: "release-keyboard" });
  });
  it("hotkey-toggle: đóng → ghim mở; mở → thu", () => {
    const s = new Sim();
    s.send({ type: "hotkey-toggle" }); expect(s.mode).toBe("pinned");
    s.send({ type: "hotkey-toggle" }); expect(s.mode).toBe("idle");
    s.send({ type: "pointer-enter" }); s.advance(D.enterDelayMs);
    s.send({ type: "hotkey-toggle" }); expect(s.mode).toBe("idle");
  });
});

describe("island-state: effect hit-region / notify-renderer", () => {
  it("phát set-hit-region và notify-renderer đúng lúc đổi chế độ, không phát lặp", () => {
    const s = new Sim();
    s.send(act("m", 1));
    s.send({ type: "pointer-enter" });
    s.advance(D.enterDelayMs);
    const regions = s.effects.filter((e) => e.type === "set-hit-region").map((e) => (e as { region: string }).region);
    expect(regions).toEqual(["pill", "panel"]);
    const notes = s.effects.filter((e) => e.type === "notify-renderer");
    expect(notes).toHaveLength(2);
    expect(notes[1]).toMatchObject({ mode: "expanded", prev: "compact" });
    expect(s.send({ type: "heartbeat" }).filter((e) => e.type === "notify-renderer" || e.type === "set-hit-region")).toHaveLength(0);
  });
  it("display-change: phát reposition, bỏ giả định về chuột", () => {
    const s = new Sim();
    expect(s.send({ type: "display-change" })).toContainEqual({ type: "reposition" });
  });
});

describe("island-state: thuần túy", () => {
  it("không sửa state đầu vào và cùng đầu vào cho cùng kết quả", () => {
    const s0 = deepFreeze(createIslandState(0));
    const ev: IslandEvent = { type: "pointer-enter" };
    const a = transition(s0, ev, 10), b = transition(s0, ev, 10);
    expect(a).toEqual(b);
    expect(s0.pointer).toBe(false);
  });
  it("sự kiện timeout lạ / cũ bị bỏ qua", () => {
    const s0 = createIslandState(0);
    const r = transition(s0, { type: "timeout", id: "khong-co" }, 5);
    expect(r.state.mode).toBe("idle");
    expect(r.effects.filter((e) => e.type !== "notify-renderer")).toEqual([]);
  });
  it("timeout đến sớm (chưa tới hạn) thì hẹn lại phần còn lại, không thu sớm", () => {
    const a = transition(createIslandState(0), { type: "pointer-enter" }, 0);
    const early = transition(a.state, { type: "timeout", id: "hover-in" }, 10);
    expect(early.state.mode).toBe("idle");
    expect(early.effects).toContainEqual({ type: "arm-timer", id: "hover-in", ms: D.enterDelayMs - 10 });
  });
});

describe("island-state: tái hiện lỗi 'kẹt ở trạng thái bung'", () => {
  /** Lỗi gốc: cửa sổ không focus + xuyên chuột nên Windows không gửi mouseout; pointer-leave bị nuốt. */
  const openAndSwallowLeave = (cfg: Partial<IslandConfig> = {}) => {
    const s = new Sim(cfg);
    s.swallow.add("pointer-leave");
    s.send({ type: "pointer-enter" }); s.advance(D.enterDelayMs);
    expect(s.mode).toBe("expanded");
    s.send({ type: "pointer-leave" }); // bị nuốt
    return s;
  };
  it("pointer-leave bị nuốt: không có gì khác thì island còn bung (đây chính là lỗi) ...", () => {
    const s = openAndSwallowLeave();
    s.advance(D.watchdogMs - 1000);
    expect(s.mode).toBe("expanded");
  });
  it("... nhưng pointer-out từ tiến trình chính thu lại sau trễ thoát", () => {
    const s = openAndSwallowLeave();
    s.advance(5000);
    s.send({ type: "pointer-out" });
    s.advance(D.leaveDelayMs - 1); expect(s.mode).toBe("expanded");
    s.advance(1); expect(s.mode).toBe("idle");
  });
  it("pointer-out lặp 3 lần (như vòng 120 ms) không kéo dài hẹn thoát", () => {
    const s = openAndSwallowLeave();
    s.send({ type: "pointer-out" }); s.advance(120);
    s.send({ type: "pointer-out" }); s.advance(120);
    s.send({ type: "pointer-out" }); s.advance(D.leaveDelayMs - 240);
    expect(s.mode).toBe("idle");
  });
  it("pointer-out cũng bị nuốt: watchdog thu về sau N giây không có bằng chứng người dùng", () => {
    const s = openAndSwallowLeave();
    s.swallow.add("pointer-out");
    s.advance(D.watchdogMs - 1); expect(s.mode).toBe("expanded");
    s.advance(1); expect(s.mode).toBe("idle");
  });
  it("watchdog về compact (không phải idle) nếu còn hoạt động", () => {
    const s = openAndSwallowLeave();
    s.send(act("agents:running", 1));
    s.advance(D.watchdogMs); expect(s.mode).toBe("compact");
  });
  it("chuột thật còn trong island và có di chuyển (heartbeat) thì watchdog không thu", () => {
    const s = new Sim();
    s.send({ type: "pointer-enter" }); s.advance(D.enterDelayMs);
    for (let i = 0; i < 20; i++) { s.advance(D.watchdogMs / 3); s.send({ type: "pointer-move" }); }
    expect(s.mode).toBe("expanded");
  });
  it("chuột đứng yên quá N giây bị thu, nhúc nhích lại thì tự bung lại (pointer-move coi như vào)", () => {
    const s = new Sim();
    s.send({ type: "pointer-enter" }); s.advance(D.enterDelayMs);
    s.advance(D.watchdogMs); expect(s.mode).toBe("idle");
    s.send({ type: "pointer-move" }); s.advance(D.enterDelayMs); expect(s.mode).toBe("expanded");
  });
  it("focus giữ mở lâu hơn watchdog nhưng không vô hạn (blur bị nuốt vẫn thu)", () => {
    const s = new Sim();
    s.swallow.add("pointer-leave"); s.swallow.add("blur");
    s.send({ type: "pointer-enter" }); s.advance(D.enterDelayMs);
    s.send({ type: "focus" });
    s.advance(D.watchdogMs * 2); expect(s.mode).toBe("expanded");
    s.advance(D.focusIdleMs); expect(s.mode).toBe("idle");
  });
  it("gõ phím liên tục (heartbeat) khi có focus thì không bị thu", () => {
    const s = new Sim();
    s.send({ type: "pointer-enter" }); s.advance(D.enterDelayMs); s.send({ type: "focus" });
    for (let i = 0; i < 30; i++) { s.advance(D.focusIdleMs / 3); s.send({ type: "heartbeat" }); }
    expect(s.mode).toBe("expanded");
  });
  it("bộ hẹn bị mất hẳn (setTimeout không chạy): sự kiện bất kỳ kế tiếp vẫn kích hoạt thu về", () => {
    const s = new Sim();
    s.loseTimers = true;
    s.send({ type: "pointer-enter" });
    // hẹn vào bị mất: tự gọi timeout theo đồng hồ để vào được trạng thái bung
    s.now += D.enterDelayMs; s.send({ type: "timeout" });
    expect(s.mode).toBe("expanded");
    s.now += D.watchdogMs + 1;
    s.send({ type: "display-change" });
    expect(s.mode).toBe("idle");
  });
  it("đồng hồ hệ thống lùi 1 giờ khi đang bung: không kẹt 1 giờ", () => {
    const s = new Sim();
    s.swallow.add("pointer-leave");
    s.send({ type: "pointer-enter" }); s.advance(D.enterDelayMs);
    s.send({ type: "pointer-leave" });
    // now lùi 1 giờ rồi người gọi chuyển tiếp bằng sự kiện khác
    s.now -= 3_600_000;
    s.send({ type: "heartbeat" });
    s.advance(D.watchdogMs + 1);
    expect(s.mode).toBe("idle");
  });
});

// ---- Test thuộc tính (property-style) với PRNG có seed cố định, không dùng thư viện ----
function mulberry32(a: number) {
  return () => { a |= 0; a = (a + 0x6d2b79f5) | 0; let t = Math.imul(a ^ (a >>> 15), 1 | a); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };
}
const KEYS = ["a", "b", "c", "d"];
function randomEvent(r: () => number): IslandEvent {
  const pick = <T,>(xs: readonly T[]): T => xs[Math.floor(r() * xs.length)]!;
  const k = r();
  if (k < 0.3) return pick<IslandEvent>([
    { type: "pointer-enter" }, { type: "pointer-leave" }, { type: "pointer-out" }, { type: "pointer-move" }, { type: "click" },
  ]);
  if (k < 0.4) return pick<IslandEvent>([{ type: "esc" }, { type: "hotkey-toggle" }, { type: "pin" }, { type: "unpin" }]);
  if (k < 0.58) return { type: "activity", key: pick(KEYS), priority: pick([0, 1, 2, 3, 4] as const), persistent: r() < 0.5, ...(r() < 0.3 ? { ttlMs: 500 + Math.floor(r() * 20_000) } : {}) };
  if (k < 0.66) return r() < 0.5 ? { type: "activity-clear", key: pick(KEYS) } : { type: "activity-clear" };
  if (k < 0.74) return pick<IslandEvent>([{ type: "fullscreen-on" }, { type: "fullscreen-off" }, { type: "display-change" }]);
  if (k < 0.82) return pick<IslandEvent>([{ type: "drag-start" }, { type: "drag-end" }]);
  if (k < 0.9) return pick<IslandEvent>([{ type: "focus" }, { type: "blur" }, { type: "heartbeat" }, { type: "expand-full" }, { type: "shrink-full" }]);
  return { type: "timeout" };
}
function randomAdvance(r: () => number): number {
  const k = r();
  if (k < 0.5) return Math.floor(r() * 300);
  if (k < 0.85) return Math.floor(r() * 3000);
  if (k < 0.97) return Math.floor(r() * 40_000);
  return 60_000 + Math.floor(r() * 600_000);
}
/** Chạy một chuỗi ngẫu nhiên có nuốt sự kiện; trả Sim ở cuối. */
function runRandom(seed: number, steps: number, opts: { swallowLeave?: number; swallowOut?: number; loseTimers?: boolean } = {}): Sim {
  const r = mulberry32(seed);
  const s = new Sim({ enterDelayMs: r() < 0.5 ? 120 : 400, openOnHover: r() < 0.8 });
  s.loseTimers = !!opts.loseTimers;
  for (let i = 0; i < steps; i++) {
    const ev = randomEvent(r);
    const dropLeave = ev.type === "pointer-leave" && r() < (opts.swallowLeave ?? 0);
    const dropOut = ev.type === "pointer-out" && r() < (opts.swallowOut ?? 0);
    if (!dropLeave && !dropOut) s.send(ev);
    if (opts.loseTimers) { s.now += randomAdvance(r); if (r() < 0.3) s.send({ type: "timeout" }); } else s.advance(randomAdvance(r));
  }
  return s;
}
const SEEDS = Array.from({ length: 250 }, (_, i) => 1000 + i * 7919);
const QUIET = D.focusIdleMs + D.watchdogMs + D.leaveDelayMs + D.transientTtlMs + 5000;
const isOpenMode = (m: IslandMode) => m === "expanded" || m === "full";

describe("island-state: test thuộc tính (seed cố định)", () => {
  it("mọi chuỗi sự kiện ngẫu nhiên: trạng thái luôn hợp lệ (bất biến được kiểm sau mỗi bước trong Sim.send)", () => {
    for (const seed of SEEDS) runRandom(seed, 80, { swallowLeave: 0.3, swallowOut: 0.2 });
  });
  it("sau pointer-out + đủ thời gian: luôn về idle/compact, trừ pinned / alert / hidden(fullscreen)", () => {
    for (const seed of SEEDS) {
      const s = runRandom(seed, 60, { swallowLeave: 0.5, swallowOut: 0.5 });
      s.send({ type: "pointer-out" });
      s.advance(QUIET);
      const st = s.state;
      const urgent = st.activities.some((a) => a.priority === 4);
      const expectOneOf: IslandMode[] = st.pinned ? ["pinned"] : st.fullscreen ? ["hidden"] : urgent ? ["alert"] : ["idle", "compact"];
      expect(expectOneOf, `seed ${seed}: mode=${st.mode}`).toContain(st.mode);
    }
  });
  it("không bao giờ kẹt expanded/full mãi: im lặng đủ lâu (mọi leave/out bị nuốt) thì thu", () => {
    for (const seed of SEEDS) {
      const s = runRandom(seed, 60, { swallowLeave: 1, swallowOut: 1 });
      s.advance(QUIET);
      expect(isOpenMode(s.mode), `seed ${seed}: mode=${s.mode}`).toBe(false);
      // sống thêm nhiều giờ nữa vẫn không tự bung
      s.advance(10 * 3_600_000);
      expect(isOpenMode(s.mode), `seed ${seed} sau 10 giờ`).toBe(false);
    }
  });
  it("bộ hẹn mất hẳn nhưng còn sự kiện bất kỳ về sau: vẫn không kẹt bung", () => {
    for (const seed of SEEDS) {
      const s = runRandom(seed, 60, { swallowLeave: 1, swallowOut: 1, loseTimers: true });
      s.now += QUIET; s.send({ type: "display-change" });
      expect(isOpenMode(s.mode), `seed ${seed}: mode=${s.mode}`).toBe(false);
    }
  });
  it("expanded/full luôn có bộ canh watchdog; pinned/alert/idle/compact/hidden không giữ bộ hẹn chuột", () => {
    for (const seed of SEEDS.slice(0, 80)) {
      const r = mulberry32(seed);
      const s = new Sim();
      for (let i = 0; i < 80; i++) {
        s.send(randomEvent(r)); s.advance(randomAdvance(r));
        if (isOpenMode(s.mode)) expect(s.state.timers.watchdog).toBeGreaterThan(0);
        else expect(s.state.timers.watchdog).toBeUndefined();
      }
    }
  });
  it("xác định: cùng seed cho cùng kết quả", () => {
    expect(runRandom(4242, 80, { swallowLeave: 0.3 }).state).toEqual(runRandom(4242, 80, { swallowLeave: 0.3 }).state);
  });
});
