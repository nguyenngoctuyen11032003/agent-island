import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import type { CheckResult, FixAction, TroubleId } from "../../core/trouble-model";
import { Banner, Button, Chip, Section } from "../design";
import { createTroubleApi, type TroubleApi } from "./api";
import { makeTp, type Tp } from "./i18n";
import { ALL_IDS, findingHow, findingText, formatTime, iconOfLevel, runSequential, sortFindings, summarize, toneOfLevel } from "./model";

/** Số giây đếm ngược của "Kiểm tra sau N giây" (đủ để Alt+Tab sang game). */
export const DELAY_SECONDS = 5;

export type CheckState = { state: "idle" } | { state: "running" } | { state: "done"; result: CheckResult } | { state: "error" };
export type FixNote = { id: TroubleId; ok: boolean } | null;

export interface TroubleViewProps {
  t: Tp;
  vi: boolean;
  checks: Readonly<Record<TroubleId, CheckState>>;
  /** Đang chạy "Kiểm tra tất cả". */
  allRunning: boolean;
  fixNote: FixNote;
  onRun(id: TroubleId): void;
  onRunAll(): void;
  /** Mục "toàn màn hình": đếm ngược N giây (để bạn kịp chuyển sang game/ứng dụng cần thử) rồi mới dò. */
  onRunDelayed?(id: TroubleId): void;
  /** Số giây còn lại của lần kiểm tra trễ đang đếm ngược (null = không đếm). */
  countdown?: number | null;
  onFix(id: TroubleId, action: FixAction): void;
}

function Card({ id, p }: { id: TroubleId; p: TroubleViewProps }) {
  const { t, vi } = p;
  const st = p.checks[id];
  const running = st.state === "running";
  const result = st.state === "done" ? st.result : null;
  const delayable = id === "fullscreen" && typeof p.onRunDelayed === "function";
  const counting = id === "fullscreen" && typeof p.countdown === "number";
  const busyAny = p.allRunning || running;
  return (
    <Section
      title={t(`c_${id}`)}
      description={t(`cd_${id}`)}
      actions={(
        <div className="tb-actions">
          {delayable && <Button size="sm" variant="secondary" icon="timer" disabled={busyAny || counting} onClick={() => p.onRunDelayed?.(id)}>{t("runDelayed", { s: DELAY_SECONDS })}</Button>}
          <Button size="sm" variant={result ? "secondary" : "primary"} icon={result ? "history" : "tick"} loading={running} disabled={(p.allRunning && !running) || counting} onClick={() => p.onRun(id)}>{running ? t("running") : result ? t("rerun") : t("run")}</Button>
        </div>
      )}
    >
      <div className="tb-body" data-check={id}>
        {id === "notifications" && <p className="tb-note">{t("notesTest")}</p>}
        {delayable && <p className="tb-note">{t("delayedNote", { s: DELAY_SECONDS })}</p>}
        {counting && <p className="tb-note tb-countdown" role="status">{t("delayedHint", { s: p.countdown as number })}</p>}
        <div role="status" aria-live="polite" className="tb-live">
          {st.state === "idle" && <p className="tb-note">{t("never")}</p>}
          {st.state === "error" && <p className="tb-bad" role="alert">{t("failed")}</p>}
        </div>
        {result && (
          <>
            <p className="tb-meta">
              <Chip tone={toneOfLevel(result.level)} icon={iconOfLevel(result.level)}>{t(`lvl_${result.level}`)}</Chip>
              <span className="tb-time">{t("lastRun", { time: formatTime(result.at, vi), ms: result.ms })}</span>
            </p>
            <ul className="tb-list" role="list">
              {sortFindings(result.findings).map((f, i) => {
                const how = findingHow(f, t);
                return (
                  <li key={`${f.code}-${i}`} className={`tb-item tb-item-${f.level}`} data-code={f.code}>
                    <Chip tone={toneOfLevel(f.level)} icon={iconOfLevel(f.level)}>{t(`lvl_${f.level}`)}</Chip>
                    <div className="tb-item-main">
                      <p className="tb-text">{findingText(f, t)}</p>
                      {how && <p className="tb-how"><span className="tb-how-label">{t("howTo")}:</span> {how}</p>}
                      {f.fix && f.fix.length > 0 && (
                        <div className="tb-fixes">
                          {f.fix.map((a) => <Button key={a} size="sm" variant="secondary" onClick={() => p.onFix(id, a)}>{t(`fix_${a}`)}</Button>)}
                        </div>
                      )}
                    </div>
                  </li>
                );
              })}
            </ul>
          </>
        )}
        <div role="status" aria-live="polite" className="tb-fixnote">
          {p.fixNote?.id === id && <span className={p.fixNote.ok ? "tb-ok" : "tb-bad"}>{p.fixNote.ok ? t("fixDone") : t("fixFailed")}</span>}
        </div>
      </div>
    </Section>
  );
}

