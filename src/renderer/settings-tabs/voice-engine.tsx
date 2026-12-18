import { useCallback, useEffect, useState } from "react";
import type { SttPlan } from "../assistant/voice-problems";
import { Row } from "../settings-ui";

type Engine = "auto" | "windows" | "whisper";

/**
 * Cài đặt › Giọng nói: chọn engine nhận dạng + trạng thái đang dùng engine nào (nhận từ main, cùng logic với nút mic).
 * Mặc định "Tự động": whisper trên máy khi đã tải; chưa tải thì dùng nhận dạng có sẵn của Windows (nếu máy cho phép) trong lúc tải nền.
 */
export function VoiceEngineRows({ engine, onChange, vi, ready, installing, def }: { engine: Engine; onChange(e: Engine): void | Promise<unknown>; vi: boolean; ready: boolean; installing: boolean; def?: string }) {
  const [plan, setPlan] = useState<SttPlan | null>(null);
  const [busy, setBusy] = useState(false);
  const load = useCallback((recheck = false) => {
    setBusy(true);
    return window.island.invoke<SttPlan>(recheck ? "stt:recheck" : "stt:plan").then(setPlan, () => setPlan(null)).finally(() => setBusy(false));
  }, []);
  useEffect(() => { void load(); }, [load, engine, ready, installing]);

  const status = !plan ? (vi ? "Đang kiểm tra…" : "Checking…")
    : plan.engine === "whisper" ? (vi ? "Whisper trên máy: ngoại tuyến, âm thanh không rời máy" : "On-device Whisper: offline, audio never leaves this PC")
    : plan.engine === "windows" ? (vi ? `Nhận dạng của Windows (âm thanh được gửi tới Microsoft)${plan.interim ? "; sẽ chuyển sang Whisper khi tải xong" : ""}` : `Windows speech recognition (audio is sent to Microsoft)${plan.interim ? "; switches to Whisper once downloaded" : ""}`)
    : plan.hint === "enable-online-speech" ? (vi ? "Windows cần bật “Nhận dạng giọng nói trực tuyến” (Cài đặt Windows › Quyền riêng tư › Giọng nói)" : "Windows needs “Online speech recognition” turned on (Windows Settings › Privacy › Speech)")
    : plan.hint === "install-language" ? (vi ? "Windows chưa có gói giọng nói cho ngôn ngữ này (Cài đặt Windows › Thời gian & ngôn ngữ › Ngôn ngữ)" : "Windows has no speech pack for this language (Windows Settings › Time & language › Language)")
    : plan.hint === "downloading" ? (vi ? "Whisper đang tải nền; nói được ngay khi xong" : "Whisper is downloading in the background; ready when done")
    : (vi ? "Chưa có engine nào sẵn sàng; sẽ tự tải bản trên máy khi bạn bấm mic" : "No engine ready yet; the on-device version downloads when you press the mic");

  return (
    <>
      <Row title={vi ? "Engine nhận dạng" : "Recognition engine"} def={def} desc={vi
        ? "Tự động (khuyến nghị): dùng Whisper trên máy khi đã tải, trong lúc chờ dùng nhận dạng có sẵn của Windows nếu máy cho phép. Windows: không cần tải nhưng âm thanh đi qua Microsoft. Whisper: chính xác cao, hoàn toàn ngoại tuyến."
        : "Automatic (recommended): on-device Whisper once downloaded, meanwhile Windows' built-in recognition if your PC allows it. Windows: no download but audio goes through Microsoft. Whisper: most accurate, fully offline."}>
        <select aria-label={vi ? "Engine nhận dạng" : "Recognition engine"} value={engine} onChange={(e) => void Promise.resolve(onChange(e.target.value as Engine)).then(() => load())}>
          <option value="auto">{vi ? "Tự động (khuyến nghị)" : "Automatic (recommended)"}</option>
          <option value="windows">{vi ? "Windows có sẵn (không cần tải)" : "Windows built-in (no download)"}</option>
          <option value="whisper">{vi ? "Whisper trên máy (ngoại tuyến)" : "On-device Whisper (offline)"}</option>
        </select>
      </Row>
      <Row title={vi ? "Đang dùng" : "In use"} desc={<span role="status">{status}</span>}>
        <span className="row-actions">
          {plan?.hint === "enable-online-speech" && <button type="button" onClick={() => void window.island.invoke("stt:open-windows-settings")}>{vi ? "Mở cài đặt Windows" : "Open Windows settings"}</button>}
          <button type="button" disabled={busy} onClick={() => void load(true)}>{vi ? "Kiểm tra lại" : "Re-check"}</button>
        </span>
      </Row>
    </>
  );
}
