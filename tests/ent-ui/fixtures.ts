import type { MediaSessionBrief } from "../../src/core/ent-types";
import type { MediaState } from "../../src/renderer/MediaTab";

export const MIN = 60_000;
export const NOW = new Date(2026, 0, 5, 10, 0, 0).getTime();

export const media = (p: Partial<MediaState> = {}): MediaState => ({ app: "Spotify", title: "Hãy trao cho anh", artist: "Sơn Tùng M-TP", status: "Playing", pos: 30, dur: 240, at: NOW, ...p });

export const sessions: MediaSessionBrief[] = [
  { id: "a1", app: "Spotify", title: "Hãy trao cho anh", artist: "Sơn Tùng M-TP", playing: true, caps: ["toggle", "next", "prev", "seek"] },
  { id: "b2", app: "Chrome", title: "Phim tài liệu về biển", artist: "", playing: false, caps: ["toggle"] },
];





