import { useEffect, useRef, useState } from "react";
import type { Profile, ProfileId, ProfileSnapshot } from "../../core/profile-types";
import { Icon } from "../icons";
import { profile as profileApi } from "./client";
import { useTp, type ProfKey } from "./i18n";
import {
  clockText, formatLeft, OVERRIDE_CHOICES, overrideChoices, overrideLabelKey, overrideMinutes, popoverModel, stepIndex, type OverrideChoice,
} from "./model";
import { useProfile, useProfileList, type LoadStatus } from "./useProfile";

/** Các việc popover làm. Mặc định gọi thẳng IPC "profile:*"; test/người tích hợp có thể thay. */
export interface ProfilePopoverActions {
  wrong(): Promise<boolean>;
  setOverride(id: ProfileId, minutes: number): Promise<boolean>;
  clearOverride(): Promise<boolean>;
  excludeApp(id: ProfileId, exe: string): Promise<boolean>;
}
export const ipcActions: ProfilePopoverActions = {
  wrong: () => profileApi.wrong(),
  setOverride: (id, m) => profileApi.setOverride(id, m),
  clearOverride: () => profileApi.clearOverride(),
  excludeApp: (id, exe) => profileApi.excludeApp(id, exe),
};

export interface ProfilePopoverViewProps {
  status: LoadStatus;
  snap: ProfileSnapshot | null;
  /** Hồ sơ để chọn trong menu ghi đè (profile:list). */
  profiles: readonly Profile[];
  /** Trạng thái tải danh sách hồ sơ (mặc định "ready"). */
  profilesStatus?: LoadStatus;
  /** Thứ tự ưu tiên để sắp menu (ProfileSettings.priority); thiếu → mặc định. */
  priority?: readonly ProfileId[];
  now: number;
  /** Tên tiến trình tiền cảnh (chữ thường, bỏ .exe) nếu biết. Không biết → ẩn nút "Không áp hồ sơ này cho ứng dụng này nữa". */
  foregroundExe?: string;
  actions: ProfilePopoverActions;
  onClose(): void;
  onRetry?(): void;
  /** Mở sẵn menu ghi đè (test, hoặc phím tắt mở thẳng). */
  defaultMenuOpen?: boolean;
}

/**
 * Popover khi bấm huy hiệu: tên hồ sơ, "Bật vì: …", nút "Sai rồi", menu "Đặt hồ sơ trong 1 giờ" (+ "Dừng ghi đè"),
 * "Không áp hồ sơ này cho ứng dụng này nữa", cảnh báo trung thực về nhận diện chia sẻ màn hình.
 * Menu nằm TRONG luồng (island cắt phần tràn nên không dùng menu nổi). Esc đóng; focus vào hộp khi mở và trả về chỗ cũ khi đóng.
 */
