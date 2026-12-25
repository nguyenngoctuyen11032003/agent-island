export {};
declare global {
  /** Namespace IPC mà preload cho phép (khớp NAMESPACES trong src/main/preload.ts). */
  type IslandNsName = "chat" | "providers" | "codex" | "calendar" | "controls" | "peeks" | "notif" | "media" | "update" | "platform" | "inbox" | "profile" | "perm" | "adapters" | "remote" | "agentx" | "input" | "place" | "cfg" | "onb" | "pair" | "lnc" | "focus" | "task" | "rmd" | "note" | "clip" | "shf" | "qt" | "priv" | "health" | "smart" | "orb" | "startup" | "trouble" | "cu" | "work" | "quota" | "venom" | "symbi";
  interface IslandNsBridge {
    invoke<T = unknown>(name: string, ...args: unknown[]): Promise<T>;
    on(event: string, cb: (data: any) => void): () => void;
  }
  /**
   * Kiểu API theo namespace. Mỗi agent bổ sung trong src/renderer/types/<ns>.d.ts, ví dụ:
   *   interface IslandApi { calendar: { methods: { list(): Promise<Item[]> }; events: { changed: Item[] } } }
   * Dùng qua src/renderer/ipc-ns.ts: api("calendar").list(), onEvent("calendar", "changed", cb).
   */
  interface IslandApi {}
  interface Window {
    island: { [N in IslandNsName]: IslandNsBridge } & {
      invoke<T = any>(channel: string, ...args: unknown[]): Promise<T>;
      onState(cb: (s: import("../core/types").Snapshot) => void): () => void;
      onNews(cb: (n: { cue?: import("../core/cue-synth").CueSound; volume?: number; cancel?: import("../core/cue-synth").CueSound }) => void): () => void;
      onToast(cb: (m: string) => void): () => void;
      onToggle(cb: () => void): () => void;
      onCollapse(cb: (why?: string) => void): () => void;
      onPointerOut(cb: () => void): () => void;
      onRetest(cb: () => void): () => void;
      onOpenTab(cb: (tab: string) => void): () => void;
      onToggleTab(cb: (tab: string) => void): () => void;
      onAssistant(cb: (ev: any) => void): () => void;
      onVoice(cb: (ev: any) => void): () => void;
      onRoute(cb: (hash: string) => void): () => void;
      shelfDrag(id: string): void;
      onLauncherReset(cb: () => void): () => void;
      onChat(cb: (ev: any) => void): () => void;
      pathForFile(f: File): string;
    };
  }
}
