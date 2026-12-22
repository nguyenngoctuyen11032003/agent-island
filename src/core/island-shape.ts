/** Hình chữ nhật vùng hình dạng cửa sổ island (px cửa sổ). Thuần, có test. */
export interface ShapeRect { left: number; top: number; right: number; bottom: number }

export function unionRect(a: ShapeRect, b: ShapeRect): ShapeRect {
  return { left: Math.min(a.left, b.left), top: Math.min(a.top, b.top), right: Math.max(a.right, b.right), bottom: Math.max(a.bottom, b.bottom) };
}

/**
 * Vùng cần đặt: đang co giãn thì không được nhỏ hơn bất kỳ cỡ nào khung còn đi qua (vùng đã gửi, cỡ đích `frame`, cỡ đang thấy `visible`);
 * đứng yên thì đúng cỡ đích.
 */
export function nextShape(sent: ShapeRect | null, frame: ShapeRect, visible: ShapeRect, animating: boolean): ShapeRect {
  if (!animating) return frame;
  const u = unionRect(frame, visible);
  return sent ? unionRect(sent, u) : u;
}
