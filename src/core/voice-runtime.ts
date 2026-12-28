/**
 * "Bộ nhận dạng có CHẠY được trên máy này không" (thuần, dùng chung cho main và giao diện).
 *
 * Bản whisper.cpp tải từ GitHub cần thư viện Microsoft Visual C++ 2015–2022 (VCOMP140.DLL…), mà Windows mới cài không có sẵn: exe thoát ngay
 * với 0xC0000135, không in gì. Trước đây app chỉ kiểm tệp có tồn tại nên vẫn báo "sẵn sàng" và nói trực tiếp nghe mãi không trả lời.
 */

/** Lỗi nhận dạng có kiểu, đi qua IPC `voice:transcribe` ({ ok: false, code }). */
export type SttErrorCode = "runtime-missing" | "runtime-broken" | "not-installed" | "bad-audio" | "timeout" | "stt-failed";
/** "unknown" = chưa thử xong: KHÔNG chặn gì. "missing" = thiếu thư viện (sửa được); "broken" = không chạy được vì lý do khác. */
export type RuntimeState = "unknown" | "ok" | "missing" | "broken";
export type RepairStep = "download" | "verify" | "install";
export type RepairProblem = "download" | "signature" | "cancelled" | "install" | "reboot" | "still-broken";
export interface RuntimeStatus {
  state: RuntimeState;
  /** Mã thoát (0xC0000135…) hoặc mã lỗi lúc khởi chạy (EPERM…). */
  code?: string;
  /** Đang sửa (tải → kiểm chữ ký → cài). */
  repairing?: { step: RepairStep; pct: number };
  /** Lần sửa gần nhất không thành. */
  problem?: { kind: RepairProblem; code?: string };
}

/** STATUS_DLL_NOT_FOUND và STATUS_ENTRYPOINT_NOT_FOUND (bản thư viện cũ): cài Visual C++ Redistributable là hết. */
const MISSING_RUNTIME = new Set([0xc0000135, 0xc0000139]);

/** Node trả mã NTSTATUS dạng không dấu, một số nơi dạng có dấu: chuẩn hoá về không dấu. */
export const isMissingRuntimeExit = (exit: number | null | undefined): boolean => typeof exit === "number" && MISSING_RUNTIME.has(exit >>> 0);

export function formatExit(exit: number | string | null | undefined): string {
  if (typeof exit === "string") return exit;
  if (typeof exit !== "number") return "?";
  const u = exit >>> 0;
  return u > 0xffff ? `0x${u.toString(16).toUpperCase()}` : String(u);
}

export const runtimeBroken = (r: RuntimeStatus | undefined): boolean => r?.state === "missing" || r?.state === "broken";

/**
 * Hạn tổng của một lượt nhận dạng ở main: quá hạn thì tắt tiến trình whisper đang làm, để lượt sau không xếp hàng sau nó.
 * Máy chỉ có CPU đo được 20–35 s một lượt, có thể tới ba lượt, lúc bận còn chậm hơn. Giao diện chờ lâu hơn hạn này.
 */
export const STT_DEADLINE_MS = 150_000;

/** Còn gì để gỡ: đã sẵn sàng, hoặc tệp đã tải nhưng Windows không chạy được (vẫn chiếm hàng trăm MB). */
export const voiceRemovable = (v: { ready: boolean; installing?: boolean; runtime?: RuntimeStatus } | null | undefined): boolean =>
  !!v && (v.ready || (!v.installing && runtimeBroken(v.runtime)));

type L = "vi" | "en";
const STEP: Record<RepairStep, Record<L, string>> = {
  download: { vi: "Đang tải bản cài từ Microsoft…", en: "Downloading the installer from Microsoft…" },
  verify: { vi: "Đang kiểm tra chữ ký của Microsoft…", en: "Checking Microsoft's signature…" },
  install: { vi: "Đang cài. Bấm “Có” khi Windows hỏi quyền quản trị.", en: "Installing. Choose “Yes” when Windows asks for permission." },
};

