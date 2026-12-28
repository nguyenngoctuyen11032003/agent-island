import { useCallback, useEffect, useMemo, useReducer, useRef, useState, type KeyboardEvent } from "react";
import { DEFAULT_UI_SETTINGS, type UiSettings } from "../core/m7-types";
import { Button } from "./design";
import type { OnbSettingsView, StepCtx } from "./onboarding/ctx";
import { tr, type OnbKey } from "./onboarding/i18n";
import { canBack, canSkip, finishPatch, guessLanguage, initialState, isFirst, isLast, needsAgentsApply, needsPresetApply, ONB_STEPS, progress, reduce, type OnbInit } from "./onboarding/model";
import { createOnbApi, type OnbApi } from "./onboarding/onbApi";
import { CallStatus, STEP_NAME_KEY } from "./onboarding/parts";
import { StepConnect } from "./onboarding/StepConnect";
import { StepDone } from "./onboarding/StepDone";
import { StepFeel } from "./onboarding/StepFeel";
import { StepRole } from "./onboarding/StepRole";
import { StepTry } from "./onboarding/StepTry";
import { StepWelcome } from "./onboarding/StepWelcome";
import { useCall } from "./onboarding/useCall";
import "./onboarding/onboarding.css";

/** Phần dữ liệu của Cài đặt mà onboarding dùng (tương thích kiểu `Data` trong Settings.tsx). */
interface D {
  settings: { language: "vi" | "en"; languageAuto?: boolean; sound?: boolean; hotkey: string; launcherHotkey?: string; assistantHotkey?: string; voiceHotkey?: string; autostart?: boolean; modules: Record<string, boolean>; features?: Record<string, Record<string, unknown> | undefined>; onboarded?: boolean; display?: "primary" | "cursor" | number };
  hooks: { installed: boolean; error?: string; needsNode?: boolean };
}

const TITLE_KEY: readonly OnbKey[] = ["wTitle", "rTitle", "cTitle", "fTitle", "tTitle", "dTitle"];

function readView(d: D): OnbSettingsView {
  const s = d.settings;
  const nf = (s.features?.notifications ?? {}) as { mirrorWindows?: boolean };
  const raw = (s.features?.ui ?? {}) as Partial<UiSettings>;
  const ui: UiSettings = { ...DEFAULT_UI_SETTINGS, ...raw, hotzone: { ...DEFAULT_UI_SETTINGS.hotzone, ...(raw.hotzone ?? {}) } };
  return { sound: s.sound !== false, language: s.language, hotkey: s.hotkey ?? "", display: s.display ?? "primary", notifOn: s.modules.notifications === true && nf.mirrorWindows === true, claudeHookInstalled: d.hooks.installed && !d.hooks.needsNode, ui, autostart: s.autostart !== false, modules: s.modules, hotkeys: { launcher: s.launcherHotkey ?? "", assistant: s.assistantHotkey ?? "", voice: s.voiceHotkey ?? "" } };
}

/** Ngôn ngữ của hệ thống (navigator.languages): vi* → vi, còn lại en. */
const systemLang = () => guessLanguage(typeof navigator !== "undefined" ? navigator.languages ?? [navigator.language] : []);

function initFrom(view: OnbSettingsView, first: boolean, d0: { languageAuto?: boolean }): OnbInit {
  return {
    // Lần đầu (chưa làm quen): đoán theo hệ thống (16.2 bước 1). Làm lại từ Cài đặt: giữ ngôn ngữ người dùng đã chọn.
    // Chưa có chế độ languageAuto (cấu hình rất cũ): đoán theo hệ thống. Có rồi thì main đã chốt ngôn ngữ (theo Windows hoặc lựa chọn của người dùng): dữ liệu cũ không bị ghi đè.
    lang: first && d0.languageAuto === undefined ? systemLang() : view.language,
    agents: view.modules.agents === true,
    delayMs: view.ui.hotzone.delayMs,
    sound: view.sound,
    scheme: view.ui.scheme,
    connect: { notif: view.notifOn ? "on" : "unset", claude: view.claudeHookInstalled ? "on" : "unset" },
  };
}

const prefersLight = () => typeof window !== "undefined" && typeof window.matchMedia === "function" && window.matchMedia("(prefers-color-scheme: light)").matches;

/**
 * Onboarding lần đầu (Prompt 16.2): sáu bước, xong dưới 3 phút. Mô hình bước thuần ở onboarding/model.ts;
 * file này chỉ là khung: tiến độ, điều hướng, focus + thông báo bước mới, thoát/hoàn tất.
 * `done` = nơi nhúng ghi `onboarded:true` rồi đóng màn này (Settings.tsx); `api` cho phép thay bằng bản giả khi thử.
 */
