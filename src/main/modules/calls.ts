import { uptime } from "node:os";
import type { MainModule, ModuleContext, ModuleHost } from "./host";
import { isPowerSaving, isSystemPaused, onSystemPause } from "../power";
import { realRegQuery } from "../profiles/capture";
import { consentWatch } from "../profiles/consent-watch";
import { callsIntervalMs } from "../../core/poll-pace";

/**
 * Phát hiện đang dùng mic/camera qua registry của Windows (CapabilityAccessManager\ConsentStore).
 * Chỉ đọc trạng thái thiết bị, không mở mic/camera. Khóa của app có LastUsedTimeStop = 0 nghĩa là đang dùng.
 * Không xác định được ứng dụng thì hiển thị "Đang dùng mic" (không đoán). Không phân biệt "cuộc gọi" với ghi âm/dictation.
 */
const BASE = "HKCU\\Software\\Microsoft\\Windows\\CurrentVersion\\CapabilityAccessManager\\ConsentStore";
const EPOCH_DIFF = 11644473600000; // FILETIME -> Unix ms

export interface CallApp { app: string; kind: "mic" | "cam"; since: number }

/** `bootAt`: lúc máy khởi động. Mốc bắt đầu cũ hơn lần khởi động này là khóa sót lại khi app/máy tắt đột ngột (Windows không ghi giờ dừng), không phải đang dùng. */
export function parseConsent(out: string, kind: "mic" | "cam", ignorePath?: string, bootAt = 0): CallApp[] {
  const res: CallApp[] = [];
  let key = "";
  let start = 0n, stop = -1n;
  const flush = () => {
    if (key && start > 0n && stop === 0n) {
      const leaf = key.split("\\").pop() ?? "";
      const path = leaf.replace(/#/g, "\\");
      const name = path.split("\\").pop() ?? path;
      // Bỏ qua chính Agent Island (nút mic của trợ lý), tránh tự báo "đang họp".
      if (ignorePath && path.toLowerCase() === ignorePath.toLowerCase()) { start = 0n; stop = -1n; return; }
      const since = Number(start / 10000n) - EPOCH_DIFF;
      if (since >= bootAt) res.push({ app: name.replace(/\.exe$/i, ""), kind, since });
    }
    start = 0n; stop = -1n;
  };
  for (const raw of out.split(/\r?\n/)) {
    const line = raw.trimEnd();
    if (/^HKEY_/i.test(line)) { flush(); key = line; continue; }
    const m = /^\s+LastUsedTime(Start|Stop)\s+REG_QWORD\s+0x([0-9a-f]+)/i.exec(line);
    if (m) { const v = BigInt("0x" + m[2]!); if (m[1] === "Start") start = v; else stop = v; }
  }
  flush();
  return res;
}

/** Lỗi đọc (quá giờ lúc máy nghẽn) → undefined: chưa biết, giữ trạng thái cũ thay vì coi như cuộc gọi đã kết thúc. */
const query = (cap: string) => realRegQuery(`${BASE}\\${cap}`).catch(() => undefined);

export function createCalls(host: ModuleHost): MainModule {
  let timer: NodeJS.Timeout | undefined;
  let offPause: (() => void) | undefined;
  let offConsent: (() => void) | undefined;
  let stopFlag: (() => void) | undefined;
  return {
    id: "calls",
    requiredPermissions: ["Không cần quyền: chỉ đọc trạng thái mic/camera đang được ứng dụng khác dùng"],
    start(ctx: ModuleContext) {
      if (process.platform !== "win32") throw new Error("Cuộc gọi: mới hỗ trợ Windows (macOS: TODO)");
      let alive = true;
      let idle = false; // lượt trước đã không có app nào dùng mic/camera
      const run = host.guard("calls", async () => {
        const [m, c] = await Promise.all([query("microphone"), query("webcam")]);
        if (m === undefined || c === undefined) return;
        const self = process.execPath;
        const boot = Date.now() - uptime() * 1000 - 60_000; // trừ 1 phút sai số đồng hồ
        const apps = [...parseConsent(m, "mic", self, boot), ...parseConsent(c, "cam", self, boot)];
        if (apps.length === 0) { if (!idle) { idle = true; ctx.remove("incall"); ctx.setDnd(false); ctx.setData({ apps: [] }); } return; }
        idle = false;
        const since = Math.min(...apps.map((a) => a.since));
        const names = [...new Set(apps.map((a) => a.app))].join(", ");
        const cam = apps.some((a) => a.kind === "cam");
        ctx.setData({ apps });
        ctx.emit({ key: "incall", priority: 3, persistent: true, createdAt: since, summary: { icon: cam ? "camera" : "mic", text: names ? `${cam ? "Camera" : "Mic"}: ${names}` : ctx.settings().language === "en" ? "Microphone in use" : "Đang dùng mic", tone: "danger", countdownTo: undefined }, data: { since, apps } });
        ctx.setDnd(true);
      });
      // Tự hẹn lượt kế: 10 s (tiết kiệm pin 30 s), dừng hẳn khi máy khóa/ngủ và chạy ngay khi mở khóa.
      const schedule = () => {
        if (timer) clearTimeout(timer);
        timer = undefined;
        if (!alive) return;
        const ms = callsIntervalMs({ saving: isPowerSaving(), paused: isSystemPaused(), watched: consentWatch.live() });
        if (ms === null) return;
        timer = setTimeout(async () => { await run(); schedule(); }, ms);
      };
      offPause = onSystemPause((p) => { if (!p) { void run(); } schedule(); });
      // Windows báo có app vừa bắt đầu/ngừng dùng mic, camera: đọc ngay (nhanh hơn hẳn việc chờ lượt hỏi).
      offConsent?.(); offConsent = consentWatch.on(() => { if (!alive || isSystemPaused()) return; void run(); schedule(); });
      void run(); schedule();
      stopFlag = () => { alive = false; };
    },
    stop() { stopFlag?.(); stopFlag = undefined; offPause?.(); offPause = undefined; offConsent?.(); offConsent = undefined; if (timer) clearTimeout(timer); timer = undefined; },
  };
}
