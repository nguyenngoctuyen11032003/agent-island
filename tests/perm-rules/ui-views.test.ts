import { createElement } from "react";
import { describe, expect, it, vi } from "vitest";
import { DEFAULT_SAFE_COMMANDS } from "../../src/core/agent-types";
import { DecisionLogSection } from "../../src/renderer/perm/DecisionLogSection";
import { LogView, type LogViewProps } from "../../src/renderer/perm/LogView";
import { PermRulesSection } from "../../src/renderer/perm/PermRulesSection";
import { RulesView, type RulesViewProps } from "../../src/renderer/perm/RulesView";
import { SafeListView } from "../../src/renderer/perm/SafeListView";
import { NO_FILTER } from "../../src/renderer/perm/model";
import type { LogState } from "../../src/renderer/perm/store";
import { ConfirmButton, Num, Toggle } from "../../src/renderer/settings-ui";
import { AddCommandForm } from "../../src/renderer/perm/SafeListView";
import { byAria, byAriaStarts, buttonByText, byType, DAY, elements, fakeApi, html, mkEntry, mkRule, NOW, textOf, tp, withClass, type El } from "./ui-helpers";

const t = tp("vi");

function rulesProps(over: Partial<RulesViewProps> = {}): RulesViewProps {
  return { t, now: NOW, status: "ready", rules: [], busy: null, notice: null, onRevoke: vi.fn(), onExpiry: vi.fn(), onRemind: vi.fn(), onRetry: vi.fn(), ...over };
}
/** Nút "Thử lại" của ErrorState (design/Button là forwardRef nên tìm theo onClick + chữ). */
const retryBtn = (root: Parameters<typeof elements>[0], fn: unknown) => elements(root).find((e) => e.props?.onClick === fn && textOf(e).trim() === "Thử lại");
const click = (el: El | undefined) => { expect(el, "không thấy phần tử").toBeDefined(); (el!.props.onClick as () => void)(); };

describe("RulesView — trạng thái", () => {
  it("đang tải / lỗi (có nút thử lại) / trống", () => {
    expect(byAria(RulesView(rulesProps({ status: "loading" })), "Đang tải…")).toBeDefined(); // Skeleton (không spinner), nhãn đọc bởi trình đọc màn hình
    const err = RulesView(rulesProps({ status: "error" }));
    expect(textOf(err)).toContain("Không tải được");
    expect(withClass(err, "ai-error")[0]?.props.role).toBe("alert"); // ErrorState: nói rõ + cách sửa + Thử lại
    expect(textOf(err)).toContain("Kiểm tra Agent Island");
    const onRetry = vi.fn();
    click(retryBtn(RulesView(rulesProps({ status: "error", onRetry })), onRetry));
    expect(onRetry).toHaveBeenCalledOnce();
    expect(textOf(RulesView(rulesProps()))).toContain("Chưa có quy tắc nào");
  });
  it("thông báo: lỗi có role=alert, thành công role=status", () => {
    const e = withClass(RulesView(rulesProps({ notice: { key: "actionFail", tone: "error" } })), "perm-note")[0]!;
    expect(e.props.role).toBe("alert");
    const o = withClass(RulesView(rulesProps({ notice: { key: "revoked", tone: "ok" } })), "perm-note")[0]!;
    expect(o.props.role).toBe("status");
    expect(textOf(o)).toBe("Đã thu hồi quy tắc.");
  });
});

