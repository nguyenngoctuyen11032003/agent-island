import { useEffect, useId, useRef, useState } from "react";
import { LA_PERMISSIONS, type LaPermission, type LaPluginView, type PluginManifest } from "../../core/m9-types";
import { Banner, Button, Toggle } from "../design";
import { Icon } from "../icons";
import type { BridgeResult } from "./bridge";
import type { Tl, TlKey } from "./i18n";
import { ageOf, isSensitive, isValidPluginName, losesWrite, parseHosts, permKey, setPermission } from "./model";

const K = (s: string) => s as TlKey;

/** Hộp kiểm quyền: mỗi quyền một hộp RIÊNG (không có "chọn tất cả"); quyền nhạy cảm gắn nhãn Nhạy cảm. */
export function PermissionBoxes({ t, value, onChange, legend, disabled }: { t: Tl; value: readonly LaPermission[]; onChange(next: LaPermission[]): void; legend: string; disabled?: boolean }) {
  return (
    <fieldset className="lva-perms" disabled={disabled}>
      <legend className="lva-legend">{legend}</legend>
      {LA_PERMISSIONS.map((p) => (
        <label key={p} className={`lva-perm${isSensitive(p) ? " is-sensitive" : ""}`}>
          <input type="checkbox" className="lva-check" checked={value.includes(p)} onChange={(e) => onChange(setPermission(value, p, e.target.checked))} />
          <span className="lva-perm-text">
            <span className="lva-perm-name">{t(K(permKey(p)))}{isSensitive(p) && <span className="lva-sens"><Icon name="warn" size={12} /><span>{t("sensitive")}</span></span>}</span>
            <span className="lva-perm-desc">{t(K(permKey(p, "_d")))}</span>
          </span>
        </label>
      ))}
      <p className="lva-note">{t("sensitiveNote")}</p>
    </fieldset>
  );
}

export type RevealKind = "created" | "rotated" | "imported";
export interface Reveal { name: string; token: string; kind: RevealKind }

/** Hiện token ĐÚNG MỘT LẦN. Đóng là mất (state bị bỏ, không lưu ở đâu). Nút sao chép + cảnh báo lịch sử clipboard. */
export function TokenReveal({ t, reveal, onClose, copy }: { t: Tl; reveal: Reveal; onClose(): void; copy?: (text: string) => Promise<void> }) {
  const [copied, setCopied] = useState<"idle" | "ok" | "fail">("idle");
  const ref = useRef<HTMLElement>(null);
  useEffect(() => { ref.current?.focus(); }, []);
  const doCopy = () => {
    const w = copy ?? ((s: string) => (typeof navigator !== "undefined" && navigator.clipboard ? navigator.clipboard.writeText(s) : Promise.reject(new Error("no clipboard"))));
    w(reveal.token).then(() => setCopied("ok"), () => setCopied("fail"));
  };
  return (
    <section ref={ref} tabIndex={-1} className="lva-token" aria-label={t("tk_title", { name: reveal.name })}>
      <p className="lva-token-done" role="status">{t(K(`tk_${reveal.kind}`))}</p>
      <h4 className="lva-token-title">{t("tk_title", { name: reveal.name })}</h4>
      <Banner tone="warning">{t("tk_once")}</Banner>
      <input readOnly className="lva-input lva-token-value" aria-label={t("tk_label")} value={reveal.token} spellCheck={false} autoComplete="off" onFocus={(e) => e.currentTarget.select()} />
      <div className="lva-row">
        <Button size="sm" icon="clip" onClick={doCopy}>{t("tk_copy")}</Button>
        <Button size="sm" variant="primary" onClick={onClose}>{t("tk_close")}</Button>
      </div>
      <p className="lva-note" role="status" aria-live="polite">{copied === "ok" ? t("tk_copied") : copied === "fail" ? t("tk_copyFail") : ""}</p>
      <p className="lva-note">{t("tk_clipWarn")}</p>
    </section>
  );
}

