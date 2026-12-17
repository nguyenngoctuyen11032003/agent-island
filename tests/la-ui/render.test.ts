import { createElement as h } from "react";
import { describe, expect, it } from "vitest";
import { DEFAULT_LA_SETTINGS, type LaActivityView } from "../../src/core/m9-types";
import { ActivityCard } from "../../src/renderer/live/ActivityCard";
import { ConnectorListView } from "../../src/renderer/live/ConnectorList";
import { LiveIcon } from "../../src/renderer/live/LiveIcon";
import { LivePanel, LivePanelView } from "../../src/renderer/live/LivePanel";
import { LiveSettingsView, statusLine } from "../../src/renderer/live/LiveSettings";
import { makeTl } from "../../src/renderer/live/i18n";
import { maskActivity, MASK, sortActivities } from "../../src/renderer/live/model";
import { PluginManagerView, type PluginManagerViewProps } from "../../src/renderer/live/PluginManager";
import { CreatePluginForm, ManifestImport, PluginRow, TokenReveal } from "../../src/renderer/live/PluginParts";
import { tabs } from "../../src/renderer/tabs/live";
import { act, conn, FAKE_TOKEN, fakeRaw, html, plugin, snap } from "./helpers";
import { createLaBridge } from "../../src/renderer/live/bridge";

const t = makeTl("vi");
const NOW = 1_000_000;
const noop = () => {};
const card = (a: LaActivityView, sharing = false) => maskActivity(a, sharing);
const cardHtml = (a: LaActivityView, sharing = false) => html(h("ul", null, h(ActivityCard, { t, card: card(a, sharing), now: NOW, onAction: noop, onDismiss: noop })));

describe("ActivityCard: mỗi loại một cách vẽ", () => {
  it("progress xác định: role=progressbar + aria-valuenow, thanh chỉ dùng transform", () => {
    const m = cardHtml(act({ kind: "progress", title: "Build", progress: 0.42, tone: "run" }));
    expect(m).toContain('role="progressbar"');
    expect(m).toContain('aria-valuenow="42"');
    expect(m).toContain('aria-valuemin="0"');
    expect(m).toContain('aria-valuemax="100"');
    expect(m).toContain("transform:scaleX(0.42)");
    expect(m).toContain("42%");
    expect(m).not.toContain("is-indeterminate");
  });
  it("progress không xác định: không có aria-valuenow, có hiệu ứng chạy (lớp lva-run) và chữ mô tả", () => {
    const m = cardHtml(act({ kind: "progress", title: "Build" }));
    expect(m).toContain('role="progressbar"');
    expect(m).not.toContain("aria-valuenow");
    expect(m).toContain("is-indeterminate");
    expect(m).toContain("lva-run");
    expect(m).toContain("Đang xử lý, chưa rõ tiến độ");
  });
  it("progress + endsAt: hiện thêm thời gian còn lại", () => {
    expect(cardHtml(act({ kind: "progress", progress: 0.5, endsAt: NOW + 125_000 }))).toContain("Còn 2:05");
    expect(cardHtml(act({ kind: "progress", progress: 0.5, endsAt: NOW - 1 }))).toContain("Đã hết giờ");
  });
  it("timer: đếm ngược tới endsAt, role=timer; hết giờ thì báo hết giờ", () => {
    const m = cardHtml(act({ kind: "timer", title: "Mì", endsAt: NOW + 65_000 }));
    expect(m).toContain('role="timer"');
    expect(m).toContain(">1:05<");
    expect(cardHtml(act({ kind: "timer", endsAt: NOW - 5 }))).toContain("Đã hết giờ");
    expect(cardHtml(act({ kind: "timer" }))).not.toContain("role=\"timer\"");
  });
  it("status: tiêu đề, phụ đề, nhãn tone (icon + chữ)", () => {
    const m = cardHtml(act({ kind: "status", title: "Đang deploy", subtitle: "bước 2/5", tone: "wait" }));
    expect(m).toContain("Đang deploy");
    expect(m).toContain("bước 2/5");
    expect(m).toContain("Đang chờ");
    expect(m).toMatch(/lva-tone[^>]*><svg/);
  });
  it("list: tối đa 8 dòng nhãn/giá trị bằng dl/dt/dd", () => {
    const items = Array.from({ length: 8 }, (_, i) => ({ label: `L${i}`, value: `V${i}` }));
    const m = cardHtml(act({ kind: "list", items }));
    expect(m).toContain("<dl");
    expect(m.match(/<dt>/g)).toHaveLength(8);
    expect(m).toContain("<dd>V7</dd>");
    expect(cardHtml(act({ kind: "list", items: [] }))).toContain("Không có mục nào");
  });
  it("alert: icon + chữ theo tone, không chỉ màu", () => {
    for (const [tone, text] of [["warn", "Cảnh báo"], ["danger", "Nguy hiểm"], ["done", "Hoàn tất"], ["info", "Thông tin"]] as const) {
      const m = cardHtml(act({ kind: "alert", tone }));
      expect(m).toContain(text);
      expect(m).toMatch(/lva-tone[^>]*><svg/);
    }
  });
  it("văn bản thuần: HTML trong plugin bị escape, không có phần tử lạ", () => {
    const evil = `<img src=x onerror=alert(1)><script>alert(1)</script>`;
    const m = cardHtml(act({ title: evil, subtitle: evil, kind: "list", items: [{ label: evil, value: evil }], actions: [{ id: "a", label: evil }], sourceName: evil }));
    expect(m).not.toContain("<img");
    expect(m).not.toContain("<script");
    expect(m).toContain("&lt;img src=x onerror=alert(1)&gt;");
  });
  it("nút hành động: tối đa 3, gọi được; nút đóng có aria-label; nguồn hiện nhỏ", () => {
    const m = cardHtml(act({ actions: [{ id: "a", label: "Mở" }, { id: "b", label: "Dừng" }, { id: "c", label: "Bỏ" }, { id: "d", label: "THỪA" }] }));
    expect(m).not.toContain("THỪA");
    expect(m.match(/ai-btn-sm/g)).toHaveLength(3);
    expect(m).toContain('aria-label="Đóng hoạt động Đang build"');
    expect(m).toContain("Nguồn: Build bot");
    expect(m).toContain('role="group"');
  });
  it("ưu tiên cao có nhãn chữ", () => { expect(cardHtml(act({ priority: "high" }))).toContain("Ưu tiên cao"); });
});

