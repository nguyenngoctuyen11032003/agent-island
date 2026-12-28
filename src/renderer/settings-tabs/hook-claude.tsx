import type { ReactNode } from "react";
import { ConfirmButton, Group, Ok, Row, Toggle } from "../settings-ui";
import type { SettingsCtx } from "./ctx";

/**
 * Cờ chuyển giao: true = trang Agent (agents.tsx) tự vẽ `HookClaude(ctx)` ở mục Claude Code và `ApproveOnIsland(ctx)` ở mục Chung,
 * nên Settings.tsx thôi vẽ nhóm hook ở cuối trang Trợ lý. MỘT chỗ cài hook Claude Code duy nhất.
 */
export const HOOK_IN_AGENTS_TAB = true;

/**
 * Nhóm "Allow / Deny ngay trên island" (mục Chung của trang Agent). Cờ `approveFromIsland` áp cho CẢ Claude Code và Codex:
 * nó được ghi vào hook lúc cài, nên đổi xong phải bấm "Cài lại / cập nhật" ở từng agent.
 * Hàm thuần (không hook), gọi trực tiếp `ApproveOnIsland(ctx)`.
 */
export function ApproveOnIsland(c: SettingsCtx): ReactNode {
  const { s, vi, dv, set } = c;
  return (
    <Group title={vi ? "Duyệt quyền trên island" : "Approve on the island"}>
      <Row title={vi ? "Allow / Deny ngay trên island" : "Allow / Deny on the island"} def={dv("approveFromIsland")}
        desc={vi ? "Áp cho cả Claude Code và Codex. Mặc định tắt (chỉ đọc). Bật xong bấm “Cài lại / cập nhật” ở mục Claude Code và Codex bên dưới." : "Applies to both Claude Code and Codex. Off by default (read-only). After enabling, press “Reinstall / update” in the Claude Code and Codex sections below."}>
        <Toggle on={s.approveFromIsland} onChange={(v) => set({ approveFromIsland: v })} label="approve" />
      </Row>
    </Group>
  );
}

/**
 * Nhóm "Claude Code" (mục Claude Code của trang Agent): trạng thái + cài/gỡ hook. Allow/Deny đã chuyển sang `ApproveOnIsland`.
 * Hàm thuần, GỌI trực tiếp `HookClaude(ctx)` (không dùng như thẻ, không hook): xem ctx.ts.
 */
export function HookClaude(c: SettingsCtx): ReactNode {
  const { d, vi, busy, working, hook } = c;
  return (
    <Group title="Claude Code">
      <Row title={vi ? "Trạng thái hook Claude Code" : "Claude Code hook status"} desc={vi ? "Hook nằm trong ~/.claude/settings.json, có sao lưu, giữ nguyên hook của bạn." : "Lives in ~/.claude/settings.json, backed up, your hooks are kept."}>
        {d.hooks.error ? <span className="err">{d.hooks.error}</span> : d.hooks.needsNode ? <span className="err">{vi ? "Đã cài nhưng không chạy được: máy không có Node.js. Bấm “Cài lại / cập nhật”." : "Installed but cannot run: this computer has no Node.js. Press “Reinstall / update”."}</span> : d.hooks.installed ? <Ok>{d.hooks.powershell ? (vi ? "Đã cài (PowerShell, không cần Node.js)" : "Installed (PowerShell, no Node.js needed)") : vi ? "Đã cài" : "Installed"}</Ok> : <span className="muted">{vi ? "Chưa cài" : "Not installed"}</span>}
      </Row>
      <Row title={vi ? "Cài đặt hook Claude Code" : "Manage Claude Code hook"} desc={vi ? "Phiên Claude đang mở cần khởi động lại sau khi cài." : "Restart open Claude sessions after installing."}>
        <div className="inline"><button className="pri" disabled={!!busy} aria-busy={busy === "hook:install" || undefined} onClick={() => void hook("install")}>{busy === "hook:install" ? working : d.hooks.installed ? (vi ? "Cài lại / cập nhật" : "Reinstall / update") : (vi ? "Cài hook" : "Install hook")}</button>{(d.hooks.installed || !!d.hooks.error) && <ConfirmButton className="" disabled={!!busy} label={vi ? "Gỡ" : "Remove"} confirm={vi ? "Gỡ hook?" : "Remove hook?"} onConfirm={() => hook("uninstall")} />}</div>
      </Row>
    </Group>
  );
}
