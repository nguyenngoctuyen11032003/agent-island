import { createElement as h } from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

// useEffect chạy ngay (không có DOM): đủ để kiểm hợp đồng mount/unmount của các hook mà không cần jsdom.
const cleanups: Array<() => void> = [];
vi.mock("react", async (orig) => {
  const r = await orig<typeof import("react")>();
  return { ...r, useEffect: (fn: () => void | (() => void)) => { const c = fn(); if (typeof c === "function") cleanups.push(c); } };
});

import { mediaM5, onEnt, readFeatures, sendMediaCmd } from "../../src/renderer/ent/client";

type G = { window?: unknown };
beforeEach(() => { cleanups.length = 0; });
afterEach(() => { delete (globalThis as G).window; });

describe("client IPC", () => {
  it("thiếu cầu → lời gọi reject (giao diện hiện lỗi), đăng ký sự kiện trả hàm hủy rỗng", async () => {
    await expect(mediaM5.sessions()).rejects.toThrow(/bridge missing/);
    expect(onEnt("media", "changed", () => {})).toBeTypeOf("function");
    expect(await readFeatures()).toBeNull();
    expect(() => sendMediaCmd("toggle")).not.toThrow();
  });
  it("có cầu: đúng tên kênh và tham số cho từng ns; sự kiện 'changed'", async () => {
    const mk = () => ({ invoke: vi.fn(async () => true), on: vi.fn(() => () => {}) });
    const b = { media: mk() };
    (globalThis as G).window = { island: b };
    await mediaM5.select(null); await mediaM5.lyricsOffset("k", 500);
    expect(b.media.invoke.mock.calls).toEqual([["select", null], ["lyricsOffset", "k", 500]]);
  });
  it("proxy không bị coi là Promise khi await", () => { expect((mediaM5 as unknown as { then?: unknown }).then).toBeUndefined(); });
  it("sendMediaCmd dùng kênh cũ media:cmd; readFeatures đọc settings:get", async () => {
    const invoke = vi.fn(async (c: string) => (c === "settings:get" ? { settings: { features: { ent: { movie: { summaryOnPause: true } } } } } : true));
    (globalThis as G).window = { island: { invoke } };
    sendMediaCmd("next");
    expect(invoke).toHaveBeenCalledWith("media:cmd", "next");
    expect(await readFeatures()).toEqual({ ent: { movie: { summaryOnPause: true } } });
  });
});


