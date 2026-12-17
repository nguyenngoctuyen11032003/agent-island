import { describe, expect, it } from "vitest";
import dict from "../../src/renderer/i18n/inbox";
import { fmt, ti, tiMaybe } from "../../src/renderer/inbox/i18n";
import type { HealthReason, ReasonCode, Verdict } from "../../src/core/inbox-types";
import type { InboxFilter } from "../../src/core/inbox-ipc";

const REASONS: ReasonCode[] = [
  "vip", "keyword", "mention", "repeat-sender", "missed-call", "call", "calendar-soon", "agent-permission", "noise-aumid", "promo", "low-engagement",
  "dnd", "meeting", "focus", "fullscreen", "screen-share", "locked", "profile:quiet", "muted-conversation", "muted-source", "muted-account", "muted-app",
  "snoozed", "user-rule", "storm-throttle", "conversation-cooldown", "grouped", "sensitive-redacted", "source-unreliable", "source-degraded", "default-show", "default-inbox-only",
];
const HEALTH: HealthReason[] = ["permission-revoked", "app-notifications-off", "source-app-not-running", "token-expired", "offline", "rate-limited", "helper-died", "unsupported-os", "sync-stalled", "no-data-24h", "bad-config", "unknown"];
const VERDICTS: Verdict[] = ["pending", "show", "hold", "inbox-only", "silent"];
const FILTERS: InboxFilter[] = ["all", "urgent", "people", "work", "other", "silenced"];

describe("i18n inbox", () => {
  it("vi và en có cùng bộ khóa, không chuỗi rỗng", () => {
    expect(Object.keys(dict.en).sort()).toEqual(Object.keys(dict.vi).sort());
    for (const lang of ["vi", "en"] as const) for (const [k, s] of Object.entries(dict[lang])) expect(s, `${lang}.${k}`).not.toBe("");
  });
  it("có câu cho mọi mã lý do, lý do sức khỏe, verdict, bộ lọc", () => {
    const need = [...REASONS.map((r) => `r_${r}`), ...HEALTH.map((r) => `hr_${r}`), ...VERDICTS.map((v) => `v_${v}`), ...FILTERS.map((f) => `f_${f}`)];
    for (const lang of ["vi", "en"] as const) for (const k of need) expect(tiMaybe(lang, k), `${lang}.${k}`).not.toBeNull();
  });
  it("khóa không chứa dấu chấm (quy ước define.ts)", () => {
    for (const k of Object.keys(dict.vi)) expect(k.includes(".")).toBe(false);
  });
  it("fmt chèn biến, giữ nguyên biến thiếu", () => {
    expect(fmt("Tin từ {source}", { source: "Zalo" })).toBe("Tin từ Zalo");
    expect(fmt("{n} / {m}", { n: 3 })).toBe("3 / {m}");
    expect(ti("en", "badge", { n: 5 })).toBe("5 unread");
    expect(tiMaybe("vi", "khong-co")).toBeNull();
  });
});
