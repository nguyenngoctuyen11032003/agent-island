import type { UpdateKeySet } from "./m10-types";
import { checkUrl } from "./update-verify";

/**
 * Cấu hình nguồn/khóa cập nhật (hàm THUẦN: môi trường truyền vào).
 *  - Biến môi trường ghi đè AGENT_ISLAND_UPDATE_FEED / AGENT_ISLAND_UPDATE_PUBKEY CHỈ có tác dụng khi KHÔNG đóng gói (`!app.isPackaged`).
 *    Bản đóng gói bỏ qua chúng và chỉ trả TÊN biến bị bỏ qua (không bao giờ trả/ghi giá trị: có thể là khóa hay URL riêng tư).
 *  - Bản đóng gói chỉ tải HTTPS từ danh sách miền cố định (UPDATE_ALLOWED_HOSTS), kể cả mọi bước chuyển hướng.
 */

/** Miền cố định của kho phát hành: GitHub và các CDN tệp phát hành của GitHub mà github.com chuyển hướng tới. */
export const UPDATE_ALLOWED_HOSTS: readonly string[] = Object.freeze([
  "github.com",
  "objects.githubusercontent.com",
  "release-assets.githubusercontent.com",
  "github-releases.githubusercontent.com",
]);

export const ENV_FEED = "AGENT_ISLAND_UPDATE_FEED";
export const ENV_PUBKEY = "AGENT_ISLAND_UPDATE_PUBKEY";

export interface UpdateConfigInput {
  packaged: boolean;
  env: Partial<Record<typeof ENV_FEED | typeof ENV_PUBKEY, string | undefined>>;
  defaultFeed: string;
  keys: UpdateKeySet;
}
export interface UpdateConfig {
  feedUrl: string;
  allowLoopbackHttp: boolean;
  /** undefined = mọi https (chỉ khi dev ghi đè feed). */
  allowedHosts?: readonly string[];
  keys: UpdateKeySet;
  /** Tên biến môi trường có mặt nhưng bị BỎ QUA (bản đóng gói). */
  ignoredEnv: string[];
  /** Tên biến môi trường đang được áp dụng (dev). */
  appliedEnv: string[];
}

export function resolveUpdateConfig(i: UpdateConfigInput): UpdateConfig {
  const feedEnv = i.env[ENV_FEED]?.trim();
  const keyEnv = i.env[ENV_PUBKEY]?.trim();
  const present = [feedEnv ? ENV_FEED : "", keyEnv ? ENV_PUBKEY : ""].filter(Boolean);
  if (i.packaged) {
    return { feedUrl: i.defaultFeed, allowLoopbackHttp: false, allowedHosts: UPDATE_ALLOWED_HOSTS, keys: i.keys, ignoredEnv: present, appliedEnv: [] };
  }
  const cfg: UpdateConfig = { feedUrl: i.defaultFeed, allowLoopbackHttp: false, allowedHosts: UPDATE_ALLOWED_HOSTS, keys: i.keys, ignoredEnv: [], appliedEnv: present };
  if (feedEnv) {
    // Dev: feed tùy ý (https bất kỳ, hoặc http chỉ trên 127.0.0.1). Feed hỏng vẫn được truyền để check() báo bad-feed rõ ràng.
    cfg.feedUrl = feedEnv;
    cfg.allowLoopbackHttp = checkUrl(feedEnv, { allowLoopbackHttp: true }) && !checkUrl(feedEnv);
    delete cfg.allowedHosts;
  }
  if (keyEnv) cfg.keys = { primary: keyEnv };
  return cfg;
}
