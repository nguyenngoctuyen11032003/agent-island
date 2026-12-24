import { useEffect, useLayoutEffect, useRef, useState } from "react";
import type { Profile, ProfileId, ProfileSnapshot } from "../../core/profile-types";
import { Skeleton } from "../design";
import { Icon } from "../icons";
import { ARM_SHIFT_MS } from "../permq/arm";
import { profile as profileApi } from "./client";
import { profileName, useTp, type ProfKey } from "./i18n";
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
  /** Người dùng vừa mở menu ghi đè: island cao thêm ngay trong cùng lần vẽ, để khỏi phải cuộn làm xê nút. */
  onMenuOpen?(): void;
}

/**
 * Cần cuộn hộp popover tới đâu để menu ghi đè vừa mở thấy được hồ sơ đầu tiên (0 = không cần).
 * Cuộn ít nhất có thể: mỗi px cuộn là nút bấm trượt khỏi con trỏ. Bình thường island cao thêm (onMenuOpen) nên không phải cuộn;
 * chỉ chữ rất lớn mới cần.
 */
export function menuScrollTop(pop: HTMLElement): number {
  const first = pop.querySelector<HTMLElement>(".prf-menu-list")?.firstElementChild;
  if (!first) return 0;
  const origin = pop.getBoundingClientRect().top + pop.clientTop - pop.scrollTop; // toạ độ y = 0 của nội dung cuộn
  const view = pop.clientHeight - (pop.querySelector<HTMLElement>(".prf-live")?.offsetHeight ?? 0); // dòng xác nhận dính đáy che mất một dải
  return Math.max(0, Math.ceil(first.getBoundingClientRect().bottom - origin - view));
}

/**
 * Popover khi bấm huy hiệu: tên hồ sơ, "Bật vì: …", nút "Sai rồi", menu "Đặt hồ sơ trong 1 giờ" (+ "Dừng ghi đè"),
 * "Không áp hồ sơ này cho ứng dụng này nữa", cảnh báo trung thực về nhận diện chia sẻ màn hình.
 * Menu nằm TRONG luồng (island cắt phần tràn nên không dùng menu nổi); chọn xong thì menu đóng. Esc đóng; focus vào hộp khi mở và trả về
 * chỗ cũ khi đóng (chỉ khi tiêu điểm còn trong hộp, không giật tiêu điểm khỏi nút người dùng vừa sang).
 * Thứ tự: nút bấm đứng trước, dòng "đang ghi đè" nằm dưới, nên bật/tắt ghi đè không đẩy nút khỏi con trỏ.
 */
