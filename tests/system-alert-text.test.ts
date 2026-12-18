import { describe, expect, it } from "vitest";
import { alertReasons, culpritText, systemPermissionNote } from "../src/core/system-alert-text";

describe("chữ cảnh báo hệ thống theo ngôn ngữ (A4-05)", () => {
  const base = { cpu: 95, cpuSustained: true, ramPct: 92, ramThreshold: 90, battery: { pct: 10, charging: false }, thermal: "serious" };
  it("vi: giữ nguyên câu cũ", () => {
    expect(alertReasons(base, "vi")).toEqual(["CPU 95% liên tục 30 giây", "RAM 92%", "Pin 10%", "Áp lực nhiệt: serious"]);
  });
  it("en: toàn tiếng Anh, không còn dấu tiếng Việt", () => {
    const r = alertReasons(base, "en");
    expect(r).toEqual(["CPU 95% for 30 seconds", "RAM 92%", "Battery 10%", "Thermal pressure: serious"]);
    expect(r.join(" ")).not.toMatch(/[ạảãàáâăêôơưđ]/i);
  });
  it("không có lý do khi mọi thứ bình thường", () => {
    expect(alertReasons({ cpu: 10, cpuSustained: false, ramPct: 40, ramThreshold: 90, thermal: "nominal" }, "en")).toEqual([]);
  });
  it("culprit và ghi chú quyền theo ngôn ngữ", () => {
    expect(culpritText({ name: "x.exe", cpu: 80, agent: true }, "en")).toBe("x.exe 80% CPU (Claude session)");
    expect(culpritText({ name: "x.exe", cpu: 80, agent: true }, "vi")).toBe("x.exe 80% CPU (thuộc phiên Claude)");
    expect(culpritText({ name: "y", cpu: 5 }, "en")).toBe("y 5% CPU");
    expect(systemPermissionNote("en")).toMatch(/admin/);
    expect(systemPermissionNote("vi")).toMatch(/quyền admin/);
  });
});
