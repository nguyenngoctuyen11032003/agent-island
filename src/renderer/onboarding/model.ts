/**
 * Mô hình bước của onboarding (Prompt 16.2): máy trạng thái THUẦN, không React, không IPC.
 * Giao diện chỉ gửi hành động vào `reduce` rồi vẽ lại theo trạng thái; việc gọi IPC nằm ở onbApi.ts.
 * Sáu bước: chào + ngôn ngữ · bạn làm gì · kết nối nhanh · vị trí và độ nhạy · thử trực tiếp · tổng kết.
 */
import { langFromLocales } from "../../core/lang";
import { PRESET_IDS, DEFAULT_UI_SETTINGS, type PresetId, type Scheme } from "../../core/m7-types";

export type Lang = "vi" | "en";

export const ONB_STEPS = ["welcome", "role", "connect", "feel", "try", "done"] as const;
export type OnbStepId = (typeof ONB_STEPS)[number];
export const STEP_COUNT = ONB_STEPS.length;

/** Bước nào bỏ qua được (nút "Bỏ qua"). Bước chào không có gì để bỏ qua: chỉ "Tiếp tục". */
export const SKIPPABLE: Readonly<Record<OnbStepId, boolean>> = { welcome: false, role: true, connect: true, feel: true, try: true, done: false };

/** Thứ tự hiện trên thẻ "Kết nối nhanh". Mục nào dùng được trên máy này do connectItems.ts quyết định. */
export const CONNECT_IDS = ["autostart", "claude", "codex", "notif", "mic", "calendar", "inbox"] as const;
export type ConnectId = (typeof CONNECT_IDS)[number];
/** unset = chưa đụng tới · on = đã bật/cài · skipped = người dùng chọn "Để sau". */
export type ConnectState = "unset" | "on" | "skipped";

export const TRY_KINDS = ["notification", "meeting", "music"] as const;
export type TryKind = (typeof TRY_KINDS)[number];

/** Độ trễ rê chuột để bung island (ms): bốn mức rời rạc cho dễ chọn bằng bàn phím. */
export const DELAY_CHOICES = [60, 120, 250, 400] as const;
export type DelayChoice = (typeof DELAY_CHOICES)[number];
export const SCHEME_CHOICES: readonly Scheme[] = ["system", "dark", "light"];

export interface FeelState { delayMs: DelayChoice; sound: boolean; scheme: Scheme }

export interface OnbState {
  /** Chỉ số bước hiện tại (0..5). */
  step: number;
  /** Bước xa nhất đã tới: chỉ cho nhảy lại tới đó (không nhảy tắt về phía trước). */
  furthest: number;
  lang: Lang;
  presets: readonly PresetId[];
  /** "Bạn có dùng agent lập trình?": có = bật chức năng Agent (module agents). Mặc định theo cài đặt hiện tại (cài mới = không). */
  agents: boolean;
  /** Giá trị `agents` đã ghi thật vào cài đặt (so với `agents` để biết có cần ghi lại không). */
  agentsApplied: boolean;
  /** Khóa lựa chọn nhóm đã áp dụng thật (applyKey; để không gọi lại khi chưa đổi lựa chọn). "" = chưa áp dụng. */
  appliedKey: string;
  connect: Readonly<Record<ConnectId, ConnectState>>;
  feel: FeelState;
  tried: Readonly<Record<TryKind, boolean>>;
  skipped: readonly OnbStepId[];
  /** null = đang làm; completed = tới cuối; exited = thoát giữa chừng. Cả hai đều ghi onboarded:true. */
  outcome: null | "completed" | "exited";
}

export type OnbAction =
  | { type: "next" }
  | { type: "back" }
  | { type: "skip" }
  | { type: "goto"; index: number }
  | { type: "exit" }
  | { type: "finish" }
  | { type: "setLang"; lang: Lang }
  | { type: "togglePreset"; id: PresetId }
  | { type: "setPresets"; ids: readonly PresetId[] }
  | { type: "presetsApplied" }
  | { type: "setAgents"; value: boolean }
  | { type: "agentsApplied" }
  | { type: "setConnect"; id: ConnectId; value: ConnectState }
  | { type: "setFeel"; patch: Partial<FeelState> }
  | { type: "tried"; kind: TryKind };

// ---------------------------------------------------------------- Khởi tạo

/** Đoán ngôn ngữ từ danh sách ngôn ngữ của hệ thống (navigator.languages): vi* → vi, còn lại en. */
export function guessLanguage(locales: readonly string[] | undefined): Lang {
  return langFromLocales(locales);
}

/** Mức độ trễ gần nhất trong DELAY_CHOICES (giá trị cũ trong cài đặt có thể là số bất kỳ). */
export function nearestDelay(ms: number): DelayChoice {
  const v = Number.isFinite(ms) ? ms : DEFAULT_UI_SETTINGS.hotzone.delayMs;
  return DELAY_CHOICES.reduce((best, c) => (Math.abs(c - v) < Math.abs(best - v) ? c : best), DELAY_CHOICES[0] as DelayChoice);
}

