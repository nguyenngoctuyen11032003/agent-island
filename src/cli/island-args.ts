/**
 * CLI `island` — phân tích dòng lệnh và dựng `LiveActivityInput` (thuần: không I/O, không đồng hồ).
 * CLI chỉ kiểm tối thiểu để báo lỗi sớm và rõ; máy chủ mới là bên kiểm schema thật.
 */
import { LA_ID_RE, LA_KINDS, LA_LIMITS, LA_PRIORITIES, LA_PRIVACY, LA_TONES } from "../core/m9-types";
import type { LaActionInput, LaItemInput, LaKind, LaPriority, LaPrivacy, LaTone, LiveActivityInput } from "../core/m9-types";

/** Mã thoát (khớp bảng trong NOTES/la-cli.md). */
export const EXIT = { ok: 0, usage: 1, network: 2, server: 3, auth: 4 } as const;

/** Lỗi có mã thoát; `message` là văn bản đã an toàn để in (không chứa token). */
export class CliError extends Error {
  constructor(
    public readonly exit: number,
    message: string,
    /** Mã máy đọc được (cho --json-output): mã LaErrorCode của máy chủ hoặc mã cục bộ. */
    public readonly code?: string,
  ) {
    super(message);
    this.name = "CliError";
  }
}

export const usageError = (message: string) => new CliError(EXIT.usage, message, "usage");

interface FlagSpec { value: boolean; repeat?: boolean }
const FLAGS: Record<string, FlagSpec> = {
  id: { value: true }, title: { value: true }, subtitle: { value: true }, kind: { value: true },
  progress: { value: true }, "ends-at": { value: true }, expires: { value: true }, icon: { value: true },
  priority: { value: true }, tone: { value: true }, privacy: { value: true },
  action: { value: true, repeat: true }, item: { value: true, repeat: true }, json: { value: true },
  port: { value: true },
  quiet: { value: false }, "json-output": { value: false }, help: { value: false }, version: { value: false },
};
const SHORT: Record<string, string> = { h: "help", q: "quiet", v: "version" };

export const COMMANDS = ["push", "remove", "list", "ping", "login", "help", "version"] as const;
export type Command = (typeof COMMANDS)[number];

/** Cờ nào dùng được với lệnh nào (ngoài các cờ chung `help`). */
const PUSH_FIELD_FLAGS = ["id", "title", "subtitle", "kind", "progress", "ends-at", "expires", "icon", "priority", "tone", "privacy", "action", "item"];
const ALLOWED: Record<Command, string[]> = {
  push: [...PUSH_FIELD_FLAGS, "json", "port", "quiet", "json-output"],
  remove: ["port", "quiet", "json-output"],
  list: ["port", "quiet", "json-output"],
  ping: ["port", "quiet", "json-output"],
  login: ["port", "quiet"],
  help: [],
  version: [],
};

export interface ParsedArgs {
  command: Command;
  positionals: string[];
  flags: Map<string, string[]>;
  bools: Set<string>;
}

const TOKEN_FLAG_MSG =
  "Không nhận token qua cờ dòng lệnh: giá trị sẽ lộ trong lịch sử shell và danh sách tiến trình. " +
  "Dùng `island login` (đọc token từ stdin, lưu vào tệp cấu hình) hoặc biến môi trường ISLAND_TOKEN.";

