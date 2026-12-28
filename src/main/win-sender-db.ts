import { lstatSync, readFileSync, realpathSync } from "node:fs";
import { join, resolve, sep } from "node:path";
import type { SenderRow } from "../core/web-sender";
import { ICON_MAX_BYTES, pngUrl } from "./aumid-icons";

/**
 * Đọc CHỈ ĐỌC cơ sở dữ liệu thông báo của Windows (%LOCALAPPDATA%\Microsoft\Windows\Notifications\wpndatabase.db) để biết
 * một thông báo ĐÃ CHÉP là của trang web nào, và lấy icon trang mà Edge đã lưu. Chỉ trả sender ID, dòng attribution, liên
 * kết mở, IconUri; không trả chữ của tin. Cấu trúc không được Microsoft công bố: mọi sai khác chỉ làm mất icon thật
 * (island vẽ ô hình tự vẽ), không ném lỗi. Không import electron để test được.
 */
export interface WinSenderDb {
  read(id: number): SenderRow | undefined;
  /** data URL PNG của icon Edge đã lưu cho trang; không an toàn / không đọc được → undefined. */
  icon(of: { sender: string; uri: string }): string | undefined;
}

/** Chờ khóa tối đa (ms): chạy trên luồng chính, thà mất icon còn hơn khựng island. */
const BUSY_MS = 50;
const PAYLOAD_MAX = 65536;
const PACKAGE = /^[A-Za-z0-9][A-Za-z0-9.-]{0,100}_[a-z0-9]{13}$/;
const SEGMENT = /^[A-Za-z0-9_ {}-][A-Za-z0-9._ {}-]{0,120}$/;

const ENTITY: Record<string, string> = { amp: "&", lt: "<", gt: ">", quot: '"', apos: "'" };
const unescapeXml = (s: string) => s.replace(/&(amp|lt|gt|quot|apos);/g, (_m, e: string) => ENTITY[e]!);

/** Chỉ hai thứ trình duyệt tự ghi trong XML của toast. */
function fromXml(xml: string): Pick<SenderRow, "launch" | "attribution"> {
  const launch = /<toast\b[^>]*?\slaunch\s*=\s*(["'])([\s\S]*?)\1/i.exec(xml)?.[2];
  const attribution = /<text\b[^>]*?\splacement\s*=\s*(["'])attribution\1[^>]*>([^<]{1,300})<\/text>/i.exec(xml)?.[2];
  return { ...(launch ? { launch: unescapeXml(launch).slice(0, 2000) } : {}), ...(attribution ? { attribution: unescapeXml(attribution).trim() } : {}) };
}

export function createWinSenderDb(d: { localAppData(): string | undefined; platform?: NodeJS.Platform }): WinSenderDb {
  const platform = d.platform ?? process.platform;
  const base = () => (platform === "win32" ? d.localAppData() : undefined);
  return {
    read(id) {
      const root = base();
      if (!root || !Number.isInteger(id)) return undefined;
      try {
        // Lấy lúc dùng: bản Electron không có node:sqlite thì chỉ mất tính năng này.
        const sqlite = process.getBuiltinModule("node:sqlite");
        const db = new sqlite.DatabaseSync(join(root, "Microsoft", "Windows", "Notifications", "wpndatabase.db"), { readOnly: true, timeout: BUSY_MS });
        try {
          // ArrivalTime là FILETIME (vượt số nguyên an toàn của JS): đổi ra mili giây ngay trong SQL.
          const r = db.prepare(
            "SELECT h.RecordId AS handler, h.PrimaryId AS sender, substr(n.Payload, 1, ?) AS payload, n.ArrivalTime / 10000 - 11644473600000 AS arrival " +
            "FROM Notification n JOIN NotificationHandler h ON h.RecordId = n.HandlerId WHERE n.Id = ? AND n.Type = 'toast'",
          ).get(PAYLOAD_MAX, id) as { handler: number; sender: unknown; payload: unknown; arrival: unknown } | undefined;
          if (!r || typeof r.sender !== "string") return undefined;
          let iconUri: unknown;
          try { iconUri = (db.prepare("SELECT AssetValue AS v FROM HandlerAssets WHERE HandlerId = ? AND AssetKey = 'IconUri'").get(r.handler) as { v?: unknown } | undefined)?.v; }
          catch { /* không có bảng này: chỉ mất icon */ }
          const xml = r.payload instanceof Uint8Array ? Buffer.from(r.payload).toString("utf8") : typeof r.payload === "string" ? r.payload : "";
          return {
            sender: r.sender.slice(0, 600),
            ...(typeof r.arrival === "number" && r.arrival > 0 ? { arrivalMs: r.arrival } : {}),
            ...fromXml(xml),
            ...(typeof iconUri === "string" ? { iconUri } : {}),
          };
        } finally { db.close(); }
      } catch { return undefined; }
    },

    icon({ sender, uri }) {
      const root = base();
      const pkg = sender.split("!")[0]!;
      const rel = /^ms-appdata:\/\/\/local\/(.{1,300})$/i.exec(uri)?.[1];
      if (!root || !rel || !PACKAGE.test(pkg) || pkg.includes("..")) return undefined;
      const parts = rel.split("/");
      // Không "..", không "\", không "%", không ổ đĩa: chỉ tên tệp/thư mục thường, đuôi .png.
      if (!parts.every((p) => SEGMENT.test(p)) || !/\.png$/i.test(rel)) return undefined;
      try {
        const dir = resolve(root, "Packages", pkg, "LocalState");
        const file = resolve(dir, ...parts);
        if (!file.startsWith(dir + sep)) return undefined;
        const st = lstatSync(file);
        if (!st.isFile() || st.size > ICON_MAX_BYTES) return undefined;
        // Thư mục giữa đường có thể là liên kết trỏ ra ngoài.
        if (!realpathSync(file).startsWith(realpathSync(dir) + sep)) return undefined;
        return pngUrl(readFileSync(file).toString("base64"));
      } catch { return undefined; }
    },
  };
}

/** Bản dùng chung của app (đọc đường dẫn lúc dùng). */
export const winSenderDb: WinSenderDb = createWinSenderDb({ localAppData: () => process.env.LOCALAPPDATA });
