// Bộ chứa trang Cài đặt "Điều khiển máy": nạp cu:status + nhật ký, giữ trạng thái cục bộ (xác nhận bật, mức/phút của phiên mới).
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import type { CuAuditRecord, SessionLevel } from "../../core/cu/types";
import type { SettingsTabProps } from "../settings-tabs/types";
import { cuClient } from "./client";
import { makeCuT } from "./i18n";
import { isLevel, startFailKey } from "./model";
import { CU_DEFAULTS, CuSettingsView, type CuConfig } from "./SettingsView";
import { useCuStatus } from "./useCuStatus";
import { coreHotkeys, featureHotkeys } from "../profiles/settings/other-hotkeys";

export function readCfg(raw: unknown): CuConfig {
  const r = (raw && typeof raw === "object" ? raw : {}) as Partial<CuConfig>;
  const n = (v: unknown, lo: number, hi: number, d: number) => (typeof v === "number" && Number.isFinite(v) ? Math.min(hi, Math.max(lo, Math.round(v))) : d);
  return {
    enabled: r.enabled === true,
    level: isLevel(r.level) ? r.level : CU_DEFAULTS.level,
    maxMinutes: n(r.maxMinutes, 1, 120, CU_DEFAULTS.maxMinutes),
    hotkey: typeof r.hotkey === "string" ? r.hotkey : CU_DEFAULTS.hotkey,
    maxActionsPerMin: n(r.maxActionsPerMin, 1, 120, CU_DEFAULTS.maxActionsPerMin),
    showPointer: r.showPointer !== false,
    autoStart: r.autoStart !== false,
  };
}


export function CuSettingsPage({ settings, lang, setFeature, setMsg }: SettingsTabProps) {
  const cfg = readCfg(settings.features.cu);
  const t = useMemo(() => makeCuT(lang), [lang]);
  const { status, setStatus, now } = useCuStatus();
  const [confirming, setConfirming] = useState(false);
  const [startLevel, setStartLevel] = useState<SessionLevel | null>(null);
  const [startMinutes, setStartMinutes] = useState<number | null>(null);
  const [starting, setStarting] = useState(false);
  const [startError, setStartError] = useState<string | null>(null);
  const [audit, setAudit] = useState<CuAuditRecord[] | null>(null);
  const [auditError, setAuditError] = useState(false);
  const live = useRef(true);
  useEffect(() => { live.current = true; return () => { live.current = false; }; }, []);

  const reloadAudit = useCallback(() => {
    void cuClient.auditList(100).then((r) => { if (!live.current) return; if (r === null) setAuditError(true); else { setAuditError(false); setAudit(r); } });
  }, []);
  // Nạp nhật ký khi mở trang, khi bật tính năng và mỗi khi số hành động/trạng thái phiên đổi.
  const sessionKey = `${status?.session?.id ?? ""}:${status?.session?.state ?? ""}:${status?.session?.actionCount ?? 0}`;
  useEffect(() => { if (cfg.enabled) reloadAudit(); }, [cfg.enabled, sessionKey, reloadAudit]);

  const keySource = settings as unknown as Record<string, unknown>;
  const otherHotkeys = [...coreHotkeys(keySource, lang === "vi"), ...featureHotkeys(keySource, lang === "vi", "cuStop")];
  const lvl = startLevel ?? cfg.level;
  const mins = Math.min(startMinutes ?? cfg.maxMinutes, cfg.maxMinutes);

  return <>{CuSettingsView({
    t, lang, status, cfg, now, confirmingEnable: confirming, startLevel: lvl, startMinutes: mins, starting, startError, audit, auditError, otherHotkeys,
    on: {
      toggleEnable: (v) => { if (v) setConfirming(true); else { setConfirming(false); void setFeature("cu", { enabled: false }); } },
      confirmEnable: () => { setConfirming(false); void setFeature("cu", { enabled: true }); },
      cancelEnable: () => setConfirming(false),
      setCfg: (patch) => { void setFeature("cu", patch); },
      setStartLevel, setStartMinutes,
      start: () => {
        setStarting(true); setStartError(null);
        void cuClient.start({ level: lvl, minutes: mins }).then((r) => {
          if (!live.current) return;
          setStarting(false);
          if (r.ok) setStatus(r.status); else setStartError(startFailKey(r.reason));
        });
      },
      stop: () => { void cuClient.stop().then((s) => { if (live.current && s) setStatus(s); }); },
      extend: () => { void cuClient.extend(10).then((s) => { if (live.current && s) setStatus(s); }); },
      reloadAudit,
      clearAudit: async () => { const ok = await cuClient.auditClear(); if (ok) { setAudit([]); setAuditError(false); } else setMsg(t("cu.auditError")); },
    },
  })}</>;
}