describe("RulesView — danh sách và thao tác", () => {
  const r1 = mkRule({ id: "r1", uses: 4, lastUsedAt: NOW - 3_600_000 });
  const r2 = mkRule({ id: "r2", scope: { kind: "command", tool: "Bash", command: "ls", match: "exact", dir: "C:\\other" }, expiry: "1h", expiresAt: NOW + 20 * 60_000, createdAt: NOW });
  it("hiện công cụ, phạm vi, thư mục, số lần dùng và hạn", () => {
    const v = RulesView(rulesProps({ rules: [r1, r2] }));
    const txt = textOf(v);
    for (const s of ["npm test", "C:\\proj\\app", "C:\\other", "Đã tự duyệt 4 lần", "Vĩnh viễn", "Còn 20 phút"]) expect(txt, s).toContain(s);
    expect(withClass(v, "perm-rule")).toHaveLength(2);
  });
  it("thu hồi: nút có aria-label mô tả quy tắc và gọi onRevoke(id)", () => {
    const onRevoke = vi.fn();
    const v = RulesView(rulesProps({ rules: [r1], onRevoke }));
    const b = byAriaStarts(v, "Thu hồi quy tắc:")[0];
    expect(b!.props["aria-label"]).toContain("npm test");
    click(b);
    expect(onRevoke).toHaveBeenCalledWith("r1");
  });
  it("đổi hạn: select có aria-label, giá trị hiện tại, và gọi onExpiry(id, giá trị)", () => {
    const onExpiry = vi.fn();
    const v = RulesView(rulesProps({ rules: [r1], onExpiry }));
    const sel = byAriaStarts(v, "Đổi hạn của quy tắc:")[0]!;
    expect(sel.type).toBe("select");
    expect(sel.props.value).toBe("forever");
    (sel.props.onChange as (e: unknown) => void)({ target: { value: "1d" } });
    expect(onExpiry).toHaveBeenCalledWith("r1", "1d");
    const opts = byType(sel, "option").map((o) => o.props.value);
    expect(opts).toEqual(["1h", "1d", "forever"]);
  });
  it("quy tắc theo phiên có thêm lựa chọn 'Phiên này'", () => {
    const v = RulesView(rulesProps({ rules: [mkRule({ id: "s", expiry: "session", sessionId: "s1" })] }));
    expect(byType(byAriaStarts(v, "Đổi hạn")[0]!, "option").map((o) => o.props.value)).toEqual(["session", "1h", "1d", "forever"]);
  });
  it("đang bận: mọi nút và select bị khóa (chống bấm đúp)", () => {
    const v = RulesView(rulesProps({ rules: [r1, r2], busy: "r1" }));
    for (const e of [...byType(v, "button"), ...byType(v, "select")]) expect(e.props.disabled, textOf(e) || e.props["aria-label"]).toBe(true);
    const busyItems = withClass(v, "perm-rule").filter((e) => e.props["aria-busy"] === true);
    expect(busyItems).toHaveLength(1);
    expect(textOf(busyItems[0])).toContain("npm test");
  });
  it("không có banner khi chưa quy tắc nào đến hạn", () => { expect(withClass(RulesView(rulesProps({ rules: [r1, r2] })), "perm-banner")).toHaveLength(0); });
});

describe("RulesView — nhắc xem lại quy tắc vĩnh viễn", () => {
  const due = mkRule({ id: "due", createdAt: NOW - 40 * DAY, remindAt: NOW - DAY });
  const fine = mkRule({ id: "fine", createdAt: NOW });
  it("banner hiện số quy tắc đến hạn, thẻ 'Cần xem lại' và quy tắc đến hạn lên đầu", () => {
    const v = RulesView(rulesProps({ rules: [fine, due] }));
    const banner = withClass(v, "perm-banner")[0]!;
    expect(banner.props.role).toBe("region");
    expect(textOf(banner)).toContain("1 quy tắc vĩnh viễn cần xem lại");
    expect(textOf(banner)).toContain("30 ngày");
    const items = withClass(v, "perm-rule");
    expect(items[0]!.props.className).toContain("perm-rule-due");
    expect(textOf(items[0])).toContain("Cần xem lại");
    expect(items[1]!.props.className).not.toContain("perm-rule-due");
  });
  it("'Giữ thêm 30 ngày' gọi onRemind; 'Thu hồi' trong banner gọi onRevoke", () => {
    const onRemind = vi.fn(), onRevoke = vi.fn();
    const banner = withClass(RulesView(rulesProps({ rules: [due], onRemind, onRevoke })), "perm-banner")[0]!;
    click(buttonByText(banner, "Giữ thêm 30 ngày"));
    expect(onRemind).toHaveBeenCalledWith("due");
    click(buttonByText(banner, "Thu hồi"));
    expect(onRevoke).toHaveBeenCalledWith("due");
  });
  it("tiếng Anh", () => {
    const v = RulesView(rulesProps({ t: tp("en"), rules: [due] }));
    expect(textOf(v)).toContain("permanent rule(s) need a review");
    expect(buttonByText(v, "Keep for 30 more days")).toBeDefined();
  });
});

