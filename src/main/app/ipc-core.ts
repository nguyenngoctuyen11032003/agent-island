import { app, ipcMain, screen, shell } from "electron";
import { prewarmFocus } from "../../platform";
import type { Decision } from "../permissions";
import { islandShapeOn, noteIslandHit, setIslandIgnore, setIslandLeash, setIslandShape, setIslandTall } from "../window";
import { alive } from "../integrate";
import { saveNote, defaultNotesDir } from "../modules/notes";
import { broker, ctx, modOn, mods, store } from "./context";
import { snapshot } from "./snapshot";
import { focusSession } from "./session-focus";
import { buildMenu, snooze } from "./tray";
import { keyboard, openSettings } from "./windows";

/** IPC lõi: island, phiên, quyền, menu, ứng dụng + các module nhỏ (media, pomodoro, ghi chú, clipboard). */
export function registerCoreIpc() {
  const h = ipcMain.handle.bind(ipcMain);
  h("island:hit", (_e, hit: unknown) => {
    if (typeof hit !== "boolean" || !alive(ctx.island)) return;
    noteIslandHit(hit);
    if (!islandShapeOn()) setIslandIgnore(ctx.island, !hit);
  });
  // Vùng nhận chuột của island (hình chữ nhật, px cửa sổ) hoặc null = chế độ Orb/ẩn. Xem setIslandShape (window.ts).
  h("island:shape", (_e, r: unknown) => {
    if (!alive(ctx.island)) return;
    const ok = r === null || (typeof r === "object" && r !== null && ["left", "top", "right", "bottom"].every((k) => typeof (r as Record<string, unknown>)[k] === "number"));
    if (ok) setIslandShape(ctx.island, r as { left: number; top: number; right: number; bottom: number } | null);
  });
  // Điểm neo sau khi khung đổi cỡ (null = gỡ): pointer-watch không báo rời khi chuột còn đứng quanh đó. Xem core/shrink-linger.ts.
  h("island:leash", (_e, l: unknown) => setIslandLeash(l));
  // Vị trí con trỏ thật (DIP, toạ độ màn hình): renderer xét lại vùng hit khi island đổi cỡ dưới con trỏ đứng yên (không có mousemove).
  // refresh=true: nếu con trỏ nằm trong cửa sổ island thì bơm một mouseMove tại đúng chỗ đó vào renderer (không dịch con trỏ thật) để Chromium
  // cập nhật :hover cho nút vừa hiện/di chuyển dưới con trỏ (hoạt ảnh transform không tự làm mới hover; đo: có lần tới 884 ms mới có hover).
  h("island:cursor", (_e, refresh: unknown) => {
    if (!alive(ctx.island)) return null;
    const p = screen.getCursorScreenPoint();
    if (refresh === true && ctx.island.isVisible()) {
      const b = ctx.island.getContentBounds(), x = Math.round(p.x - b.x), y = Math.round(p.y - b.y);
      // globalX/globalY: thiếu thì sự kiện DOM mang screenX = screenY = 0 và renderer tưởng con trỏ ở góc màn hình (island tự thu dưới chuột đứng yên).
      if (x >= 0 && y >= 0 && x < b.width && y < b.height) ctx.island.webContents.sendInputEvent({ type: "mouseMove", x, y, globalX: Math.round(p.x), globalY: Math.round(p.y) });
    }
    return { x: p.x, y: p.y };
  });
  h("island:pinned", (_e, _pinned: boolean) => {
    // Esc thu island chỉ khi island đang nhận bàn phím (before-input-event): không chiếm phím Esc của mọi ứng dụng.
  });
  // Renderer coi chuột đang ở trên island (kể cả khi island xuyên chuột và island:hit=false): bật dò con trỏ rời.
  h("island:inside", (_e, inside: unknown) => { if (typeof inside === "boolean") { ctx.pointerWatch?.set({ hit: inside }); if (inside && modOn("agents") && store.all().some((s) => s.state !== "ended")) prewarmFocus(); } });
  h("island:expanded", (_e, open: boolean) => { mods.host.expanded = open; ctx.manualOpen = open; ctx.pointerWatch?.set({ expanded: open === true }); });
  h("island:keyboard", (_e, take: boolean) => keyboard(take));
  h("island:tall", (_e, on: unknown) => { if (alive(ctx.island)) setIslandTall(ctx.island, ctx.settings, on === true); });
  h("state:get", () => snapshot());
  // Đã nhảy tới ĐÚNG cửa sổ của phiên thì kết quả/câu hỏi của nó coi như đã xem (không chắc thì không đánh dấu: session-focus.ts).
  h("session:focus", (_e, id: unknown) => (typeof id === "string" && id.length > 0 && id.length <= 200 ? focusSession(id) : { ok: false, message: "Phiên không còn tồn tại" }));
  h("session:hide", (_e, id: string) => store.hide(id));
  h("session:unhide", () => store.unhideAll());
  h("history:clear", () => store.clearHistory());
  h("perm:decide", (_e, id: number, d: Decision, opts?: { picked?: unknown; always?: boolean; alwaysChoice?: unknown }) =>
    broker.decide(id, d, { picked: opts?.picked as never, always: opts?.always === true, alwaysChoice: opts?.alwaysChoice as never, by: "island" }));
  // Duyệt hàng loạt: chỉ khi người dùng đã xác nhận (confirm === true); broker kiểm lại từng yêu cầu (không nguy hiểm, không câu hỏi, không bị cắt).
  h("perm:decideBatch", (_e, ids: unknown, d: unknown, confirm: unknown) => {
    const ok = Array.isArray(ids) && ids.length <= 100 && ids.every((n) => Number.isInteger(n));
    if (confirm !== true || (d !== "allow" && d !== "deny") || !ok) return { done: [], skipped: Array.isArray(ids) ? ids.filter((n) => Number.isInteger(n)) : [] };
    return broker.decideBatch(ids as number[], d, { by: "island" });
  });
  h("menu:context", () => buildMenu().popup({ window: alive(ctx.island) ? ctx.island : undefined }));
  h("app:settings", (_e, hash: unknown) => openSettings(typeof hash === "string" && /^#[a-z]+$/.test(hash) ? hash : ""));
  h("app:quit", () => app.quit());
  h("snooze", (_e, m: number) => snooze(m));

  // Module
  h("media:cmd", (_e, c: unknown) => { if (c === "toggle" || c === "next" || c === "prev") mods.mediaMod.command(c); });
  h("media:seek", (_e, sec: unknown) => { if (typeof sec === "number") mods.mediaMod.seek(sec); });
  h("pomodoro:begin", (_e, mode: "focus" | "break" | "timer", minutes: number, label?: string) => mods.pomodoroMod.begin(mode, Math.max(1, Math.min(600, minutes)), label));
  h("pomodoro:cancel", () => mods.pomodoroMod.cancel());
  h("notes:save", (_e, text: string) => { try { return { ok: true, file: saveNote(ctx.settings.notesDir, String(text)) }; } catch (e) { return { ok: false, message: (e as Error).message }; } });
  h("notes:open-dir", () => shell.openPath(ctx.settings.notesDir || defaultNotesDir()));
  // clip:copy / clip:clear do feature `clip` (features/clip.ts) đăng ký.
}
