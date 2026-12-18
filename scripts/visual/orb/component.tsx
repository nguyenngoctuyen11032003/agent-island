// Harness THÀNH PHẦN thật: gắn LiveView (React) với CSS thật, tín hiệu âm giả qua window.__AGENT_ISLAND_MOCK_AUDIO__ (chỉ harness gán).
// Dùng bởi scripts/visual/orb-sheet.mjs --component: đo khung hình thật (rAF), tác vụ dài, và chụp màn trò chuyện giọng.
import { createRoot } from "react-dom/client";
import { createElement, useEffect, useState } from "react";
import { LiveView, type LivePhase } from "../../../src/renderer/assistant/LiveView";
import { LangContext } from "../../../src/renderer/i18n";
import { ORB_BARS, type Bands } from "../../../src/core/orb-model";

const g = globalThis as unknown as Record<string, unknown>;
g.__AGENT_ISLAND_MOCK_AUDIO__ = (t: number, role: string, bars: Float32Array): Bands => {
  const env = 0.5 + 0.5 * Math.sin(t * 2 * Math.PI * 3.6) * Math.sin(t * 1.3 + 1);
  const lv = Math.max(0, Math.min(1, role === "mic" ? 0.35 + 0.5 * env : 0.4 + 0.5 * env));
  for (let i = 0; i < ORB_BARS; i++) bars[i] = Math.max(0, Math.min(1, lv * (1 - (i / ORB_BARS) * 0.8) * (0.7 + 0.3 * Math.sin(t * 7 + i))));
  return { level: lv, low: lv * 0.95, mid: lv * 0.8, high: lv * 0.5 * (0.5 + env * 0.5) };
};

const lang = new URLSearchParams(location.search).get("lang") === "en" ? "en" : "vi";
const caption = new URLSearchParams(location.search).get("caption") === "1" ? { you: lang === "en" ? "What is on my calendar today?" : "Hôm nay tôi có lịch gì?", ai: lang === "en" ? "You have two meetings: stand-up at 9:30 and a design review at 14:00." : "Bạn có hai cuộc họp: họp nhóm lúc 9:30 và duyệt thiết kế lúc 14:00." } : { you: "", ai: "" };
function App() {
  const [phase, setPhase] = useState<LivePhase>("waiting");
  useEffect(() => { (g as { setPhase?: (p: LivePhase) => void }).setPhase = setPhase; }, []);
  return createElement(LangContext.Provider, { value: lang as "vi" | "en" }, createElement(LiveView, {
    voice: { ready: true, installing: false }, phase, level: 0.5, caption, canSpeak: true, ttsLoading: null, barge: true, last: undefined, lang: lang as "vi" | "en",
    onOrb() {}, onEnd() {}, onDecide() {},
  }));
}
createRoot(document.getElementById("root")!).render(createElement(App));
