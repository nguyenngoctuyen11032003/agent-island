import { isValidAccelerator } from "./hotkey";
import type { DisplayFacts, DisplayFact, HookAgentFacts, HotkeyFact, HotkeysFacts } from "./trouble-eval";

/**
 * Khắc phục sự cố: bộ dựng "sự kiện" từ dữ liệu THÔ đã đọc ở main (screen, adapters:status, globalShortcut…). Thuần: mọi đầu vào truyền vào,
 * không electron/node, không đồng hồ ngầm. Phần gọi API thật nằm ở src/main/features/trouble.ts.
 */

const rec = (v: unknown): Record<string, unknown> => (v && typeof v === "object" && !Array.isArray(v) ? (v as Record<string, unknown>) : {});
const str = (v: unknown): string => (typeof v === "string" ? v.trim() : "");

// ---------------------------------------------------------------- Phím tắt

/** Phím tắt toàn cục app có thể đăng ký, theo cài đặt hiện tại. `modOn(id)` = module bật. Khóa là tên trường cài đặt (hiển thị bằng i18n `key_<khóa>`). */
export function hotkeyList(settings: Record<string, unknown>, modOn: (id: string) => boolean, platform: string = "win32"): Array<{ key: string; accelerator: string; active: boolean }> {
  const features = rec(settings.features);
  const lnc = rec(features.lnc);
  const assistant = modOn("assistant");
  const list: Array<{ key: string; accelerator: string; active: boolean }> = [
    { key: "hotkey", accelerator: str(settings.hotkey), active: true },
    { key: "assistantHotkey", accelerator: str(settings.assistantHotkey), active: assistant },
    { key: "voiceHotkey", accelerator: str(settings.voiceHotkey), active: assistant },
    { key: "liveHotkey", accelerator: str(settings.liveHotkey), active: assistant },
    { key: "launcherHotkey", accelerator: str(settings.launcherHotkey), active: lnc.enabled === true },
    { key: "profileHotkey", accelerator: str(rec(features.profiles).hotkey), active: modOn("profile") },
    { key: "noteHotkey", accelerator: str(rec(features.notes).quickHotkey), active: true },
  ];
  if (platform === "win32") list.push({ key: "focusHotkey", accelerator: str(rec(features.ui).focusHotkey), active: true });
  return list;
}

export function buildHotkeyFacts(
  items: ReadonlyArray<{ key: string; accelerator: string; active: boolean }>,
  failed: readonly string[],
  isRegistered: (acc: string) => boolean | null,
  doubleCtrl: boolean,
): HotkeysFacts {
  const out: HotkeyFact[] = items.map((i) => {
    const valid = !i.accelerator || isValidAccelerator(i.accelerator);
    return { key: i.key, accelerator: i.accelerator, active: i.active, valid, registered: i.active && i.accelerator && valid ? isRegistered(i.accelerator) : null };
  });
  return { items: out, failed: [...failed].filter((x) => typeof x === "string").slice(0, 20), doubleCtrl };
}

// ---------------------------------------------------------------- Màn hình

export interface RawDisplay { id: number; label?: string; primary: boolean; scaleFactor: number; bounds: { x: number; y: number; width: number; height: number }; internal?: boolean }
export interface RawRect { x: number; y: number; width: number; height: number }

/** Màn hình chứa TÂM của cửa sổ; null nếu tâm ở ngoài mọi màn hình (island "mất tích"). */
export function displayContaining(win: RawRect, displays: readonly RawDisplay[]): number | null {
  const cx = win.x + win.width / 2, cy = win.y + win.height / 2;
  const d = displays.find((x) => cx >= x.bounds.x && cx < x.bounds.x + x.bounds.width && cy >= x.bounds.y && cy < x.bounds.y + x.bounds.height);
  return d ? d.id : null;
}

export function buildDisplayFacts(a: {
  island: { alive: boolean; visible: boolean; bounds?: RawRect };
  displays: readonly RawDisplay[];
  choice: DisplayFacts["choice"];
  placed?: { displayId: number; fellBack: boolean } | null;
}): DisplayFacts {
  const displays: DisplayFact[] = a.displays.map((d, i) => ({
    id: d.id, label: (d.label ?? "").trim().slice(0, 60) || `#${i + 1}`, primary: d.primary, scale: d.scaleFactor, w: d.bounds.width, h: d.bounds.height, internal: !!d.internal,
  }));
  return {
    islandAlive: a.island.alive,
    islandVisible: a.island.visible,
    displays,
    choice: a.choice,
    ...(a.placed ? { placedId: a.placed.displayId, fellBack: a.placed.fellBack } : {}),
    islandDisplayId: a.island.alive && a.island.bounds ? displayContaining(a.island.bounds, a.displays) : null,
  };
}

// ---------------------------------------------------------------- Hook

/** Dòng trạng thái adapter (adapters:status) → sự kiện hook. Dữ liệu lạ bị bỏ. */
export function hookAgentFacts(statuses: unknown): HookAgentFacts[] {
  if (!Array.isArray(statuses)) return [];
  const out: HookAgentFacts[] = [];
  for (const x of statuses.slice(0, 20)) {
    const r = rec(x);
    if (typeof r.id !== "string") continue;
    const caps = rec(r.caps);
    const hs = rec(r.hookState);
    out.push({
      id: r.id.slice(0, 30), name: (typeof r.name === "string" && r.name ? r.name : r.id).slice(0, 40),
      found: typeof r.found === "boolean" ? r.found : null,
      canInstall: caps.install === true,
      installed: r.hooksInstalled === true,
      outdated: hs.outdated === true,
      ...(hs.powershell === true ? { powershell: true } : {}),
      ...(typeof r.error === "string" && r.error ? { error: r.error.slice(0, 160) } : {}),
    });
  }
  return out;
}

// ---------------------------------------------------------------- Lấy một mẫu từ tiến trình dò

export interface OneShotDeps<T> {
  /** Bắt đầu nghe; trả hàm dừng. */
  start(onLine: (line: string) => void, onExit: (err: Error) => void): () => void;
  parse(line: string): T | undefined;
  /** Hẹn giờ (truyền vào để test bằng đồng hồ giả). Trả hàm hủy. */
  after(ms: number, fn: () => void): () => void;
  timeoutMs: number;
}

/** Chờ MẪU HỢP LỆ đầu tiên rồi dừng ngay; quá hạn hoặc tiến trình chết → null. Không bao giờ treo, luôn gọi hàm dừng đúng một lần. */
export function sampleOnce<T>(d: OneShotDeps<T>): Promise<T | null> {
  return new Promise((resolve) => {
    let done = false;
    let stop: (() => void) | undefined;
    let cancel: (() => void) | undefined;
    const finish = (v: T | null) => {
      if (done) return;
      done = true;
      try { cancel?.(); } catch { /* bỏ qua */ }
      try { stop?.(); } catch { /* bỏ qua */ }
      resolve(v);
    };
    cancel = d.after(d.timeoutMs, () => finish(null));
    try {
      stop = d.start((line) => { const v = d.parse(line); if (v !== undefined) finish(v); }, () => finish(null));
    } catch { finish(null); return; }
    if (done) { try { stop?.(); } catch { /* bỏ qua */ } }
  });
}
