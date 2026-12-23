import { DEVICE_STEP, type DeviceAction } from "../../core/device-intent";
import type { ControlsService } from "../modules/controls";
import type { MediaModule } from "../modules/media";

type Out = { ok: boolean; message: string };
const no = (message: string): Out => ({ ok: false, message });
const clamp = (n: number) => Math.max(0, Math.min(100, Math.round(n)));
const REASON: Record<string, string> = { "no-output": "Máy không có thiết bị phát âm thanh.", "no-display": "Màn hình này không cho chỉnh độ sáng.", "no-mic": "Máy không có micro.", "module-off": "Điều khiển nhanh đang tắt. Bật ở Cài đặt › Tính năng." };

/** `primary`: phiên đang nhận lệnh (thẻ nhạc trên island); người dùng có thể đã ghim một phiên khác phiên đang phát. */
export interface MediaPort extends Pick<MediaModule, "command" | "sessions" | "select"> { primary(): { id?: string; pinned?: boolean } | null; wait?(ms: number): Promise<void> }

/** Chuyển lệnh sang phiên `id`: chờ trình đọc phiên nhận xong (nó đổi đích ở vòng kế tiếp) rồi mới bấm. */
async function aim(m: MediaPort, id: string): Promise<boolean> {
  if (m.primary()?.id === id) return true;
  if (!m.select(id)) return false;
  for (let i = 0; i < 40; i++) { await (m.wait ?? ((ms) => new Promise<void>((r) => { setTimeout(r, ms); })))(50); if (m.primary()?.id === id) return true; }
  return false;
}

/**
 * Chạy lệnh nhạc/âm lượng/độ sáng/micro của trợ lý qua đúng đường các nút trên island dùng. Chỉ báo xong khi Windows nhận lệnh;
 * nhạc: chỉ bấm phát/dừng khi trạng thái thật cần đổi ("dừng nhạc" lúc không phát gì mà bấm nút là lại bật nhạc lên).
 */
export async function runDevice(a: DeviceAction, d: { media: MediaPort | null; controls: Pick<ControlsService, "command" | "fresh"> | null }): Promise<Out> {
  if (a.what === "media") {
    if (!d.media) return no("Mục Nhạc / video đang tắt. Bật ở Cài đặt › Tính năng.");
    const all = d.media.sessions();
    if (!all.length) return no("Không có nhạc hay video nào đang mở.");
    const playing = all.some((s) => s.playing);
    if (a.do === "pause" && !playing) return { ok: true, message: "Nhạc đang dừng sẵn rồi" };
    if (a.do === "play" && playing) return { ok: true, message: "Nhạc đang phát rồi" };
    // Dừng/chuyển bài là nói về cái ĐANG phát, kể cả khi thẻ nhạc đang ghim phiên khác (bấm vào phiên ghim đang dừng là bật nhạc lên).
    const was = d.media.primary();
    const target = playing ? all.find((s) => s.playing && s.id === was?.id) ?? all.find((s) => s.playing)! : undefined;
    if (target && !(await aim(d.media, target.id))) { d.media.select(was?.pinned && was.id ? was.id : null); return no("Chưa điều khiển được trình phát này, bạn thử lại nhé."); }
    d.media.command(a.do === "next" || a.do === "prev" ? a.do : "toggle");
    // Trả lại lựa chọn cũ của người dùng.
    if (target && target.id !== was?.id) { await (d.media.wait ?? ((ms) => new Promise<void>((r) => { setTimeout(r, ms); })))(300); d.media.select(was?.pinned && was.id ? was.id : null); }
    return { ok: true, message: { pause: "Đã tạm dừng nhạc", play: "Đã phát tiếp", next: "Đã chuyển bài", prev: "Đã về bài trước" }[a.do as "pause"] };
  }
  const c = d.controls;
  if (!c) return no(REASON["module-off"]!);
  const send = async (cmd: Parameters<ControlsService["command"]>[0], message: string): Promise<Out> => {
    const r = await c.command(cmd);
    return r.ok ? { ok: true, message } : no(REASON[r.reason] ?? "Windows không nhận lệnh này, bạn thử lại nhé.");
  };
  if (a.what === "sound") return send({ type: "mute", muted: a.do === "mute" }, a.do === "mute" ? "Đã tắt tiếng" : "Đã bật tiếng");
  if (a.what === "mic") return send({ type: "mic-mute", muted: a.do === "mute" }, a.do === "mute" ? "Đã tắt micro" : "Đã bật micro");
  const vol = a.what === "volume";
  let to = a.value ?? 0;
  if (a.do !== "set") {
    const st = await c.fresh(vol ? "audio" : "display");
    const now = vol ? st.audio.master?.level : st.display.brightness;
    if (now === undefined || now === null) return no(vol ? "Chưa đọc được âm lượng hiện tại." : REASON["no-display"]!);
    to = now + (a.do === "up" ? 1 : -1) * (a.value ?? DEVICE_STEP);
  }
  to = clamp(to);
  const r = await send(vol ? { type: "volume", level: to } : { type: "brightness", level: to }, `${vol ? "Âm lượng" : "Độ sáng"} ${to}%`);
  // Vặn to lên khi máy đang tắt tiếng mà vẫn im thì coi như chưa làm.
  if (r.ok && vol && a.do !== "down" && to > 0) await c.command({ type: "mute", muted: false });
  return r;
}
