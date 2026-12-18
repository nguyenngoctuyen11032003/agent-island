import { mkdirSync } from "node:fs";
import { dirname } from "node:path";
import { readJsonSafe, writeJsonAtomic } from "../safe-fs";
import { type HookAgent, type HookDrift, type RepairChoice } from "../../core/startup-hooks";
import { checkHooks, repairHook, type HookCheck, type HookPaths, type RepairDeps, type RepairResult } from "./check";

/**
 * Luồng "kiểm hook lúc khởi động" (g12-install). KHÔNG BAO GIỜ ghi im lặng: mọi thay đổi vào cấu hình của công cụ khác đều đi qua `ask()`
 * (hộp thoại hỏi người dùng). Chọn:
 *   update → sửa (có sao lưu) · later → bỏ qua lần này, lần mở sau hỏi lại · never → nhớ dấu tay của tình trạng lệch này, chỉ hỏi lại khi nó đổi.
 * Không import electron.
 */
export interface DeclineStore {
  has(agent: HookAgent, fingerprint: string): boolean;
  add(agent: HookAgent, fingerprint: string): void;
}

/** Lưu lựa chọn "Không hỏi lại" vào tệp JSON nhỏ (ghi nguyên tử, đọc có tự sửa). Không ném. */
export function createDeclineStore(file: string, log: (m: string) => void = () => {}): DeclineStore {
  const load = (): Record<string, string> => {
    try {
      const r = readJsonSafe<{ declined: Record<string, string> }>(file, { label: "hooks-repair", shape: (v) => {
        const d = v && typeof v === "object" ? (v as { declined?: unknown }).declined : undefined;
        if (!d || typeof d !== "object" || Array.isArray(d)) return { declined: {} };
        return { declined: Object.fromEntries(Object.entries(d as Record<string, unknown>).filter(([, x]) => typeof x === "string").map(([k, x]) => [k, String(x).slice(0, 32)])) };
      } });
      return r.value?.declined ?? {};
    } catch { return {}; }
  };
  return {
    has: (agent, fp) => load()[agent] === fp,
    add: (agent, fp) => {
      try { mkdirSync(dirname(file), { recursive: true }); writeJsonAtomic(file, { declined: { ...load(), [agent]: fp } }, { space: 1, backup: false }); }
      catch (e) { log(`ghi hooks-repair lỗi: ${(e as Error).message}`); }
    },
  };
}

export interface FlowDeps {
  paths: HookPaths;
  scriptExists?: (p: string) => boolean;
  /** HỎI người dùng. Hủy/đóng hộp thoại = "later". */
  ask(c: HookCheck & { drift: HookDrift }): Promise<RepairChoice>;
  declines: DeclineStore;
  repair: RepairDeps;
  log(m: string): void;
}

export type FlowAction = "none" | "skipped-declined" | "later" | "never" | "updated" | "error" | "unreadable";
export interface FlowOutcome { agent: HookAgent; action: FlowAction; drift?: HookDrift; backup?: string | null; error?: string }

export async function runHookCheck(d: FlowDeps): Promise<FlowOutcome[]> {
  const out: FlowOutcome[] = [];
  for (const c of checkHooks(d.paths, { scriptExists: d.scriptExists })) {
    if (c.error || !c.drift) { d.log(`hook ${c.agent}: không đọc được cấu hình, không đụng vào (${c.error ?? "?"})`); out.push({ agent: c.agent, action: "unreadable", ...(c.error ? { error: c.error } : {}) }); continue; }
    if (c.drift.state !== "drift") { out.push({ agent: c.agent, action: "none", drift: c.drift }); continue; }
    if (d.declines.has(c.agent, c.drift.fingerprint)) { d.log(`hook ${c.agent}: lệch (${c.drift.reasons.join(",")}) nhưng người dùng đã chọn không hỏi lại`); out.push({ agent: c.agent, action: "skipped-declined", drift: c.drift }); continue; }
    d.log(`hook ${c.agent}: lệch (${c.drift.reasons.join(",")}): hỏi người dùng`);
    let choice: RepairChoice = "later";
    try { choice = await d.ask({ ...c, drift: c.drift }); } catch (e) { d.log(`hỏi hook ${c.agent} lỗi: ${(e as Error).message}`); }
    if (choice === "never") { d.declines.add(c.agent, c.drift.fingerprint); out.push({ agent: c.agent, action: "never", drift: c.drift }); continue; }
    if (choice !== "update") { out.push({ agent: c.agent, action: "later", drift: c.drift }); continue; }
    const r: RepairResult = repairHook(c.agent, d.paths, c.drift, d.repair);
    if (r.ok) { d.log(`hook ${c.agent}: đã cập nhật${r.backup ? " (có sao lưu)" : ""}`); out.push({ agent: c.agent, action: "updated", drift: c.drift, backup: r.backup }); }
    else { d.log(`hook ${c.agent}: cập nhật lỗi: ${r.error}`); out.push({ agent: c.agent, action: "error", drift: c.drift, error: r.error }); }
  }
  return out;
}
