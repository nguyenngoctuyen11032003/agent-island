import { createElement, type ReactNode } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import type { LaActivityView, LaConnectorView, LaPluginView } from "../../src/core/m9-types";
import type { Snapshot } from "../../src/core/types";
import type { RawLaBridge } from "../../src/renderer/live/bridge";

export const html = (n: ReactNode): string => renderToStaticMarkup(n as never);
export { createElement };

/** Token GIẢ chỉ dùng trong test (không phải token thật). */
export const FAKE_TOKEN = "ail_FAKE-TOKEN-FOR-TESTS-ONLY-0123456789abcdef";

export const act = (over: Partial<LaActivityView> = {}): LaActivityView => ({
  v: 1, id: "a1", source: "build-bot", sourceName: "Build bot", kind: "status", title: "Đang build", actions: [], priority: "normal", tone: "info", privacy: "public",
  createdAt: 1000, updatedAt: 2000, expiresAt: 999999, ...over,
});

export const plugin = (over: Partial<LaPluginView> = {}): LaPluginView => ({
  id: "build-bot", name: "build-bot", tokenPrefix: "ail_AbCd", permissions: ["liveActivity.write"], networkHosts: [], enabled: true, origin: "manual", createdAt: 1000, state: "active", activeCount: 2, ...over,
});

export const conn = (over: Partial<LaConnectorView> = {}): LaConnectorView => ({ id: "ci", enabled: true, status: "running", restarts: 0, ...over });

export const snap = (over: { la?: boolean; activities?: unknown; privacy?: boolean; overlays?: string[] } = {}): Snapshot =>
  ({
    settings: { features: { la: { enabled: over.la ?? true } }, privacy: over.privacy ?? false },
    profile: over.overlays ? { state: { overlays: over.overlays } } : undefined,
    data: over.activities === undefined ? {} : { liveactivity: { activities: over.activities } },
    now: 0,
  }) as unknown as Snapshot;

/** Cầu giả: ghi lại lời gọi; `handlers[name]` trả giá trị (hoặc ném). */
export function fakeRaw(handlers: Record<string, (...a: unknown[]) => unknown> = {}) {
  const calls: Array<[string, unknown[]]> = [];
  const listeners = new Map<string, Array<(d: unknown) => void>>();
  const raw: RawLaBridge = {
    invoke: async (name, ...args) => { calls.push([name, args]); const h = handlers[name]; if (!h) return undefined; return h(...args); },
    on: (ev, cb) => { listeners.set(ev, [...(listeners.get(ev) ?? []), cb]); return () => { listeners.set(ev, (listeners.get(ev) ?? []).filter((x) => x !== cb)); }; },
  };
  return { raw, calls, emit: (ev: string, d: unknown) => (listeners.get(ev) ?? []).forEach((f) => f(d)), listenerCount: (ev: string) => (listeners.get(ev) ?? []).length };
}
