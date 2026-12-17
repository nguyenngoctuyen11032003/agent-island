import { describe, expect, it } from "vitest";
import { QR_QUIET, qrForUrl, qrMatrix, qrPath } from "../../src/renderer/phone/qr";

describe("QR", () => {
  it("ma trận vuông, có mẫu định vị ở ba góc", () => {
    const m = qrMatrix("https://192.168.1.5:8443/")!;
    expect(m).not.toBeNull();
    const n = m.length;
    expect(n).toBeGreaterThanOrEqual(21);
    expect(m.every((r) => r.length === n)).toBe(true);
    for (const [r, c] of [[0, 0], [0, n - 1], [n - 1, 0]] as const) expect(m[r]![c]).toBe(true);
    expect(m[0]![7]).toBe(false); // khoảng trắng quanh mẫu định vị
  });
  it("quá dài → null (không ném lỗi)", () => {
    expect(qrMatrix("x".repeat(5000))).toBeNull();
  });
  it("đường vẽ chứa vùng yên tĩnh trong viewBox và chỉ chứa lệnh an toàn", () => {
    const m = qrMatrix("https://192.168.1.5:8443/")!;
    const s = qrPath(m);
    expect(s.viewBox).toBe(`0 0 ${m.length + QR_QUIET * 2} ${m.length + QR_QUIET * 2}`);
    expect(s.d).toMatch(/^(M[\d.]+ [\d.]+h\d+v1h-\d+z)+$/);
    // tổng diện tích các đoạn = số mô-đun tối
    const dark = m.flat().filter(Boolean).length;
    const area = [...s.d.matchAll(/h(\d+)v1/g)].reduce((a, x) => a + Number(x[1]), 0);
    expect(area).toBe(dark);
  });
  it("chỉ vẽ QR cho URL https; http/wildcard/lạ → null", () => {
    expect(qrForUrl("https://192.168.1.5:8443/")).not.toBeNull();
    expect(qrForUrl("http://192.168.1.5:8443/")).toBeNull();
    expect(qrForUrl("https://0.0.0.0/")).toBeNull();
    expect(qrForUrl("javascript:alert(1)")).toBeNull();
    expect(qrForUrl(undefined)).toBeNull();
  });
});