/** Phần hiển thị thuần (không IPC): thử được bằng renderToStaticMarkup. */
export function TroubleView(p: TroubleViewProps) {
  const { t } = p;
  const done = ALL_IDS.map((id) => (p.checks[id].state === "done" ? (p.checks[id] as { result: CheckResult }).result : undefined));
  const sum = summarize(done);
  const allDone = sum.checked === ALL_IDS.length;
  return (
    <div className="tb-root">
      {/* Khung Cài đặt đã vẽ tên trang ở trên: tiêu đề này chỉ dành cho trình đọc màn hình (tránh hiện đôi). */}
      <h2 className="tb-sr">{t("title")}</h2>
      <header className="tb-head">
        <p className="tb-intro">{t("intro")}</p>
        <Button size="sm" variant="primary" icon="tick" loading={p.allRunning} onClick={p.onRunAll}>{p.allRunning ? t("running") : t("runAll")}</Button>
      </header>
      {allDone && !p.allRunning && (
        <Banner tone={sum.bad > 0 ? "danger" : sum.warn > 0 ? "warning" : "info"} title={sum.bad + sum.warn === 0 ? t("summaryOk", { n: sum.checked }) : t("summaryIssues", { n: sum.checked, bad: sum.bad, warn: sum.warn })} />
      )}
      {ALL_IDS.map((id) => <Card key={id} id={id} p={p} />)}
    </div>
  );
}

export interface TroublePageProps {
  vi: boolean;
  /** Dùng cho thử nghiệm. Mặc định đi qua window.island.trouble. */
  api?: TroubleApi;
}

const IDLE: Record<TroubleId, CheckState> = { notifications: { state: "idle" }, hooks: { state: "idle" }, display: { state: "idle" }, hotkeys: { state: "idle" }, fullscreen: { state: "idle" } };

/**
 * Trang "Khắc phục sự cố". Không timer, không dò nền: chỉ chạy khi bạn bấm nút. "Kiểm tra tất cả" chạy TUẦN TỰ từng mục
 * (mỗi mục có thể mở một lần dò cửa sổ phía trước; tuần tự để không dựng nhiều tiến trình dò cùng lúc).
 */
export function TroublePage({ vi, api: apiProp }: TroublePageProps) {
  const t = useMemo(() => makeTp(vi), [vi]);
  const api = useMemo(() => apiProp ?? createTroubleApi(), [apiProp]);
  const [checks, setChecks] = useState<Record<TroubleId, CheckState>>(IDLE);
  const [allRunning, setAllRunning] = useState(false);
  const [fixNote, setFixNote] = useState<FixNote>(null);
  const [countdown, setCountdown] = useState<number | null>(null);
  const alive = useRef(true);
  const busy = useRef(false);
  const tick = useRef<ReturnType<typeof setInterval> | null>(null);
  useEffect(() => { alive.current = true; return () => { alive.current = false; if (tick.current) clearInterval(tick.current); }; }, []);

  const runOne = useCallback(async (id: TroubleId) => {
    setFixNote(null);
    setChecks((c) => ({ ...c, [id]: { state: "running" } }));
    try {
      const result = await api.run(id);
      if (alive.current) setChecks((c) => ({ ...c, [id]: { state: "done", result } }));
    } catch {
      if (alive.current) setChecks((c) => ({ ...c, [id]: { state: "error" } }));
    }
  }, [api]);

  const onRun = useCallback((id: TroubleId) => { if (busy.current) return; busy.current = true; void runOne(id).finally(() => { busy.current = false; }); }, [runOne]);
  const onRunAll = useCallback(() => {
    if (busy.current) return;
    busy.current = true;
    setAllRunning(true);
    void runSequential(ALL_IDS, runOne, () => alive.current).finally(() => { busy.current = false; if (alive.current) setAllRunning(false); });
  }, [runOne]);
  const onRunDelayed = useCallback((id: TroubleId) => {
    if (busy.current) return;
    busy.current = true;
    let left = DELAY_SECONDS;
    setCountdown(left);
    tick.current = setInterval(() => {
      left -= 1;
      if (!alive.current) { if (tick.current) clearInterval(tick.current); return; }
      if (left > 0) { setCountdown(left); return; }
      if (tick.current) clearInterval(tick.current);
      tick.current = null;
      setCountdown(null);
      void runOne(id).finally(() => { busy.current = false; });
    }, 1000);
  }, [runOne]);
  const onFix = useCallback((id: TroubleId, action: FixAction) => {
    void api.fix(action).then((ok) => {
      if (!alive.current) return;
      // Mở trang Cài đặt khác là chuyển cảnh: không cần báo "đã làm xong". Chỉ báo khi hành động của main (hoặc chuyển trang) thất bại / đặt lại vị trí.
      if (!ok || action === "replace-island") setFixNote({ id, ok });
      else setFixNote(null);
      if (ok && action === "replace-island") void runOne(id);
    });
  }, [api, runOne]);

  return <TroubleView t={t} vi={vi} checks={checks} allRunning={allRunning} fixNote={fixNote} onRun={onRun} onRunAll={onRunAll} onRunDelayed={onRunDelayed} countdown={countdown} onFix={onFix} />;
}
