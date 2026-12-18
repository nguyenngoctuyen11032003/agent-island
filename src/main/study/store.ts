/**
 * Học tập (M5): lưu bền + dịch vụ. KHÔNG import "electron": thư mục dữ liệu, fs, đồng hồ đều truyền vào.
 * File: `<dir>/study.json`: ghi nguyên tử qua safe-fs (tmp → fsync → đổi tên) + `.bak` xoay (≥ 5 phút/lần); file hỏng/cụt/quá lớn
 * thì khôi phục từ `.tmp`/`.bak` hợp lệ (báo trang Sức khỏe), bản hỏng được giữ thành `study.json.corrupt-<thời điểm>`;
 * không còn bản nào dùng được thì bắt đầu rỗng. Thư mục ghi chú CHỈ ĐỌC.
 */
import * as nodeFs from "node:fs";
import { join } from "node:path";
import { nodeOps, readJsonSafe, writeAtomic, type SafeFsOps } from "../safe-fs";
import type { DeadlineItem, Flashcard, StudyState, StudySubject } from "../../core/ent-types";
import {
  type CalendarLike, type FocusLog, DEFAULT_EASE, DEFAULT_MAX_NEW_PER_DAY,
  addFocus, countDue, dayKey, deadlinesFrom, extractCards, focusBySubject, fold, gradeCard, hashText,
  isNew, newCard, pickNext, pruneFocus, MAX_A_CHARS, MAX_Q_CHARS,
} from "../../core/ent-study";

// ---------------------------------------------------------------- Giới hạn

export const STUDY_FILE = "study.json";
export const MAX_STORE_BYTES = 8 * 1024 * 1024;
export const MAX_CARDS = 5000;
export const MAX_SUBJECTS = 24;
export const MAX_MANUAL_DEADLINES = 200;
export const MAX_REMOVED_IDS = 3000;
export const MAX_SUBJECT_NAME = 40;
export const MAX_DEADLINE_TITLE = 120;
export const MAX_SRC = 120;
/** Giới hạn đọc ghi chú. */
export const IMPORT_MAX_FILES = 300;
export const IMPORT_MAX_FILE_BYTES = 256 * 1024;
export const IMPORT_MAX_TOTAL_BYTES = 4 * 1024 * 1024;
const DAY = 86_400_000;

// ---------------------------------------------------------------- fs tiêm được

export interface StudyDirent { name: string; isFile(): boolean }
export interface StudyFs {
  readFileSync(p: string, enc: "utf8"): string;
  writeFileSync(p: string, data: string): void;
  renameSync(from: string, to: string): void;
  mkdirSync(p: string, opts: { recursive: true }): unknown;
  statSync(p: string): { size: number; mtimeMs: number };
  readdirSync(p: string, opts: { withFileTypes: true }): StudyDirent[];
  unlinkSync(p: string): void;
}
const defaultFs = nodeFs as unknown as StudyFs;

/** `StudyFs` (tiêm được) → tầng fs của safe-fs. fs thật dùng `nodeOps` (có fsync); fs giả (test) được bọc, thiếu `existsSync` thì suy từ `statSync`. */
function opsOf(fs: StudyFs): SafeFsOps {
  if (fs === defaultFs) return nodeOps;
  return {
    readFileSync: (p, enc) => fs.readFileSync(p, enc),
    writeFileSync: (p, d) => fs.writeFileSync(p, String(d)),
    renameSync: (a, b) => fs.renameSync(a, b),
    unlinkSync: (p) => fs.unlinkSync(p),
    existsSync: (p) => { try { fs.statSync(p); return true; } catch { return false; } },
    mkdirSync: (p, o) => fs.mkdirSync(p, o),
    statSync: (p) => fs.statSync(p),
  };
}

// ---------------------------------------------------------------- Dữ liệu lưu

export interface StudyData {
  v: 1;
  cards: Flashcard[];
  subjects: StudySubject[];
  activeSubject?: string;
  manual: DeadlineItem[];
  focus: FocusLog;
  /** Thẻ mới đã học trong ngày `day`. */
  introduced: { day: string; n: number };
  /** Mã thẻ người dùng đã xóa: nhập ghi chú lại không đưa về (thêm tay lại thì được bỏ khỏi danh sách). */
  removed: string[];
}
export const emptyData = (): StudyData => ({ v: 1, cards: [], subjects: [], manual: [], focus: {}, introduced: { day: "", n: 0 }, removed: [] });

