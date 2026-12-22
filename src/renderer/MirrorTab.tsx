import { useCallback, useEffect, useRef, useState } from "react";
import type { IslandTabProps } from "./tabs-registry";
import { useT } from "./i18n";
import { Button } from "./design";
import { Icon } from "./icons";
import { mediaErrorKind, stopStream, type MediaErrorKind } from "./controls/media";

type Phase = { s: "starting" } | { s: "live" } | { s: "error"; kind: MediaErrorKind };

/**
 * Tab Gương (Agent E): xem trước webcam trong renderer, không ghi, không lưu, không gửi đi đâu.
 * Camera chỉ bật khi tab đang mở và cửa sổ đang hiện; rời tab, ẩn cửa sổ hoặc đổi camera đều dừng mọi track.
 */
export function MirrorTab({ snap }: IslandTabProps) {
  const t = useT();
  const flip = snap.settings.features.controls?.mirrorFlip !== false;
  const video = useRef<HTMLVideoElement>(null);
  const stream = useRef<MediaStream | null>(null);
  const run = useRef(0);
  const [phase, setPhase] = useState<Phase>({ s: "starting" });
  const [cams, setCams] = useState<MediaDeviceInfo[]>([]);
  const [camId, setCamId] = useState<string>("");

  const stop = useCallback(() => {
    run.current++;
    stopStream(stream.current);
    stream.current = null;
    if (video.current) video.current.srcObject = null;
  }, []);

  const start = useCallback(async (deviceId: string) => {
    stop();
    const me = run.current;
    setPhase({ s: "starting" });
    if (!navigator.mediaDevices?.getUserMedia) { setPhase({ s: "error", kind: "unsupported" }); return; }
    try {
      const s = await navigator.mediaDevices.getUserMedia({ audio: false, video: deviceId ? { deviceId: { exact: deviceId } } : true });
      // Tab đã đóng hoặc có lần mở mới trong lúc chờ quyền: tắt ngay luồng này.
      if (me !== run.current) { stopStream(s); return; }
      stream.current = s;
      s.getVideoTracks()[0]?.addEventListener("ended", () => { if (stream.current === s) { stop(); setPhase({ s: "error", kind: "busy" }); } });
      if (video.current) { video.current.srcObject = s; void video.current.play().catch(() => {}); }
      setPhase({ s: "live" });
      // Liệt kê camera lỗi không được biến luồng đang chạy thành "lỗi" (camera vẫn bật mà giao diện báo hỏng).
      const list = await navigator.mediaDevices.enumerateDevices().then((all) => all.filter((d) => d.kind === "videoinput"), () => null);
      if (list && me === run.current) setCams(list);
    } catch (e) {
      if (me !== run.current) return;
      // Camera đã chọn bị rút: rơi về camera mặc định thay vì đòi mãi thiết bị cũ.
      const name = (e as { name?: string } | null)?.name;
      if (deviceId && (name === "OverconstrainedError" || name === "NotFoundError")) { setCamId(""); return; }
      setPhase({ s: "error", kind: mediaErrorKind(e) });
    }
  }, [stop]);

  useEffect(() => {
    void start(camId);
    const vis = () => { if (document.hidden) { stop(); } else if (!stream.current) void start(camId); };
    document.addEventListener("visibilitychange", vis);
    return () => { document.removeEventListener("visibilitychange", vis); stop(); };
  }, [camId, start, stop]);

  return (
    <div className="mirror" aria-label={t("controls.mirror")}>
      <div className={`mirror-frame ${phase.s}`}>
        <video ref={video} className={flip ? "flip" : ""} muted playsInline aria-hidden={phase.s !== "live"} />
        {phase.s === "starting" && <p className="mirror-msg" role="status" aria-busy="true"><Icon name="camera" size={18} />{t("controls.mirrorStarting")}</p>}
        {phase.s === "error" && (
          <div className="mirror-msg warn" role="alert">
            <Icon name="warn" size={18} />
            <span>{t(`controls.mirror-${phase.kind === "error" ? "error" : phase.kind}` as never)}</span>
            <Button size="sm" icon="history" onClick={() => void start(camId)}>{t("controls.mirrorRetry")}</Button>
          </div>
        )}
        {phase.s === "live" && <span className="mirror-live"><i />{t("controls.mirrorLive")}</span>}
      </div>
      {cams.length > 1 && (
        <label className="mirror-cam">
          <span>{t("controls.mirrorCamera")}</span>
          <select value={camId} onChange={(e) => setCamId(e.target.value)}>
            <option value="">{cams[0]?.label || t("controls.mirrorCamera")}</option>
            {cams.slice(1).map((c, i) => <option key={c.deviceId} value={c.deviceId}>{c.label || `${t("controls.mirrorCamera")} ${i + 2}`}</option>)}
          </select>
        </label>
      )}
      <p className="ctl-keys">{t("controls.mirrorPrivacy")}</p>
    </div>
  );
}