describe("ActivityCard: che khi chia sẻ màn hình", () => {
  const priv = act({ privacy: "private", kind: "list", title: "Hợp đồng ACME", subtitle: "Giá 100k", icon: { svg: "<svg viewBox=\"0 0 24 24\"><path d=\"M0 0h24\"/></svg>" }, items: [{ label: "Khách", value: "ACME" }], actions: [{ id: "o", label: "Mở hợp đồng" }] });
  it("không rò chữ nào, nút bị vô hiệu và có nhãn riêng", () => {
    const m = cardHtml(priv, true);
    expect(m).not.toMatch(/ACME|Hợp đồng|100k|Khách|Mở hợp đồng|M0 0h24/);
    expect(m).toContain(MASK);
    expect(m).toMatch(/<button[^>]*disabled[^>]*>/);
    expect(m).toContain("Nút ẩn khi chia sẻ màn hình");
    expect(m).toContain("Đóng hoạt động riêng tư");
  });
  it("khi không chia sẻ thì hiện đủ", () => { expect(cardHtml(priv, false)).toContain("Hợp đồng ACME"); });
  it("LivePanelView hiện dải thông báo chia sẻ khi có thẻ bị che", () => {
    const cards = [card(priv, true)];
    expect(html(h(LivePanelView, { t, state: "list", cards, now: NOW, onAction: noop, onDismiss: noop }))).toContain("Đang chia sẻ màn hình");
    expect(html(h(LivePanelView, { t, state: "list", cards: [card(priv, false)], now: NOW, onAction: noop, onDismiss: noop }))).not.toContain("Đang chia sẻ màn hình");
  });
});

describe("LiveIcon", () => {
  it("tên lạ → icon mặc định; SVG sạch → dựng bằng phần tử; SVG xấu → icon mặc định", () => {
    expect(html(h(LiveIcon, { icon: { name: "khong-co" }, kind: "alert" }))).toContain("<svg");
    const good = html(h(LiveIcon, { icon: { svg: `<svg viewBox="0 0 24 24"><path d="M0 0h24" stroke="red"/></svg>` }, kind: "status" }));
    expect(good).toContain("lva-svg");
    expect(good).toContain('d="M0 0h24"');
    expect(good).toContain('stroke="currentColor"');
    expect(good).toContain('aria-hidden="true"');
    const bad = html(h(LiveIcon, { icon: { svg: `<svg><script>alert(1)</script></svg>` }, kind: "status" }));
    expect(bad).not.toContain("lva-svg");
    expect(bad).not.toContain("script");
  });
});

