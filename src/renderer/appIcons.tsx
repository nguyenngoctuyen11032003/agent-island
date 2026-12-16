import { useEffect, useState } from "react";
import type { AgentSource } from "../core/types";

/** Icon thật (data URL) của VS Code / app Claude / terminal, lấy một lần từ main, dùng chung mọi component. */
let icons: Partial<Record<AgentSource, string>> = {};
let loaded = 0;
const subs = new Set<() => void>();
function load() {
  loaded = Date.now();
  void window.island.invoke<Partial<Record<AgentSource, string>>>("app:icons").then((r) => { icons = r ?? {}; subs.forEach((f) => f()); }, () => {});
}

export function useAppIcons(): Partial<Record<AgentSource, string>> {
  const [, force] = useState(0);
  useEffect(() => {
    const f = () => force((n) => n + 1);
    subs.add(f);
    // Thiếu icon nào thì hỏi lại sau mỗi phút (người dùng có thể vừa mở VS Code / app Claude).
    if (!loaded || (Object.keys(icons).length < 3 && Date.now() - loaded > 60_000)) load();
    return () => { subs.delete(f); };
  }, []);
  return icons;
}

/** Icon ứng dụng cho một phiên; codex / không rõ thì không có. */
export function SourceIcon({ src, size = 20 }: { src: AgentSource; size?: number }) {
  const map = useAppIcons();
  const url = map[src];
  if (!url) return null;
  return <img className="src-ic" src={url} alt="" width={size} height={size} draggable={false} />;
}
