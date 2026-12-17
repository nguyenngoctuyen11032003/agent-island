/**
 * Kiểm schema + chuẩn hóa Live Activity (13.1). Lõi thuần, KHÔNG ném với bất kỳ đầu vào nào: mọi lỗi là `LaResult`.
 * Thông điệp lỗi chỉ nêu lý do chung + tên trường; KHÔNG BAO GIỜ chứa nội dung activity.
 *
 * Quy trình: quyền ghi → object thuần → chụp bản sao an toàn có đo kích thước (không crash với vòng tham chiếu/BigInt/getter/toJSON)
 * → phiên bản → khóa lạ → từng trường. `source` lấy từ `ctx`, KHÔNG từ đầu vào.
 */
import {
  LA_API_VERSION, LA_ID_RE, LA_KINDS, LA_LIMITS, LA_PRIORITIES, LA_PRIVACY, LA_TONES,
  type LaAction, type LaError, type LaErrorCode, type LaIcon, type LaItemInput, type LaKind, type LaPermission, type LaPriority,
  type LaPrivacy, type LaResult, type LaTone, type LiveActivity,
} from "./m9-types";
import { byteLength } from "./la-limits";
import { sanitizeSvg } from "./la-svg";
import { cleanText, codePointLength, isPlainObject, safeFieldName } from "./la-text";

export interface LaValidateCtx {
  /** Plugin sở hữu ("<slug>" hoặc "builtin:<connector>"): do máy chủ gán. */
  source: string;
  /** Đồng hồ do người gọi truyền vào (epoch ms). */
  now: number;
  grants: readonly LaPermission[];
  /** Bản hiện có của cùng (source, id): giữ nguyên createdAt. */
  previous?: LiveActivity;
}

const KEYS = new Set(["v", "id", "kind", "title", "subtitle", "icon", "progress", "endsAt", "items", "actions", "priority", "tone", "expiresIn", "privacy"]);
const ITEM_KEYS = new Set(["label", "value"]);
const ACTION_KEYS = new Set(["id", "label"]);
const ICON_NAME_RE = /^[a-z][a-z0-9-]{0,31}$/;
const DEFAULT_TONE: Record<LaKind, LaTone> = { progress: "run", timer: "run", status: "info", list: "info", alert: "warn" };

const MAX_DEPTH = 6;
const MAX_NODES = 2000;

const fail = (code: LaErrorCode, message: string, field?: string): { ok: false; error: LaError } => ({
  ok: false, error: field === undefined ? { code, message } : { code, message, field },
});

// ───────────────────────── Chụp bản sao + đo kích thước JSON ─────────────────────────
type Snap = { ok: true; value: Record<string, unknown>; bytes: number } | { ok: false; code: "too_large" | "bad_schema"; field?: string };

/**
 * Duyệt có ngân sách (độ sâu, số nút, byte) và sao chép sang cấu trúc thuần (đối tượng không prototype). Chỉ nhận kiểu JSON:
 * null, boolean, số hữu hạn, chuỗi, mảng, object thuần. Giá trị `undefined` của thuộc tính bị bỏ qua như JSON.stringify.
 * Kích thước tính đúng bằng độ dài UTF-8 của JSON.stringify, nhưng dừng sớm khi vượt giới hạn (chuỗi 1 MB trả ngay).
 */
