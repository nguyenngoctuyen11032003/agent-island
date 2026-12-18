import { createElement as h } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { AudioMixerView, type AudioActions } from "../../../src/renderer/ent/AudioMixer";
import { recoveringOf, unavailableReason } from "../../../src/renderer/ent/audio-model";
import { sanitizeAudio } from "../../../src/renderer/ent/sanitize";
import dict from "../../../src/renderer/i18n/ent";
import { LangContext } from "../../../src/renderer/i18n";
import { audio, NOW } from "../../ent-ui/fixtures";

const inLang = (lang: "vi" | "en", el: ReturnType<typeof h>) => renderToStaticMarkup(h(LangContext.Provider, { value: lang }, el));
const text = (html: string) => html.replace(/<[^>]+>/g, "").replace(/\s+/g, " ");
const actions: AudioActions = { setVolume: async () => true, setMute: async () => true, setDevice: async () => ({ ok: true }) };
const view = (state: ReturnType<typeof audio>, lang: "vi" | "en" = "vi") => inLang(lang, h(AudioMixerView, { status: "ready", state, now: NOW, lastActive: { "chrome|1": NOW }, showAll: true, actions }));
const rec = { phase: "recovering" as const, attempt: 2, maxAttempts: 3, retryInMs: 1500 };

describe("Âm thanh: trạng thái 'đang khôi phục' (helper chết, đang chạy lại)", () => {
  it("có dữ liệu cũ: giữ hàng âm lượng, làm mờ (lớp recovering), khóa điều khiển, hiện dòng trạng thái vi/en", () => {
    const html = view(audio({ recovering: rec }));
    expect(html).toContain("ent-am recovering");
    expect(html).toContain('aria-busy="true"');
    expect(text(html)).toContain("Đang khôi phục trình âm thanh (lần 2/3)");
    expect(html).toContain('aria-label="Âm lượng Chrome"'); // dữ liệu cũ vẫn còn
    const sliders = html.match(/<input[^>]*type="range"[^>]*>/g) ?? [];
    expect(sliders.length).toBe(3);
    for (const s of sliders) expect(s).toContain("disabled");
    for (const b of html.match(/<button[^>]*ent-mute[^>]*>/g) ?? []) expect(b).toContain("disabled");
    expect(html).not.toContain("Đặt Tai nghe Bluetooth làm thiết bị"); // không đổi thiết bị khi helper chết
    expect(text(view(audio({ recovering: rec }), "en"))).toContain("Recovering the audio helper (attempt 2/3)");
  });

  it("chưa từng có dữ liệu (reason 'recovering'): thông điệp riêng, không nút Thử lại, không báo lỗi cuối cùng", () => {
    const html = view(audio({ available: false, reason: "recovering", recovering: rec }));
    expect(text(html)).toContain("Đang khôi phục trình âm thanh (lần 2/3)");
    expect(html).not.toContain("Thử lại");
    expect(html).not.toContain("Không khởi động được");
    expect(unavailableReason({ reason: "recovering" })).toBe("recovering");
  });

  it("khi khỏe lại (không còn cờ) giao diện về bình thường; helper-failed vẫn có Thử lại", () => {
    const ok = view(audio());
    expect(ok).not.toContain("recovering");
    expect(ok).not.toContain('aria-busy="true"');
    expect((ok.match(/<input[^>]*type="range"[^>]*>/g) ?? []).every((s) => !s.includes("disabled"))).toBe(true);
    const failed = inLang("vi", h(AudioMixerView, { status: "ready", state: audio({ available: false, reason: "helper-failed" }), now: NOW, actions, onRetry: () => undefined }));
    expect(failed).toContain("Thử lại");
  });

  it("recoveringOf: chỉ phase 'recovering'; số lạ được kẹp, không NaN", () => {
    expect(recoveringOf(undefined)).toBeNull();
    expect(recoveringOf({})).toBeNull();
    expect(recoveringOf({ recovering: { phase: "running", attempt: 0, maxAttempts: 3 } })).toBeNull();
    expect(recoveringOf({ recovering: rec })).toEqual({ attempt: 2, maxAttempts: 3 });
    expect(recoveringOf({ recovering: { phase: "recovering", attempt: NaN, maxAttempts: Infinity } })).toEqual({ attempt: 1, maxAttempts: 1 });
    expect(recoveringOf({ recovering: { phase: "recovering", attempt: 5, maxAttempts: 2 } })).toEqual({ attempt: 5, maxAttempts: 5 });
  });

  it("sanitizeAudio giữ cờ recovering hợp lệ, bỏ dữ liệu rác", () => {
    const base = audio();
    expect(sanitizeAudio({ ...base, recovering: rec })?.recovering).toEqual(rec);
    expect(sanitizeAudio({ ...base, recovering: { phase: "bậy", attempt: 1 } })?.recovering).toBeUndefined();
    expect(sanitizeAudio({ ...base, recovering: "x" })?.recovering).toBeUndefined();
    expect(sanitizeAudio({ ...base, recovering: { phase: "recovering", attempt: -4, maxAttempts: "a", retryInMs: -1 } })?.recovering).toEqual({ phase: "recovering", attempt: 0, maxAttempts: 0 });
  });

  it("i18n vi/en cùng có khóa mixerRecovering với cùng biến", () => {
    for (const l of ["vi", "en"] as const) { const s = (dict[l] as Record<string, string>).mixerRecovering!; expect(s).toContain("{attempt}"); expect(s).toContain("{maxAttempts}"); }
  });
});
