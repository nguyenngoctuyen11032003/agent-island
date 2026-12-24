// Chip "đang xin quyền": đọc được ở chữ 200% và tên phiên dài, không che nút ở đầu trang. Đo hình học: scripts/layout-check.mjs.
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { createElement as h } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import type { PermissionView, SessionView } from "../../src/core/types";
import { LangContext } from "../../src/renderer/i18n";
import { PermChip } from "../../src/renderer/PermBanner";

const css = readFileSync(resolve(__dirname, "../../src/renderer/styles/permq.css"), "utf8").replace(/\/\*[\s\S]*?\*\//g, "");
const compact = readFileSync(resolve(__dirname, "../../src/renderer/island-compact.css"), "utf8").replace(/\/\*[\s\S]*?\*\//g, "");
const rule = (selector: string, sheet = css) => sheet.split(/\r?\n/).find((l) => l.startsWith(`${selector} {`)) ?? "";
const perms = [{ id: 1, sessionId: "s1", tool: "Bash", createdAt: 1 }] as unknown as PermissionView[];
const sessions = [{ id: "s1", displayName: "du-an-mau" }] as unknown as SessionView[];
const chip = (lang: "vi" | "en") => renderToStaticMarkup(h(LangContext.Provider, { value: lang }, h(PermChip, { perms, sessions, onView: () => {} })));

describe("chip xin quyền đọc được", () => {
  it.each([["vi", " xin quyền Bash"], ["en", " asks to use Bash"]] as const)("%s: tên phiên và phần xin quyền là hai mảnh, ghép lại đủ câu", (lang, ask) => {
    expect(chip(lang)).toMatch(new RegExp(`class="pq-chip-name"[^>]*>du-an-mau</span><span class="pq-chip-ask"[^>]*>${ask}</span>`));
  });
  it("tên phiên co trước, phần xin quyền không bị chia phần co", () => {
    expect(rule(".pq-chip-name")).toContain("flex: 0 1 auto");
    expect(rule(".pq-chip-ask")).toContain("flex: none");
  });
  it("đầu trang chật: chip xuống hàng riêng và đầu trang không bị bóp lại", () => {
    expect(rule(".vhead:has(> .pq-chip)", compact)).toMatch(/flex-wrap: wrap; flex-shrink: 0;/);
    expect(rule(".vhead > .pq-chip", compact)).toMatch(/flex: 1 1 \d+em; max-width: max-content;/);
  });
  it("Trợ lý: khoảng né hàng đầu trang lớn theo cỡ chữ", () => {
    expect(rule(".pq-float.is-low > .pq-chip")).toContain("var(--ai-text-scale)");
  });
});
