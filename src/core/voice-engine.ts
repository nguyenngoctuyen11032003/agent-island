/**
 * Chọn engine nhận dạng giọng nói + ghép kết quả tạm/cuối + định dạng chữ đọc chính tả. Thuần logic, không đụng Electron/Node.
 *
 * Hai engine:
 *  - "windows": nhận dạng có sẵn của Windows (Windows.Media.SpeechRecognition). Không phải tải, có chữ tạm khi đang nói.
 *    Điều kiện: (1) Windows có gói giọng nói của ngôn ngữ đó (tiếng Việt thường KHÔNG có sẵn nếu Windows đặt tiếng Anh),
 *    (2) người dùng đã bật "Nhận dạng giọng nói trực tuyến" của Windows (âm thanh đi qua dịch vụ Microsoft).
 *  - "whisper": whisper.cpp chạy hoàn toàn trên máy, chính xác cao, riêng tư; cần tải mô hình một lần.
 */
export type VoiceEnginePref = "auto" | "windows" | "whisper";
export type EngineId = "windows" | "whisper" | "none";

/** Vì sao engine Windows không dùng được (rỗng = dùng được). */
export type WinSttReason = "lang" | "privacy" | "helper" | "mic" | "platform";
export interface WinSttInfo { available: boolean; reason?: WinSttReason }

export interface EngineInput {
  pref: VoiceEnginePref;
  whisper: { ready: boolean; installing: boolean };
  /** null = chưa kiểm tra (coi như chưa dùng được, không chặn). */
  windows: WinSttInfo | null;
}

/** Gợi ý hiện cho người dùng (khóa i18n do giao diện ánh xạ). */
export type EngineHint = "downloading" | "download" | "enable-online-speech" | "install-language" | "fallback-whisper" | "windows-failed";

export interface EnginePlan {
  engine: EngineId;
  /** Đang dùng tạm trong lúc engine chính còn đang tải. */
  interim: boolean;
  /** Âm thanh có đi qua dịch vụ đám mây (Microsoft) không: giao diện phải ghi rõ. */
  cloud: boolean;
  hint?: EngineHint;
}

const none = (hint: EngineHint): EnginePlan => ({ engine: "none", interim: false, cloud: false, hint });
const whisperPlan = (hint?: EngineHint): EnginePlan => ({ engine: "whisper", interim: false, cloud: false, ...(hint ? { hint } : {}) });
const winPlan = (interim: boolean): EnginePlan => ({ engine: "windows", interim, cloud: true });

/** Gợi ý khi engine Windows không dùng được (chỉ khi người dùng muốn dùng nó). */
function winHint(w: WinSttInfo | null): EngineHint {
  if (w?.reason === "privacy") return "enable-online-speech";
  if (w?.reason === "lang") return "install-language";
  return "windows-failed";
}

/**
 * - Tự động: whisper đã tải → whisper (riêng tư, chính xác); chưa tải mà Windows dùng được → Windows (tạm, tới khi whisper xong);
 *   không có gì → chờ tải (hint "downloading"/"download").
 * - Windows: dùng Windows; không được thì whisper nếu có; không có nữa thì hướng dẫn bật.
 * - Whisper: chỉ whisper; chưa tải thì chờ tải.
 */
export function pickEngine(i: EngineInput): EnginePlan {
  const winOk = !!i.windows?.available;
  const waitHint: EngineHint = i.whisper.installing ? "downloading" : "download";
  if (i.pref === "whisper") return i.whisper.ready ? whisperPlan() : none(waitHint);
  if (i.pref === "windows") {
    if (winOk) return winPlan(false);
    if (i.whisper.ready) return whisperPlan("fallback-whisper");
    return none(winHint(i.windows));
  }
  if (i.whisper.ready) return whisperPlan();
  if (winOk) return { ...winPlan(true), hint: i.whisper.installing ? "downloading" : "download" };
  return none(waitHint);
}

/* ------------------------------------------------------------------ chữ tạm / chữ cuối ------------------------------------------------------------------ */

/**
 * Ghép kết quả của engine phát liên tục (Windows): mỗi cụm nói xong là một "final", đang nói dở là "partial".
 * Văn bản hiện = các final + partial hiện tại. final trùng cụm trước (engine bắn lại) bị bỏ.
 */
export class TranscriptAcc {
  private finals: string[] = [];
  private partial = "";
  pushPartial(t: string): void { this.partial = clean(t); }
  pushFinal(t: string): void {
    const c = clean(t);
    this.partial = "";
    if (!c) return;
    if (this.finals.length && norm(this.finals[this.finals.length - 1]!) === norm(c)) return;
    this.finals.push(c);
  }
  /** Chữ đang hiện (cả phần tạm). */
  text(): string { return [...this.finals, this.partial].filter(Boolean).join(" "); }
  /** Chữ đã chốt (không có phần tạm): dùng khi dừng. Phần tạm dở dang vẫn được giữ lại nếu không có final nào. */
  finalText(): string { return this.finals.length ? this.finals.join(" ") : this.partial; }
  reset(): void { this.finals = []; this.partial = ""; }
}
const clean = (s: string) => s.replace(/\s+/g, " ").trim();
const norm = (s: string) => s.toLowerCase().replace(/[.,!?;:…]+$/g, "").trim();

