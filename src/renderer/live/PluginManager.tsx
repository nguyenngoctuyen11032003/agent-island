import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import type { LaPermission, LaPluginView, PluginManifest } from "../../core/m9-types";
import { EmptyState, ErrorState, Section, Skeleton } from "../design";
import { createLaBridge, type BridgeCode, type BridgeResult, type LaBridge } from "./bridge";
import { langOf, makeTl, type Tl } from "./i18n";
import { losesWrite } from "./model";
import { CreatePluginForm, ManifestImport, PluginRow, TokenReveal, type CreateInput, type Reveal } from "./PluginParts";

export type PluginLoad = "loading" | "ready" | "error" | "offline";
export interface Message { tone: "ok" | "error"; text: string }

export interface PluginManagerViewProps {
  t: Tl;
  now: number;
  load: PluginLoad;
  plugins: LaPluginView[];
  /** Token vừa tạo/xoay/nhập: hiện đúng một lần. */
  reveal: Reveal | null;
  message: Message | null;
  busyId: string | null;
  creating: boolean;
  /** Đổi giá trị để đặt lại các biểu mẫu sau khi tạo/nhập xong. */
  formKey: number;
  onRetry(): void;
  onCreate(input: CreateInput): void;
  onPreview(text: string): Promise<BridgeResult<PluginManifest>>;
  onImport(text: string): void;
  onCloseReveal(): void;
  onToggle(p: LaPluginView, enabled: boolean): void;
  onSavePerms(p: LaPluginView, perms: LaPermission[]): void;
  onRotate(p: LaPluginView): void;
  onRevoke(p: LaPluginView): void;
}

export function PluginManagerView(v: PluginManagerViewProps) {
  const { t } = v;
  return (
    <div className="lva-plugins">
      <h3 className="lva-s-title">{t("p_title")}</h3>
      <p className="lva-note">{t("p_intro")}</p>
      <p className={`lva-msg${v.message?.tone === "error" ? " lva-bad" : ""}`} role="status" aria-live="polite">{v.message?.text ?? ""}</p>
      {v.reveal && <TokenReveal t={t} reveal={v.reveal} onClose={v.onCloseReveal} />}

      <Section title={t("p_list")}>
        {v.load === "loading" && <Skeleton rows={3} label={t("p_loading")} />}
        {v.load === "offline" && <EmptyState icon="warn" title={t("p_offline")} />}
        {v.load === "error" && <ErrorState title={t("p_loadError")} retryLabel={t("retry")} onRetry={v.onRetry} />}
        {v.load === "ready" && v.plugins.length === 0 && <EmptyState icon="plus" title={t("p_empty")} hint={t("p_emptyHint")} />}
        {v.load === "ready" && v.plugins.length > 0 && (
          <ul className="lva-plugin-list" aria-label={t("p_list")}>
            {v.plugins.map((p) => (
              <PluginRow key={p.id} t={t} plugin={p} now={v.now} busy={v.busyId === p.id}
                onToggle={(on) => v.onToggle(p, on)} onSavePerms={(perms) => v.onSavePerms(p, perms)} onRotate={() => v.onRotate(p)} onRevoke={() => v.onRevoke(p)} />
            ))}
          </ul>
        )}
      </Section>

      <Section title={t("c_title")}><CreatePluginForm key={`c${v.formKey}`} t={t} busy={v.creating} onCreate={v.onCreate} /></Section>
      <Section title={t("mf_title")}><ManifestImport key={`m${v.formKey}`} t={t} busy={v.creating} onPreview={v.onPreview} onImport={v.onImport} /></Section>
    </div>
  );
}

export interface PluginManagerProps {
  vi: boolean;
  /** Tiêm cầu IPC (mặc định window.island.la). */
  bridge?: LaBridge;
}

const failText = (t: Tl, code: BridgeCode): string => (code === "no-bridge" ? t("m_noBridge") : t("m_failed"));