export interface CreateInput { name: string; permissions: LaPermission[]; networkHosts?: string[] }
/** Tạo plugin: tên (slug) + quyền (mặc định KHÔNG quyền nào). */
export function CreatePluginForm({ t, busy, onCreate, initialName = "", initialPerms = [] }: { t: Tl; busy: boolean; onCreate(input: CreateInput): void; initialName?: string; initialPerms?: LaPermission[] }) {
  const [name, setName] = useState(initialName);
  const [perms, setPerms] = useState<LaPermission[]>(initialPerms);
  const [hosts, setHosts] = useState("");
  const [touched, setTouched] = useState(false);
  const valid = isValidPluginName(name);
  const nameId = useId();
  const submit = () => {
    setTouched(true);
    if (!valid || busy) return;
    const h = perms.includes("network") ? parseHosts(hosts) : [];
    onCreate({ name, permissions: perms, ...(h.length ? { networkHosts: h } : {}) });
  };
  return (
    <form className="lva-form" onSubmit={(e) => { e.preventDefault(); submit(); }} noValidate>
      <h4 className="lva-h">{t("c_title")}</h4>
      <label className="lva-label" htmlFor={nameId}>{t("c_name")}</label>
      <input id={nameId} className="lva-input" value={name} maxLength={32} autoComplete="off" spellCheck={false} aria-invalid={touched && !valid ? true : undefined} aria-describedby={`${nameId}-hint`}
        onChange={(e) => setName(e.target.value)} onBlur={() => { if (name) setTouched(true); }} />
      <p id={`${nameId}-hint`} className={`lva-note${touched && !valid ? " lva-bad" : ""}`} role={touched && !valid ? "alert" : undefined}>{touched && !valid ? t("c_nameBad") : t("c_nameHint")}</p>
      <PermissionBoxes t={t} value={perms} onChange={setPerms} legend={t("c_perms")} />
      {perms.includes("network") && (
        <>
          <label className="lva-label" htmlFor={`${nameId}-h`}>{t("c_hosts")}</label>
          <input id={`${nameId}-h`} className="lva-input" value={hosts} maxLength={400} autoComplete="off" spellCheck={false} onChange={(e) => setHosts(e.target.value)} />
        </>
      )}
      <div className="lva-row"><Button type="submit" variant="primary" size="sm" icon="plus" loading={busy}>{busy ? t("c_creating") : t("c_submit")}</Button></div>
    </form>
  );
}

