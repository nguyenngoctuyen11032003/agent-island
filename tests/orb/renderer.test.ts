import { readFileSync, readdirSync } from "node:fs";
import { join } from "node:path";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { afterEach, describe, expect, it, vi } from "vitest";
import { ORB_CHAT_W } from "../../src/core/orb-geometry";
import { DEFAULT_SMART_STATE } from "../../src/core/smart-types";
import { LangContext } from "../../src/renderer/i18n";
import orbNs from "../../src/renderer/i18n/orb";
import orbchatNs from "../../src/renderer/i18n/orbchat";
import { IDLE_ACTIVITY, levelFromVar, readAssistantActivity, type ProbeEl, type ProbeRoot } from "../../src/renderer/orb/activity";
import { DEFAULT_SPOT, onOrbSpot, orbDrop, orbEnter, type OrbSpot } from "../../src/renderer/orb/bridge";
import { orbAriaLabel, orbLabels } from "../../src/renderer/orb/labels";
import { Orb } from "../../src/renderer/orb/Orb";
import { OrbBubble, overBubble } from "../../src/renderer/orb/OrbBubble";
import { parseSmartState } from "../../src/renderer/orb/smart";
import { newTurn, orbChatStatus, stopFromPill, type OrbChatCtl } from "../../src/renderer/orb/useOrbChat";
import { onInterruptRequest } from "../../src/renderer/liveBus";

// liveBus (OrbBubble → useOrbChat) đọc localStorage ngay lúc nạp module.
vi.hoisted(() => { (globalThis as { localStorage?: unknown }).localStorage = { getItem: () => null, setItem: () => undefined }; });

const read = (p: string) => readFileSync(p, "utf8");
const ORB_DIR = "src/renderer/orb";
const orbSources = () => readdirSync(ORB_DIR).filter((f) => /\.(tsx?|css)$/.test(f)).map((f) => ({ f, s: read(join(ORB_DIR, f)) }));

describe("parseSmartState", () => {
  it("hợp lệ giữ nguyên, level/attention bị kẹp", () => {
    const s = parseSmartState({ mode: "orb", reason: "game", captureProtected: true, assistant: "speaking", level: 7, attention: 9 });
    expect(s).toEqual({ mode: "orb", reason: "game", captureProtected: true, assistant: "speaking", level: 1, attention: 4 });
    expect(parseSmartState({ level: -3, attention: -2 })).toMatchObject({ level: 0, attention: 0 });
    expect(parseSmartState({ attention: 2.6 }).attention).toBe(3);
  });
  it("rác → trạng thái nền, không ném", () => {
    for (const v of [null, undefined, 3, "orb", [], { mode: "weird", assistant: 4, level: Number.NaN, attention: "x", captureProtected: "yes" }]) {
      expect(parseSmartState(v)).toEqual(DEFAULT_SMART_STATE);
    }
  });
  it("từng phần: ghi đè lên nền đã cho", () => {
    const base = parseSmartState({ mode: "orb", attention: 2 });
    expect(parseSmartState({ assistant: "listening" }, base)).toMatchObject({ mode: "orb", attention: 2, assistant: "listening" });
  });
});

