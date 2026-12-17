import type { DownloadsIo } from "../../src/main/la-int/downloads";

/** Đồng hồ giả + bộ hẹn giờ giả + fs giả (tệp: tên → kích thước) cho connector downloads. */
export function fakeEnv(dir = "C:\\Users\\test\\Downloads") {
  let t = 1_700_000_000_000;
  const timers = new Map<number, { at: number; fn: () => void }>();
  let tid = 0;
  const files = new Map<string, number>();
  let handler: ((type: string, name: string | null) => void) | null = null;
  let errHandler: ((e: unknown) => void) | null = null;
  const stats = { statCalls: 0, watchOpened: 0, watchClosed: 0, watchedDir: "" as string, dirExists: true, throwOnWatch: false };
  const io: DownloadsIo = {
    downloadsDir: () => dir,
    isDir: () => stats.dirExists,
    watch(d, onEvent, onError) {
      if (stats.throwOnWatch) throw new Error("EPERM");
      stats.watchOpened++; stats.watchedDir = d; handler = onEvent; errHandler = onError;
      return { close: () => { stats.watchClosed++; handler = null; } };
    },
    statFile: (_d, name) => { stats.statCalls++; return files.has(name) ? files.get(name)! : null; },
    setTimer: (fn, ms) => { const id = ++tid; timers.set(id, { at: t + ms, fn }); return id; },
    clearTimer: (h) => { timers.delete(h as number); },
  };
  const env = {
    io, files, stats, dir,
    now: () => t,
    timerCount: () => timers.size,
    emit: (type: string, name: string | null) => handler?.(type, name),
    emitError: (e: unknown = new Error("x")) => errHandler?.(e),
    /** Tạo/ghi tệp + phát sự kiện như Windows. */
    write(name: string, size: number, type: "rename" | "change" = "change") { files.set(name, size); env.emit(type, name); },
    create(name: string, size = 0) { files.set(name, size); env.emit("rename", name); },
    remove(name: string) { files.delete(name); env.emit("rename", name); },
    /** Đổi tên: sự kiện tên cũ rồi tên mới (đúng thứ tự của ReadDirectoryChangesW). */
    rename(from: string, to: string, order: "old-first" | "new-first" = "old-first") {
      const size = files.get(from) ?? 0; files.delete(from); files.set(to, size);
      if (order === "old-first") { env.emit("rename", from); env.emit("rename", to); } else { env.emit("rename", to); env.emit("rename", from); }
    },
    advance(ms: number) {
      const end = t + ms;
      for (;;) {
        const next = [...timers.entries()].filter(([, v]) => v.at <= end).sort((a, b) => a[1].at - b[1].at)[0];
        if (!next) break;
        timers.delete(next[0]); t = Math.max(t, next[1].at); next[1].fn();
      }
      t = end;
    },
  };
  return env;
}