describe("RulesView — render tĩnh vi + en", () => {
  it("hai ngôn ngữ ra HTML, không còn khóa thô, có nhãn truy cập", () => {
    for (const lang of ["vi", "en"] as const) {
      const s = html(createElement(PermRulesSection, { api: fakeApi(), safeList: { enabled: false, commands: [] }, onSafeList: vi.fn() }), lang);
      expect(s).toContain("perm-body");
      expect(s).toContain(lang === "vi" ? "Đang tải" : "Loading");
      expect(s).not.toMatch(/\b(rulesTitle|safeToggle|loadError)\b/);
    }
  });
});

// ---------------------------------------------------------------- danh sách an toàn

describe("SafeListView", () => {
  const view = (value = { enabled: false, commands: [] as string[] }, onChange = vi.fn()) => ({ onChange, v: SafeListView({ t, value, onChange }) });
  it("công tắc MẶC ĐỊNH TẮT; bật gọi onChange({enabled:true})", () => {
    const { v, onChange } = view();
    const tg = elements(v).find((e) => e.type === Toggle)!;
    expect(tg.props.on).toBe(false);
    (tg.props.onChange as (b: boolean) => void)(true);
    expect(onChange).toHaveBeenCalledWith({ enabled: true, commands: [] });
  });
  it("danh sách trống → hiện ĐỦ danh sách mặc định, không có nút bỏ từng mục", () => {
    const { v } = view();
    const codes = byType(v, "code").map((c) => textOf(c));
    expect(codes).toEqual([...DEFAULT_SAFE_COMMANDS]);
    expect(codes.length).toBeGreaterThan(5);
    expect(withClass(v, "perm-chip-x")).toHaveLength(0);
    expect(textOf(v)).toContain("danh sách mặc định");
  });
  it("'Tùy chỉnh danh sách' sao chép mặc định vào commands của người dùng", () => {
    const { v, onChange } = view();
    click(buttonByText(v, "Tùy chỉnh danh sách"));
    expect(onChange).toHaveBeenCalledWith({ enabled: false, commands: [...DEFAULT_SAFE_COMMANDS] });
  });
  it("danh sách của người dùng: bỏ từng mục, dùng lại mặc định, có ô thêm", () => {
    const { v, onChange } = view({ enabled: true, commands: ["git status", "pwd"] });
    expect(byType(v, "code").map(textOf)).toEqual(["git status", "pwd"]);
    click(byAria(v, "Bỏ lệnh git status khỏi danh sách"));
    expect(onChange).toHaveBeenLastCalledWith({ enabled: true, commands: ["pwd"] });
    click(buttonByText(v, "Dùng lại danh sách mặc định"));
    expect(onChange).toHaveBeenLastCalledWith({ enabled: true, commands: [] });
    const form = elements(v).find((e) => e.type === AddCommandForm)!;
    expect(form.props.existing).toEqual(["git status", "pwd"]);
    (form.props.onAdd as (c: string) => void)("ls");
    expect(onChange).toHaveBeenLastCalledWith({ enabled: true, commands: ["git status", "pwd", "ls"] });
  });
  it("nút bỏ mục là nút thật, có aria-label và title", () => {
    const { v } = view({ enabled: false, commands: ["pwd"] });
    const x = withClass(v, "perm-chip-x")[0]!;
    expect(x.type).toBe("button");
    expect(x.props.title).toBe("Bỏ");
  });
  it("render tĩnh: ô thêm có nhãn, danh sách có aria-labelledby", () => {
    const s = html(SafeListView({ t, value: { enabled: false, commands: ["pwd"] }, onChange: vi.fn() }) as never);
    expect(s).toContain('aria-label="Thêm lệnh an toàn"');
    expect(s).toContain('aria-labelledby="perm-safe-h"');
    expect(s).toContain('role="switch"');
    expect(s).toContain('aria-checked="false"');
  });
});