export function parseArgv(argv: readonly string[]): ParsedArgs {
  const flags = new Map<string, string[]>();
  const bools = new Set<string>();
  const positionals: string[] = [];
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i]!;
    if (a === "--") {
      positionals.push(...argv.slice(i + 1));
      break;
    }
    let name: string | undefined;
    let inline: string | undefined;
    if (a.startsWith("--") && a.length > 2) {
      const eq = a.indexOf("=");
      name = eq >= 0 ? a.slice(2, eq) : a.slice(2);
      inline = eq >= 0 ? a.slice(eq + 1) : undefined;
    } else if (/^-[A-Za-z]$/.test(a)) {
      name = SHORT[a.slice(1)];
      if (!name) throw usageError(`Cờ không biết: ${a}. Xem \`island help\`.`);
    } else {
      positionals.push(a);
      continue;
    }
    // Không bao giờ nhắc lại giá trị người dùng gõ cho cờ token.
    if (name === "token" || name === "password" || name === "bearer") throw usageError(TOKEN_FLAG_MSG);
    const spec = FLAGS[name];
    if (!spec) throw usageError(`Cờ không biết: --${name}. Xem \`island help\`.`);
    if (!spec.value) {
      if (inline !== undefined) throw usageError(`Cờ --${name} không nhận giá trị.`);
      bools.add(name);
      continue;
    }
    let value = inline;
    if (value === undefined) {
      const next = argv[i + 1];
      if (next === undefined || (next.startsWith("--") && next.length > 2)) throw usageError(`Cờ --${name} cần một giá trị.`);
      value = next;
      i++;
    }
    const list = flags.get(name) ?? [];
    if (list.length > 0 && !spec.repeat) throw usageError(`Cờ --${name} chỉ được dùng một lần.`);
    list.push(value);
    flags.set(name, list);
  }

  if (bools.has("version") && positionals.length === 0) return { command: "version", positionals, flags, bools };
  if (bools.has("help") && positionals.length === 0) return { command: "help", positionals, flags, bools };
  const cmd = positionals.shift();
  if (cmd === undefined) return { command: "help", positionals, flags, bools };
  if (!(COMMANDS as readonly string[]).includes(cmd)) throw usageError(`Lệnh không biết: ${clip(cmd)}. Xem \`island help\`.`);
  const command = cmd as Command;
  if (bools.has("help")) return { command: "help", positionals, flags, bools };

  const allowed = new Set(ALLOWED[command]);
  for (const f of [...flags.keys(), ...[...bools].filter((b) => b !== "help" && b !== "version")]) {
    if (!allowed.has(f)) throw usageError(`Cờ --${f} không dùng với lệnh ${command}.`);
  }
  if (command === "remove") {
    if (positionals.length !== 1) throw usageError("Cú pháp: island remove <id>");
  } else if (positionals.length > 0) {
    throw usageError(`Lệnh ${command} không nhận tham số thừa: ${clip(positionals[0]!)}.`);
  }
  return { command, positionals, flags, bools };
}

function clip(s: string): string {
  const one = s.replace(/[^\x20-\x7e\u00a0-\uffff]/g, "?");
  return one.length > 40 ? `${one.slice(0, 40)}…` : one;
}

const one = (p: ParsedArgs, name: string): string | undefined => p.flags.get(name)?.[0];

/** Số nguyên cổng 1..65535. `source` chỉ để nói lỗi ở đâu. */
export function parsePort(raw: string, source: string): number {
  if (!/^\d{1,5}$/.test(raw.trim())) throw usageError(`Cổng không hợp lệ (${source}): cần số nguyên 1..65535.`);
  const n = Number(raw);
  if (n < 1 || n > 65535) throw usageError(`Cổng không hợp lệ (${source}): cần số nguyên 1..65535.`);
  return n;
}

function parseNumber(raw: string, flag: string): number {
  const t = raw.trim();
  const n = t === "" ? NaN : Number(t);
  if (!Number.isFinite(n)) throw usageError(`--${flag} cần một số (nhận được: ${clip(raw)}).`);
  return n;
}

/** `--ends-at`: epoch mili giây (chuỗi số) hoặc ISO-8601. Trả epoch ms. */
export function parseEndsAt(raw: string): number {
  const t = raw.trim();
  if (/^\d+$/.test(t)) {
    const n = Number(t);
    if (n < 1e11) throw usageError("--ends-at dạng số phải là epoch MILI GIÂY (có vẻ bạn đưa epoch giây). Hoặc dùng ISO-8601, ví dụ 2026-12-31T17:00:00+07:00.");
    return n;
  }
  const ms = Date.parse(t);
  if (Number.isNaN(ms)) throw usageError(`--ends-at không phải epoch ms hoặc ISO-8601 (nhận được: ${clip(raw)}).`);
  return ms;
}

function oneOf<T extends string>(raw: string, allowed: readonly T[], flag: string): T {
  if ((allowed as readonly string[]).includes(raw)) return raw as T;
  throw usageError(`--${flag} chỉ nhận: ${allowed.join(" | ")}.`);
}

export function parseAction(raw: string): LaActionInput {
  const i = raw.indexOf(":");
  const id = i > 0 ? raw.slice(0, i).trim() : "";
  const label = i > 0 ? raw.slice(i + 1).trim() : "";
  if (!id || !label || !LA_ID_RE.test(id)) {
    throw usageError("--action cần dạng id:Nhãn (id gồm chữ, số, _ . : -; ví dụ --action open:Mở).");
  }
  return { id, label };
}