const isObj = (x: unknown): x is Record<string, unknown> => typeof x === "object" && x !== null && !Array.isArray(x);
const str = (x: unknown, max: number): string | undefined => (typeof x === "string" ? x.trim().slice(0, max) : undefined);
const num = (x: unknown): number | undefined => (typeof x === "number" && Number.isFinite(x) ? x : undefined);

const COLOR_RE = /^#[0-9a-fA-F]{3,8}$|^[a-zA-Z]{3,20}$/;
const ID_RE = /^[A-Za-z0-9_-]{1,40}$/;

/** Kiểm một môn; null nếu không hợp lệ. */
export function sanitizeSubject(x: unknown): StudySubject | null {
  if (!isObj(x)) return null;
  const id = typeof x.id === "string" ? x.id : "";
  const name = str(x.name, MAX_SUBJECT_NAME);
  const color = typeof x.color === "string" ? x.color.trim() : "";
  if (!ID_RE.test(id) || !name || !COLOR_RE.test(color)) return null;
  return { id, name, color };
}

function sanitizeCard(x: unknown): Flashcard | null {
  if (!isObj(x)) return null;
  const id = str(x.id, 64), q = str(x.q, MAX_Q_CHARS), a = str(x.a, MAX_A_CHARS);
  if (!id || !q || !a) return null;
  const c: Flashcard = {
    id, q, a,
    due: Math.max(0, num(x.due) ?? 0),
    interval: Math.max(0, num(x.interval) ?? 0),
    ease: Math.min(3, Math.max(1.3, num(x.ease) ?? DEFAULT_EASE)),
    reps: Math.max(0, Math.floor(num(x.reps) ?? 0)),
  };
  const subject = str(x.subject, 40); if (subject) c.subject = subject;
  const src = str(x.src, MAX_SRC); if (src) c.src = src;
  return c;
}

function sanitizeDeadline(x: unknown): DeadlineItem | null {
  if (!isObj(x)) return null;
  const key = str(x.key, 80), title = str(x.title, MAX_DEADLINE_TITLE), at = num(x.at);
  if (!key || !title || at === undefined) return null;
  const d: DeadlineItem = { key, title, at, fromCalendar: false };
  const subject = str(x.subject, 40); if (subject) d.subject = subject;
  return d;
}

/** Dựng dữ liệu hợp lệ từ JSON bất kỳ (bỏ phần tử sai thay vì hỏng cả file). */
export function sanitizeData(raw: unknown): StudyData {
  const d = emptyData();
  if (!isObj(raw)) return d;
  const ids = new Set<string>();
  if (Array.isArray(raw.cards)) for (const x of raw.cards) {
    const c = sanitizeCard(x);
    if (c && !ids.has(c.id) && d.cards.length < MAX_CARDS) { ids.add(c.id); d.cards.push(c); }
  }
  if (Array.isArray(raw.subjects)) {
    const sids = new Set<string>();
    for (const x of raw.subjects) {
      const s = sanitizeSubject(x);
      if (s && !sids.has(s.id) && d.subjects.length < MAX_SUBJECTS) { sids.add(s.id); d.subjects.push(s); }
    }
  }
  const active = str(raw.activeSubject, 40);
  if (active && d.subjects.some((s) => s.id === active)) d.activeSubject = active;
  if (Array.isArray(raw.manual)) {
    const ks = new Set<string>();
    for (const x of raw.manual) {
      const m = sanitizeDeadline(x);
      if (m && !ks.has(m.key) && d.manual.length < MAX_MANUAL_DEADLINES) { ks.add(m.key); d.manual.push(m); }
    }
  }
  if (isObj(raw.focus)) {
    for (const [day, v] of Object.entries(raw.focus)) {
      if (!/^\d{4}-\d{2}-\d{2}$/.test(day) || !isObj(v)) continue;
      const row: Record<string, number> = {};
      for (const [sub, ms] of Object.entries(v)) { const n = num(ms); if (n !== undefined && n > 0 && ID_RE.test(sub)) row[sub] = n; }
      if (Object.keys(row).length) d.focus[day] = row;
    }
  }
  if (isObj(raw.introduced)) {
    const day = str(raw.introduced.day, 10), n = num(raw.introduced.n);
    if (day !== undefined && n !== undefined && n >= 0) d.introduced = { day, n: Math.floor(n) };
  }
  if (Array.isArray(raw.removed)) d.removed = raw.removed.filter((x): x is string => typeof x === "string" && x.length <= 64).slice(-MAX_REMOVED_IDS);
  return d;
}

