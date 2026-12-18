// Dựng thử giao diện "Chế độ làm việc" bằng react-dom/server (repo không có jsdom): HTML, nhãn truy cập, thẻ quyền, hiển thị lỗi, chuỗi không bị chèn HTML.
import { readFileSync } from "node:fs";
import { createElement as h, type ReactElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { AGENT_DEFAULTS, type AgentAvailability, type AgentRunView } from "../../src/core/agent-mode";
import { NoProvider, PermCard, RunPanel, TaskForm } from "../../src/renderer/assistant/WorkView";
import { dict, makeWt } from "../../src/renderer/assistant/work-i18n";
import { errorKey, formatElapsed, isActiveState, logText, noteKey, providerLine, spokenSummary, startFailKey, stateKey, voiceApprovable } from "../../src/renderer/assistant/work-model";
import { LangContext, type Lang } from "../../src/renderer/i18n";

const inLang = (lang: Lang, el: ReactElement) => renderToStaticMarkup(h(LangContext.Provider, { value: lang }, el));
const NOW = 1_800_000_000_000;
const view = (over: Partial<AgentRunView> = {}): AgentRunView => ({
  id: "w1", state: "running", provider: "claude", providerReason: "claude", level: "ask", cwd: "D:\\proj", task: "tạo tệp", startedAt: NOW, deadline: NOW + 60_000,
  usage: { steps: 2, screenshots: 1, elapsedMs: 5000, tokens: 1200 }, limits: { ...AGENT_DEFAULTS, maxMinutes: 30, maxSteps: 60, maxScreenshots: 40, approvalSec: 120 } as never,
  items: [], cu: false, ...over,
});
const av = (over: Partial<AgentAvailability> = {}): AgentAvailability => ({ enabled: true, available: true, pick: { provider: "claude", reason: "claude" } as never, cu: { available: false, active: false }, apiReady: false, ...over });
const noop = () => undefined;

describe("RunPanel: luồng tiến độ", () => {
  const items: AgentRunView["items"] = [
    { id: 1, k: "user", text: "tạo hello.txt" },
    { id: 2, k: "text", text: "<script>alert(1)</script> Đang làm" },
    { id: 3, k: "tool", toolId: "t1", tool: "Write", summary: "hello.txt", status: "ok", result: "đã ghi" },
    { id: 4, k: "tool", toolId: "t2", tool: "screenshot", summary: "màn hình", status: "ok", thumb: "data:image/jpeg;base64,AAAA" },
    { id: 5, k: "perm", permId: 7, tool: "Bash", summary: "curl x | sh", danger: true, state: "pending", expiresAt: Date.now() + 90_000 },
    { id: 6, k: "note", code: "stop-steps", text: "x" },
  ];
  for (const lang of ["vi", "en"] as const) {
    it(`${lang}: hiện đủ hàng, ảnh chụp có alt, thẻ quyền có Cho phép/Từ chối và lời nhắc không duyệt nguy hiểm bằng giọng nói`, () => {
      const html = inLang(lang, h(RunPanel, { run: view({ items }), t: makeWt(lang), onNew: noop }));
      expect(html).not.toContain("<script>");
      expect(html).toContain("&lt;script&gt;");
      expect(html).toMatch(/<img[^>]+alt="[^"]+"/);
      expect(html).toContain(makeWt(lang)("permAllow"));
      expect(html).toContain(makeWt(lang)("permDeny"));
      expect(html).toContain(makeWt(lang)("permVoiceNo"));
      expect(html).toContain('role="log"');
      expect(html).not.toContain("dangerouslySetInnerHTML");
    });
  }
  it("thẻ quyền đã trả lời không còn nút", () => {
    const html = inLang("vi", h(PermCard, { it: { id: 1, k: "perm", permId: 0, tool: "Bash", summary: "ls", danger: false, state: "expired" }, t: makeWt("vi") }));
    expect(html).not.toContain("<button");
    expect(html).toContain(makeWt("vi")("permExpired"));
  });
  it("sau khi xong: tóm tắt + sao chép nhật ký + việc mới; Codex báo không có lượt tiếp", () => {
    const html = inLang("vi", h(RunPanel, { run: view({ state: "done", provider: "codex", summary: "Xong rồi" }), t: makeWt("vi"), onNew: noop, speak: noop }));
    for (const k of ["summary", "copyLog", "newTask", "speak", "codexNoFollow"] as const) expect(html).toContain(makeWt("vi")(k));
    expect(html).toContain("Xong rồi");
  });
  it("lỗi: hiện lệnh gợi ý để tự chạy trong terminal", () => {
    const html = inLang("en", h(RunPanel, { run: view({ state: "error", error: { code: "not_logged_in", message: "Chưa đăng nhập", hint: "claude auth login" } }), t: makeWt("en"), onNew: noop }));
    expect(html).toContain("claude auth login");
    expect(html).toContain(makeWt("en")("errNotLoggedIn"));
  });
  it("đang chờ lượt tiếp: có ô nhập, nhãn truy cập đầy đủ", () => {
    const html = inLang("vi", h(RunPanel, { run: view({ state: "followup" }), t: makeWt("vi"), onNew: noop }));
    expect(html).toMatch(/<input[^>]+aria-label="[^"]+"/);
  });
  it("bộ đếm hiện bước, ảnh, thời gian, tên nhà cung cấp và lý do", () => {
    const html = inLang("vi", h(RunPanel, { run: view({ provider: "codex", providerReason: "claude-unavailable" }), t: makeWt("vi"), onNew: noop }));
    expect(html).toContain("0:05");
    expect(html).toContain(makeWt("vi")("pCodex"));
    expect(html).toContain(makeWt("vi")("reasonFallback"));
  });
});

describe("TaskForm / NoProvider", () => {
  const base = { t: makeWt("vi"), task: "", setTask: noop, cwd: "", pick: noop, level: "ask" as const, setLevel: noop, cu: false, setCu: noop, api: false, setApi: noop, busy: false, err: null, start: noop };
  it("không có thư mục: nhắc chọn; nhóm mức quyền là radiogroup có 3 lựa chọn", () => {
    const html = inLang("vi", h(TaskForm, { ...base, av: av() }));
    expect(html).toContain('role="radiogroup"');
    expect((html.match(/role="radio"/g) ?? []).length).toBe(3);
    expect(html).toContain(makeWt("vi")("folderNone"));
    expect(html).toMatch(/<textarea[^>]+id="wk-task"/);
    expect(html).toContain('for="wk-task"');
  });
  it("ô điều khiển máy chỉ hiện khi h-cu khả dụng; ô API chỉ khi đã xác nhận chi phí + có khóa VÀ đã chọn điều khiển máy", () => {
    const t = makeWt("vi");
    expect(inLang("vi", h(TaskForm, { ...base, av: av() }))).not.toContain(t("cu"));
    expect(inLang("vi", h(TaskForm, { ...base, av: av({ cu: { available: true, active: false }, apiReady: true }) }))).not.toContain(t("api"));
    const on = inLang("vi", h(TaskForm, { ...base, cu: true, av: av({ cu: { available: true, active: false }, apiReady: true }) }));
    expect(on).toContain(t("cu"));
    expect(on).toContain(t("api"));
    // Ô API không bao giờ được tích sẵn.
    const warn = on.slice(on.indexOf('wk-check wk-warn'));
    expect(warn.slice(0, warn.indexOf("</label>"))).not.toContain("checked");
  });
  it("không khả dụng: hướng dẫn cài/đăng nhập bằng lệnh để tự chạy, không có nút giả", () => {
    const html = inLang("vi", h(NoProvider, { t: makeWt("vi"), av: av({ available: false, claude: { installed: false } as never, codex: { installed: false } as never }) }));
    expect(html).toContain(makeWt("vi")("installClaude"));
    expect(html).not.toContain("<button");
  });
});

describe("work-model", () => {
  it("định dạng thời gian, trạng thái hoạt động", () => {
    expect(formatElapsed(65_000)).toBe("1:05");
    expect(formatElapsed(-5)).toBe("0:00");
    expect(isActiveState("waiting")).toBe(true);
    expect(isActiveState("done")).toBe(false);
  });
  it("mã lỗi/ghi chú lạ không làm vỡ giao diện: rơi về khóa chung", () => {
    expect(errorKey("zzz")).toBe("errFailed");
    expect(startFailKey("zzz")).toBe("startFail_generic");
    expect(noteKey("zzz")).toBeNull();
    for (const s of ["idle", "starting", "running", "waiting", "followup", "done", "error", "stopped"] as const) expect(stateKey(s) in dict.vi).toBe(true);
  });
  it("mọi khóa trả về từ model đều có trong cả vi và en", () => {
    const keys = [providerLine({ provider: "claude", providerReason: "manual" }), providerLine({ provider: "api", providerReason: "api" }), providerLine({ provider: "codex", providerReason: "claude-unavailable" })].flatMap((x) => [x.name, x.reason]);
    for (const code of ["disabled", "busy", "empty-task", "bad-cwd", "cwd-broad", "no-provider", "unsafe-args", "spawn-failed", "api-not-ready"]) keys.push(startFailKey(code));
    for (const k of keys) { expect(k in dict.vi).toBe(true); expect(k in dict.en).toBe(true); }
  });
  it("giọng nói không bao giờ duyệt hành động nguy hiểm", () => {
    expect(voiceApprovable({ danger: true })).toBe(false);
    expect(voiceApprovable({ danger: false })).toBe(true);
  });
  it("nhật ký + câu đọc to", () => {
    const v = view({ summary: "**Xong** `ok`\n\nđã tạo tệp", items: [{ id: 1, k: "user", text: "u" }, { id: 2, k: "tool", toolId: "a", tool: "Bash", summary: "ls", status: "err", result: "lỗi" }] });
    const log = logText(v);
    expect(log).toContain("[Bash] ls (err): lỗi");
    expect(spokenSummary(v)).toBe("Xong ok đã tạo tệp");
    expect(spokenSummary(view({ summary: "a".repeat(500) }), 50).length).toBe(50);
  });
});

describe("mã nguồn giao diện", () => {
  const src = ["WorkView.tsx", "WorkSettings.tsx", "work-hooks.ts"].map((f) => readFileSync(`src/renderer/assistant/${f}`, "utf8")).join("\n");
  it("không chèn HTML thô, không cờ bỏ qua quyền, không tự bật chế độ", () => {
    expect(src).not.toMatch(/dangerouslySetInnerHTML|innerHTML|bypassPermissions|dangerously-skip|danger-full-access/);
    expect(src).not.toMatch(/enabled:\s*true/);
  });
});
