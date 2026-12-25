import { useEffect, useMemo, useRef, useState } from "react";
import { normalizeSymbi, SYMBI_ENERGIES, SYMBI_ENERGY, SYMBI_LIMITS, type SymbiKind, type SymbiSettings } from "../../core/symbi/types";
import { Segmented, Slider } from "../design";
import { keyToNav, moveIndex } from "../design/nav";
import { Group, Row, Toggle, useFlushOnUnload } from "../settings-ui";
import type { SettingsTabProps } from "../settings-tabs/types";
import { css } from "./draw-ink";
import dict from "./i18n";
import { PetStage } from "./PetStage";

/** màu hợp với từng nhân vật khi vừa đổi sang */
const NATURAL: Record<SymbiKind, SymbiSettings["energy"]> = { ink: "blue", cat: "gold" };

/** Cài đặt › Giao diện › Thú cưng và con trỏ. */
export function SymbiSettingsGroup({ settings, lang, setFeature, setMsg }: Pick<SettingsTabProps, "settings" | "lang" | "setFeature" | "setMsg">) {
  const k = dict[lang];
  const saved = useMemo(() => normalizeSymbi(settings.features?.symbi), [settings.features?.symbi]);
  // thanh trượt: khung thử đổi ngay, chỉ lưu khi ngừng kéo
  const [draft, setDraft] = useState<Partial<SymbiSettings>>({});
  const pending = useRef<Partial<SymbiSettings>>({});
  const timer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);
  const save = (p: Partial<SymbiSettings>) => void setFeature("symbi", p).catch(() => setMsg(k.saveFail));
  const flush = () => { clearTimeout(timer.current); const p = pending.current; pending.current = {}; if (Object.keys(p).length) save(p); };
  const flushRef = useRef(flush); flushRef.current = flush;
  useEffect(() => () => flushRef.current(), []);
  useFlushOnUnload(flush);
  useEffect(() => { if (!Object.keys(pending.current).length) setDraft({}); }, [saved]);
  const slide = (p: Partial<SymbiSettings>) => { setDraft((d) => ({ ...d, ...p })); Object.assign(pending.current, p); clearTimeout(timer.current); timer.current = setTimeout(() => flushRef.current(), 200); };
  const s: SymbiSettings = { ...saved, ...draft };
  const pick = (kind: SymbiKind) => save(s.energy === NATURAL[s.kind] ? { kind, energy: NATURAL[kind] } : { kind });

  const dotKey = (e: React.KeyboardEvent<HTMLDivElement>) => {
    const nav = keyToNav(e.key, "both");
    if (!nav) return;
    e.preventDefault();
    const to = moveIndex(SYMBI_ENERGIES.map(() => false), SYMBI_ENERGIES.indexOf(s.energy), nav);
    save({ energy: SYMBI_ENERGIES[to]! });
    (e.currentTarget.children[to] as HTMLElement | undefined)?.focus();
  };

  return (
    <Group title={k.group}>
      <Row title={k.pet} desc={k.petD}><Toggle on={s.pet} onChange={(v) => save({ pet: v })} label={k.pet} /></Row>
      <Row title={k.kind}>
        <Segmented<SymbiKind> label={k.kind} value={s.kind} onChange={pick} options={[{ value: "ink", label: k.ink }, { value: "cat", label: k.cat }]} />
      </Row>
      <Row title={k.preview} desc={k.previewD} stack><PetStage settings={s} lang={lang} /></Row>
      <Row title={k.size}><Slider label={k.size} value={s.size} min={SYMBI_LIMITS.size[0]} max={SYMBI_LIMITS.size[1]} step={5} format={(v) => `${v}%`} onChange={(size) => slide({ size })} /></Row>
      {s.kind === "ink" && <Row title={k.tendrils}><Slider label={k.tendrils} value={s.tendrils} min={SYMBI_LIMITS.tendrils[0]} max={SYMBI_LIMITS.tendrils[1]} onChange={(tendrils) => slide({ tendrils })} /></Row>}
      <Row title={k.energy}>
        <div className="pet-dots" role="radiogroup" aria-label={k.energy} onKeyDown={dotKey}>
          {SYMBI_ENERGIES.map((e) => <button key={e} type="button" className="pet-dot" role="radio" tabIndex={s.energy === e ? 0 : -1} aria-checked={s.energy === e} aria-label={k[e]} title={k[e]} style={{ "--dot": css(e === "white" ? SYMBI_ENERGY[e].light : SYMBI_ENERGY[e].deep) } as React.CSSProperties} onClick={() => save({ energy: e })} />)}
        </div>
      </Row>
      <Row title={k.mode}><Segmented<SymbiSettings["mode"]> label={k.mode} value={s.mode} onChange={(mode) => save({ mode })} options={[{ value: "follow", label: k.follow }, { value: "corner", label: k.corner }]} /></Row>
      <Row title={k.sound} desc={k.soundD}><Segmented<SymbiSettings["sound"]> label={k.sound} value={s.sound} onChange={(sound) => save({ sound })} options={[{ value: "off", label: k.off }, { value: "subtle", label: k.subtle }, { value: "full", label: k.full }]} /></Row>
      <Row title={k.sleepSec}><Slider label={k.sleepSec} value={s.sleepSec} min={SYMBI_LIMITS.sleepSec[0]} max={SYMBI_LIMITS.sleepSec[1]} step={5} format={(v) => k.seconds.replace("{n}", String(v))} onChange={(sleepSec) => slide({ sleepSec })} /></Row>
      <Row title={k.fullscreen} desc={k.fullscreenD}><Toggle on={s.hideFullscreen} onChange={(v) => save({ hideFullscreen: v })} label={k.fullscreen} /></Row>
      <Row title={k.cursor} desc={k.cursorD}><Toggle on={s.cursor} onChange={(v) => save({ cursor: v })} label={k.cursor} /></Row>
    </Group>
  );
}