describe("đầu dò hoạt động trợ lý (cầu nối giữ nghe/nói khi thu về orb)", () => {
  const el = (cls: string, lv?: string, attrs: Record<string, string> = {}): ProbeEl => ({ className: cls, style: { getPropertyValue: (k: string) => (k === "--lv" && lv ? lv : "") }, getAttribute: (k) => attrs[k] ?? null });
  const root = (m: Record<string, ProbeEl | null>): ProbeRoot => ({ querySelector: (sel) => m[sel] ?? null });
  it("không có gì → rỗi", () => { expect(readAssistantActivity(root({}))).toEqual(IDLE_ACTIVITY); });
  it("đang nói chuyện trực tiếp: pha + mức mic từ --lv", () => {
    const a = readAssistantActivity(root({ ".ai-live": el("ai-live"), ".aix-sphere": el("aix-sphere listening", "1.25") }));
    expect(a).toMatchObject({ live: true, assistant: "listening" });
    expect(a.level).toBeCloseTo(0.5, 5);
  });
  it("nói / nghĩ / đang chép lời → speaking / thinking / thinking", () => {
    const f = (c: string) => readAssistantActivity(root({ ".ai-live": el("ai-live"), ".aix-sphere": el(`aix-sphere ${c}`) })).assistant;
    expect([f("speaking"), f("thinking"), f("transcribing"), f("waiting")]).toEqual(["speaking", "thinking", "thinking", "idle"]);
  });
  it("đang trả lời (aria-busy) nhưng chưa vào chế độ trực tiếp: busy, assistant idle", () => {
    const a = readAssistantActivity(root({ '.ai-thread[aria-busy="true"]': el("ai-thread") }));
    expect(a).toMatchObject({ live: false, busy: true, assistant: "idle" });
  });
  it("trực tiếp + đang trả lời, không rõ pha → nghĩ", () => {
    const a = readAssistantActivity(root({ ".ai-live": el("ai-live"), '.ai-thread[aria-busy="true"]': el("ai-thread"), ".aix-sphere": el("aix-sphere") }));
    expect(a.assistant).toBe("thinking");
  });
  it("câu trả lời: data-md (markdown thô) thắng textContent, giữ xuống dòng, không cắt phần đầu", () => {
    const md = `Đoạn một.\n\n- mục\n\n${"dài ".repeat(400)}`;
    const node = (attrs: Record<string, string>): ProbeEl => ({ textContent: "Đoạn một.mục", getAttribute: (k) => attrs[k] ?? null });
    const live = (n: ProbeEl) => readAssistantActivity(root({ ".ai-live": el("ai-live"), ".aix-lv-ai": n })).ai;
    expect(live(node({ "data-md": md }))).toBe(md.trim());
    expect(live(node({}))).toBe("Đoạn một.mục");
    const typed = readAssistantActivity({ querySelector: () => null, querySelectorAll: (sel) => (sel.includes(".bubble.assistant") ? [node({ "data-md": md })] : []) });
    expect(typed.reply).toBe(md.trim());
    expect(typed.reply.startsWith("Đoạn một.\n\n")).toBe(true);
  });
  it("giao diện trợ lý gắn data-md cho câu trả lời và đầu dò theo dõi thuộc tính đó", () => {
    expect(read("src/renderer/assistant/LiveView.tsx")).toContain("data-md={caption.md ?? caption.ai}");
    expect(read("src/renderer/assistant/MessageItem.tsx")).toContain("data-md={body}");
    expect(read("src/renderer/orb/activity.ts")).toMatch(/attributeFilter: \[[^\]]*"data-md"/);
  });
  it("levelFromVar: 1→0, 1.5→1, kẹp, rác→0", () => {
    expect([levelFromVar("1"), levelFromVar("1.5"), levelFromVar("9"), levelFromVar("0.2"), levelFromVar("abc"), levelFromVar(null), levelFromVar("")]).toEqual([0, 1, 1, 0, 0, 0, 0]);
  });

  /* Canh gác: đầu dò dựa vào tên lớp của giao diện trợ lý. Ai đổi tên mà không cập nhật bộ dò sẽ làm Orb ngừng giữ nghe/nói → test đỏ. */
  it("LiveView/AssistantView vẫn phát ra đúng các tín hiệu mà đầu dò đọc", () => {
    const live = read("src/renderer/assistant/LiveView.tsx");
    expect(live).toContain('"ai-live');
    expect(live).toMatch(/className=\{`aix-sphere \$\{phase\}/);
    expect(live).toContain('"--lv"');
    expect(live).toMatch(/String\(1 \+ level \* 0\.5\)/);
    const view = read("src/renderer/assistant/AssistantView.tsx");
    expect(view).toMatch(/className=\{`ai-thread[^`]*`\}[^>]*aria-busy=\{busy\}/);
    for (const ph of ["listening", "speaking", "transcribing", "thinking"]) expect(live).toContain(ph);
  });
  it("Mic/TTS/barge-in vẫn nằm trong AssistantView (nên phải giữ cây đó khi thu về orb)", () => {
    const view = read("src/renderer/assistant/AssistantView.tsx");
    expect(view).toMatch(/MicSession/);
    expect(view).toMatch(/Speaker|speaker/);
    expect(view).toMatch(/useBargeIn/);
    expect(view).toMatch(/speaker\.current\.cancel\(\)/);
  });
});

describe("Orb: dựng tĩnh", () => {
  const html = (p: Record<string, unknown> = {}, lang: "vi" | "en" = "vi") =>
    renderToStaticMarkup(createElement(LangContext.Provider, { value: lang }, createElement(Orb, { mode: "orb", assistant: "idle", level: 0, attention: 0, reducedMotion: false, shown: true, ...p } as never)));
  const textOf = (h: string) => h.replace(/<[^>]*>/g, "").replace(/\s+/g, "");
  it("là nút có aria-label, KHÔNG có chữ hay biểu tượng", () => {
    const h = html();
    expect(h).toMatch(/<button[^>]*class="sorb"[^>]*aria-label="Mở Agent Island — Đang nghỉ"/);
    expect(textOf(h)).toBe("");
    expect(h).not.toContain("<svg");
    expect(h).not.toContain("<img");
    expect(h).toContain('type="button"');
  });
  it("nhãn theo ngôn ngữ và trạng thái (vi/en)", () => {
    expect(html({ assistant: "listening" }, "en")).toContain('aria-label="Open Agent Island — Listening"');
    expect(html({ attention: 4, assistant: "speaking" }, "vi")).toContain("Đang nói — Cần xử lý ngay");
    expect(html({ attention: 1 }, "en")).toContain("New notification");
  });
  it("ẩn thì không vào được bằng Tab", () => {
    expect(html({ shown: false })).toContain('tabindex="-1"');
    expect(html({ shown: true })).toContain('tabindex="0"');
  });
  it("dữ liệu thuộc tính cho CSS: chuyển động/mức/giảm chuyển động", () => {
    expect(html()).toContain('data-anim="on"');
    expect(html({ reducedMotion: true })).toContain('data-anim="off"');
    expect(html({ attention: 3 })).toMatch(/data-tone="warn"[^>]*data-att="3"/);
    expect(html({ assistant: "speaking" })).toContain('data-motion="speak"');
  });
  it("biến CSS tĩnh có mặt trên gốc; giảm chuyển động: viền dày hơn, không còn bộ hẹn giờ", () => {
    expect(html({ attention: 2 })).toContain("--sorb-ring-w:1px");
    const off = html({ attention: 4, reducedMotion: true });
    expect(off).toContain("--sorb-ring-w:3px");
    expect(off).toContain('data-anim="off"');
  });
  it("các lớp trang trí đều aria-hidden (trình đọc màn hình chỉ thấy một nút)", () => {
    const h = html();
    expect((h.match(/aria-hidden="true"/g) ?? []).length).toBeGreaterThanOrEqual(5);
    expect(h.match(/<button/g)?.length).toBe(1);
  });
});

describe("overBubble: phần bấm được của cụm trò chuyện (chữ thì xuyên chuột)", () => {
  const part = (left: number, top: number, width: number, height: number) => ({ getBoundingClientRect: () => ({ left, top, right: left + width, bottom: top + height, width, height }) });
  /** Gốc giả: chỉ trả phần tử cho đúng bộ chọn [data-hit]; hộp của gốc phủ cả cửa sổ để lộ ra nếu ai đó lại dò theo gốc. */
  const root = (shown: string | undefined, parts: ReturnType<typeof part>[]) =>
    ({ dataset: { shown }, querySelectorAll: (sel: string) => (sel === "[data-hit]" ? parts : []), ...part(0, 0, 520, 304) }) as unknown as HTMLElement;
  const stop = part(300, 120, 28, 28), form = part(100, 200, 320, 40);
  it("đúng khi cụm đang hiện và con trỏ nằm trong một phần [data-hit] (kể cả đúng mép)", () => {
    const r = root("true", [stop, form]);
    for (const [x, y] of [[310, 130], [300, 120], [328, 148], [110, 239]] as const) expect(overBubble(r, x, y), `${x},${y}`).toBe(true);
  });
  it("sai khi nằm trên chữ hoặc khoảng trống giữa các phần, dù vẫn trong hộp của cụm", () => {
    const r = root("true", [stop, form]);
    for (const [x, y] of [[260, 170], [299, 130], [329, 130], [310, 119], [310, 149], [5, 5]] as const) expect(overBubble(r, x, y), `${x},${y}`).toBe(false);
    expect(overBubble(root("true", []), 260, 170)).toBe(false);
  });
  it("sai khi cụm đang ẩn, chưa dựng, hoặc phần tử không có cỡ", () => {
    for (const shown of ["false", "", undefined]) expect(overBubble(root(shown, [stop, form]), 310, 130)).toBe(false);
    expect(overBubble(null, 310, 130)).toBe(false);
    expect(overBubble(root("true", [part(310, 130, 0, 0)]), 310, 130)).toBe(false);
  });
  /* Canh gác: `overBubble` dựa vào data-shown và data-hit do OrbBubble phát ra. */
  it("OrbBubble phát đúng data-shown, data-side; nút có data-hit, khung chữ thì không", () => {
    const oc = {
      open: true, on: true, closing: false, mode: "live", control: "idle", status: "speaking", caption: { who: "ai", text: "Xin chào bạn. Mình nghe đây." }, captionShown: true, canEnd: true, tip: "",
      live: true, mic() {}, toggle() {}, close() {}, interrupt() {}, end() {}, dismiss() {}, hold() {}, release() {}, handleEnd: () => false, submit: async () => true,
    } as OrbChatCtl;
    const html = (o: Partial<OrbChatCtl> = {}) => renderToStaticMarkup(createElement(OrbBubble, { oc: { ...oc, ...o }, spot: { side: "above", room: { left: 52, right: 260 } } }));
    const h = html();
    expect(h).toMatch(/class="ocb"[^>]*data-side="above"[^>]*data-shown="true"/);
    expect(h).toContain("--ocb-l:52px;--ocb-r:260px");
    // Đang nói: ✕ kết thúc, thanh (nhãn, mic, dừng), ✕ ẩn khung chữ; nút ngoài thanh tự có data-hit, trong thanh thì cả thanh là vùng bấm.
    const buttons = h.match(/<button[^>]*>/g) ?? [];
    expect(buttons.map((b) => /class="([^"]*)"/.exec(b)![1])).toEqual(["ocb-x ocb-end", "ocb-label", "ocb-bar-btn ocb-mic", "ocb-bar-btn ocb-stop", "ocb-x ocb-hide"]);
    expect(h).toContain('class="ocb-pill ocb-bar" data-hit=""');
    expect((h.match(/data-hit/g) ?? []).length).toBe(3);
    expect(html({ status: "listening" })).not.toContain("ocb-stop");
    expect(html({ canEnd: false })).not.toContain("ocb-end");
    expect(html({ on: false })).toContain('data-shown="false"');
  });

  const oc = (o: Partial<OrbChatCtl> = {}): OrbChatCtl => ({
    open: true, on: true, closing: false, mode: "live", control: "idle", status: "idle", caption: null, captionShown: false, canEnd: true, tip: "", live: false, mic() {},
    toggle() {}, close() {}, interrupt() {}, end() {}, dismiss() {}, hold() {}, release() {}, handleEnd: () => false, submit: async () => true, ...o,
  });
  const spot = { side: "below", room: { left: 260, right: 260 } } as const;
  const bubble = (o: Partial<OrbChatCtl>, extra: Record<string, unknown> = {}) => renderToStaticMarkup(createElement(OrbBubble, { oc: oc(o), spot, ...extra }));
  const buttons = (h: string) => (h.match(/<button[^>]*>/g) ?? []).map((b) => /class="([^"]*)"/.exec(b)![1]);
  const caption = { who: "ai", text: "Mình đang mở Zalo." } as const;

  it("câu trả lời nhiều đoạn dựng thành đoạn và danh sách, khung rộng cố định; ngắn thì ôm chữ; lời bạn là chữ thường", () => {
    const h = bubble({ caption: { who: "ai", text: "Đoạn một.\n\nĐoạn **hai**.\n\n- mục A\n- mục B" }, captionShown: true });
    expect(h.match(/<p>/g)).toHaveLength(2);
    expect(h.match(/<li>/g)).toHaveLength(2);
    expect(h).toContain("<strong>");
    expect(h).toContain('data-wide="true"');
    expect(h).toContain("ocb-x ocb-hide"); // khung rộng vẫn ẩn được
    expect(bubble({ caption, captionShown: true })).toContain('data-wide="false"');
    const you = bubble({ caption: { who: "you", text: "- không phải danh sách" }, captionShown: true });
    expect(you).toContain('<span class="ocb-plain">- không phải danh sách</span>');
    expect(you).not.toContain("<li>");
  });
  it("thanh: nhãn bấm để gõ, nút mic; nút dừng chỉ có khi đang nghĩ / nói", () => {
    for (const status of ["thinking", "speaking"] as const) expect(buttons(bubble({ status, canEnd: false })), status).toEqual(["ocb-label", "ocb-bar-btn ocb-mic", "ocb-bar-btn ocb-stop"]);
    for (const status of ["listening", "idle", "error"] as const) expect(buttons(bubble({ status, canEnd: false })), status).toEqual(["ocb-label", "ocb-bar-btn ocb-mic"]);
  });
  it("thanh: bóng đang mở mà nghỉ thì vẫn hiện, mời hỏi; nút mic đổi nhãn theo mic bật/tắt", () => {
    const off = bubble({});
    expect(off).toContain('data-shown="true"');
    expect(off).toContain(`>${orbchatNs.vi.ask}</button>`);
    expect(off).toMatch(new RegExp(`aria-pressed="false" aria-label="${orbchatNs.vi.micOn}"`));
    expect(bubble({ live: true, status: "listening" })).toMatch(new RegExp(`aria-pressed="true" aria-label="${orbchatNs.vi.micOff}"`));
    expect(bubble({ open: false })).toContain('data-shown="false"');
  });
  it("chế độ gõ: ô nhập mở sẵn ngay trên thanh, vẫn còn nút mic (nút gửi chỉ hiện khi đã có chữ)", () => {
    const h = bubble({ mode: "text", canEnd: false });
    expect(h).toContain('class="ocb-input"');
    expect(buttons(h)).toEqual(["ocb-bar-btn ocb-mic"]);
    expect(h).toContain('data-card="false"');
  });
  it("đang điều khiển máy (kể cả chat chưa từng mở): chỉ còn viên bấm để dừng; không phụ đề, ô nhập, nút ✕ nào", () => {
    for (const [control, status, label] of [["working", "working", "Đang thao tác…"], ["paused", "paused", "Đang nhường bạn…"], ["working", "listening", "Đang nghe…"]] as const) {
      const h = bubble({ open: false, mode: "text", control, status, caption, captionShown: true });
      expect(h, control).toContain('data-shown="true"');
      expect(h, control).toContain(label);
      expect(buttons(h), control).toEqual(["ocb-pill"]);
      expect(h, control).not.toContain("ocb-input");
      expect(h, control).not.toContain("Mình đang mở Zalo");
      expect(h, control).toContain('data-card="false"');
    }
    // Đang đóng chat mà vẫn điều khiển: viên không được biến mất.
    expect(bubble({ closing: true, control: "working", status: "working" })).toContain('data-shown="true"');
  });
  it("đang điều khiển máy: viên nói đang làm bước nào; đang nhường thì vẫn báo đang nhường", () => {
    expect(bubble({ control: "working", status: "working", step: "Đang vẽ 12 nét" })).toContain("Đang vẽ 12 nét");
    expect(bubble({ control: "paused", status: "paused", step: "Đang vẽ 12 nét" })).not.toContain("Đang vẽ 12 nét");
  });
  it("có việc chờ duyệt: thẻ nằm trong khung, đứng trước xin quyền và đề xuất; viên vẫn bấm được để dừng", () => {
    const ask = { id: "p1", kind: "action", risk: "high", title: "Gửi tin cho Lan", reasons: ["high:send"], preview: "Chào", previewOf: "send", textLength: 4, expiresAt: Date.now() + 30_000 };
    const h = bubble({ control: "working", status: "working" }, { ask, perms: [{ id: 1, tool: "Bash", target: "npm run build" }], proposals: [{ text: "Nhắc việc" }] });
    expect(h).toContain('data-ask="true"');
    expect(h).toContain("Gửi tin cho Lan");
    expect(h).toContain("Chờ bạn xác nhận");
    expect(h).not.toContain("npm run build");
    expect(h).not.toContain("Nhắc việc");
    expect(buttons(h)).toEqual(["ocb-pill", "ocb-btn ocb-deny", "ocb-btn on ocb-allow"]);
  });
  it("đang điều khiển máy, thẻ không duyệt gọn được: thẻ của chính việc đang chạy mới có Xem chi tiết; của phiên khác chỉ có Từ chối", () => {
    const perm = (sessionId: string) => ({ id: 1, sessionId, tool: "Bash", target: "rm -rf build", danger: true });
    const show = (sessionId: string, control: "idle" | "working") => bubble({ control, status: control === "idle" ? "idle" : "working" }, { perms: [perm(sessionId)] });
    const labels = orbchatNs.vi;
    for (const [sid, control, want] of [["work:w1", "working", labels.review], ["abc", "idle", labels.review], ["abc", "working", labels.deny]] as const) {
      const h = show(sid, control);
      expect(h, `${sid} ${control}`).toContain(`>${want}</button>`);
    }
    expect(show("abc", "working")).not.toContain(`>${labels.review}</button>`);
  });
});

