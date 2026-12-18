import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it, vi } from "vitest";
import { hotkeyList } from "../../src/core/trouble-facts";
import { CODE_LEVELS, GOTO_PAGES, MAIN_FIXES, TROUBLE_IDS, isGotoFix, isMainFix, isTroubleId, makeResult, parseResult, type CheckResult, type Finding, type TroubleId } from "../../src/core/trouble-model";
import { CORE, NAMESPACES } from "../../src/renderer/i18n";
import { GROUP_OF_PAGE, PAGE_ORDER, PAGE_KEYWORDS } from "../../src/renderer/settings-model";
import { TroubleView, createTroubleApi, makeTroubleTp, troubleDict, type CheckState, type TroubleViewProps } from "../../src/renderer/trouble";
import { findingHow, findingText, formatTime, paramsFor, runSequential, sortFindings, summarize } from "../../src/renderer/trouble/model";

const ROOT = resolve(__dirname, "..", "..");
const read = (f: string) => readFileSync(resolve(ROOT, f), "utf8");
const vi_ = troubleDict.vi as Record<string, string>, en_ = troubleDict.en as Record<string, string>;
const vars = (s: string) => [...s.matchAll(/\{(\w+)\}/g)].map((m) => m[1]).sort().join(",");

describe("i18n tự chứa", () => {
  it("vi và en cùng khóa, không rỗng, cùng biến {…}", () => {
    expect(Object.keys(en_).sort()).toEqual(Object.keys(vi_).sort());
    for (const k of Object.keys(vi_)) {
      expect(vi_[k]!.trim(), k).not.toBe(""); expect(en_[k]!.trim(), k).not.toBe("");
      expect(vars(en_[k]!), k).toBe(vars(vi_[k]!));
      expect(vi_[k], k).not.toMatch(/[\u{1F000}-\u{1FFFF}\uFE0F]/u);
    }
  });
  it("mọi mã phát hiện có f_<mã>; mã warn/bad có thêm x_<mã> (cách sửa) ở cả hai ngôn ngữ", () => {
    for (const id of TROUBLE_IDS) {
      expect(vi_[`c_${id}`], id).toBeTruthy(); expect(vi_[`cd_${id}`], id).toBeTruthy();
      for (const [code, level] of Object.entries(CODE_LEVELS[id])) {
        expect(vi_, `${id}/${code}`).toHaveProperty(`f_${code}`);
        if (level === "warn" || level === "bad") { expect(vi_, `${id}/${code} cần cách sửa`).toHaveProperty(`x_${code}`); expect(en_, `${id}/${code}`).toHaveProperty(`x_${code}`); }
      }
    }
    expect(vi_).toHaveProperty("f_nothing");
  });
  it("có nhãn cho mọi hành động sửa, mọi khóa phím tắt, mọi trạng thái nguồn và mức", () => {
    for (const a of [...MAIN_FIXES, ...Object.keys(GOTO_PAGES)]) expect(vi_, a).toHaveProperty(`fix_${a}`);
    for (const l of hotkeyList({}, () => true).map((x) => x.key)) expect(vi_, l).toHaveProperty(`key_${l}`);
    for (const s of ["failing", "needs-auth", "degraded"]) expect(vi_).toHaveProperty(`s_${s}`);
    for (const l of ["ok", "info", "warn", "bad"]) expect(vi_).toHaveProperty(`lvl_${l}`);
  });
  it("tham số mọi câu f_/x_ có thật trong Finding.params (không chừa {biến} trơ trọi khi hiện)", () => {
    // các biến mà evaluator cấp (xem trouble-eval.ts); thêm biến mới phải thêm ở đây
    const provided = new Set(["error", "port", "name", "kb", "min", "live", "id", "now", "expected", "actual", "w", "h", "scale", "primary", "n", "list", "label", "status", "key", "acc", "a", "b", "exe"]);
    for (const k of Object.keys(vi_)) if (/^[fx]_/.test(k)) for (const v of vars(vi_[k]!).split(",").filter(Boolean)) expect(provided.has(v), `${k} dùng {${v}}`).toBe(true);
  });
  it("đã đăng ký namespace `trouble` (t('trouble.page')) và trang nằm trong nhóm Nâng cao sau Sức khỏe", () => {
    expect(Object.keys(NAMESPACES)).toContain("trouble");
    expect(NAMESPACES.trouble).toBe(troubleDict);
    expect(CORE.vi).toBeDefined();
    expect(GROUP_OF_PAGE.trouble).toBe("advanced");
    expect(PAGE_ORDER.indexOf("trouble")).toBe(PAGE_ORDER.indexOf("health") + 1);
    expect(PAGE_KEYWORDS.trouble!.length).toBeGreaterThan(5);
    expect(read("src/renderer/settings-tabs/index.ts")).toMatch(/import \{ tab as trouble \} from "\.\/trouble";/);
    expect(read("src/renderer/settings-tabs/index.ts")).toMatch(/health, trouble\]/);
  });
});