function snapshot(root: Record<string, unknown>, limit: number): Snap {
  let bytes = 0;
  let nodes = 0;
  let top = "";
  let reason = "bad_schema" as "too_large" | "bad_schema";
  const BAD = Symbol("bad");

  const walk = (v: unknown, depth: number): unknown => {
    if (++nodes > MAX_NODES || depth > MAX_DEPTH) { reason = depth > MAX_DEPTH ? "bad_schema" : "too_large"; throw BAD; }
    if (v === null) { bytes += 4; return null; }
    switch (typeof v) {
      case "boolean": bytes += v ? 4 : 5; break;
      case "number":
        if (!Number.isFinite(v)) throw BAD;
        bytes += String(v).length;
        break;
      case "string":
        if (v.length > limit) { reason = "too_large"; throw BAD; }
        bytes += byteLength(JSON.stringify(v));
        break;
      case "object": {
        if (Array.isArray(v)) {
          if (v.length * 2 > limit) { reason = "too_large"; throw BAD; }
          const arr: unknown[] = [];
          bytes += 2;
          for (let i = 0; i < v.length; i++) {
            const el = v[i];
            if (el === undefined) throw BAD;
            if (i > 0) bytes += 1; // dấu phẩy
            arr.push(walk(el, depth + 1));
            if (bytes > limit) { reason = "too_large"; throw BAD; }
          }
          return arr;
        }
        if (!isPlainObject(v)) throw BAD;
        const o = Object.create(null) as Record<string, unknown>;
        bytes += 2;
        let count = 0;
        for (const k of Object.keys(v)) {
          if (k.length > limit) { reason = "too_large"; throw BAD; }
          const el = v[k];
          if (el === undefined) continue;
          if (depth === 0) top = k;
          bytes += byteLength(JSON.stringify(k)) + 1 + (count++ > 0 ? 1 : 0); // "khóa" + ":" + dấu phẩy
          o[k] = walk(el, depth + 1);
          if (bytes > limit) { reason = "too_large"; throw BAD; }
        }
        return o;
      }
      default: throw BAD; // bigint, function, symbol, undefined
    }
    if (bytes > limit) { reason = "too_large"; throw BAD; }
    return v;
  };

  try {
    const value = walk(root, 0) as Record<string, unknown>;
    return { ok: true, value, bytes };
  } catch {
    return reason === "too_large" ? { ok: false, code: "too_large" } : { ok: false, code: "bad_schema", ...(top ? { field: safeFieldName(top) } : {}) };
  }
}

// ───────────────────────── Trường ─────────────────────────
type R<T> = { ok: true; value: T } | { ok: false; error: LaError };
const ok = <T>(value: T): R<T> => ({ ok: true, value });
const badField = (field: string, message = "Giá trị không hợp lệ"): { ok: false; error: LaError } => ({ ok: false, error: { code: "bad_schema", message, field } });

const isAbsent = (v: unknown): boolean => v === undefined || v === null;

/** Văn bản hiển thị: loại ký tự điều khiển/bidi/vô hình rồi kiểm độ dài (điểm mã) — vượt thì LỖI, không cắt ngầm. */
function textField(v: unknown, field: string, max: number, required: boolean): R<string | undefined> {
  if (isAbsent(v)) return required ? badField(field, "Thiếu trường bắt buộc") : ok(undefined);
  if (typeof v !== "string") return badField(field, "Phải là chuỗi");
  const t = cleanText(v);
  if (t.length === 0) return required ? badField(field, "Không được rỗng") : ok(undefined);
  if (codePointLength(t) > max) return badField(field, "Quá dài");
  return ok(t);
}

const ISO_RE = /^(\d{4})-(\d{2})-(\d{2})(?:T(\d{2}):(\d{2})(?::(\d{2})(?:\.(\d{1,9}))?)?(Z|[+-]\d{2}:\d{2}))?$/;
const MAX_EPOCH_MS = 8.64e15;

function daysIn(y: number, m: number): number {
  if (m === 2) return (y % 4 === 0 && y % 100 !== 0) || y % 400 === 0 ? 29 : 28;
  return m === 4 || m === 6 || m === 9 || m === 11 ? 30 : 31;
}

/** Epoch ms hoặc ISO-8601 chặt (ngày, hoặc ngày giờ BẮT BUỘC kèm Z/±hh:mm). Trả undefined nếu sai. */
function parseEndsAt(v: unknown): number | undefined {
  if (typeof v === "number") return Number.isFinite(v) && v >= 0 && v <= MAX_EPOCH_MS ? Math.floor(v) : undefined;
  if (typeof v !== "string" || v.length > 40) return undefined;
  const m = ISO_RE.exec(v);
  if (!m) return undefined;
  const y = Number(m[1]), mo = Number(m[2]), d = Number(m[3]);
  if (mo < 1 || mo > 12 || d < 1 || d > daysIn(y, mo)) return undefined;
  let h = 0, mi = 0, s = 0, ms = 0, offMin = 0;
  if (m[4] !== undefined) {
    h = Number(m[4]); mi = Number(m[5]); s = m[6] !== undefined ? Number(m[6]) : 0;
    if (h > 23 || mi > 59 || s > 59) return undefined;
    if (m[7] !== undefined) ms = Number(m[7].slice(0, 3).padEnd(3, "0"));
    const z = m[8] as string;
    if (z !== "Z") {
      const oh = Number(z.slice(1, 3)), om = Number(z.slice(4, 6));
      if (oh > 23 || om > 59) return undefined;
      offMin = (z[0] === "-" ? -1 : 1) * (oh * 60 + om);
    }
  }
  const t = Date.UTC(y, mo - 1, d, h, mi, s, ms) - offMin * 60_000;
  return Number.isFinite(t) && t >= 0 && t <= MAX_EPOCH_MS ? t : undefined;
}

