import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { beforeEach, describe, expect, it } from "vitest";
import type { CliSetupEvent, ProviderStatus } from "../../src/core/provider-types";
import { t as tr } from "../../src/renderer/i18n";
import { ProviderSetup, pushSetupEvent, resetProviderSetup, stepText } from "../../src/renderer/settings-tabs/provider-setup";

const st = (o: Partial<ProviderStatus> = {}): ProviderStatus => ({ id: "claude", installed: true, loggedIn: true, ...o });
const html = (id: "claude" | "codex", p: ProviderStatus | undefined, hasCustomPath = false, L: "vi" | "en" = "vi") => renderToStaticMarkup(createElement(ProviderSetup, { id, p, hasCustomPath, L }));
const ev = (o: Partial<CliSetupEvent>): CliSetupEvent => ({ id: "claude", phase: "login", state: "running", ...o });

beforeEach(() => resetProviderSetup());

describe("ProviderSetup (Cài đặt › Trợ lý AI)", () => {
  it("chưa có CLI → nút Cài đặt và đăng nhập + ghi chú dung lượng; có đường dẫn riêng thì không đề nghị tải", () => {
    const h = html("claude", st({ installed: false, loggedIn: false }));
    expect(h).toContain("Cài đặt và đăng nhập");
    expect(h).toContain("330 MB");
    expect(html("codex", st({ id: "codex", installed: false, loggedIn: false }))).toContain("170 MB");
    expect(html("claude", st({ installed: false, loggedIn: false }), true)).not.toContain("Cài đặt và đăng nhập");
  });
  it("đã cài, chưa đăng nhập → nút Đăng nhập; Codex có thêm 'Dùng mã thiết bị', Claude thì không", () => {
    expect(html("claude", st({ loggedIn: false }))).toContain("Đăng nhập");
    expect(html("claude", st({ loggedIn: false }))).not.toContain("mã thiết bị");
    expect(html("codex", st({ id: "codex", loggedIn: false }))).toContain("mã thiết bị");
  });
  it("đã đăng nhập → chỉ có Đăng xuất; bản do ứng dụng cài có nhãn", () => {
    const h = html("claude", st({ managed: true }));
    expect(h).toContain("Đăng xuất");
    expect(h).toContain("Do ứng dụng cài");
    expect(h).not.toContain("Đăng nhập</button>");
  });
  it("đang tải → thanh tiến trình + nút Hủy; không còn nút cài", () => {
    pushSetupEvent(ev({ phase: "install", step: "download", bytes: 120 * 1048576, total: 326 * 1048576, pct: 36 }));
    const h = html("claude", st({ installed: false, loggedIn: false }));
    expect(h).toContain("<progress");
    expect(h).toContain("120 / 326 MB");
    expect(h).toContain("Hủy");
    expect(h).not.toContain("Cài đặt và đăng nhập");
  });
  it("đang đăng nhập → hiện liên kết dự phòng, ô dán mã (Claude) hoặc mã thiết bị (Codex)", () => {
    pushSetupEvent(ev({ step: "code", url: "https://claude.ai/oauth/authorize?x", needCode: true }));
    const h = html("claude", st({ loggedIn: false }));
    expect(h).toContain("https://claude.ai/oauth/authorize?x");
    expect(h).toContain("Dán mã xác thực");
    pushSetupEvent(ev({ id: "codex", step: "wait", url: "https://auth.openai.com/codex/device", code: "9W11-L03JX" }));
    const c = html("codex", st({ id: "codex", loggedIn: false }));
    expect(c).toContain("9W11-L03JX");
    expect(c).not.toContain("Dán mã xác thực");
  });
  it("lỗi → hiện thông báo role=alert; thông điệp từ CLI được escape (không chèn HTML)", () => {
    pushSetupEvent(ev({ state: "error", message: "<img src=x onerror=alert(1)>" }));
    const h = html("claude", st({ loggedIn: false }));
    expect(h).toContain('role="alert"');
    expect(h).not.toContain("<img");
  });
  it("tiếng Anh đủ chuỗi và stepText theo bước", () => {
    expect(html("claude", st({ installed: false, loggedIn: false }), false, "en")).toContain("Install and sign in");
    const t = (k: Parameters<typeof tr>[1]) => tr("vi", k);
    expect(stepText(ev({ phase: "install", step: "extract" }), t)).toBe("Đang giải nén…");
    expect(stepText(ev({ phase: "logout" }), t)).toBe("Đang đăng xuất…");
  });
});
