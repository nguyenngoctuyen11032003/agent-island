import { lazy, Suspense, useCallback, useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import type { QuickToolId, QuickToolInfo } from "../../core/m8-types";
import type { QuickRepo, QuickRunResult, QuickSettingsX } from "../../core/quick-types";
import { EmptyState, ErrorState, Skeleton } from "../design";
import { Icon } from "../icons";
import { createQuickApi, type QuickApi } from "./api";
import { useTq, type Tq } from "./i18n";
import { enabledTools, errorText, reasonText, toolKey } from "./model";

const ColorPicker = lazy(() => import("./ColorPicker"));
const Clocks = lazy(() => import("./Clocks"));
const UnitConverter = lazy(() => import("./UnitConverter"));
const Screenshot = lazy(() => import("./Screenshot"));

/** Công cụ mở rộng được trong thẻ (có giao diện riêng); còn lại bấm là chạy ngay. */
const EXPANDABLE: ReadonlySet<QuickToolId> = new Set(["eyedropper", "screenshot", "clocks", "units", "repo"]);

export interface CardProps {
  t: Tq;
  tool: QuickToolInfo;
  open: boolean;
  onToggle(): void;
  body: ReactNode;
}

/** Một thẻ công cụ. Thân thẻ (nặng) chỉ được tạo khi mở. */
export function ToolCard({ t, tool, open, onToggle, body }: CardProps) {
  const name = t(toolKey(tool.id));
  const expandable = EXPANDABLE.has(tool.id);
  const bodyId = `qkt-body-${tool.id}`;
  return (
    <li className={`qkt-card${open ? " is-open" : ""}${tool.available ? "" : " is-off"}`} data-tool={tool.id}>
      <button type="button" className="qkt-card-head" disabled={!tool.available} aria-expanded={expandable ? open : undefined} aria-controls={expandable && open ? bodyId : undefined}
        aria-label={tool.available ? (expandable ? (open ? t("close", { name }) : t("open", { name })) : name) : `${name}. ${t("unavailable", { reason: reasonText(t, tool.reason) })}`} onClick={onToggle}>
        <span className="qkt-card-icon" aria-hidden="true"><Icon name={tool.icon} size={18} /></span>
        <span className="qkt-card-text">
          <span className="qkt-card-name">{name}</span>
          <span className="qkt-card-desc">{tool.available ? t(toolKey(tool.id, "_d")) : t("unavailable", { reason: reasonText(t, tool.reason) })}</span>
        </span>
      </button>
      {expandable && open && <div id={bodyId} className="qkt-card-body" role="region" aria-label={name}>{body}</div>}
    </li>
  );
}

export interface PanelViewProps {
  t: Tq;
  state: "loading" | "error" | "ready";
  tools: QuickToolInfo[];
  openId: QuickToolId | null;
  status: string;
  onToggle(tool: QuickToolInfo): void;
  onRetry(): void;
  renderBody(tool: QuickToolInfo): ReactNode;
}

export function QuickPanelView({ t, state, tools, openId, status, onToggle, onRetry, renderBody }: PanelViewProps) {
  if (state === "loading") return <Skeleton rows={2} label={t("loading")} />;
  if (state === "error") return <ErrorState title={t("loadError")} retryLabel={t("retry")} onRetry={onRetry} />;
  if (tools.length === 0) return <EmptyState icon="tools" title={t("empty")} hint={t("emptyHint")} action={{ label: t("openSettings"), onClick: () => void window.island.invoke("app:settings", "#tools") }} />;
  return (
    <div className="qkt">
      <ul className="qkt-grid" aria-label={t("title")}>
        {tools.map((tool) => <ToolCard key={tool.id} t={t} tool={tool} open={openId === tool.id} onToggle={() => onToggle(tool)} body={openId === tool.id ? renderBody(tool) : null} />)}
      </ul>
      <p className="qkt-status" role="status" aria-live="polite">{status}</p>
    </div>
  );
}

export interface QuickPanelProps {
  /** settings.features.quick (đã gộp mặc định). */
  settings: Pick<QuickSettingsX, "enabled" | "groups" | "clocks"> & { shotDir?: string };
  /** Lưu thay đổi cài đặt (vd thêm/xóa múi giờ): setFeature("quick", patch). */
  onSettings?(patch: Partial<QuickSettingsX>): void;
  /** Mở tab của island (kết quả `{kind:"openTab"}`). Người tích hợp nối với island. */
  onOpenTab?(tab: string): void;
  /** Tiêm cầu IPC (mặc định window.island.qt). */
  api?: QuickApi;
}

/** Lưới công cụ nhanh đã bật. Không hẹn giờ/poll: chỉ tải danh sách khi mở hoặc khi cài đặt đổi. */
export function QuickPanel({ settings, onSettings, onOpenTab, api }: QuickPanelProps) {
  const { t } = useTq();
  const a = useMemo(() => api ?? createQuickApi(), [api]);
  const [state, setState] = useState<PanelViewProps["state"]>("loading");
  const [list, setList] = useState<QuickToolInfo[]>([]);
  const [openId, setOpenId] = useState<QuickToolId | null>(null);
  const [status, setStatus] = useState("");
  const [repos, setRepos] = useState<QuickRepo[] | null>(null);
  const alive = useRef(true);
  useEffect(() => { alive.current = true; return () => { alive.current = false; }; }, []);

  const key = `${settings.enabled.join(",")}|${settings.groups.join(",")}`;
  const load = useCallback(() => {
    setState((s) => (s === "ready" ? s : "loading"));
    a.list().then((l) => { if (alive.current) { setList(l); setState("ready"); } }).catch(() => { if (alive.current) setState("error"); });
  }, [a]);
  useEffect(() => { load(); }, [load, key]);

  const tools = useMemo(() => enabledTools(list), [list]);
  const report = (r: QuickRunResult) => {
    const msg = r.ok ? (r.action.kind === "spawned" ? t("spawned", { dir: r.action.dir }) : r.message) : errorText(t, r.code, r.message) ?? "";
    setStatus(msg);
  };
  // Đang chạy: bấm đúp không mở hai cửa sổ.
  const running = useRef(new Set<string>());
  const once = (key: string, fn: () => Promise<unknown>) => {
    if (running.current.has(key)) return;
    running.current.add(key);
    void fn().finally(() => running.current.delete(key));
  };
  const toggle = (tool: QuickToolInfo) => {
    setStatus("");
    if (EXPANDABLE.has(tool.id)) {
      if (openId === tool.id) { setOpenId(null); return; }
      setOpenId(tool.id);
      if (tool.id === "repo") {
        setRepos(null);
        a.run("repo").then((r) => { if (!alive.current) return; if (r.action.kind === "pickRepo") setRepos(r.action.repos); else { setRepos([]); report(r); } }).catch(() => { if (alive.current) { setRepos([]); setStatus(t("errGeneric")); } });
      }
      return;
    }
    setOpenId(null);
    setStatus(t("working"));
    once(tool.id, () => a.run(tool.id).then((r) => { if (!alive.current) return; if (r.ok && r.action.kind === "openTab") { setStatus(""); onOpenTab?.(r.action.tab); } else report(r); }).catch(() => { if (alive.current) setStatus(t("errGeneric")); }));
  };
  const openRepo = (dir: string) => {
    setStatus(t("working"));
    once(`repo:${dir}`, () => a.run("repo", { dir }).then((r) => { if (alive.current) report(r); }).catch(() => { if (alive.current) setStatus(t("errGeneric")); }));
  };

  const renderBody = (tool: QuickToolInfo): ReactNode => {
    const fallback = <Skeleton rows={2} label={t("loading")} />;
    switch (tool.id) {
      case "eyedropper": return <Suspense fallback={fallback}><ColorPicker api={a} /></Suspense>;
      case "screenshot": return <Suspense fallback={fallback}><Screenshot api={a} folder={settings.shotDir ?? ""} /></Suspense>;
      case "clocks": return <Suspense fallback={fallback}><Clocks zones={settings.clocks} onZones={onSettings ? (clocks) => onSettings({ clocks }) : undefined} /></Suspense>;
      case "units": return <Suspense fallback={fallback}><UnitConverter api={a} /></Suspense>;
      case "repo": return repos === null ? fallback : repos.length === 0 ? <p className="qkt-note">{t("noRepos")}</p> : (
        <ul className="qkt-repos" aria-label={t("pickRepo")}>
          {repos.map((r) => <li key={r.dir}><button type="button" className="qkt-repo" onClick={() => openRepo(r.dir)}><span className="qkt-repo-name">{r.name}</span><span className="qkt-repo-dir">{r.dir}</span></button></li>)}
        </ul>
      );
      default: return null;
    }
  };

  return <QuickPanelView t={t} state={state} tools={tools} openId={openId} status={status} onToggle={toggle} onRetry={load} renderBody={renderBody} />;
}
export default QuickPanel;