describe("trạng thái ghi trên viên", () => {
  const act = (o: Partial<{ failed: boolean; assistant: "idle" | "listening" | "thinking" | "speaking"; busy: boolean; live: boolean }>) => ({ failed: false, assistant: "idle" as const, busy: false, live: false, ...o });
  it("Live theo quả cầu; ngoài Live: đang trả lời = nghĩ, chữ xong mà giọng còn đọc = nói; lỗi luôn thắng", () => {
    for (const a of ["listening", "thinking", "speaking"] as const) expect(orbChatStatus(act({ live: true, assistant: a }), false)).toBe(a);
    expect(orbChatStatus(act({ live: true }), true)).toBe("idle");
    expect(orbChatStatus(act({ busy: true }), true)).toBe("thinking");
    expect(orbChatStatus(act({}), true)).toBe("speaking");
    expect(orbChatStatus(act({}), false)).toBe("idle");
    expect(orbChatStatus(act({ failed: true, live: true, assistant: "speaking" }), true)).toBe("error");
  });
  it("đang điều khiển máy: nói rõ đang thao tác / đang nhường, mic mở hay đang đọc vẫn cho biết; viên không biến mất vì lỗi cũ", () => {
    expect(orbChatStatus(act({}), false, "working")).toBe("working");
    expect(orbChatStatus(act({ busy: true, assistant: "thinking" }), false, "working")).toBe("working");
    expect(orbChatStatus(act({ failed: true }), false, "working")).toBe("working");
    expect(orbChatStatus(act({ assistant: "listening" }), false, "working")).toBe("listening");
    expect(orbChatStatus(act({}), true, "working")).toBe("speaking");
    expect(orbChatStatus(act({ assistant: "speaking" }), true, "paused")).toBe("paused");
  });
  it("sang lượt mới khi lời của bạn đổi hoặc câu trả lời bắt đầu lại; chữ đang chảy thì không", () => {
    const was = { you: "Hôm nay có gì?", ai: "Bạn có hai cuộc họp" };
    expect(newTurn(was, { ...was, ai: "Bạn có hai cuộc họp: một" })).toBe(false);
    expect(newTurn(was, { ...was, ai: "Bạn có hai cuộc" })).toBe(false);
    expect(newTurn(was, { ...was, ai: "" })).toBe(true);
    expect(newTurn(was, { you: "Còn mai?", ai: was.ai })).toBe(true);
  });
  it("nút tròn nhỏ có vùng bấm rộng hơn hình (data-hit = số px nới), khối khác thì đúng khung", () => {
    const el = (hit: string) => ({ dataset: { hit }, getBoundingClientRect: () => ({ left: 100, right: 120, top: 50, bottom: 70, width: 20, height: 20 }) });
    const root = (hit: string) => ({ dataset: { shown: "true" }, querySelectorAll: () => [el(hit)] }) as unknown as HTMLElement;
    expect(overBubble(root("6"), 95, 45)).toBe(true);
    expect(overBubble(root("6"), 93, 60)).toBe(false);
    expect(overBubble(root(""), 95, 60)).toBe(false);
    expect(overBubble(root(""), 110, 60)).toBe(true);
  });
});

