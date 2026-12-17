import { describe, expect, it } from "vitest";
import { reducePin, type PinEvent, type PinKind } from "../../src/core/pin-policy";

describe("reducePin (A1-04)", () => {
  it("bấm mở là ghim mềm, thu khi chuột rời / bấm ngoài / mất focus", () => {
    for (const ev of ["pointer-leave", "outside-click", "blur"] as PinEvent[]) {
      expect(reducePin(reducePin("none", "click-open"), ev)).toBe("none");
    }
  });
  it("ghim cứng bằng nút Pin không bị thu bởi chuột rời / bấm ngoài / blur", () => {
    const hard = reducePin("none", "pin-toggle");
    expect(hard).toBe("hard");
    for (const ev of ["pointer-leave", "outside-click", "blur"] as PinEvent[]) expect(reducePin(hard, ev)).toBe("hard");
    expect(reducePin(hard, "pin-toggle")).toBe("none");
  });
  it("bấm mở khi đã ghim cứng giữ nguyên ghim cứng; nút Pin nâng ghim mềm thành ghim cứng", () => {
    expect(reducePin("hard", "click-open")).toBe("hard");
    expect(reducePin("soft", "pin-toggle")).toBe("hard");
  });
  it("pin-hard và unpin", () => {
    expect(reducePin("soft", "pin-hard")).toBe("hard");
    expect((["none", "soft", "hard"] as PinKind[]).map((k) => reducePin(k, "unpin"))).toEqual(["none", "none", "none"]);
  });
});
