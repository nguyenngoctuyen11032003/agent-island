/**
 * Launcher M8: kiểu của lớp "nguồn" (provider) và các hàm truy cập được truyền vào (LauncherDeps).
 * Không import electron: mọi thứ chạm hệ thống/vùng khác đi qua LauncherDeps để test bằng đối tượng giả
 * và để người tích hợp nối dữ liệu của các vùng khác (hộp thư, lịch, ghi chú, clipboard, việc cần làm).
 */
import type { Frecency } from "../../core/lnc-frecency";
import type { IslandCommandDef } from "../../core/lnc-commands";
import type { LauncherDraft, LauncherGroupId, LauncherMode, LauncherRow, LauncherSettings } from "../../core/m8-types";
import type { Entry } from "../launcher-index";

export interface ActionResult { ok: boolean; message?: string }

/** Một kết quả do nguồn ngoài (hộp thư, lịch, ghi chú, clipboard, việc) trả về. `id` chỉ có nghĩa với chính nguồn đó. */
export interface SourceHit {
  id: string;
  title: string;
  sub?: string;
  icon?: string;
  /** 0..1, độ liên quan nếu nguồn tự chấm; mặc định 0.5. */
  score?: number;
}
export interface LauncherSource {
  /** Tìm trong dữ liệu của nguồn. Phải nhanh (có hạn chót ~300 ms, quá hạn thì bị bỏ qua). */
  search(query: string, limit: number): readonly SourceHit[] | Promise<readonly SourceHit[]>;
  /** Enter (alt=false) hoặc Ctrl+Enter (alt=true) trên mục `id`. Thiếu → dòng chỉ hiển thị. */
  open?(id: string, alt: boolean): ActionResult | void | Promise<ActionResult | void>;
}

export interface RecentFile { /** Đường dẫn mở được (lối tắt .lnk hoặc tệp). */ path: string; name: string; mtime: number }
export interface RecentSource { list(): Promise<readonly RecentFile[]>; /** Đường dẫn đích của lối tắt (nếu giải được), dùng cho "hiện trong thư mục". */ target?(path: string): string | null }

export interface LauncherDeps {
  now(): number;
  /** true = tiếng Việt. */
  vi(): boolean;
  settings(): LauncherSettings;
  focusMinutes(): number;
  /** Múi giờ máy (IANA). */
  localZone(): string;

  /** Chỉ mục (LauncherIndex). */
  apps(): readonly Entry[];
  files(): readonly Entry[];
  indexReady(): boolean;
  indexing(): boolean;
  recent?: RecentSource;

  // Hành động hệ thống (Electron shell/clipboard ở lnc.ts; test dùng bản giả).
  /** Như shell.openPath: "" là thành công, ngược lại là thông báo lỗi. */
  openPath(path: string): Promise<string>;
  showInFolder(path: string): void;
  openExternal(url: string): void | Promise<void>;
  copyText(text: string): void;

  // Có sẵn trong app (nối bởi lnc.ts). Thiếu → nguồn tương ứng bị bỏ qua êm.
  startTimer?(minutes: number, label: string): boolean;
  startAgent?(agent: "claude" | "codex", task: string): Promise<ActionResult>;
  /** Thi hành lệnh island theo id (ISLAND_COMMANDS). `arg` = số phút cho lệnh focus. */
  runCommand?(id: string, arg?: number): ActionResult | void | Promise<ActionResult | void>;
  commandAvailable?(id: string): boolean;

  // Dữ liệu của các vùng khác (người tích hợp nối).
  inbox?: LauncherSource;
  calendar?: LauncherSource;
  notes?: LauncherSource;
  clipboard?: LauncherSource;
  tasks?: LauncherSource;

  /** `t `: thêm việc. */
  addTask?(title: string): ActionResult | Promise<ActionResult>;
  /** `n `: ghi chú nhanh. */
  addNote?(text: string): ActionResult | Promise<ActionResult>;
  /**
   * `m ` / `c `: CHỈ được gọi sau khi người dùng xác nhận (lnc:run với confirm = true). Gói launcher không bao giờ gửi thư/tạo sự kiện;
   * người tích hợp quyết định làm gì (vd tạo thư nháp trong Gmail, tạo sự kiện Google Calendar).
   */
  confirmMail?(fields: Record<string, string>): ActionResult | Promise<ActionResult>;
  confirmEvent?(fields: Record<string, string>): ActionResult | Promise<ActionResult>;

  frecency?: Pick<Frecency, "bonus" | "record">;
  log?(m: string): void;
}

export interface ProviderCtx {
  /** Câu gõ (đã cắt đầu, giới hạn độ dài). */
  query: string;
  /** Phần thân sau tiền tố. */
  text: string;
  mode: LauncherMode;
  vi: boolean;
  now: number;
  settings: LauncherSettings;
  deps: LauncherDeps;
}

export interface RunOpts { alt: boolean; confirm: boolean }

export interface LauncherHit {
  title: string;
  sub?: string;
  icon?: string;
  hint?: string;
  altHint?: string;
  /** 0..100; sẽ được cộng điểm theo mức dùng nếu có `key`. */
  score: number;
  /** Khóa xếp hạng theo mức dùng ("app:<đường dẫn>"). */
  key?: string;
  /** Khóa bỏ trùng trong cùng nhóm (giữ dòng điểm cao nhất). */
  dedupe?: string;
  /** true = chỉ chạy khi `confirm`; không có xác nhận thì run() KHÔNG được gọi. */
  needsConfirm?: boolean;
  draft?: LauncherDraft;
  run(o: RunOpts): ActionResult | Promise<ActionResult>;
}

export interface LauncherProvider {
  id: string;
  group: LauncherGroupId;
  /** Chế độ câu gõ mà nguồn này tham gia. */
  modes: readonly LauncherMode[];
  /** Gọi khi launcher mở: làm nóng dữ liệu (đọc thư mục Recent…). Không được tốn công khi không gọi. */
  warm?(deps: LauncherDeps): void;
  search(ctx: ProviderCtx): readonly LauncherHit[] | Promise<readonly LauncherHit[]>;
}

export type { IslandCommandDef, LauncherRow };
