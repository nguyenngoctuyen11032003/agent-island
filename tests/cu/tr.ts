/** Tiện ích test: đổi cách gọi ngắn (tên công cụ cũ) sang lời gọi `computer` đúng lược đồ computer_20251124. */
export function tr(tool: string, a: Record<string, unknown> = {}): [string, Record<string, unknown>] {
  const { x, y, keys, text, direction, amount, ms, ...rest } = a as Record<string, unknown> & { x?: unknown; y?: unknown };
  const pt = x !== undefined || y !== undefined ? { coordinate: [x, y] } : {};
  switch (tool) {
    case "screenshot": return ["computer", { action: "screenshot", ...rest }];
    case "move": return ["computer", { action: "mouse_move", ...pt, ...rest }];
    case "click": return ["computer", { action: "left_click", ...pt, ...rest }];
    case "key": return ["computer", { action: "key", text: keys, ...rest }];
    case "type_text": return ["computer", { action: "type", text, ...rest }];
    case "scroll": return ["computer", { action: "scroll", scroll_direction: direction, ...(amount !== undefined ? { scroll_amount: amount } : {}), ...rest }];
    case "wait": return ["computer", { action: "wait", duration: typeof ms === "number" ? ms / 1000 : ms, ...rest }];
    default: return [tool, a];
  }
}
