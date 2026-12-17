/**
 * Máy trạng thái theo dõi tải xuống (thuần): nhận sự kiện tên tệp + kết quả `stat`, quyết định đẩy/gỡ activity.
 * Không fs, không timer: đồng hồ và `stat` truyền vào; bên ngoài đặt timer theo `nextWake()` và gọi `tick()`.
 * Chỉ stat tệp có tên trong sự kiện (không quét thư mục).
 *
 * Vòng đời một tệp: partial xuất hiện → "active" (activity progress không xác định, subtitle = kích thước)
 *   → partial biến mất: thử tên cuối (bỏ đuôi) / tên cuối vừa thấy gần đây → "done" (status "Đã tải xong")
 *   → không thấy tên cuối trong DL_GRACE_MS → coi là bị xóa, gỡ activity.
 * Chrome đổi "Unconfirmed N.crdownload" thành "<tên>.crdownload" khi biết tên: partial mới xuất hiện khi partial cũ đang chờ → kế thừa id.
 */
import type { LiveActivityInput } from "./m9-types";
import {
  DL_DONE_EXPIRES_SEC, DL_GRACE_MS, DL_MAX_ACTIVITIES, DL_MAX_TRACKED, DL_PROGRESS_EXPIRES_SEC, DL_STAT_MIN_MS, DL_UPDATE_MS,
  classifyDownloadName, displayName, dlDoneTitle, dlMoreTitle, dlTitleUnknown, formatBytes, planDisplay,
} from "./lai-dl-core";

export interface DlSink {
  /** true = đã nhận. false (quá hạn mức, bị từ chối…) → thử lại sau, không ném. */
  push(input: LiveActivityInput): boolean;
  remove(id: string): void;
}
export interface DlTrackerOptions {
  /** Kích thước tệp thường nếu tồn tại; null nếu không có/không phải tệp/lỗi. */
  stat(name: string): number | null;
  now(): number;
  maxActivities?: number;
}

type State = "active" | "vanished" | "done";
interface Dl {
  id: string;
  partial: string;
  base: string;
  size: number;
  state: State;
  startedAt: number;
  lastStatAt: number;
  vanishedAt: number;
  doneAt: number;
  finalName: string | null;
}

const MORE_ID = "dl:more";
const RECENT_FINALS_MAX = 8;

export class DownloadTracker {
  private readonly byPartial = new Map<string, Dl>();
  private done: Dl[] = [];
  private recentFinals: Array<{ name: string; at: number }> = [];
  private readonly pushedSig = new Map<string, string>();
  private readonly lastAttempt = new Map<string, number>();
  private readonly pushedTitle = new Map<string, string>();
  /** Tên cuối vừa dùng để hoàn tất một tệp: sự kiện đổi tên tới tên đó đến sau không được tính cho tệp khác. */
  private consumed = new Map<string, number>();
  private seq = 0;
  private lastTick = 0;
  private pendingWake = Infinity;
  private readonly max: number;

  constructor(private readonly sink: DlSink, private readonly o: DlTrackerOptions) {
    this.max = Math.max(1, Math.floor(o.maxActivities ?? DL_MAX_ACTIVITIES));
  }

  /** Có việc đang chờ (tệp tải dở hoặc chờ tên cuối)? Không → bên ngoài PHẢI tắt timer. */
  busy(): boolean { return this.byPartial.size > 0; }
  activeCount(): number { let n = 0; for (const d of this.byPartial.values()) if (d.state === "active") n++; return n; }

  /** Một sự kiện fs.watch. `eventType`: "rename" (tạo/xóa/đổi tên) hoặc "change" (ghi). */
  onEvent(eventType: string, filename: string | null): void {
    if (filename === null) return;
    const c = classifyDownloadName(filename);
    if (c.kind === "ignore") return;
    const now = this.o.now();
    if (c.kind === "partial") this.onPartial(filename, c.base, eventType, now);
    else if (eventType === "rename") this.onFinal(filename, now);
    this.render(now);
  }