/** Nhập manifest: dán JSON → xem trước (la:manifestPreview) → duyệt quyền → nhập (la:pluginImport). Sửa chữ sau khi xem trước thì phải xem lại. */
export function ManifestImport({ t, busy, onPreview, onImport, initialText = "", initialPreview = null }: {
  t: Tl; busy: boolean; onPreview(text: string): Promise<BridgeResult<PluginManifest>>; onImport(text: string): void; initialText?: string; initialPreview?: PluginManifest | null;
}) {
  const [text, setText] = useState(initialText);
  const [preview, setPreview] = useState<PluginManifest | null>(initialPreview);
  const [error, setError] = useState("");
  const [working, setWorking] = useState(false);
  const id = useId();
  const alive = useRef(true);
  useEffect(() => { alive.current = true; return () => { alive.current = false; }; }, []);
  const edit = (v: string) => { setText(v); setPreview(null); setError(""); };
  const doPreview = () => {
    if (!text.trim()) { setError(t("mf_empty")); return; }
    if (text.length > 16384) { setError(t("mf_tooBig")); return; }
    setWorking(true); setError("");
    void onPreview(text).then((r) => {
      if (!alive.current) return;
      setWorking(false);
      if (r.ok) setPreview(r.value);
      else { setPreview(null); setError(r.code === "no-bridge" ? t("m_noBridge") : r.code === "failed" ? t("m_failed") : r.detail ? t("mf_invalidWhy", { why: r.detail }) : t("mf_invalid")); }
    });
  };
  return (
    <div className="lva-form">
      <h4 className="lva-h">{t("mf_title")}</h4>
      <p className="lva-note">{t("mf_hint")}</p>
      <label className="lva-label" htmlFor={id}>{t("mf_label")}</label>
      <textarea id={id} className="lva-input lva-textarea" rows={6} value={text} maxLength={20000} spellCheck={false} autoComplete="off" aria-invalid={error ? true : undefined} aria-describedby={`${id}-msg`} onChange={(e) => edit(e.target.value)} />
      <p id={`${id}-msg`} className="lva-note lva-bad" role="alert">{error}</p>
      <div className="lva-row">
        <Button size="sm" loading={working} onClick={doPreview}>{t("mf_preview")}</Button>
        <Button size="sm" variant="ghost" disabled={!text && !preview} onClick={() => edit("")}>{t("mf_clear")}</Button>
      </div>
      {preview && (
        <div className="lva-preview" role="region" aria-label={t("mf_title")}>
          <dl className="lva-dl">
            <div><dt>{t("mf_name")}</dt><dd>{preview.displayName ? `${preview.displayName} (${preview.name})` : preview.name}</dd></div>
            <div><dt>{t("mf_author")}</dt><dd>{preview.author}</dd></div>
            <div><dt>{t("mf_version")}</dt><dd>{preview.version}</dd></div>
            {preview.description && <div><dt>{t("mf_desc")}</dt><dd>{preview.description}</dd></div>}
            {preview.network && preview.network.length > 0 && <div><dt>{t("mf_network")}</dt><dd>{preview.network.join(", ")}</dd></div>}
          </dl>
          <p className="lva-label">{t("mf_asks")}</p>
          {preview.permissions.length === 0 ? <p className="lva-note">{t("mf_none")}</p> : (
            <ul className="lva-chips">
              {preview.permissions.map((p) => (
                <li key={p} className={`lva-chip${isSensitive(p) ? " is-sensitive" : ""}`}>
                  <span>{t(K(permKey(p)))}</span>
                  {isSensitive(p) && <span className="lva-sens"><Icon name="warn" size={12} /><span>{t("sensitive")}</span></span>}
                </li>
              ))}
            </ul>
          )}
          <p className="lva-note">{t("mf_review")}</p>
          <div className="lva-row"><Button variant="primary" size="sm" icon="check" loading={busy} onClick={() => onImport(text)}>{t("mf_import")}</Button></div>
        </div>
      )}
    </div>
  );
}

export type RowMode = "view" | "edit" | "rotate" | "revoke";
export interface PluginRowProps {
  t: Tl; plugin: LaPluginView; now: number; busy: boolean;
  onToggle(enabled: boolean): void; onSavePerms(perms: LaPermission[]): void; onRotate(): void; onRevoke(): void;
  /** Chỉ để test/ảnh chụp: mở sẵn một chế độ. */
  initialMode?: RowMode;
}
const STATE_ICON = { active: "check", disabled: "pause", revoked: "stop" } as const;

