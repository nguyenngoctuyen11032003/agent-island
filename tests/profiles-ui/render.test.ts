// Dựng thử component bằng react-dom/server (repo không có jsdom/testing-library): kiểm nội dung HTML và thuộc tính truy cập.
import { createElement as h } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it, vi } from "vitest";
import { LangContext } from "../../src/renderer/i18n";
import { AftercareCards } from "../../src/renderer/profiles/AftercareCards";
import { AgentPermissionChip, ProfileHiddenChip } from "../../src/renderer/profiles/Chips";
import { ProfileBadgeView } from "../../src/renderer/profiles/ProfileBadge";
import { ProfilePopoverView, type ProfilePopoverActions, type ProfilePopoverViewProps } from "../../src/renderer/profiles/ProfilePopover";
import { ProfilesSettingsView, type ProfilesPageActions } from "../../src/renderer/profiles/settings/ProfilesSettingsView";
import { tab } from "../../src/renderer/settings-tabs/profiles";
import { card, MIN, NOW, PROFILES, prof, settings, snap, state } from "./fixtures";

const inLang = (lang: "vi" | "en", el: ReturnType<typeof h>) => renderToStaticMarkup(h(LangContext.Provider, { value: lang }, el));
const text = (html: string) => html.replace(/<[^>]+>/g, "").replace(/&quot;/g, '"').replace(/&#x27;/g, "'").replace(/&amp;/g, "&").replace(/\s+/g, " ");
const count = (html: string, re: RegExp) => (html.match(re) ?? []).length;
const noop = () => {};

const actions: ProfilePopoverActions = { wrong: async () => true, setOverride: async () => true, clearOverride: async () => true, excludeApp: async () => true };
const pop = (p: Partial<ProfilePopoverViewProps> = {}, lang: "vi" | "en" = "vi") =>
  inLang(lang, h(ProfilePopoverView, { status: "ready", snap: snap(), profiles: PROFILES, now: NOW, actions, onClose: noop, ...p }));

describe("ProfileBadgeView", () => {
  it("Bình thường thu gọn: không dựng gì; mở rộng: có icon và nhãn", () => {
    const s = snap({ state: state({ primary: "normal", reasons: [] }) });
    expect(inLang("vi", h(ProfileBadgeView, { snap: s }))).toBe("");
    expect(inLang("vi", h(ProfileBadgeView, { snap: s, expanded: true }))).toContain('aria-label="Hồ sơ hiện tại: Bình thường"');
    expect(inLang("vi", h(ProfileBadgeView, { snap: null, expanded: true }))).toBe("");
  });
  it("không có onClick: chỉ báo (img), không phải nút", () => {
    const html = inLang("vi", h(ProfileBadgeView, { snap: snap() }));
    expect(html).toContain('role="img"');
    expect(html).not.toContain("<button");
  });
  it("có onClick: nút mở popover, aria-haspopup/expanded, chấm khi có lớp phủ", () => {
    const html = inLang("vi", h(ProfileBadgeView, { snap: snap({ state: state({ overlays: ["low-battery"] }) }), onClick: noop, open: true }));
    expect(html).toContain("<button");
    expect(html).toContain('aria-haspopup="dialog"');
    expect(html).toContain('aria-expanded="true"');
    expect(html).toContain("prf-badge-dot");
    expect(html).toContain("Pin yếu");
  });
  it("tên hồ sơ lạ được thoát ký tự", () => {
    const s = snap(); s.primary.name = '<img src=x onerror="alert(1)">';
    expect(inLang("vi", h(ProfileBadgeView, { snap: s }))).not.toContain("<img");
  });
});

describe("ProfilePopoverView", () => {
  it("đang tải, lỗi (có nút Thử lại), không dữ liệu", () => {
    expect(pop({ status: "loading", snap: null })).toContain('aria-busy="true"');
    const err = pop({ status: "error", snap: null, onRetry: noop });
    expect(err).toContain('role="alert"');
    expect(text(err)).toContain("Không tải được hồ sơ");
    expect(err).toContain("Thử lại");
    expect(pop({ status: "ready", snap: null })).toContain('role="alert"');
  });
  it("hộp thoại có tên truy cập; có tên hồ sơ, dòng 'Bật vì', nút Sai rồi", () => {
    const html = pop();
    expect(html).toContain('role="dialog"');
    expect(html).toContain('aria-labelledby="prf-pop-h"');
    const tx = text(html);
    expect(tx).toContain("Họp");
    expect(tx).toContain("Bật vì: đang họp Teams (lịch và mic)");
    expect(html).toContain(">Sai rồi<");
    expect(html).toContain('aria-label="Báo hồ sơ này đang áp sai"');
    expect(html).toContain('aria-label="Đóng"');
  });
  it("tiếng Anh", () => {
    const tx = text(pop({}, "en"));
    expect(tx).toContain("Because: you are in a meeting on Teams (calendar and mic)");
    expect(tx).toContain("Wrong");
  });
  it("nút 'Không áp hồ sơ này cho ứng dụng này nữa' chỉ có khi biết exe tiền cảnh", () => {
    expect(pop()).not.toContain("Không áp hồ sơ này cho ứng dụng này nữa");
    const html = pop({ foregroundExe: "teams" });
    expect(html).toContain("Không áp hồ sơ này cho ứng dụng này nữa");
    expect(text(html)).toContain("Ứng dụng đang dùng: Teams");
    expect(html).toContain('aria-label="Không áp hồ sơ này cho Teams nữa"');
  });
  it("hồ sơ Bình thường: không Sai rồi, không loại ứng dụng, có câu giải thích", () => {
    const html = pop({ snap: snap({ state: state({ primary: "normal", reasons: [] }) }), foregroundExe: "teams" });
    expect(html).not.toContain(">Sai rồi<");
    expect(html).not.toContain("Không áp hồ sơ này");
    expect(text(html)).toContain("Không có hồ sơ đặc biệt nào đang bật");
  });
  it("cảnh báo trung thực về nhận diện chia sẻ màn hình khi có lớp phủ riêng tư", () => {
    const html = pop({ snap: snap({ state: state({ overlays: ["private-share"] }) }) });
    expect(html).toContain('role="note"');
    expect(text(html)).toContain("Nhận diện chia sẻ màn hình chỉ là ước đoán");
    expect(text(html)).toContain("che riêng tư thủ công");
    expect(text(pop())).not.toContain("chỉ là ước đoán");
  });
  it("đang ghi đè: hiện thời gian còn lại và nút Dừng ghi đè", () => {
    const s = snap({ state: state({ override: { profile: "meeting", until: NOW + 42 * MIN, setAt: NOW - 18 * MIN } }) });
    const html = pop({ snap: s });
    expect(text(html)).toContain("Đang đặt thủ công, còn 42 phút");
    expect(html).toContain("Dừng ghi đè");
    expect(pop()).not.toContain("Dừng ghi đè");
  });
  it("menu đóng: nút 'Đặt hồ sơ trong 1 giờ' với aria-expanded=false, chưa có danh sách", () => {
    const html = pop();
    expect(html).toContain("Đặt hồ sơ trong 1 giờ");
    expect(html).toContain('aria-expanded="false"');
    expect(html).not.toContain('role="radiogroup"');
  });
  it("menu mở: 4 lựa chọn thời gian (radio, 1 giờ được chọn), danh sách hồ sơ chính đang bật, hồ sơ hiện tại đánh dấu", () => {
    const html = pop({ defaultMenuOpen: true, profiles: [...PROFILES, prof({ id: "custom:aaaaaaaa", name: "Livestream", enabled: false })] });
    expect(count(html, /role="radio"/g)).toBe(4);
    for (const s of ["30 phút", "1 giờ", "2 giờ", "Đến hết ngày"]) expect(html).toContain(s);
    expect(html).toMatch(/role="radio" aria-checked="true" tabindex="0"[^>]*>1 giờ</);
    expect(count(html, /class="prf-b item/g)).toBe(8);      // 8 hồ sơ chính đang bật, không lớp phủ, không hồ sơ tắt
    expect(html).not.toContain("Livestream");
    expect(html).not.toContain("Pin yếu");
    expect(html).toContain('aria-current="true"');
  });
  it("menu mở: danh sách hồ sơ đang tải / lỗi / trống có trạng thái riêng", () => {
    expect(pop({ defaultMenuOpen: true, profiles: [], profilesStatus: "loading" })).toContain('aria-busy="true"');
    expect(pop({ defaultMenuOpen: true, profiles: [], profilesStatus: "error" })).toContain("Không tải được hồ sơ");
    expect(text(pop({ defaultMenuOpen: true, profiles: [], profilesStatus: "ready" }))).toContain("Chưa có hồ sơ nào bật để chọn");
  });
  it("số tin đang ẩn vào hộp thư", () => {
    expect(text(pop({ snap: snap({ hiddenCount: 7 }) }))).toContain("7 tin chờ trong hộp thư");
    expect(text(pop())).not.toContain("tin chờ trong hộp thư");
  });
  it("nội dung lạ từ main bị thoát ký tự", () => {
    const s = snap({ state: state({ reasons: [] }), because: '<script>alert(1)</script>' });
    expect(pop({ snap: s })).not.toContain("<script>");
  });
  it("không gọi hành động nào khi chỉ dựng (không tự ghi đè, không tự loại ứng dụng)", () => {
    const a = { wrong: vi.fn(async () => true), setOverride: vi.fn(async () => true), clearOverride: vi.fn(async () => true), excludeApp: vi.fn(async () => true) };
    pop({ actions: a, defaultMenuOpen: true, foregroundExe: "teams" });
    for (const f of Object.values(a)) expect(f).not.toHaveBeenCalled();
  });
});

describe("ProfileHiddenChip", () => {
  it("0 tin → không dựng; có tin → dòng đếm", () => {
    expect(inLang("vi", h(ProfileHiddenChip, { count: 0 }))).toBe("");
    expect(inLang("vi", h(ProfileHiddenChip, { count: -3 }))).toBe("");
    expect(inLang("vi", h(ProfileHiddenChip, { count: NaN }))).toBe("");
    const html = inLang("vi", h(ProfileHiddenChip, { count: 5 }));
    expect(text(html)).toBe("5 tin chờ trong hộp thư");
    expect(html).toContain('role="status"');
    expect(html).not.toContain("<button");
  });
  it("có onOpen → nút có nhãn truy cập rõ", () => {
    const html = inLang("vi", h(ProfileHiddenChip, { count: 2, onOpen: noop }));
    expect(html).toContain("<button");
    expect(html).toContain('aria-label="Mở hộp thư: 2 tin đang chờ"');
    expect(text(inLang("en", h(ProfileHiddenChip, { count: 2 })))).toBe("2 waiting in the inbox");
  });
});

describe("AgentPermissionChip", () => {
  const base = { agent: "Claude Code", tool: "Edit", onApprove: noop, onDeny: noop, onOpen: noop };
  it("tên agent và công cụ, ba nút Duyệt, Từ chối, Mở với nhãn truy cập đầy đủ", () => {
    const html = inLang("vi", h(AgentPermissionChip, base));
    expect(text(html)).toContain("Claude Code xin dùng Edit");
    expect(html).toContain('role="group"');
    expect(html).toContain('aria-label="Agent xin quyền: Claude Code, công cụ Edit"');
    expect(html).toContain('aria-label="Duyệt Edit cho Claude Code"');
    expect(html).toContain('aria-label="Từ chối Edit của Claude Code"');
    expect(html).toContain('aria-label="Mở yêu cầu của Claude Code để xem chi tiết"');
    expect(count(html, /<button/g)).toBe(3);
  });
  it("lệnh nguy hiểm: không có nút Duyệt, buộc mở ra xem", () => {
    const html = inLang("vi", h(AgentPermissionChip, { ...base, tool: "Bash", dangerous: true }));
    expect(html).not.toContain(">Duyệt<");
    expect(count(html, /<button/g)).toBe(2);
    expect(text(html)).toContain("Lệnh nguy hiểm");
  });
  it("busy khóa Duyệt và Từ chối; tên quá dài bị cắt; HTML bị thoát", () => {
    const html = inLang("vi", h(AgentPermissionChip, { ...base, busy: true, agent: "<b>" + "x".repeat(60), tool: "y".repeat(60) }));
    expect(count(html, /disabled/g)).toBe(2);
    expect(html).not.toContain("<b>");
    expect(html).toContain("…");
  });
  it("không tự bung: component không có thuộc tính hay lớp gây bung island", () => {
    const html = inLang("vi", h(AgentPermissionChip, base));
    expect(html).not.toMatch(/autofocus/i);
    expect(inLang("en", h(AgentPermissionChip, base))).toContain("Claude Code asks to use Edit");
  });
});

describe("AftercareCards", () => {
  const props = { onOpenInbox: noop, onDismiss: noop };
  it("câu tóm tắt, nút Xem hộp thư và Bỏ qua có nhãn truy cập", () => {
    const html = inLang("vi", h(AftercareCards, { cards: [card()], ...props }));
    expect(text(html)).toContain("Trong 1 giờ 12 phút phim: 7 tin mới, 2 quan trọng");
    expect(html).toContain(">Xem hộp thư<");
    expect(html).toContain(">Bỏ qua<");
    expect(html).toContain('aria-label="Bỏ qua tóm tắt: Trong 1 giờ 12 phút phim: 7 tin mới, 2 quan trọng"');
    expect(html).toContain('aria-label="Tóm tắt sau hồ sơ"');
  });
  it("rỗng, đang tải, thẻ đã bỏ qua hoặc 0 tin: không dựng gì", () => {
    expect(inLang("vi", h(AftercareCards, { cards: [], ...props }))).toBe("");
    expect(inLang("vi", h(AftercareCards, { cards: [card()], status: "loading", ...props }))).toBe("");
    expect(inLang("vi", h(AftercareCards, { cards: [card({ dismissed: true }), card({ id: "z", total: 0 })], ...props }))).toBe("");
  });
  it("lỗi tải: một dòng cảnh báo có nút Thử lại; lỗi nền khi đã có thẻ: vẫn hiện thẻ", () => {
    const err = inLang("vi", h(AftercareCards, { cards: [], status: "error", onRetry: noop, ...props }));
    expect(err).toContain('role="alert"');
    expect(err).toContain("Thử lại");
    expect(inLang("vi", h(AftercareCards, { cards: [card()], status: "error", ...props }))).toContain("Xem hộp thư");
  });
  it("nhiều thẻ: tối đa 3, mới nhất trước", () => {
    const cs = [1, 2, 3, 4].map((i) => card({ id: `c${i}`, to: NOW - i * MIN, total: i }));
    const html = inLang("vi", h(AftercareCards, { cards: cs, ...props }));
    expect(count(html, /<li/g)).toBe(3);
    expect(html.indexOf("1 tin mới")).toBeLessThan(html.indexOf("2 tin mới"));
    expect(html).not.toContain("4 tin mới");
  });
});

describe("Cài đặt › Hồ sơ", () => {
  const acts: ProfilesPageActions = {
    setSettings: async (p) => ({ ...settings(), ...p }), save: async (p) => ({ ok: true, id: p.id }), duplicate: async (id) => ({ ok: true, id }), remove: async () => true, reset: async () => true, setPriority: async () => true,
  };
  const page = (o: Partial<Parameters<typeof ProfilesSettingsView>[0]> = {}, lang: "vi" | "en" = "vi") =>
    inLang(lang, h(ProfilesSettingsView, { lang, settings: settings(), profiles: PROFILES, actions: acts, onChanged: noop, setMsg: noop, ...o }));

  it("tab đăng ký đúng: id mới, nhãn khóa namespace, có component", () => {
    expect(tab).not.toBeNull();
    expect(tab!.id).toBe("profiles");
    expect(tab!.label).toBe("profiles.page");
    expect(tab!.Component).toBeTypeOf("function");
    expect(["general", "features", "assistant", "voice", "notify", "privacy", "advanced"]).not.toContain(tab!.id);
  });
  it("hồ sơ Ngủ còn một ngày thì ngày đó không bỏ được (main coi rỗng là cả tuần, bảy ngày sẽ bật lại)", () => {
    const sleep = PROFILES.find((p) => p.id === "sleep")!;
    const week = (days: number[]) => page({ profiles: PROFILES.map((p) => (p === sleep ? { ...p, rule: { ...p.rule, schedule: { startMin: 1380, endMin: 420, days } } } : p)) });
    const day = (html: string, name: string) => html.match(new RegExp(`<button[^>]*aria-label="${name}"[^>]*>`))![0];
    expect(day(week([6]), "Thứ bảy")).toContain('aria-disabled="true"');
    expect(day(week([6]), "Thứ bảy")).toContain("Cần ít nhất một ngày");
    expect(day(week([6]), "Thứ hai")).not.toContain("aria-disabled");
    expect(day(week([1, 6]), "Thứ bảy")).not.toContain("aria-disabled");
  });
  it("trang tải: hiện trạng thái đang tải (hook chưa chạy xong)", () => {
    const html = inLang("vi", h(tab!.Component, { settings: { language: "vi", features: {} }, lang: "vi", t: (k: string) => k, setFeature: async () => {}, setMsg: noop, reload: noop } as never));
    expect(text(html)).toContain("Đang tải cài đặt hồ sơ");
  });
  it("các mục: công tắc tổng, hồ sơ chính theo thứ tự, lớp phủ, tạo hồ sơ, danh sách app, giờ ngủ, phím tắt, quét game, sau hồ sơ, đã học, khôi phục", () => {
    const tx = text(page());
    for (const s of ["Hồ sơ ngữ cảnh", "Hồ sơ chính", "Lớp phủ", "Tạo hồ sơ riêng", "Ứng dụng game", "Trình phát phim", "Ứng dụng họp", "Giờ ngủ", "Vắng mặt sau", "Pin yếu dưới", "Phím tắt đổi hồ sơ nhanh", "Quét thư viện game", "Tóm tắt sau hồ sơ", "Ứng dụng đã loại", "Điều đã học từ “Sai rồi”", "Khôi phục tất cả hồ sơ dựng sẵn"]) expect(tx, s).toContain(s);
    const names = ["Trình chiếu", "Họp", "Chơi game", "Xem phim", "Tập trung", "Ngủ", "Vắng mặt", "Bình thường"];
    let at = 0;
    for (const n of names) { const i = tx.indexOf(n, at); expect(i, n).toBeGreaterThanOrEqual(at); at = i; }
  });
  it("mỗi hồ sơ có công tắc (switch) với tên truy cập; nút lên/xuống có nhãn; đầu danh sách không lên, Bình thường không đổi chỗ", () => {
    const html = page();
    expect(count(html, /role="switch"/g)).toBeGreaterThanOrEqual(10);
    expect(html).toContain('aria-label="Chuyển Họp lên trên"');
    expect(html).toContain('aria-label="Chuyển Họp xuống dưới"');
    expect(html).toMatch(/aria-disabled="true"[^>]*aria-label="Chuyển Trình chiếu lên trên"/);
    expect(html).toMatch(/aria-disabled="true"[^>]*aria-label="Chuyển Bình thường lên trên"/);
    expect(html).toMatch(/aria-disabled="true"[^>]*aria-label="Chuyển Bình thường xuống dưới"/);
    expect(html).toMatch(/aria-disabled="true"[^>]*aria-label="Chuyển Vắng mặt xuống dưới"/);
    expect(html).toMatch(/aria-disabled="false"[^>]*aria-label="Chuyển Họp xuống dưới"/);
  });
  it("nút Sửa có aria-expanded; mở khung sửa: tên, chính sách bằng select nhãn tiếng Việt dễ hiểu", () => {
    const html = page({ openId: "movie" });
    expect(html).toContain('aria-label="Sửa hồ sơ Xem phim"');
    expect(html).toContain('aria-expanded="true"');
    for (const s of ["Island hiển thị", "Việc khẩn", "Tin thường", "Tóm tắt sau hồ sơ", "Agent xin quyền", "Âm thanh", "Ẩn nội dung riêng tư", "Ẩn, chạm mép màn hình để hiện", "Vào hộp thư, không hiện (vẫn đếm)", "Chip nhỏ, không tự bung", "Chỉ hiện chip nhỏ", "Sau khi xem phim", "Rất nhẹ"]) expect(html, s).toContain(s);
    expect(count(html, /<select/g)).toBe(7);   // 6 chính sách + chọn icon của biểu mẫu "Tạo hồ sơ riêng"
    expect(html).toMatch(/<option value="edge-reveal" selected="">/);
    expect(html).toMatch(/<option value="inbox-silent" selected="">/);
    expect(html).not.toMatch(/>(edge-reveal|inbox-silent|auto-expand)</);
  });
  it("hồ sơ dựng sẵn không có nút Xóa; hồ sơ riêng có Xóa, ứng dụng nhận diện và chọn icon", () => {
    const custom = prof({ id: "custom:12345678", name: "Livestream", rule: { apps: ["obs64"] } });
    const built = page({ openId: "movie" });
    expect(built).not.toContain(">Xóa<");
    expect(built).not.toContain("Ứng dụng nhận diện</span>");
    const mine = page({ profiles: [...PROFILES, custom], openId: "custom:12345678" });
    expect(mine).toContain(">Xóa<");
    expect(mine).toContain("Ứng dụng nhận diện");
    expect(mine).toContain('value="obs64"');
    expect(mine).toContain(">Nhân đôi<");
    expect(count(mine, /<select/g)).toBe(8);   // + chọn icon của hồ sơ riêng
  });
  it("hồ sơ dựng sẵn đã chỉnh: có thẻ 'Đã chỉnh' và nút Khôi phục mặc định; chưa chỉnh thì không có", () => {
    const patched = page({ settings: settings({ builtinPatch: { movie: { enabled: false } } }), openId: "movie" });
    expect(patched).toContain("Đã chỉnh");
    expect(patched).toContain("Khôi phục mặc định");
    expect(page({ openId: "movie" })).not.toContain("Đã chỉnh");
  });
  it("trạng thái rỗng của danh sách đã loại và điều đã học", () => {
    const tx = text(page());
    expect(tx).toContain("Chưa loại ứng dụng nào.");
    expect(tx).toContain("Chưa có điều nào được học.");
  });
  it("có dữ liệu: dòng đã loại có nút Bỏ loại, điều đã học có nút Quên và Quên tất cả", () => {
    const s = settings({
      excludedApps: { movie: ["chrome"] },
      corrections: [{ profile: "movie", exe: "chrome", instead: "normal", count: 2, evidence: "fullscreen-video", at: NOW }],
    });
    const html = page({ settings: s });
    expect(text(html)).toContain("Chrome không còn kích hoạt hồ sơ Xem phim");
    expect(html).toContain('aria-label="Cho chrome kích hoạt lại hồ sơ Xem phim"');
    expect(text(html)).toContain("Hồ sơ Xem phim bị báo sai khi dùng Chrome: chuyển sang Bình thường (2 lần)");
    expect(html).toContain(">Quên<");
    expect(html).toContain("Quên tất cả");
  });
  it("danh sách ứng dụng: chip có nút bỏ với nhãn truy cập, ô thêm có nhãn", () => {
    const html = page({ settings: settings({ gameApps: ["witcher3"], meetingApps: ["teams"] }) });
    expect(html).toContain('aria-label="Bỏ witcher3 khỏi danh sách"');
    expect(html).toContain('aria-label="Bỏ teams khỏi danh sách"');
    expect(html).toContain('aria-label="Thêm ứng dụng: Ứng dụng game"');
    expect(html).toContain("Teams (teams)");
  });
  it("giờ ngủ: hai ô giờ, bảy nút ngày (aria-pressed) với tên ngày đầy đủ; ngưỡng vắng mặt và pin lấy từ hồ sơ", () => {
    const html = page();
    expect(html).toContain('type="time"');
    expect(html).toContain('value="23:00"');
    expect(html).toContain('value="07:00"');
    expect(count(html, /aria-pressed="true"/g)).toBe(7);
    expect(html).toContain('aria-label="Chủ nhật"');
    expect(html).toContain('value="10"');
    expect(html).toContain('value="15"');
    expect(count(page({ profiles: PROFILES.filter((p) => p.id !== "sleep") }), /type="time"/g)).toBe(0);
  });
  it("phím tắt dùng HotkeyInput hiện có; công tắc quét game và sau hồ sơ phản ánh cài đặt", () => {
    const on = page({ settings: settings({ hotkey: "Ctrl+Alt+P", scanLibraries: true, aftercare: true }) });
    expect(on).toContain('class="hk"');
    expect(on).toContain("Phím tắt: Phím tắt đổi hồ sơ nhanh");
    const off = page({ settings: settings({ scanLibraries: false, aftercare: false, enabled: false }) });
    expect(count(off, /role="switch" aria-checked="false"[^>]*aria-label="(Quét thư viện game|Tóm tắt sau hồ sơ|Hồ sơ ngữ cảnh)"/g)).toBe(3);
  });
  it("biểu mẫu tạo hồ sơ riêng: tên, icon, ứng dụng, nút Tạo", () => {
    const html = page();
    expect(html).toContain('aria-label="Tạo hồ sơ riêng"');
    expect(html).toContain("Tên hồ sơ riêng");
    expect(html).toContain("Ứng dụng nhận diện (tùy chọn)");
    expect(html).toContain(">Tạo hồ sơ<");
  });
  it("tiếng Anh", () => {
    const tx = text(page({}, "en"));
    expect(tx).toContain("Context profiles");
    expect(tx).toContain("Create a custom profile");
    expect(tx).toContain("Restore all built-in profiles");
  });
  it("tên hồ sơ lạ được thoát ký tự", () => {
    const bad = prof({ id: "custom:12345678", name: '<img src=x onerror="alert(1)">' });
    expect(page({ profiles: [...PROFILES, bad] })).not.toContain("<img");
  });
  it("lớp phủ không có nút lên/xuống (không nằm trong thứ tự ưu tiên)", () => {
    const html = page();
    expect(html).not.toContain("Chuyển Pin yếu");
    expect(html).not.toContain("Chuyển Chia sẻ riêng tư");
    expect(html).toContain("Pin yếu");
  });
});
