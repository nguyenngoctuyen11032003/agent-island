/**
 * Cứu cú bấm bị Windows nuốt trên cửa sổ `focusable:false`.
 * Chromium trả MA_NOACTIVATEANDEAT cho WM_MOUSEACTIVATE nên cú NHẤN bị bỏ, chỉ còn cú NHẢ tới nơi: rê vẫn có tooltip mà bấm
 * không có gì xảy ra. Windows chỉ hỏi WM_MOUSEACTIVATE ở một số trạng thái nên lỗi lúc có lúc không.
 * Cách cứu: sau câu hỏi đó mà không thấy cú nhấn thật thì tự gửi cú nhấn (và cú nhả nếu người dùng đã nhả rồi).
 */
export type RescueButton = "left" | "right";
export interface RescuePoint { x: number; y: number }
export interface ClickRescueDeps {
  /** Vị trí con trỏ theo toạ độ trang; null = không gửi được. */
  at(): RescuePoint | null;
  send(type: "mouseDown" | "mouseUp", p: RescuePoint, button: RescueButton): void;
  /** Chạy sau khi cú nhấn thật (nếu không bị nuốt) đã kịp tới. */
  defer(fn: () => void): void;
}

export function createClickRescue(d: ClickRescueDeps) {
  let pending: { released: boolean } | null = null;
  return {
    mouseActivate(button: RescueButton): void {
      const p = d.at();
      if (!p) return;
      const mine = { released: false };
      pending = mine;
      d.defer(() => {
        if (pending !== mine) return;
        pending = null;
        d.send("mouseDown", p, button);
        if (mine.released) d.send("mouseUp", p, button);
      });
    },
    nativeDown(): void { pending = null; },
    nativeUp(): void { if (pending) pending.released = true; },
  };
}
