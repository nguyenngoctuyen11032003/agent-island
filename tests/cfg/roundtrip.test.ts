import { afterAll, describe, expect, it, vi } from "vitest";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

const tmp = mkdtempSync(join(tmpdir(), "ai-roundtrip-"));
vi.stubEnv("AGENT_ISLAND_HOME", tmp);
import { exportConfig, FEATURE_EXPORT, importConfig, TOP_EXPORT } from "../../src/core/settings-export";
import { DEFAULTS } from "../../src/main/settings";
import { FRAGMENTS } from "../../src/main/settings-fragments";

afterAll(() => { vi.unstubAllEnvs(); rmSync(tmp, { recursive: true, force: true }); });

// Xuất rồi nhập phải giữ được MỌI khóa trong danh sách với giá trị KHÁC mặc định: thử trên mặc định thì khóa bị rơi cũng không lộ ra.

type Obj = Record<string, unknown>;
const env = { defaults: DEFAULTS as unknown as Obj, fragments: FRAGMENTS };
const get = (o: unknown, path: string) => path.split(".").reduce<unknown>((c, k) => (c && typeof c === "object" ? (c as Obj)[k] : undefined), o);
function put(o: Obj, path: string, v: unknown): Obj {
  const out = structuredClone(o); const ks = path.split("."); let c = out;
  for (const k of ks.slice(0, -1)) { c[k] = { ...(c[k] as Obj | undefined) }; c = c[k] as Obj; }
  c[ks.at(-1)!] = v; return out;
}
const same = (a: unknown, b: unknown) => JSON.stringify(a) === JSON.stringify(b);

/** Ô ghi phím tắt tạo ra chuỗi này khi bấm Ctrl+Alt+Shift+Space: 32 ký tự liền, từng bị lớp chặn "chuỗi đặc dài" tưởng là khóa bí mật. */
const LONG_KEY = "CommandOrControl+Alt+Shift+Space";
/** Các giá trị liệt kê không suy ra được từ mặc định (LONG_KEY đứng đầu để mọi khóa phím tắt đều được thử với nó). */
const STRINGS = [LONG_KEY, "tool-project", "light", "dark", "left", "right", "orb", "hide", "ask", "session", "project", "once", "always", "copy", "path", "auto", "claude", "codex", "low", "high", "recent", "name", "status", "state", "project-name", "activity", "1h", "today", "opus", "sonnet", "gpt-5", "haiku", "Control+Alt+Shift+F9", "never", "day", "week", "7d", "30d", "cat", "corner", "gold", "subtle"];
const ARRAYS: unknown[] = [["alpha.exe", "beta.exe"], ["alpha", "beta"], [5, 15], [1, 2, 3], [5], ["coder"], ["dev"], ["clocks", "units"], ["Asia/Tokyo", "Europe/London"], ["gaming", "meeting"], ["meeting", "gaming", "movie"], []];
function candidates(d: unknown): unknown[] {
  if (typeof d === "boolean") return [!d];
  if (typeof d === "number") return [d + 1, d - 1, d + 5, d - 5, d + 10, d - 10, d * 2, d / 2, 5, 10, 60];
  if (typeof d === "string") return STRINGS;
  if (Array.isArray(d)) return [...ARRAYS, [...d].reverse(), d.slice(1)];
  return [];
}

describe("xuất rồi nhập giữ nguyên từng khóa (giá trị khác mặc định)", () => {
  for (const f of FRAGMENTS) for (const path of FEATURE_EXPORT[f.ns] ?? []) {
    if (path === "placement.pushWindows") continue; // mảnh ui luôn trả false (chưa bật được): không có giá trị khác mặc định
    it(`features.${f.ns}.${path}`, () => {
      const base = structuredClone(f.defaults) as Obj;
      const d = get(base, path);
      const v = candidates(d).find((c) => !same(c, d) && same(get(f.validate(put(base, path, c), base as never), path), c));
      expect(v, "không tìm được giá trị thử hợp lệ khác mặc định").toBeDefined();
      const a = { ...structuredClone(DEFAULTS), features: { ...structuredClone(DEFAULTS.features), [f.ns]: put(base, path, v) } } as unknown as Obj;
      const file = JSON.parse(JSON.stringify(exportConfig(a, env, 0)));
      const r = importConfig(file, structuredClone(DEFAULTS) as unknown as Obj, env);
      expect(get(r.patch, `features.${f.ns}.${path}`)).toEqual(v);
      expect(r.skipped).toEqual([]);
    });
  }
  it("khóa cấp gốc: phím tắt dài nhất, danh sách tab, chủ đề, số ở hai đầu khoảng", () => {
    const a = { ...structuredClone(DEFAULTS), hotkey: LONG_KEY, launcherHotkey: "CommandOrControl+Alt+Shift+Super+PageDown", liveHotkey: "", display: "cursor", tabOrder: ["notes", "agents"], hiddenTabs: ["clip"], pinnedTabs: ["agents", "clip"], theme: "aurora", staleSec: 1800, powerSaver: "on" } as unknown as Obj;
    const r = importConfig(JSON.parse(JSON.stringify(exportConfig(a, env, 0))), structuredClone(DEFAULTS) as unknown as Obj, env);
    for (const k of ["hotkey", "launcherHotkey", "liveHotkey", "display", "tabOrder", "hiddenTabs", "pinnedTabs", "theme", "staleSec", "powerSaver"]) expect(r.patch[k], k).toEqual(a[k]);
    for (const k of Object.keys(TOP_EXPORT)) expect(r.accepted, k).toContain(k);
  });
});
