import { describe, expect, it } from "vitest";
import { DEFAULT_LA_SETTINGS } from "../../src/core/m9-types";
import type { NetConnectionId } from "../../src/core/m10-types";
import { CONN_ROW_SLUGS, NET_HOST_REGISTRY, countActiveOutbound, describeConnections, hostOnly, hostsForRow, type ConnSettingsSnapshot } from "../../src/core/priv-connections";
import { DEFAULTS } from "../../src/main/settings";
import { loadFeatures } from "../../src/main/settings-fragments";

const IDS: readonly NetConnectionId[] = ["update", "calendar-google", "calendar-graph", "calendar-ical", "inbox-gmail", "inbox-graph", "inbox-telegram", "tasks-google", "tasks-microsoft", "la-ci", "la-obs", "la-ha", "la-jira", "la-linear", "assistant-cli", "lyrics", "providers", "phone-lan", "other"];

/** Ảnh chụp mặc định thật: modules mặc định của app + mọi mảnh cài đặt ở giá trị mặc định. */
const base = (): ConnSettingsSnapshot & { features: Record<string, Record<string, unknown>> } => ({
  modules: { ...DEFAULTS.modules }, assistantProvider: DEFAULTS.assistantProvider, approveFromIsland: DEFAULTS.approveFromIsland,
  features: structuredClone(loadFeatures(undefined)) as Record<string, Record<string, unknown>>,
});
const get = (s: ConnSettingsSnapshot, slug: string) => describeConnections(s).find((c) => c.label === `conn_${slug}`)!;
const row = (list: ReturnType<typeof describeConnections>, slug: string) => list.find((c) => c.label === `conn_${slug}`)!;

describe("hostOnly: chỉ tên máy chủ", () => {
  it("bỏ giao thức, tên đăng nhập, mật khẩu, cổng, đường dẫn, tham số, mảnh #", () => {
    expect(hostOnly("https://user:pa55@Example.COM:8443/path/to/x.ics?token=abc123#frag")).toBe("example.com");
    expect(hostOnly("wss://ha.local:8123/api/websocket?access_token=SECRET")).toBe("ha.local");
    expect(hostOnly("obs.lan")).toBe("obs.lan");
    expect(hostOnly("webcal://cal.example.org/a")).toBe("cal.example.org");
  });
  it("chuỗi lạ/độc → rỗng, không bao giờ trả lại nguyên chuỗi", () => {
    for (const bad of ["", "   ", "http://", "javascript:alert(1)//x", "https://a b.com", "https://exa\\mple.com", "x".repeat(3000), 5, null, undefined, {}, "[::1]", "https://[::1]:80/", "https://ex_ample.com", "file:///etc/passwd"]) {
      const r = hostOnly(bad as never);
      expect(r === "" || /^[a-z0-9.*-]+$/.test(r), String(bad)).toBe(true);
      expect(r).not.toContain("/");
    }
    expect(hostOnly("https://[::1]:80/")).toBe("");
    expect(hostOnly("file:///etc/passwd")).toBe("");
  });
});

describe("describeConnections: mặc định", () => {
  const list = describeConnections(base());
  it("mỗi dòng đúng một lần, id hợp lệ, khóa chuỗi i18n đúng quy ước", () => {
    expect(list.map((c) => c.label)).toEqual(CONN_ROW_SLUGS.map((s) => `conn_${s}`));
    for (const c of list) {
      expect(IDS).toContain(c.id);
      expect(c.purpose).toBe(`${c.label}_p`);
      expect(c.sends).toBe(`${c.label}_s`);
      expect(["out", "in-lan", "in-loopback"]).toContain(c.direction);
    }
  });
  it("mặc định KHÔNG có kết nối ra ngoài nào đang bật (không telemetry, không gọi mạng khi chưa bật)", () => {
    expect(countActiveOutbound(list)).toBe(0);
    expect(list.filter((c) => c.enabled).map((c) => c.label).sort()).toEqual(["conn_assistant_cli", "conn_hook_server"]);
    // cổng LAN mở theo yêu cầu không bao giờ hiện "đang bật"
    expect(row(list, "shelf_share").enabled).toBe(false);
    expect(row(list, "phone_link").enabled).toBe(false);
    expect(row(list, "assistant_cli").local).toBe(true);
    expect(row(list, "hook_server").direction).toBe("in-loopback");
  });
  it("mọi miền trong dòng cố định đều nằm trong sổ khai báo", () => {
    const declared = new Set(Object.keys(NET_HOST_REGISTRY));
    const dynamic = new Set(["conn_cal_ical", "conn_cal_caldav", "conn_la_obs", "conn_la_ha", "conn_la_jira"]); // địa chỉ do người dùng nhập
    for (const c of list) if (!dynamic.has(c.label)) for (const h of c.hosts) expect(declared.has(h), `${c.label}: ${h}`).toBe(true);
  });
  it("trang tắt kết nối có mặt ở mọi dòng bật/tắt được", () => {
    for (const c of list) expect(c.settingsPage, c.label).toBeTruthy();
  });
  it("dòng cập nhật nêu đúng miền tải thật", () => {
    expect(row(list, "update").hosts).toEqual(["*.githubusercontent.com", "github.com"]);
    expect(row(list, "lyrics").hosts).toEqual(["lrclib.net"]);
    expect(row(list, "assistant_api").hosts).toEqual(["api.anthropic.com"]);
  });
});