  /** Gọi khi tới `nextWake()`: kiểm lại kích thước tệp đang tải, hết hạn chờ tên cuối, đẩy cập nhật bị gộp. */
  tick(): void {
    const now = this.o.now();
    this.lastTick = now;
    for (const d of [...this.byPartial.values()]) {
      if (d.state === "active") {
        const s = this.o.stat(d.partial);
        d.lastStatAt = now;
        if (s === null) this.vanish(d, now);
        else d.size = s;
      } else if (d.state === "vanished" && now - d.vanishedAt >= DL_GRACE_MS) {
        this.byPartial.delete(d.partial); // bị xóa/hủy: render() gỡ activity
      }
    }
    this.render(now);
  }

  /** Mốc (epoch ms) cần gọi `tick()` tiếp theo; null = rảnh, không cần timer. */
  nextWake(): number | null {
    if (!this.busy()) return null;
    let w = this.pendingWake;
    for (const d of this.byPartial.values()) {
      w = Math.min(w, d.state === "active" ? this.lastTick + DL_UPDATE_MS : d.vanishedAt + DL_GRACE_MS);
    }
    return Number.isFinite(w) ? w : null;
  }

  /** Gỡ mọi activity đã đẩy và quên hết trạng thái. */
  dispose(): void {
    for (const id of [...this.pushedSig.keys(), ...this.lastAttempt.keys()].filter((v, i, a) => a.indexOf(v) === i)) {
      try { this.sink.remove(id); } catch { /* bỏ qua */ }
    }
    this.pushedSig.clear(); this.lastAttempt.clear(); this.pushedTitle.clear(); this.consumed.clear(); this.byPartial.clear(); this.done = []; this.recentFinals = []; this.pendingWake = Infinity;
  }

  // ───────────── nội bộ ─────────────
  private onPartial(name: string, base: string, eventType: string, now: number): void {
    const cur = this.byPartial.get(name);
    // Sự kiện ghi dồn dập: bỏ qua nếu vừa stat xong (tick sẽ cập nhật kích thước).
    if (cur?.state === "active" && eventType === "change" && now - cur.lastStatAt < DL_STAT_MIN_MS) return;
    const size = this.o.stat(name);
    if (size === null) { if (cur && cur.state === "active") this.vanish(cur, now); return; }
    if (cur) {
      cur.size = size; cur.lastStatAt = now;
      if (cur.state === "vanished") cur.state = "active"; // tạo lại cùng tên
      return;
    }
    if (this.byPartial.size >= DL_MAX_TRACKED) return;
    // Kế thừa danh tính của tệp vừa biến mất chưa rõ tên cuối (Chrome đổi tên tạm → tên thật).
    const prev = [...this.byPartial.values()].filter((d) => d.state === "vanished").sort((a, b) => a.vanishedAt - b.vanishedAt)[0];
    if (!this.busy()) this.lastTick = now;
    if (prev) {
      this.byPartial.delete(prev.partial);
      this.byPartial.set(name, { ...prev, partial: name, base, size, state: "active", lastStatAt: now });
      return;
    }
    this.byPartial.set(name, { id: `dl:${++this.seq}`, partial: name, base, size, state: "active", startedAt: now, lastStatAt: now, vanishedAt: 0, doneAt: 0, finalName: null });
  }

  private onFinal(name: string, now: number): void {
    const used = this.consumed.get(name);
    if (used !== undefined && now - used < DL_GRACE_MS) return;
    this.recentFinals = [...this.recentFinals.filter((r) => now - r.at < DL_GRACE_MS && r.name !== name), { name, at: now }].slice(-RECENT_FINALS_MAX);
    const v = [...this.byPartial.values()].filter((d) => d.state === "vanished").sort((a, b) => a.vanishedAt - b.vanishedAt)[0];
    if (v && this.o.stat(name) !== null) { this.recentFinals = this.recentFinals.filter((r) => r.name !== name); this.complete(v, name, now); }
  }

