/**
 * ĐƯỜNG CHỤP NHANH (mặc định): GDI BitBlt trong helper PowerShell thường trú. Đo thật trên máy thử (màn 1920×1080 → ảnh 1430×804):
 * chụp + băm ≈ 35 ms, thu nhỏ + JPEG ≈ 60 ms; còn desktopCapturer có sàn ≈ 450 ms bất kể kích thước nên chỉ làm đường dự phòng.
 * Cửa sổ đã đặt setContentProtection (island/overlay…) KHÔNG xuất hiện trong ảnh. Lỗi một lần → dùng đường dự phòng cho phần còn lại của phiên.
 * Không import electron (kiểm được bằng helper giả).
 */
import { fitSize, type DisplayGeom, type Frame } from "../../core/cu";
import type { RegionShot, Shot } from "./executor";
import type { HelperClient } from "./helper";

export interface FastCaptureOpts {
  helper: Pick<HelperClient, "call">;
  fallback: { capture(d: DisplayGeom, f: Frame): Promise<Shot>; captureRegion(d: DisplayGeom, r: { x: number; y: number; width: number; height: number }): Promise<RegionShot> };
  quality: number;
  log?(m: string): void;
}

export function makeFastCapture(o: FastCaptureOpts) {
  let broken = false;
  const fail = (e: unknown) => { broken = true; o.log?.(`chụp nhanh (GDI) lỗi, chuyển sang desktopCapturer: ${(e as Error)?.message ?? String(e)}`); };
  const num = (v: unknown) => (typeof v === "number" && Number.isFinite(v) ? v : 0);
  return {
    get broken() { return broken; },
    async capture(d: DisplayGeom, f: Frame): Promise<Shot> {
      if (broken) return o.fallback.capture(d, f);
      try {
        const r = await o.helper.call("cap", [d.x, d.y, d.width, d.height], 8000);
        if (!r.ok) throw new Error(String(r.why ?? "cap"));
        return {
          hash: num(r.hash),
          // Ảnh vừa chụp nằm trong helper: mã hoá (thu nhỏ + JPEG) chỉ khi cần, không chụp lại.
          encode: async () => {
            const e = await o.helper.call("enc", [f.imageWidth, f.imageHeight, o.quality], 10_000);
            if (!e.ok || typeof e.data !== "string") throw new Error(String(e.why ?? "enc"));
            return { data: e.data, mimeType: "image/jpeg" as const };
          },
        };
      } catch (e) { fail(e); return o.fallback.capture(d, f); }
    },
    async captureRegion(d: DisplayGeom, r: { x: number; y: number; width: number; height: number }): Promise<RegionShot> {
      if (broken) return o.fallback.captureRegion(d, r);
      try {
        const fit = fitSize(r.width, r.height);
        const z = await o.helper.call("zoom", [r.x, r.y, r.width, r.height, fit.width, fit.height, o.quality], 10_000);
        if (!z.ok || typeof z.data !== "string") throw new Error(String(z.why ?? "zoom"));
        return { data: z.data, mimeType: "image/jpeg", width: fit.width, height: fit.height };
      } catch (e) { fail(e); return o.fallback.captureRegion(d, r); }
    },
  };
}
