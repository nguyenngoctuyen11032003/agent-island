import { describe, expect, it } from "vitest";
import { isPrivateClip, type ClipFormatReader } from "../../src/core/clip-private";

const reader = (formats: Record<string, number[]>, broken = false): ClipFormatReader => ({
  has: (f) => { if (broken) throw new Error("busy"); return f in formats; },
  readBuffer: (f) => Buffer.from(formats[f] ?? []),
});

describe("clipboard riêng tư", () => {
  it("bản copy thường không riêng tư", () => expect(isPrivateClip(reader({}))).toBe(false));
  it("cờ Exclude… hoặc Clipboard Viewer Ignore → riêng tư", () => {
    expect(isPrivateClip(reader({ ExcludeClipboardContentFromMonitorProcessing: [0] }))).toBe(true);
    expect(isPrivateClip(reader({ "Clipboard Viewer Ignore": [] }))).toBe(true);
  });
  it("CanIncludeInClipboardHistory: 0 hoặc hỏng → riêng tư, 1 → không", () => {
    expect(isPrivateClip(reader({ CanIncludeInClipboardHistory: [0, 0, 0, 0] }))).toBe(true);
    expect(isPrivateClip(reader({ CanIncludeInClipboardHistory: [1, 0] }))).toBe(true);
    expect(isPrivateClip(reader({ CanIncludeInClipboardHistory: [1, 0, 0, 0] }))).toBe(false);
  });
  it("clipboard bận/lỗi → coi là riêng tư", () => expect(isPrivateClip(reader({}, true))).toBe(true));
});