describe("describeConnections: nhiều tổ hợp cài đặt", () => {
  it("cập nhật chỉ bật khi module updater bật", () => {
    const s = base(); s.modules!.updater = true;
    expect(get(s, "update").enabled).toBe(true);
    s.modules!.updater = false;
    expect(get(s, "update").enabled).toBe(false);
  });
  it("lời bài hát cần CẢ module lyrics VÀ lyricsConsent", () => {
    const s = base();
    s.modules!.lyrics = true;
    expect(get(s, "lyrics").enabled).toBe(false);
    s.features.media!.lyricsConsent = true;
    expect(get(s, "lyrics").enabled).toBe(true);
    s.modules!.lyrics = false;
    expect(get(s, "lyrics").enabled).toBe(false);
  });
  it("trợ lý: chế độ CLI cục bộ hay API Anthropic loại trừ nhau", () => {
    const s = base();
    expect(get(s, "assistant_cli").enabled).toBe(true);
    expect(get(s, "assistant_api").enabled).toBe(false);
    s.assistantProvider = "api";
    expect(get(s, "assistant_cli").enabled).toBe(false);
    expect(get(s, "assistant_api").enabled).toBe(true);
    s.modules!.assistant = false;
    expect(get(s, "assistant_api").enabled).toBe(false);
    expect(get(s, "assistant_cli").enabled).toBe(false);
  });
  it("lịch: Google/Microsoft/CalDAV theo tài khoản đã đăng nhập, iCal theo tên máy chủ của link", () => {
    const s = base(); s.modules!.calendar = true;
    const l = describeConnections(s, { calendarAccounts: ["google", "caldav"], icalHosts: ["calendar.google.com", "Calendar.Google.com", "https://evil.example/x?token=1"] });
    expect(row(l, "cal_google").enabled).toBe(true);
    expect(row(l, "cal_graph").enabled).toBe(false);
    expect(row(l, "cal_caldav").enabled).toBe(true);
    expect(row(l, "cal_ical").hosts).toEqual(["calendar.google.com", "evil.example"]);
    expect(row(l, "cal_ical").enabled).toBe(true);
    // module lịch tắt → không dòng lịch nào bật dù có tài khoản
    s.modules!.calendar = false;
    const off = describeConnections(s, { calendarAccounts: ["google", "graph"], icalHosts: ["a.com"] });
    expect(["cal_google", "cal_graph", "cal_ical", "cal_caldav"].every((x) => !row(off, x).enabled)).toBe(true);
  });
  it("việc cần làm: Google/Microsoft bật riêng và cần cờ enabled của mảnh tasks", () => {
    const s = base();
    s.features.tasks!.enabled = false;
    s.features.tasks!.google = true;
    expect(get(s, "tasks_google").enabled).toBe(false);
    s.features.tasks!.enabled = true;
    expect(get(s, "tasks_google").enabled).toBe(true);
    expect(get(s, "tasks_ms").enabled).toBe(false);
    expect(get(s, "tasks_google").hosts).toContain("tasks.googleapis.com");
  });
  it("Live Activity: cổng la.enabled giữ mọi connector; chỉ ghi tên máy chủ, không cổng/đường dẫn/token", () => {
    const s = base();
    const la = structuredClone(DEFAULT_LA_SETTINGS);
    la.integrations.obs = { enabled: true, host: "obs.lan", port: 4455 };
    la.integrations.ha = { enabled: true, url: "wss://ha.example.net:8123/api/websocket?token=TOPSECRET", entities: ["sensor.x"] };
    la.integrations.jira = { ...la.integrations.jira, enabled: true, baseUrl: "https://acme.atlassian.net/rest/api/3?jql=secret", email: "me@acme.com" };
    la.integrations.linear = { enabled: true, pollMin: 5 };
    la.integrations.ci = { ...la.integrations.ci, enabled: true };
    s.features.la = la as never;
    // cổng tắt: tất cả tắt dù connector đã đánh dấu bật
    let l = describeConnections(s);
    expect(["la_ci", "la_obs", "la_ha", "la_jira", "la_linear", "la_server"].every((x) => !row(l, x).enabled)).toBe(true);
    la.enabled = true;
    l = describeConnections(s);
    expect(["la_ci", "la_obs", "la_ha", "la_jira", "la_linear", "la_server"].every((x) => row(l, x).enabled)).toBe(true);
    expect(row(l, "la_obs").hosts).toEqual(["obs.lan"]);
    expect(row(l, "la_ha").hosts).toEqual(["ha.example.net"]);
    expect(row(l, "la_jira").hosts).toEqual(["acme.atlassian.net"]);
    expect(row(l, "la_linear").hosts).toEqual(["api.linear.app"]);
    expect(row(l, "la_ci").direction).toBe("in-loopback");
    expect(row(l, "la_ci").hosts).toEqual([]); // CI chỉ nhận vào
    const dump = JSON.stringify(l);
    for (const leak of ["TOPSECRET", "me@acme.com", "jql", "/api", "4455", "8123", "sensor.x", "?"]) expect(dump.includes(leak), leak).toBe(false);
    // module liveactivity tắt → cổng tắt
    s.modules!.liveactivity = false;
    expect(describeConnections(s).filter((c) => c.label.startsWith("conn_la_")).every((c) => !c.enabled)).toBe(true);
  });
  it("điện thoại: ghép đôi theo pairing.enabled; liên kết cũ và chia sẻ Kệ chỉ mở theo yêu cầu (không bao giờ 'đang bật')", () => {
    const s = base();
    expect(get(s, "phone_pair").enabled).toBe(false);
    s.features.pairing!.enabled = true; s.approveFromIsland = true;
    expect(get(s, "phone_pair")).toMatchObject({ enabled: true, direction: "in-lan", id: "phone-lan" });
    expect(get(s, "phone_link")).toMatchObject({ enabled: false, direction: "in-lan" });
    expect(get(s, "shelf_share").direction).toBe("in-lan");
  });
  it("tải mô hình giọng nói: luôn là 'chỉ khi bạn bấm' (enabled=false), có miền thật", () => {
    const l = describeConnections(base());
    expect(row(l, "voice_dl").enabled).toBe(false);
    expect(row(l, "voice_dl").hosts).toEqual(expect.arrayContaining(["huggingface.co", "api.github.com"]));
    expect(row(l, "tts_dl").hosts).toEqual(expect.arrayContaining(["huggingface.co", "github.com"]));
  });
  it("dữ liệu hỏng/thiếu không ném lỗi và không bật nhầm", () => {
    for (const s of [{}, { modules: null, features: null }, { features: { la: 5, tasks: "x", media: [], pairing: null } }, undefined as never, { modules: { calendar: "true", updater: 1 } as never }]) {
      const l = describeConnections(s as never);
      expect(l.length).toBe(CONN_ROW_SLUGS.length);
      expect(countActiveOutbound(l)).toBe(0);
    }
  });
  it("hostsForRow lấy từ sổ khai báo và có sắp xếp ổn định", () => {
    expect(hostsForRow("cal_google")).toEqual(["accounts.google.com", "oauth2.googleapis.com", "tasks.googleapis.com", "www.googleapis.com"]);
  });
  it("inbox-gmail/graph/telegram KHÔNG xuất hiện: mã không có kết nối nào như vậy (không bịa)", () => {
    const ids = new Set(describeConnections(base()).map((c) => c.id));
    for (const x of ["inbox-gmail", "inbox-graph", "inbox-telegram"] as const) expect(ids.has(x)).toBe(false);
  });
});