export function Onboarding({ d, reload, done, openSettings, api: apiProp }: { d: D; reload(): void; done(): void | Promise<void>; openSettings?: (page: string) => void; api?: OnbApi }) {
  const api = useMemo(() => apiProp ?? createOnbApi(), [apiProp]);
  const view = readView(d);
  const [first] = useState(() => d.settings.onboarded !== true);
  const [state, dispatch] = useReducer(reduce, view, (v) => initialState(initFrom(v, first, d.settings)));
  const lang = state.lang;
  const t = useCallback((key: OnbKey, vars?: Record<string, string | number>) => tr(lang, key, vars), [lang]);

  const save = useCallback(async (patch: Record<string, unknown>) => { try { await api.setSettings(patch); } finally { reload(); } }, [api, reload]);
  // "Mở Cài đặt › …" từ một thẻ: thoát hướng dẫn (ghi onboarded:true) rồi mới chuyển trang, nên ghi nhớ trang đích cho tới khi `done` xong.
  const leaveTo = useRef<string | null>(null);
  const openPage = useCallback((page: string) => { leaveTo.current = page; dispatch({ type: "exit" }); }, []);
  const ctx: StepCtx = { lang, t, state, dispatch, api, view, save, reload, ...(openSettings ? { openSettings: openPage } : {}) };

  // Lần đầu mà ngôn ngữ đoán khác cài đặt: lưu ngay để giao diện cả app cùng ngôn ngữ (đổi được ở bước 1). Chỉ một lần.
  // Đang ở chế độ "Theo Windows" (languageAuto, mặc định cài mới) thì main đã resolve theo hệ thống: KHÔNG ghi languageAuto:false (sẽ tắt việc đi theo Windows).
  const guessedSaved = useRef(false);
  useEffect(() => {
    if (!first || guessedSaved.current || d.settings.languageAuto === true || state.lang === d.settings.language) return;
    guessedSaved.current = true;
    void api.setSettings({ language: state.lang, languageAuto: false }).then(reload, () => undefined);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const prog = progress(state);
  const name = t(STEP_NAME_KEY[state.step] ?? "stepWelcome");

  // Đổi bước: đưa focus vào tiêu đề bước mới và báo cho trình đọc màn hình (aria-live polite).
  const heading = useRef<HTMLHeadingElement>(null);
  const [announce, setAnnounce] = useState("");
  useEffect(() => {
    heading.current?.focus();
    setAnnounce("");
    const h = setTimeout(() => setAnnounce(tr(lang, "announce", { n: prog.current, total: prog.total, name })), 30);
    return () => clearTimeout(h);
    // lang/name đổi cùng bước; chỉ chạy lại khi đổi bước.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [state.step]);

  // Áp preset khi rời bước "Bạn làm gì?" (chỉ khi đã chọn và khác lần đã áp dụng). Lỗi thì ở lại, nói rõ, cho thử lại hoặc bỏ qua.
  // Cũng ghi câu trả lời "Bạn có dùng agent lập trình?" (module agents): có = bật chức năng Agent; không đổi so với cài đặt thì không ghi.
  const writeRole = async () => {
    if (needsPresetApply(state)) { await api.applyPreset(state.presets, { agents: state.agents }); dispatch({ type: "presetsApplied" }); }
    if (needsAgentsApply(state)) { await api.setSettings({ modules: { agents: state.agents } }); dispatch({ type: "agentsApplied" }); }
  };
  const apply = useCall(async () => { await writeRole(); reload(); }, { fallback: t("rApplyErr"), unavailable: t("tryUnavailable") });
  /** Đi tới bước `index` (nút Tiếp tục hoặc danh sách bước): qua khỏi bước nhóm mà còn lựa chọn chưa ghi thì ghi trước, để thẻ kết nối và Tổng kết đúng với cài đặt thật. */
  const goForward = useCallback(async (index: number) => {
    if (state.outcome) return;
    if (index > ONB_STEPS.indexOf("role") && (needsPresetApply(state) || needsAgentsApply(state))) { const r = await apply.run(); if (!r.ok) return; }
    dispatch(index === state.step + 1 ? { type: "next" } : { type: "goto", index });
  }, [state, apply]);
  const goNext = useCallback(async () => {
    if (state.outcome) return;
    if (isLast(state)) { dispatch({ type: "finish" }); return; }
    await goForward(state.step + 1);
  }, [state, goForward]);

  // Xong hoặc thoát: ghi `onboarded:true` rồi đóng. Lỗi thì giữ màn, cho thử lại.
  const finishCall = useCall(async () => { await writeRole(); await api.setSettings({ ...finishPatch(state) }); await done(); const page = leaveTo.current; leaveTo.current = null; if (page) openSettings?.(page); }, { fallback: t("finishErr") });
  const { run: runFinish } = finishCall;
  useEffect(() => { if (state.outcome) void runFinish(); }, [state.outcome, runFinish]);

  const onKeyDown = (e: KeyboardEvent) => {
    if (e.nativeEvent.isComposing || !e.altKey || e.ctrlKey || e.metaKey) return;
    if (e.key === "ArrowRight") { e.preventDefault(); void goNext(); }
    else if (e.key === "ArrowLeft" && canBack(state)) { e.preventDefault(); dispatch({ type: "back" }); }
  };

  const scheme = state.feel.scheme === "system" ? (prefersLight() ? "light" : "dark") : state.feel.scheme;
  const finishing = state.outcome !== null;
  const body = [<StepWelcome key="w" ctx={ctx} />, <StepRole key="r" ctx={ctx} />, <StepConnect key="c" ctx={ctx} />, <StepFeel key="f" ctx={ctx} />, <StepTry key="t" ctx={ctx} />, <StepDone key="d" ctx={ctx} />][state.step];
  const stepLabel = (i: number) => t(STEP_NAME_KEY[i] ?? "stepWelcome");

  return (
    <div className="ob" data-scheme={scheme} onKeyDown={onKeyDown} aria-label={t("title")} role="region">
      <header className="ob-head">
        <div className="ob-head-row">
          <p className="ob-brand">{t("title")}</p>
          <span className="ob-count ai-num" aria-hidden="true">{prog.current}/{prog.total}</span>
          <Button variant="ghost" size="sm" icon="x" disabled={finishing} onClick={() => dispatch({ type: "exit" })} title={t("exitHint")}>{t("exit")}</Button>
        </div>
        <div className="ob-bar" role="progressbar" aria-label={t("progressLabel")} aria-valuemin={1} aria-valuemax={prog.total} aria-valuenow={prog.current}
          aria-valuetext={t("announce", { n: prog.current, total: prog.total, name })}>
          <span className="ob-bar-fill" style={{ transform: `scaleX(${prog.ratio})` }} />
        </div>
        <ol className="ob-steps" aria-label={t("progressLabel")}>
          {ONB_STEPS.map((sid, i) => {
            const cur = i === state.step;
            const reachable = i <= state.furthest && !finishing;
            return (
              <li key={sid} className={`ob-stepitem${cur ? " is-cur" : ""}${i < state.step ? " is-past" : ""}`}>
                <button type="button" className="ob-stepbtn" disabled={!reachable || cur} aria-current={cur ? "step" : undefined} aria-label={`${i + 1}. ${stepLabel(i)}`}
                  onClick={() => (i > state.step ? void goForward(i) : dispatch({ type: "goto", index: i }))}>
                  <span className="ob-stepnum" aria-hidden="true">{i + 1}</span><span className="ob-stepname">{stepLabel(i)}</span>
                </button>
              </li>
            );
          })}
        </ol>
      </header>

      <main className="ob-main">
        <div className="ob-in" key={state.step}>
          <h1 className="ob-h1" ref={heading} tabIndex={-1}>{t(TITLE_KEY[state.step] ?? "wTitle")}</h1>
          {body}
        </div>
      </main>

      <footer className="ob-foot">
        <div className="ob-in ob-nav">
          {isFirst(state) ? <span /> : <Button variant="ghost" icon="back" disabled={!canBack(state)} onClick={() => dispatch({ type: "back" })}>{t("back")}</Button>}
          <div className="ob-nav-end">
            {canSkip(state) && <Button variant="ghost" disabled={finishing || apply.state.status === "loading"} onClick={() => dispatch({ type: "skip" })}>{t("skip")}</Button>}
            <Button variant="primary" loading={apply.state.status === "loading" || finishCall.state.status === "loading"} invalid={apply.state.status === "error"} disabled={finishing && finishCall.state.status !== "error"}
              onClick={() => (finishing ? void runFinish() : void goNext())}>
              {apply.state.status === "loading" ? t("rApplying") : finishCall.state.status === "loading" ? t("finishing") : finishing ? t("retry") : isLast(state) ? t("finish") : t("next")}
            </Button>
          </div>
        </div>
        {apply.state.status === "error" && !finishing && <div className="ob-in"><CallStatus state={{ status: "error", message: `${t("rApplyErr")}: ${apply.state.message}` }} /></div>}
        {finishCall.state.status === "error" && <div className="ob-in"><CallStatus state={{ status: "error", message: finishCall.state.message }} /></div>}
        <p className="ob-in ob-hint">{t("exitHint")} {t("keysHint")}</p>
      </footer>

      <div className="ai-sr" role="status" aria-live="polite" aria-atomic="true">{announce}</div>
    </div>
  );
}
