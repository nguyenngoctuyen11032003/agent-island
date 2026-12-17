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
import { useAudioMeter, useGamepadNav } from "../../src/renderer/ent/hooks";

type G = { window?: unknown };
const flush = () => new Promise((r) => setTimeout(r, 0));
beforeEach(() => { cleanups.length = 0; });
afterEach(() => { delete (globalThis as G).window; });

describe("client IPC", () => {
  it("thiếu cầu → lời gọi reject (giao diện hiện lỗi), đăng ký sự kiện trả hàm hủy rỗng", async () => {
    await expect(audio.state()).rejects.toThrow(/bridge missing/);
    await expect(game.state()).rejects.toThrow(/bridge missing/);
    expect(onEnt("audio", "changed", () => {})).toBeTypeOf("function");
    expect(await readFeatures()).toBeNull();
    expect(() => sendMediaCmd("toggle")).not.toThrow();
  });
  it("có cầu: đúng tên kênh và tham số cho từng ns; sự kiện 'changed'", async () => {
    const mk = () => ({ invoke: vi.fn(async () => true), on: vi.fn(() => () => {}) });
    const b = { audio: mk(), game: mk(), chips: mk(), study: mk(), media: mk() };
    (globalThis as G).window = { island: b };
    await audio.setVolume("master", 0.5); await audio.setMute("a|1", true); await audio.setDevice("d1"); await audio.meter(true);
    expect(b.audio.invoke.mock.calls).toEqual([["setVolume", "master", 0.5], ["setMute", "a|1", true], ["setDevice", "d1"], ["meter", true]]);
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
  it("proxy không bị coi là Promise khi await", () => { expect((audio as unknown as { then?: unknown }).then).toBeUndefined(); });
  it("sendMediaCmd dùng kênh cũ media:cmd; readFeatures đọc settings:get", async () => {
    const invoke = vi.fn(async (c: string) => (c === "settings:get" ? { settings: { features: { ent: { game: { hud: true } } } } } : true));
    (globalThis as G).window = { island: { invoke } };
    sendMediaCmd("next");
    expect(invoke).toHaveBeenCalledWith("media:cmd", "next");
    expect(await readFeatures()).toEqual({ ent: { game: { hud: true } } });
  });
});

describe("useAudioMeter: gọi audio:meter đúng lúc", () => {
  it("bật khi mount (on=true) và tắt khi unmount; on=false thì không gọi gì", async () => {
    const invoke = vi.fn(async () => true);
    (globalThis as G).window = { island: { audio: { invoke, on: () => () => {} } } };
    useAudioMeter(false);
    await flush();
    expect(invoke).not.toHaveBeenCalled();
    useAudioMeter(true);
    await flush();
    expect(invoke).toHaveBeenCalledWith("meter", true);
    cleanups.forEach((c) => c());
    await flush();
    expect(invoke).toHaveBeenLastCalledWith("meter", false);
  });
  it("module audio lỗi thì nuốt lỗi (không ném)", async () => {
    (globalThis as G).window = { island: { audio: { invoke: async () => { throw new Error("x"); }, on: () => () => {} } } };
    useAudioMeter(true);
    await flush();
    expect(() => cleanups.forEach((c) => c())).not.toThrow();
    await flush();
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