export function ProfilePopoverView({ status, snap, profiles, profilesStatus = "ready", priority = [], now, foregroundExe, actions, onClose, onRetry, defaultMenuOpen = false }: ProfilePopoverViewProps) {
  const { t, lang } = useTp();
  const box = useRef<HTMLDivElement>(null);
  const [menu, setMenu] = useState(defaultMenuOpen);
  const [choice, setChoice] = useState<OverrideChoice>("60");
  const [note, setNote] = useState<{ text: string; bad: boolean } | null>(null);
  const [busy, setBusy] = useState(false);
  const live = useRef(true);
  useEffect(() => { live.current = true; return () => { live.current = false; }; }, []);
  useEffect(() => {
    const back = document.activeElement as HTMLElement | null;
    box.current?.focus();
    return () => { back?.focus?.({ preventScroll: true }); };
  }, []);

  const run = async (fn: () => Promise<boolean>, okText: string) => {
    setBusy(true);
    let ok = false;
    try { ok = await fn(); } catch { ok = false; }
    if (!live.current) return;
    setBusy(false);
    setNote({ text: ok ? okText : t("actionFailed"), bad: !ok });
  };

  const header = (
    <header className="prf-pop-head">
      <h3 id="prf-pop-h">{t("title")}</h3>
      <button type="button" className="prf-icon-btn" onClick={onClose} aria-label={t("close")} title={t("close")}><Icon name="x" size={13} /></button>
    </header>
  );
  const shell = (body: React.ReactNode) => (
    <div ref={box} className="prf-pop" role="dialog" aria-modal="false" aria-labelledby="prf-pop-h" tabIndex={-1} onKeyDown={(e) => { if (e.key === "Escape") { e.stopPropagation(); onClose(); } }}>
      {header}{body}
    </div>
  );

  if (status === "loading" && !snap) return shell(<p className="prf-note" role="status" aria-busy="true"><span className="fx-spin" />{t("loading")}</p>);
  if (!snap) {
    return shell(
      <p className="prf-note warn" role="alert"><Icon name="warn" size={12} /><span>{t("loadError")}</span>{onRetry && <button type="button" className="prf-b" onClick={onRetry}>{t("retry")}</button>}</p>,
    );
  }

  const m = popoverModel(snap, foregroundExe, t);
  const o = snap.state.override;
  const choices = overrideChoices(profiles, priority);
  const radios = OVERRIDE_CHOICES;
  const onRadioKey = (e: React.KeyboardEvent, i: number) => {
    const d = e.key === "ArrowRight" || e.key === "ArrowDown" ? 1 : e.key === "ArrowLeft" || e.key === "ArrowUp" ? -1 : 0;
    if (!d) return;
    e.preventDefault();
    const j = stepIndex(i, d, radios.length);
    setChoice(radios[j]!);
    (e.currentTarget.parentElement?.querySelectorAll<HTMLElement>("[role=radio]")[j])?.focus();
  };

  return shell(
    <>
      <div className="prf-who">
        <span className="prf-who-ic"><Icon name={snap.primary.icon || "agent"} size={16} /></span>
        <div className="prf-who-tx">
          <b className="prf-who-name">{snap.primary.name}</b>
          {snap.overlays.length > 0 && <span className="prf-who-sub">{t("badgeOverlays", { names: snap.overlays.map((x) => x.name).join(", ") })}</span>}
          {snap.state.primary !== "normal" && <span className="prf-who-sub">{t("since", { time: clockText(snap.state.since, lang) })}</span>}
        </div>
      </div>
      {m.because ? <p className="prf-because">{m.because}</p> : <p className="prf-because mut">{t("normalHint")}</p>}
      {snap.hiddenCount > 0 && <p className="prf-hid">{t("hiddenNote", { n: snap.hiddenCount })}</p>}
      {m.shareWarn && (
        <p className="prf-warn" role="note"><Icon name="shield" size={13} /><span><b>{t("shareWarnTitle")}.</b> {t("shareWarn")}</span></p>
      )}

      {o && (
        <p className="prf-override" role="status">
          <span>{t("overrideActive", { left: formatLeft(o.until, now, t) })}</span>
          <button type="button" className="prf-b" disabled={busy} onClick={() => void run(actions.clearOverride, t("overrideStopped"))}>{t("overrideStop")}</button>
        </p>
      )}

      <div className="prf-acts">
        {m.canWrong && <button type="button" className="prf-b warn" disabled={busy} aria-label={t("wrongAria")} onClick={() => void run(actions.wrong, t("wrongDone"))}>{t("wrong")}</button>}
        <button type="button" className="prf-b" aria-expanded={menu} aria-controls="prf-ov" onClick={() => setMenu((v) => !v)}>
          {t(`ovBtn_${choice}` as ProfKey)}
          <Icon name="chev" size={11} />
        </button>
      </div>

      {menu && (
        <div id="prf-ov" className="prf-menu">
          <div className="prf-seg" role="radiogroup" aria-label={t("overrideDuration")}>
            {radios.map((c, i) => (
              <button key={c} type="button" role="radio" aria-checked={choice === c} tabIndex={choice === c ? 0 : -1} className={`prf-b seg${choice === c ? " on" : ""}`}
                onClick={() => setChoice(c)} onKeyDown={(e) => onRadioKey(e, i)}>{t(overrideLabelKey(c))}</button>
            ))}
          </div>
          <p className="prf-menu-hint">{t("overridePick")}</p>
          {profilesStatus === "loading" && <p className="prf-note" role="status" aria-busy="true"><span className="fx-spin" />{t("loading")}</p>}
          {profilesStatus === "error" && <p className="prf-note warn" role="alert"><Icon name="warn" size={12} />{t("loadError")}</p>}
          {profilesStatus === "ready" && choices.length === 0 && <p className="prf-note">{t("overrideEmpty")}</p>}
          <ul className="prf-menu-list" role="list">
            {choices.map((p) => (
              <li key={p.id}>
                <button type="button" className={`prf-b item${snap.state.primary === p.id ? " on" : ""}`} disabled={busy} aria-current={snap.state.primary === p.id ? "true" : undefined}
                  onClick={() => void run(() => actions.setOverride(p.id, overrideMinutes(choice, now)), t("overrideDone", { name: p.name }))}>
                  <Icon name={p.icon || "agent"} size={13} /><span className="prf-clip">{p.name}</span>
                </button>
              </li>
            ))}
          </ul>
        </div>
      )}

      {m.canExclude && (
        <div className="prf-excl">
          <button type="button" className="prf-b link" disabled={busy} aria-label={t("excludeAppAria", { app: m.app })}
            onClick={() => void run(() => actions.excludeApp(snap.state.primary, m.exe), t("excludeDone", { app: m.app, name: snap.primary.name }))}>{t("excludeApp")}</button>
          <span className="prf-excl-app">{t("excludeAppFor", { app: m.app })}</span>
        </div>
      )}

      <p className="prf-live" role="status" aria-live="polite" data-bad={note?.bad ? "1" : undefined}>{note?.text ?? ""}</p>
    </>,
  );
}

export interface ProfilePopoverProps {
  now: number;
  foregroundExe?: string;
  onClose(): void;
  /** Thay hành động mặc định (IPC profile:*). */
  actions?: ProfilePopoverActions;
  defaultMenuOpen?: boolean;
}

/** Bản nối sẵn: tự đọc profile:state/list. Người tích hợp chỉ cần dựng khi huy hiệu được bấm và truyền `now`, `foregroundExe`. */
export function ProfilePopover({ now, foregroundExe, onClose, actions = ipcActions, defaultMenuOpen }: ProfilePopoverProps) {
  const p = useProfile();
  const l = useProfileList(true);
  return <ProfilePopoverView status={p.status} snap={p.snap} profiles={l.profiles} profilesStatus={l.status} now={now} foregroundExe={foregroundExe} actions={actions} onClose={onClose} onRetry={p.reload} defaultMenuOpen={defaultMenuOpen} />;
}