export function ProfilePopoverView({ status, snap, profiles, profilesStatus = "ready", priority = [], now, foregroundExe, actions, onClose, onRetry, defaultMenuOpen = false, onMenuOpen }: ProfilePopoverViewProps) {
  const { t, lang } = useTp();
  const box = useRef<HTMLDivElement>(null);
  const [menu, setMenu] = useState(defaultMenuOpen);
  const [choice, setChoice] = useState<OverrideChoice>("60");
  const [note, setNote] = useState<{ text: string; bad: boolean } | null>(null);
  const [busy, setBusy] = useState(false);
  const menuBtn = useRef<HTMLButtonElement>(null);
  const menuAt = useRef(0); // lúc menu mở: cú bấm chuột ngay sau đó không phải để chọn hồ sơ (nhấp đúp vào nút mở)
  const live = useRef(true);
  useEffect(() => { live.current = true; return () => { live.current = false; }; }, []);
  // Layout effect: lúc dọn, hộp còn trong DOM nên biết được tiêu điểm có đang ở trong nó không.
  useLayoutEffect(() => {
    const back = document.activeElement as HTMLElement | null;
    const node = box.current;
    node?.focus({ preventScroll: true });
    return () => { if (node?.contains(document.activeElement)) back?.focus?.({ preventScroll: true }); };
  }, []);
  // Trang thấp: menu vừa mở nằm dưới mép hộp. Chỉ đặt scrollTop của CHÍNH hộp (scrollIntoView xê cả dock và tổ tiên bị cắt);
  // đóng menu thì trả về chỗ cũ.
  const scrolledFrom = useRef<number | null>(null);
  useLayoutEffect(() => {
    const pop = box.current;
    if (!pop) return;
    if (!menu) {
      if (scrolledFrom.current !== null) pop.scrollTop = scrolledFrom.current;
      scrolledFrom.current = null;
      return;
    }
    const top = menuScrollTop(pop);
    if (top > pop.scrollTop) { scrolledFrom.current ??= pop.scrollTop; pop.scrollTop = top; }
  }, [menu, profiles.length, profilesStatus, snap !== null]);

  const run = async (fn: () => Promise<boolean>, okText: string, closeMenu = false) => {
    // Nút đang bấm sắp bị `disabled` và tiêu điểm rơi về body (Esc lúc đó thu gọn cả island): đưa về hộp trước.
    if (box.current?.contains(document.activeElement)) box.current.focus({ preventScroll: true });
    setBusy(true);
    let ok = false;
    try { ok = await fn(); } catch { ok = false; }
    if (!live.current) return;
    setBusy(false);
    setNote({ text: ok ? okText : t("actionFailed"), bad: !ok });
    if (ok && closeMenu) { setMenu(false); if (box.current?.contains(document.activeElement)) menuBtn.current?.focus({ preventScroll: true }); }
  };

  const header = (
    <header className="prf-pop-head">
      <h3 id="prf-pop-h">{t("title")}</h3>
      <button type="button" className="prf-icon-btn" onClick={onClose} aria-label={t("close")} title={t("close")}><Icon name="x" size={14} /></button>
    </header>
  );
  const shell = (body: React.ReactNode) => (
    <div ref={box} className="prf-pop" role="dialog" aria-modal="false" aria-labelledby="prf-pop-h" tabIndex={-1} onKeyDown={(e) => { if (e.key === "Escape") { e.stopPropagation(); onClose(); } }}>
      {header}{body}
    </div>
  );

  if (status === "loading" && !snap) return shell(<Skeleton rows={2} label={t("loading")} />);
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
          <b className="prf-who-name">{profileName(snap.primary, t)}</b>
          {snap.overlays.length > 0 && <span className="prf-who-sub">{t("badgeOverlays", { names: snap.overlays.map((x) => profileName(x, t)).join(", ") })}</span>}
          {snap.state.primary !== "normal" && <span className="prf-who-sub">{t("since", { time: clockText(snap.state.since, lang) })}</span>}
        </div>
      </div>
      {m.because ? <p className="prf-because">{m.because}</p> : <p className="prf-because mut">{t("normalHint")}</p>}
      {snap.hiddenCount > 0 && <p className="prf-hid">{t("hiddenNote", { n: snap.hiddenCount })}</p>}
      {m.shareWarn && (
        <p className="prf-warn" role="note"><Icon name="shield" size={14} /><span><b>{t("shareWarnTitle")}.</b> {t("shareWarn")}</span></p>
      )}

      <div className="prf-acts">
        <button ref={menuBtn} type="button" className="prf-b" aria-expanded={menu} aria-controls="prf-ov" onClick={() => { if (!menu) { menuAt.current = Date.now(); onMenuOpen?.(); } setMenu(!menu); }}>
          {t(`ovBtn_${choice}` as ProfKey)}
          <Icon name="chev" size={12} />
        </button>
        {m.canWrong && <button type="button" className="prf-b warn" disabled={busy} aria-label={t("wrongAria")} onClick={() => void run(actions.wrong, t("wrongDone"))}>{t("wrong")}</button>}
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
          {profilesStatus === "loading" && <Skeleton rows={2} label={t("loading")} />}
          {profilesStatus === "error" && <p className="prf-note warn" role="alert"><Icon name="warn" size={12} />{t("loadError")}</p>}
          {profilesStatus === "ready" && choices.length === 0 && <p className="prf-note">{t("overrideEmpty")}</p>}
          <ul className="prf-menu-list" role="list">
            {choices.map((p) => (
              <li key={p.id}>
                <button type="button" className={`prf-b item${snap.state.primary === p.id ? " on" : ""}`} disabled={busy} aria-current={snap.state.primary === p.id ? "true" : undefined}
                  onClick={(e) => { if (e?.detail && Date.now() - menuAt.current < ARM_SHIFT_MS) return; void run(() => actions.setOverride(p.id, overrideMinutes(choice, now)), t("overrideDone", { name: profileName(p, t) }), true); }}>
                  <Icon name={p.icon || "agent"} size={14} /><span className="prf-clip">{profileName(p, t)}</span>
                </button>
              </li>
            ))}
          </ul>
        </div>
      )}

      {o && (
        <p className="prf-override" role="status">
          <span>{t("overrideActive", { left: formatLeft(o.until, now, t) })}</span>
          <button type="button" className="prf-b" disabled={busy} onClick={() => void run(actions.clearOverride, t("overrideStopped"))}>{t("overrideStop")}</button>
        </p>
      )}

      {m.canExclude && (
        <div className="prf-excl">
          <button type="button" className="prf-b link" disabled={busy} aria-label={t("excludeAppAria", { app: m.app })}
            onClick={() => void run(() => actions.excludeApp(snap.state.primary, m.exe), t("excludeDone", { app: m.app, name: profileName(snap.primary, t) }))}>{t("excludeApp")}</button>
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
  onMenuOpen?(): void;
}

/** Bản nối sẵn: tự đọc profile:state/list. Người tích hợp chỉ cần dựng khi huy hiệu được bấm và truyền `now`, `foregroundExe`. */
export function ProfilePopover({ now, foregroundExe, onClose, actions = ipcActions, defaultMenuOpen, onMenuOpen }: ProfilePopoverProps) {
  const p = useProfile();
  const l = useProfileList(true);
  return <ProfilePopoverView status={p.status} snap={p.snap} profiles={l.profiles} profilesStatus={l.status} now={now} foregroundExe={foregroundExe} actions={actions} onClose={onClose} onRetry={p.reload} defaultMenuOpen={defaultMenuOpen} onMenuOpen={onMenuOpen} />;
}
