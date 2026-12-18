import { Card, Chip } from "../design";
import { Icon } from "../icons";
import { prettyAccelerator } from "../../core/hotkey";
import type { StepCtx } from "./ctx";
import type { OnbKey } from "./i18n";
import { triedCount, type TryKind } from "./model";
import type { TryOutcome } from "./onbApi";
import { TryButton } from "./parts";

const ITEMS: ReadonlyArray<{ kind: TryKind; icon: string; title: OnbKey; body: OnbKey }> = [
  { kind: "meeting", icon: "calendar", title: "tmTitle", body: "tmBody" },
  { kind: "notification", icon: "bell", title: "tnTitle", body: "tnBody" },
  { kind: "music", icon: "music", title: "tuTitle", body: "tuBody" },
];

/** Bước 5: thử trực tiếp bằng họp giả, tin nhắn giả, bài nhạc giả; kèm giải thích cử chỉ (11.5). */
export function StepTry({ ctx }: { ctx: StepCtx }) {
  const { t, state, dispatch, api, view } = ctx;
  const fn: Record<TryKind, () => Promise<TryOutcome>> = { meeting: () => api.tryMeeting(), notification: () => api.tryNotification(), music: () => api.tryMusic() };
  const n = triedCount(state);
  const gestures: OnbKey[] = ["g1", "g2", "g3", "g4", "g5"];
  return (
    <div className="ob-stack">
      <p className="ob-lead">{t("tLead")}</p>
      <div className="ob-trygrid">
        {ITEMS.map((it) => (
          <Card key={it.kind} as="section" className="ob-card" aria-label={t(it.title)}>
            <header className="ob-card-head">
              <span className="ob-card-icon" aria-hidden="true"><Icon name={it.icon} size={18} /></span>
              <h3 className="ob-h3">{t(it.title)}</h3>
              {state.tried[it.kind] && <Chip tone="success" icon="tick">{t("tTriedChip")}</Chip>}
            </header>
            <p className="ob-note">{t(it.body)}</p>
            <TryButton ctx={ctx} fn={fn[it.kind]} onOk={() => dispatch({ type: "tried", kind: it.kind })} />
          </Card>
        ))}
      </div>
      <p className="ob-note" role="status">{n === 3 ? t("tDone") : t("tTried", { n })}</p>
      <Card as="section" className="ob-card" aria-label={t("tGestures")}>
        <h3 className="ob-h3">{t("tGestures")}</h3>
        <ul className="ob-gestures">
          {gestures.map((g) => <li key={g}>{t(g)}</li>)}
          {view.hotkey && <li>{t("gHotkey", { key: "" })}<kbd className="ob-kbd">{prettyAccelerator(view.hotkey)}</kbd></li>}
        </ul>
      </Card>
    </div>
  );
}
