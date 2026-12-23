/** Nguồn: ứng dụng (Start Menu), tệp (chỉ mục), tệp gần đây (thư mục Recent của Windows), lệnh island. */
import { fold, kindOfExt, KIND_EXT, parseKind } from "../../../core/launcher";
import { matchCommands } from "../../../core/lnc-commands";
import { fuzzyScoreFolded } from "../../../core/lnc-fuzzy";
import { searchScored } from "../../launcher-index";
import type { LauncherHit, LauncherProvider, ProviderCtx, RecentFile } from "../types";
import { msg, openPathResult, tailDir, toResult } from "./util";

const openOrReveal = (ctx: ProviderCtx, path: string, revealPath?: () => string | null) => async (o: { alt: boolean }) => {
  if (o.alt) { const p = revealPath ? revealPath() : path; if (p) ctx.deps.showInFolder(p); return { ok: !!p }; }
  return openPathResult(ctx.deps, path);
};

export function appsProvider(): LauncherProvider {
  return {
    id: "apps", group: "apps", modes: ["search"],
    search(ctx) {
      if (!ctx.text) return [];
      const q = fold(ctx.text).trim();
      // "code", "photos", "music" vừa là loại tệp vừa là tên ứng dụng: vẫn tìm ứng dụng, nhưng chỉ nhận khớp từ đầu một từ (không khớp mờ).
      const min = parseKind(ctx.text) ? 50 : 1;
      const hits: Array<{ s: number; len: number; hit: LauncherHit }> = [];
      for (const e of ctx.deps.apps()) {
        const s = fuzzyScoreFolded(e.folded, q);
        if (s < min) continue;
        hits.push({ s, len: e.folded.length, hit: { title: e.name, sub: msg(ctx.vi, "Ứng dụng", "Application"), icon: "app", hint: msg(ctx.vi, "Mở", "Open"), altHint: msg(ctx.vi, "Hiện trong thư mục", "Show in folder"), score: s, key: `app:${e.path.toLowerCase()}`, dedupe: e.name.toLowerCase(), run: openOrReveal(ctx, e.path) } });
      }
      return hits.sort((a, b) => b.s - a.s || a.len - b.len).slice(0, 6).map((x) => x.hit);
    },
  };
}

export function filesProvider(): LauncherProvider {
  return {
    id: "files", group: "files", modes: ["search"],
    search(ctx) {
      if (!ctx.text) return [];
      const kind = parseKind(ctx.text);
      const list = ctx.deps.files();
      if (!list.length) return [];
      const found = kind ? searchScored(list, kind.rest, { limit: 6 }, new Set(KIND_EXT[kind.kind])) : searchScored(list, ctx.text, { limit: 6 });
      return found.map(({ e, s }): LauncherHit => ({
        title: e.name, sub: tailDir(e.path), icon: kindOfExt(e.ext) ? `ext:.${e.ext}` : "file",
        hint: msg(ctx.vi, "Mở", "Open"), altHint: msg(ctx.vi, "Hiện trong thư mục", "Show in folder"),
        // Tệp xếp sau ứng dụng khi bằng điểm; loại tệp ("images …") đã chọn rõ nên giữ nguyên điểm.
        score: kind ? s + 20 : s * 0.9, key: `file:${e.path.toLowerCase()}`, dedupe: e.name.toLowerCase(), run: openOrReveal(ctx, e.path),
      }));
    },
  };
}

const LNK = /\.lnk$/i;
/** Lời xác nhận lệnh nguy hiểm còn hiệu lực bao lâu. */
const CONFIRM_MS = 10_000;

/** Tệp gần đây: đọc thư mục Recent (qua deps.recent), nhớ 10 giây; chỉ đọc khi launcher mở (warm) hoặc có truy vấn. */
export function recentProvider(): LauncherProvider {
  let cache: readonly RecentFile[] | null = null, at = 0, loading: Promise<void> | null = null;
  const load = (ctx: { deps: ProviderCtx["deps"] }) => {
    if (!ctx.deps.recent) return Promise.resolve();
    if (loading) return loading;
    loading = ctx.deps.recent.list().then((l) => { cache = l; at = ctx.deps.now(); }, () => { cache = cache ?? []; }).finally(() => { loading = null; });
    return loading;
  };
  return {
    id: "recent", group: "files", modes: ["search"],
    warm(deps) { if (deps.recent && (!cache || deps.now() - at > 10_000)) void load({ deps }); },
    async search(ctx) {
      if (!ctx.text || !ctx.deps.recent || parseKind(ctx.text)) return [];
      if (!cache) await load(ctx);
      const q = fold(ctx.text).trim();
      const out: Array<{ s: number; hit: LauncherHit }> = [];
      for (const r of cache ?? []) {
        const name = r.name.replace(LNK, "");
        const s = fuzzyScoreFolded(fold(name), q);
        if (s <= 0) continue;
        out.push({ s, hit: { title: name, sub: msg(ctx.vi, "Gần đây", "Recent"), icon: "file", hint: msg(ctx.vi, "Mở", "Open"), altHint: msg(ctx.vi, "Hiện trong thư mục", "Show in folder"), score: s + 10 - Math.min(5, Math.max(0, (ctx.now - r.mtime) / 86_400_000)), key: `recent:${r.path.toLowerCase()}`, dedupe: name.toLowerCase(), run: openOrReveal(ctx, r.path, () => (LNK.test(r.path) ? ctx.deps.recent?.target?.(r.path) ?? null : r.path)) } });
      }
      return out.sort((a, b) => b.hit.score - a.hit.score).slice(0, 4).map((x) => x.hit);
    },
  };
}

/** Lệnh island: ở chế độ `>` hiện mọi lệnh khớp; ở tìm kiếm thường chỉ hiện khi khớp đầu tên/từ khóa (điểm ≥ 70). */
export function commandsProvider(): LauncherProvider {
  // Mốc chờ xác nhận nằm ngoài hit: khi chỉ mục đang dựng, launcher hỏi lại mỗi 1,5 s và hit được tạo mới liên tục.
  const armedAt = new Map<string, { query: string; at: number }>();
  return {
    id: "commands", group: "commands", modes: ["search", "command"],
    search(ctx) {
      const { deps } = ctx;
      if (!deps.runCommand) return [];
      const inMode = ctx.mode === "command";
      if (!inMode && ctx.text.trim().length < 2) return [];
      const ms = matchCommands(ctx.text, inMode ? 1 : 70).filter((m) => (inMode || m.score >= (m.def.minSearch ?? 0)) && deps.commandAvailable?.(m.def.id) !== false);
      return ms.slice(0, inMode ? 8 : 3).map((m): LauncherHit => {
        const base = msg(ctx.vi, m.def.vi, m.def.en);
        const title = m.arg !== undefined ? `${base} ${m.arg} ${msg(ctx.vi, "phút", "min")}` : base;
        return { title, sub: msg(ctx.vi, "Lệnh island", "Island command"), icon: m.def.icon, hint: msg(ctx.vi, "Chạy", "Run"), score: m.score, key: `cmd:${m.def.id}`, run: async () => {
          if (m.def.confirm) {
            const a = armedAt.get(m.def.id);
            if (!a || a.query !== ctx.text || deps.now() - a.at > CONFIRM_MS) {
              armedAt.set(m.def.id, { query: ctx.text, at: deps.now() });
              return { ok: false, message: msg(ctx.vi, m.def.confirm.vi, m.def.confirm.en) };
            }
            armedAt.delete(m.def.id);
          }
          return toResult(await deps.runCommand!(m.def.id, m.arg));
        } };
      });
    },
  };
}