describe("model", () => {
  const F = (code: string, level: Finding["level"], extra: Partial<Finding> = {}): Finding => ({ code, level, ...extra });
  it("parseResult: nhận kết quả đúng dạng; loại dữ liệu lạ, cắt độ dài, giữ hành động hợp lệ", () => {
    const r = parseResult({ id: "hooks", at: 5, ms: 3, level: "ok", findings: [
      { code: "hookOk", level: "ok", params: { name: "x".repeat(500), n: 3, bad: { a: 1 }, nan: Number.NaN }, fix: ["goto-agents", "rm -rf", "open-win-display", "goto-health"] },
      { code: "sai ma!", level: "ok" }, { code: "x", level: "tuyệt" }, "rác",
    ] });
    expect(r).toMatchObject({ id: "hooks", level: "ok", at: 5, ms: 3 });
    expect(r!.findings).toHaveLength(1);
    expect(r!.findings[0]!.params).toEqual({ name: "x".repeat(120), n: 3 });
    expect(r!.findings[0]!.fix).toEqual(["goto-agents", "open-win-display"]);
    expect(parseResult(null)).toBeNull();
    expect(parseResult({ id: "lạ", findings: [] })).toBeNull();
    expect(parseResult({ id: "hooks", findings: [] })).toBeNull();
    expect(parseResult({ id: "hooks", findings: [{ code: "ok1", level: "bad" }] })!.level).toBe("bad");
  });
  it("isTroubleId / isMainFix / isGotoFix chỉ nhận giá trị trong danh sách đóng", () => {
    expect(TROUBLE_IDS.every(isTroubleId)).toBe(true);
    expect(isTroubleId("__proto__")).toBe(false); expect(isTroubleId(3)).toBe(false);
    expect(MAIN_FIXES.every(isMainFix)).toBe(true); expect(isMainFix("goto-agents")).toBe(false);
    expect(isGotoFix("goto-agents")).toBe(true); expect(isGotoFix("toString")).toBe(false); expect(isGotoFix("open-win-display")).toBe(false);
    for (const h of Object.values(GOTO_PAGES)) expect(h).toMatch(/^#[a-z]+$/); // đúng định dạng kênh app:settings
  });
  it("makeResult: không phát hiện → dòng ok 'nothing'; mức = tệ nhất", () => {
    expect(makeResult("hooks", [], 1, 2).findings).toEqual([{ code: "nothing", level: "ok" }]);
    expect(makeResult("hooks", [F("a", "info"), F("b", "bad"), F("c", "warn")], 1, 2).level).toBe("bad");
  });
  it("sortFindings: tệ nhất trước, cùng mức giữ thứ tự gốc", () => {
    expect(sortFindings([F("a", "ok"), F("b", "warn"), F("c", "bad"), F("d", "warn"), F("e", "info")]).map((f) => f.code)).toEqual(["c", "b", "d", "e", "a"]);
  });
  it("summarize đếm mục đã chạy, số bad và warn", () => {
    const r = (id: TroubleId, fs: Finding[]): CheckResult => makeResult(id, fs, 1, 1);
    expect(summarize([r("hooks", [F("a", "bad"), F("b", "warn"), F("c", "ok")]), undefined, r("display", [F("d", "warn")])])).toEqual({ checked: 2, bad: 1, warn: 2 });
    expect(summarize([])).toEqual({ checked: 0, bad: 0, warn: 0 });
  });
  it("paramsFor/findingText/findingHow: dịch tên phím, trạng thái nguồn và '?'", () => {
    const t = makeTroubleTp(true), te = makeTroubleTp(false);
    const dup = F("duplicate", "bad", { params: { a: "hotkey", b: "assistantHotkey", acc: "Ctrl+K" } });
    expect(findingText(dup, t)).toBe("“Bung / thu island” và “Mở trợ lý” dùng cùng tổ hợp Ctrl+K: chỉ một trong hai hoạt động.");
    expect(findingText(dup, te)).toContain("“Toggle island” and “Open assistant”");
    expect(findingText(F("sourceBad", "warn", { params: { label: "Zalo", status: "needs-auth" } }), t)).toBe("Nguồn hộp thư “Zalo” đang cần đăng nhập lại.");
    expect(paramsFor(F("yielding", "info", { params: { exe: "?" } }), t)).toEqual({ exe: "ứng dụng không rõ" });
    expect(findingHow(F("hookOk", "ok"), t)).toBe(""); // ok không có cách sửa
    expect(findingHow(F("hookMissing", "warn", { params: { name: "Codex" } }), t)).toContain("Cài");
  });
  it("mã lạ: hiện chính khóa chứ không sập; không có {biến} thừa trong câu thật", () => {
    expect(findingText(F("khongCo", "info"), makeTroubleTp(true))).toBe("f_khongCo");
    for (const id of TROUBLE_IDS) for (const code of Object.keys(CODE_LEVELS[id])) {
      const params: Record<string, string | number> = { error: "e", port: 1, name: "N", kb: 1, min: 1, live: 1, id: 1, now: "n", expected: "a", actual: "b", w: 1, h: 1, scale: 100, primary: 1, n: 1, list: "l", label: "L", status: "failing", key: "hotkey", acc: "A", a: "hotkey", b: "hotkey", exe: "x" };
      for (const vi of [true, false]) { const s = findingText(F(code, "info", { params }), makeTroubleTp(vi)); expect(s, `${code} ${vi}`).not.toMatch(/\{\w+\}/); }
    }
  });
  it("formatTime theo vùng, không ném lỗi với giá trị lạ", () => {
    expect(formatTime(Date.UTC(2026, 11, 18, 3, 4, 5), true)).toMatch(/\d/);
    expect(() => formatTime(Number.NaN, false)).not.toThrow();
  });
  it("runSequential chạy tuần tự, không chồng; lỗi một mục không chặn các mục sau; dừng khi trang đóng", async () => {
    let running = 0, maxRunning = 0;
    const seen: string[] = [];
    const run = async (id: TroubleId) => { running++; maxRunning = Math.max(maxRunning, running); await Promise.resolve(); seen.push(id); running--; if (id === "hooks") throw new Error("x"); };
    expect(await runSequential(TROUBLE_IDS, run)).toBe(TROUBLE_IDS.length);
    expect(maxRunning).toBe(1);
    expect(seen).toEqual([...TROUBLE_IDS]);
    let alive = true; const seen2: string[] = [];
    await runSequential(TROUBLE_IDS, async (id) => { seen2.push(id); alive = false; }, () => alive);
    expect(seen2).toEqual(["notifications"]);
  });
});

describe("api", () => {
  const ok = { id: "hotkeys", at: 1, ms: 1, level: "ok", findings: [{ code: "registeredOk", level: "ok", params: { n: 2 } }] };
  it("run: gọi kênh run với id và kiểm lại dạng; kết quả của mục khác/dạng lạ → lỗi", async () => {
    const invoke = vi.fn(async () => ok);
    await expect(createTroubleApi(invoke).run("hotkeys")).resolves.toMatchObject({ id: "hotkeys" });
    expect(invoke).toHaveBeenCalledWith("run", "hotkeys");
    await expect(createTroubleApi(async () => ok).run("hooks")).rejects.toThrow();
    await expect(createTroubleApi(async () => null).run("hotkeys")).rejects.toThrow();
    await expect(createTroubleApi(async () => { throw new Error("bridge"); }).run("hotkeys")).rejects.toThrow();
  });
  it("fix: hành động main qua kênh fix; goto-* chuyển trang bằng app:settings; lỗi → false", async () => {
    const invoke = vi.fn(async () => ({ ok: true })), go = vi.fn(async () => undefined);
    const api = createTroubleApi(invoke, go);
    expect(await api.fix("replace-island")).toBe(true);
    expect(invoke).toHaveBeenCalledWith("fix", "replace-island");
    expect(await api.fix("goto-hotkeys")).toBe(true);
    expect(go).toHaveBeenCalledWith("#hotkeys");
    expect(invoke).toHaveBeenCalledTimes(1);
    expect(await createTroubleApi(async () => ({ ok: false })).fix("open-win-display")).toBe(false);
    expect(await createTroubleApi(async () => { throw new Error("x"); }, async () => { throw new Error("y"); }).fix("goto-agents")).toBe(false);
    expect(await createTroubleApi(async () => { throw new Error("x"); }).fix("open-win-display")).toBe(false);
  });
  it("thiếu cầu window.island → run reject (giao diện báo lỗi), không ném đồng bộ", async () => {
    await expect(createTroubleApi().run("hooks")).rejects.toThrow();
    expect(await createTroubleApi().fix("goto-agents")).toBe(false);
  });
});

describe("TroubleView (nội dung + a11y)", () => {
  const noop = () => undefined;
  const IDLE = Object.fromEntries(TROUBLE_IDS.map((id) => [id, { state: "idle" }])) as Record<TroubleId, CheckState>;
  const res = (id: TroubleId, fs: Finding[]): CheckState => ({ state: "done", result: makeResult(id, fs, Date.UTC(2026, 11, 18, 3, 0, 0), 42) });
  const props = (over: Partial<TroubleViewProps> = {}, vi = true): TroubleViewProps => ({ t: makeTroubleTp(vi), vi, checks: IDLE, allRunning: false, fixNote: null, onRun: noop, onRunAll: noop, onFix: noop, ...over });
  const html = (p: TroubleViewProps) => renderToStaticMarkup(createElement(TroubleView, p));

  it("ban đầu: h2, một thẻ cho mỗi mục với nút Kiểm tra tự động, chưa có kết quả", () => {
    for (const vi of [true, false]) {
      const h = html(props({}, vi)); const t = makeTroubleTp(vi);
      expect(h).toContain("<h2"); expect(h).toContain(t("title"));
      for (const id of TROUBLE_IDS) { expect(h).toContain(t(`c_${id}`)); expect(h).toContain(`data-check="${id}"`); }
      expect((h.match(new RegExp(`>${t("run")}<`, "g")) ?? []).length).toBe(TROUBLE_IDS.length);
      expect(h).toContain(t("runAll")); expect(h).toContain(t("never"));
      expect(h).not.toContain('role="alert"'); expect(h).not.toContain("tb-list");
    }
  });
  it("kết quả: chip mức + câu + cách sửa + nút sửa; mục có kết quả đổi nút thành Kiểm tra lại; vùng status polite", () => {
    const checks = { ...IDLE, hotkeys: res("hotkeys", [
      { code: "taken", level: "bad", params: { key: "hotkey", acc: "Ctrl+Alt+K" }, fix: ["goto-hotkeys"] },
      { code: "registeredOk", level: "ok", params: { n: 3 } },
    ]) };
    const h = html(props({ checks }));
    expect(h).toContain("Ctrl+Alt+K"); expect(h).toContain("Bung / thu island"); expect(h).toContain("tb-item-bad");
    expect(h).toContain("Cách sửa:"); expect(h).toContain("Mở trang Phím tắt");
    expect(h).toContain("Kiểm tra lại"); expect(h).toContain('aria-live="polite"');
    expect(h).toContain("42 ms"); expect(h.indexOf("tb-item-bad")).toBeLessThan(h.indexOf("tb-item-ok"));
  });
  it("đang chạy: nút bận (aria-busy) và các nút khác khóa khi chạy tất cả", () => {
    const h = html(props({ checks: { ...IDLE, hooks: { state: "running" } }, allRunning: true }));
    expect(h).toContain('aria-busy="true"'); expect(h).toContain("disabled");
    expect(h).toContain("Đang kiểm tra…");
  });
  it("lỗi chạy: báo role=alert kèm hướng dẫn thử lại", () => {
    const h = html(props({ checks: { ...IDLE, display: { state: "error" } } }));
    expect(h).toContain('role="alert"'); expect(h).toContain("Không chạy được lần kiểm tra này");
  });
  it("chạy xong cả năm mục: banner tóm tắt (danger khi có bad, info khi sạch)", () => {
    const clean = Object.fromEntries(TROUBLE_IDS.map((id) => [id, res(id, [{ code: "nothing", level: "ok" }])])) as Record<TroubleId, CheckState>;
    const hClean = html(props({ checks: clean }));
    expect(hClean).toContain("ai-banner-info"); expect(hClean).toContain("không thấy vấn đề nào");
    const bad = { ...clean, hotkeys: res("hotkeys", [{ code: "duplicate", level: "bad", params: { a: "hotkey", b: "liveHotkey", acc: "X" } }]) };
    const hBad = html(props({ checks: bad }));
    expect(hBad).toContain("ai-banner-danger"); expect(hBad).toContain("1 vấn đề");
    expect(html(props({ checks: { ...clean, hooks: IDLE.hooks } }))).not.toContain("ai-banner");
  });
  it("ghi chú sau khi sửa: báo xong/không làm được đúng ở thẻ của mục", () => {
    const h = html(props({ fixNote: { id: "display", ok: false } }));
    expect(h).toContain("Không làm được");
    expect(html(props({ fixNote: { id: "display", ok: true } }))).toContain("Đã làm xong.");
  });
  it("mục toàn màn hình có thêm nút \"Kiểm tra sau N giây\" (chỉ khi có onRunDelayed) và hiện đếm ngược", () => {
    for (const vi of [true, false]) {
      const t = makeTroubleTp(vi);
      const h0 = html(props({}, vi));
      expect(h0).not.toContain(t("runDelayed", { s: 5 }));
      const h1 = html(props({ onRunDelayed: noop }, vi));
      expect((h1.match(new RegExp(`>${t("runDelayed", { s: 5 })}<`, "g")) ?? []).length).toBe(1);
      expect(h1).toContain(t("delayedNote", { s: 5 }));
      const h2 = html(props({ onRunDelayed: noop, countdown: 3 }, vi));
      expect(h2).toContain(t("delayedHint", { s: 3 }));
    }
  });
  it("thông báo: nói rõ kiểm tra này gửi MỘT thông báo thử", () => {
    expect(html(props())).toContain("gửi MỘT thông báo thử");
    expect(html(props({}, false))).toContain("sends ONE test notification");
  });
  it("trang không có chuỗi emoji, không hex màu trong CSS, lớp có tiền tố tb-", () => {
    const css = read("src/renderer/styles/trouble.css");
    expect(css).not.toMatch(/#[0-9a-fA-F]{3,8}\b|rgba?\(|hsla?\(/);
    expect(css).not.toMatch(/\b(animation|transition)\b/);
    expect([...css.matchAll(/^\.([a-z0-9-]+)/gm)].every((m) => m[1]!.startsWith("tb-"))).toBe(true);
    for (const f of ["TroublePage.tsx", "model.ts", "api.ts", "i18n.ts"]) expect(read(`src/renderer/trouble/${f}`)).not.toMatch(/[\u{1F000}-\u{1FFFF}\uFE0F]/u);
  });
});
