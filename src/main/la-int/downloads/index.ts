/**
 * Connector `downloads` (Prompt 13.4): theo dõi MỘT thư mục tải xuống bằng fs.watch (sự kiện, không quét ổ đĩa, không đệ quy).
 * Tệp đang tải (.crdownload/.part/.download/.opdownload/.tmp) → activity tiến độ không xác định + kích thước đang lớn dần;
 * đổi tên thành tên cuối → "Đã tải xong"; bị xóa → gỡ. Tên tệp riêng tư (privacy "private").
 * Timer CHỈ chạy khi có tệp tải dở hoặc đang chờ tên cuối; rảnh thì không có timer nào. Logic ở core/lai-dl-tracker.ts.
 */
import * as path from "node:path";
import { DownloadTracker } from "../../../core/lai-dl-tracker";
import type { LaConnector, LaConnectorDeps, LaDownloadsSettings } from "../../../core/m9-types";
import { createRealDownloadsIo, type DownloadsIo, type DownloadsWatcher } from "./io";

export { createRealDownloadsIo, type DownloadsIo, type DownloadsWatcher } from "./io";

export function createDownloadsConnector(getConfig: () => LaDownloadsSettings, io: DownloadsIo = createRealDownloadsIo()): LaConnector {
  let deps: LaConnectorDeps | null = null;
  let tracker: DownloadTracker | null = null;
  let watcher: DownloadsWatcher | null = null;
  let timer: unknown = null;
  let timerAt = -1;

  const clearTimer = () => { if (timer !== null) { io.clearTimer(timer); timer = null; timerAt = -1; } };
  const reschedule = () => {
    if (!deps || !tracker) return;
    const w = tracker.nextWake();
    if (w === null) { clearTimer(); return; } // rảnh: tắt hẳn timer
    if (timer !== null && timerAt === w) return;
    clearTimer();
    timerAt = w;
    timer = io.setTimer(onTimer, Math.max(0, w - deps.now()));
  };
  const guarded = (fn: () => void) => {
    // Không bao giờ ném vào callback của fs.watch/timer; không ghi tên tệp vào log.
    try { fn(); } catch { try { deps?.log("downloads: lỗi xử lý sự kiện (đã bỏ qua)"); } catch { /* bỏ qua */ } }
  };
  function onTimer(): void {
    timer = null; timerAt = -1;
    guarded(() => { tracker?.tick(); reschedule(); });
  }

  return {
    id: "downloads",
    start(d) {
      if (watcher) return; // idempotent
      deps = d;
      let cfg: LaDownloadsSettings;
      try { cfg = getConfig(); } catch { d.fail("Không đọc được cài đặt theo dõi tải xuống."); return; }
      const dir = (cfg.dir ?? "").trim() || io.downloadsDir();
      if (!path.isAbsolute(dir)) { d.fail("Thư mục theo dõi phải là đường dẫn đầy đủ."); return; }
      if (!io.isDir(dir)) { d.fail("Thư mục theo dõi tải xuống không tồn tại."); return; }
      tracker = new DownloadTracker(
        { push: (input) => { try { return d.push(input).ok; } catch { return false; } }, remove: (id) => { try { d.remove(id); } catch { /* bỏ qua */ } } },
        { stat: (name) => io.statFile(dir, name), now: () => d.now() },
      );
      try {
        watcher = io.watch(dir, (type, name) => guarded(() => { tracker?.onEvent(type, name); reschedule(); }), () => d.fail("Mất theo dõi thư mục tải xuống."));
      } catch {
        tracker = null;
        d.fail("Không theo dõi được thư mục tải xuống.");
      }
    },
    stop() {
      clearTimer();
      const w = watcher; watcher = null;
      try { w?.close(); } catch { /* đã đóng */ }
      const t = tracker; tracker = null;
      try { t?.dispose(); } catch { /* bỏ qua */ }
      deps = null;
    },
  };
}
