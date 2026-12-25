import { useCallback, useEffect, useState } from "react";
import { Group, Row } from "../settings-ui";

/**
 * Cài đặt › Sức khỏe: khối "Khởi động & an toàn" (Gói 12). Hiện CHỈ khi có điều cần người dùng xử lý:
 *  - đang ở chế độ an toàn (lần trước tắt bất thường): liệt kê module đã tạm tắt, bật lại từng cái hoặc thoát chế độ an toàn;
 *  - hook của Claude Code/Codex lệch đường dẫn (đổi phiên bản/thư mục): nút "Cập nhật hook" (có sao lưu, chỉ ghi khi bấm).
 * Dữ liệu từ kênh `startup:*` (main/features/startup.ts); không có kênh hoặc lỗi thì không hiện gì.
 */
export interface StartupStatus {
  safe: { since: number; reason: string; disabled: Array<{ id: string; label: string }> } | null;
  hooks: Array<{ agent: "claude" | "codex"; file: string; state: string; reasons: string[]; missingPermission?: boolean }>;
}

import { defineNs } from "../i18n/define";
import { interp } from "../i18n/format";

export const dict = defineNs({
  vi: {
    group: "Khởi động & an toàn",
    safeTitle: "Đang ở chế độ an toàn",
    safeDesc: "Lần chạy trước kết thúc bất thường nên các module tùy chọn được tạm tắt (cài đặt của bạn không bị xóa). Bật lại từng module hoặc thoát chế độ an toàn.",
    enable: "Bật lại",
    exit: "Thoát chế độ an toàn",
    exitDesc: "Bật lại mọi module đã tạm tắt về đúng như trước.",
    hookTitle: "Hook {agent} cần cập nhật",
    hookDesc: "Đường dẫn hook trong {file} không còn khớp bản hiện tại. Bấm để sửa (có sao lưu trước khi ghi).",
    fix: "Cập nhật hook",
    fixed: "Đã cập nhật hook.",
    failed: "Không cập nhật được hook.",
    permTitle: "{agent} chưa có hook xin quyền",
    permDesc: "Đã bật Allow / Deny trên island nhưng {file} không có PermissionRequest. Sang trang Agent, bấm “Cài lại / cập nhật” ở mục {agent}.",
  },
  en: {
    group: "Startup & safety",
    safeTitle: "Running in safe mode",
    safeDesc: "The last run ended unexpectedly, so optional modules are temporarily off (your settings are kept). Re-enable them one by one or leave safe mode.",
    enable: "Turn on",
    exit: "Leave safe mode",
    exitDesc: "Turn every temporarily disabled module back on, as before.",
    hookTitle: "{agent} hook needs an update",
    hookDesc: "The hook path in {file} no longer matches this version. Click to fix it (a backup is made before writing).",
    fix: "Update hook",
    fixed: "Hook updated.",
    failed: "Could not update the hook.",
    permTitle: "{agent} has no permission hook",
    permDesc: "Allow / Deny on the island is on but {file} has no PermissionRequest. Open the Agent page and press “Reinstall / update” under {agent}.",
  },
});

const T = dict;

type Bridge = { invoke<R = unknown>(name: string, ...a: unknown[]): Promise<R>; on(ev: string, cb: (d: StartupStatus) => void): () => void };
const bridge = (): Bridge | null => (window.island as unknown as { startup?: Bridge }).startup ?? null;

export function StartupCards({ vi }: { vi: boolean }) {
  const t = T[vi ? "vi" : "en"];
  const fmt = (s: string, v: Record<string, string>) => interp(s, v);
  const [st, setSt] = useState<StartupStatus | null>(null);
  const [msg, setMsg] = useState("");
  const load = useCallback(() => { const b = bridge(); if (!b) return; b.invoke<StartupStatus>("status").then(setSt).catch(() => setSt(null)); }, []);
  useEffect(() => { load(); const b = bridge(); return b ? b.on("changed", (d) => setSt(d)) : undefined; }, [load]);
  if (!st) return null;
  const drift = st.hooks.filter((h) => h.state === "drift");
  const noPerm = st.hooks.filter((h) => h.missingPermission);
  if (!st.safe && drift.length === 0 && noPerm.length === 0) return null;
  const call = async (name: string, ...a: unknown[]) => { try { return await bridge()?.invoke(name, ...a); } catch { return null; } };
  const fix = async (agent: string) => { const r = (await call("hooks-repair", agent)) as { ok?: boolean } | null; setMsg(r?.ok ? t.fixed : t.failed); load(); };
  return (
    <Group title={t.group}>
      {st.safe && <Row title={t.safeTitle} desc={t.safeDesc} stack>
        <div className="stu-list">
          {st.safe.disabled.map((m) => <div key={m.id} className="stu-item"><span>{m.label}</span><button type="button" onClick={() => void call("enable-module", m.id).then(load)}>{t.enable}</button></div>)}
        </div>
      </Row>}
      {st.safe && <Row title={t.exit} desc={t.exitDesc}><button type="button" className="primary" onClick={() => void call("exit-safe").then(load)}>{t.exit}</button></Row>}
      {drift.map((h) => (
        <Row key={h.agent} title={fmt(t.hookTitle, { agent: h.agent === "claude" ? "Claude Code" : "Codex" })} desc={fmt(t.hookDesc, { file: h.file })}>
          <button type="button" className="primary" onClick={() => void fix(h.agent)}>{t.fix}</button>
        </Row>
      ))}
      {noPerm.map((h) => {
        const v = { agent: h.agent === "claude" ? "Claude Code" : "Codex", file: h.file };
        return <Row key={`perm-${h.agent}`} title={fmt(t.permTitle, v)} desc={fmt(t.permDesc, v)} />;
      })}
      {msg && <div className="sd" role="status">{msg}</div>}
    </Group>
  );
}
