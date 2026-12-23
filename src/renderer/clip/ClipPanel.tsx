import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import type { ClipItem } from "../../core/m8-types";
import { Button, EmptyState, ErrorState, IconButton, SearchField, Skeleton, useListMotion } from "../design";
import { createClipApi, type ClipApi, type ClipStatusView } from "./api";
import { useClp, type Tc } from "./i18n";
import { ageLabel, clipState, previewText, SKIP_KEY, STATE_KEY, type ClipState } from "./model";

export type ClipLoad = "loading" | "ready" | "error";

export interface ClipPanelViewProps {
  t: Tc;
  load: ClipLoad;
  status: ClipStatusView | null;
  items: ClipItem[];
  query: string;
  now: number;
  /** Lời phản hồi sau thao tác (KHÔNG chứa nội dung mục) cho vùng aria-live. */
  feedback: string;
  /** Đang chờ bấm lần hai để xóa tất cả. */
  confirmClear: boolean;
  /** Đang dán: khóa nút Dán để bấm đúp không dán hai lần. */
  pasting?: boolean;
  onQuery(q: string): void;
  onPaste(item: ClipItem): void;
  onCopy(item: ClipItem): void;
  onPin(item: ClipItem): void;
  onRemove(item: ClipItem): void;
  onClear(): void;
  onRetry(): void;
}

function Row({ t, it, now, pasting, onPaste, onCopy, onPin, onRemove }: { t: Tc; it: ClipItem; now: number; pasting?: boolean } & Pick<ClipPanelViewProps, "onPaste" | "onCopy" | "onPin" | "onRemove">) {
  const img = it.image;
  const p = img ? t("imageLabel", { w: img.w, h: img.h }) : previewText(it.text);
  const meta = [it.pinned ? t("pinned") : "", ageLabel(now, it.ts, t), it.app ? t("from", { app: it.app }) : ""].filter(Boolean).join(" · ");
  return (
    <li data-lm={it.id} className={`clp-item${it.pinned ? " is-pinned" : ""}`}>
      {/* Nội dung mục KHÔNG nằm trong vùng aria-live; `sens` để chế độ riêng tư (chia sẻ màn hình) làm mờ. */}
      {img && <span className="clp-thumb sens"><img src={img.thumb} alt="" draggable={false} /></span>}
      <div className="clp-main">
        <span className="clp-text sens" title={p}>{p}</span>
        <span className="clp-meta">{meta}</span>
      </div>
      <div className="clp-actions">
        <Button size="sm" variant="secondary" aria-label={t(img ? "pasteImageLabel" : "pasteLabel", { text: p })} disabled={pasting} onClick={() => onPaste(it)}>{t(img ? "pasteImageBtn" : "pasteBtn")}</Button>
        <Button size="sm" variant="ghost" aria-label={t("copyLabel", { text: p })} onClick={() => onCopy(it)}>{t("copyBtn")}</Button>
        <IconButton icon="pin" size={14} active={it.pinned} label={it.pinned ? t("unpinLabel", { text: p }) : t("pinLabel", { text: p })} onClick={() => onPin(it)} />
        <IconButton icon="trash" size={14} tone="danger" label={t("removeLabel", { text: p })} onClick={() => onRemove(it)} />
      </div>
    </li>
  );
}

const STATE_TONE: Record<ClipState, string> = { off: "is-off", ram: "is-ram", encrypted: "is-enc", "ram-fallback": "is-warn" };

