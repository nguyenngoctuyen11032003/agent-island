import { createElement as h } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

// useEffect chạy ngay (không có DOM): đủ để kiểm hợp đồng mount/unmount của các hook mà không cần jsdom.
const cleanups: Array<() => void> = [];
vi.mock("react", async (orig) => {
  const r = await orig<typeof import("react")>();
  return { ...r, useEffect: (fn: () => void | (() => void)) => { const c = fn(); if (typeof c === "function") cleanups.push(c); } };
});

import { audio, chips, game, mediaM5, onEnt, readFeatures, sendMediaCmd, study } from "../../src/renderer/ent/client";
import { useGamepadNav } from "../../src/renderer/ent/hooks";

type G = { window?: unknown };
beforeEach(() => { cleanups.length = 0; });
afterEach(() => { delete (globalThis as G).window; });

describe("client IPC", () => {
  it("thiếu cầu → lời gọi reject (giao diện hiện lỗi), đăng ký sự kiện trả hàm hủy rỗng", async () => {
    await expect(game.state()).rejects.toThrow(/bridge missing/);
    expect(onEnt("game", "changed", () => {})).toBeTypeOf("function");
    expect(await readFeatures()).toBeNull();
    expect(() => sendMediaCmd("toggle")).not.toThrow();
  });
  it("có cầu: đúng tên kênh và tham số cho từng ns; sự kiện 'changed'", async () => {
    const mk = () => ({ invoke: vi.fn(async () => true), on: vi.fn(() => () => {}) });
    const b = { game: mk(), chips: mk(), study: mk(), media: mk() };
    (globalThis as G).window = { island: b };
    await game.snoozeBreak("water", 10); await game.doneBreak("eyes"); await game.hud(true);
    expect(b.game.invoke.mock.calls).toEqual([["snoozeBreak", "water", 10], ["doneBreak", "eyes"], ["hud", true]]);
    await chips.dismiss("c"); await chips.openDir("c");
    expect(b.chips.invoke.mock.calls).toEqual([["dismiss", "c"], ["openDir", "c"]]);
    await study.grade("k", 2); await study.addDeadline("x", 5, "toan");
    expect(b.study.invoke.mock.calls).toEqual([["grade", "k", 2], ["addDeadline", "x", 5, "toan"]]);
    await mediaM5.select(null); await mediaM5.lyricsOffset("k", 500);
    expect(b.media.invoke.mock.calls).toEqual([["select", null], ["lyricsOffset", "k", 500]]);
    onEnt("study", "changed", () => {});
    expect(b.study.on).toHaveBeenCalledWith("changed", expect.any(Function));
  });
  it("proxy không bị coi là Promise khi await", () => { expect((game as unknown as { then?: unknown }).then).toBeUndefined(); });
  it("sendMediaCmd dùng kênh cũ media:cmd; readFeatures đọc settings:get", async () => {
    const invoke = vi.fn(async (c: string) => (c === "settings:get" ? { settings: { features: { ent: { game: { hud: true } } } } } : true));
    (globalThis as G).window = { island: { invoke } };
    sendMediaCmd("next");
    expect(invoke).toHaveBeenCalledWith("media:cmd", "next");
    expect(await readFeatures()).toEqual({ ent: { game: { hud: true } } });
  });
});


describe("useGamepadNav", () => {
  it("không bật thì không đăng ký sự kiện; bật thì đăng ký game:gamepad", () => {
    const on = vi.fn(() => () => {});
    (globalThis as G).window = { island: { game: { invoke: async () => true, on } } };
    const Probe = ({ enabled }: { enabled: boolean }) => { useGamepadNav({ enabled }); return null; };
    renderToStaticMarkup(h(Probe, { enabled: false }));
    expect(on).not.toHaveBeenCalled();
    renderToStaticMarkup(h(Probe, { enabled: true }));
    expect(on).toHaveBeenCalledWith("gamepad", expect.any(Function));
  });
});