describe("LivePanelView: các trạng thái", () => {
  const base = { t, cards: [], now: NOW, onAction: noop, onDismiss: noop };
  it("tắt: hướng dẫn bật trong Cài đặt", () => { expect(html(h(LivePanelView, { ...base, state: "off" }))).toContain("Live Activity đang tắt"); });
  it("rỗng: có hướng dẫn", () => {
    const m = html(h(LivePanelView, { ...base, state: "empty" }));
    expect(m).toContain("Chưa có hoạt động nào");
    expect(m).toContain("Bật Live Activity trong Cài đặt");
  });
  it("lỗi: role=alert, nêu chi tiết và nút thử lại", () => {
    const m = html(h(LivePanelView, { ...base, state: "error", error: "Cổng 47841 đang bận", onRetry: noop }));
    expect(m).toContain('role="alert"');
    expect(m).toContain("Cổng 47841 đang bận");
    expect(m).toContain("Thử lại");
  });
  it("danh sách: ul có nhãn, thứ tự theo sortActivities, vùng aria-live cho kết quả", () => {
    const list = sortActivities([act({ id: "b", title: "Thứ hai" }), act({ id: "a", title: "Thứ nhất", priority: "high" })]).map((a) => card(a));
    const m = html(h(LivePanelView, { ...base, state: "list", cards: list, notice: "Đã gửi" }));
    expect(m).toContain('aria-label="Hoạt động đang chạy"');
    expect(m.indexOf("Thứ nhất")).toBeLessThan(m.indexOf("Thứ hai"));
    expect(m).toContain('aria-live="polite"');
    expect(m).toContain("Đã gửi");
  });
  it("en: có bản tiếng Anh", () => { expect(html(h(LivePanelView, { ...base, t: makeTl("en"), state: "empty" }))).toContain("No activities yet"); });
});

describe("LivePanel (container) và tab", () => {
  it("snapshot có activity → vẽ danh sách; che theo tín hiệu private-share của hồ sơ", () => {
    const raw = [{ id: "x", source: "p", sourceName: "P", kind: "status", title: "Bí mật", privacy: "private", tone: "info", priority: "normal" }];
    const bridge = createLaBridge(() => undefined);
    const shown = html(h(LivePanel, { snap: snap({ activities: raw }), now: NOW, bridge }));
    expect(shown).toContain("Bí mật");
    const masked = html(h(LivePanel, { snap: snap({ activities: raw, overlays: ["private-share"] }), now: NOW, bridge }));
    expect(masked).not.toContain("Bí mật");
    expect(masked).toContain("Đang chia sẻ màn hình");
    expect(html(h(LivePanel, { snap: snap({ activities: raw }), now: NOW, bridge, sharing: true }))).not.toContain("Bí mật");
    expect(html(h(LivePanel, { snap: snap({ activities: raw, privacy: true }), now: NOW, bridge }))).not.toContain("Bí mật");
  });
  it("tắt và không có gì → trạng thái tắt; bật và rỗng → trạng thái rỗng", () => {
    const bridge = createLaBridge(() => undefined);
    expect(html(h(LivePanel, { snap: snap({ la: false }), now: NOW, bridge }))).toContain("Live Activity đang tắt");
    expect(html(h(LivePanel, { snap: snap({ la: true, activities: [] }), now: NOW, bridge }))).toContain("Chưa có hoạt động nào");
  });
  it("tab: đăng ký id live, icon live, chỉ hiện khi bật hoặc có activity, badge là số activity", () => {
    const tab = tabs[0]!;
    expect(tabs).toHaveLength(1);
    expect(tab.id).toBe("liveact");
    expect(tab.icon).toBe("live");
    expect(tab.show(snap({ la: false }))).toBe(false);
    expect(tab.show(snap({ la: true }))).toBe(true);
    expect(tab.show(snap({ la: false, activities: [{}] }))).toBe(true);
    expect(tab.badge!(snap({ activities: [{}, {}] }))).toBe(2);
    expect(tab.badge!(snap({ activities: [] }))).toBeUndefined();
    expect(String(tab.label)).toBe("live.title");
  });
  it("không tạo cầu/timer khi dựng tĩnh với cầu giả (không gọi IPC khi render)", () => {
    const f = fakeRaw();
    html(h(LivePanel, { snap: snap({ activities: [] }), now: NOW, bridge: createLaBridge(() => f.raw) }));
    expect(f.calls).toEqual([]);
  });
});