function validateIcon(v: unknown): R<LaIcon | undefined> {
  if (isAbsent(v)) return ok(undefined);
  if (typeof v !== "string") return { ok: false, error: { code: "bad_icon", message: "Icon phải là chuỗi", field: "icon" } };
  const t = v.trim();
  if (t.startsWith("<svg")) {
    const r = sanitizeSvg(t);
    return r.ok ? ok({ svg: r.value }) : { ok: false, error: r.error };
  }
  if (!ICON_NAME_RE.test(t)) return { ok: false, error: { code: "bad_icon", message: "Tên icon không hợp lệ", field: "icon" } };
  return ok({ name: t });
}

function validateItems(v: unknown): R<LaItemInput[]> {
  if (!Array.isArray(v) || v.length < 1) return badField("items", "Cần ít nhất 1 mục");
  if (v.length > LA_LIMITS.maxListItems) return badField("items", "Quá nhiều mục");
  const out: LaItemInput[] = [];
  for (let i = 0; i < v.length; i++) {
    const it: unknown = v[i];
    const f = `items[${i}]`;
    if (!isPlainObject(it)) return badField(f, "Mục phải là object");
    for (const k of Object.keys(it)) if (!ITEM_KEYS.has(k)) return badField(`${f}.${safeFieldName(k)}`, "Khóa không được hỗ trợ");
    const label = textField(it["label"], `${f}.label`, LA_LIMITS.itemMax, true);
    if (!label.ok) return label;
    const value = textField(it["value"], `${f}.value`, LA_LIMITS.itemMax, false);
    if (!value.ok) return value;
    out.push(value.value === undefined ? { label: label.value as string } : { label: label.value as string, value: value.value });
  }
  return ok(out);
}

function validateActions(v: unknown): R<LaAction[]> {
  if (!Array.isArray(v)) return badField("actions", "Phải là mảng");
  if (v.length > LA_LIMITS.maxActions) return badField("actions", "Quá nhiều nút");
  const out: LaAction[] = [];
  const seen = new Set<string>();
  for (let i = 0; i < v.length; i++) {
    const a: unknown = v[i];
    const f = `actions[${i}]`;
    if (!isPlainObject(a)) return badField(f, "Nút phải là object");
    for (const k of Object.keys(a)) if (!ACTION_KEYS.has(k)) return badField(`${f}.${safeFieldName(k)}`, "Khóa không được hỗ trợ");
    const id = a["id"];
    if (typeof id !== "string" || !LA_ID_RE.test(id)) return badField(`${f}.id`, "Mã nút không hợp lệ");
    if (seen.has(id)) return badField(`${f}.id`, "Mã nút bị trùng");
    seen.add(id);
    const label = textField(a["label"], `${f}.label`, LA_LIMITS.labelMax, true);
    if (!label.ok) return label;
    out.push({ id, label: label.value as string });
  }
  return ok(out);
}

function enumField<T extends string>(v: unknown, list: readonly T[], field: string): R<T | undefined> {
  if (isAbsent(v)) return ok(undefined);
  if (typeof v !== "string" || !(list as readonly string[]).includes(v)) return badField(field, "Giá trị không nằm trong danh sách cho phép");
  return ok(v as T);
}

// ───────────────────────── Hàm chính ─────────────────────────
export function validateActivity(input: unknown, ctx: LaValidateCtx): LaResult<LiveActivity> {
  try {
    return validateInner(input, ctx);
  } catch {
    return fail("internal", "Lỗi nội bộ khi kiểm activity");
  }
}