export function PluginRow({ t, plugin: p, now, busy, onToggle, onSavePerms, onRotate, onRevoke, initialMode = "view" }: PluginRowProps) {
  const [mode, setMode] = useState<RowMode>(initialMode);
  const [draft, setDraft] = useState<LaPermission[]>(p.permissions);
  const cancelRef = useRef<HTMLButtonElement>(null);
  useEffect(() => { if (mode === "rotate" || mode === "revoke") cancelRef.current?.focus(); }, [mode]);
  const revoked = p.state === "revoked";
  const when = p.lastSeenAt === undefined ? t("p_neverSeen") : t("p_lastSeen", { when: ageText(t, p.lastSeenAt, now) });
  const close = () => setMode("view");
  const onKey = (e: React.KeyboardEvent) => { if (e.key === "Escape" && mode !== "view") { e.stopPropagation(); close(); } };
  return (
    <li className={`lva-plugin lva-state-${p.state}`} data-plugin={p.id} onKeyDown={onKey}>
      <div className="lva-plugin-head">
        <span className="lva-plugin-name">{p.name}</span>
        <span className="lva-state"><Icon name={STATE_ICON[p.state]} size={13} /><span>{t(K(`state_${p.state}`))}</span></span>
        {!revoked && <Toggle checked={p.enabled} disabled={busy} label={t("p_enabled", { name: p.name })} onChange={onToggle} />}
      </div>
      <p className="lva-note">
        {[p.origin === "manifest" ? t("p_origin_manifest") : t("p_origin_manual"), p.tokenPrefix ? t("p_token", { prefix: p.tokenPrefix }) : "", p.version ? `v${p.version}` : "", p.author ?? ""].filter(Boolean).join(" · ")}
      </p>
      <p className="lva-note">{when} · {t("p_activities", { n: p.activeCount })}</p>
      {p.description && <p className="lva-note">{p.description}</p>}
      <p className="lva-label">{t("p_perms")}</p>
      {p.permissions.length === 0 ? <p className="lva-note">{t("p_noPerms")}</p> : (
        <ul className="lva-chips" aria-label={t("p_perms")}>
          {p.permissions.map((x) => (
            <li key={x} className={`lva-chip${isSensitive(x) ? " is-sensitive" : ""}`}>
              <span>{t(K(permKey(x)))}</span>
              {isSensitive(x) && <span className="lva-sens"><Icon name="warn" size={12} /><span>{t("sensitive")}</span></span>}
            </li>
          ))}
        </ul>
      )}
      {p.networkHosts.length > 0 && <p className="lva-note">{t("p_hosts", { hosts: p.networkHosts.join(", ") })}</p>}

      {!revoked && mode === "view" && (
        <div className="lva-row">
          <Button size="sm" icon="gear" disabled={busy} onClick={() => { setDraft(p.permissions); setMode("edit"); }}>{t("a_edit")}</Button>
          <Button size="sm" icon="history" disabled={busy} onClick={() => setMode("rotate")}>{t("a_rotate")}</Button>
          <Button size="sm" variant="danger" icon="trash" disabled={busy} onClick={() => setMode("revoke")}>{t("a_revoke")}</Button>
        </div>
      )}
      {mode === "edit" && (
        <div className="lva-panel" role="group" aria-label={t("e_title", { name: p.name })}>
          <PermissionBoxes t={t} value={draft} onChange={setDraft} legend={t("e_title", { name: p.name })} />
          {losesWrite(p.permissions, draft) && <Banner tone="warning">{t("e_writeLoss")}</Banner>}
          <div className="lva-row">
            <Button size="sm" variant="primary" loading={busy} onClick={() => { onSavePerms(draft); close(); }}>{t("e_save")}</Button>
            <Button size="sm" variant="ghost" onClick={close}>{t("e_cancel")}</Button>
          </div>
        </div>
      )}
      {(mode === "rotate" || mode === "revoke") && (
        <div className="lva-panel lva-confirm" role="alertdialog" aria-label={t(mode === "revoke" ? "a_revoke" : "a_rotate")} aria-describedby={`${p.id}-cf`}>
          <p id={`${p.id}-cf`} className="lva-confirm-text">{mode === "revoke" ? t("cf_revoke", { name: p.name }) : t("cf_rotate", { name: p.name })}</p>
          <div className="lva-row">
            <Button size="sm" variant="danger" loading={busy} onClick={() => { (mode === "revoke" ? onRevoke : onRotate)(); close(); }}>{mode === "revoke" ? t("cf_revokeYes") : t("cf_rotateYes")}</Button>
            <Button ref={cancelRef} size="sm" variant="ghost" onClick={close}>{t("cf_cancel")}</Button>
          </div>
        </div>
      )}
    </li>
  );
}

export function ageText(t: Tl, at: number, now: number): string {
  const a = ageOf(at, now);
  return a.unit === "now" ? t("age_now") : t(K(`age_${a.unit}`), { n: a.n });
}
