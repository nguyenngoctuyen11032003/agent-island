/**
 * Cửa sổ OVERLAY của phiên điều khiển máy: nhỏ, luôn trên cùng, không lấy focus (không cướp phím đang gõ của ứng dụng đích), KHÔNG lọt vào ảnh chụp
 * của trợ lý (setContentProtection). Hiện "Trợ lý đang điều khiển máy" + hành động hiện tại + nút Dừng + thời gian còn lại, và thẻ duyệt/tiếp tục/đề xuất.
 * Vì sao cửa sổ riêng mà không dùng cửa sổ island: island có bố cục/kích thước/cơ chế ẩn-hiện và click-xuyên của riêng nó, có thể đang thu nhỏ hoặc ẩn
 * (ví dụ khi người dùng chơi game/toàn màn hình), trong khi overlay an toàn PHẢI luôn thấy được và đặt độc lập ở góc màn hình.
 * Overlay tự tránh khỏi điểm trợ lý sắp thao tác (model không thấy overlay nên có thể "nhấp xuyên" vào nút Dừng/Cho phép — không được để điều đó xảy ra).
 */
import { BrowserWindow, screen } from "electron";
import { join } from "node:path";
import { physicalToDip, placeOverlay, scaledSize, type Corner, type CuStatusView, type DisplayMap } from "../../core/cu";
import { secureWebPreferences } from "../security/web-prefs";
import type { OverlayPort } from "./service";

export const OVERLAY_WIDTH = 380;
/** Chiều cao theo dạng hiển thị (khớp src/renderer/cu/model.ts OVERLAY_HEIGHT). */
export function overlayHeight(s: CuStatusView): number {
  const p = s.prompt;
  if (p?.kind === "propose") return 190;
  if (!s.session) return 0;
  if (s.session.state === "stopped") return 72;
  if (p?.kind === "resume" || s.session.state === "paused") return 190;
  if (p?.kind === "action") {
    // Thẻ duyệt lô liệt kê từng bước (D-F3); chữ gõ dài hiện nhiều dòng hơn: thẻ cao thêm cho vừa nội dung, không cắt. Thẻ có dòng ứng dụng thì thêm một dòng.
    const steps = p.steps?.length ?? 0;
    const bare = p.preview === null && p.textLength === null && !p.previewOf; // không có ô xem trước: thẻ thấp hơn, vẫn đủ hai dòng việc + hai dòng lý do
    return (bare ? 196 : 230) + (p.app ? 20 : 0) + (p.to !== undefined ? (p.to.length > 34 ? 38 : 20) : 0) + (steps > 0 ? Math.min(steps, 7) * 34 + ((p.moreSteps ?? 0) > 0 ? 20 : 0) : 0) + ((p.preview?.length ?? 0) > 200 ? 80 : 0);
  }
  return 72;
}

export function createOverlayPort(o: { url: string; preload?: string; textScale?: () => number }): OverlayPort {
  let win: BrowserWindow | null = null;
  let corner: Corner = "top-right";
  let last: CuStatusView | null = null;
  let loaded = false;
  let baseH = 72; // chiều cao CHƯA nhân cỡ chữ của lần render gần nhất

  const alive = (w: BrowserWindow | null): w is BrowserWindow => !!w && !w.isDestroyed();

  function ensure(): BrowserWindow {
    if (alive(win)) return win;
    loaded = false;
    const w = new BrowserWindow({
      width: OVERLAY_WIDTH, height: 72, show: false, frame: false, transparent: true, resizable: false, movable: false, minimizable: false, maximizable: false,
      skipTaskbar: true, alwaysOnTop: true, fullscreenable: false, hasShadow: false, focusable: false, backgroundColor: "#00000000", title: "Agent Island — Computer control",
      webPreferences: secureWebPreferences({ preload: o.preload ?? join(__dirname, "../preload.js"), backgroundThrottling: false }),
    });
    w.setAlwaysOnTop(true, "screen-saver");
    w.setContentProtection(true); // KHÔNG lọt vào ảnh chụp của trợ lý
    w.setIgnoreMouseEvents(false);
    w.webContents.on("did-finish-load", () => { loaded = true; if (last) send(last); });
    w.webContents.on("render-process-gone", () => { if (alive(w)) w.destroy(); });
    w.on("closed", () => { if (win === w) win = null; });
    void w.loadURL(o.url);
    win = w;
    return w;
  }
  const send = (s: CuStatusView) => { if (alive(win) && loaded) { try { win.webContents.send("cu:state", s); } catch { /* cửa sổ đang đóng */ } } };

  function position(w: BrowserWindow, h: number, avoid?: { x: number; y: number } | null) {
    const area = screen.getPrimaryDisplay().workArea;
    const size = scaledSize({ width: OVERLAY_WIDTH, height: h }, o.textScale?.() ?? 1, area);
    const r = placeOverlay(area, size, corner, avoid ?? null);
    corner = r.corner;
    w.setBounds(r.rect);
  }

  return {
    render(s) {
      last = s;
      const h = overlayHeight(s);
      if (h === 0) { if (alive(win) && win.isVisible()) win.hide(); return; }
      const w = ensure();
      baseH = h;
      position(w, h);
      // setContentProtection được áp lại phòng khi cửa sổ vừa tạo/Windows đặt lại.
      w.setContentProtection(true);
      if (!w.isVisible()) w.showInactive();
      // Thẻ cần người dùng trả lời phải thấy được kể cả khi ứng dụng toàn màn hình đang chạy.
      w.setAlwaysOnTop(true, "screen-saver");
      send(s);
    },
    avoid(x, y) {
      if (!alive(win) || !win.isVisible()) return;
      const before = corner;
      // x,y là pixel VẬT LÝ (từ executor); cửa sổ overlay và workArea tính bằng DIP → quy đổi (D-F4), nếu không ở DPI ≠ 100% nhấp rơi vào overlay.
      let dip = { x, y };
      try {
        const maps: DisplayMap[] = screen.getAllDisplays().map((d) => { const r = screen.dipToScreenRect(null, d.bounds); return { phys: { x: r.x, y: r.y, width: r.width, height: r.height }, dip: { x: d.bounds.x, y: d.bounds.y, width: d.bounds.width, height: d.bounds.height } }; });
        dip = physicalToDip({ x, y }, maps);
      } catch { /* không đọc được màn hình: giữ nguyên */ }
      position(win, baseH, dip);
      if (before !== corner) win.setAlwaysOnTop(true, "screen-saver");
    },
    dispose() { if (alive(win)) win.destroy(); win = null; },
  };
}
