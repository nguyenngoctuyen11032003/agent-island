import { beforeEach, expect, it, vi } from "vitest";

const st = vi.hoisted(() => ({ path: "" }));
vi.mock("electron", () => ({ app: { getPath: () => "C:\\Tai-ve" } }));
vi.mock("../../src/main/app/agents-hub", () => ({ agentsSettings: () => ({}), hub: { perm: { log: { exportTo: (p: string) => { st.path = p; return { ok: true, path: p, count: 1 }; } } } } }));
import { register } from "../../src/main/features/perm";

beforeEach(() => { vi.useFakeTimers(); return () => { vi.useRealTimers(); }; });

it("xuất nhật ký quyết định lúc 0:30 sáng: tên tệp mang ngày trên đồng hồ máy, không phải ngày UTC hôm trước", () => {
  vi.setSystemTime(new Date(2026, 0, 5, 0, 30));
  const h = new Map<string, (...a: unknown[]) => unknown>();
  register({ handle: (c: string, fn: (...a: unknown[]) => unknown) => { h.set(c, fn); }, on: () => {}, settings: () => ({}), broadcast: () => {}, log: () => {} } as never);
  h.get("perm:logExport")!();
  expect(st.path).toContain("2026-01-05");
});