// ---------------------------------------------------------------- Lưu bền

export interface StudyStore {
  readonly data: StudyData;
  /** Ghi ra đĩa; false nếu quá lớn hoặc lỗi ghi (dữ liệu trong bộ nhớ vẫn giữ). */
  save(): boolean;
  /** Đường dẫn file đã đổi tên nếu lần nạp gặp file hỏng. */
  readonly corruptBackup?: string;
}

export function openStudyStore(dir: string, fs: StudyFs = defaultFs, now: () => number = Date.now): StudyStore {
  const file = join(dir, STUDY_FILE);
  let data = emptyData();
  let corruptBackup: string | undefined;
  try { fs.mkdirSync(dir, { recursive: true }); } catch { /* ghi sau sẽ báo lỗi */ }

  const ops = opsOf(fs);
  const r = readJsonSafe<StudyData>(file, {
    fs: ops, now, label: "study", maxBytes: MAX_STORE_BYTES,
    quarantine: (f, t) => `${f}.corrupt-${t}`,
    shape: (v) => (v !== null && typeof v === "object" && !Array.isArray(v) ? sanitizeData(v) : undefined),
  });
  if (r.value) data = r.value;
  corruptBackup = r.quarantinedTo;

  const store: StudyStore = {
    get data() { return data; },
    get corruptBackup() { return corruptBackup; },
    save() {
      data.focus = pruneFocus(data.focus, now());
      let json = JSON.stringify(data);
      if (json.length > MAX_STORE_BYTES) {
        data.focus = {}; // thu nhỏ: bỏ thời gian tập trung cũ trước
        json = JSON.stringify(data);
        if (json.length > MAX_STORE_BYTES) return false;
      }
      try {
        writeAtomic(file, json, { fs: ops, now, backup: { minIntervalMs: 300_000 } });
        return true;
      } catch { return false; }
    },
  };
  return store;
}

// ---------------------------------------------------------------- Dịch vụ

export interface StudyDeps {
  /** Thư mục dữ liệu của ứng dụng (vd userData/study). */
  dir: string;
  fs?: StudyFs;
  now?: () => number;
  /** Mục lịch hiện có (CalItem thỏa CalendarLike). Thiếu = không có mục từ lịch. */
  getCalendarItems?: () => readonly CalendarLike[];
  /** settings.study.deadlinesFromCalendar; mặc định bật. */
  deadlinesFromCalendar?: () => boolean;
  /** Gọi sau mỗi thay đổi (để phát StudyState). */
  onChange?: () => void;
  /** Gọi khi danh sách môn đổi (để người tích hợp chép vào settings.study.subjects). */
  onSubjectsChanged?: (subjects: StudySubject[]) => void;
  maxNewPerDay?: () => number;
}

export interface StudyService {
  state(): StudyState;
  setSubjects(subjects: unknown): boolean;
  setActive(id: unknown): boolean;
  /** Nạp thẻ từ .md/.txt trong thư mục ghi chú. CHỈ ĐỌC thư mục đó. */
  importNotes(dir: unknown): { added: number };
  nextCard(): Flashcard | null;
  grade(cardId: unknown, grade: unknown): boolean;
  addCard(q: unknown, a: unknown, subject?: unknown): Flashcard | null;
  removeCard(id: unknown): boolean;
  addDeadline(title: unknown, at: unknown, subject?: unknown): boolean;
  removeDeadline(key: unknown): boolean;
  /** Nối vào pomodoro `onFocusDone`: ghi thời gian tập trung thực cho môn (bỏ qua nếu không có môn). */
  recordFocus(subject: string | undefined, ms: number): void;
  /** Môn đang gắn cho phiên Pomodoro mới (truyền vào `pomodoro.begin(..., subject)`). */
  activeSubject(): string | undefined;
  /** Môn đã được cung cấp từ settings lúc khởi động (chỉ dùng nếu kho đang rỗng). */
  seedSubjects(subjects: readonly unknown[]): void;
  readonly corruptBackup?: string;
}

