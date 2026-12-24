import { useCallback, useEffect, useRef, useState } from "react";
import type { AftercareCard, Profile, ProfileSnapshot } from "../../core/profile-types";
import { onProfileChanged, profile } from "./client";

export type LoadStatus = "loading" | "ready" | "error";

/** Snapshot rỗng dùng khi main trả dữ liệu hỏng: coi như hồ sơ Bình thường (không bao giờ ném lỗi ra giao diện). */
export function sanitizeSnapshot(s: unknown): ProfileSnapshot | null {
  const x = s as Partial<ProfileSnapshot> | null | undefined;
  if (!x || typeof x !== "object" || !x.state || !x.primary || typeof x.primary.id !== "string") return null;
  return { ...(x as ProfileSnapshot), overlays: Array.isArray(x.overlays) ? x.overlays : [], aftercare: Array.isArray(x.aftercare) ? x.aftercare : [], hiddenCount: Math.max(0, Number(x.hiddenCount) || 0), because: typeof x.because === "string" ? x.because : "" };
}

export interface ProfileData { status: LoadStatus; snap: ProfileSnapshot | null; reload(): void }

// Lần tải gần nhất, giữ ngoài cây React: popover/huy hiệu dựng lại là có nội dung ngay khung hình đầu (không khung chờ rồi mới phình ra).
let lastSnap: ProfileSnapshot | null = null;
let lastList: Profile[] | null = null;
const fetchList = () => profile.list().then((l) => { const v = Array.isArray(l) ? l : []; lastList = v; return v; });
/** Nạp trước danh sách hồ sơ (rê/focus vào huy hiệu) để menu ghi đè đầy ngay khi mở popover. */
export function warmProfileList(): void { void fetchList().catch(() => undefined); }

/** Hồ sơ hiện tại: tải một lần rồi theo dõi "profile:changed". Dữ liệu đẩy mới hơn kết quả state đến muộn nên không bị ghi đè. */
export function useProfile(): ProfileData {
  const [status, setStatus] = useState<LoadStatus>(lastSnap ? "ready" : "loading");
  const [snap, setSnap] = useState<ProfileSnapshot | null>(lastSnap);
  const [tick, setTick] = useState(0);
  const pushed = useRef(0);

  useEffect(() => {
    let live = true;
    const before = pushed.current;
    const off = onProfileChanged((s) => { const v = sanitizeSnapshot(s); if (!live || !v) return; pushed.current++; lastSnap = v; setSnap(v); setStatus("ready"); });
    profile.state().then((s) => {
      if (!live || pushed.current !== before) return;
      const v = sanitizeSnapshot(s);
      if (v) { lastSnap = v; setSnap(v); setStatus("ready"); } else setStatus((x) => (x === "ready" ? x : "error"));
    }, () => { if (live) setStatus((x) => (x === "ready" ? x : "error")); });
    return () => { live = false; off(); };
  }, [tick]);

  const reload = useCallback(() => { setStatus((x) => (x === "ready" ? x : "loading")); setTick((n) => n + 1); }, []);
  return { status, snap, reload };
}

export interface ProfileListData { status: LoadStatus; profiles: Profile[]; reload(): void }
/** Danh sách hồ sơ (dựng sẵn đã vá + riêng) cho menu "Đặt hồ sơ trong…". Chỉ tải khi `enabled` (popover mở). */
export function useProfileList(enabled = true): ProfileListData {
  const [status, setStatus] = useState<LoadStatus>(lastList ? "ready" : "loading");
  const [profiles, setProfiles] = useState<Profile[]>(lastList ?? []);
  const [tick, setTick] = useState(0);
  useEffect(() => {
    if (!enabled) return;
    let live = true;
    fetchList().then((l) => { if (live) { setProfiles(l); setStatus("ready"); } }, () => { if (live) setStatus((x) => (x === "ready" ? x : "error")); });
    return () => { live = false; };
  }, [enabled, tick]);
  const reload = useCallback(() => setTick((n) => n + 1), []);
  return { status, profiles, reload };
}

export interface AftercareData { status: LoadStatus; cards: AftercareCard[]; dismiss(id: string): Promise<boolean>; reload(): void }

/**
 * Thẻ tóm tắt sau hồ sơ: lấy từ profile:aftercare rồi cập nhật theo snapshot đẩy về (ProfileSnapshot.aftercare).
 * Bỏ qua là lạc quan: thẻ biến mất ngay, main từ chối thì thẻ trở lại.
 */
export function useAftercare(): AftercareData {
  const [status, setStatus] = useState<LoadStatus>("loading");
  const [cards, setCards] = useState<AftercareCard[]>([]);
  const [gone, setGone] = useState<ReadonlySet<string>>(new Set());
  const [tick, setTick] = useState(0);

  useEffect(() => {
    let live = true;
    const off = onProfileChanged((s) => { const v = sanitizeSnapshot(s); if (live && v) { setCards(v.aftercare); setStatus("ready"); } });
    profile.aftercare().then((l) => { if (live) { setCards((c) => (Array.isArray(l) ? l : c)); setStatus("ready"); } }, () => { if (live) setStatus((x) => (x === "ready" ? x : "error")); });
    return () => { live = false; off(); };
  }, [tick]);

  const dismiss = useCallback(async (id: string) => {
    setGone((g) => new Set(g).add(id));
    let ok = false;
    try { ok = await profile.dismissAftercare(id); } catch { ok = false; }
    if (!ok) setGone((g) => { const n = new Set(g); n.delete(id); return n; });
    return ok;
  }, []);
  const reload = useCallback(() => { setStatus((x) => (x === "ready" ? x : "loading")); setTick((n) => n + 1); }, []);
  return { status, cards: cards.filter((c) => !gone.has(c.id)), dismiss, reload };
}
