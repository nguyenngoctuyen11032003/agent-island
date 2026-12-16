export type MediaErrorKind = "no-camera" | "blocked" | "busy" | "unsupported" | "error";

/** Lỗi getUserMedia (DOMException.name) → loại để hiện thông điệp rõ ràng. */
export function mediaErrorKind(e: unknown): MediaErrorKind {
  const name = e && typeof e === "object" && "name" in e ? String((e as { name: unknown }).name) : "";
  switch (name) {
    case "NotFoundError": case "DevicesNotFoundError": case "OverconstrainedError": return "no-camera";
    case "NotAllowedError": case "PermissionDeniedError": case "SecurityError": return "blocked";
    case "NotReadableError": case "TrackStartError": case "AbortError": return "busy";
    default: return "error";
  }
}

export function stopStream(s: MediaStream | null | undefined): void {
  for (const t of s?.getTracks() ?? []) { try { t.stop(); } catch { /* đã dừng */ } }
}