/** Phần hiển thị thuần (render tĩnh được để test). */
export function ClipPanelView(p: ClipPanelViewProps) {
  const { t, status } = p;
  const state = clipState(status);
  const searching = p.query.trim() !== "";
  const root = useRef<HTMLElement>(null);
  useListMotion(root, searching ? "?" : p.items.map((i) => i.id).join());
  return (
    <section className="clp" ref={root} aria-label={t("title")}>
      {/* Đang tắt: trạng thái trống bên dưới đã nói đủ, không lặp nhãn "Đang tắt" và đoạn riêng tư. */}
      {!(p.load === "ready" && state === "off") && <><header className="clp-head">
        <h3 className="clp-title">{t("title")}</h3>
        <span className={`clp-state ${STATE_TONE[state]}`} role="group" aria-label={t("statusLabel")} title={t("privacy")}>
          <span className="clp-state-dot" aria-hidden="true" />{t(STATE_KEY[state])}
        </span>
      </header>
      <p className="clp-privacy">{t("privacy")}</p></>}

      {p.load === "loading" && <Skeleton rows={3} label={t("loading")} />}
      {p.load === "error" && <ErrorState title={t("loadError")} detail={t("loadErrorHint")} retryLabel={t("retry")} onRetry={p.onRetry} />}

      {p.load === "ready" && state === "off" && <EmptyState icon="clip" title={t("offTitle")} hint={t("offHint")} action={{ label: t("openSettings"), onClick: () => void window.island.invoke("app:settings", "#clip") }} />}

      {p.load === "ready" && state !== "off" && (
        <>
          <SearchField value={p.query} onChange={p.onQuery} label={t("search")} clearLabel={t("clearSearch")} placeholder={t("searchPh")} />
          {/* Chỗ này đổi tạm thành lời phản hồi sau mỗi thao tác (người nhìn cũng thấy "Đã chép", không chỉ trình đọc màn hình). */}
          {p.feedback ? <p className="clp-stats clp-fb" aria-hidden="true">{p.feedback}</p> : <p className="clp-stats">
            {t("count", { n: status?.count ?? 0 })}{(status?.pinned ?? 0) > 0 ? ` · ${t("pinnedN", { n: status!.pinned })}` : ""}
            {status?.lastSkip ? <span className="clp-skip"> · {t("skipped", { why: t(SKIP_KEY[status.lastSkip]) })}</span> : null}
          </p>}
          {p.items.length === 0
            ? <EmptyState icon="clip" title={searching ? t("noMatch") : t("emptyTitle")} hint={searching ? t("noMatchHint") : undefined} />
            : (
              <ul className="clp-list" role="list" aria-label={t("list")}>
                {p.items.map((it) => <Row key={it.id} t={t} it={it} now={p.now} pasting={p.pasting} onPaste={p.onPaste} onCopy={p.onCopy} onPin={p.onPin} onRemove={p.onRemove} />)}
              </ul>
            )}
          {(status?.count ?? 0) > 0 && (
            <div className="clp-foot">
              <Button size="sm" variant={p.confirmClear ? "danger" : "ghost"} icon="trash" onClick={p.onClear}>{p.confirmClear ? t("clearAllConfirm") : t("clearAll")}</Button>
            </div>
          )}
        </>
      )}
      {/* Chỉ lời phản hồi thao tác, không bao giờ nội dung clipboard. */}
      <div className="ai-sr" role="status" aria-live="polite" aria-atomic="true">{p.feedback}</div>
    </section>
  );
}

export interface ClipPanelProps {
  /** Tiêm cầu IPC (mặc định window.island.clip). */
  api?: ClipApi;
  /** Đồng hồ (test). */
  now?: () => number;
}

/** Không đọc được cài đặt thì coi như đã đặt (không tự bật: riêng tư). */
async function neverSet(): Promise<boolean> {
  const r = await window.island.invoke<{ settings?: { features?: { clip?: { userSet?: boolean } } } } | undefined>("settings:get");
  return !!r?.settings && r.settings.features?.clip?.userSet !== true;
}

/**
 * Tab/khối Lịch sử clipboard: tìm kiếm, danh sách, ghim, dán dạng thuần, xóa, trạng thái "đang tắt / chỉ RAM / đã mã hóa".
 * Cập nhật theo sự kiện `clip:changed` (không có poll). Người tích hợp thay phần clipboard của ToolsTab bằng <ClipPanel />.
 */
