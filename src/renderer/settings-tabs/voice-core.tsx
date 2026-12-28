import type { ReactNode } from "react";
import { runtimeText, voiceRemovable } from "../../core/voice-runtime";
import { MicSelect, MicTest } from "../MicTest";
import { ConfirmButton, Group, Ok, Progress, Row, Toggle } from "../settings-ui";
import type { S, SettingsCtx } from "./ctx";
import { VoiceEngineRows } from "./voice-engine";
import "./assistant-settings.css";

/**
 * Group "Giọng nói" của trang Trợ lý AI, sắp theo việc người dùng làm: NGHE (nhận dạng, mic, lọc ồn, thử mic, ngôn ngữ nói)
 * → NÓI (giọng đọc Piper, đọc to, nói chen ngang) → NÂNG CAO (chất lượng, GPU, gỡ). Mốc `voice` do Settings.tsx đặt trước khối này.
 * Chủ sở hữu: ux-set-assist. Hàm thuần, GỌI trực tiếp `VoiceCore(ctx)` (không dùng như thẻ, không hook): xem ctx.ts.
 */
export function VoiceCore(c: SettingsCtx): ReactNode {
  const { s, vi, dv, set, voice, tts, refreshVoice, pctOf, setMsg, failText, run, busy, ttsTest, setTtsTest, setTts } = c;
  const checking = <span className="spin" role="status" aria-label={vi ? "Đang kiểm tra" : "Checking"} />;
  const downloading = <span className="muted" role="status">{vi ? "Đang tải…" : "Downloading…"}</span>;
  const notInstalled = <span className="muted">{vi ? "Chưa cài" : "Not installed"}</span>;
  const sub = (text: string) => <h4 className="asx-sub">{text}</h4>;
  const needVoiceDl = !!voice?.info?.items.length;
  const broken = runtimeText(voice?.runtime, vi ? "vi" : "en");
  return (
    <Group title={vi ? "Giọng nói" : "Voice"}>
      {sub(vi ? "Nghe" : "Listening")}
      <Row title={vi ? "Nhận dạng giọng nói" : "Speech recognition"} desc={broken ? <span className="err" role="alert">{broken.text}{broken.busy ? ` ${broken.busy}` : ""}</span> : voice?.error ? <span className="err">{voice.error}</span> : (vi ? "Chạy hoàn toàn trên máy (whisper.cpp). Âm thanh không gửi đi và bị xóa ngay sau khi nhận dạng." : "Runs fully on this PC (whisper.cpp). Audio is never sent and deleted right after.")}>
        <span className="inline">
          {broken && <button className="pri" disabled={!!broken.busy} onClick={() => { void window.island.invoke("voice:repair").then(refreshVoice).catch((e: unknown) => setMsg(failText(e))); }}>{broken.button}</button>}
          {voice === null ? checking : broken ? <span className="muted">{vi ? "Không chạy được" : "Can't run"}</span> : voice.ready ? <Ok>{voice.active ? `${voice.active.model} · ${voice.active.gpu ? "GPU" : "CPU"}` : (vi ? "Đã cài" : "Installed")}</Ok> : voice.installing ? downloading : notInstalled}
          {needVoiceDl && <button className="pri" disabled={voice?.installing} onClick={() => { void window.island.invoke("voice:install").catch((e: unknown) => setMsg(failText(e))); }}>{voice?.installing ? (vi ? "Đang tải…" : "Downloading…") : `${voice?.error ? (vi ? "Thử lại" : "Retry") : (vi ? "Tải về" : "Download")}${voice?.info?.total ? ` (${voice.info.total})` : ""}`}</button>}
        </span>
      </Row>
      {needVoiceDl && <Row title={vi ? "Cần tải thêm" : "To download"} stack desc={<ul className="srcs">{voice?.info?.items.map((i) => <li key={i.name}><b>{i.name}</b> · {i.size} · <span className="muted">{i.from}</span></li>)}</ul>} />}
      {voice?.installing && <div className="srow prog-row"><Progress pct={pctOf(voice.progress)} label={voice.progress?.step || (vi ? "Đang chuẩn bị" : "Preparing")} /></div>}
      <VoiceEngineRows engine={s.voiceEngine} onChange={(v) => set({ voiceEngine: v })} vi={vi} ready={!!voice?.ready} installing={!!voice?.installing} def={dv("voiceEngine", undefined, { auto: vi ? "Tự động" : "Automatic" })} />
      <Row title={vi ? "Micro" : "Microphone"} def={dv("voiceMic")} desc={vi ? "Chọn mic gần miệng nhất (tai nghe có mic, mic rời). Mic ảo của phần mềm ghi màn hình hay “Stereo Mix” không thu giọng bạn." : "Pick the mic closest to your mouth. Virtual mics from screen recorders or “Stereo Mix” don't capture your voice."}><MicSelect value={s.voiceMic} onChange={(v) => void set({ voiceMic: v })} vi={vi} /></Row>
      <Row title={vi ? "Lọc tiếng ồn" : "Noise filter"} def={dv("voiceNoise")} desc={vi ? "Nên tắt: bộ lọc làm méo giọng nên nhận sai dấu hơn, whisper vốn chịu ồn tốt. Chỉ bật khi phòng rất ồn." : "Best off: the filter distorts speech and causes more mistakes; whisper handles noise well. Turn on only in very loud rooms."}><Toggle on={s.voiceNoise} onChange={(v) => void set({ voiceNoise: v })} label="noise" /></Row>
      <Row title={vi ? "Thử mic" : "Test the mic"} stack desc={vi ? "Nói thử một câu để xem nhận dạng đúng chưa; bấm “Nghe lại” để nghe đúng những gì mic thu được." : "Say a sentence to check recognition; “Play back” lets you hear exactly what the mic captured."}><MicTest mic={s.voiceMic} noise={s.voiceNoise} vi={vi} ready={!!voice?.ready} runtime={voice?.runtime} /></Row>
      <Row title={vi ? "Ngôn ngữ nói" : "Spoken language"} def={dv("voiceLang", undefined, { vi: "Tiếng Việt", en: "English" })} desc={vi ? "Ngôn ngữ bạn nói với trợ lý." : "The language you speak to the assistant."}><select aria-label={vi ? "Ngôn ngữ nói" : "Spoken language"} value={s.voiceLang} onChange={(e) => set({ voiceLang: e.target.value as "vi" | "en" })}><option value="vi">Tiếng Việt</option><option value="en">English</option></select></Row>

      {sub(vi ? "Nói" : "Speaking")}
      <Row title={vi ? "Giọng đọc tiếng Việt (offline)" : "Vietnamese voice (offline)"} desc={tts?.error ? <span className="err">{tts.error}</span> : ttsTest ? <span className="err">{ttsTest}</span> : (vi ? "Model Claude chỉ trả về chữ. Giọng Piper đọc chữ thành tiếng ngay trên máy, không gửi đi đâu." : "Claude returns text only. The Piper voice reads it aloud on this PC; nothing is sent anywhere.")}>
        <span className="inline">
          {tts === null ? checking : tts.ready ? <Ok>{vi ? "Đã cài" : "Installed"}</Ok> : tts.installing ? downloading : notInstalled}
          {tts?.ready ? (
            <>
              <button className="pri" disabled={busy === "tts"} aria-busy={busy === "tts" || undefined} onClick={() => void run("tts", async () => {
                setTtsTest("");
                const r = await window.island.invoke<{ ok: boolean; wav?: Uint8Array; message?: string }>("tts:speak", vi ? "Xin chào, mình là trợ lý Agent Island. Giọng đọc tiếng Việt đã sẵn sàng." : "Xin chào, giọng đọc tiếng Việt đã sẵn sàng.");
                if (!r.ok || !r.wav) return setTtsTest(r.message ?? "!");
                const url = URL.createObjectURL(new Blob([r.wav as BlobPart], { type: "audio/wav" }));
                const a = new Audio(url); a.onended = () => URL.revokeObjectURL(url);
                await a.play().catch((e: unknown) => { URL.revokeObjectURL(url); setTtsTest(failText(e)); });
              })}>{busy === "tts" ? (vi ? "Đang tạo…" : "Preparing…") : (vi ? "Nghe thử" : "Play sample")}</button>
              <ConfirmButton className="" label={vi ? "Gỡ" : "Remove"} confirm={vi ? "Xóa giọng đọc?" : "Delete the voice?"} onConfirm={async () => { try { await window.island.invoke("tts:uninstall"); } catch (e) { setMsg(failText(e)); } void window.island.invoke("tts:status").then(setTts); }} />
            </>
          ) : (
            <button className="pri" disabled={!tts || tts.installing} onClick={() => { void window.island.invoke("tts:install").catch((e: unknown) => setMsg(failText(e))); }}>{tts?.installing ? (vi ? "Đang tải…" : "Downloading…") : tts?.error ? (vi ? "Thử lại" : "Retry") : (vi ? "Tải về" : "Download")}</button>
          )}
        </span>
      </Row>
      {!tts?.ready && tts?.info && <Row title={vi ? "Sẽ tải về (một lần)" : "Will download (once)"} stack desc={<ul className="srcs">{tts.info.items.map((i) => <li key={i.name}><b>{i.name}</b> · {i.size} · {i.from}</li>)}</ul>} />}
      {!tts?.ready && tts?.installing && <div className="srow prog-row"><Progress pct={pctOf(tts.progress)} label={tts.progress?.step || (vi ? "Đang chuẩn bị" : "Preparing")} /></div>}
      <Row title={vi ? "Đọc to câu trả lời" : "Read answers aloud"} def={dv("speak")} desc={vi ? "Tiếng Việt dùng giọng offline bên trên; tiếng Anh dùng giọng có sẵn của Windows." : "Vietnamese uses the offline voice above; English uses the built-in Windows voice."}><Toggle on={s.speak} onChange={(v) => set({ speak: v })} label="speak" /></Row>
      <Row title={vi ? "Nói chen ngang" : "Allow interrupting"} def={dv("bargeIn")} desc={vi ? "Khi nói trực tiếp, bạn nói xen vào thì trợ lý dừng lại để nghe." : "In live mode, speaking over the assistant makes it stop and listen."}><Toggle on={s.bargeIn !== false} onChange={(v) => set({ bargeIn: v })} label="barge" /></Row>

      {sub(vi ? "Nâng cao" : "Advanced")}
      <Row title={vi ? "Chất lượng nhận dạng" : "Recognition quality"} def={dv("voiceQuality", undefined, { auto: vi ? "Tự động" : "Automatic" })} desc={vi ? "Chính xác nghe đúng hơn nhưng chậm nếu không có GPU NVIDIA." : "Accurate makes fewer mistakes but is slow without an NVIDIA GPU."}>
        <select aria-label={vi ? "Chất lượng nhận dạng" : "Recognition quality"} value={s.voiceQuality} onChange={(e) => void set({ voiceQuality: e.target.value as S["voiceQuality"] }).then(refreshVoice)}>
          <option value="auto">{vi ? "Tự động" : "Automatic"}</option>
          <option value="accurate">{vi ? "Chính xác (large-v3-turbo)" : "Accurate (large-v3-turbo)"}</option>
          <option value="fast">{vi ? "Nhanh (small)" : "Fast (small)"}</option>
        </select>
      </Row>
      {voice?.gpu?.nvidia && <Row title={vi ? "Tăng tốc bằng GPU NVIDIA" : "NVIDIA GPU acceleration"} def={dv("voiceGpu")} desc={voice.gpu.failed ? <span className="err">{vi ? "GPU vừa lỗi, đang tạm dùng CPU (cập nhật driver NVIDIA rồi mở lại app)." : "The GPU failed; using CPU for now (update the NVIDIA driver, then restart the app)."}</span> : (vi ? "Dùng bản whisper.cpp CUDA khi đã tải." : "Uses the CUDA build of whisper.cpp once downloaded.")}><Toggle on={s.voiceGpu} onChange={(v) => void set({ voiceGpu: v }).then(refreshVoice)} label="gpu" /></Row>}
      {voiceRemovable(voice) && <Row title={vi ? "Gỡ nhận dạng giọng nói" : "Remove speech recognition"} desc={vi ? "Xóa toàn bộ ~/.agent-island/voice (whisper và mô hình đã tải)." : "Deletes all of ~/.agent-island/voice (whisper and the downloaded model)."}><ConfirmButton label={vi ? "Gỡ" : "Remove"} confirm={vi ? "Xóa các tệp đã tải?" : "Delete downloaded files?"} onConfirm={async () => { try { await window.island.invoke("voice:uninstall"); } catch (e) { setMsg(failText(e)); } void refreshVoice(); }} /></Row>}
    </Group>
  );
}
