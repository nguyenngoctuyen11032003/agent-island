/**
 * Lõi công cụ nhanh phía main (M8). KHÔNG import electron: mọi thứ chạm hệ thống (clipboard, chụp màn hình, spawn, đĩa)
 * đi qua QuickDeps nên test được bằng bản giả. Không timer, không nền: chỉ chạy khi renderer gọi (người dùng bấm).
 */
import type { QuickToolId } from "../../core/m8-types";
import { clocksFor, canonicalZone } from "../../core/quick-clocks";
import { describeColor, normalizeHex, pushRecent } from "../../core/quick-color";
import { isQuickToolId, listTools, toolDef } from "../../core/quick-registry";
import { defaultShotDir, uniqueShotName, validAbsDir } from "../../core/quick-shot";
import type { CaptureOpts, CaptureReply, ClocksReply, ColorReply, QuickConvertResult, QuickRepo, QuickRunResult, QuickSettingsX } from "../../core/quick-types";
import { buildTermPlan, type TermPlan } from "./terminal";
import type { QuickToolInfo } from "../../core/m8-types";

export interface RawShot { png: Buffer; width: number; height: number }

export interface QuickDeps {
  now(): number;
  platform: string;
  localZone(): string;
  homeDir(): string;
  picturesDir(): string;
  /** NỐI BỞI NGƯỜI TÍCH HỢP: bộ đổi đơn vị của Launcher (lnc-units). Trả null nếu không hiểu câu hỏi. Thiếu = công cụ "units" báo không dùng được. */
  convert?(query: string): QuickConvertResult | null | Promise<QuickConvertResult | null>;
  /** Repo gần đây từ phiên agent (mới nhất trước). Thiếu = rỗng. */
  recentRepos?(): QuickRepo[];
  clipboardWrite(text: string): void;
  /** Hàm có sẵn của module clipboard: chữ này không được vào lịch sử. Thiếu thì bỏ qua. */
  skipClipHistory?(text: string): void;
  isDir(p: string): boolean;
  exists(p: string): boolean;
  mkdirp(p: string): void;
  writeFile(p: string, data: Buffer): void;
  join(...p: string[]): string;
  /** Chụp một màn hình (và cắt vùng nếu có). null = không chụp được. */
  grab(opts: { display: "cursor" | "primary"; region?: unknown }): Promise<RawShot | null>;
  hasWt(): Promise<boolean>;
  spawnTerm(plan: TermPlan): { ok: boolean; error?: string };
  /** Hộp thoại chọn thư mục; null = hủy. */
  chooseDir?(): Promise<string | null>;
  log?(msg: string): void;
}

const fail = (code: NonNullable<QuickRunResult["code"]>, message: string): QuickRunResult => ({ ok: false, action: { kind: "none" }, message, code });
const rec = (v: unknown): Record<string, unknown> => (v && typeof v === "object" ? (v as Record<string, unknown>) : {});
const MAX_QUERY = 500;

export interface QuickService {
  list(s: QuickSettingsX): QuickToolInfo[];
  run(s: QuickSettingsX, id: unknown, args?: unknown): Promise<QuickRunResult>;
  convert(s: QuickSettingsX, q: unknown): Promise<QuickConvertResult>;
  clocks(s: QuickSettingsX): ClocksReply;
  pickColor(s: QuickSettingsX, hex?: unknown): ColorReply;
  capture(s: QuickSettingsX, opts?: unknown): Promise<CaptureReply>;
  recentColors(): string[];
}