describe("cầu nối: chỗ của khung chữ (spot) từ main", () => {
  const A = { edge: "left", t: 0.25, display: 1 } as const;
  const half = ORB_CHAT_W / 2;
  /** Cầu nối giả: `reply` là thứ main trả về (dữ liệu không tin cậy). */
  function bridge(reply: unknown) {
    const invoke = vi.fn(async (..._a: unknown[]) => { if (reply instanceof Error) throw reply; return reply; });
    vi.stubGlobal("window", { island: { orb: { invoke } } });
    return invoke;
  }
  afterEach(() => { vi.unstubAllGlobals(); });

  it("enter(chat) gửi { chat: true } và trả spot; enter thường không có spot dù main có gửi", async () => {
    const reply = { ok: true, anchor: A, side: "above", room: { left: 52, right: 200 } };
    const inv = bridge(reply);
    expect(await orbEnter(A, true)).toEqual({ ok: true, anchor: A, spot: { side: "above", room: { left: 52, right: 200 } } });
    expect(inv).toHaveBeenLastCalledWith("enter", A, { chat: true });
    expect(await orbEnter(A)).toEqual({ ok: true, anchor: A });
    expect(inv).toHaveBeenLastCalledWith("enter", A);
  });
  it("room rác bị kẹp về [0, nửa cửa sổ] hoặc thay bằng nửa cửa sổ", async () => {
    const room = async (r: unknown) => { bridge({ ok: true, anchor: A, side: "below", room: r }); const e = await orbEnter(A, true); return e.ok ? e.spot?.room : null; };
    expect(await room({ left: -5, right: 9999 })).toEqual({ left: 0, right: half });
    expect(await room({ left: Number.NaN, right: "52" })).toEqual({ left: half, right: half });
    expect(await room({ left: Infinity, right: 52 })).toEqual({ left: half, right: 52 });
    for (const r of [undefined, null, 5, "x", [], {}]) expect(await room(r)).toEqual({ left: half, right: half });
  });
  it("side lạ (kể cả left/right của bố cục cũ) → không có spot, vào orb vẫn thành công", async () => {
    for (const side of [undefined, null, "left", "right", "BELOW", 1, {}]) {
      bridge({ ok: true, anchor: A, side, room: { left: 52, right: 200 } });
      expect(await orbEnter(A, true), String(side)).toEqual({ ok: true, anchor: A });
    }
  });
  it("main đẩy orb:spot khi cửa sổ đứng yên: người nghe nhận spot hợp lệ, dữ liệu rác bị bỏ hoặc kẹp, hủy nghe thì thôi", () => {
    const subs = new Map<string, (d: unknown) => void>();
    vi.stubGlobal("window", { island: { orb: { invoke: vi.fn(), on: (ev: string, cb: (d: unknown) => void) => { subs.set(ev, cb); return () => { subs.delete(ev); }; } } } });
    const got: OrbSpot[] = [];
    const off = onOrbSpot((s) => { got.push(s); });
    subs.get("spot")!({ side: "above", room: { left: 260, right: 52 } });
    for (const d of [null, 5, "above", {}, { side: "right" }]) subs.get("spot")!(d);
    subs.get("spot")!({ side: "below", room: { left: -1, right: 9999 } });
    expect(got).toEqual([{ side: "above", room: { left: 260, right: 52 } }, { side: "below", room: { left: 0, right: half } }]);
    off();
    expect(subs.size).toBe(0);
  });
  it("drop: trả neo; rác, thất bại, main ném lỗi hoặc chưa nối → null, không nổ", async () => {
    bridge({ ok: true, anchor: A, side: "above", room: { left: 260, right: 52 } }); expect(await orbDrop()).toEqual(A);
    bridge({ ok: true, anchor: A }); expect(await orbDrop()).toEqual(A); // Orb thường (không chat)
    for (const r of [{ ok: false, side: "below" }, { side: "below", anchor: A }, null, 5, "ok", new Error("x")]) { bridge(r); expect(await orbDrop()).toBeNull(); expect(await orbEnter(A, true)).toEqual({ ok: false }); }
    vi.stubGlobal("window", {});
    expect(await orbDrop()).toBeNull();
    expect(await orbEnter(A, true)).toEqual({ ok: false });
    expect(() => { onOrbSpot(() => undefined)(); }).not.toThrow(); // chưa có cầu nối: hủy nghe vẫn an toàn
  });
  it("chỗ mặc định trước khi main trả lời: ở dưới, đủ chỗ hai bên", () => { expect(DEFAULT_SPOT).toEqual({ side: "below", room: { left: half, right: half } }); });
});