  /** Tệp tải dở biến mất: tên cuối đoán được → xong; vừa thấy tên cuối đổi tên tới → xong; chưa rõ → chờ DL_GRACE_MS. */
  private vanish(d: Dl, now: number): void {
    d.state = "vanished"; d.vanishedAt = now;
    if (d.base && d.base !== d.partial && this.o.stat(d.base) !== null) { this.complete(d, d.base, now); return; }
    for (const r of [...this.recentFinals].reverse()) {
      if (now - r.at < DL_GRACE_MS && this.o.stat(r.name) !== null) { this.recentFinals = this.recentFinals.filter((x) => x !== r); this.complete(d, r.name, now); return; }
    }
  }

  private complete(d: Dl, finalName: string, now: number): void {
    this.byPartial.delete(d.partial);
    d.state = "done"; d.doneAt = now; d.finalName = finalName;
    this.recentFinals = this.recentFinals.filter((r) => r.name !== finalName);
    this.consumed.set(finalName, now);
    for (const [k, at] of this.consumed) if (now - at >= DL_GRACE_MS) this.consumed.delete(k);
    this.done = [d, ...this.done].slice(0, 16);
  }

  private activityFor(d: Dl, now: number): LiveActivityInput {
    if (d.state === "done") {
      const name = displayName(d.finalName ?? d.base);
      const left = Math.max(1, Math.min(DL_DONE_EXPIRES_SEC, Math.ceil((d.doneAt + DL_DONE_EXPIRES_SEC * 1000 - now) / 1000)));
      return { id: d.id, kind: "status", title: dlDoneTitle, ...(name ? { subtitle: name } : {}), tone: "done", priority: "low", expiresIn: left, privacy: "private" };
    }
    const name = displayName(d.base);
    return { id: d.id, kind: "progress", title: name ?? dlTitleUnknown, subtitle: formatBytes(d.size), progress: null, tone: "run", priority: "low", expiresIn: DL_PROGRESS_EXPIRES_SEC, privacy: "private" };
  }

  /** Tính tập activity mong muốn rồi đồng bộ (gỡ cái thừa, đẩy cái mới/đổi). Cập nhật tiến độ gộp tối đa mỗi DL_UPDATE_MS/activity. */
  private render(now: number): void {
    this.done = this.done.filter((d) => now - d.doneAt < DL_DONE_EXPIRES_SEC * 1000);
    const active = [...this.byPartial.values()].sort((a, b) => a.startedAt - b.startedAt);
    const { show, more } = planDisplay(active, this.done, this.max);
    const want = new Map<string, LiveActivityInput>();
    for (const d of show) want.set(d.id, this.activityFor(d, now));
    if (more > 0) want.set(MORE_ID, { id: MORE_ID, kind: "progress", title: dlMoreTitle(more), progress: null, tone: "run", priority: "low", expiresIn: DL_PROGRESS_EXPIRES_SEC, privacy: "private" });

    for (const id of [...this.pushedSig.keys()]) {
      if (!want.has(id)) {
        try { this.sink.remove(id); } catch { /* bỏ qua */ }
        this.pushedSig.delete(id); this.lastAttempt.delete(id); this.pushedTitle.delete(id);
      }
    }
    this.pendingWake = Infinity;
    for (const [id, input] of want) {
      // Chữ ký bỏ expiresIn của tệp đã xong (giảm dần theo thời gian, không phải thay đổi nội dung).
      const sig = JSON.stringify(input.kind === "status" ? { ...input, expiresIn: 0 } : input);
      if (this.pushedSig.get(id) === sig) continue;
      const last = this.lastAttempt.get(id);
      // Chỉ thay đổi kích thước mới bị gộp; đổi tên hiển thị hoặc sang "đã xong" đẩy ngay.
      const due = last === undefined || input.kind === "status" || this.pushedTitle.get(id) !== input.title || now - last >= DL_UPDATE_MS;
      if (!due) { this.pendingWake = Math.min(this.pendingWake, (last as number) + DL_UPDATE_MS); continue; }
      this.lastAttempt.set(id, now);
      let ok = false;
      try { ok = this.sink.push(input); } catch { ok = false; }
      if (ok) { this.pushedSig.set(id, sig); this.pushedTitle.set(id, input.title); }
      else this.pendingWake = Math.min(this.pendingWake, now + DL_UPDATE_MS); // bị từ chối: thử lại sau, không dồn
    }
  }
}