/** Quản lý plugin: tạo, hiện token một lần, xoay, thu hồi, bật/tắt, sửa quyền, nhập manifest (xem trước + duyệt quyền). */
export function PluginManager({ vi, bridge }: PluginManagerProps) {
  const t = useMemo(() => makeTl(langOf(vi)), [vi]);
  const b = useMemo(() => bridge ?? createLaBridge(), [bridge]);
  const [load, setLoad] = useState<PluginLoad>("loading");
  const [plugins, setPlugins] = useState<LaPluginView[]>([]);
  const [reveal, setReveal] = useState<Reveal | null>(null);
  const [message, setMessage] = useState<Message | null>(null);
  const [busyId, setBusyId] = useState<string | null>(null);
  const [creating, setCreating] = useState(false);
  const [formKey, setFormKey] = useState(0);
  const [now, setNow] = useState(() => Date.now());
  const alive = useRef(true);
  useEffect(() => { alive.current = true; return () => { alive.current = false; }; }, []);

  const refresh = useCallback(() => {
    if (!b.available()) { setLoad("offline"); return; }
    void b.plugins().then((r) => {
      if (!alive.current) return;
      if (r.ok) { setPlugins(r.value); setLoad("ready"); setNow(Date.now()); } else setLoad(r.code === "no-bridge" ? "offline" : "error");
    });
  }, [b]);
  useEffect(() => { refresh(); return b.onPlugins((l) => { if (alive.current) { setPlugins(l); setLoad("ready"); setNow(Date.now()); } }); }, [b, refresh]);

  const fail = (code: BridgeCode) => setMessage({ tone: "error", text: failText(t, code) });
  const ok = (text: string) => setMessage({ tone: "ok", text });

  const afterToken = (kind: Reveal["kind"], name: string, r: BridgeResult<{ token: string; plugin?: LaPluginView }>) => {
    if (!alive.current) return;
    if (!r.ok) { fail(r.code); return; }
    setReveal({ name: r.value.plugin?.name ?? name, token: r.value.token, kind });
    setMessage(null);
    setFormKey((k) => k + 1);
    refresh();
  };
  const run = async <T,>(id: string, f: () => Promise<BridgeResult<T>>, done: (v: T) => void) => {
    setBusyId(id);
    const r = await f();
    if (!alive.current) return;
    setBusyId(null);
    if (r.ok) { done(r.value); refresh(); } else fail(r.code);
  };
  return (
    <PluginManagerView t={t} now={now} load={load} plugins={plugins} reveal={reveal} message={message} busyId={busyId} creating={creating} formKey={formKey}
      onRetry={refresh}
      onCreate={(input) => { setCreating(true); void b.pluginCreate(input).then((r) => { if (alive.current) setCreating(false); afterToken("created", input.name, r); }); }}
      onPreview={(text) => b.manifestPreview(text)}
      onImport={(text) => { setCreating(true); void b.pluginImport(text).then((r) => { if (alive.current) setCreating(false); afterToken("imported", "", r); }); }}
      onCloseReveal={() => setReveal(null)}
      onToggle={(p, on) => void run(p.id, () => b.pluginSetEnabled(p.id, on), () => ok(t(on ? "m_enabled" : "m_disabled", { name: p.name })))}
      onSavePerms={(p, perms) => void run(p.id, () => b.pluginSetPermissions(p.id, perms), () => ok(t(losesWrite(p.permissions, perms) ? "e_savedLoss" : "e_saved", { name: p.name })))}
      onRotate={(p) => void run(p.id, () => b.pluginRotate(p.id), (v) => { setReveal({ name: p.name, token: v.token, kind: "rotated" }); setMessage(null); })}
      onRevoke={(p) => void run(p.id, () => b.pluginRevoke(p.id), () => ok(t("m_revoked", { name: p.name })))}
    />
  );
}
export default PluginManager;
