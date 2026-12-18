import { useEffect, useRef } from "react";
import { BargeDetector } from "../core/barge";
import { orbAudio } from "./orbAudio";

/** Khi `active` (trợ lý đang nói/đang trả lời): mở mic để nghe xem bạn có nói chen không. Phát hiện thì gọi `onBarge` và đóng mic ngay. */
export function useBargeIn(active: boolean, onBarge: () => void) {
  const cb = useRef(onBarge);
  cb.current = onBarge;
  useEffect(() => {
    if (!active) return;
    let stopped = false;
    let cleanup = () => {};
    void (async () => {
      let stream: MediaStream;
      try { stream = await navigator.mediaDevices.getUserMedia({ audio: { channelCount: 1, echoCancellation: true, noiseSuppression: true, autoGainControl: false } }); }
      catch { return; }
      if (stopped) { stream.getTracks().forEach((t) => t.stop()); return; }
      const ctx = new AudioContext();
      const src = ctx.createMediaStreamSource(stream);
      const an = ctx.createAnalyser();
      an.fftSize = 1024;
      src.connect(an);
      const buf = new Float32Array(an.fftSize);
      const det = new BargeDetector();
      let last = performance.now();
      const timer = setInterval(() => {
        an.getFloatTimeDomainData(buf);
        let sum = 0;
        for (let i = 0; i < buf.length; i++) sum += buf[i]! * buf[i]!;
        const now = performance.now();
        // Giọng Piper đo được mức loa ở đầu ra → ngưỡng nói chen theo kịp loa to/nhỏ đột ngột; giọng hệ điều hành thì dùng đường cũ.
        const hit = det.push(Math.sqrt(sum / buf.length), now - last, orbAudio.ttsRms());
        last = now;
        if (hit && !stopped) { cleanup(); cb.current(); }
      }, 50);
      cleanup = () => { stopped = true; clearInterval(timer); src.disconnect(); stream.getTracks().forEach((t) => t.stop()); void ctx.close(); cleanup = () => {}; };
    })();
    return () => { stopped = true; cleanup(); };
  }, [active]);
}