// ---------------------------------------------------------------- nhật ký

function logProps(over: Partial<LogState> = {}, extra: Partial<LogViewProps> = {}): LogViewProps {
  const state: LogState = { status: "ready", entries: [], filter: NO_FILTER, hasMore: false, busy: false, notice: null, ...over };
  return { t, lang: "vi", state, settings: { enabled: true, keepDays: 30 }, onSettings: vi.fn(), onFilter: vi.fn(), onMore: vi.fn(), onExport: vi.fn(), onClear: vi.fn(), onRetry: vi.fn(), ...extra };
}

describe("LogView", () => {
  it("trạng thái: tải / lỗi / trống", () => {
    expect(byAria(LogView(logProps({ status: "loading" })), "Đang tải…")).toBeDefined();
    expect(textOf(LogView(logProps({ status: "error" })))).toContain("Không tải được");
    expect(textOf(LogView(logProps()))).toContain("Chưa có quyết định nào");
    const onRetry = vi.fn();
    click(retryBtn(LogView(logProps({ status: "error" }, { onRetry })), onRetry));
    expect(onRetry).toHaveBeenCalled();
  });
  it("bảng: tiêu đề cột có scope, mỗi mục một dòng, kết quả hiện bằng chữ", () => {
    const entries = [
      mkEntry({ id: "1", result: "allow" }),
      mkEntry({ id: "2", result: "deny", command: "rm -rf build", danger: ["mass-delete"], by: "phone" }),
      mkEntry({ id: "3", result: "auto-rule", by: "rule", ruleId: "r1" }),
    ];
    const v = LogView(logProps({ entries }));
    const ths = byType(v, "th");
    expect(ths).toHaveLength(6);
    for (const th of ths) expect(th.props.scope).toBe("col");
    expect(withClass(v, "perm-row")).toHaveLength(3);
    const txt = textOf(v);
    for (const s of ["Cho phép", "Từ chối", "Tự duyệt (quy tắc)", "Điện thoại", "Quy tắc", "Nguy hiểm: Xóa hàng loạt", "rm -rf build"]) expect(txt, s).toContain(s);
    expect(withClass(v, "perm-table-wrap")[0]!.props.tabIndex).toBe(0);
    expect(withClass(v, "perm-res-bad")).toHaveLength(1);
    expect(withClass(v, "perm-res-auto")).toHaveLength(1);
    expect(withClass(v, "perm-res-ok")).toHaveLength(1);
  });
  it("lệnh được hiển thị dạng văn bản (không chèn HTML)", () => {
    const s = html(LogView(logProps({ entries: [mkEntry({ id: "x", command: "echo <img src=x onerror=alert(1)>" })] })) as never);
    expect(s).not.toContain("<img");
    expect(s).toContain("&lt;img");
  });
  it("lọc theo kết quả và agent giữ giá trị còn lại", () => {
    const onFilter = vi.fn();
    const v = LogView(logProps({}, { onFilter }));
    const res = byAria(v, "Kết quả")!;
    expect(byType(res, "option").map((o) => o.props.value)).toEqual(["all", "allow", "deny", "terminal", "closed", "auto-rule", "auto-safe", "expired", "released"]);
    (res.props.onChange as (e: unknown) => void)({ target: { value: "deny" } });
    expect(onFilter).toHaveBeenLastCalledWith({ result: "deny", agent: "all" });
    const ag = byAria(v, "Agent")!;
    (ag.props.onChange as (e: unknown) => void)({ target: { value: "codex" } });
    expect(onFilter).toHaveBeenLastCalledWith({ result: "all", agent: "codex" });
  });
  it("xuất JSON và 'Xem thêm' gọi đúng hàm; 'Xem thêm' chỉ khi còn trang", () => {
    const onExport = vi.fn(), onMore = vi.fn();
    const v = LogView(logProps({ entries: [mkEntry({ id: "1" })], hasMore: true }, { onExport, onMore }));
    click(buttonByText(v, "Xuất JSON"));
    click(buttonByText(v, "Xem thêm"));
    expect(onExport).toHaveBeenCalledOnce();
    expect(onMore).toHaveBeenCalledOnce();
    expect(buttonByText(LogView(logProps({ entries: [mkEntry({ id: "1" })] })), "Xem thêm")).toBeUndefined();
    expect(textOf(withClass(v, "perm-count")[0])).toBe("1+ mục");
  });
  it("xóa nhật ký dùng ConfirmButton (bấm hai lần) và nối onClear", () => {
    const onClear = vi.fn();
    const v = LogView(logProps({}, { onClear }));
    const cb = elements(v).find((e) => e.type === ConfirmButton)!;
    expect(cb.props.label).toBe("Xóa nhật ký");
    expect(cb.props.confirm).toBe("Bấm lần nữa để xóa hết");
    (cb.props.onConfirm as () => void)();
    expect(onClear).toHaveBeenCalledOnce();
  });
  it("đang bận khóa xuất/xóa", () => {
    const v = LogView(logProps({ busy: true, entries: [mkEntry({ id: "1" })], hasMore: true }));
    expect(buttonByText(v, "Xuất JSON")!.props.disabled).toBe(true);
    expect(buttonByText(v, "Xem thêm")!.props.disabled).toBe(true);
    expect(elements(v).find((e) => e.type === ConfirmButton)!.props.disabled).toBe(true);
  });
  it("cài đặt: bật/tắt ghi nhật ký và số ngày giữ", () => {
    const onSettings = vi.fn();
    const v = LogView(logProps({}, { onSettings }));
    (elements(v).find((e) => e.type === Toggle)!.props.onChange as (b: boolean) => void)(false);
    expect(onSettings).toHaveBeenLastCalledWith({ enabled: false, keepDays: 30 });
    const num = elements(v).find((e) => e.type === Num)!;
    expect(num.props.min).toBe(1);
    expect(num.props.max).toBe(365);
    (num.props.set as (n: number) => void)(7);
    expect(onSettings).toHaveBeenLastCalledWith({ enabled: true, keepDays: 7 });
  });
  it("thông báo xuất hiện trong vùng nhật ký", () => {
    const v = LogView(logProps({ notice: { key: "logExported", vars: { n: 2, path: "C:\\x\\log.json" }, tone: "ok" } }));
    expect(textOf(v)).toContain("Đã xuất 2 mục: C:\\x\\log.json");
  });
  it("render tĩnh vi + en", () => {
    for (const lang of ["vi", "en"] as const) {
      const s = html(createElement(DecisionLogSection, { api: fakeApi(), settings: { enabled: true, keepDays: 30 }, onSettings: vi.fn() }), lang);
      expect(s).toContain(lang === "vi" ? "Nhật ký quyết định" : "Decision log");
      expect(s).toContain('aria-label="' + (lang === "vi" ? "Kết quả" : "Result") + '"');
      expect(s).not.toMatch(/\b(logTitle|filterResult)\b/);
    }
    const full = html(LogView(logProps({ entries: [mkEntry({ id: "1" })] }, { t: tp("en"), lang: "en" })) as never, "en");
    expect(full).toContain("<caption");
    expect(full).toContain('scope="col"');
  });
});

describe("AddCommandForm (render tĩnh)", () => {
  it("nút Thêm bị khóa khi ô trống; ô nhập có nhãn", () => {
    const s = html(createElement(AddCommandForm, { t, existing: [], onAdd: vi.fn() }));
    expect(s).toContain('aria-label="Thêm lệnh an toàn"');
    expect(s).toMatch(/<button[^>]*disabled[^>]*>Thêm<\/button>/);
  });
});
