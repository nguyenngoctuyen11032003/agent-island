import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { FEATURES } from "../../../src/main/features";
import { HEALTH_CHANNELS, HEALTH_EVENTS } from "../../../src/core/health-diag";
import { NAMESPACES, t } from "../../../src/renderer/i18n";
import { PAGE_ALIAS, PAGE_KEYWORDS, openFor } from "../../../src/renderer/settings-model";
import { foldVi } from "../../../src/renderer/settings-ui-search";
import { SETTINGS_TABS } from "../../../src/renderer/settings-tabs";

const src = (p: string) => readFileSync(p, "utf8");

describe("trang Sức khỏe đã nối vào app (Gói 11, qa-integration)", () => {
  it("feature `health` đăng ký tiền tố health: và mọi kênh/sự kiện của lõi nằm dưới tiền tố đó", () => {
    const f = FEATURES.find((x) => x.id === "health");
    expect(f?.prefixes).toEqual(["health:"]);
    for (const ch of [...HEALTH_CHANNELS, ...HEALTH_EVENTS]) expect(ch.startsWith("health:")).toBe(true);
  });

  it("preload: `health` có trong NAMESPACES (sandbox không import được nên khớp tay) và trong kiểu IslandNsName", () => {
    expect(src("src/main/preload.ts")).toMatch(/const NAMESPACES = \[[^\]]*"health"[^\]]*\]/);
    expect(src("src/renderer/global.d.ts")).toMatch(/IslandNsName = [^;]*"health"/);
  });

  it("trang Cài đặt: id `health`, nằm trong Giới thiệu › Nâng cao, có nhãn vi+en và từ khóa tìm kiếm", () => {
    const tab = SETTINGS_TABS.find((x) => x.id === "health");
    expect(tab).toBeTruthy();
    expect(PAGE_ALIAS.health).toEqual({ page: "about", sec: "health" });
    expect(openFor("health")).toEqual(["advanced", "health"]); // mở cả phần cha
    expect(PAGE_KEYWORDS.health!.length).toBeGreaterThan(5);
    for (const kw of ["suc khoe", "health", "chan doan", "diagnostics", "hieu nang"]) expect(PAGE_KEYWORDS.health!.map(foldVi), kw).toContain(kw);
    expect(t("vi", tab!.label)).toBe("Sức khỏe & chẩn đoán");
    expect(t("en", tab!.label)).toBe("Health & diagnostics");
    expect(Object.keys(NAMESPACES)).toContain("health");
  });

  it("tab Sức khỏe không dùng màu viết cứng (cổng thiết kế: chỉ token)", () => {
    expect(src("src/renderer/settings-tabs/health.tsx")).not.toMatch(/#[0-9a-fA-F]{3,8}\b|rgba?\(/);
  });

  it("main/index.ts nối thông báo khôi phục dữ liệu lúc khởi động", () => {
    const s = src("src/main/index.ts");
    expect(s).toMatch(/wireRecoveryNotice\(\{[\s\S]*subscribe: onRecovery/);
    expect(s).toMatch(/recoveryNotice\.stop\(\)/);
  });
});
