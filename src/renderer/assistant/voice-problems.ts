import type { EngineHint, EnginePlan, VoiceFailure } from "../../core/voice-engine";

import type { useT } from "../i18n";
type T = ReturnType<typeof useT>;

/** Thông báo thân thiện + cách khắc phục cho từng loại lỗi giọng nói. */
export function failureText(t: T, f: VoiceFailure): string {
  switch (f) {
    case "mic-missing": return t("assistant.micMissing");
    case "mic-denied": return t("assistant.micDenied");
    case "offline": return t("assistant.vErrOffline");
    case "download-failed": return t("assistant.vErrDownload");
    case "privacy-off": return t("assistant.vHintEnableOnline");
    case "lang-missing": return t("assistant.vHintInstallLang");
    default: return t("assistant.vErrUnknown");
  }
}

/** Lời nhắn khi chưa có engine nào dùng được (bấm mic lúc whisper còn đang tải...). */
export function hintText(t: T, hint: EngineHint | undefined, pct?: number): string {
  switch (hint) {
    case "downloading": return t("assistant.vHintDownloading").replace("{x}", `${Math.round(pct ?? 0)}%`);
    case "enable-online-speech": return t("assistant.vHintEnableOnline");
    case "install-language": return t("assistant.vHintInstallLang");
    case "windows-failed": return t("assistant.vHintWinFailed");
    default: return t("assistant.vHintDownload");
  }
}

export type SttPlan = EnginePlan & { pref: string; windowsReason?: string; lang: "vi" | "en" };
