import { DEFAULT_LA_SETTINGS, LA_POLL_MAX, LA_POLL_MIN, type LaSettings } from "../../core/m9-types";
import { defineFragment } from "./types";
import { bool, int, record, str, strList } from "./validate";

/** Chỉ chấp nhận ws/wss/http/https cho địa chỉ do người dùng nhập; sai thì giữ giá trị cũ. */
const urlOr = (v: unknown, protocols: string[], d: string): string => {
  if (v === "") return "";
  if (typeof v !== "string" || v.length > 300) return d;
  try { return protocols.includes(new URL(v).protocol) ? v : d; } catch { return d; }
};
/** Tên máy chủ/IP: chữ, số, `.`, `-`, `:` (IPv6 đặt trong ngoặc vuông không hỗ trợ ở M9). */
const hostOr = (v: unknown, d: string): string => (typeof v === "string" && /^[A-Za-z0-9.-]{1,253}$/.test(v) ? v : d);

/** Live Activity API (M9, Prompt 13). Mặc định TẮT. Bí mật (mật khẩu OBS, token HA/Jira/Linear, bí mật webhook) KHÔNG nằm ở đây: dùng LaSecretStore. */
const la = defineFragment<LaSettings>({
  ns: "la",
  defaults: DEFAULT_LA_SETTINGS,
  validate: (raw, fb) => {
    const r = record(raw), i = record(r.integrations);
    const ci = record(i.ci), dl = record(i.downloads), obs = record(i.obs), ha = record(i.ha), jira = record(i.jira), lin = record(i.linear);
    const f = fb.integrations;
    return {
      enabled: bool(r.enabled, fb.enabled),
      port: int(r.port, 1024, 65535, fb.port),
      protocol: bool(r.protocol, fb.protocol),
      integrations: {
        ci: { enabled: bool(ci.enabled, f.ci.enabled), github: bool(ci.github, f.ci.github), gitlab: bool(ci.gitlab, f.ci.gitlab) },
        downloads: { enabled: bool(dl.enabled, f.downloads.enabled), dir: str(dl.dir, 400, f.downloads.dir) },
        obs: { enabled: bool(obs.enabled, f.obs.enabled), host: hostOr(obs.host, f.obs.host), port: int(obs.port, 1, 65535, f.obs.port) },
        ha: { enabled: bool(ha.enabled, f.ha.enabled), url: urlOr(ha.url, ["ws:", "wss:"], f.ha.url), entities: strList(ha.entities, 32, 120, f.ha.entities) },
        jira: { enabled: bool(jira.enabled, f.jira.enabled), baseUrl: urlOr(jira.baseUrl, ["https:"], f.jira.baseUrl), email: str(jira.email, 200, f.jira.email), jql: str(jira.jql, 500, f.jira.jql), pollMin: int(jira.pollMin, LA_POLL_MIN, LA_POLL_MAX, f.jira.pollMin) },
        linear: { enabled: bool(lin.enabled, f.linear.enabled), pollMin: int(lin.pollMin, LA_POLL_MIN, LA_POLL_MAX, f.linear.pollMin) },
      },
    };
  },
  dataNotice: {
    vi: "Live Activity API: khi bật, mở một cổng chỉ nghe 127.0.0.1 để công cụ trên máy bạn đẩy trạng thái lên island; mỗi plugin có token riêng bạn cấp và thu hồi được (chỉ lưu băm). Cổng chỉ nhận dữ liệu hiển thị, không chạy lệnh hay đọc tệp. Tích hợp CI/tải xuống/OBS/Home Assistant/Jira/Linear mặc định tắt; khi bạn bật, chỉ kết nối tới địa chỉ bạn nhập bằng token của bạn (lưu mã hóa bằng Windows).",
    en: "Live Activity API: when on, opens a port bound to 127.0.0.1 only so tools on this PC can push status to the island; each plugin has its own token that you grant and can revoke (only a hash is stored). The port accepts display data only; it never runs commands or reads files. The CI/downloads/OBS/Home Assistant/Jira/Linear integrations are off by default; when you turn one on it only connects to the address you enter, using your token (encrypted with Windows).",
  },
});
export default la;
