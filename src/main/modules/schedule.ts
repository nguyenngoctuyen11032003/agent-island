import { join } from "node:path";
import { DATA_DIR } from "../paths";
import { localZone, nextRepeat, realignRepeat, wallOf } from "../../core/rmd-time";
import { redact } from "../../core/redact";
import type { Activity } from "../../core/activity";
import { fragmentOf } from "../settings-fragments";
import notifFragment from "../settings-fragments/notifications";
import type { MainModule, ModuleContext } from "./host";
import { readScheduleFile, writeScheduleFile } from "./small-stores";

/**
 * Lịch nhắc / lịch "hỏi Claude" do bạn xác nhận từ trợ lý. Lưu cục bộ ~/.agent-island/schedules.json.
 * Chỉ chạy khi app đang mở (không có dịch vụ nền): nếu tắt app đúng giờ, lần mở sau sẽ báo "bỏ lỡ".
 */
const FILE = join(DATA_DIR, "schedules.json");

export interface ScheduleItem { id: number; kind: "remind" | "ask"; at: number; text: string; repeat: "none" | "daily"; createdAt: number; /** Giờ gốc của lịch lặp (phút trong ngày). */ wall?: number }
export interface DueItem { id: number; kind: "remind" | "ask"; text: string; firedAt: number; late: boolean; answer?: string; pending?: boolean; error?: string }
export interface ScheduleState { items: ScheduleItem[]; due: DueItem[] }

/**
 * Hoạt động "đến giờ" của một nhắc việc. Nhắc việc do chính người dùng đặt nên mặc định vượt Không làm phiền
 * (breakThrough; tắt được ở Cài đặt › Thông báo & tập trung › "Nhắc việc vượt Không làm phiền").
 */
export function dueActivity(d: DueItem, breakDnd: boolean, lang: "vi" | "en" = "vi"): Omit<Activity, "moduleId"> {
  return {
    key: `due:${d.id}:${d.firedAt}`, priority: 3, persistent: true, createdAt: d.firedAt,
    ...(breakDnd ? { breakThrough: true } : {}),
    summary: { icon: "bell", text: d.pending ? (lang === "en" ? "Asking Claude…" : "Đang hỏi Claude…") : d.text.slice(0, 60), sub: d.answer?.slice(0, 80), tone: "warn" },
    data: { dueId: d.id },
  };
}

export function createSchedule(askOnce: (question: string) => Promise<string>) {
  let items: ScheduleItem[] = [];
  let due: DueItem[] = [];
  let nextId = 1;
  let ctx: ModuleContext | undefined;
  let timer: NodeJS.Timeout | undefined;
  items = readScheduleFile(FILE);
  nextId = Math.max(0, ...items.map((i) => i.id)) + 1;
  const save = () => { writeScheduleFile(FILE, items); };

  const publish = () => {
    if (!ctx) return;
    ctx.setData({ items: [...items].sort((a, b) => a.at - b.at), due } satisfies ScheduleState);
    const live = new Set<string>();
    const breakDnd = fragmentOf(ctx.settings(), notifFragment).remindersBreakDnd;
    for (const d of due) {
      const a = dueActivity(d, breakDnd, ctx.settings().language === "en" ? "en" : "vi");
      live.add(a.key);
      ctx.emit(a);
    }
    for (const k of prevKeys) if (!live.has(k)) ctx.remove(k);
    prevKeys = live;
  };
  let prevKeys = new Set<string>();

  const arm = () => {
    clearTimeout(timer);
    const first = items.reduce<number | undefined>((m, i) => (m === undefined || i.at < m ? i.at : m), undefined);
    if (first === undefined) return;
    timer = setTimeout(fire, Math.min(10 * 60_000, Math.max(250, first - Date.now()))); // tối đa 10 phút một lần xem lại: đồng hồ máy có thể bị chỉnh
  };

  async function fire() {
    const now = Date.now();
    const ready = items.filter((i) => i.at <= now + 500);
    if (!ready.length) { arm(); return; }
    for (const it of ready) {
      const late = now - it.at > 120_000;
      const d: DueItem = { id: it.id, kind: it.kind, text: it.text, firedAt: now, late, pending: it.kind === "ask" };
      due.push(d);
      if (it.repeat === "daily") { it.wall ??= wallOf(localZone, it.at); it.at = nextRepeat(localZone, it.at, Math.max(now, it.at), "daily", it.wall); } // cùng giờ trên đồng hồ, kể cả qua ngày đổi giờ mùa hè
      else items = items.filter((x) => x.id !== it.id);
      ctx?.chime("done");
      if (it.kind === "ask") {
        void askOnce(it.text).then((a) => { d.answer = a; }, (e: Error) => { d.error = e.message; d.answer = `${ctx?.settings().language === "en" ? "Could not ask" : "Không hỏi được"}: ${e.message}`; }).finally(() => { d.pending = false; publish(); });
      }
    }
    save(); publish(); arm();
  }

  const mod: MainModule & {
    add(a: { kind: "remind" | "ask"; at: number; text: string; repeat?: "none" | "daily" }): ScheduleItem;
    remove(id: number): void; dismiss(id: number, firedAt: number): void; list(): ScheduleItem[];
  } = {
    id: "schedule",
    requiredPermissions: ["Không cần quyền hệ điều hành. Lịch lưu trong ~/.agent-island/schedules.json; lịch “hỏi Claude” gửi câu hỏi đã duyệt tới Claude đúng giờ"],
    start(c) {
      ctx = c;
      for (const i of items) if (i.repeat === "daily" && i.wall !== undefined) i.at = realignRepeat(localZone, i.at, "daily", i.wall); // máy đã sang múi giờ khác
      publish(); arm(); if (items.some((i) => i.at <= Date.now())) void fire();
    },
    stop() { clearTimeout(timer); ctx = undefined; },
    add(a) {
      const it: ScheduleItem = { id: nextId++, kind: a.kind, at: a.at, text: redact(a.text), repeat: a.repeat ?? "none", createdAt: Date.now(), ...(a.repeat === "daily" ? { wall: wallOf(localZone, a.at) } : {}) };
      items.push(it); save(); publish(); arm();
      return it;
    },
    remove(id) { items = items.filter((i) => i.id !== id); save(); publish(); arm(); },
    dismiss(id, firedAt) { due = due.filter((d) => !(d.id === id && d.firedAt === firedAt)); publish(); },
    list: () => items,
  };
  return mod;
}
