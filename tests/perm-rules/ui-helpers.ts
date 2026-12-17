// Tiện ích test giao diện không cần jsdom: duyệt cây phần tử của view "thuần" (không hook) và render tĩnh bằng LangContext.
import { createElement, isValidElement, type ReactElement, type ReactNode } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { vi } from "vitest";
import type { DecisionLogEntry, PermRule } from "../../src/core/agent-types";
import { LangContext, type Lang } from "../../src/renderer/i18n";
import type { PermApi } from "../../src/renderer/perm/api";
import { ConfirmButton, Num, Toggle } from "../../src/renderer/settings-ui";
import { AddCommandForm } from "../../src/renderer/perm/SafeListView";
import { makeTp } from "../../src/renderer/perm/i18n";

export const html = (node: ReactNode, lang: Lang = "vi"): string => renderToStaticMarkup(createElement(LangContext.Provider, { value: lang }, node));
export const tp = makeTp;

// eslint-disable-next-line @typescript-eslint/no-explicit-any
export type El = ReactElement<any>;
/** Thành phần có hook: không gọi như hàm, coi là lá (kiểm bằng props). */
const LEAVES = new Set<unknown>([Toggle, ConfirmButton, Num, AddCommandForm]);

/** Mọi phần tử trong cây, mở rộng các thành phần hàm không hook (RuleItem, ReviewBanner, LogRow…). */
export function elements(node: ReactNode): El[] {
  const out: El[] = [];
  const go = (n: ReactNode): void => {
    if (Array.isArray(n)) { n.forEach(go); return; }
    if (!isValidElement(n)) return;
    const el = n as El;
    out.push(el);
    if (typeof el.type === "function" && !LEAVES.has(el.type)) go((el.type as (p: unknown) => ReactNode)(el.props));
    else go(el.props?.children);
  };
  go(node);
  return out;
}

export function textOf(node: ReactNode): string {
  if (node === null || node === undefined || typeof node === "boolean") return "";
  if (typeof node === "string" || typeof node === "number") return String(node);
  if (Array.isArray(node)) return node.map(textOf).join("");
  if (!isValidElement(node)) return "";
  const el = node as El;
  if (typeof el.type === "function" && !LEAVES.has(el.type)) return textOf((el.type as (p: unknown) => ReactNode)(el.props));
  return textOf(el.props?.children);
}

export const byType = (root: ReactNode, type: string): El[] => elements(root).filter((e) => e.type === type);
export const byAria = (root: ReactNode, label: string): El | undefined => elements(root).find((e) => e.props?.["aria-label"] === label);
export const byAriaStarts = (root: ReactNode, prefix: string): El[] => elements(root).filter((e) => typeof e.props?.["aria-label"] === "string" && (e.props["aria-label"] as string).startsWith(prefix));
export const withClass = (root: ReactNode, cls: string): El[] => elements(root).filter((e) => typeof e.props?.className === "string" && (e.props.className as string).split(/\s+/).includes(cls));
export const buttonByText = (root: ReactNode, text: string): El | undefined => byType(root, "button").find((b) => textOf(b).trim() === text);

export const NOW = 1_800_000_000_000;
export const DAY = 86_400_000;
export const mkRule = (over: Partial<PermRule> & { id: string }): PermRule => ({
  createdAt: NOW - DAY, scope: { kind: "command", tool: "Bash", command: "npm test", match: "prefix", dir: "C:\\proj\\app" }, expiry: "forever", agent: "claude", uses: 0, by: "island", remindAt: NOW + 29 * DAY, ...over,
});
export const mkEntry = (over: Partial<DecisionLogEntry> & { id: string }): DecisionLogEntry => ({
  ts: NOW, agent: "claude", sessionId: "s1", project: "C:\\proj\\app", tool: "Bash", command: "npm test", danger: [], result: "allow", by: "island", ...over,
} as DecisionLogEntry);

/** PermApi giả: mỗi hàm là vi.fn, ghi đè theo nhu cầu. */
export function fakeApi(over: Partial<PermApi> = {}): { [K in keyof PermApi]: ReturnType<typeof vi.fn> } & PermApi {
  const api = {
    rules: vi.fn(async () => [] as PermRule[]),
    ruleRevoke: vi.fn(async () => true),
    ruleExpiry: vi.fn(async () => true),
    ruleRemind: vi.fn(async () => true),
    log: vi.fn(async () => [] as DecisionLogEntry[]),
    logExport: vi.fn(async () => ({ ok: true, path: "C:\\x\\log.json", count: 2 })),
    logClear: vi.fn(async () => 3),
    safeList: vi.fn(async () => ({ enabled: false, commands: [] as string[] })),
    ...over,
  };
  return api as never;
}

/** Cầu window.island giả cho createPermApi mặc định. */
export function installBridge(invoke: (name: string, ...a: unknown[]) => Promise<unknown>): () => void {
  const g = globalThis as unknown as { window?: unknown };
  const before = g.window;
  g.window = { island: { perm: { invoke } } };
  return () => { if (before === undefined) delete g.window; else g.window = before; };
}