export interface OnbInit { lang?: Lang; agents?: boolean; delayMs?: number; sound?: boolean; scheme?: Scheme; connect?: Partial<Record<ConnectId, ConnectState>> }

export function initialState(init: OnbInit = {}): OnbState {
  return {
    step: 0,
    furthest: 0,
    lang: init.lang ?? "vi",
    presets: [],
    agents: init.agents === true,
    agentsApplied: init.agents === true,
    appliedKey: "",
    connect: { autostart: "unset", claude: "unset", codex: "unset", notif: "unset", mic: "unset", calendar: "unset", inbox: "unset", ...init.connect },
    feel: { delayMs: nearestDelay(init.delayMs ?? DEFAULT_UI_SETTINGS.hotzone.delayMs), sound: init.sound ?? DEFAULT_UI_SETTINGS.urgentSound, scheme: init.scheme ?? DEFAULT_UI_SETTINGS.scheme },
    tried: { notification: false, meeting: false, music: false },
    skipped: [],
    outcome: null,
  };
}

// ---------------------------------------------------------------- Truy vấn

export const stepId = (s: OnbState): OnbStepId => ONB_STEPS[Math.min(Math.max(s.step, 0), STEP_COUNT - 1)] as OnbStepId;
export const isFirst = (s: OnbState) => s.step <= 0;
export const isLast = (s: OnbState) => s.step >= STEP_COUNT - 1;
export const isFinished = (s: OnbState) => s.outcome !== null;
export const canBack = (s: OnbState) => !isFinished(s) && !isFirst(s);
export const canSkip = (s: OnbState) => !isFinished(s) && SKIPPABLE[stepId(s)];
/** Chuỗi chọn preset (theo thứ tự chuẩn PRESET_IDS, ổn định để so sánh). */
export const presetKey = (ids: readonly PresetId[]) => PRESET_IDS.filter((p) => ids.includes(p)).join(",");
/** Khóa của lựa chọn đang có. Nhóm Lập trình kéo theo phần Agent nên câu trả lời "không dùng agent" cũng nằm trong khóa. */
const applyKey = (s: OnbState) => presetKey(s.presets) + (s.presets.includes("coder") && !s.agents ? "|no-agents" : "");
/** Có cần gọi applyPreset không (khác lần đã áp dụng; bỏ hết nhóm đã áp cũng là thay đổi). */
export const needsPresetApply = (s: OnbState) => applyKey(s) !== s.appliedKey;
/** Các nhóm đã ghi thật vào cài đặt. */
export const appliedPresets = (s: OnbState): readonly PresetId[] => { const ids = s.appliedKey.split("|")[0]!.split(","); return PRESET_IDS.filter((p) => ids.includes(p)); };
/** Có cần ghi lựa chọn "dùng agent lập trình" khi rời bước "Bạn làm gì?" không (đã đổi so với cài đặt). */
export const needsAgentsApply = (s: OnbState) => s.agents !== s.agentsApplied;
export const triedCount = (s: OnbState) => TRY_KINDS.filter((k) => s.tried[k]).length;

export interface Progress { current: number; total: number; ratio: number }
/** Tiến độ "1/5": current đếm từ 1; ratio dùng cho thanh (0..1). */
export function progress(s: OnbState): Progress {
  const current = Math.min(Math.max(s.step, 0), STEP_COUNT - 1) + 1;
  return { current, total: STEP_COUNT, ratio: isFinished(s) ? 1 : current / STEP_COUNT };
}

/** Bản vá cài đặt khi xong hoặc thoát: luôn đánh dấu đã làm quen để không hiện lại lần sau (vào lại từ Cài đặt). */
export function finishPatch(_s: OnbState): { onboarded: true } { return { onboarded: true }; }

/** Bản vá cho mảnh `ui` (hotzone/scheme; âm thanh lưu ở `settings.sound` cấp gốc, xem StepFeel) từ các lựa chọn bước "Vị trí và độ nhạy". */
export function uiPatchFromFeel(patch: Partial<FeelState>, current: { hotzone: { widthPx: number; heightPx: number; delayMs: number } }) {
  const out: Record<string, unknown> = {};
  if (patch.delayMs !== undefined) out.hotzone = { ...current.hotzone, delayMs: patch.delayMs };
  if (patch.scheme !== undefined) out.scheme = patch.scheme;
  return out;
}

// ---------------------------------------------------------------- Bộ giảm trạng thái

const without = (list: readonly OnbStepId[], id: OnbStepId) => list.filter((x) => x !== id);

function goTo(s: OnbState, index: number): OnbState {
  const step = Math.min(Math.max(index, 0), STEP_COUNT - 1);
  return { ...s, step, furthest: Math.max(s.furthest, step) };
}

