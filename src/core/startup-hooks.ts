/**
 * Lõi thuần: phát hiện hook của Agent Island trong cấu hình của agent KHÁC (Claude Code settings.json, Codex hooks.json) đã LỆCH so với
 * bản app hiện tại (Gói 12, Prompt 16.1 "Cập nhật hook khi đổi phiên bản"). Không import electron/fs: nội dung cấu hình, lệnh mong đợi,
 * và hàm kiểm tệp tồn tại đều truyền vào (xem src/main/hooks-repair/).
 *
 * Chỉ BÁO lệch; việc ghi do người dùng đồng ý (có sao lưu) nằm ở main. Cấu hình không có mục của Agent Island (absent) thì KHÔNG bao giờ
 * bị coi là lệch: không tự cài hook vào nơi người dùng chưa từng cài.
 */

export type HookAgent = "claude" | "codex";
/**
 *  path: lệnh trỏ tới hook.js ở đường dẫn khác đường dẫn hiện tại · command: cùng đường dẫn nhưng dạng lệnh khác (phiên bản mới đổi cách gọi)
 *  background: hook quanh công cụ còn chạy đồng bộ (thiếu `async`, bản cũ), làm chậm mỗi lượt gọi công cụ
 *  events: thiếu sự kiện mà bản này cần · script-missing: hook.js đang được trỏ tới không còn tồn tại · status-line: status line (Claude) cũ
 *  node-missing: hook gọi `node` mà máy không có Node.js, và có thể chuyển sang hook.ps1.
 */
export type DriftReason = "path" | "command" | "events" | "background" | "script-missing" | "status-line" | "node-missing";

export interface DriftInput {
  agent: HookAgent;
  /** Nội dung đã parse của file cấu hình (không phải object → coi như không có hook). */
  data: unknown;
  /** Lệnh hook mà bản này sẽ ghi. */
  expectedCommand: string;
  /** Đường dẫn hook.js mà bản này dùng (đích đã chép). */
  expectedPath: string;
  /** Sự kiện bắt buộc (KHÔNG gồm sự kiện quyền). */
  events: readonly string[];
  /** Sự kiện bản này cài chạy nền (`async`). Thiếu = agent không hỗ trợ, không kiểm. */
  asyncEvents?: ReadonlySet<string>;
  permissionEvent: string;
  /** Người dùng đã bật Allow/Deny trên island: thiếu hook xin quyền thì cảnh báo (không coi là lệch, không tự sửa). */
  wantPermission?: boolean;
  /** Dấu hiệu nhận diện mục của Agent Island trong lệnh. */
  mark: string;
  scriptExists(path: string): boolean;
  /** Chỉ Claude Code: lệnh status line mong đợi. */
  expectedStatusCommand?: string;
  /** Chỉ Windows: dạng hook.ps1 (không cần Node.js) cũng là lệnh đúng. */
  powershell?: { command: string; path: string };
  /** Máy không có Node.js? Chỉ được hỏi khi có lệnh `node` của Agent Island và có đường `powershell`. */
  nodeMissing?(): boolean;
}

export interface HookDrift {
  agent: HookAgent;
  state: "absent" | "ok" | "drift";
  reasons: DriftReason[];
  /** Đã có hook xin quyền (giữ nguyên khi sửa). */
  withPermission: boolean;
  /** Đã bật Allow/Deny mà chưa có hook xin quyền: chỉ cảnh báo, người dùng tự bấm cài lại. */
  missingPermission?: true;
  /** Đường dẫn hook.js đang được trỏ tới (khử trùng). */
  paths: string[];
  /** Dấu tay của đúng tình trạng lệch này: người dùng đã chọn "đừng hỏi lại" cho dấu tay nào thì chỉ hỏi lại khi dấu tay đổi. */
  fingerprint: string;
}

const isObj = (v: unknown): v is Record<string, unknown> => !!v && typeof v === "object" && !Array.isArray(v);

/** FNV-1a 32 bit → 8 ký tự hex. Đủ để phân biệt trạng thái lệch; không dùng cho bảo mật. */
export function fnv1a(s: string): string {
  let h = 0x811c9dc5;
  for (let i = 0; i < s.length; i++) { h ^= s.charCodeAt(i); h = Math.imul(h, 0x01000193) >>> 0; }
  return h.toString(16).padStart(8, "0");
}

