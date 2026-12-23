import { describe, expect, it } from "vitest";
import { createClickRescue } from "../../src/core/click-rescue";

function setup() {
  const sent: string[] = [];
  const later: (() => void)[] = [];
  const r = createClickRescue({ at: () => ({ x: 5, y: 6 }), send: (t, p, b) => sent.push(`${t} ${b} ${p.x},${p.y}`), defer: (f) => later.push(f) });
  return { r, sent, run: () => { while (later.length) later.shift()!(); } };
}

describe("cứu cú bấm bị nuốt", () => {
  it("cú nhấn thật tới thì không gửi thêm", () => {
    const { r, sent, run } = setup();
    r.mouseActivate("left"); r.nativeDown(); run();
    expect(sent).toEqual([]);
  });
  it("cú nhấn bị nuốt, người dùng còn giữ: gửi cú nhấn, chờ cú nhả thật", () => {
    const { r, sent, run } = setup();
    r.mouseActivate("left"); run();
    expect(sent).toEqual(["mouseDown left 5,6"]);
  });
  it("người dùng đã nhả trước khi kịp gửi: gửi cả nhấn lẫn nhả", () => {
    const { r, sent, run } = setup();
    r.mouseActivate("left"); r.nativeUp(); run();
    expect(sent).toEqual(["mouseDown left 5,6", "mouseUp left 5,6"]);
  });
  it("hai lần hỏi liền nhau chỉ gửi một cú", () => {
    const { r, sent, run } = setup();
    r.mouseActivate("left"); r.mouseActivate("left"); run();
    expect(sent).toEqual(["mouseDown left 5,6"]);
  });
});
