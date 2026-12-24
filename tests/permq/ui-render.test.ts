// Dựng component bằng react-dom/server (repo không có jsdom): kiểm HTML, thuộc tính truy cập và trạng thái hiển thị.
import { createElement as h } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { DANGER_CATEGORIES } from "../../src/core/agent-types";
import type { SessionView } from "../../src/core/types";
import { LangContext } from "../../src/renderer/i18n";
import { PermCard } from "../../src/renderer/Notice";
import { makeTq } from "../../src/renderer/permq/i18n";
import { AlwaysPickerView, DangerReasonsView, GoneNote, PermMetaView } from "../../src/renderer/permq/PermParts";
import { PermQueueView } from "../../src/renderer/permq/PermQueue";
import { initialUi, onQueueKey, reduceUi, sortQueue, type QueuedPerm, type QueueUi, type UiAction } from "../../src/renderer/permq/model";

let seq = 0;
const p = (o: Partial<QueuedPerm> = {}): QueuedPerm => ({ id: ++seq, sessionId: "s1", tool: "Bash", target: "npm test", detail: "npm test", danger: false, createdAt: 1_000 + seq, ...o });
const NOW = 100_000;
const sessions = [{ id: "s1", displayName: "Dự án A" }, { id: "s2", displayName: "Dự án B" }] as unknown as SessionView[];
const noop = () => {};
const inLang = (lang: "vi" | "en", el: ReturnType<typeof h>) => renderToStaticMarkup(h(LangContext.Provider, { value: lang }, el));
const text = (html: string) => html.replace(/<[^>]+>/g, "").replace(/&quot;/g, '"').replace(/&#x27;/g, "'").replace(/&amp;/g, "&").replace(/\s+/g, " ");

const view = (perms: QueuedPerm[], ui: QueueUi = initialUi, lang: "vi" | "en" = "vi") =>
  inLang(lang, h(PermQueueView, { perms, sessions, defaults: {}, onDecide: noop, onDecideBatch: () => ({ done: [], skipped: [] }), now: NOW, ui, dispatch: noop, t: makeTq(lang) }));

describe("PermQueueView", () => {
  it("không có yêu cầu: không hiện gì", () => { expect(view([])).toBe(""); });

  it("hiện '1/3', tên phiên, nút trước/sau (trước vô hiệu ở đầu), aria-label của vùng", () => {
    const q = [p({ createdAt: 1 }), p({ createdAt: 2, sessionId: "s2" }), p({ createdAt: 3 })];
    const html = view(q);
    expect(text(html)).toContain("1/3");
    expect(html).toContain('aria-label="Yêu cầu quyền, 1 trên 3"');
    expect(html).toMatch(/aria-label="Yêu cầu trước"[^>]*disabled/);
    expect(html).not.toMatch(/aria-label="Yêu cầu sau"[^>]*disabled/);
    expect(html).toContain("Dự án A");
    expect(html).toContain('aria-live="polite"');
    expect(html).toContain("2 yêu cầu phía sau");
  });

  it("một yêu cầu: không có điều hướng, không có 'Duyệt tất cả'", () => {
    const html = view([p()]);
    expect(html).not.toContain("pq-nav");
    expect(html).not.toContain("Duyệt tất cả");
    expect(text(html)).toContain("1/1");
  });

  it("xem yêu cầu mới nhất: yêu cầu CŨ NHẤT vẫn hiện chỉ báo kèm thời gian chờ và hạn, có nút quay lại", () => {
    const q = [p({ createdAt: NOW - 125_000, expiresAt: NOW + 465_000 }), p({ createdAt: NOW - 10_000 }), p({ createdAt: NOW - 1_000 })];
    const html = view(q, { ...initialUi, selectedId: q[2]!.id });
    expect(html).toContain("pq-oldest");
    expect(text(html)).toContain("Cũ nhất đã chờ 2:05, còn 7:45");
    expect(html).toContain('aria-label="Xem yêu cầu cũ nhất"');
    // xem chính yêu cầu cũ nhất thì không cần chỉ báo
    expect(view(q)).not.toContain("pq-oldest");
  });

  it("chỉ báo cũ nhất chuyển cảnh báo khi sắp hết giờ", () => {
    const q = [p({ createdAt: NOW - 500_000, expiresAt: NOW + 30_000 }), p({ createdAt: NOW - 1_000 })];
    expect(view(q, { ...initialUi, selectedId: q[1]!.id })).toMatch(/class="pq-oldest pq-soon"/);
  });

  it("đếm ngược: còn m:ss; sắp hết giờ nhấn mạnh; hết giờ nói rõ sẽ hỏi lại ở terminal", () => {
    expect(text(view([p({ expiresAt: NOW + 400_000 })]))).toContain("Còn 6:40");
    const soon = view([p({ expiresAt: NOW + 30_000 })]);
    expect(soon).toContain("pq-soon");
    expect(text(soon)).toContain("Sắp hết giờ: còn 0:30");
    const exp = view([p({ expiresAt: NOW - 1 })]);
    expect(text(exp)).toContain("Đã hết giờ: sẽ hỏi lại ở terminal");
    expect(exp).toContain('role="status"');
    expect(view([p()])).not.toContain("pq-left"); // không có expiresAt: không bịa đồng hồ
  });

  it("'Duyệt tất cả (n)' chỉ khi ≥ 2 yêu cầu đủ điều kiện; n đếm đúng, không tính yêu cầu nguy hiểm", () => {
    const ok = [p(), p()];
    expect(text(view(ok))).toContain("Duyệt tất cả (2)");
    expect(text(view([...ok, p({ danger: true })]))).toContain("Duyệt tất cả (2)");
    expect(text(view([p(), p({ danger: true })]))).not.toContain("Duyệt tất cả");
    expect(text(view([p(), p({ danger: true })]))).not.toContain("Từ chối tất cả (1)");
  });

  it("hộp xác nhận: role alertdialog, liệt kê TỪNG yêu cầu (phiên + lệnh), Hủy là nút đầu và có autofocus, không còn nút 'Duyệt tất cả'", () => {
    const q = [p({ target: "npm test" }), p({ sessionId: "s2", target: "git status", detail: "git status" }), p({ danger: true, target: "rm -rf x", detail: "rm -rf x" })];
    const ui = reduceUi(initialUi, { type: "openDialog", mode: "allow", perms: sortQueue(q) });
    const html = view(q, ui);
    expect(html).toContain('role="alertdialog"');
    expect(html).toContain('aria-modal="true"');
    expect(text(html)).toContain("Cho phép 2 yêu cầu cùng lúc?");
    expect(text(html)).toContain("Dự án A");
    expect(text(html)).toContain("Dự án B");
    expect(text(html)).toContain("Bash: npm test");
    expect(text(html)).toContain("Bash: git status");
    expect(html.match(/pq-dlg-item/g)).toHaveLength(2);
    expect(text(html)).not.toContain("rm -rf x"); // lệnh nguy hiểm KHÔNG nằm trong danh sách duyệt hàng loạt… 
    expect(html.indexOf("pq-cancel")).toBeLessThan(html.indexOf("pq-confirm"));
    expect(html).toMatch(/pq-cancel"[^>]*autofocus|autofocus[^>]*pq-cancel/i);
    expect(html).not.toContain("pq-all");
    expect(text(html)).toContain("Cho phép 2 yêu cầu");
  });

  it("hộp xác nhận 'từ chối tất cả' dùng chữ từ chối; đang xử lý thì vô hiệu nút", () => {
    const q = [p(), p({ danger: true })];
    const ui = reduceUi(initialUi, { type: "openDialog", mode: "deny", perms: sortQueue(q) });
    expect(text(view(q, ui))).toContain("Từ chối 2 yêu cầu cùng lúc?");
    const busy = view(q, { ...ui, busy: true });
    expect(busy).toMatch(/pq-confirm"[^>]*disabled|disabled[^>]*pq-confirm/);
    expect(text(busy)).toContain("Đang xử lý…");
  });

  it("thông báo kết quả hàng loạt, có bỏ qua", () => {
    const q = [p(), p()];
    expect(text(view(q, { ...initialUi, notice: { kind: "batch", done: 2, skipped: 0 } }))).toContain("Đã xử lý 2 yêu cầu");
    const sk = view(q, { ...initialUi, notice: { kind: "batch", done: 1, skipped: 1 } });
    expect(text(sk)).toContain("Đã xử lý 1, bỏ qua 1");
    expect(sk).toContain('role="status"');
    expect(view(q, { ...initialUi, notice: { kind: "batchFail" } })).toContain('role="alert"');
  });

  it("tiếng Anh", () => {
    const q = [p({ expiresAt: NOW + 61_000 }), p()];
    const html = view(q, initialUi, "en");
    expect(text(html)).toContain("Approve all (2)");
    expect(text(html)).toContain("1:01 left");
    expect(html).toContain('aria-label="Permission requests, 1 of 2"');
  });
});

describe("phím trên hàng đợi (xử lý thuần)", () => {
  const q = sortQueue([p(), p(), p()]);
  const ev = (key: string, extra: Record<string, unknown> = {}) => { const r = { key, prevented: false, preventDefault() { r.prevented = true; }, ...extra }; return r as typeof r & { key: string; preventDefault(): void };
  };
  it("mũi tên chuyển yêu cầu và chặn hành vi mặc định", () => {
    const acts: UiAction[] = [];
    const e = ev("ArrowRight");
    expect(onQueueKey(e, q, initialUi, (a) => acts.push(a))).toBe(true);
    expect(e.prevented).toBe(true);
    expect(acts).toEqual([{ type: "nav", to: "next", perms: q }]);
  });
  it("bỏ qua khi: mở hộp xác nhận, đang gõ, có Ctrl/Alt/Meta, phím khác", () => {
    const acts: UiAction[] = [];
    const dlg = reduceUi(initialUi, { type: "openDialog", mode: "allow", perms: q });
    expect(onQueueKey(ev("ArrowRight"), q, dlg, (a) => acts.push(a))).toBe(false);
    expect(onQueueKey(ev("ArrowRight", { target: { tagName: "INPUT" } }), q, initialUi, (a) => acts.push(a))).toBe(false);
    expect(onQueueKey(ev("ArrowRight", { ctrlKey: true }), q, initialUi, (a) => acts.push(a))).toBe(false);
    expect(onQueueKey(ev("a"), q, initialUi, (a) => acts.push(a))).toBe(false);
    expect(acts).toEqual([]);
  });
});

describe("DangerReasonsView: lý do nguy hiểm từ dangerInfo.categories", () => {
  const t = makeTq("vi"), te = makeTq("en");
  it("mỗi nhóm của hợp đồng có nhãn riêng ở cả vi và en, kèm cảnh báo", () => {
    for (const c of DANGER_CATEGORIES) {
      const perm = p({ danger: true, dangerInfo: { dangerous: true, categories: [c] } });
      const vi = renderToStaticMarkup(h(DangerReasonsView, { perm, t })), en = renderToStaticMarkup(h(DangerReasonsView, { perm, t: te }));
      expect(vi, c).toContain(`data-cat="${c}"`);
      expect(text(vi)).not.toMatch(/cat_/); expect(text(en)).not.toMatch(/cat_/);
      expect(text(vi)).toContain("Lệnh nguy hiểm"); expect(text(en)).toContain("Dangerous command");
      expect(text(vi)).toContain("Không có “Luôn cho phép”");
      expect(vi).not.toEqual(en);
    }
  });
  it("nhiều nhóm: liệt kê hết; không có nhóm: nói thẳng chưa rõ nhóm; không nguy hiểm: không hiện", () => {
    const multi = renderToStaticMarkup(h(DangerReasonsView, { perm: p({ danger: true, dangerInfo: { dangerous: true, categories: ["mass-delete", "network-out"] } }), t }));
    expect(multi.match(/data-cat=/g)).toHaveLength(2);
    expect(text(renderToStaticMarkup(h(DangerReasonsView, { perm: p({ danger: true }), t })))).toContain("không rõ nhóm");
    expect(renderToStaticMarkup(h(DangerReasonsView, { perm: p(), t }))).toBe("");
  });
});

describe("PermCard (Notice.tsx)", () => {
  const card = (perm: QueuedPerm, lang: "vi" | "en" = "vi", defaults = {}) => inLang(lang, h(PermCard, { perm, defaults, onDecide: noop }));
  const danger = p({ danger: true, detail: "rm -rf build", target: "rm -rf build", dangerInfo: { dangerous: true, categories: ["mass-delete"] }, always: true });

  it("lệnh nguy hiểm: lý do + nút giữ (không có nút Cho phép một chạm, không có Luôn cho phép)", () => {
    const html = card(danger);
    expect(html).toContain('data-cat="mass-delete"');
    expect(text(html)).toContain("Xóa hàng loạt");
    expect(html).toContain("hold-fill");
    expect(html).not.toMatch(/>Cho phép</);
    expect(html).not.toContain("Luôn cho phép…");
    expect(html).toMatch(/aria-label="Giữ để cho phép\. Giữ nút hoặc giữ phím Space\/Enter/);
  });
  it("lệnh thường có 'always': nút Luôn cho phép… (aria-expanded=false); đóng thì chưa có bộ chọn", () => {
    const html = card(p({ always: true }));
    expect(html).toContain("Luôn cho phép…");
    expect(html).toContain('aria-expanded="false"');
    expect(html).not.toContain("pq-always\"");
  });
  it("không 'always' thì không có nút; thẻ bị cắt cũng không", () => {
    expect(card(p())).not.toContain("Luôn cho phép");
    expect(card(p({ always: true, truncated: true }))).not.toContain("Luôn cho phép");
  });
  it("nhãn agent và môi trường", () => {
    const html = card(p({ agent: "codex", envLabel: "WSL: Ubuntu" }));
    expect(html).toContain("Codex");
    expect(html).toContain("WSL: Ubuntu");
    expect(card(p())).not.toContain("pq-meta");
  });
  it("kế hoạch / thường: nút cũ giữ nguyên", () => {
    expect(text(card(p()))).toContain("Cho phép");
    expect(text(card(p({ tool: "ExitPlanMode", detail: "kế hoạch" })))).toContain("Duyệt kế hoạch");
    expect(text(card(p(), "en"))).toContain("Allow");
  });
});

describe("AlwaysPickerView", () => {
  const t = makeTq("vi");
  const base = { t, tool: "Bash", onToggle: noop, onChange: noop, onConfirm: noop };
  it("mở: nhóm radio phạm vi (3) + hạn (4), mặc định đánh dấu đúng, nút tạo quy tắc", () => {
    const html = renderToStaticMarkup(h(AlwaysPickerView, { ...base, open: true, choice: { scope: "command", expiry: "1h" } }));
    expect(html.match(/type="radio"/g)).toHaveLength(7);
    expect(html.match(/checked=""/g)).toHaveLength(2);
    expect(text(html)).toContain("Đúng lệnh này, trong dự án này");
    expect(text(html)).toContain("Mọi lệnh Bash trong dự án này");
    expect(text(html)).toContain("Vĩnh viễn (nhắc xem lại sau 30 ngày)");
    expect(text(html)).toContain("Tạo quy tắc và cho phép");
    expect(html).not.toContain("pq-broad");
    expect(html).toContain('role="group"');
  });
  it("phạm vi rộng hoặc vĩnh viễn: có cảnh báo", () => {
    expect(renderToStaticMarkup(h(AlwaysPickerView, { ...base, open: true, choice: { scope: "tool-dir", expiry: "session" } }))).toContain("pq-broad");
    expect(renderToStaticMarkup(h(AlwaysPickerView, { ...base, open: true, choice: { scope: "command", expiry: "forever" } }))).toContain("pq-broad");
  });
  it("đóng: chỉ có nút, aria-expanded=false", () => {
    const html = renderToStaticMarkup(h(AlwaysPickerView, { ...base, open: false, choice: { scope: "command", expiry: "1h" } }));
    expect(html).toContain('aria-expanded="false"');
    expect(html).not.toContain("radio");
  });
});

describe("các phần nhỏ", () => {
  it("GoneNote nói đã trả lời ở nơi khác (role=status); lỗi gửi dùng chuỗi riêng", () => {
    expect(text(renderToStaticMarkup(h(GoneNote, { t: makeTq("vi") })))).toContain("đã được trả lời ở nơi khác");
    expect(renderToStaticMarkup(h(GoneNote, { t: makeTq("vi") }))).toContain('role="status"');
    expect(text(renderToStaticMarkup(h(GoneNote, { t: makeTq("en"), kind: "fail" })))).toContain("Could not send");
  });
  it("PermMetaView: agent lạ hiện nguyên id; không agent/env thì rỗng", () => {
    expect(renderToStaticMarkup(h(PermMetaView, { perm: p({ agent: "aider" }), t: makeTq("vi") }))).toContain("Aider");
    expect(renderToStaticMarkup(h(PermMetaView, { perm: p(), t: makeTq("vi") }))).toBe("");
  });
});

describe("AgentNotice: tiêu đề đi theo yêu cầu đầu hàng đợi", () => {
  it("phiên vừa có động tĩnh khác với phiên của yêu cầu cũ nhất: tiêu đề vẫn là phiên của yêu cầu đầu hàng đợi", async () => {
    const { AgentNotice } = await import("../../src/renderer/Notice");
    const sA = { id: "s1", displayName: "Dự án A", state: "waiting", source: "claude", startedAt: 0, lastEventAt: 0 } as unknown as SessionView;
    const sB = { id: "s2", displayName: "Dự án B", state: "waiting", source: "claude", startedAt: 0, lastEventAt: 0 } as unknown as SessionView;
    const q = [p({ sessionId: "s1", createdAt: 1, target: "npm test" }), p({ sessionId: "s2", createdAt: 2, target: "git status" })];
    const html = inLang("vi", h(AgentNotice, { session: sB, now: NOW, perms: q, onOpen: noop, sessions: [sA, sB], defaults: {} }));
    const title = /<div class="title">([^<]*)/.exec(html)?.[1] ?? "";
    expect(title).toContain("Dự án A");
    expect(title).not.toContain("Dự án B");
    expect(html).toContain("Bash: npm test");
  });
});

describe("AG-04 / AG-05: chỗ báo còn yêu cầu đang chờ", () => {
  const s = (id: string, name: string, o: Partial<SessionView> = {}) => ({ id, displayName: name, state: "waiting", source: "claude", startedAt: 0, lastEventAt: 0, ...o }) as unknown as SessionView;
  it("chip quyền: nói phiên và công cụ của yêu cầu cũ nhất, số còn lại; không có nút quyết định", async () => {
    const { PermChip } = await import("../../src/renderer/PermBanner");
    const q = [p({ sessionId: "s2", createdAt: 2, tool: "Edit" }), p({ sessionId: "s1", createdAt: 1 })];
    const html = inLang("vi", h(PermChip, { perms: q, sessions: [s("s1", "api"), s("s2", "web")], onView: noop }));
    expect(text(html)).toContain("api xin quyền Bash");
    expect(text(html)).toContain("+1");
    expect(html.match(/<button/g)).toHaveLength(1);
  });
  it("thẻ thông báo: +N đếm phiên KHÁC đang chờ mà chưa có thẻ (không tính phiên ẩn/đang chạy)", async () => {
    const { AgentNotice } = await import("../../src/renderer/Notice");
    const sessions = [s("s1", "web"), s("s2", "api"), s("s3", "docs"), s("s4", "cũ", { hidden: true }), s("s5", "chạy", { state: "working" })];
    const html = inLang("vi", h(AgentNotice, { session: sessions[0]!, now: NOW, perms: [], onOpen: noop, sessions, defaults: {} }));
    expect(/class="notice-count"[^>]*>\+(\d+)</.exec(html)?.[1]).toBe("2");
  });
});
