import { describe, expect, it } from "vitest";
import { UPDATE_ROLLBACK_AFTER_CRASHES } from "../../src/core/m10-types";
import { noteCurrent, onBoot, onHealthy, parseRollbackState, prepareInstall, type InstallerRef } from "../../src/core/update-rollback";

const sha = (c: string) => c.repeat(64);
const ref = (version: string, c: string): InstallerRef => ({ version, sha256: sha(c), size: 10, url: `https://github.com/o/r/releases/download/${version}/x.exe` });

describe("rv9c: phiên bản có tiền tố 'v' (manifest) so với app.getVersion() (không 'v')", () => {
  it("onBoot/onHealthy nhận ra bản mới dù manifest ghi 'v1.2.0'", () => {
    let s = noteCurrent({ v: 1 }, ref("1.1.0", "a"));
    s = prepareInstall(s, { from: "1.1.0", to: ref("v1.2.0", "b"), now: 1 });
    let d = onBoot(s, "1.2.0", 10); // lần 1
    expect(d.decision).toMatchObject({ action: "none", reason: "first-boot" });
    for (let i = 1; i < UPDATE_ROLLBACK_AFTER_CRASHES + 1; i++) d = onBoot(d.state, "1.2.0", 10 + i);
    expect(d.decision.action).toBe("offer-rollback");
    const h = onHealthy(onBoot(s, "1.2.0", 10).state, "1.2.0");
    expect(h.promoted?.sha256).toBe(sha("b"));
    expect(h.state.known?.version).toBe("1.2.0");
  });
  it("bản đang chạy bằng 'from' ghi 'v1.1.0' vẫn được coi là chưa áp dụng; known không trùng lặp", () => {
    let s = noteCurrent({ v: 1 }, ref("v1.1.0", "a"));
    expect(s.known?.version).toBe("1.1.0");
    expect(noteCurrent(s, ref("1.1.0", "c"))).toBe(s);
    s = prepareInstall(s, { from: "1.1.0", to: ref("1.2.0", "b"), now: 1 });
    expect(s.pending?.prev?.sha256).toBe(sha("a")); // known khớp from dù khác tiền tố
    expect(onBoot(s, "v1.1.0", 5).decision).toMatchObject({ reason: "not-applied" });
  });
  it("trạng thái cũ đã lưu có 'v' vẫn đọc được thành dạng chuẩn", () => {
    const p = parseRollbackState({ v: 1, pending: { from: "v1.1.0", to: "v1.2.0", toRef: { version: "v1.2.0", sha256: sha("b"), size: 10 } } });
    expect(p.pending).toMatchObject({ from: "1.1.0", to: "1.2.0" });
    expect(p.pending?.toRef.version).toBe("1.2.0");
  });
});
