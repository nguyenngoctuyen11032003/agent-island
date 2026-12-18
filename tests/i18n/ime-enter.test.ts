/**
 * Gói H (h-ime): phím Enter trong ô nhập dùng MỘT helper (src/renderer/i18n/ime.ts).
 * (1) helper thuần + cờ "vừa chốt chữ"; (2) thành phần THẬT (khung hook giả, không jsdom) chạy chuỗi
 * compositionstart → Enter đang soạn → compositionend → Enter thật: Enter đầu KHÔNG kích hoạt, Enter sau thì có.
 */
import { createElement as h } from "react";
import { afterEach, beforeAll, describe, expect, it, vi } from "vitest";
import { Composer } from "../../src/renderer/assistant/Composer";
import { shouldSubmit } from "../../src/renderer/assistant/compose-keys";
import { installImeTracking, isImeKey, isRealKey, justEndedComposition, resetImeState } from "../../src/renderer/i18n/ime";
import { AddCommandForm } from "../../src/renderer/perm/SafeListView";
import { makeTp } from "../../src/renderer/perm/i18n";
import { SearchBox } from "../../src/renderer/settings-chrome";
import { findHost, keyEvent, mount, tick } from "./ime-harness";

// Nơi phát sự kiện thay cho `document` (node không có DOM): cùng đường cài đặt như bản thật.
const doc = new EventTarget();
let uninstall: () => void;
beforeAll(() => { uninstall = installImeTracking(doc as never); return () => uninstall(); });
afterEach(() => { resetImeState(); });
const compositionEnd = () => doc.dispatchEvent(new Event("compositionend"));
const compositionStart = () => doc.dispatchEvent(new Event("compositionstart"));

describe("helper ime.ts", () => {
  it("isImeKey: isComposing, keyCode 229, key Process; Enter thường thì không", () => {
    expect(isImeKey({ key: "Enter", isComposing: true })).toBe(true);
    expect(isImeKey({ key: "Enter", keyCode: 229 })).toBe(true);
    expect(isImeKey({ key: "Enter", nativeEvent: { isComposing: true } })).toBe(true);
    expect(isImeKey({ key: "Enter", nativeEvent: { keyCode: 229 } })).toBe(true);
    expect(isImeKey({ key: "Process" })).toBe(true);
    expect(isImeKey({ key: "Enter", isComposing: false, keyCode: 13 })).toBe(false);
  });
  it("vừa compositionend trong cùng nhịp (kiểu Safari: keydown Enter đến sau, isComposing=false) vẫn bị chặn; sang nhịp sau thì mở", async () => {
    expect(justEndedComposition()).toBe(false);
    compositionEnd();
    expect(justEndedComposition()).toBe(true);
    expect(isRealKey({ key: "Enter", isComposing: false, keyCode: 13 })).toBe(false); // cùng nhịp
    await tick();
    expect(justEndedComposition()).toBe(false);
    expect(isRealKey({ key: "Enter", isComposing: false, keyCode: 13 })).toBe(true); // Enter thật, nhịp sau
  });
  it("isRealKey với phím khác (Escape) và shouldSubmit của trợ lý dùng cùng cờ", async () => {
    expect(isRealKey({ key: "Escape", isComposing: true }, "Escape")).toBe(false);
    expect(isRealKey({ key: "Escape" }, "Escape")).toBe(true);
    compositionEnd();
    expect(shouldSubmit({ key: "Enter", shiftKey: false, keyCode: 13 })).toBe(false);
    await tick();
    expect(shouldSubmit({ key: "Enter", shiftKey: false, keyCode: 13 })).toBe(true);
  });
  it("gỡ lắng nghe thì không còn ghi nhớ", () => {
    const t2 = new EventTarget();
    const off = installImeTracking(t2 as never);
    off();
    t2.dispatchEvent(new Event("compositionend"));
    expect(justEndedComposition()).toBe(false);
  });
});

/** Chuỗi người dùng: soạn chữ → Enter (chốt chữ của bộ gõ) → compositionend → Enter thật. */
async function sequence(fire: (k: ReturnType<typeof keyEvent>) => void, fired: () => number) {
  compositionStart();
  fire(keyEvent({ key: "Enter", isComposing: true, keyCode: 229 })); // Chromium: Enter chốt chữ
  expect(fired()).toBe(0);
  fire(keyEvent({ key: "Enter", isComposing: false, keyCode: 229 })); // biến thể: isComposing đã false nhưng keyCode vẫn 229
  expect(fired()).toBe(0);
  compositionEnd();
  fire(keyEvent({ key: "Enter", isComposing: false, keyCode: 13 })); // kiểu Safari: ngay trong nhịp compositionend
  expect(fired()).toBe(0);
  await tick();
  fire(keyEvent({ key: "Enter", isComposing: false, keyCode: 13 })); // Enter thật
  expect(fired()).toBe(1);
}

describe("thành phần thật: Enter chốt chữ không kích hoạt, Enter sau thì có", () => {
  it("Composer (khung chat trợ lý): không gửi sớm", async () => {
    const onSubmit = vi.fn();
    const props = { text: "xin chào", setText: vi.fn(), onSubmit, onStop: vi.fn(), busy: false, stopping: false, dictating: false, micState: "idle", micLevel: 0, onDictate: vi.fn(), onLive: vi.fn(), grab: vi.fn(), maxH: 160 };
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    const m = mount(() => (Composer as any).render(props, null));
    const ta = () => findHost(m.render(), (e) => e.type === "textarea")!;
    await sequence((k) => (ta().props.onKeyDown as (e: unknown) => void)(k), () => onSubmit.mock.calls.length);
  });
  it("Composer: Shift+Enter không gửi dù không soạn", () => {
    const onSubmit = vi.fn();
    const props = { text: "a", setText: vi.fn(), onSubmit, onStop: vi.fn(), busy: false, stopping: false, dictating: false, micState: "idle", micLevel: 0, onDictate: vi.fn(), onLive: vi.fn(), grab: vi.fn(), maxH: 160 };
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    const m = mount(() => (Composer as any).render(props, null));
    (findHost(m.render(), (e) => e.type === "textarea")!.props.onKeyDown as (e: unknown) => void)(keyEvent({ key: "Enter", shiftKey: true }));
    expect(onSubmit).not.toHaveBeenCalled();
  });
  it("Cài đặt › tìm kiếm (SearchBox): Enter không mở kết quả đầu khi đang soạn", async () => {
    const onEnter = vi.fn();
    const m = mount(() => SearchBox({ lang: "vi", value: "", onQuery: vi.fn(), onEnter, onDown: vi.fn(), inputRef: { current: null } }));
    const input = () => findHost(m.render(), (e) => e.type === "input")!;
    await sequence((k) => (input().props.onKeyDown as (e: unknown) => void)(k), () => onEnter.mock.calls.length);
  });
  it("ô thêm lệnh an toàn (AddCommandForm): Enter không thêm khi đang soạn", async () => {
    const onAdd = vi.fn();
    const m = mount(() => AddCommandForm({ t: makeTp("vi"), existing: [], onAdd }));
    const input = () => findHost(m.render(), (e) => e.type === "input")!;
    (input().props.onChange as (e: unknown) => void)({ target: { value: "git status" } });
    await sequence((k) => (input().props.onKeyDown as (e: unknown) => void)(k), () => onAdd.mock.calls.length);
    expect(onAdd).toHaveBeenCalledWith("git status");
  });
});
