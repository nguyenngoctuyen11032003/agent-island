import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { localZone, type Zone } from "../../core/rmd-time";
import type { RmdListResult } from "../../core/rmd-types";
import { useLiveRegion } from "../design";
import { createRmdApi, type RmdApi } from "./api";
import { loadPreview, submitText } from "./actions";
import type { Preview } from "./model";
import { RemindersView, type LoadState } from "./RemindersView";
import { useRemindLang } from "./use-remind-t";
import { setVisibleInterval } from "../visible-interval";

export interface RemindersPanelProps {
  /** true = tiếng Việt; bỏ trống thì theo ngôn ngữ giao diện (LangContext). */
  vi?: boolean;
  /** Tiêm cầu IPC (mặc định window.island.rmd). */
  api?: RmdApi;
  /** Đồng hồ và múi giờ (mặc định Date.now / múi giờ máy). */
  now?: () => number;
  zone?: Zone;
  /** Trễ trước khi gọi `rmd:parse` khi đang gõ (ms). */
  parseDelayMs?: number;
}

/**
 * Bảng "Lời nhắc": gõ câu tự nhiên → xem trước "Sẽ nhắc lúc …" (phân tích ở main, không lưu) → xác nhận khi chưa chắc → đặt.
 * Danh sách chờ/đã nhắc cập nhật theo `rmd:changed`; hoãn và hủy từng mục. Không timer nào chạy khi không có lời nhắc theo giờ đang chờ
 * (chỉ một bộ đếm 30 giây làm mới "còn bao lâu" khi bảng đang mở).
 */
export function RemindersPanel({ vi, api, now = Date.now, zone = localZone, parseDelayMs = 220 }: RemindersPanelProps) {
  const { t, lang } = useRemindLang(vi);
  const a = useMemo(() => api ?? createRmdApi(), [api]);
  const [status, setStatus] = useState<LoadState>("loading");
  const [list, setList] = useState<RmdListResult | null>(null);
  const [text, setText] = useState("");
  const [preview, setPreview] = useState<Preview | "loading" | null>(null);
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState<{ kind: "ok" | "error"; text: string } | null>(null);
  const say = useLiveRegion();
  const [tick, setTick] = useState(() => now());
  const alive = useRef(true);
  const seq = useRef(0);
  useEffect(() => { alive.current = true; return () => { alive.current = false; }; }, []);

  const load = useCallback(() => {
    setStatus("loading");
    a.list().then((l) => { if (alive.current) { setList(l); setStatus("ready"); } }).catch(() => { if (alive.current) setStatus("error"); });
  }, [a]);
  useEffect(() => {
    load();
    const offC = a.onChanged((l) => { if (alive.current) { setList(l); setStatus("ready"); setTick(now()); } });
    const offF = a.onFired((e) => { if (alive.current) say(t("liveFired", { text: e.text }), "assertive"); });
    return () => { offC(); offF(); };
  }, [a, load, now, t, say]);

  // Xem trước: phân tích ở main sau khi ngừng gõ một lúc; bỏ kết quả cũ về muộn.
  useEffect(() => {
    const s = text.trim();
    const my = ++seq.current;
    if (!s) { setPreview(null); return; }
    setPreview("loading");
    const h = setTimeout(() => {
      void loadPreview(a, s, { now: now(), zone, lang, t }).then((p) => { if (alive.current && my === seq.current) setPreview(p); });
    }, parseDelayMs);
    return () => clearTimeout(h);
  }, [text, a, now, zone, lang, t, parseDelayMs]);

  // Làm mới "còn bao lâu" mỗi 30 giây, chỉ khi có nhắc theo giờ đang chờ.
  const hasTimed = !!list?.pending.some((r) => r.trigger.kind === "time");
  useEffect(() => {
    if (!hasTimed) return;
    return setVisibleInterval(() => setTick(now()), 30_000);
  }, [hasTimed, now]);

  const submit = useCallback(async () => {
    if (!text.trim() || busy) return;
    setBusy(true); setMessage(null);
    const confirmed = preview !== null && preview !== "loading" && preview.ok && preview.needsConfirm;
    const out = await submitText(a, text, confirmed, { now: now(), zone, lang, t });
    if (!alive.current) return;
    if (out.kind === "added") { setMessage({ kind: "ok", text: out.message }); setText(""); setPreview(null); }
    else if (out.kind === "confirm") setPreview(out.preview);
    else if (out.kind === "error") setMessage({ kind: "error", text: out.message });
    setBusy(false);
  }, [a, busy, lang, now, preview, t, text, zone]);

  const act = useCallback((p: Promise<unknown>) => { p.catch(() => { if (alive.current) setMessage({ kind: "error", text: t("addFail") }); }); }, [t]);

  return (
    <RemindersView t={t} lang={lang} now={tick} zone={zone} status={status} list={list} text={text} preview={preview} busy={busy} message={message}
      onText={(v) => { setText(v); setMessage(null); }} onSubmit={() => { void submit(); }}
      onCancel={(id) => act(a.cancel(id))} onSnooze={(id, m) => act(a.snooze(id, m))} onRetry={load} />
  );
}
