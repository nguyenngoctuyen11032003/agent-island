export {};
declare global {
  interface Window {
    island: {
      invoke<T = any>(channel: string, ...args: unknown[]): Promise<T>;
      onState(cb: (s: import("../core/types").Snapshot) => void): () => void;
      onNews(cb: (n: { id: string; kind: "waiting" | "done"; sound: boolean }) => void): () => void;
      onToast(cb: (m: string) => void): () => void;
      onToggle(cb: () => void): () => void;
      onCollapse(cb: () => void): () => void;
      onOpenTab(cb: (tab: string) => void): () => void;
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
