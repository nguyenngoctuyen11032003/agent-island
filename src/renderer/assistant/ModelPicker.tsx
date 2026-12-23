import { AnimatePresence, motion } from "motion/react";
import { useEffect, useId, useLayoutEffect, useMemo, useRef, useState } from "react";
import type { Effort, ModelInfo, ProviderId } from "../../core/provider-types";
import { useT } from "../i18n";
import { DUR, EASE, ErrorState, Skeleton, SPRING, useMotionPrefs } from "../design";
import { Icon } from "../icons";
import { fmt, type ProvidersState } from "./hooks";
import { filterModels, fold, groupModels, isValidModelId, modelKey, popMaxHeight, providerState, sameModel, shortName, togglePin, usable, type ModelChoice, type ProviderState } from "./models";
import type { AssistantPrefs } from "./prefs";
import { ProviderIcon, StatusDot } from "./ProviderIcon";

import { LOGIN_CMD } from "./errors";
import { isImeKey, isRealKey } from "../i18n/ime";
// Đóng bằng tween ngắn: lò xo phải "lắng" xong mới gỡ popover khỏi DOM (~0,4 s), trong lúc đó nó vẫn che và chặn bấm khung chat.
const EXIT = { duration: DUR.fast / 1000, ease: EASE.out };

type Opt = { kind: "auto" } | { kind: "model"; m: ModelInfo };