describe("chuỗi i18n", () => {
  it("vi và en cùng khóa, không rỗng, khóa không chứa dấu chấm", () => {
    expect(Object.keys(orbNs.en).sort()).toEqual(Object.keys(orbNs.vi).sort());
    for (const lang of ["vi", "en"] as const) for (const [k, v] of Object.entries(orbNs[lang])) { expect(k).not.toContain("."); expect(v.trim().length).toBeGreaterThan(0); }
  });
  it("en khác vi (không bỏ quên bản dịch)", () => {
    for (const k of Object.keys(orbNs.vi) as Array<keyof typeof orbNs.vi>) if (k !== "name") expect(orbNs.en[k]).not.toBe(orbNs.vi[k]);
  });
  it("nhãn ghép đủ 5 mức × 4 trạng thái, không trùng lặp trong cùng ngôn ngữ", () => {
    for (const lang of ["vi", "en"] as const) {
      const l = orbLabels(lang), seen = new Set<string>();
      for (const a of ["idle", "listening", "speaking", "thinking"] as const) for (const att of [0, 1, 2, 3, 4] as const) {
        const s = orbAriaLabel(l, { assistant: a, attention: att });
        expect(s).not.toContain("undefined");
        expect(seen.has(s)).toBe(false);
        seen.add(s);
      }
    }
  });
});