function validateInner(input: unknown, ctx: LaValidateCtx): LaResult<LiveActivity> {
  if (!ctx || typeof ctx.source !== "string" || !Number.isFinite(ctx.now) || !Array.isArray(ctx.grants)) return fail("internal", "Ngữ cảnh kiểm không hợp lệ");
  const grants = ctx.grants as readonly string[];
  if (!grants.includes("liveActivity.write")) return fail("forbidden", "Plugin không có quyền ghi Live Activity");
  if (!isPlainObject(input)) return fail("bad_schema", "Activity phải là một object JSON");

  const snap = snapshot(input, LA_LIMITS.maxActivityBytes);
  if (!snap.ok) {
    return snap.code === "too_large"
      ? fail("too_large", "Activity vượt quá kích thước cho phép")
      : fail("bad_schema", "Activity chứa giá trị không phải JSON hợp lệ", snap.field);
  }
  const a = snap.value;

  // Phiên bản trước nhất: payload của phiên bản tương lai có thể có khóa mới.
  const ver = a["v"];
  if (ver !== undefined && ver !== null) {
    if (typeof ver !== "number") return fail("bad_schema", "Phiên bản phải là số", "v");
    if (ver !== LA_API_VERSION) return fail("unsupported_version", "Phiên bản API không được hỗ trợ", "v");
  }

  for (const k of Object.keys(a)) if (!KEYS.has(k)) return fail("bad_schema", "Khóa không được hỗ trợ", safeFieldName(k));

  const id = a["id"];
  if (typeof id !== "string" || !LA_ID_RE.test(id)) return fail("bad_schema", "Mã id không hợp lệ", "id");

  const kindR = enumField(a["kind"], LA_KINDS, "kind");
  if (!kindR.ok) return kindR;
  if (kindR.value === undefined) return fail("bad_schema", "Thiếu trường bắt buộc", "kind");
  const kind = kindR.value;

  const title = textField(a["title"], "title", LA_LIMITS.titleMax, true);
  if (!title.ok) return title;
  const subtitle = textField(a["subtitle"], "subtitle", LA_LIMITS.subtitleMax, false);
  if (!subtitle.ok) return subtitle;

  const icon = validateIcon(a["icon"]);
  if (!icon.ok) return icon;

  let progress: number | undefined;
  const pg = a["progress"];
  if (!isAbsent(pg)) {
    if (typeof pg !== "number" || !Number.isFinite(pg) || pg < 0 || pg > 1) return fail("bad_schema", "Tiến độ phải là số trong khoảng 0..1", "progress");
    progress = pg;
  }

  let endsAt: number | undefined;
  if (!isAbsent(a["endsAt"])) {
    endsAt = parseEndsAt(a["endsAt"]);
    if (endsAt === undefined) return fail("bad_schema", "Mốc kết thúc phải là epoch ms hoặc ISO-8601 hợp lệ", "endsAt");
  }
  if (kind === "timer" && endsAt === undefined) return fail("bad_schema", "Bộ đếm giờ bắt buộc có endsAt", "endsAt");

  let items: LaItemInput[] | undefined;
  if (kind === "list") {
    const it = validateItems(a["items"]);
    if (!it.ok) return it;
    items = it.value;
  } else if (!isAbsent(a["items"])) {
    return fail("bad_schema", "Chỉ loại list mới có items", "items");
  }

  let actions: LaAction[] = [];
  if (!isAbsent(a["actions"])) {
    const ac = validateActions(a["actions"]);
    if (!ac.ok) return ac;
    actions = grants.includes("actions.callback") ? ac.value : [];
  }

  const prio = enumField(a["priority"], LA_PRIORITIES, "priority");
  if (!prio.ok) return prio;
  let priority: LaPriority = prio.value ?? "normal";
  if (priority === "high" && !grants.includes("priority.high")) priority = "normal";

  const toneR = enumField(a["tone"], LA_TONES, "tone");
  if (!toneR.ok) return toneR;
  const tone: LaTone = toneR.value ?? DEFAULT_TONE[kind];

  const privR = enumField(a["privacy"], LA_PRIVACY, "privacy");
  if (!privR.ok) return privR;
  const privacy: LaPrivacy = privR.value ?? "public";

  const ex = a["expiresIn"];
  if (typeof ex !== "number" || !Number.isInteger(ex) || ex < LA_LIMITS.minExpiresInSec || ex > LA_LIMITS.maxExpiresInSec) {
    return fail("bad_schema", "expiresIn bắt buộc, là số nguyên giây trong khoảng cho phép", "expiresIn");
  }

  const now = ctx.now;
  const out: LiveActivity = {
    v: LA_API_VERSION,
    id,
    source: ctx.source,
    kind,
    title: title.value as string,
    ...(subtitle.value !== undefined ? { subtitle: subtitle.value } : {}),
    ...(icon.value !== undefined ? { icon: icon.value } : {}),
    ...(progress !== undefined ? { progress } : {}),
    ...(endsAt !== undefined ? { endsAt } : {}),
    ...(items !== undefined ? { items } : {}),
    actions,
    priority,
    tone,
    privacy,
    createdAt: ctx.previous?.createdAt ?? now,
    updatedAt: now,
    expiresAt: now + ex * 1000,
  };
  return { ok: true, value: out };
}
