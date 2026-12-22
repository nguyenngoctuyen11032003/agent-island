import { describe, expect, it } from "vitest";
import { captureAccelerator, isValidAccelerator, mainKey } from "../../src/core/hotkey";

const k = (code: string) => ({ code, ctrlKey: true, altKey: true, shiftKey: false, metaKey: false });

describe("rv5: mọi phím mà captureAccelerator tạo ra phải qua isValidAccelerator", () => {
  // Nếu không, người dùng bấm tổ hợp trong ô ghi phím nhưng main từ chối (IPC) mà không báo gì.
  const codes = [
    ...Array.from({ length: 26 }, (_, i) => `Key${String.fromCharCode(65 + i)}`),
    ...Array.from({ length: 10 }, (_, i) => `Digit${i}`),
    ...Array.from({ length: 10 }, (_, i) => `Numpad${i}`),
    ...Array.from({ length: 24 }, (_, i) => `F${i + 1}`),
    "Space", "Enter", "NumpadEnter", "Tab", "ArrowUp", "ArrowDown", "ArrowLeft", "ArrowRight", "Home", "End", "PageUp", "PageDown", "Insert",
    "Minus", "Equal", "Comma", "Period", "Slash", "Backquote", "BracketLeft", "BracketRight", "Semicolon", "Quote", "Backslash",
    "NumpadAdd", "NumpadSubtract", "NumpadMultiply", "NumpadDivide", "NumpadDecimal",
  ];
  it.each(codes)("%s", (code) => {
    expect(mainKey(code)).not.toBeNull();
    const c = captureAccelerator(k(code));
    expect(c.ok).toBe(true);
    if (c.ok) expect(isValidAccelerator(c.accelerator)).toBe(true);
  });
});