/** Đường dẫn hook.ps1 trong lệnh `powershell.exe … -File "<đường dẫn>.ps1"`. */
const psScript = (command: string): string | null => /-File\s+"([^"]+\.ps1)"/i.exec(command)?.[1] ?? null;

/** Đường dẫn script trong một lệnh hook: `node "<đường dẫn>"` (cả dạng bọc PowerShell của Codex), `node <đường dẫn>` hoặc `-File "….ps1"`. */
export function extractScriptPath(command: string): string | null {
  const ps = psScript(command);
  if (ps) return ps;
  const q = /\bnode(?:\.exe)?\s+"([^"]+)"/i.exec(command);
  if (q) return q[1]!;
  const u = /\bnode(?:\.exe)?\s+([^\s"]+\.js)\b/i.exec(command);
  return u ? u[1]! : null;
}

/** So sánh đường dẫn kiểu Windows: không phân biệt hoa/thường, `/` = `\`, bỏ dấu phân cách cuối. */
export function samePath(a: string, b: string): boolean {
  const n = (p: string) => p.replace(/[\\/]+/g, "\\").replace(/\\$/, "").toLowerCase();
  return n(a) === n(b);
}

interface Found { event: string; command: string; async: boolean }

function oursOf(data: unknown, mark: string): Found[] {
  if (!isObj(data) || !isObj(data.hooks)) return [];
  const out: Found[] = [];
  const m = mark.toLowerCase();
  for (const [event, groups] of Object.entries(data.hooks)) {
    if (!Array.isArray(groups)) continue;
    for (const g of groups) {
      if (!isObj(g) || !Array.isArray(g.hooks)) continue;
      for (const h of g.hooks) if (isObj(h) && typeof h.command === "string" && h.command.toLowerCase().includes(m)) out.push({ event, command: h.command, async: h.async === true });
    }
  }
  return out;
}

export function analyzeHooks(i: DriftInput): HookDrift {
  const found = oursOf(i.data, i.mark);
  const sl = isObj(i.data) && isObj(i.data.statusLine) && typeof i.data.statusLine.command === "string" ? i.data.statusLine.command : undefined;
  const oursStatus = i.agent === "claude" && sl !== undefined && sl.toLowerCase().includes(i.mark.toLowerCase()) && sl.includes("--status");
  if (found.length === 0 && !oursStatus) return { agent: i.agent, state: "absent", reasons: [], withPermission: false, paths: [], fingerprint: fnv1a(`${i.agent}|absent`) };

  const withPermission = found.some((f) => f.event === i.permissionEvent);
  const reasons = new Set<DriftReason>();
  const paths: string[] = [];
  let noNode: boolean | undefined;
  /** Lệnh này gọi `node` trên máy không có Node.js (và chuyển sang hook.ps1 được). */
  const needsNode = (command: string, script: string | null): boolean => !!i.powershell && !!script && !psScript(command) && (noNode ??= i.nodeMissing?.() ?? false);
  for (const f of found) {
    const p = extractScriptPath(f.command);
    if (p && !paths.some((x) => samePath(x, p))) paths.push(p);
    const viaPs = i.powershell && psScript(f.command) !== null ? i.powershell : undefined;
    if (needsNode(f.command, p)) reasons.add("node-missing");
    else if (p && !samePath(p, viaPs?.path ?? i.expectedPath)) reasons.add("path");
    else if (f.command !== (viaPs?.command ?? i.expectedCommand)) reasons.add("command");
  }
  const need = [...i.events, ...(withPermission ? [i.permissionEvent] : [])];
  const have = new Set(found.map((f) => f.event));
  if (need.some((e) => !have.has(e))) reasons.add("events");
  if (found.some((f) => i.asyncEvents?.has(f.event) && !f.async)) reasons.add("background");
  if (paths.some((p) => !i.scriptExists(p))) reasons.add("script-missing");
  // Phần nối status line gốc của người dùng (` --chain <base64url>`) không phải là "lệch": chỉ so phần lệnh của Agent Island.
  if (oursStatus && i.expectedStatusCommand !== undefined) {
    const bare = sl!.replace(/ --chain [A-Za-z0-9_-]+\s*$/, "");
    const p = extractScriptPath(sl!);
    const stale = bare !== i.expectedStatusCommand && bare !== (i.powershell ? `${i.powershell.command} --status` : undefined);
    if (needsNode(bare, p)) reasons.add("node-missing");
    else if (stale) reasons.add("status-line");
    if ((stale || noNode) && p && !paths.some((x) => samePath(x, p))) paths.push(p);
  }
  const list = [...reasons].sort();
  return {
    agent: i.agent, state: list.length ? "drift" : "ok", reasons: list, withPermission, paths,
    ...(i.wantPermission && !withPermission && found.length > 0 ? { missingPermission: true as const } : {}),
    fingerprint: fnv1a(`${i.agent}|${list.join(",")}|${paths.map((p) => p.toLowerCase()).sort().join(",")}|${i.expectedCommand}`),
  };
}

// ----------------------------------------------------------------------------------------------------------------- chữ

export const REASON_TEXT: Record<DriftReason, { vi: string; en: string }> = {
  path: { vi: "hook đang trỏ tới một đường dẫn cũ", en: "the hook points to an old path" },
  command: { vi: "cách gọi hook đã đổi ở bản này", en: "this version calls the hook differently" },
  events: { vi: "thiếu một số sự kiện mà bản này cần", en: "some events this version needs are missing" },
  background: { vi: "hook quanh mỗi công cụ còn chạy kiểu cũ, làm chậm Claude Code", en: "the hooks around each tool still run the old way and slow Claude Code down" },
  "script-missing": { vi: "tệp hook không còn tồn tại", en: "the hook file no longer exists" },
  "status-line": { vi: "status line (giới hạn dùng) đã cũ", en: "the status line (usage limits) is outdated" },
  "node-missing": { vi: "máy không có Node.js nên hook hiện không chạy được; cập nhật sẽ chuyển sang PowerShell có sẵn của Windows", en: "this computer has no Node.js, so the hook cannot run; updating switches it to the PowerShell built into Windows" },
};

export type RepairChoice = "update" | "later" | "never";

export interface DriftNotice { title: string; message: string; detail: string; updateLabel: string; laterLabel: string; neverLabel: string }

const AGENT_NAME: Record<HookAgent, string> = { claude: "Claude Code", codex: "Codex" };

/** Nội dung hộp thoại HỎI trước khi ghi vào cấu hình của công cụ khác. `file` = tên hiển thị của tệp (ví dụ ~/.claude/settings.json). */
export function driftNotice(d: HookDrift, file: string, vi: boolean): DriftNotice {
  const name = AGENT_NAME[d.agent];
  const why = d.reasons.map((r) => REASON_TEXT[r][vi ? "vi" : "en"]).join("; ");
  const codexNote = d.agent === "codex"
    ? (vi ? "\n\nSau khi cập nhật, Codex có thể hỏi bạn xác nhận lại hook (lệnh /hooks) vì lệnh đã đổi." : "\n\nAfter updating, Codex may ask you to trust the hook again (the /hooks command) because the command changed.")
    : "";
  return vi
    ? {
        title: "Cập nhật hook Agent Island?",
        message: `Hook của Agent Island trong ${name} cần cập nhật.`,
        detail: `Tệp: ${file}\nLý do: ${why}.\n\nAgent Island chỉ sửa đúng các mục của mình, giữ nguyên mọi mục khác và tạo bản sao lưu bên cạnh tệp trước khi ghi. Nếu không cập nhật, ${name} có thể không còn báo trạng thái lên island.${codexNote}`,
        updateLabel: "Cập nhật (có sao lưu)", laterLabel: "Để sau", neverLabel: "Không hỏi lại",
      }
    : {
        title: "Update the Agent Island hook?",
        message: `The Agent Island hook in ${name} needs an update.`,
        detail: `File: ${file}\nReason: ${why}.\n\nAgent Island only edits its own entries, keeps everything else, and makes a backup next to the file before writing. If you skip this, ${name} may stop reporting its status to the island.${codexNote}`,
        updateLabel: "Update (with backup)", laterLabel: "Later", neverLabel: "Don't ask again",
      };
}