describe("LiveSettingsView", () => {
  const view = (over: Record<string, unknown> = {}) => html(h(LiveSettingsView, {
    t, settings: DEFAULT_LA_SETTINGS, status: { kind: "unknown" }, portDraft: "47841", portError: false, portNotice: "", onEnabled: noop, onProtocol: noop, onPortDraft: noop, onPortCommit: noop, onRefresh: noop, ...over,
  } as never));
  it("mặc định tắt, nêu rõ chỉ nghe 127.0.0.1, công tắc có nhãn, ô cổng có nhãn", () => {
    const m = view();
    expect(m).toContain("127.0.0.1");
    expect(m).toContain("Mặc định tắt");
    expect(m.match(/role="switch"[^>]*aria-checked="false"/g)).toHaveLength(2);
    expect(m).toContain('for="lva-port"');
    expect(m).toContain('id="lva-port"');
    expect(m).toContain("1024 đến 65535");
  });
  it("cổng sai: aria-invalid + thông báo", () => {
    const m = view({ portDraft: "80", portError: true });
    expect(m).toContain('aria-invalid="true"');
    expect(m).toContain("Cổng phải là số nguyên từ 1024 đến 65535.");
  });
  it("statusLine: tắt / nghe / lỗi / không nghe / chưa đọc được", () => {
    const on = { ...DEFAULT_LA_SETTINGS, enabled: true };
    const st = (over: object) => ({ kind: "ok" as const, status: { enabled: true, listening: false, activityCount: 0, pluginCount: 0, protocol: false, ...over } });
    expect(statusLine(t, DEFAULT_LA_SETTINGS, st({ enabled: false })).text).toBe("Đang tắt");
    expect(statusLine(t, on, st({ listening: true, port: 47841, activityCount: 2, pluginCount: 1 }))).toMatchObject({ tone: "ok", text: "Đang nghe ở 127.0.0.1:47841. 2 hoạt động, 1 plugin" });
    expect(statusLine(t, on, st({ error: "EADDRINUSE" }))).toMatchObject({ tone: "bad", text: "Lỗi: EADDRINUSE" });
    expect(statusLine(t, on, st({}))).toMatchObject({ tone: "bad", text: "Chưa nghe được" });
    expect(statusLine(t, on, { kind: "unknown" }).tone).toBe("bad");
    expect(statusLine(t, DEFAULT_LA_SETTINGS, { kind: "unknown" }).tone).toBe("idle");
  });
});

