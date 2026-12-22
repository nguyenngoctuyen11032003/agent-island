import { useCallback, useEffect, useMemo, useReducer, useRef, useState } from "react";
import type { IslandTabProps } from "../tabs-registry";
import { study } from "./client";
import { useNow, useStudy } from "./hooks";
import { useTe } from "./i18n";
import { sanitizeCard } from "./sanitize";
import { StudyView, type StudyActions } from "./StudyView";
import { reviewReducer, type Grade } from "./study-model";

/**
 * Tab island "Học tập" (id "study", đăng ký ở tabs/study.ts: xem NOTES/ent-ui.md). Môn học gắn vào Pomodoro, hạn nộp đếm ngược,
 * thẻ ghi nhớ lặp ngắt quãng (hỏi → lật → chấm 1–4). Mọi dữ liệu qua client study:* có kiểu (ent/client.ts).
 */
export function StudyTab({ setToast, focusSignal }: IslandTabProps) {
  const { t } = useTe();
  const st = useStudy();
  const now = useNow(30_000);
  const root = useRef<HTMLDivElement>(null);
  const [review, dispatch] = useReducer(reviewReducer, { phase: "idle" });
  const [importResult, setImportResult] = useState<number | null>(null);
  const [busy, setBusy] = useState(false);
  useEffect(() => { if (focusSignal > 0) root.current?.focus(); }, [focusSignal]);

  const fail = useCallback(() => setToast(t("actionFail")), [setToast, t]);
  const next = useCallback(async () => {
    try { dispatch({ type: "loaded", card: sanitizeCard(await study.nextCard()) }); } catch { dispatch({ type: "fail" }); }
  }, []);
  const guard = useCallback(async (fn: () => Promise<boolean | unknown>) => {
    setBusy(true);
    try { const r = await fn(); if (r === false || r === null) { fail(); return false; } return true; } catch { fail(); return false; } finally { setBusy(false); st.reload(); }
  }, [fail, st]);

  const actions: StudyActions = useMemo(() => ({
    setActive: (id) => void guard(() => study.setActive(id)),
    addDeadline: (title, at, subject) => guard(() => study.addDeadline(title, at, subject)),
    removeDeadline: (key) => void guard(() => study.removeDeadline(key)),
    startReview: () => { dispatch({ type: "start" }); void next(); },
    flip: () => dispatch({ type: "flip" }),
    grade: (g: Grade) => {
      if (review.phase !== "answer") return;
      const id = review.card.id;
      dispatch({ type: "graded" });
      void (async () => { try { if (!(await study.grade(id, g))) fail(); } catch { fail(); } await next(); st.reload(); })();
    },
    removeCard: () => {
      if (review.phase !== "question" && review.phase !== "answer") return;
      const id = review.card.id;
      dispatch({ type: "removed" });
      void (async () => { try { if (!(await study.removeCard(id))) fail(); } catch { fail(); } await next(); st.reload(); })();
    },
    stopReview: () => { dispatch({ type: "reset" }); st.reload(); },
    addCard: (q, a, subject) => guard(() => study.addCard(q, a, subject)),
    importNotes: () => {
      setBusy(true);
      void Promise.resolve().then(() => study.importNotes()).then((r) => setImportResult(Math.max(0, Number(r?.added) || 0)), fail).finally(() => { setBusy(false); st.reload(); });
    },
    openSettings: () => { void window.island.invoke("app:settings", "#ent"); },
    retry: st.reload,
  }), [guard, next, review, fail, st]);

  return (
    <div ref={root} tabIndex={-1} className="ent-study-root">
      <StudyView status={st.status} data={st.data} now={now} review={review} actions={actions} importResult={importResult} busy={busy} />
    </div>
  );
}
