// Kiểu IPC renderer cho phần "media" MỚI của Agent F (lời bài hát). Kênh media:cmd / media:seek cũ không khai báo ở đây.
import type { LrcLine } from "../../core/lyrics-lrc";

export {};
declare global {
  type LyricsStatus = "ok" | "notfound" | "instrumental" | "off" | "consent" | "error" | "busy";
  interface IslandApi {
    media: {
      methods: {
        lyrics(q: { title: string; artist: string; dur: number }): Promise<{ status: LyricsStatus; lines?: LrcLine[]; plain?: string; cached?: boolean; error?: string }>;
        "lyrics-clear"(): Promise<unknown>;
        "lyrics-info"(): Promise<{ files: number; bytes: number }>;
      };
      events: {};
    };
  }
}
