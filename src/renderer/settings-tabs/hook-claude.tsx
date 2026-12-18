import type { ReactNode } from "react";
import { ConfirmButton, Group, Ok, Row, Toggle } from "../settings-ui";
import type { SettingsCtx } from "./ctx";

/**
 * Cờ chuyển giao: false = Settings.tsx còn vẽ nhóm này ở CUỐI trang Trợ lý (tạm, để không mất tính năng). ux-set-agent đặt true khi
 * agents.tsx đã tự vẽ `HookClaude(p.ctx)` trong trang Agent › Claude Code; lúc đó trang Trợ lý thôi vẽ.
 */
export const HOOK_IN_AGENTS_TAB = false;

/**
 * Nhóm "Hook Claude Code" (trạng thái, cài/gỡ hook, Allow/Deny trên island). Tách nguyên văn từ trang Trợ lý trong Settings.tsx,
 * không đổi hành vi. Chủ sở hữu: ux-set-agent (sẽ được hiện ở trang Agent › Claude Code).
 * Hàm thuần, GỌI trực tiếp `HookClaude(ctx)` (không dùng như thẻ, không hook): xem ctx.ts.
 */
export function HookClaude(c: SettingsCtx): ReactNode {
  const { s, d, vi, dv, set, busy, working, hook } = c;
  return (
      <Group title={vi ? "Hook Claude Code" : "Claude Code hook"}>
        <Row title={vi ? "Trạng thái" : "Status"} desc={vi ? "Hook nằm trong ~/.claude/settings.json, có sao lưu, giữ nguyên hook của bạn." : "Lives in ~/.claude/settings.json, backed up, your hooks are kept."}>
          {d.hooks.error ? <span className="err">{d.hooks.error}</span> : d.hooks.installed ? <Ok>{vi ? "Đã cài" : "Installed"}</Ok> : <span className="muted">{vi ? "Chưa cài" : "Not installed"}</span>}
        </Row>
        <Row title={vi ? "Cài đặt hook" : "Manage hook"} desc={vi ? "Phiên Claude đang mở cần khởi động lại sau khi cài." : "Restart open Claude sessions after installing."}>
          <div className="inline"><button className="pri" disabled={!!busy} aria-busy={busy === "hook:install" || undefined} onClick={() => void hook("install")}>{busy === "hook:install" ? working : d.hooks.installed ? (vi ? "Cài lại / cập nhật" : "Reinstall / update") : (vi ? "Cài hook" : "Install hook")}</button>{(d.hooks.installed || !!d.hooks.error) && <ConfirmButton className="" disabled={!!busy} label={vi ? "Gỡ" : "Remove"} confirm={vi ? "Gỡ hook?" : "Remove hook?"} onConfirm={() => hook("uninstall")} />}</div>
        </Row>
        <Row title={vi ? "Allow / Deny ngay trên island" : "Allow / Deny on the island"} def={dv("approveFromIsland")} desc={vi ? "Mặc định tắt (chỉ đọc). Bật xong bấm “Cài lại / cập nhật”." : "Off by default (read-only). After enabling press “Reinstall / update”."}><Toggle on={s.approveFromIsland} onChange={(v) => set({ approveFromIsland: v })} label="approve" /></Row>
      </Group>
  );
}
