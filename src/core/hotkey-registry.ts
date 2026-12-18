import { isValidAccelerator, sameAccelerator } from "./hotkey";

/**
 * Bộ điều phối phím tắt toàn cục (thuần, bơm `globalShortcut` giả được trong test).
 * Khác bản cũ (unregisterAll + đăng ký lại mọi lần lưu cài đặt, có khoảng trống mọi phím đều chết):
 *  - sync() chỉ gỡ/đăng ký phần THAY ĐỔI; phím không đổi và vẫn còn hiệu lực thì giữ nguyên (chỉ thay hàm xử lý mới nhất).
 *  - mỗi phím có trạng thái thật: registered / conflict / invalid / duplicate / disabled / empty (đọc lại bằng isRegistered).
 *  - chống nhấn dồn: sự kiện của CÙNG một phím cách nhau < minGapMs bị bỏ (phím giữ lặp tự động); lần nhấn thật cách xa vẫn qua.
 */
export interface GlobalShortcutLike {
  register(accelerator: string, cb: () => void): boolean;
  unregister(accelerator: string): void;
  isRegistered(accelerator: string): boolean;
}

export type HotkeyState = "registered" | "conflict" | "invalid" | "duplicate" | "disabled" | "empty";

export interface HotkeySpec {
  id: string;
  accelerator: string;
  /** false: chức năng đang tắt (module/feature tắt) nên không đăng ký. */
  enabled: boolean;
  /** Lý do tắt (hiện ở Cài đặt). */
  offReason?: string;
  run(): void;
}

export interface HotkeyStatus { id: string; accelerator: string; state: HotkeyState; reason?: string }

export interface HotkeyRegistryDeps {
  gs: GlobalShortcutLike;
  now(): number;
  log?(m: string): void;
  /** Khoảng tối thiểu giữa hai sự kiện của cùng một phím (ms). */
  minGapMs?: number;
}

export interface HotkeyRegistry {
  sync(specs: HotkeySpec[]): void;
  status(): HotkeyStatus[];
  /** Đọc lại trạng thái thật từ hệ điều hành (isRegistered), thử đăng ký lại phím đang lỗi. */
  verify(): HotkeyStatus[];
  /** Chạy đúng hàm xử lý của phím (như người dùng nhấn), không qua chống dồn. false nếu không có/không đăng ký. */
  trigger(id: string): boolean;
  /** Danh sách phím không dùng được (conflict/invalid) để cảnh báo cũ. */
  failedAccelerators(): string[];
  /** Nhả mọi phím của bộ này (đang ghi phím mới / thoát). Gọi sync() sau đó để đăng ký lại. */
  releaseAll(): void;
}

export function createHotkeyRegistry(d: HotkeyRegistryDeps): HotkeyRegistry {
  const gap = d.minGapMs ?? 180;
  const log = d.log ?? (() => {});
  /** accelerator đã đăng ký bởi bộ này → id đang giữ. */
  const owned = new Map<string, string>();
  const runners = new Map<string, () => void>();
  const lastSeen = new Map<string, number>();
  let statuses: HotkeyStatus[] = [];
  let specsNow: HotkeySpec[] = [];

  const handler = (id: string) => () => {
    const t = d.now();
    const prev = lastSeen.get(id);
    lastSeen.set(id, t);
    if (prev !== undefined && t - prev < gap) return;
    try { runners.get(id)?.(); } catch (e) { log(`[hotkey] ${id}: ${(e as Error).message}`); }
  };

  const unregister = (acc: string) => { try { d.gs.unregister(acc); } catch { /* bỏ qua */ } owned.delete(acc); };
  const keyOf = (acc: string) => [...owned.keys()].find((k) => sameAccelerator(k, acc));

  function sync(specs: HotkeySpec[]): void {
    specsNow = specs;
    const wanted = new Map<string, HotkeySpec>(); // accelerator chuẩn → spec đầu tiên giữ nó
    const out: HotkeyStatus[] = [];
    for (const s of specs) {
      const base = { id: s.id, accelerator: s.accelerator };
      runners.set(s.id, s.run);
      if (!s.accelerator) { out.push({ ...base, state: "empty" }); continue; }
      if (!s.enabled) { out.push({ ...base, state: "disabled", reason: s.offReason }); continue; }
      if (!isValidAccelerator(s.accelerator)) { out.push({ ...base, state: "invalid", reason: "invalid" }); continue; }
      const dup = [...wanted.values()].find((w) => sameAccelerator(w.accelerator, s.accelerator));
      if (dup) { out.push({ ...base, state: "duplicate", reason: dup.id }); continue; }
      wanted.set(s.id, s);
      out.push({ ...base, state: "registered" }); // tạm; hạ cấp ở dưới nếu đăng ký thất bại
    }
    // Gỡ phím không còn được cần (đổi phím / tắt chức năng).
    for (const acc of [...owned.keys()]) {
      if (![...wanted.values()].some((w) => w.accelerator === acc && owned.get(acc) === w.id)) unregister(acc);
    }
    for (const s of wanted.values()) {
      const st = out.find((o) => o.id === s.id)!;
      const have = keyOf(s.accelerator);
      if (have && owned.get(have) === s.id) {
        let live = false;
        try { live = d.gs.isRegistered(have); } catch { /* bỏ qua */ }
        if (live) continue; // không đổi và còn hiệu lực
        unregister(have);
      }
      let ok = false;
      try { ok = d.gs.register(s.accelerator, handler(s.id)); } catch { ok = false; }
      if (ok) owned.set(s.accelerator, s.id);
      else { st.state = "conflict"; st.reason = "taken"; log(`[hotkey] không đăng ký được ${s.id}: ${s.accelerator}`); }
    }
    statuses = out;
  }

  const api: HotkeyRegistry = {
    sync,
    status: () => statuses.map((s) => ({ ...s })),
    verify() {
      // Thử lại phím lỗi (ứng dụng chiếm phím có thể đã thoát) và phát hiện phím bị gỡ từ bên ngoài.
      sync(specsNow);
      return api.status();
    },
    trigger(id) {
      const st = statuses.find((s) => s.id === id);
      const fn = runners.get(id);
      if (!st || st.state !== "registered" || !fn) return false;
      try { fn(); } catch (e) { log(`[hotkey] ${id}: ${(e as Error).message}`); return false; }
      return true;
    },
    failedAccelerators: () => statuses.filter((s) => s.state === "conflict" || s.state === "invalid").map((s) => s.accelerator),
    releaseAll() {
      for (const acc of [...owned.keys()]) unregister(acc);
      statuses = statuses.map((s) => (s.state === "registered" ? { ...s, state: "conflict", reason: "released" } : s));
    },
  };
  return api;
}

/** Gợi ý vài tổ hợp ít đụng ứng dụng khác, bỏ các tổ hợp đã dùng. */
export function suggestAccelerators(taken: string[], max = 3): string[] {
  const pool = ["CommandOrControl+Alt+K", "CommandOrControl+Alt+G", "CommandOrControl+Alt+W", "CommandOrControl+Alt+Space", "CommandOrControl+Alt+Shift+K", "CommandOrControl+Alt+Shift+G", "CommandOrControl+Alt+Shift+J", "CommandOrControl+Alt+Shift+Space", "CommandOrControl+Alt+F10", "CommandOrControl+Alt+F11"];
  return pool.filter((p) => !taken.some((t) => t && sameAccelerator(t, p))).slice(0, max);
}