export function ClipPanel({ api, now = Date.now }: ClipPanelProps) {
  const { t } = useClp();
  const a = useMemo(() => api ?? createClipApi(), [api]);
  const [load, setLoad] = useState<ClipLoad>("loading");
  const [status, setStatus] = useState<ClipStatusView | null>(null);
  const [items, setItems] = useState<ClipItem[]>([]);
  const [query, setQuery] = useState("");
  const [feedback, setFeedback] = useState("");
  const [confirmClear, setConfirmClear] = useState(false);
  const alive = useRef(true);
  const qRef = useRef(query);
  qRef.current = query;
  const seq = useRef(0);
  const autoOn = useRef(false);
  const pasteLock = useRef(false);
  const [pasting, setPasting] = useState(false);
  const loadRef = useRef<ClipLoad>("loading");
  loadRef.current = load;
  useEffect(() => { alive.current = true; return () => { alive.current = false; }; }, []);

  const refresh = useCallback(async (first = false) => {
    const my = ++seq.current;
    try {
      let st = await a.status();
      // Mở tab mà lịch sử còn tắt và người dùng CHƯA TỪNG tự đặt: tự bật một lần. Đã tắt tay (userSet) thì tôn trọng.
      if (!st.enabled && !autoOn.current) {
        autoOn.current = true;
        try { if (await neverSet()) { await window.island.invoke("settings:set", { features: { clip: { enabled: true } } }); st = await a.status(); } } catch { /* giữ trạng thái tắt */ }
      }
      const q = qRef.current.trim();
      const list = st.enabled ? (q ? await a.search(q) : await a.list()) : [];
      if (!alive.current || my !== seq.current) return; // trả lời cũ về muộn: bỏ
      setStatus(st); setItems(list); setLoad("ready");
    } catch {
      if (alive.current && my === seq.current && (first || loadRef.current !== "ready")) setLoad("error");
    }
  }, [a]);

  useEffect(() => { void refresh(true); return a.onChanged(() => { void refresh(); }); }, [a, refresh]);
  const firstQuery = useRef(true);
  useEffect(() => { if (firstQuery.current) { firstQuery.current = false; return; } void refresh(); }, [query, refresh]);
  useEffect(() => { if (!confirmClear) return; const h = setTimeout(() => setConfirmClear(false), 4000); return () => clearTimeout(h); }, [confirmClear]);

  useEffect(() => { if (!feedback) return; const h = setTimeout(() => setFeedback(""), 2600); return () => clearTimeout(h); }, [feedback]);
  const say = (k: Parameters<Tc>[0]) => setFeedback(t(k));
  const act = (fn: () => Promise<void>) => { fn().catch(() => { if (alive.current) say("fbError"); }); };

  return (
    <ClipPanelView t={t} load={load} status={status} items={items} query={query} now={now()} feedback={feedback} confirmClear={confirmClear}
      onQuery={setQuery}
      pasting={pasting}
      onPaste={(it) => {
        if (pasteLock.current) return;
        pasteLock.current = true; setPasting(true);
        act(async () => {
          try {
            const r = await a.pastePlain(it.id);
            say(!r.ok ? "fbMissing" : r.pasted ? (it.image ? "fbPastedImage" : "fbPasted") : "fbCopied");
          } finally { pasteLock.current = false; if (alive.current) setPasting(false); }
        });
      }}
      onCopy={(it) => act(async () => { say((await a.copy(it.id)) ? "fbCopiedOnly" : "fbMissing"); })}
      onPin={(it) => act(async () => { if (await a.pin(it.id, !it.pinned)) say(it.pinned ? "fbUnpinned" : "fbPinned"); else say("fbMissing"); void refresh(); })}
      onRemove={(it) => act(async () => { say((await a.remove(it.id)) ? "fbRemoved" : "fbMissing"); void refresh(); })}
      onClear={() => {
        if (!confirmClear) { setConfirmClear(true); return; }
        setConfirmClear(false);
        act(async () => { await a.clear(); say("fbCleared"); void refresh(); });
      }}
      onRetry={() => { setLoad("loading"); void refresh(true); }} />
  );
}
