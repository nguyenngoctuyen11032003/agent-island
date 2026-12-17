import { readdirSync, readFileSync, statSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import dict from "../../src/renderer/i18n/calendar";
import { makeTc, tcMaybe } from "../../src/renderer/calendar/i18n";

const ROOT = join(__dirname, "..", "..", "src", "renderer");
function walk(dir: string, out: string[] = []): string[] {
  for (const n of readdirSync(dir)) { const p = join(dir, n); if (statSync(p).isDirectory()) walk(p, out); else if (/\.(ts|tsx)$/.test(n)) out.push(p); }
  return out;
}
const MINE = [...walk(join(ROOT, "calendar")), ...walk(join(ROOT, "today")), join(ROOT, "TodayTab.tsx"), join(ROOT, "CalendarTab.tsx"), join(ROOT, "settings-tabs", "calendar.tsx"), join(ROOT, "tabs", "today.ts")];

describe("i18n calendar", () => {
  it("vi và en có cùng bộ khóa, không có chuỗi rỗng, khóa không chứa dấu chấm", () => {
    expect(Object.keys(dict.en).sort()).toEqual(Object.keys(dict.vi).sort());
    for (const lang of ["vi", "en"] as const) for (const [k, s] of Object.entries(dict[lang])) { expect(s, `${lang}.${k}`).not.toBe(""); expect(k.includes("."), k).toBe(false); }
  });
  it("biến {n}, {title}… giống nhau ở hai ngôn ngữ", () => {
    const vars = (s: string) => [...s.matchAll(/\{(\w+)\}/g)].map((m) => m[1]).sort().join(",");
    for (const k of Object.keys(dict.vi)) expect(vars((dict.en as Record<string, string>)[k]!), k).toBe(vars((dict.vi as Record<string, string>)[k]!));
  });
  it("có chuỗi cho mọi giai đoạn nhắc, lựa chọn hoãn, trạng thái tài khoản, lỗi kết nối, quyền", () => {
    const need = [
      ...["early", "soon", "imminent", "now", "started"].map((s) => `stage_${s}`),
      ...["1", "5", "10", "free", "free_short"].map((s) => `snooze_${s}`),
      ...["ok", "syncing", "needs_auth", "error", "offline_cache"].map((s) => `acc_${s}`),
      ...["read", "write", "tasks"].map((s) => `scope_${s}`),
      ...["google", "graph", "caldav"].map((s) => `prov_${s}`),
      ...["cancelled", "unavailable", "auth", "network", "revoked", "rate-limit", "http", "invalid-response"].map((s) => `conn_err_${s.replace("-", "_")}`),
      ...["c_clientId", "c_clientSecret", "c_url", "c_user", "c_password", "wh_days", "wh_order"],
      ...[0, 1, 2, 3, 4, 5, 6].flatMap((d) => [`day_${d}`, `dayFull_${d}`]),
      ...["joinFailed", "actionFailed", "taskFailed", "linkFailed", "snoozed", "notMeetingDone", "noteSaved", "taskCreated", "taskUnsupported"],
    ];
    for (const lang of ["vi", "en"] as const) for (const k of need) expect(tcMaybe(lang, k), `${lang}.${k}`).not.toBeNull();
  });
  it("mọi khóa được mã nguồn M3-ui tham chiếu đều tồn tại (tc(\"…\"), t(\"calendar.…\"), key: \"…\")", () => {
    const refs = new Set<string>();
    for (const f of MINE) {
      const src = readFileSync(f, "utf8");
      for (const m of src.matchAll(/\btc?\(\s*"([A-Za-z0-9_]+)"/g)) refs.add(m[1]!);
      for (const m of src.matchAll(/\bt\(\s*"calendar\.([A-Za-z0-9_]+)"/g)) refs.add(m[1]!);
      for (const m of src.matchAll(/\bt\(\s*`calendar\.([A-Za-z0-9_]+)\$\{/g)) refs.add(`${m[1]}*`);
    }
    const keys = Object.keys(dict.vi);
    const missing = [...refs].filter((k) => (k.endsWith("*") ? !keys.some((x) => x.startsWith(k.slice(0, -1))) : !keys.includes(k)));
    expect(missing).toEqual([]);
    expect(refs.size).toBeGreaterThan(40);
  });
  it("makeTc chèn biến và quay về tiếng Việt khi thiếu khóa", () => {
    expect(makeTc("vi")("missedLine", { title: "X", time: "09:00", ago: "12 phút trước" })).toBe("Bạn lỡ cuộc họp X lúc 09:00 (12 phút trước)");
    expect(makeTc("en")("agoMin", { n: 3 })).toBe("3 min ago");
    expect(tcMaybe("vi", "khong-co")).toBeNull();
  });
  it("mã nguồn M3-ui không dùng emoji làm icon", () => {
    const emoji = /[\u{1F300}-\u{1FAFF}\u{2600}-\u{27BF}\u{2B50}\u{2B06}\u{23F0}-\u{23FF}]/u;
    for (const f of MINE) expect(emoji.test(readFileSync(f, "utf8")), f).toBe(false);
    expect(emoji.test(JSON.stringify(dict))).toBe(false);
  });
});
