// Dựng thử component bằng react-dom/server (repo không có jsdom/testing-library): kiểm nội dung HTML và thuộc tính truy cập.
import { createElement as h } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { AudioMixerView, type AudioActions } from "../../src/renderer/ent/AudioMixer";
import { EntSettingsView } from "../../src/renderer/ent/EntSettingsView";
import { BreakCardsView, GameHudView, PlayDigestLine } from "../../src/renderer/ent/GameHud";
import { LyricsOffsetRow, LyricsSourcesList, PeakWave, SessionSwitcher } from "../../src/renderer/ent/MediaParts";
import { MovieEdgeView, PauseSummaryCard } from "../../src/renderer/ent/MovieEdge";
import { ProgressChipsView } from "../../src/renderer/ent/ProgressChips";
import { StudyView, type StudyActions } from "../../src/renderer/ent/StudyView";
import { dueBreaks } from "../../src/renderer/ent/game-model";
import { sessionChips } from "../../src/renderer/ent/media-model";
import { mergeEnt } from "../../src/renderer/ent/settings-model";
import { LangContext } from "../../src/renderer/i18n";
import { MediaCard } from "../../src/renderer/MediaTab";
import { tab } from "../../src/renderer/settings-tabs/ent";
import { audio, card, chip, gameState, hud, media, MIN, NOW, sessions, study } from "./fixtures";