function problemText(p: NonNullable<RuntimeStatus["problem"]>, lang: L): string {
  const vi = lang === "vi", c = p.code ? (vi ? ` (mã ${p.code})` : ` (code ${p.code})`) : "";
  switch (p.kind) {
    case "download": return vi ? "Không tải được bản cài. Kiểm tra mạng rồi thử lại." : "Couldn't download the installer. Check your connection and try again.";
    case "signature": return vi ? "Tệp tải về không có chữ ký hợp lệ của Microsoft nên đã không chạy." : "The downloaded file isn't validly signed by Microsoft, so it was not run.";
    case "cancelled": return vi ? "Bạn chưa cho phép cài (hộp thoại Windows đã bị đóng)." : "Installation wasn't allowed (the Windows prompt was dismissed).";
    case "install": return vi ? `Cài đặt không thành công${c}.` : `Installation failed${c}.`;
    case "reboot": return vi ? "Đã cài. Khởi động lại máy để hoàn tất." : "Installed. Restart your PC to finish.";
    default: return vi ? `Đã cài nhưng bộ nhận dạng vẫn chưa chạy được${c}.` : `Installed, but speech recognition still can't run${c}.`;
  }
}

/** Chữ cho thẻ Live, Cài đặt giọng nói và Thử mic. null = không có gì để báo. */
export function runtimeText(r: RuntimeStatus | undefined, lang: L): { text: string; button: string; busy: string | null } | null {
  if (!r || (!runtimeBroken(r) && !r.repairing)) return null;
  const vi = lang === "vi";
  const base = r.state === "broken"
    ? (vi ? `Không chạy được bộ nhận dạng giọng nói trên máy này (mã ${r.code ?? "?"}). Windows hoặc phần mềm diệt virus có thể đang chặn tệp whisper.`
      : `Speech recognition can't run on this PC (code ${r.code ?? "?"}). Windows or antivirus software may be blocking the whisper files.`)
    : (vi ? "Chưa nghe được: máy thiếu thư viện Microsoft Visual C++ 2015–2022 (x64) mà bộ nhận dạng giọng nói cần. Bấm nút để tải bản chính thức từ Microsoft và cài; Windows sẽ hỏi quyền quản trị."
      : "Can't listen yet: this PC is missing the Microsoft Visual C++ 2015–2022 (x64) runtime that speech recognition needs. Use the button to download it from Microsoft and install it; Windows will ask for permission.");
  const button = r.state === "broken" ? (vi ? "Kiểm tra lại" : "Check again") : r.problem ? (vi ? "Thử lại" : "Retry") : (vi ? "Sửa ngay" : "Fix now");
  return { text: r.problem ? `${base} ${problemText(r.problem, lang)}` : base, button, busy: r.repairing ? `${STEP[r.repairing.step][lang]}${r.repairing.step === "download" && r.repairing.pct ? ` ${r.repairing.pct}%` : ""}` : null };
}

/** Một câu cho caption/thông báo khi một lượt nói không nhận dạng được. */
export function sttErrorText(code: SttErrorCode | undefined, lang: L): string {
  const vi = lang === "vi";
  switch (code) {
    case "runtime-missing": return vi ? "Chưa nghe được: máy thiếu Microsoft Visual C++ 2015–2022. Bấm “Sửa ngay” ở màn nói trực tiếp hoặc trong Cài đặt › Giọng nói." : "Can't listen: Microsoft Visual C++ 2015–2022 is missing. Use “Fix now” on the voice screen or in Settings › Voice.";
    case "runtime-broken": return vi ? "Không chạy được bộ nhận dạng giọng nói trên máy này. Xem Cài đặt › Giọng nói." : "Speech recognition can't run on this PC. See Settings › Voice.";
    case "not-installed": return vi ? "Chưa cài nhận dạng giọng nói. Vào Cài đặt › Giọng nói để tải." : "Speech recognition isn't installed. Download it in Settings › Voice.";
    case "timeout": return vi ? "Nhận dạng quá lâu nên đã bỏ qua. Bạn nói lại nhé." : "Recognition took too long and was skipped. Please say it again.";
    default: return vi ? "Không nhận dạng được câu vừa rồi. Bạn nói lại nhé." : "Couldn't recognize that. Please say it again.";
  }
}
