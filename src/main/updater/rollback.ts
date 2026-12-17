import { existsSync, mkdirSync, readdirSync, renameSync, rmSync } from "node:fs";
import { join } from "node:path";
import {
  EMPTY_ROLLBACK, noteCurrent as coreNoteCurrent, onBoot, onCleanExit, onHealthy, onRollbackAccepted, onRollbackDeclined, parseRollbackState, prepareInstall,
  type BootDecision, type InstallerRef, type RollbackState,
} from "../../core/update-rollback";
import type { RollbackHooks } from "../updater";
import { readJsonFile, writeJsonAtomic } from "./state-store";

/**
 * Phần có đĩa của rollback (mỏng): đọc/ghi trạng thái (nguyên tử), giữ trình cài của bản đã khỏe trong <downloadDir>/keep.
 * Mọi quyết định nằm ở core/update-rollback.ts (thuần, có test mô phỏng chuỗi crash).
 */
export interface RollbackManagerOptions {
  stateFile: string;
  downloadDir: string;
  now?: () => number;
  log?: (level: "info" | "warn" | "error", text: string) => void;
}

export class RollbackManager implements RollbackHooks {
  private readonly now: () => number;
  private readonly log: (level: "info" | "warn" | "error", text: string) => void;
  private running = "";

  constructor(private o: RollbackManagerOptions) {
    this.now = o.now ?? Date.now;
    this.log = o.log ?? (() => {});
  }

  load(): RollbackState {
    const r = readJsonFile(this.o.stateFile);
    if (r.corrupt) this.log("warn", "tệp trạng thái rollback hỏng: bỏ qua (không có điểm quay về)");
    return r.value === null ? { ...EMPTY_ROLLBACK } : parseRollbackState(r.value);
  }
  private save(s: RollbackState) {
    try { writeJsonAtomic(this.o.stateFile, s); } catch (e) { this.log("error", `không ghi được trạng thái rollback: ${(e as Error).message}`); throw e; }
  }

  /** Gọi MỘT lần lúc app khởi động (sau khi giữ được khóa single-instance). */
  startup(running: string): BootDecision {
    this.running = running;
    const r = onBoot(this.load(), running, this.now());
    try { this.save(r.state); } catch { /* đã ghi log */ }
    if (r.decision.action === "offer-rollback") this.log("warn", `khởi động ${running}: ${r.decision.crashes} lần thoát bất thường liên tiếp sau cập nhật từ ${r.decision.from}`);
    return r.decision;
  }

  /** before-quit: lần chạy này đóng sạch. */
  markCleanExit(): void {
    try { this.save(onCleanExit(this.load())); } catch { /* đã ghi log */ }
  }

  /** Sau UPDATE_HEALTHY_AFTER_MS vẫn sống: xác nhận khỏe, giữ trình cài của bản này làm điểm quay về. */
  markHealthy(): void {
    const r = onHealthy(this.load(), this.running);
    if (!r.promoted) return;
    let known = r.state.known;
    if (known) known = this.keepInstaller(known);
    try { this.save({ v: 1, ...(known ? { known } : {}) }); } catch { /* đã ghi log */ }
    this.log("info", `bản ${this.running} đã chạy khỏe: ${known?.file ? "đã giữ trình cài" : "chưa giữ được tệp trình cài (sẽ tải lại khi cần)"}`);
  }

  /** Chuyển <downloadDir>/Agent-Island-Setup-<v>.exe vào keep/ (xóa bản giữ cũ). Không thấy tệp → giữ nguyên tham chiếu (tải lại được). */
  private keepInstaller(ref: InstallerRef): InstallerRef {
    const name = `Agent-Island-Setup-${ref.version}.exe`;
    const src = join(this.o.downloadDir, name);
    const keepDir = join(this.o.downloadDir, "keep");
    try {
      if (!existsSync(src)) return ref;
      mkdirSync(keepDir, { recursive: true });
      for (const f of readdirSync(keepDir)) if (f !== name) rmSync(join(keepDir, f), { force: true });
      const dest = join(keepDir, name);
      rmSync(dest, { force: true });
      renameSync(src, dest);
      return { ...ref, file: dest };
    } catch (e) {
      this.log("warn", `không giữ được trình cài ${ref.version}: ${(e as Error).message}`);
      return ref;
    }
  }

  /* ---- RollbackHooks (UpdateService gọi) ---- */
  prepareInstall(i: { from: string; to: InstallerRef }): void {
    this.save(prepareInstall(this.load(), { from: i.from, to: i.to, now: this.now() }));
  }
  noteCurrent(ref: InstallerRef): void {
    const s = this.load();
    const n = coreNoteCurrent(s, ref);
    if (n !== s) this.save(n);
  }
  canRollbackTo(version: string): boolean {
    const k = this.load().known;
    return !!k && k.version === version && !!(k.file || k.url);
  }

  /** Người dùng trả lời đề xuất quay về. */
  accepted(): void { try { this.save(onRollbackAccepted(this.load())); } catch { /* đã ghi log */ } }
  declined(): void { try { this.save(onRollbackDeclined(this.load())); } catch { /* đã ghi log */ } }
}
