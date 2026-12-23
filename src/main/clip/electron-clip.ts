import { clipboard, ClipboardItem, nativeImage } from "electron";
import type { ClipImageInfo, ClipSystem } from "./types";

/**
 * Clipboard thật (Electron 45+). Định dạng riêng của Windows phải hỏi qua `electron application/osclipboard;format="…"`:
 * hỏi tên trần (`has("ExcludeClipboardContentFromMonitorProcessing")`) LUÔN trả false, tức là không nhận ra bản copy riêng tư.
 */
const PNG = "image/png";
const raw = (format: string): string => (format.includes("/") ? format : `electron application/osclipboard;format="${format}"`);

async function bytesOf(type: string): Promise<Uint8Array | undefined> {
  for (const it of await clipboard.read()) {
    if (!it.types.includes(type)) continue;
    return new Uint8Array(await ((await it.getType(type)) as Blob).arrayBuffer());
  }
  return undefined;
}

export const electronClip: ClipSystem = {
  readText: async () => clipboard.readText(),
  has: async (format) => clipboard.has(raw(format)),
  readRaw: (format) => bytesOf(raw(format)),
  readImage: () => bytesOf(PNG),
  writeText: async (text) => { await clipboard.writeText(text); },
  writeImage: async (png) => { await clipboard.write([new ClipboardItem({ [PNG]: new Blob([new Uint8Array(png)], { type: PNG }) })]); },
};

/** Khung ảnh xem trước (điểm ảnh): đủ nét cho ô nhỏ trong danh sách ở màn hình 200%. */
const THUMB_W = 288, THUMB_H = 176;

/** Kích thước + ảnh xem trước nhỏ (JPEG, data URL). undefined nếu không giải mã được. */
export function describeImage(png: Uint8Array): ClipImageInfo | undefined {
  const img = nativeImage.createFromBuffer(Buffer.from(png));
  if (img.isEmpty()) return undefined;
  const { width: w, height: h } = img.getSize();
  const k = Math.min(1, THUMB_W / w, THUMB_H / h);
  const small = k < 1 ? img.resize({ width: Math.max(1, Math.round(w * k)), height: Math.max(1, Math.round(h * k)), quality: "good" }) : img;
  return { w, h, thumb: `data:image/jpeg;base64,${small.toJPEG(78).toString("base64")}` };
}
