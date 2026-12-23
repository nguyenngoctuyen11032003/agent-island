/** Nguồn "trả lời ngay": tính toán, đổi đơn vị, giờ các múi giờ, hẹn giờ, giao việc cho agent, tìm web. */
import { ambiguousNumber, calculate, formatNumber, type Dot3, looksLikeMath, parseAgent, parseKind, parseTimer, parseWeb, searchUrl } from "../../../core/launcher";
import { convertUnits } from "../../../core/lnc-units";
import { parseZoneQuery } from "../../../core/lnc-zones";
import type { LauncherHit, LauncherProvider } from "../types";
import { msg } from "./util";

export const calcProvider: LauncherProvider = {
  id: "calc", group: "calc", modes: ["search", "calc"],
  search(ctx) {
    const t = ctx.text;
    if (!t || (ctx.mode === "search" && !looksLikeMath(t))) return [];
    // "12.500*3" đọc được hai cách: hiện CẢ HAI và nói rõ đã hiểu thế nào; cách quen thuộc của ngôn ngữ đang dùng đứng trước.
    const odd = ambiguousNumber(t);
    const ways: Dot3[] = odd ? (ctx.vi ? ["thousands", "decimal"] : ["decimal", "thousands"]) : ["decimal"];
    return ways.flatMap((way, i): LauncherHit[] => {
      const v = calculate(t, way);
      if (v === null) return [];
      const out = formatNumber(v);
      const read = odd ? ` · ${msg(ctx.vi, `${odd} là ${formatNumber(Number(way === "thousands" ? odd.replace(".", "") : odd))}`, `reading ${odd} as ${formatNumber(Number(way === "thousands" ? odd.replace(".", "") : odd))}`)}` : "";
      return [{ title: `= ${out}`, sub: `${t}${read} · ${msg(ctx.vi, "Enter để chép kết quả", "Enter to copy the result")}`, icon: "calc", hint: msg(ctx.vi, "Chép", "Copy"), score: 100 - i, run: () => { ctx.deps.copyText(out); return { ok: true }; } }];
    });
  },
};

export const unitsProvider: LauncherProvider = {
  id: "units", group: "units", modes: ["search", "calc"],
  search(ctx) {
    const c = ctx.text ? convertUnits(ctx.text) : null;
    if (!c) return [];
    return [{ title: c.text, sub: `${c.line} · ${msg(ctx.vi, "Enter để chép", "Enter to copy")}`, icon: "units", hint: msg(ctx.vi, "Chép", "Copy"), score: 100, run: () => { ctx.deps.copyText(c.text); return { ok: true }; } }];
  },
};

export const zonesProvider: LauncherProvider = {
  id: "zones", group: "zones", modes: ["search"],
  search(ctx) {
    if (!ctx.text) return [];
    const r = parseZoneQuery(ctx.text, { now: ctx.now, vi: ctx.vi, localZone: ctx.deps.localZone(), zones: ctx.settings.zones, allowBareCity: true });
    if (!r) return [];
    return r.lines.map((l, i): LauncherHit => {
      const day = l.dayDiff === 0 ? "" : ` (${l.dayDiff > 0 ? "+" : ""}${l.dayDiff} ${msg(ctx.vi, "ngày", "day")})`;
      return {
        title: `${l.time}${day} · ${l.zone.label}`,
        sub: r.kind === "convert" ? `${r.source} → ${l.date} · ${l.offset}` : `${l.date} · ${l.offset}`,
        icon: "zones", hint: msg(ctx.vi, "Chép giờ", "Copy time"), score: 100 - i,
        run: () => { ctx.deps.copyText(l.time); return { ok: true }; },
      };
    });
  },
};

export const timerProvider: LauncherProvider = {
  id: "timer", group: "timer", modes: ["search"],
  search(ctx) {
    const { deps } = ctx;
    if (!deps.startTimer || !ctx.text) return [];
    const t = parseTimer(ctx.text, deps.focusMinutes());
    if (!t) return [];
    return [{ title: msg(ctx.vi, `Hẹn giờ ${t.label}`, `Timer ${t.label}`), sub: msg(ctx.vi, "Đếm ngược hiện trên island", "Countdown shows on the island"), icon: "timer", hint: msg(ctx.vi, "Bắt đầu", "Start"), score: 95, run: () => (deps.startTimer!(t.minutes, t.label) ? { ok: true } : { ok: false, message: msg(ctx.vi, "Module Hẹn giờ đang tắt.", "The Timer module is off.") }) }];
  },
};

export const agentProvider: LauncherProvider = {
  id: "agent", group: "agent", modes: ["search"],
  search(ctx) {
    const { deps } = ctx;
    const a = ctx.text ? parseAgent(ctx.text) : null;
    if (!a || !deps.startAgent) return [];
    return [{ title: `${a.agent === "claude" ? "Claude" : "Codex"}: ${a.task}`, sub: msg(ctx.vi, "Mở terminal mới và giao việc", "Open a new terminal with this task"), icon: "sparkle", hint: msg(ctx.vi, "Giao việc", "Run"), score: 90, run: () => deps.startAgent!(a.agent, a.task) }];
  },
};

/** "g thời tiết" (tiền tố web) hoặc dòng dự phòng "Tìm … trên web" cho mọi câu tìm kiếm thường (trừ khi đang giao việc cho agent). */
export const webProvider: LauncherProvider = {
  id: "web", group: "web", modes: ["search"],
  search(ctx) {
    const q = ctx.text;
    if (!q) return [];
    const explicit = parseWeb(q);
    if (!explicit && (parseAgent(q) || parseKind(q))) return [];
    const term = explicit ?? q;
    const url = searchUrl(term);
    return [{ title: explicit ? msg(ctx.vi, `Tìm trên web: ${term}`, `Search the web: ${term}`) : msg(ctx.vi, `Tìm “${term}” trên web`, `Search the web for “${term}”`), sub: "DuckDuckGo", icon: "link", hint: msg(ctx.vi, "Mở trình duyệt", "Open browser"), score: explicit ? 100 : 1, run: async () => { await ctx.deps.openExternal(url); return { ok: true }; } }];
  },
};