/* ------------------------------------------------------------------ định dạng chữ đọc chính tả ------------------------------------------------------------------ */

/**
 * Chữ dọn cho ô nhập: bỏ khoảng trắng thừa, bỏ khoảng trắng TRƯỚC dấu câu, viết hoa đầu câu (nhận diện cả chữ có dấu tiếng Việt).
 * Không tự thêm dấu chấm cuối: người dùng còn sửa/ nối thêm.
 */
export function formatDictation(raw: string): string {
  let t = raw.replace(/\s+/g, " ").trim();
  if (!t) return "";
  t = t.replace(/\s+([,.;:!?…])/g, "$1");
  t = t.replace(/(^|[.!?…]\s+)(\p{Ll})/gu, (_m, p: string, c: string) => p + c.toUpperCase());
  return t;
}

/** Nối chữ vừa nói vào nội dung có sẵn trong ô: cách một khoảng, viết hoa nếu câu trước đã kết thúc. */
export function appendDictation(existing: string, spoken: string): string {
  const add = formatDictation(spoken);
  if (!add) return existing;
  const base = existing.replace(/\s+$/, "");
  if (!base) return add;
  const ended = /[.!?…]$/.test(base);
  // Đang giữa câu: chữ mới viết thường (trừ khi là cả cụm viết hoa như tên riêng/viết tắt).
  const first = add[0]!;
  const body = ended || /^\p{Lu}{2,}/u.test(add) || !/\p{Lu}/u.test(first) ? add : lowerFirstUnlessName(add);
  return `${base} ${body}`;
}
function lowerFirstUnlessName(s: string): string {
  // Từ đầu có chữ hoa ở giữa (iPhone, GitHub) hoặc cả từ viết hoa: giữ nguyên.
  const w = s.split(" ")[0]!;
  if (/\p{Lu}/u.test(w.slice(1))) return s;
  return s[0]!.toLowerCase() + s.slice(1);
}

/* ------------------------------------------------------------------ lỗi thân thiện ------------------------------------------------------------------ */

/** Loại lỗi để giao diện hiện cách khắc phục (khóa i18n do giao diện ánh xạ). */
export type VoiceFailure = "mic-missing" | "mic-denied" | "offline" | "lang-missing" | "privacy-off" | "download-failed" | "unknown";

/** Phân loại thông báo lỗi thô (từ helper Windows, whisper, getUserMedia, fetch) thành loại lỗi có hướng dẫn khắc phục. */
export function classifyVoiceError(msg: string): VoiceFailure {
  const m = msg.toLowerCase();
  if (/privacy|riêng tư|0x80045509/.test(m)) return "privacy-off";
  if (/lang-unavailable|language.*(not|unsupported)|compile:/.test(m)) return "lang-missing";
  if (/notfounderror|no (audio|microphone|mic)\b|requested device not found|không có mic|0xc00d36c4/.test(m)) return "mic-missing";
  if (/denied|notallowederror|permission|quyền|0x80070005/.test(m)) return "mic-denied";
  if (/tải thất bại|download failed|sha-256/.test(m)) return "download-failed";
  if (/fetch failed|enotfound|econnreset|etimedout|econnrefused|network|offline/.test(m)) return "offline";
  return "unknown";
}

/** Lý do engine Windows không chạy được → loại lỗi. */
export function failureOfReason(r: string | undefined): VoiceFailure {
  return r === "privacy" ? "privacy-off" : r === "lang" ? "lang-missing" : r === "mic" ? "mic-denied" : "unknown";
}

/**
 * Giảm số lần render của giao diện khi vẽ mức mic: làm tròn theo bậc và tối thiểu `minGapMs` giữa hai lần báo
 * (mic báo ~15 lần/giây, mỗi lần setState làm cả khung trợ lý dựng lại). Về 0 luôn được báo ngay để biểu tượng hạ xuống.
 */
export class LevelGate {
  private last = -1;
  private at = -1e9;
  constructor(private steps = 12, private minGapMs = 80) {}
  /** Trả giá trị cần setState, hoặc null nếu bỏ qua. */
  push(level: number, nowMs: number): number | null {
    const q = Math.round(Math.max(0, Math.min(1, level)) * this.steps) / this.steps;
    if (q === this.last) return null;
    if (q !== 0 && nowMs - this.at < this.minGapMs) return null;
    this.last = q; this.at = nowMs;
    return q;
  }
}