export function ModelPicker({ choice, onChoose, effort, onEffort, prov, prefs, updatePrefs, open, setOpen, grab }: {
  choice: ModelChoice; onChoose(c: ModelChoice): void;
  effort: Effort | undefined; onEffort(e: Effort): void;
  prov: ProvidersState; prefs: AssistantPrefs; updatePrefs(f: (p: AssistantPrefs) => AssistantPrefs): void;
  open: boolean; setOpen(v: boolean): void;
  /** Xin bàn phím cho island (island không nhận phím mặc định). */
  grab(): void;
}) {
  const t = useT();
  const reduce = useMotionPrefs().reduced;
  const uid = useId();
  const [q, setQ] = useState("");
  const [active, setActive] = useState(0);
  const [hint, setHint] = useState<string | null>(null);
  const [adding, setAdding] = useState(false);
  const [custom, setCustom] = useState({ provider: "claude" as ProviderId, id: "" });
  const btnRef = useRef<HTMLButtonElement>(null);
  const searchRef = useRef<HTMLInputElement>(null);
  const popRef = useRef<HTMLDivElement>(null);
  const listRef = useRef<HTMLDivElement>(null);

  const selected = choice === "auto" ? undefined : prov.models.find((m) => sameModel(choice, m));
  const stateOf = (p: ProviderId): ProviderState => (prov.providers ? providerState(prov.providers.find((s) => s.id === p)) : "unknown");
  const groups = useMemo(() => groupModels(filterModels(prov.models, q), prefs.pins), [prov.models, q, prefs.pins]);
  const showAuto = prefs.auto && (!q.trim() || "auto tu dong".includes(fold(q.trim())));
  const opts: Opt[] = useMemo(() => [...(showAuto ? [{ kind: "auto" as const }] : []), ...groups.flatMap((g) => g.items.map((m) => ({ kind: "model" as const, m })))], [showAuto, groups]);

  // Mở: xin bàn phím, focus ô lọc, đặt con trỏ ở mục đang chọn. Đóng: trả focus về nút.
  useEffect(() => {
    if (!open) return;
    setQ(""); setHint(null); setAdding(false);
    grab();
    const i = choice === "auto" ? 0 : Math.max(0, opts.findIndex((o) => o.kind === "model" && sameModel(choice, o.m)));
    setActive(i);
    const id = setTimeout(() => searchRef.current?.focus(), 30);
    return () => { clearTimeout(id); btnRef.current?.focus({ preventScroll: true }); };
  }, [open]); // eslint-disable-line react-hooks/exhaustive-deps
  // Bấm ra ngoài popover (khung tin nhắn, ô nhập…): đóng. Trước đây chỉ Esc / chọn model mới đóng được nên popover che mất câu trả lời.
  useEffect(() => {
    if (!open) return;
    const h = (e: PointerEvent) => {
      const el = e.target as Node | null;
      if (el && (popRef.current?.contains(el) || btnRef.current?.contains(el))) return;
      setOpen(false);
    };
    document.addEventListener("pointerdown", h, true);
    return () => document.removeEventListener("pointerdown", h, true);
  }, [open, setOpen]);
  // Cao tối đa = phần còn lại tới đáy khung trợ lý (trần 420px): không bị thanh dưới cắt mất chân popover. Trước đây còn bị kẹp
  // ở nửa island nên khung thường chỉ lộ 2 model rưỡi, phải cuộn mới thấy nhà cung cấp thứ hai.
  useLayoutEffect(() => {
    const pop = popRef.current;
    if (!open || !pop) return;
    const fit = () => {
      const root = pop.closest(".aix")?.getBoundingClientRect();
      if (!root) return;
      // offsetTop: không dính transform của hoạt ảnh mở (getBoundingClientRect lúc này đang lệch -6px và co 0.97).
      const top = (pop.offsetParent?.getBoundingClientRect().top ?? root.top) + pop.offsetTop;
      pop.style.maxHeight = `${popMaxHeight(root.bottom - top)}px`;
    };
    fit();
    window.addEventListener("resize", fit);
    return () => window.removeEventListener("resize", fit);
  }, [open]);
  useEffect(() => { setActive((a) => Math.min(a, Math.max(0, opts.length - 1))); }, [opts.length]);
  useEffect(() => { listRef.current?.querySelector(`[data-i="${active}"]`)?.scrollIntoView({ block: "nearest" }); }, [active]);

  const choose = (o: Opt) => {
    if (o.kind === "auto") { onChoose("auto"); setOpen(false); return; }
    const st = stateOf(o.m.provider);
    if (!usable(st)) { setHint(modelKey(o.m)); return; } // chưa sẵn sàng: hiện hướng dẫn 1 dòng, không chọn
    onChoose({ provider: o.m.provider, id: o.m.id });
    setOpen(false);
  };

  const onKey = (e: React.KeyboardEvent) => {
    if (e.key === "Escape") { e.preventDefault(); e.stopPropagation(); setOpen(false); return; }
    if (e.key === "Tab") { // giữ focus trong popover
      const f = [...(popRef.current?.querySelectorAll<HTMLElement>("button:not([disabled]), input, [tabindex='0']") ?? [])];
      if (!f.length) return;
      const i = f.indexOf(document.activeElement as HTMLElement);
      const n = e.shiftKey ? (i <= 0 ? f.length - 1 : i - 1) : (i === f.length - 1 ? 0 : i + 1);
      e.preventDefault(); f[n]!.focus();
    }
  };
  const onSearchKey = (e: React.KeyboardEvent) => {
    if (isImeKey(e)) return;
    if (e.key === "ArrowDown") { e.preventDefault(); setActive((a) => (opts.length ? (a + 1) % opts.length : 0)); }
    else if (e.key === "ArrowUp") { e.preventDefault(); setActive((a) => (opts.length ? (a - 1 + opts.length) % opts.length : 0)); }
    else if (isRealKey(e)) { e.preventDefault(); const o = opts[active]; if (o) choose(o); }
  };

  const addCustom = () => {
    const id = custom.id.trim();
    if (!isValidModelId(id)) return;
    updatePrefs((p) => ({ ...p, custom: [...p.custom.filter((c) => !(c.provider === custom.provider && c.id === id)), { provider: custom.provider, id }].slice(-20) }));
    onChoose({ provider: custom.provider, id });
    setCustom({ provider: custom.provider, id: "" }); setAdding(false); setOpen(false);
  };

  const stLabel = (s: ProviderState) => t(`models.st_${s}`);
  const btnLabel = choice === "auto" ? t("models.auto") : selected ? shortName(selected) : shortName({ label: "", id: choice.id });
  const btnProvider = choice === "auto" ? "auto" : choice.provider;
  const efforts = selected?.efforts?.length ? selected.efforts : null;
  let idx = showAuto ? 1 : 0;

  return (
    <div className="aix-picker">
      <button ref={btnRef} type="button" className={`aix-pick-btn ${open ? "on" : ""}`} onPointerDown={() => grab()} onClick={() => setOpen(!open)}
        aria-haspopup="dialog" aria-expanded={open} title={t("models.picker")} aria-label={`${t("models.picker")}: ${btnLabel}`}>
        <ProviderIcon id={btnProvider} size={15} />
        <span className="aix-pick-name">{btnLabel}</span>
        {efforts && effort && <span className="aix-pick-eff">· {t(`models.effort_${effort}`)}</span>}
        <span className="aix-chev" aria-hidden="true"><Icon name="chev" size={12} /></span>
      </button>
      <AnimatePresence>
        {open && (
          <motion.div ref={popRef} className="aix-pop" role="dialog" aria-modal="true" aria-label={t("models.list")} onKeyDown={onKey}
            initial={reduce ? false : { opacity: 0, y: -6, scale: 0.97 }} animate={{ opacity: 1, y: 0, scale: 1 }} exit={reduce ? { opacity: 0 } : { opacity: 0, y: -4, scale: 0.98, transition: EXIT }} transition={reduce ? { duration: 0 } : SPRING.snappy}>
            <input ref={searchRef} className="aix-pop-search" value={q} placeholder={t("models.search")} onChange={(e) => { setQ(e.target.value); setActive(0); }} onKeyDown={onSearchKey}
              role="combobox" aria-expanded="true" aria-controls={`${uid}-list`} aria-activedescendant={opts.length ? `${uid}-o${active}` : undefined} aria-autocomplete="list" spellCheck={false} />
            <div className="aix-pop-list" id={`${uid}-list`} role="listbox" ref={listRef} aria-label={t("models.list")}>
              {showAuto && (
                <div className={`aix-opt ${active === 0 ? "act" : ""} ${choice === "auto" ? "sel" : ""}`} id={`${uid}-o0`} data-i={0} role="option" aria-selected={choice === "auto"}
                  onClick={() => choose({ kind: "auto" })} onMouseMove={() => setActive(0)}>
                  <ProviderIcon id="auto" size={18} />
                  <span className="aix-opt-tx"><b>{t("models.auto")}</b><small>{t("models.autoDesc")}</small></span>
                  {choice === "auto" && <span className="aix-tick" aria-hidden="true"><Icon name="check" size={14} /></span>}
                </div>
              )}
              {groups.map((g) => (
                <div key={g.id} role="group" aria-label={t(`models.${g.id}`)}>
                  <div className="aix-grp" aria-hidden="true">
                    {g.id !== "pinned" && <StatusDot state={stateOf(g.id)} label={stLabel(stateOf(g.id))} />}
                    <span>{t(`models.${g.id}`)}</span>
                    {g.id !== "pinned" && <small>{stLabel(stateOf(g.id))}</small>}
                  </div>
                  {g.items.map((m) => {
                    const i = idx++;
                    const st = stateOf(m.provider);
                    const key = modelKey(m);
                    const pinned = prefs.pins.includes(key);
                    const sel = sameModel(choice, m);
                    return (
                      <div key={key}>
                        <div className={`aix-opt ${i === active ? "act" : ""} ${sel ? "sel" : ""} ${usable(st) ? "" : "off"}`} id={`${uid}-o${i}`} data-i={i} role="option" aria-selected={sel} aria-disabled={!usable(st)}
                          onClick={() => choose({ kind: "model", m })} onMouseMove={() => setActive(i)}>
                          <ProviderIcon id={m.provider} size={18} />
                          <span className="aix-opt-tx"><b>{m.label || m.id}</b><small>{m.custom ? m.id : m.description ?? m.id}</small></span>
                          {/* Dấu chọn đứng TRƯỚC nhãn hạng: nhãn của mọi dòng thẳng một cột. */}
                          {sel && <span className="aix-tick" aria-hidden="true"><Icon name="check" size={14} /></span>}
                          {m.custom ? <span className="aix-tier custom">{t("models.custom")}</span> : m.tier && <span className={`aix-tier ${m.tier}`}>{t(`models.tier_${m.tier}`)}</span>}
                          {g.id === "pinned" && <StatusDot state={st} label={stLabel(st)} />}
                          <button type="button" className={`aix-pin ${pinned ? "on" : ""}`} tabIndex={-1} aria-label={pinned ? t("models.unpin") : t("models.pin")} title={pinned ? t("models.unpin") : t("models.pin")}
                            onClick={(e) => { e.stopPropagation(); updatePrefs((p) => ({ ...p, pins: togglePin(p.pins, key) })); }}><Icon name="pin" size={12} /></button>
                        </div>
                        {hint === key && (
                          <div className="aix-opt-hint" role="status">
                            <span>{st === "login" ? fmt(t("models.hint_login"), { p: t(`models.${m.provider}`), cmd: LOGIN_CMD[m.provider] }) : fmt(t("models.hint_missing"), { p: t(`models.${m.provider}`) })}</span>
                            <button type="button" className="aix-mini" disabled={prov.checking} onClick={() => prov.recheck()}>{prov.checking ? t("models.checking") : t("models.recheck")}</button>
                          </div>
                        )}
                      </div>
                    );
                  })}
                </div>
              ))}
              {opts.length === 0 && prov.modelsAvailable && <div className="aix-pop-empty">{t("models.noResults")}</div>}
            </div>
            {/* Trạng thái nằm NGOÀI listbox (listbox chỉ chứa option/group): đang tải = khung xương; lỗi = nói rõ + cách sửa + Thử lại. */}
            {!prov.modelsAvailable && prov.checking && <Skeleton rows={3} label={t("models.checking")} />}
            {!prov.modelsAvailable && !prov.checking && <ErrorState title={t("models.unavailableTitle")} detail={t("models.unavailable")} fix={t("models.unavailableFix")} retryLabel={t("models.recheck")} onRetry={prov.recheck} />}
            {efforts && (
              <div className="aix-eff" role="radiogroup" aria-label={t("models.effort")}>
                <span>{t("models.effort")}</span>
                <div className="aix-seg">
                  {efforts.map((e) => (
                    <button key={e} type="button" role="radio" aria-checked={(effort ?? "medium") === e} className={(effort ?? "medium") === e ? "on" : ""} onClick={() => onEffort(e)}>{t(`models.effort_${e}`)}</button>
                  ))}
                </div>
              </div>
            )}
            <div className="aix-pop-foot">
              {adding ? (
                <form className="aix-add" onSubmit={(e) => { e.preventDefault(); addCustom(); }}>
                  <div className="aix-seg sm">
                    {(["claude", "codex"] as const).map((p) => <button key={p} type="button" aria-pressed={custom.provider === p} className={custom.provider === p ? "on" : ""} onClick={() => setCustom((c) => ({ ...c, provider: p }))}>{t(`models.${p}`)}</button>)}
                  </div>
                  <input autoFocus value={custom.id} placeholder={t("models.customPh")} spellCheck={false} maxLength={100} aria-invalid={!!custom.id.trim() && !isValidModelId(custom.id.trim())}
                    onChange={(e) => setCustom((c) => ({ ...c, id: e.target.value }))} aria-label={t("models.customPh")} />
                  <button type="submit" className="aix-mini pri" disabled={!isValidModelId(custom.id.trim())}>{t("models.add")}</button>
                  {!!custom.id.trim() && !isValidModelId(custom.id.trim()) && <div className="aix-add-err" role="alert">{t("models.invalidId")}</div>}
                </form>
              ) : (
                <>
                  <button type="button" className="aix-mini" onClick={() => setAdding(true)}><Icon name="plus" size={12} /> {t("models.addCustom")}</button>
                  <span className="aix-keys" aria-hidden="true">{t("models.keys")}</span>
                </>
              )}
            </div>
          </motion.div>
        )}
      </AnimatePresence>
    </div>
  );
}
