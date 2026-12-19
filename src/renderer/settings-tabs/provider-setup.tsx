import { useState, useSyncExternalStore } from "react";
import type { CliSetupEvent, ProviderId, ProviderStatus } from "../../core/provider-types";
import { fmt } from "../assistant/hooks";
import { api, onEvent } from "../ipc-ns";
import { t as tr, type Key, type Lang } from "../i18n";
import { refreshAssistantData } from "./assistant-data";

/*
 * "Cài và đăng nhập" ngay trong ứng dụng, cho máy không có Claude/Codex CLI (giống tiện ích VS Code).
 * Main (providers/cli-setup.ts) tải CLI chính thức + chạy lệnh đăng nhập chính thức; ở đây chỉ hiện tiến trình, liên kết/mã dự phòng và nút.
 * Renderer chỉ gửi id nhà cung cấp (và mã xác thực người dùng dán); không gửi đường dẫn hay URL.
 */

type Events = Partial<Record<ProviderId, CliSetupEvent>>;
let events: Events = {};
const subs = new Set<() => void>();
let off: (() => void) | null = null;
const emit = () => subs.forEach((f) => f());
const providers = () => api("providers");

function put(ev: CliSetupEvent) {
  events = { ...events, [ev.id]: ev };
  emit();
  // Xong/lỗi/hủy → dò lại trạng thái thật (đã cài? đã đăng nhập?) để nút và dấu trạng thái đổi theo.
  if (ev.state !== "running") refreshAssistantData();
}

function subscribe(f: () => void): () => void {
  if (subs.size === 0) {
    try {
      off = onEvent("providers", "setup", put);
      void providers().state().then((list) => { for (const e of Array.isArray(list) ? list : []) if (e.state === "running") put(e); }, () => undefined);
    } catch { /* ngoài Electron (test): không có kênh */ }
  }
  subs.add(f);
  return () => { subs.delete(f); if (subs.size === 0) { off?.(); off = null; } };
}

const useEvents = () => useSyncExternalStore(subscribe, () => events, () => events);

/** Đặt lại kho (test). */
export function resetProviderSetup(): void { events = {}; emit(); }
/** Cho test: đẩy một sự kiện như thể main vừa phát. */
export function pushSetupEvent(ev: CliSetupEvent): void { put(ev); }

const mb = (n: number) => Math.round(n / 1024 / 1024);

/** Chữ mô tả bước đang chạy. */
export function stepText(ev: CliSetupEvent, t: (k: Key) => string): string {
  if (ev.phase === "logout") return t("assistant.su_loggingOut");
  switch (ev.step) {
    case "download": return ev.total ? fmt(t("assistant.su_download"), { a: mb(ev.bytes ?? 0), b: mb(ev.total) }) : fmt(t("assistant.su_downloadNoTotal"), { a: mb(ev.bytes ?? 0) });
    case "verify": return t("assistant.su_verify");
    case "extract": return t("assistant.su_extract");
    case "check": return t("assistant.su_check");
    case "browser": return t("assistant.su_browser");
    case "code": case "wait": return t("assistant.su_wait");
    default: return t("assistant.su_fetch");
  }
}

export function ProviderSetup({ id, p, hasCustomPath, L }: { id: ProviderId; p: ProviderStatus | undefined; hasCustomPath: boolean; L: Lang }) {
  const t = (k: Key) => tr(L, k);
  const ev = useEvents()[id];
  const [code, setCode] = useState("");
  const [copied, setCopied] = useState(false);
  const running = ev?.state === "running";
  const call = (fn: () => Promise<unknown>) => { void fn().catch(() => undefined); };
  const installed = !!p?.installed;

  if (running && ev) {
    const installing = ev.phase === "install";
    return (
      <div className="asx-setup" data-state="running" aria-live="polite">
        <div className="sd">{stepText(ev, t)}</div>
        {installing && <progress max={100} value={ev.pct ?? undefined} aria-label={stepText(ev, t)} />}
        {ev.phase === "login" && ev.code && <div className="asx-setup-code" aria-label={t("assistant.su_deviceCode")}><span className="sd">{t("assistant.su_deviceCode")}</span> <code>{ev.code}</code></div>}
        {ev.phase === "login" && ev.url && (
          <div className="asx-prov-f">
            <span className="sd">{t("assistant.su_link")}</span>
            <code className="asx-setup-url" title={ev.url}>{ev.url}</code>
            <button type="button" onClick={() => call(() => providers()["open-url"](id))}>{t("assistant.su_open")}</button>
            <button type="button" onClick={() => { void navigator.clipboard?.writeText(ev.url!).then(() => { setCopied(true); setTimeout(() => setCopied(false), 1500); }, () => undefined); }}>{copied ? t("assistant.su_copied") : t("assistant.su_copy")}</button>
          </div>
        )}
        {ev.phase === "login" && ev.needCode && (
          <form className="asx-prov-f" onSubmit={(e) => { e.preventDefault(); if (code.trim()) { call(() => providers().code(id, code.trim())); setCode(""); } }}>
            <span className="sd">{t("assistant.su_code")}</span>
            <input type="text" value={code} autoComplete="off" spellCheck={false} placeholder={t("assistant.su_codePh")} aria-label={t("assistant.su_codePh")} onChange={(e) => setCode(e.target.value)} />
            <button type="submit" disabled={!code.trim()}>{t("assistant.su_codeSend")}</button>
          </form>
        )}
        {ev.phase !== "logout" && <div className="asx-prov-f"><button type="button" onClick={() => call(() => providers().cancel(id))}>{t("assistant.su_cancel")}</button></div>}
      </div>
    );
  }

  const failed = ev?.state === "error" ? ev.message : undefined;
  return (
    <div className="asx-setup" data-state={installed ? (p?.loggedIn === true ? "ready" : "login") : "missing"}>
      <div className="asx-prov-f">
        {!installed && !hasCustomPath && <button type="button" className="asx-primary" onClick={() => call(() => providers().setup(id))}>{t("assistant.su_install")}</button>}
        {installed && p?.loggedIn !== true && <button type="button" className="asx-primary" onClick={() => call(() => providers().login(id))}>{t("assistant.su_login")}</button>}
        {installed && p?.loggedIn !== true && id === "codex" && <button type="button" onClick={() => call(() => providers().login(id, { device: true }))}>{t("assistant.su_device")}</button>}
        {installed && p?.loggedIn === true && <button type="button" onClick={() => call(() => providers().logout(id))}>{t("assistant.su_logout")}</button>}
        {p?.managed && <span className="asx-chip">{t("assistant.su_managed")}</span>}
      </div>
      {!installed && !hasCustomPath && <div className="sd asx-prov-n">{t(id === "claude" ? "assistant.su_noteClaude" : "assistant.su_noteCodex")}</div>}
      {installed && p?.loggedIn !== true && <div className="sd asx-prov-n">{t("assistant.su_noteLogin")}</div>}
      {failed && <div className="sd asx-prov-n err" role="alert">{t("assistant.su_failed")}: {failed}</div>}
    </div>
  );
}