describe("PluginManagerView", () => {
  const props = (over: Partial<PluginManagerViewProps> = {}): PluginManagerViewProps => ({
    t, now: NOW, load: "ready", plugins: [], reveal: null, message: null, busyId: null, creating: false, formKey: 0,
    onRetry: noop, onCreate: noop, onPreview: async () => ({ ok: false, code: "failed" }), onImport: noop, onCloseReveal: noop, onToggle: noop, onSavePerms: noop, onRotate: noop, onRevoke: noop, ...over,
  });
  it("trống: nói rõ + có biểu mẫu tạo/nhập; ô nhập đều có nhãn", () => {
    const m = html(h(PluginManagerView, props()));
    expect(m).toContain("Chưa có plugin nào");
    expect(m).toContain("Tạo plugin và lấy token");
    expect(m).toContain("Nhập từ manifest");
    for (const tag of m.match(/<(input|textarea)\b[^>]*>/g) ?? []) if (!/type="checkbox"/.test(tag)) expect(tag, tag).toMatch(/aria-label=|id="/);
    expect(m.match(/<label[^>]*for="/g)!.length).toBeGreaterThanOrEqual(2);
  });
  it("các trạng thái tải: loading/offline/error", () => {
    expect(html(h(PluginManagerView, props({ load: "loading" })))).toContain("Đang tải danh sách plugin");
    expect(html(h(PluginManagerView, props({ load: "offline" })))).toContain("Chưa kết nối được tiến trình chính");
    const e = html(h(PluginManagerView, props({ load: "error" })));
    expect(e).toContain("Không tải được danh sách plugin");
    expect(e).toContain("Thử lại");
  });
  it("tạo plugin: mặc định KHÔNG hộp quyền nào được chọn; quyền nhạy cảm có nhãn Nhạy cảm; ô tên miền chỉ hiện khi bật network", () => {
    const m = html(h(CreatePluginForm, { t, busy: false, onCreate: noop }));
    expect(m.match(/type="checkbox"/g)).toHaveLength(5);
    expect(m).not.toMatch(/type="checkbox"[^>]*checked/);
    expect(m.match(/lva-sens/g)).toHaveLength(4);
    expect(m).not.toContain("Tên miền xin truy cập");
    const withNet = html(h(CreatePluginForm, { t, busy: false, onCreate: noop, initialPerms: ["network"] }));
    expect(withNet).toContain("Tên miền xin truy cập");
    expect(withNet.match(/ checked=""/g)).toHaveLength(1);
  });
  it("tên plugin: gợi ý định dạng mặc định, giới hạn 32 ký tự (lỗi chỉ hiện sau khi người dùng chạm vào ô)", () => {
    // chạm vào ô (touched) chỉ xảy ra khi tương tác; ở đây kiểm gợi ý mặc định cho tên rỗng
    const m = html(h(CreatePluginForm, { t, busy: false, onCreate: noop, initialName: "Sai Tên" }));
    expect(m).toContain("Chữ thường, số và dấu gạch ngang");
    expect(m).toContain('maxLength="32"');
  });
  it("hiện token đúng một lần: có token, nút sao chép, lời nhắc chỉ một lần; đóng thì không còn trong markup", () => {
    const reveal = { name: "build-bot", token: FAKE_TOKEN, kind: "created" as const };
    const m = html(h(PluginManagerView, props({ reveal })));
    expect(m).toContain(FAKE_TOKEN);
    expect(m).toContain("chỉ hiện MỘT LẦN");
    expect(m).toContain("Sao chép token");
    expect(m).toContain("Lịch sử clipboard");
    expect(html(h(PluginManagerView, props({ reveal: null })))).not.toContain(FAKE_TOKEN);
    expect(html(h(TokenReveal, { t, reveal, onClose: noop }))).toContain('aria-label="Token (chỉ hiện một lần)"');
  });
  it("hàng plugin: trạng thái, lần thấy cuối, số activity, quyền, nút đủ nhãn, công tắc có nhãn; danh sách không lộ băm token", () => {
    const p = plugin({ lastSeenAt: NOW - 3 * 60_000, permissions: ["liveActivity.write", "network"], networkHosts: ["api.io"], activeCount: 3, version: "1.2.0", author: "An" });
    const m = html(h(PluginManagerView, props({ plugins: [p] })));
    expect(m).toContain("Đang hoạt động");
    expect(m).toContain("Thấy lần cuối: 3 phút trước");
    expect(m).toContain("3 hoạt động");
    expect(m).toContain("Khai báo truy cập mạng");
    expect(m).toContain("Tên miền xin truy cập: api.io") ;
    expect(m).toContain("Token ail_AbCd");
    expect(m).toContain('aria-label="Bật plugin build-bot"');
    for (const txt of ["Sửa quyền", "Xoay token", "Thu hồi"]) expect(m).toContain(txt);
    expect(html(h(PluginManagerView, props({ plugins: [plugin({ lastSeenAt: undefined })] })))).toContain("Chưa từng kết nối");
  });
  it("thu hồi/xoay cần xác nhận, nói rõ không hoàn tác; sửa quyền cảnh báo khi bỏ quyền ghi", () => {
    const rev = html(h(PluginRow, { t, plugin: plugin(), now: NOW, busy: false, onToggle: noop, onSavePerms: noop, onRotate: noop, onRevoke: noop, initialMode: "revoke" }));
    expect(rev).toContain('role="alertdialog"');
    expect(rev).toContain("không hoàn tác được");
    expect(rev).toContain("Thu hồi vĩnh viễn");
    const rot = html(h(PluginRow, { t, plugin: plugin(), now: NOW, busy: false, onToggle: noop, onSavePerms: noop, onRotate: noop, onRevoke: noop, initialMode: "rotate" }));
    expect(rot).toContain("Token cũ ngừng dùng được ngay");
    const edit = html(h(PluginRow, { t, plugin: plugin(), now: NOW, busy: false, onToggle: noop, onSavePerms: noop, onRotate: noop, onRevoke: noop, initialMode: "edit" }));
    expect(edit).toContain("Lưu quyền");
    expect(edit.match(/type="checkbox"/g)).toHaveLength(5);
    expect(edit.match(/ checked=""/g)).toHaveLength(1);
  });
  it("plugin đã thu hồi: không còn nút thao tác", () => {
    const m = html(h(PluginManagerView, props({ plugins: [plugin({ state: "revoked", enabled: false })] })));
    expect(m).toContain("Đã thu hồi");
    expect(m).not.toContain("Xoay token");
    expect(m).not.toContain('role="switch"');
  });
  it("nhập manifest: xem trước tên/tác giả/quyền xin kèm mức nhạy cảm, rồi mới có nút nhập", () => {
    const none = html(h(ManifestImport, { t, busy: false, onPreview: async () => ({ ok: false, code: "failed" }), onImport: noop }));
    expect(none).not.toContain("Duyệt các quyền này và nhập");
    const m = html(h(ManifestImport, { t, busy: false, onPreview: async () => ({ ok: false, code: "failed" }), onImport: noop, initialText: "{}", initialPreview: { name: "bot", displayName: "Bot xây dựng", version: "1.0.0", author: "An", description: "Báo build", permissions: ["liveActivity.write", "actions.callback", "network"], network: ["ci.example.com"] } }));
    for (const x of ["Bot xây dựng (bot)", "An", "1.0.0", "Báo build", "ci.example.com", "Hiện hoạt động trên island", "Nhận nút bạn bấm", "Duyệt các quyền này và nhập"]) expect(m, x).toContain(x);
    expect(m.match(/lva-sens/g)).toHaveLength(2);
  });
  it("thông báo kết quả nằm trong vùng aria-live", () => {
    const m = html(h(PluginManagerView, props({ message: { tone: "ok", text: "Đã thu hồi plugin x." } })));
    expect(m).toMatch(/<p class="lva-msg" role="status" aria-live="polite">Đã thu hồi plugin x\.<\/p>/);
  });
});

describe("ConnectorListView", () => {
  const list = [conn({ id: "ci", status: "running" }), conn({ id: "obs", status: "retrying", restarts: 2, reason: "Sai mật khẩu OBS" }), conn({ id: "jira", enabled: false, status: "off" }), conn({ id: "ha", status: "stopped", restarts: 3, reason: "Token bị từ chối" })];
  it("trạng thái chữ + icon, lý do, số lần khởi động lại", () => {
    const m = html(h(ConnectorListView, { t, load: "ready", connectors: list, onRetry: noop }));
    for (const x of ["Đang chạy", "Đang thử lại", "Tắt", "Đã dừng", "Lý do: Sai mật khẩu OBS", "Đã khởi động lại 2/3 lần", "Đã khởi động lại 3/3 lần", "Lý do: Token bị từ chối", "Home Assistant"]) expect(m, x).toContain(x);
    expect(m).toMatch(/lva-conn-status"><svg/);
  });
  it("KHE renderSettings: nội dung của người tích hợp được cắm đúng connector; trả null thì không có khung", () => {
    const m = html(h(ConnectorListView, { t, load: "ready", connectors: list, onRetry: noop, renderSettings: (id) => (id === "obs" ? h("div", { id: "slot-obs" }, "Cài đặt OBS") : null) }));
    expect(m.match(/lva-conn-slot/g)).toHaveLength(1);
    expect(m.indexOf("slot-obs")).toBeGreaterThan(m.indexOf('data-connector="obs"'));
    expect(m.indexOf("slot-obs")).toBeLessThan(m.indexOf('data-connector="ha"'));
  });
  it("đã bật nhưng cổng tắt thì báo; loading/offline/error", () => {
    expect(html(h(ConnectorListView, { t, load: "ready", connectors: list, gateEnabled: false, onRetry: noop }))).toContain("Đã bật nhưng cổng Live Activity đang tắt");
    expect(html(h(ConnectorListView, { t, load: "ready", connectors: list, gateEnabled: true, onRetry: noop }))).not.toContain("Đã bật nhưng cổng");
    expect(html(h(ConnectorListView, { t, load: "loading", connectors: [], onRetry: noop }))).toContain("Đang tải trạng thái tích hợp");
    expect(html(h(ConnectorListView, { t, load: "offline", connectors: [], onRetry: noop }))).toContain("Chưa kết nối được");
    expect(html(h(ConnectorListView, { t, load: "error", connectors: [], onRetry: noop }))).toContain("Không tải được trạng thái tích hợp");
  });
});
