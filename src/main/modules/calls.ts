import { execFile } from "node:child_process";
import type { MainModule, ModuleContext, ModuleHost } from "./host";
import { ecoMs } from "../power";

/**
 * Phát hiện đang dùng mic/camera qua registry của Windows (CapabilityAccessManager\ConsentStore).
 * Chỉ đọc trạng thái thiết bị, không mở mic/camera. Khóa của app có LastUsedTimeStop = 0 nghĩa là đang dùng.
 * Không xác định được ứng dụng thì hiển thị "Đang dùng mic" (không đoán). Không phân biệt "cuộc gọi" với ghi âm/dictation.
 */
const BASE = "HKCU\\Software\\Microsoft\\Windows\\CurrentVersion\\CapabilityAccessManager\\ConsentStore";
const EPOCH_DIFF = 11644473600000; // FILETIME -> Unix ms

export interface CallApp { app: string; kind: "mic" | "cam"; since: number }

export function parseConsent(out: string, kind: "mic" | "cam", ignorePath?: string): CallApp[] {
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
      res.push({ app: name.replace(/\.exe$/i, ""), kind, since: Number(start / 10000n) - EPOCH_DIFF });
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

const query = (cap: string) => new Promise<string>((res) => execFile("reg.exe", ["query", `${BASE}\\${cap}`, "/s"], { timeout: 4000, windowsHide: true, maxBuffer: 2 << 20 }, (_e, out) => res(out ?? "")));

export function createCalls(host: ModuleHost): MainModule {
  let timer: NodeJS.Timeout | undefined;
  return {
    id: "calls",
    requiredPermissions: ["Không cần quyền: chỉ đọc trạng thái mic/camera đang được ứng dụng khác dùng"],
    start(ctx: ModuleContext) {
      if (process.platform !== "win32") throw new Error("Cuộc gọi: mới hỗ trợ Windows (macOS: TODO)");
      let tickAt = 0;
      const tick = host.guard("calls", async () => {
        // Tiết kiệm pin: đọc registry 15 s/lần thay vì 5 s.
        const now = Date.now();
        if (now - tickAt < ecoMs(5000) - 500) return;
        tickAt = now;
        const [m, c] = await Promise.all([query("microphone"), query("webcam")]);
        const self = process.execPath;
        const apps = [...parseConsent(m, "mic", self), ...parseConsent(c, "cam", self)];
        if (apps.length === 0) { ctx.remove("incall"); ctx.setDnd(false); ctx.setData({ apps: [] }); return; }
        const since = Math.min(...apps.map((a) => a.since));
        const names = [...new Set(apps.map((a) => a.app))].join(", ");
        const cam = apps.some((a) => a.kind === "cam");
        ctx.setData({ apps });
        ctx.emit({ key: "incall", priority: 3, persistent: true, createdAt: since, summary: { icon: cam ? "camera" : "mic", text: names ? `${cam ? "Camera" : "Mic"}: ${names}` : "Đang dùng mic", tone: "danger", countdownTo: undefined }, data: { since, apps } });
        ctx.setDnd(true);
      });
      timer = setInterval(tick, 5000);
      void tick();
    },
    stop() { if (timer) clearInterval(timer); timer = undefined; },
  };
}
