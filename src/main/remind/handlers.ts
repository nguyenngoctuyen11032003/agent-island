/**
 * Xử lý các kênh `rmd:*` (RMD_CHANNELS): list · add · cancel · snooze · parse. Thuần (không electron): tham số là `unknown`, kiểm chặt ở đây.
 * features/rmd.ts chỉ nối các hàm này vào `f.handle`.
 */
import { MAX_PARSE_CHARS, MAX_REMINDER_TEXT, parseReminder, type Bilingual, type ParseResult } from "../../core/rmd-parse";
import type { Zone } from "../../core/rmd-time";
import { REMINDER_ID_MAX, SNOOZE_DEFAULT_MIN, type RmdAddOptions, type RmdAddResult, type RmdListResult, type RmdNewReminder, type StoredReminder } from "../../core/rmd-types";
import type { RemindService } from "./service";

export interface RmdHandlers {
  list(): RmdListResult;
  add(input: unknown, opts?: unknown): RmdAddResult;
  cancel(id: unknown): { ok: boolean };
  snooze(id: unknown, minutes?: unknown): { ok: boolean; reminder?: StoredReminder };
  parse(text: unknown): ParseResult;
}

const ID_RE = /^[A-Za-z0-9_.:\-]+$/;
const validId = (v: unknown): v is string => typeof v === "string" && v.length > 0 && v.length <= REMINDER_ID_MAX && ID_RE.test(v);
const msg = (vi: string, en: string): Bilingual => ({ vi, en });

export function createRmdHandlers(deps: { service: RemindService; now: () => number; zone?: Zone }): RmdHandlers {
  const { service } = deps;
  const parse = (text: unknown): ParseResult => parseReminder(text, { now: deps.now(), zone: deps.zone });

  /** Đối tượng thay cho câu tự nhiên: chỉ nhận các khóa đã biết, kiểu chặt. */
  function readObject(o: Record<string, unknown>): RmdNewReminder | undefined {
    if (typeof o.text !== "string") return undefined;
    const t = o.trigger as Record<string, unknown> | null | undefined;
    if (!t || typeof t !== "object") return undefined;
    let trigger: RmdNewReminder["trigger"];
    if (t.kind === "time" && typeof t.at === "number" && Number.isFinite(t.at)) trigger = { kind: "time", at: t.at };
    else if (t.kind === "app" && typeof t.app === "string" && t.app.length <= 200) trigger = { kind: "app", app: t.app };
    else return undefined;
    const rep = o.repeat;
    const out: RmdNewReminder = { text: o.text.slice(0, MAX_REMINDER_TEXT + 1), trigger };
    if (rep === "once" || rep === "daily" || rep === "weekdays") out.repeat = rep;
    return out;
  }

  return {
    list: () => service.list(),

    add(input, rawOpts) {
      const opts: RmdAddOptions = rawOpts && typeof rawOpts === "object" ? { confirm: (rawOpts as { confirm?: unknown }).confirm === true } : {};
      if (typeof input === "string") {
        if (input.length > MAX_PARSE_CHARS * 2) return { ok: false, code: "too-long", message: msg(`Câu quá dài (tối đa ${MAX_PARSE_CHARS} ký tự).`, `That is too long (at most ${MAX_PARSE_CHARS} characters).`) };
        const p = parse(input);
        if (!p.ok) return { ok: false, code: p.code, message: p.message };
        if (p.needsConfirm && !opts.confirm) {
          return { ok: false, code: "needs-confirm", message: p.note ? { vi: p.note.vi, en: p.note.en } : msg("Hãy xem lại và xác nhận.", "Please review and confirm."), parsed: p };
        }
        const r = service.add({ text: p.text, trigger: p.trigger, repeat: p.repeat });
        return r.ok ? { ok: true, reminder: r.reminder, parsed: p } : { ok: false, code: r.code, message: r.message, parsed: p };
      }
      if (input && typeof input === "object" && !Array.isArray(input)) {
        const n = readObject(input as Record<string, unknown>);
        if (!n) return { ok: false, code: "invalid", message: msg("Lời nhắc không hợp lệ.", "Invalid reminder.") };
        const r = service.add(n);
        return r.ok ? { ok: true, reminder: r.reminder } : { ok: false, code: r.code, message: r.message };
      }
      return { ok: false, code: "invalid", message: msg("Hãy gõ câu nhắc hoặc gửi đối tượng lời nhắc.", "Send a sentence or a reminder object.") };
    },

    cancel(id) {
      if (!validId(id)) return { ok: false };
      return { ok: service.cancel(id) };
    },

    snooze(id, minutes) {
      if (!validId(id)) return { ok: false };
      const m = typeof minutes === "number" && Number.isFinite(minutes) ? minutes : SNOOZE_DEFAULT_MIN;
      const r = service.snooze(id, m);
      return r ? { ok: true, reminder: r } : { ok: false };
    },

    parse(text) {
      if (typeof text !== "string") return parse("");
      return parse(text.length > MAX_PARSE_CHARS * 2 ? text.slice(0, MAX_PARSE_CHARS * 2) : text);
    },
  };
}