export function parseItem(raw: string): LaItemInput {
  const i = raw.indexOf("=");
  const label = (i >= 0 ? raw.slice(0, i) : raw).trim();
  if (!label) throw usageError('--item cần dạng "nhãn=giá trị" (nhãn không được rỗng).');
  if (i < 0) return { label };
  return { label, value: raw.slice(i + 1).trim() };
}

export interface PushContext {
  /** Đọc stdin tới hết (cho `--json -`); đã giới hạn kích thước. */
  readStdin(): Promise<string>;
}

/** Dựng thân `POST /v1/activities`. */
export async function buildPushInput(p: ParsedArgs, ctx: PushContext): Promise<Record<string, unknown>> {
  const jsonRaw = one(p, "json");
  if (jsonRaw !== undefined) {
    const clash = PUSH_FIELD_FLAGS.filter((f) => p.flags.has(f));
    if (clash.length > 0) throw usageError(`--json gửi nguyên đối tượng nên không dùng chung với: ${clash.map((c) => `--${c}`).join(", ")}.`);
    const text = jsonRaw === "-" ? await ctx.readStdin() : jsonRaw;
    let value: unknown;
    try {
      value = JSON.parse(text);
    } catch {
      // Không in thông điệp của JSON.parse: nó trích một đoạn của chuỗi đầu vào.
      throw usageError("--json không phải JSON hợp lệ.");
    }
    if (typeof value !== "object" || value === null || Array.isArray(value)) throw usageError("--json phải là một đối tượng JSON ({ ... }).");
    return value as Record<string, unknown>;
  }

  const title = one(p, "title")?.trim();
  if (!title) throw usageError("Thiếu --title (bắt buộc). Ví dụ: island push --title \"Build\" --progress 0.4");

  const id = (one(p, "id") ?? "cli").trim();
  if (!LA_ID_RE.test(id)) throw usageError(`--id không hợp lệ: chỉ chữ, số, _ . : - và tối đa ${LA_LIMITS.idMax} ký tự.`);

  let progress: number | undefined;
  const progressRaw = one(p, "progress");
  if (progressRaw !== undefined) {
    progress = parseNumber(progressRaw, "progress");
    if (progress < 0 || progress > 1) throw usageError("--progress phải trong khoảng 0..1 (ví dụ 0.4 là 40%).");
  }
  const endsAtRaw = one(p, "ends-at");
  const endsAt = endsAtRaw === undefined ? undefined : parseEndsAt(endsAtRaw);

  const actions = (p.flags.get("action") ?? []).map(parseAction);
  if (actions.length > LA_LIMITS.maxActions) throw usageError(`Tối đa ${LA_LIMITS.maxActions} --action (nhận ${actions.length}).`);
  const items = (p.flags.get("item") ?? []).map(parseItem);
  if (items.length > LA_LIMITS.maxListItems) throw usageError(`Tối đa ${LA_LIMITS.maxListItems} --item (nhận ${items.length}).`);

  const kindRaw = one(p, "kind");
  const kind: LaKind = kindRaw !== undefined ? oneOf(kindRaw, LA_KINDS, "kind") : progress !== undefined ? "progress" : endsAt !== undefined ? "timer" : items.length > 0 ? "list" : "status";

  const expiresRaw = one(p, "expires");
  const expiresIn = expiresRaw === undefined ? 600 : parseNumber(expiresRaw, "expires");
  if (expiresIn <= 0) throw usageError("--expires là số giây dương (mặc định 600).");

  const input: LiveActivityInput = { id, kind, title, expiresIn };
  const sub = one(p, "subtitle");
  if (sub !== undefined) input.subtitle = sub;
  const icon = one(p, "icon");
  if (icon !== undefined) input.icon = icon;
  if (progress !== undefined) input.progress = progress;
  if (endsAt !== undefined) input.endsAt = endsAt;
  if (items.length > 0) input.items = items;
  if (actions.length > 0) input.actions = actions;
  const pr = one(p, "priority");
  if (pr !== undefined) input.priority = oneOf<LaPriority>(pr, LA_PRIORITIES, "priority");
  const tone = one(p, "tone");
  if (tone !== undefined) input.tone = oneOf<LaTone>(tone, LA_TONES, "tone");
  const privacy = one(p, "privacy");
  if (privacy !== undefined) input.privacy = oneOf<LaPrivacy>(privacy, LA_PRIVACY, "privacy");
  return input as unknown as Record<string, unknown>;
}

export { one as flagValue };