const inLang = (lang: "vi" | "en", el: ReturnType<typeof h>) => renderToStaticMarkup(h(LangContext.Provider, { value: lang }, el));
const text = (html: string) => html.replace(/<[^>]+>/g, "").replace(/&quot;/g, '"').replace(/&#x27;/g, "'").replace(/&amp;/g, "&").replace(/\s+/g, " ");
const count = (html: string, re: RegExp) => (html.match(re) ?? []).length;
const noop = () => {};
const btns = (html: string) => (html.match(/<button[\s\S]*?<\/button>/g) ?? []);

const ent = { tint: false, visualizer: false, offsets: {}, sources: [] as never[] };
const card_ = (m = media(), e: Record<string, unknown> = ent, lang: "vi" | "en" = "vi") => inLang(lang, h(MediaCard, { m, now: NOW, ent: e as never }));

describe("MediaCard (M5)", () => {
  it("thiếu caps: giữ nhóm nút cũ (trước, phát/dừng, sau, ±10 s, thanh tua kéo được)", () => {
    const html = card_();
    for (const l of ["Bài trước", "Phát / tạm dừng", "Bài kế", "Lùi 10 giây", "Tới 10 giây"]) expect(html).toContain(`aria-label="${l}"`);
    expect(html).toContain('role="slider"');
  });
  it("có caps: ẩn nút không hỗ trợ (không nút chết), thanh tua chỉ đọc khi không có 'seek'", () => {
    const html = card_(media({ caps: ["toggle"] }));
    expect(count(html, /class="ctl/g)).toBe(1);
    expect(html).not.toContain('role="slider"');
    expect(html).toContain('role="progressbar"');
    expect(html).not.toContain("Lùi 10 giây");
    const full = card_(media({ caps: ["toggle", "next", "prev", "seek"] }));
    expect(count(full, /class="ctl/g)).toBe(5);
    expect(card_(media({ caps: [] }))).not.toContain("class=\"ctl");
  });
  it("một phiên: không có bộ chuyển phiên; nhiều phiên: chip, phiên chính đánh dấu, 'Tự chọn' chỉ khi đang ghim", () => {
    expect(card_(media({ sessions: [sessions[0]!] }))).not.toContain("ent-sess");
    const html = card_(media({ id: "b2", sessions }));
    expect(html).toContain("ent-sess-chip");
    expect(count(html, /ent-sess-chip/g)).toBe(2);
    expect(html).toMatch(/aria-pressed="true"[^>]*title="Chrome/);
    expect(html).not.toContain("Tự chọn");
    const pinned = card_(media({ id: "b2", sessions, pinned: true }));
    expect(pinned).toContain("Tự chọn");
  });
  it("lệch lời hiện giá trị và nút −/+; nguồn lời liệt kê", () => {
    const m = media();
    const html = card_(m, { ...ent, offsets: {}, sources: [{ id: "lrclib", name: "LRCLIB", url: "https://lrclib.net", license: "CC0", enabled: true }] });
    expect(html).toContain("0 s");
    expect(html).toContain('aria-label="Lời hiện sớm hơn 0,5 giây"');
    expect(html).toContain('aria-label="Lời hiện trễ hơn 0,5 giây"');
    expect(text(html)).toContain("LRCLIB");
    expect(text(html)).toContain("lrclib.net · CC0");
  });
  it("tô theo bìa tắt thì không đặt biến màu --ent-*; tiếng Anh", () => {
    expect(card_()).not.toContain("--ent-");
    expect(card_(media(), ent, "en")).toContain("Lyrics");
  });
  it("tên bài chứa HTML được thoát ký tự", () => {
    expect(card_(media({ title: '<img src=x onerror="alert(1)">' }))).not.toContain("<img src=x");
  });
});

describe("SessionSwitcher / LyricsOffsetRow / LyricsSourcesList / PeakWave", () => {
  it("SessionSwitcher: < 2 chip → không dựng; bấm gọi onSelect (cấu trúc nút có aria-pressed)", () => {
    expect(inLang("vi", h(SessionSwitcher, { chips: sessionChips([sessions[0]!], "a1"), pinned: false, onSelect: noop }))).toBe("");
    const html = inLang("vi", h(SessionSwitcher, { chips: sessionChips(sessions, "a1"), pinned: true, failed: true, onSelect: noop }));
    expect(html).toContain('role="group"'); expect(html).toContain('aria-pressed="true"'); expect(html).toContain('role="alert"'); expect(html).toContain("Tự chọn");
  });
  it("LyricsOffsetRow: chạm trần thì khóa nút; có 'Đặt lại' khi khác 0", () => {
    const at = (v: number) => inLang("vi", h(LyricsOffsetRow, { valueMs: v, onChange: noop }));
    expect(at(0)).not.toContain("Đặt lại");
    expect(at(1500)).toContain("+1,5 s"); expect(at(1500)).toContain("Đặt lại");
    expect(at(10000)).toMatch(/aria-label="Lời hiện trễ hơn 0,5 giây"[^>]*disabled/);
    expect(at(-10000)).toMatch(/disabled=""[^>]*aria-label="Lời hiện sớm hơn|aria-label="Lời hiện sớm hơn 0,5 giây"[^>]*disabled/);
  });
  it("LyricsSourcesList: đang tải, rỗng, lỗi có Thử lại", () => {
    expect(inLang("vi", h(LyricsSourcesList, { sources: null }))).toContain('aria-busy="true"');
    expect(text(inLang("vi", h(LyricsSourcesList, { sources: [] })))).toContain("Chưa có nguồn lời nào");
    const err = inLang("vi", h(LyricsSourcesList, { sources: null, failed: true, onRetry: noop }));
    expect(err).toContain('role="alert"'); expect(err).toContain("Thử lại");
  });
  it("PeakWave: 5 thanh, giảm chuyển động thì tĩnh", () => {
    expect(count(renderToStaticMarkup(h(PeakWave, { peak: 0.8 })), /<i /g)).toBe(5);
    expect(renderToStaticMarkup(h(PeakWave, { peak: 0.8, reduced: true }))).toContain("static");
  });
});

describe("AudioMixerView", () => {
  const spy = () => { const calls: unknown[][] = []; const a: AudioActions = { setVolume: async (...x) => { calls.push(["vol", ...x]); return true; }, setMute: async (...x) => { calls.push(["mute", ...x]); return true; }, setDevice: async (...x) => { calls.push(["dev", ...x]); return { ok: true }; } }; return { a, calls }; };
  const view = (p: Partial<Parameters<typeof AudioMixerView>[0]> = {}, lang: "vi" | "en" = "vi") => inLang(lang, h(AudioMixerView, { status: "ready", state: audio(), now: NOW, lastActive: { "chrome|1": NOW }, showAll: true, actions: spy().a, ...p }));
  it("đang tải, lỗi (Thử lại), không khả dụng có lời giải thích theo lý do", () => {
    expect(view({ status: "loading", state: null })).toContain('aria-busy="true"');
    const err = view({ status: "error", state: null, onRetry: noop });
    expect(err).toContain('role="alert"'); expect(err).toContain("Thử lại");
    expect(text(view({ state: audio({ available: false, reason: "not-windows" }) }))).toContain("chỉ chạy trên Windows");
    expect(text(view({ state: audio({ available: false, reason: "off" }) }))).toContain("Module Âm thanh đang tắt");
    const hf = view({ state: audio({ available: false, reason: "helper-failed" }), onRetry: noop });
    expect(text(hf)).toContain("Không khởi động được"); expect(hf).toContain("Thử lại");
    expect(text(view({ state: audio({ available: false }) }))).toContain("Không đọc được trạng thái âm thanh");
  });
  it("thanh trượt + nút tắt tiếng cho thiết bị chính và từng ứng dụng đang phát (có aria-label, aria-pressed)", () => {
    const html = view();
    expect(html).toContain('aria-label="Âm lượng Âm lượng chính"');
    expect(html).toContain('aria-label="Âm lượng Chrome"');
    expect(count(html, /type="range"/g)).toBe(3); // chính + Chrome + Spotify (tắt tiếng, vẫn hiện); "Cũ" chưa từng phát → ẩn
    expect(html).not.toContain("Âm lượng Cũ");
    expect(html).toMatch(/aria-pressed="true"[^>]*aria-label="Bật tiếng Spotify"/);
    expect(html).toContain('aria-label="Tắt tiếng Chrome"');
    expect(html).toContain('aria-valuetext="80%"');
  });
  it("chọn thiết bị chỉ khi canSwitchDevice, kèm ghi chú API không chính thức; thiết bị mặc định không có nút", () => {
    const on = view();
    expect(on).toContain('aria-label="Đặt Tai nghe Bluetooth làm thiết bị phát mặc định"');
    expect(on).not.toContain('aria-label="Đặt Loa laptop làm thiết bị phát mặc định"');
    expect(text(on)).toContain("API không chính thức của Windows");
    const off = view({ state: audio({ canSwitchDevice: false }) });
    expect(off).not.toContain("Đặt làm mặc định");
    expect(text(off)).toContain("Cài đặt › Giải trí");
  });
  it("pin tai nghe Bluetooth; pin thấp được đánh dấu", () => {
    const html = view();
    expect(text(html)).toContain("Tai nghe Bluetooth: pin 15%");
    expect(html).toMatch(/class="warn"/);
    expect(text(html)).toContain("Pin 15%");
    expect(view({ state: audio({ devices: [{ id: "d", name: "Loa", isDefault: true }] }) })).not.toContain("ent-bats");
  });
  it("visualizer chỉ khi bật; thu gọn có nút 'Xem thêm'", () => {
    expect(view()).not.toContain("ent-meter");
    expect(view({ visualizer: true, peak: 0.5 })).toContain("ent-meter");
    const apps = Array.from({ length: 6 }, (_, i) => ({ id: `a${i}`, exe: "x", name: `A${i}`, pid: i, volume: 1, muted: false, peak: 0, active: true }));
    const html = view({ state: audio({ apps }), showAll: false, onToggleAll: noop });
    expect(text(html)).toContain("Xem thêm 3 ứng dụng");
    expect(count(html, /type="range"/g)).toBe(4);
  });
  it("không có ứng dụng nào phát: lời nhắn; lỗi thao tác hiện role=alert; tiếng Anh", () => {
    expect(text(view({ state: audio({ apps: [] }) }))).toContain("Chưa có ứng dụng nào đang phát");
    expect(view({ actionError: true })).toContain('role="alert"');
    expect(view({ deviceError: "Không đổi được thiết bị" })).toContain("Không đổi được thiết bị");
    expect(text(view({}, "en"))).toContain("Main volume");
  });
});

describe("GameHudView", () => {
  const view = (p: Parameters<typeof GameHudView>[0], lang: "vi" | "en" = "vi") => inLang(lang, h(GameHudView, p));
  it("chỉ hiện trường có số; có dòng nguồn và dòng 'FPS chưa hỗ trợ'", () => {
    const html = view({ hud: hud() });
    const tx = text(html);
    for (const s of ["CPU", "42%", "Nhiệt CPU", "65 °C", "GPU", "77%", "RAM", "58%"]) expect(tx).toContain(s);
    expect(tx).not.toContain("VRAM"); expect(tx).not.toContain("Nhiệt GPU");
    expect(tx).not.toMatch(/--|\b0%/);
    expect(tx).toContain("Nguồn số liệu: CPU, Nhiệt CPU, RAM: bộ đếm hiệu năng Windows · GPU: nvidia-smi");
    expect(tx).toContain("FPS chưa hỗ trợ ở bản này");
  });
  it("không có số nào: lời giải thích, không hiện số; chưa có dữ liệu: đang đọc; có FPS thật thì bỏ dòng chưa hỗ trợ", () => {
    expect(text(view({ hud: hud({ cpu: undefined, gpu: undefined, cpuTemp: undefined, ramPct: undefined, sources: {} }) }))).toContain("Không đọc được số liệu nào");
    expect(view({ hud: undefined, status: "loading" })).toContain('aria-busy="true"');
    const fps = text(view({ hud: hud({ fps: 120 }) }));
    expect(fps).toContain("FPS"); expect(fps).not.toContain("FPS chưa hỗ trợ");
  });
  it("tiếng Anh", () => { expect(text(view({ hud: hud() }, "en"))).toContain("FPS is not supported in this version."); });
});

describe("BreakCardsView / PlayDigestLine", () => {
  const acts = { done: async () => true, snooze: async () => true };
  it("không đang chơi và có việc: thẻ với Xong, Hoãn 5/10 phút; có số phút trễ", () => {
    const items = dueBreaks(gameState(), NOW);
    const html = inLang("vi", h(BreakCardsView, { items, actions: acts }));
    expect(count(html, /<article/g)).toBe(2);
    expect(count(html, />Xong</g)).toBe(2);
    expect(html).toContain(">Hoãn 5 phút<"); expect(html).toContain(">Hoãn 10 phút<");
    expect(html).toContain('aria-label="Hoãn Uống nước thêm 5 phút"');
    expect(text(html)).toContain("(trễ 7 phút)");
  });
  it("đang chơi hoặc không có việc → không dựng gì", () => {
    expect(inLang("vi", h(BreakCardsView, { items: dueBreaks(gameState({ inGame: true }), NOW), actions: acts }))).toBe("");
    expect(inLang("vi", h(BreakCardsView, { items: [], actions: acts }))).toBe("");
  });
  it("PlayDigestLine: giờ phút, chỉ giờ, chỉ phút, dưới 1 phút, rỗng; tên game", () => {
    const d = (ms: number, name?: string, lang: "vi" | "en" = "vi") => text(inLang(lang, h(PlayDigestLine, { ms, ...(name ? { name } : {}) })));
    expect(d(135 * MIN)).toBe("Đã chơi 2 giờ 15 phút hôm nay");
    expect(d(120 * MIN)).toBe("Đã chơi 2 giờ hôm nay");
    expect(d(40 * MIN)).toBe("Đã chơi 40 phút hôm nay");
    expect(d(20_000)).toBe("Đã chơi dưới 1 phút hôm nay");
    expect(d(135 * MIN, "Elden Ring")).toBe("Đã chơi Elden Ring 2 giờ 15 phút");
    expect(d(0)).toBe("");
    expect(d(135 * MIN, undefined, "en")).toBe("Played 2 h 15 min today");
  });
});

describe("ProgressChipsView", () => {
  const v = (chips: ReturnType<typeof chip>[], variant: "pill" | "full" = "full", extra: object = {}, lang: "vi" | "en" = "vi") => inLang(lang, h(ProgressChipsView, { chips, variant, ...extra }));
  it("rỗng → không dựng", () => { expect(v([])).toBe(""); });
  it("đầy đủ: tên cắt gọn, %, tốc độ, dung lượng, nút Đóng và Mở thư mục", () => {
    const html = v([chip()], "full", { onDismiss: noop, onOpenDir: noop });
    expect(html).toContain("…"); expect(html).toContain(".pdf");
    expect(html).toContain('title="bao-cao-quy-3-final-ban-chinh-thuc.pdf"');
    expect(text(html)).toContain("50%"); expect(text(html)).toContain("2,4 MB/s"); expect(text(html)).toContain("4,8 MB / 9,5 MB");
    expect(html).toContain('aria-valuenow="50"');
    expect(html).toContain(">Mở thư mục<"); expect(html).toContain("Đóng chip");
  });
  it("dạng nhỏ: không có nút Mở thư mục, không dòng chi tiết", () => {
    const html = v([chip()], "pill", { onDismiss: noop, onOpenDir: noop });
    expect(html).not.toContain("Mở thư mục"); expect(html).not.toContain("ent-chip-m");
    expect(html).toContain("ent-chip pill");
  });
  it("không biết tổng → thanh bất định tĩnh (không aria-valuenow, không hoạt ảnh)", () => {
    const html = v([chip({ pct: undefined, totalBytes: undefined })]);
    expect(html).toContain("ent-bar ind"); expect(html).not.toContain("aria-valuenow"); expect(html).toContain('aria-valuetext="Chưa biết tổng dung lượng"');
  });
  it("xong/bị chậm/sao chép; giới hạn kèm '+N'", () => {
    expect(text(v([chip({ state: "done" })]))).toContain("Xong");
    expect(text(v([chip({ state: "stalled" })]))).toContain("Bị chậm");
    expect(v([chip({ kind: "copy" })])).toContain("Đang sao chép");
    const many = Array.from({ length: 4 }, (_, i) => chip({ id: `c${i}`, name: `f${i}.zip` }));
    expect(text(v(many, "pill"))).toContain("+2 tác vụ khác");
  });
  it("tên tệp độc hại được thoát ký tự", () => { expect(v([chip({ name: '"><script>x</script>.zip' })])).not.toContain("<script>"); });
});

describe("StudyView", () => {
  const acts: StudyActions = { setActive: noop, addDeadline: noop, removeDeadline: noop, startReview: noop, flip: noop, grade: noop, removeCard: noop, stopReview: noop, addCard: noop, importNotes: noop, openSettings: noop, retry: noop };
  const v = (p: Partial<Parameters<typeof StudyView>[0]> = {}, lang: "vi" | "en" = "vi") => inLang(lang, h(StudyView, { status: "ready", data: study(), now: NOW, review: { phase: "idle" }, actions: acts, ...p }));
  it("tải, lỗi (Thử lại), rỗng (chưa có môn)", () => {
    expect(v({ status: "loading", data: null })).toContain('aria-busy="true"');
    const err = v({ status: "error", data: null });
    expect(err).toContain('role="alert"'); expect(err).toContain("Thử lại");
    const empty = v({ data: study({ subjects: [], activeSubject: undefined, deadlines: [], dueCards: 0, totalCards: 0 }) });
    expect(text(empty)).toContain("Chưa có môn nào"); expect(empty).toContain("Mở Cài đặt");
    expect(text(empty)).toContain("Chưa có hạn nộp nào sắp tới"); expect(text(empty)).toContain("Chưa có thẻ nào");
  });
  it("môn đang học đánh dấu aria-pressed, hiện phút tập trung hôm nay", () => {
    const html = v();
    expect(html).toMatch(/aria-pressed="true"[^>]*>[\s\S]*?Toán/);
    expect(text(html)).toContain("25 phút");
    expect(text(html)).toContain("ghi vào môn này");
  });
  it("hạn nộp có đếm ngược, quá hạn tô riêng, hạn từ lịch không có nút xóa", () => {
    const html = v();
    expect(text(html)).toContain("Còn 1 ngày 6 giờ");
    expect(text(html)).toContain("Còn 3 ngày 0 giờ");
    expect(text(html)).toContain("Quá hạn 2 giờ 0 phút");
    expect(html).toContain("ent-dl overdue");
    expect(count(html, /aria-label="Xóa hạn nộp/g)).toBe(2);
    expect(text(html)).toContain("Từ lịch");
  });
  it("ôn thẻ: hỏi → chỉ có nút lật; đã lật → 4 nút chấm 1–4; xong; lỗi", () => {
    const q = v({ review: { phase: "question", card: card(), reviewed: 0 } });
    expect(text(q)).toContain("Thủ đô của Việt Nam?"); expect(q).toContain("Hiện đáp án"); expect(q).not.toContain("Hà Nội"); expect(q).not.toContain("ent-rv-grades");
    const a = v({ review: { phase: "answer", card: card(), reviewed: 1 } });
    expect(text(a)).toContain("Hà Nội"); expect(count(a, /aria-keyshortcuts="[1-4]"/g)).toBe(4);
    for (const l of ["Quên", "Khó", "Được", "Dễ"]) expect(a).toContain(l);
    expect(v({ review: { phase: "done", reviewed: 4 } })).toContain("Đã ôn xong 4 thẻ.");
    expect(v({ review: { phase: "error", reviewed: 0 } })).toContain('role="alert"');
    expect(v({ review: { phase: "loading", reviewed: 0 } })).toContain('aria-busy="true"');
  });
  it("nút bắt đầu ôn khóa khi không còn thẻ đến hạn; có thêm thẻ và nhập ghi chú", () => {
    expect(v({ data: study({ dueCards: 0 }) })).toMatch(/<button[^>]*disabled[^>]*>Bắt đầu ôn \(0\)/);
    const html = v({ importResult: 3 });
    expect(html).toContain("Nhập từ ghi chú"); expect(text(html)).toContain("Đã thêm 3 thẻ."); expect(html).toContain("Thêm thẻ");
    expect(text(v({ importResult: 0 }))).toContain("Không có thẻ mới");
  });
  it("tiếng Anh", () => { expect(text(v({}, "en"))).toContain("1 d 6 h left"); });
});

describe("MovieEdgeView / PauseSummaryCard", () => {
  const e = (p: Parameters<typeof MovieEdgeView>[0], lang: "vi" | "en" = "vi") => inLang(lang, h(MovieEdgeView, p));
  it("không có gì để hiện → không dựng", () => { expect(e({ media: null, hiddenCount: 0 })).toBe(""); });
  it("chỉ nút có trong caps; số tin chờ; tên phim", () => {
    const html = e({ media: media({ title: "Phim X", caps: ["toggle", "next"] }), hiddenCount: 4, onCmd: noop });
    expect(html).toContain('aria-label="Tạm dừng"'); expect(html).toContain('aria-label="Sau"'); expect(html).not.toContain('aria-label="Trước"');
    expect(text(html)).toContain("Phim X"); expect(text(html)).toContain("4 tin đang chờ");
    expect(e({ media: media({ status: "Paused" }), hiddenCount: 0, onCmd: noop })).toContain('aria-label="Phát"');
  });
  it("chỉ có số tin chờ khi không có media; là nút khi có onOpenInbox", () => {
    expect(e({ hiddenCount: 2 })).toContain('role="status"');
    expect(e({ hiddenCount: 2, onOpenInbox: noop })).toContain('aria-label="2 tin đang chờ. Mở hộp thư"');
    expect(e({ hiddenCount: -3, media: null })).toBe("");
  });
  const p = (o: Partial<Parameters<typeof PauseSummaryCard>[0]> = {}) => inLang("vi", h(PauseSummaryCard, { enabled: true, paused: true, pausedMs: 3 * MIN, count: 7, items: [{ id: "1", title: "Mẹ: tối nay ăn cơm nhà", sub: "Zalo" }], onOpenInbox: noop, ...o }));
  it("hiện khi bật + tạm dừng > 2 phút + có tin; tóm tắt và '+N'", () => {
    const html = p();
    expect(text(html)).toContain("Bạn nhận được 7 tin trong lúc xem phim"); expect(text(html)).toContain("Mẹ: tối nay ăn cơm nhà"); expect(text(html)).toContain("và 6 tin nữa");
    expect(html).toContain("Mở hộp thư"); expect(html).toContain("Bỏ qua");
  });
  it("ẩn khi chưa bật, chưa tạm dừng đủ 2 phút, hoặc không có tin", () => {
    for (const o of [{ enabled: false }, { paused: false }, { pausedMs: 2 * MIN }, { count: 0 }]) expect(p(o), JSON.stringify(o)).toBe("");
  });
  it("tiêu đề tin có HTML được thoát ký tự", () => { expect(p({ items: [{ id: "1", title: "<b onmouseover=1>x</b>" }] })).not.toContain("<b onmouseover"); });
});

describe("EntSettingsView / tab Cài đặt", () => {
  const view = (lang: "vi" | "en" = "vi", s = mergeEnt(null)) => inLang(lang, h(EntSettingsView, { lang, settings: s, save: noop, clearHistory: async () => true }));
  it("đủ sáu nhóm và các chú thích trung thực", () => {
    const tx = text(view());
    for (const g of ["Nhạc", "Âm thanh", "Game", "Xem phim", "Chip tải xuống và sao chép", "Học tập"]) expect(tx).toContain(g);
    expect(tx).toContain("HUD không có FPS");
    expect(tx).toContain("exclusive fullscreen"); expect(tx).toContain("borderless");
    expect(tx).toContain("không can thiệp tiến trình game");
    expect(tx).toContain("API không chính thức của Windows");
    expect(tx).toContain("Chip chỉ đọc tên và dung lượng tệp");
  });
  it("công tắc phản ánh giá trị; ô số chỉ hiện khi bật nhắc", () => {
    const off = view();
    expect(count(off, /aria-checked="true"/g)).toBe(5); // mặc định bật: autoPrimary, tint, urgentSound, keepHistory, deadlinesFromCalendar
    expect(off).not.toContain("Nhắc uống nước sau mỗi");
    const on = view("vi", mergeEnt({ game: { breaks: { water: { enabled: true, everyMin: 30 } } } }));
    expect(on).toContain('aria-label="Nhắc uống nước sau mỗi"'); expect(on).toContain('value="30"');
  });
  it("trang đăng ký đúng id và nhãn; tiếng Anh", () => {
    expect(tab?.id).toBe("ent"); expect(tab?.label).toBe("ent.page");
    expect(text(view("en"))).toContain("Performance HUD");
  });
});