export function createStudyService(deps: StudyDeps): StudyService {
  const now = deps.now ?? Date.now;
  const fs = deps.fs ?? defaultFs;
  const store = openStudyStore(deps.dir, fs, now);
  const d = () => store.data;
  const maxNew = () => Math.max(0, Math.min(100, Math.floor(deps.maxNewPerDay?.() ?? DEFAULT_MAX_NEW_PER_DAY)));
  const newToday = () => (d().introduced.day === dayKey(now()) ? d().introduced.n : 0);
  const subjectExists = (id: string | undefined) => !!id && d().subjects.some((s) => s.id === id);
  const commit = (): boolean => { const ok = store.save(); deps.onChange?.(); return ok; };

  /** Môn hợp lệ hoặc undefined; `invalid` true nếu người gọi đưa giá trị sai kiểu/không tồn tại. */
  const pickSubject = (x: unknown): { subject?: string; invalid: boolean } => {
    if (x === undefined || x === null || x === "") return { invalid: false };
    if (typeof x !== "string" || !subjectExists(x)) return { invalid: true };
    return { subject: x, invalid: false };
  };

  const svc: StudyService = {
    get corruptBackup() { return store.corruptBackup; },
    state() {
      const t = now();
      const items = deps.getCalendarItems && (deps.deadlinesFromCalendar?.() ?? true) ? deps.getCalendarItems() : [];
      const ids = new Set(d().subjects.map((s) => s.id));
      const byAll = focusBySubject(d().focus, t);
      const focus: Record<string, number> = {};
      for (const [k, v] of Object.entries(byAll)) if (ids.has(k)) focus[k] = v;
      const st: StudyState = {
        subjects: d().subjects.map((s) => ({ ...s })),
        todayFocusMsBySubject: focus,
        deadlines: deadlinesFrom(items, d().manual, t, d().subjects),
        dueCards: countDue(d().cards, t, { maxNew: maxNew(), newToday: newToday() }),
        totalCards: d().cards.length,
      };
      if (d().activeSubject) st.activeSubject = d().activeSubject;
      return st;
    },
    setSubjects(subjects) {
      if (!Array.isArray(subjects) || subjects.length > MAX_SUBJECTS) return false;
      const out: StudySubject[] = [];
      const seen = new Set<string>();
      for (const x of subjects) {
        const s = sanitizeSubject(x);
        if (!s || seen.has(s.id)) return false;
        seen.add(s.id); out.push(s);
      }
      d().subjects = out;
      if (d().activeSubject && !seen.has(d().activeSubject!)) delete d().activeSubject;
      commit();
      deps.onSubjectsChanged?.(out.map((s) => ({ ...s })));
      return true;
    },
    setActive(id) {
      if (id === null) { delete d().activeSubject; commit(); return true; }
      if (typeof id !== "string" || !subjectExists(id)) return false;
      d().activeSubject = id;
      commit();
      return true;
    },
    importNotes(dir) {
      if (typeof dir !== "string" || !dir.trim() || dir.length > 1024) return { added: 0 };
      let entries: StudyDirent[];
      try { entries = fs.readdirSync(dir, { withFileTypes: true }); } catch { return { added: 0 }; }
      const files: Array<{ name: string; mtime: number; size: number }> = [];
      for (const e of entries) {
        if (!e.isFile() || !/\.(md|markdown|txt)$/i.test(e.name)) continue;
        try {
          const st = fs.statSync(join(dir, e.name));
          if (st.size > 0 && st.size <= IMPORT_MAX_FILE_BYTES) files.push({ name: e.name, mtime: st.mtimeMs, size: st.size });
        } catch { /* bỏ qua tệp không đọc được */ }
      }
      files.sort((a, b) => b.mtime - a.mtime || a.name.localeCompare(b.name)); // ghi chú mới trước
      const known = new Set(d().cards.map((c) => c.id));
      const removed = new Set(d().removed);
      let added = 0, total = 0, n = 0;
      for (const f of files) {
        if (++n > IMPORT_MAX_FILES || total + f.size > IMPORT_MAX_TOTAL_BYTES || d().cards.length >= MAX_CARDS) break;
        let text: string;
        try { text = fs.readFileSync(join(dir, f.name), "utf8"); } catch { continue; }
        total += f.size;
        for (const c of extractCards(text, f.name.slice(0, MAX_SRC))) {
          if (known.has(c.id) || removed.has(c.id)) continue;
          if (d().cards.length >= MAX_CARDS) break;
          known.add(c.id);
          d().cards.push(newCard(c.q, c.a, { id: c.id, src: c.src }));
          added++;
        }
      }
      if (added) commit();
      return { added };
    },
    nextCard() {
      const c = pickNext(d().cards, now(), { maxNew: maxNew(), newToday: newToday() });
      return c ? { ...c } : null;
    },
    grade(cardId, grade) {
      if (typeof cardId !== "string" || !Number.isInteger(grade) || (grade as number) < 0 || (grade as number) > 3) return false;
      const i = d().cards.findIndex((c) => c.id === cardId);
      if (i < 0) return false;
      const t = now();
      const old = d().cards[i];
      if (!old) return false;
      if (isNew(old)) {
        const day = dayKey(t);
        d().introduced = d().introduced.day === day ? { day, n: d().introduced.n + 1 } : { day, n: 1 };
      }
      d().cards[i] = gradeCard(old, grade as number, t);
      commit();
      return true;
    },
    addCard(q, a, subject) {
      const qq = typeof q === "string" ? q.replace(/\s+/g, " ").trim() : "";
      const aa = typeof a === "string" ? a.replace(/\s+/g, " ").trim() : "";
      if (!qq || !aa || qq.length > MAX_Q_CHARS || aa.length > MAX_A_CHARS) return null;
      const sub = pickSubject(subject);
      if (sub.invalid) return null;
      const card = newCard(qq, aa, { subject: sub.subject });
      const dup = d().cards.find((c) => c.id === card.id);
      if (dup) return { ...dup };
      if (d().cards.length >= MAX_CARDS) return null;
      d().cards.push(card);
      d().removed = d().removed.filter((x) => x !== card.id);
      commit();
      return { ...card };
    },
    removeCard(id) {
      if (typeof id !== "string") return false;
      const i = d().cards.findIndex((c) => c.id === id);
      if (i < 0) return false;
      const [c] = d().cards.splice(i, 1);
      if (!c) return false;
      d().removed = [...d().removed, c.id].slice(-MAX_REMOVED_IDS); // nhập ghi chú lần sau không đưa thẻ này về
      commit();
      return true;
    },
    addDeadline(title, at, subject) {
      const t = typeof title === "string" ? title.replace(/\s+/g, " ").trim() : "";
      if (!t || t.length > MAX_DEADLINE_TITLE) return false;
      if (typeof at !== "number" || !Number.isFinite(at)) return false;
      const n = now();
      if (at < n - 365 * DAY || at > n + 5 * 365 * DAY) return false;
      const sub = pickSubject(subject);
      if (sub.invalid) return false;
      const key = `m-${hashText(fold(t))}-${Math.round(at)}`;
      if (d().manual.some((m) => m.key === key)) return true;
      if (d().manual.length >= MAX_MANUAL_DEADLINES) {
        // Dọn các hạn đã qua trên 30 ngày rồi thử lại.
        d().manual = d().manual.filter((m) => m.at >= n - 30 * DAY);
        if (d().manual.length >= MAX_MANUAL_DEADLINES) return false;
      }
      const item: DeadlineItem = { key, title: t, at: Math.round(at), fromCalendar: false };
      if (sub.subject) item.subject = sub.subject;
      d().manual.push(item);
      commit();
      return true;
    },
    removeDeadline(key) {
      if (typeof key !== "string") return false;
      const i = d().manual.findIndex((m) => m.key === key);
      if (i < 0) return false; // mục lấy từ lịch phải xóa ở lịch
      d().manual.splice(i, 1);
      commit();
      return true;
    },
    recordFocus(subject, ms) {
      if (!subject || !subjectExists(subject)) return;
      const before = d().focus;
      d().focus = addFocus(before, now(), subject, ms);
      if (d().focus !== before) commit();
    },
    activeSubject: () => d().activeSubject,
    seedSubjects(subjects) {
      if (d().subjects.length) return;
      const out: StudySubject[] = [];
      const seen = new Set<string>();
      for (const x of subjects.slice(0, MAX_SUBJECTS)) {
        const s = sanitizeSubject(x);
        if (s && !seen.has(s.id)) { seen.add(s.id); out.push(s); }
      }
      if (!out.length) return;
      d().subjects = out;
      store.save();
    },
  };
  return svc;
}