export function reduce(s: OnbState, a: OnbAction): OnbState {
  if (s.outcome !== null) return s; // đã xong/thoát: đóng băng
  switch (a.type) {
    case "next": {
      if (isLast(s)) return s; // bước cuối kết thúc bằng "finish"
      const id = stepId(s);
      return goTo({ ...s, skipped: without(s.skipped, id) }, s.step + 1);
    }
    case "back": return isFirst(s) ? s : goTo(s, s.step - 1);
    case "skip": {
      if (!canSkip(s)) return s;
      const id = stepId(s);
      // Bỏ qua bước nhóm = giữ nguyên cài đặt: lựa chọn chưa ghi trở về đúng điều đã ghi, để các bước sau và Tổng kết không nói sai.
      const kept = id === "role" ? { ...s, presets: appliedPresets(s), agents: s.agentsApplied } : s;
      const marked = { ...kept, skipped: s.skipped.includes(id) ? s.skipped : [...s.skipped, id] };
      return isLast(s) ? { ...marked, outcome: "completed" } : goTo(marked, s.step + 1);
    }
    case "goto": return a.index <= s.furthest ? goTo(s, a.index) : s;
    case "exit": return { ...s, outcome: "exited" };
    case "finish": return isLast(s) ? { ...s, skipped: without(s.skipped, stepId(s)), outcome: "completed" } : s;
    case "setLang": return a.lang === s.lang ? s : { ...s, lang: a.lang };
    case "togglePreset": {
      if (!PRESET_IDS.includes(a.id)) return s;
      const presets = s.presets.includes(a.id) ? s.presets.filter((p) => p !== a.id) : PRESET_IDS.filter((p) => p === a.id || s.presets.includes(p));
      // Chọn nhóm "Lập trình" = có dùng agent lập trình (bỏ chọn nhóm không tự tắt: người dùng đã chọn ở câu hỏi riêng).
      return { ...s, presets, agents: s.agents || (a.id === "coder" && presets.includes("coder")) };
    }
    case "setPresets": {
      const presets = PRESET_IDS.filter((p) => a.ids.includes(p));
      return presetKey(presets) === presetKey(s.presets) ? s : { ...s, presets, agents: s.agents || presets.includes("coder") };
    }
    case "presetsApplied": return { ...s, appliedKey: applyKey(s) };
    case "setAgents": return s.agents === a.value ? s : { ...s, agents: a.value };
    case "agentsApplied": return s.agentsApplied === s.agents ? s : { ...s, agentsApplied: s.agents };
    case "setConnect": return s.connect[a.id] === a.value ? s : { ...s, connect: { ...s.connect, [a.id]: a.value } };
    case "setFeel": {
      const delayMs = a.patch.delayMs !== undefined ? nearestDelay(a.patch.delayMs) : s.feel.delayMs;
      const scheme = a.patch.scheme !== undefined && SCHEME_CHOICES.includes(a.patch.scheme) ? a.patch.scheme : s.feel.scheme;
      return { ...s, feel: { delayMs, scheme, sound: a.patch.sound ?? s.feel.sound } };
    }
    case "tried": return s.tried[a.kind] ? s : { ...s, tried: { ...s.tried, [a.kind]: true } };
  }
}

export function replay(actions: readonly OnbAction[], init?: OnbInit): OnbState {
  return actions.reduce(reduce, initialState(init));
}

// ---------------------------------------------------------------- Đo "đường tối thiểu"

/** Chuỗi hành động ít nhất để xong: chọn một nhóm rồi bấm Tiếp tục ở mọi bước (7 thao tác). */
export const MINIMAL_PATH: readonly OnbAction[] = [
  { type: "next" }, // chào → bạn làm gì
  { type: "togglePreset", id: "coder" },
  { type: "next" }, // → kết nối
  { type: "next" }, // → vị trí và độ nhạy
  { type: "next" }, // → thử trực tiếp
  { type: "next" }, // → tổng kết
  { type: "finish" },
];
/** Đường rút gọn hơn nữa: bỏ qua mọi thứ (không chọn nhóm), tới tổng kết rồi bấm Bắt đầu = 6 thao tác. */
export const SKIP_ALL_PATH: readonly OnbAction[] = [{ type: "next" }, { type: "skip" }, { type: "skip" }, { type: "skip" }, { type: "skip" }, { type: "finish" }];

/**
 * Ước lượng thời gian (giây) theo MÔ HÌNH, không phải đo người thật: mỗi thao tác tốn CLICK_S, mỗi bước đã tới tốn
 * thời gian đọc READ_S[bước]. Dùng để chứng minh khả năng "dưới 3 phút" (180 s) cho đường tối thiểu và đường điển hình.
 */
export const CLICK_S = 3;
export const READ_S: Readonly<Record<OnbStepId, number>> = { welcome: 8, role: 15, connect: 30, feel: 15, try: 30, done: 10 };
export const TARGET_S = 180;
export function estimateSeconds(actions: readonly OnbAction[], init?: OnbInit): number {
  const end = replay(actions, init);
  const reading = ONB_STEPS.slice(0, end.furthest + 1).reduce((sum, id) => sum + READ_S[id], 0);
  return actions.length * CLICK_S + reading;
}
