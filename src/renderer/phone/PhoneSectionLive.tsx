import { useEffect, useMemo, useRef, useState, useSyncExternalStore } from "react";
import { DEFAULT_PAIRING_SETTINGS, type PairingSettings } from "../../core/m7-types";
import type { Lang } from "../i18n";
import { pairApi, type PairApi } from "./client";
import { safeHttpsUrl } from "./model";
import { PhoneSectionView } from "./PhoneView";
import { createPhoneStore } from "./store";
import { setVisibleInterval } from "../visible-interval";

export interface PhoneSectionLiveProps {
  lang: Lang;
  /** Tính năng "Allow / Deny trên island" đang bật. */
  permEnabled: boolean;
  /** Cài đặt `pairing` đã lưu (settings.features.pairing). Thiếu → dùng trạng thái của lõi + bản lưu cục bộ trong phiên. */
  settings?: Partial<PairingSettings>;
  /** Lưu cài đặt `pairing`. Thiếu → `client.saveSettings` (settings:set { features: { pairing } }). */
  onSettings?(patch: Partial<PairingSettings>): void | Promise<unknown>;
  client?: PairApi;
}

async function copyText(text: string): Promise<boolean> {
  try {
    const nav = (globalThis as unknown as { navigator?: { clipboard?: { writeText(s: string): Promise<void> } } }).navigator;
    if (!nav?.clipboard) return false;
    await nav.clipboard.writeText(text);
    return true;
  } catch { return false; }
}

/** Phần có trạng thái: nối kho + client IPC. Làm mới dày (2 s) chỉ khi đang có mã ghép; còn lại 30 s. */
export function PhoneSectionLive({ lang, permEnabled, settings: given, onSettings, client = pairApi }: PhoneSectionLiveProps) {
  const store = useMemo(() => createPhoneStore(client), [client]);
  const ui = useSyncExternalStore(store.subscribe, store.get, store.get);
  const [now, setNow] = useState(() => Date.now());
  const [over, setOver] = useState<Partial<PairingSettings>>({});
  const givenKey = given ? JSON.stringify([given.enabled, given.iface, given.allowDanger, given.logKeepDays]) : "";
  useEffect(() => { if (givenKey) setOver({}); }, [givenKey]);

  // Không có `settings` từ trang cha: lấy "bật" từ lõi và giao diện đang nghe từ URL (địa chỉ đúng một giao diện đã chọn).
  const host = safeHttpsUrl(ui.status?.url) ? new URL(ui.status!.url!).hostname.replace(/^\[|\]$/g, "") : "";
  const settings: PairingSettings = {
    ...DEFAULT_PAIRING_SETTINGS,
    ...(ui.status ? { enabled: ui.status.enabled, iface: host } : {}),
    ...given, ...over,
  };

  const active = !!ui.status?.code;
  useEffect(() => {
    const stopTick = setVisibleInterval(() => setNow(Date.now()), active ? 1000 : 30_000);
    const stopPoll = setVisibleInterval(() => { void store.refresh(); }, active ? 2000 : 30_000);
    return () => { stopTick(); stopPoll(); };
  }, [store, active]);
  useEffect(() => { void store.refresh(); void store.loadLog(); }, [store]);
  const seq = ui.notice?.seq ?? 0;
  useEffect(() => { if (seq > 0) void store.loadLog(); }, [store, seq]);

  const later = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);
  useEffect(() => () => clearTimeout(later.current), []);
  const save = (patch: Partial<PairingSettings>) => {
    setOver((o) => ({ ...o, ...patch }));
    void Promise.resolve().then(() => (onSettings ?? client.saveSettings)(patch)).then(
      () => { clearTimeout(later.current); later.current = setTimeout(() => { void store.refresh(); }, 800); },
      () => { setOver((o) => { const n = { ...o }; for (const k of Object.keys(patch)) delete n[k as keyof PairingSettings]; return n; }); store.fail("settings"); },
    );
  };

  return (
    <PhoneSectionView
      lang={lang} ui={ui} settings={settings} permEnabled={permEnabled} now={now}
      onSettings={save}
      onRefresh={() => { void store.refresh(); }}
      onStart={() => { void store.start(); }}
      onCancel={() => { void store.cancel(); }}
      onRename={(id, name) => store.rename(id, name)}
      onRevoke={(id) => { void store.revoke(id); }}
      onRevokeAll={() => { void store.revokeAll(); }}
      onSetIface={(v) => { const back = settings.iface; setOver((o) => ({ ...o, iface: v })); void store.setIface(v).then((ok) => { if (!ok) setOver((o) => ({ ...o, iface: back })); }); }}
      onLoadLog={() => { void store.loadLog(); }}
      onClearLog={() => { void store.clearLog(); }}
      onDismissError={store.dismissError}
      onCopy={copyText}
    />
  );
}