export function createQuickService(deps: QuickDeps): QuickService {
  let recent: string[] = [];
  const env = () => ({ platform: deps.platform, hasConvert: typeof deps.convert === "function" });
  const isEnabled = (s: QuickSettingsX, id: QuickToolId) => s.enabled.includes(id);

  /** Điều kiện chung: id hợp lệ, đã bật, dùng được. */
  const gate = (s: QuickSettingsX, id: unknown): QuickRunResult | QuickToolId => {
    if (!isQuickToolId(id)) return fail("bad-id", "Công cụ không tồn tại.");
    if (!isEnabled(s, id)) return fail("disabled", "Công cụ chưa được bật. Bật trong Cài đặt › Tính năng.");
    const info = listTools(s, env()).find((t) => t.id === id)!;
    if (!info.available) return fail("unavailable", info.reason ?? "Chưa dùng được.");
    return id;
  };

  async function openTerm(dir: string): Promise<QuickRunResult> {
    if (!deps.isDir(dir)) return fail("no-dir", "Thư mục không còn tồn tại.");
    const plan = buildTermPlan(dir, await deps.hasWt(), deps.platform);
    if (!plan) return fail("unavailable", "Chỉ mở được terminal trên Windows.");
    const r = deps.spawnTerm(plan);
    if (!r.ok) return fail("spawn-failed", r.error ?? "Không mở được terminal.");
    return { ok: true, action: { kind: "spawned", dir, shell: plan.shell }, message: plan.shell === "wt" ? "Đã mở Windows Terminal." : "Đã mở PowerShell (không tìm thấy Windows Terminal)." };
  }

  return {
    list: (s) => listTools(s, env()),

    async run(s, id, args) {
      const g = gate(s, id);
      if (typeof g !== "string") return g;
      const def = toolDef(g);
      const a = rec(args);
      if (def.kind === "tab") return { ok: true, action: { kind: "openTab", tab: def.tab! }, message: "" };
      if (g === "terminal") {
        const dir = a.dir === undefined ? (deps.recentRepos?.()[0]?.dir ?? deps.homeDir()) : a.dir;
        if (!validAbsDir(dir, deps.platform)) return fail("bad-args", "Thư mục phải là đường dẫn tuyệt đối.");
        return openTerm(dir);
      }
      if (g === "repo") {
        const repos = (deps.recentRepos?.() ?? []).filter((r) => deps.isDir(r.dir));
        if (a.dir === undefined) return { ok: true, action: { kind: "pickRepo", repos }, message: repos.length ? "" : "Chưa có repo nào từ các phiên agent." };
        // Chỉ chuyển tới repo nằm trong danh sách phiên agent (không nhận đường dẫn tùy ý).
        const hit = typeof a.dir === "string" ? repos.find((r) => r.dir === a.dir) : undefined;
        if (!hit) return fail("bad-args", "Repo không nằm trong danh sách gần đây.");
        return openTerm(hit.dir);
      }
      if (g === "screenshot" && a.chooseDir === true) {
        const dir = await deps.chooseDir?.();
        if (!dir) return fail("cancelled", "Đã hủy.");
        if (!validAbsDir(dir, deps.platform)) return fail("bad-args", "Thư mục không hợp lệ.");
        return { ok: true, action: { kind: "dir", dir }, message: "" };
      }
      return { ok: true, action: { kind: "ui", tool: g }, message: "" };
    },

    async convert(s, q) {
      if (typeof q !== "string" || !q.trim() || q.length > MAX_QUERY) return { ok: false, error: "Câu hỏi trống hoặc quá dài." };
      const g = gate(s, "units");
      if (typeof g !== "string") return { ok: false, error: g.message };
      if (!deps.convert) return { ok: false, error: "Chưa nối bộ đổi đơn vị." };
      try {
        const r = await deps.convert(q.trim());
        return r ?? { ok: false, error: "Không hiểu phép đổi này." };
      } catch (e) { return { ok: false, error: (e as Error).message }; }
    },

    clocks(s) {
      const now = deps.now();
      const lz = canonicalZone(deps.localZone()) ?? "UTC";
      // Không bật công cụ: trả rỗng (không tính gì).
      if (!isEnabled(s, "clocks")) return { ok: false, clocks: [], invalid: [], localZone: lz, now };
      const r = clocksFor(s.clocks, now, lz);
      return { ok: true, ...r, localZone: lz, now };
    },

    pickColor(s, hex) {
      if (!isEnabled(s, "eyedropper")) return { ok: false, recent, code: "disabled", message: "Công cụ chưa được bật." };
      if (hex === undefined) return { ok: true, recent: [...recent] };
      const color = describeColor(hex);
      if (!color || typeof hex !== "string" || !normalizeHex(hex)) return { ok: false, recent: [...recent], code: "bad-args", message: "Màu không hợp lệ." };
      recent = pushRecent(recent, color.hex);
      let copied = false;
      try {
        deps.skipClipHistory?.(color.hex);
        deps.clipboardWrite(color.hex);
        copied = true;
      } catch (e) { deps.log?.(`qt: không chép được màu: ${(e as Error).message}`); }
      return { ok: true, color, recent: [...recent], copied };
    },

    async capture(s, opts) {
      const bad = (code: NonNullable<CaptureReply["code"]>, message: string): CaptureReply => ({ ok: false, code, message });
      if (!isEnabled(s, "screenshot")) return bad("disabled", "Công cụ chưa được bật.");
      const o = rec(opts) as CaptureOpts & Record<string, unknown>;
      if (o.dir !== undefined && !validAbsDir(o.dir, deps.platform)) return bad("bad-args", "Thư mục lưu phải là đường dẫn tuyệt đối.");
      if (o.display !== undefined && o.display !== "cursor" && o.display !== "primary") return bad("bad-args", "Màn hình không hợp lệ.");
      const dir = o.dir ?? (s.shotDir && validAbsDir(s.shotDir, deps.platform) ? s.shotDir : defaultShotDir(deps.picturesDir(), deps.join));
      let shot: RawShot | null;
      try { shot = await deps.grab({ display: o.display ?? "cursor", region: o.region }); } catch (e) { deps.log?.(`qt: chụp lỗi: ${(e as Error).message}`); shot = null; }
      if (!shot || shot.png.length === 0) return bad("capture-failed", "Không chụp được màn hình.");
      try {
        deps.mkdirp(dir);
        const name = uniqueShotName(new Date(deps.now()), (n) => deps.exists(deps.join(dir, n)));
        if (!name) return bad("write-failed", "Không tìm được tên tệp trống.");
        const path = deps.join(dir, name);
        deps.writeFile(path, shot.png);
        return { ok: true, path, width: shot.width, height: shot.height, message: "Đã lưu ảnh chụp." };
      } catch (e) { return bad("write-failed", `Không lưu được ảnh: ${(e as Error).message}`); }
    },

    recentColors: () => [...recent],
  };
}