describe("cổng thiết kế riêng cho Orb", () => {
  it("không màu viết cứng (hex/rgb/hsl) trong CSS/TSX/TS của Orb", () => {
    for (const { f, s } of orbSources()) {
      const code = s.replace(/\/\*[\s\S]*?\*\//g, "").replace(/(^|[^:])\/\/.*$/gm, "$1");
      expect(code, f).not.toMatch(/#[0-9a-fA-F]{3,8}\b/);
      expect(code, f).not.toMatch(/\b(?:rgb|rgba|hsl|hsla|oklch|oklab|lab|lch)\(/);
    }
  });
  it("mọi lớp CSS có tiền tố sorb- (hoặc là .iv-frame/.island/.stage được ghép với sorb-)", () => {
    const css = read(join(ORB_DIR, "orb.css")).replace(/\/\*[\s\S]*?\*\//g, "");
    for (const m of css.matchAll(/\.([a-zA-Z][\w-]*)/g)) {
      const cls = m[1]!;
      if (/^(\d)/.test(cls)) continue;
      expect(/^sorb(-|$)/.test(cls) || ["iv-frame", "island", "stage", "rm"].includes(cls), `lớp .${cls}`).toBe(true);
    }
    // các lớp của island chỉ được xuất hiện cùng một lớp sorb- trong cùng bộ chọn
    for (const m of css.matchAll(/([^{}]+)\{/g)) {
      const sel = m[1]!.trim();
      if (/@/.test(sel)) continue;
      for (const part of sel.split(",")) if (/\.(iv-frame|island|stage)\b/.test(part)) expect(part, part).toMatch(/\.sorb-/);
    }
  });
  it("không dùng CSS keyframes/animation (chuyển động do bộ hẹn giờ JS: xem model.ts về chi phí ở 144 Hz)", () => {
    const css = read(join(ORB_DIR, "orb.css")).replace(/\/\*[\s\S]*?\*\//g, "").replace(/animation:\s*none[^;]*;/g, "");
    expect(css).not.toMatch(/@keyframes/);
    expect(css).not.toMatch(/animation(-name|-duration)?\s*:/);
  });
  it("bộ hẹn giờ Orb chỉ ghi transform/opacity và dừng khi ẩn", () => {
    const tsx = read(join(ORB_DIR, "Orb.tsx"));
    const writes = Array.from(tsx.matchAll(/\.style\.([a-zA-Z]+)\s*=/g)).map((m) => m[1]);
    expect(new Set(writes)).toEqual(new Set(["transform", "opacity"]));
    expect(tsx).toContain("visibilitychange");
    expect(tsx).not.toMatch(/requestAnimationFrame/);
    expect(tsx).toMatch(/clearTimeout/);
  });
  it("chỉ animate transform/opacity: không có transition/animation trên thuộc tính bố cục", () => {
    const css = read(join(ORB_DIR, "orb.css"));
    for (const m of css.matchAll(/transition:\s*([^;]+);/g)) for (const p of m[1]!.replace(/\([^()]*(\([^()]*\))?[^()]*\)/g, "").split(",")) {
      const prop = p.trim().split(/\s+/)[0]!;
      // visibility chuyển rời rạc (0s) chỉ để ẩn hẳn khỏi cây truy cập, không phải hoạt ảnh bố cục.
      expect(["transform", "opacity", "none", "visibility"], `transition ${prop}`).toContain(prop);
    }
    // @keyframes: ghép ngoặc để lấy đúng thân (kể cả keyframes viết trên một dòng).
    for (let i = css.indexOf("@keyframes"); i >= 0; i = css.indexOf("@keyframes", i + 1)) {
      const open = css.indexOf("{", i), name = css.slice(i + 10, open).trim();
      let depth = 0, j = open;
      for (; j < css.length; j++) { if (css[j] === "{") depth++; else if (css[j] === "}" && --depth === 0) break; }
      const props = Array.from(css.slice(open + 1, j).matchAll(/([a-z-]+)\s*:/g)).map((x) => x[1]!);
      expect(props.length, name).toBeGreaterThan(0);
      for (const p of props) expect(["transform", "opacity", "animation-timing-function"], `@keyframes ${name}: ${p}`).toContain(p);
    }
  });
  it("tôn trọng giảm chuyển động và chế độ tương phản cao", () => {
    const css = read(join(ORB_DIR, "orb.css"));
    expect(css).toMatch(/prefers-reduced-motion/);
    expect(css).toMatch(/forced-colors/);
    expect(css).toMatch(/data-anim="off"/);
    expect(css).toMatch(/:focus-visible/);
  });
  it("lõi thuần không import electron/react/DOM", () => {
    for (const f of ["src/core/orb-geometry.ts", "src/core/orb-report.ts", "src/renderer/orb/model.ts", "src/renderer/orb/phase.ts"]) {
      const s = read(f);
      expect(s, f).not.toMatch(/from "electron"|from "react|document\.|window\./);
    }
    expect(read("src/main/placement/orb.ts")).not.toMatch(/from "electron"/);
  });
  it("không thêm phụ thuộc: chỉ import tương đối, react hoặc node", () => {
    for (const { f, s } of orbSources()) for (const m of s.matchAll(/from "([^"]+)"/g)) expect(m[1]!.startsWith(".") || m[1] === "react", `${f}: ${m[1]}`).toBe(true);
  });
  it("không dùng emoji", () => {
    for (const { f, s } of orbSources()) expect(s, f).not.toMatch(/[\u{1F000}-\u{1FFFF}\u{FE0F}]/u);
  });
});

describe("bấm viên trạng thái dừng đúng thứ", () => {
  const click = (control: "idle" | "working" | "paused") => {
    const invoked: string[] = []; let interrupts = 0;
    vi.stubGlobal("window", { island: { cu: { invoke: async (name: string) => { invoked.push(name); return null; }, on: () => () => undefined } } });
    const off = onInterruptRequest(() => { interrupts++; });
    try { stopFromPill(control); } finally { off(); vi.unstubAllGlobals(); }
    return { invoked, interrupts };
  };
  it("đang điều khiển máy → dừng hết; không điều khiển → chỉ ngừng câu trả lời, việc chạy nền và hàng đợi giữ nguyên", () => {
    expect(click("working")).toEqual({ invoked: ["stop-all"], interrupts: 0 });
    expect(click("paused")).toEqual({ invoked: ["stop-all"], interrupts: 0 });
    expect(click("idle")).toEqual({ invoked: [], interrupts: 1 });
  });
});
