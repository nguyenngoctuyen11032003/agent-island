import { app, BrowserWindow, ipcMain, shell } from "electron";
import { spawn } from "node:child_process";
import { existsSync, mkdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { pickEngine, type VoiceEnginePref } from "../../core/voice-engine";
import { parseWav16 } from "../../core/audio";
import { parseOrbChatSettings } from "../../core/orb-chat";
import { createWinStt } from "../audio/win-stt";
import { DATA_DIR } from "../paths";
import { isBlockedOpenPath } from "../../core/actions";
import { isShellLikeApp } from "../../core/app-match";
import { resolveOpenCommand } from "../../core/voice-intent";
import { findApp } from "../cu/apps";
import { noteAppOpened, usedAppVocab, voiceApps } from "./voice-apps";
import { appIcons } from "../appicons";
import { registerChatIpc } from "../chat";
import { ChatController } from "../chat-controller";
import { resolveProject } from "../launch";
import { refreshKeyState, setKey } from "../modules/assistant";
import { defaultVocab, VOICE_DIR, VoiceError } from "../modules/voice";
import { safeSend } from "../integrate";
import { chatStore, ctx, inTempDir, launcherIndex, memoryStore, mods, store } from "./context";
import { runAction } from "./actions";
import { appLabelOf, openAppByLabel, openTargetFor } from "./open-target";
import { activeChatTask, computerTaskOff, onChatTaskResult } from "./computer-task";
import { cueTaps } from "./cues";
import { fragmentOf, mergeFeatures } from "../settings-fragments";
import workFragment from "../settings-fragments/work";
import { applySettings } from "./settings-apply";
import assistantFragment from "../settings-fragments/assistant";
import { getInbox } from "../modules/inbox";
import { setInboxContextSource } from "../chat-context";
import { pushState } from "./snapshot";
import { logRenderer, traceEnabled, traceFor } from "../chat-trace";

/** Giọng đọc tiếng Việt offline (Piper). Sự kiện đi chung kênh voice:event, type "tts"; trạng thái sẵn sàng đi kèm snapshot. */
let ensuring = false;
const haveVoiceFiles = (s: { hasBinary: boolean; hasModel: boolean }) => s.hasBinary && s.hasModel;
/**
 * Tự cài giọng nói khi cần (gọi nhiều lần cũng chỉ chạy một lượt).
 * Nhận dạng: tải bản Nhanh (~190 MB) trước để dùng được sớm; máy mới cài lần đầu thì tải tiếp phần nặng hơn
 * theo Chất lượng đã chọn (Tự động + GPU NVIDIA → Chính xác) ở nền, xong là tự dùng.
 * Giọng đọc tiếng Việt (Piper ~80 MB) tải song song. Lỗi thì dừng, người dùng bấm Thử lại.
 */
function ensureVoice(basicOnly = false) {
  if (ensuring) return;
  ensuring = true;
  const { ttsMod, voiceMod } = mods;
  const jobs: Array<Promise<unknown>> = [];
  // Piper (giọng đọc tiếng Việt nâng cao) chỉ tải khi người dùng mở trò chuyện; tự tải nền lúc khởi động chỉ lấy phần nhận dạng.
  if (!basicOnly && ctx.settings.voiceLang === "vi" && !ttsMod.status().ready && !ttsMod.status().installing) jobs.push(ttsMod.install());
  // Xét theo "đủ tệp" chứ không theo "ready": thiếu thư viện Visual C++ (ready = false) không được làm dừng việc tải, và không tự cài thư viện ở đây.
  jobs.push((async () => {
    if (haveVoiceFiles(voiceMod.status()) || voiceMod.status().installing) return;
    if (!haveVoiceFiles(await voiceMod.install("fast", false))) return;
    if (!basicOnly && voiceMod.plan(ctx.settings.voiceQuality, ctx.settings.voiceGpu).length) await voiceMod.install(ctx.settings.voiceQuality, ctx.settings.voiceGpu);
  })());
  void Promise.allSettled(jobs).then(() => { ensuring = false; });
}

/** Nhận dạng có sẵn của Windows (dựng lười: chỉ khi người dùng dùng đến). Sự kiện đi chung kênh voice:event, type "stt". */
let winStt: ReturnType<typeof createWinStt> | undefined;
const getStt = () => (winStt ??= createWinStt((ev) => { for (const w of BrowserWindow.getAllWindows()) safeSend(w, "voice:event", ev); }));

/**
 * Lần đầu chạy: tự tải nền phần nhận dạng cơ bản (whisper.cpp + mô hình Nhanh ≈ 200 MB), có tiến độ trong Cài đặt › Giọng nói.
 * Chờ app ổn định vài chục giây để không tranh băng thông/đĩa lúc khởi động; chỉ ghi dấu khi tải xong (lỗi mạng thì lần mở sau thử lại).
 * Gỡ giọng nói thủ công không bị tải lại: dấu nằm ngoài thư mục voice.
 */
function autoFetchVoice(): void {
  const mark = join(DATA_DIR, "voice-autofetch.json");
  if (existsSync(mark) || ctx.settings.voiceEngine === "windows") return;
  const t = setTimeout(() => {
    if (haveVoiceFiles(mods.voiceMod.status()) || mods.voiceMod.status().installing) { try { mkdirSync(DATA_DIR, { recursive: true }); writeFileSync(mark, "{}"); } catch { /* không ghi được dấu */ } return; }
    ensureVoice(true);
    const poll = setInterval(() => {
      const st = mods.voiceMod.status();
      if (st.installing) return;
      clearInterval(poll);
      if (haveVoiceFiles(st)) { try { mkdirSync(DATA_DIR, { recursive: true }); writeFileSync(mark, "{}"); } catch { /* không ghi được dấu */ } }
    }, 5000);
    poll.unref?.();
  }, 30_000);
  t.unref?.();
}

/** Đường dẫn đích của `open` (chưa dựng chỉ mục thì dựng ở nền và trả undefined: thẻ chưa xác nhận được). */
function openPathFor(query: string): string | undefined {
  // Chưa có chỉ mục: dựng ở nền; ứng dụng có sẵn của Windows vẫn tìm được ngay.
  if (!launcherIndex.ready()) { launcherIndex.resume(); void launcherIndex.refresh(); }
  return openTargetFor(query);
}

/** IPC trợ lý: assistant:*, chat:* (qua registerChatIpc), schedule:*, app:icons, tts:*, voice:*. */
/** Trả về hàm dừng sạch (hủy lượt đang stream, kill cây tiến trình con) để main gọi khi thoát. */
export function registerAssistantIpc(): { stop: () => Promise<void> } {
  const h = ipcMain.handle.bind(ipcMain);
  const { assistantMod, ttsMod, voiceMod, scheduleMod } = mods;
  // Cờ "đã có khóa API dùng được" (đọc đồng bộ ở snapshot): giải mã Async một lần lúc khởi động, rồi đẩy lại trạng thái.
  void refreshKeyState().then(() => pushState()).catch(() => {});
  h("assistant:models", async () => { try { return { ok: true, models: await assistantMod.models() }; } catch (e) { return { ok: false, message: (e as Error).message }; } });
  h("assistant:set-key", async (_e, key: string | null) => { try { await setKey(key); pushState(); return { ok: true }; } catch (e) { return { ok: false, message: (e as Error).message }; } });
  h("assistant:cli-status", () => assistantMod.cliStatus());
  const chat = new ChatController({
    store: chatStore, emit: (ev) => { safeSend(ctx.island, "chat:event", ev); cueTaps.chat(ev); }, runAction,
    autoAct: () => fragmentOf(ctx.settings, assistantFragment).autoAct,
    activeTask: activeChatTask,
    // Chế độ làm việc mặc định TẮT: work từ chat không tự chạy khi tắt; chỉ khi người dùng bấm "Bật & làm" trên thẻ thì mới bật (không có đường mã nào tự bật).
    workEnabled: () => fragmentOf(ctx.settings, workFragment).enabled,
    enableWork: async () => { await applySettings({ ...ctx.settings, features: mergeFeatures(ctx.settings.features, { work: { enabled: true } }) }); },
    computerEnabled: () => !computerTaskOff(),
    enableComputer: async () => { await applySettings({ ...ctx.settings, features: mergeFeatures(ctx.settings.features, { cu: { enabled: true } }) }); },
    converse: (o) => assistantMod.converse(o),
    warmLive: async (o) => { await Promise.all([assistantMod.warmLive(o), o.mode !== "text" && ctx.settings.voiceLang === "vi" ? ttsMod.warm() : undefined]); },
    endLive: () => assistantMod.endLive(),
    traceFor,
    outgoing: (o) => assistantMod.preview(o),
    projects: () => [...new Set(store.all().filter((s) => !/assistant-cwd/i.test(s.cwd ?? "") && !inTempDir(s.cwd) && !ctx.settings.hiddenProjects.includes(s.projectName)).map((s) => s.projectName))].slice(0, 30),
    openPath: openPathFor,
    openApp: (text) => {
      const r = resolveOpenCommand(text, voiceApps());
      return r && r.match.confidence === "high" && !isShellLikeApp(r.match.app.label) ? { label: r.match.app.label, lang: r.intent.lang } : null;
    },
    preview: (a) => {
      if (a.type === "agent") return a.project ? (resolveProject(a.project, store.all()) ? `Dự án: ${a.project}` : "Không tìm thấy dự án này") : undefined;
      if (a.type === "open") {
        const p = openPathFor(a.query);
        return p ? (appLabelOf(p) !== null ? `Ứng dụng: ${appLabelOf(p)}` : p) : launcherIndex.ready() ? "Không tìm thấy trên máy" : "Đang dựng chỉ mục, hãy đề xuất lại sau giây lát";
      }
      return undefined;
    },
  });
  registerChatIpc(chat, chatStore, (u) => void shell.openExternal(u));
  // Việc giao từ chat (làm việc thật / thao tác máy) xong một lượt → báo cáo thành tin trả lời trong đúng cuộc trò chuyện.
  onChatTaskResult((r) => chat.postResult(r));
  // M6: "Sẽ gửi: …" (cùng hàm ghép với lượt gửi thật) và quyền hạn thực sự của CLI trợ lý.
  h("chat:preview", (_e, convId: unknown, text: unknown, context: unknown) => chat.preview(typeof convId === "string" ? convId.slice(0, 200) : null, typeof text === "string" ? text.slice(0, 8000) : "", context));
  h("chat:safety", () => assistantMod.safety());
  // G3: "ghi nhớ" do người dùng tự quản (xem/thêm/sửa/xóa). Renderer chỉ gửi văn bản/id; main làm sạch và kiểm tra lại (kho từ chối bí mật, trùng, quá 50 mục).
  h("chat:memory-list", () => memoryStore.list());
  h("chat:memory-add", (_e, text: unknown) => memoryStore.add(typeof text === "string" ? text.slice(0, 2000) : ""));
  h("chat:memory-update", (_e, id: unknown, text: unknown) => memoryStore.update(typeof id === "string" ? id.slice(0, 80) : "", typeof text === "string" ? text.slice(0, 2000) : ""));
  h("chat:memory-remove", (_e, id: unknown) => ({ ok: memoryStore.remove(typeof id === "string" ? id.slice(0, 80) : "") }));
  h("chat:memory-clear", () => { memoryStore.clear(); return { ok: true }; });
  // h-vfast: nói trực tiếp. live-warm = khởi động trước CLI + giọng đọc (không gửi câu hỏi); live-end = tắt tiến trình bền vững.
  h("chat:live-warm", (_e, o: unknown) => chat.warmLive(o));
  h("chat:live-end", () => chat.endLive());
  h("chat:trace-on", () => traceEnabled());
  h("chat:trace-log", (_e, p: unknown) => logRenderer(p));
  // Tin hộp thư chỉ vào ngữ cảnh khi người dùng bật `assistant.inboxContext` VÀ chọn từng mục; tin nhạy cảm không bao giờ vào.
  setInboxContextSource({
    list: () => (getInbox()?.list({ filter: "all", limit: 20 }).items ?? []).map((i) => ({ id: i.id, label: `${i.sourceLabel}: ${i.sensitive ? "Tin mới" : (i.title || "Tin mới")}`.slice(0, 80), sensitive: i.sensitive })),
    read: (ids) => {
      const items = getInbox()?.list({ filter: "all", limit: 50 }).items ?? [];
      return ids.map((id) => items.find((i) => i.id === id)).filter((i): i is NonNullable<typeof i> => !!i && !i.sensitive)
        .map((i) => ({ id: i.id, label: i.title, text: `${i.senderName ?? ""}\n${i.title}\n${i.preview}`.trim() }));
    },
  });
  h("schedule:remove", (_e, id: number) => scheduleMod.remove(id));
  h("schedule:dismiss", (_e, id: number, firedAt: number) => scheduleMod.dismiss(id, firedAt));
  h("app:icons", () => appIcons());
  h("tts:status", () => ({ ...ttsMod.status(), info: ttsMod.infoFor(ctx.settings.language) }));
  h("tts:install", () => ttsMod.install());
  h("tts:uninstall", () => ttsMod.uninstall());
  h("tts:speak", async (_e, text: unknown) => {
    if (typeof text !== "string") return { ok: false, message: "bad input" };
    const t0 = performance.now();
    try {
      const wav = await ttsMod.speak(text);
      // Độ dài tiếng (theo tốc độ đọc đang đặt): bộ lọc vọng cần biết loa kêu tới lúc nào.
      const pcm = parseWav16(new Uint8Array(wav));
      voiceMod.noteSpoken(text, pcm ? (pcm.samples.length / pcm.rate) * 1000 * (100 / parseOrbChatSettings(ctx.settings.features?.orbchat).rate) : undefined);
      return { ok: true, wav: new Uint8Array(wav), ms: Math.round(performance.now() - t0) };
    } catch (e) { return { ok: false, message: (e as Error).message }; }
  });
  const voicePrefs = () => ({ lang: ctx.settings.voiceLang, quality: ctx.settings.voiceQuality, gpu: ctx.settings.voiceGpu });
  h("voice:status", () => {
    const items = voiceMod.plan(ctx.settings.voiceQuality, ctx.settings.voiceGpu, ctx.settings.language);
    const mb = items.reduce((a, i) => a + Number(/([\d.]+)\s*MB/.exec(i.size)?.[1] ?? 0), 0);
    const total = mb >= 1000 ? `≈ ${(mb / 1000).toFixed(1)} GB` : `≈ ${Math.round(mb)} MB`;
    return { ...voiceMod.status(), active: voiceMod.active(voicePrefs()), info: { items, dir: VOICE_DIR, total } };
  });
  // Người dùng bấm Tải về: thiếu thư viện Visual C++ thì cài luôn. "Sửa ngay" trên thẻ Live / Cài đặt / Thử mic đi qua voice:repair.
  h("voice:install", () => voiceMod.install(ctx.settings.voiceQuality, ctx.settings.voiceGpu, { repair: true }));
  h("voice:repair", () => voiceMod.repair());
  // Mic đã chọn (theo tên thiết bị — mã thiết bị của Chromium có thể đổi) và có bật lọc ồn của trình duyệt không.
  h("voice:prefs", () => ({ mic: ctx.settings.voiceMic, noise: ctx.settings.voiceNoise }));
  h("voice:uninstall", () => voiceMod.uninstall());
  // Bấm mic: nạp mô hình whisper sẵn trong lúc bạn nói (xem modules/voice.ts).
  h("voice:warm", () => { voiceMod.warm(voicePrefs()); return true; });
  // Mở trò chuyện / bấm mic lần đầu: tự tải phần còn thiếu ở nền, không bắt vào Cài đặt bấm "Tải về".
  h("voice:ensure", () => { ensureVoice(); return true; });
  // Giọng nói biết tên ứng dụng của máy này: gợi ý nhận dạng + sửa tên nghe sai (xem core/app-match.ts).
  voiceMod.setAppProvider(voiceApps);
  // Tên riêng cho gợi ý: ứng dụng người dùng thật sự mở, rồi tên dự án của các phiên agent. Gọi thử một lần để đọc lịch sử ở nền.
  voiceMod.setVocabProvider(() => [...usedAppVocab(), ...defaultVocab()]);
  usedAppVocab();
  /**
   * "mở nốt pát" → ứng dụng thật nào? CHỈ TRA, không mở gì. Chỉ trả nhãn có trong danh sách (bảng dựng sẵn + chỉ mục launcher);
   * ứng dụng dòng lệnh/hệ thống (PowerShell, Command Prompt, Registry Editor…) không bao giờ mở bằng giọng nói.
   */
  h("voice:open-app", (_e, text: unknown) => {
    if (typeof text !== "string" || text.length > 300) return { ok: false };
    const r = resolveOpenCommand(text, voiceApps(), { loose: true }); // chỉ để HỎI LẠI: cho phép động từ nghe sai nặng
    if (!r) return { ok: false };
    if (isShellLikeApp(r.match.app.label)) return { ok: false, blocked: true, label: r.match.app.label };
    // `sure`: động từ và tên đều nghe chắc, và người dùng để "Tự làm khi được giao" → mở luôn, không hỏi lại.
    const strict = resolveOpenCommand(text, voiceApps());
    const sure = strict?.match.confidence === "high" && strict.match.app.label === r.match.app.label && fragmentOf(ctx.settings, assistantFragment).autoAct;
    return { ok: true, label: r.match.app.label, confidence: r.match.confidence, text: r.text, sure };
  });
  /** Mở ứng dụng SAU KHI người dùng xác nhận (hỏi lại bằng giọng/caption ở renderer). Nhận lại nhãn, tra lại ở đây: không nhận đường dẫn/lệnh. */
  h("voice:open-app-run", async (_e, label: unknown) => {
    if (typeof label !== "string") return { ok: false };
    const ok = await openAppByLabel(label);
    if (ok) noteAppOpened(label);
    return { ok };
  });
  // Kết quả gồm `lowTrust` (nghe không chắc → giao diện nên hỏi lại, đừng tự làm), xem core/stt-trust.ts.
  h("voice:transcribe", async (_e, wav: ArrayBuffer) => {
    try { const r = await voiceMod.transcribe(Buffer.from(wav), voicePrefs()); return { ok: true, ...r }; }
    catch (e) { return { ok: false, code: e instanceof VoiceError ? e.code : "stt-failed", message: (e as Error).message }; }
  });
  /* ---- đọc chính tả bằng engine Windows + chọn engine (xem core/voice-engine.ts) ---- */
  const sttPlan = async () => {
    const lang = ctx.settings.voiceLang;
    const pref = ctx.settings.voiceEngine as VoiceEnginePref;
    const ws = voiceMod.status();
    // Whisper chỉ chọn riêng thì không cần dò Windows (tránh mở helper vô ích).
    const windows = pref === "whisper" || (pref === "auto" && ws.ready) ? null : await getStt().probe(lang);
    return { ...pickEngine({ pref, whisper: { ready: ws.ready, installing: ws.installing }, windows }), pref, windowsReason: windows?.reason, lang };
  };
  h("stt:plan", () => sttPlan());
  h("stt:start", async () => { const p = await sttPlan(); if (p.engine !== "windows") return { ok: false, reason: "engine", engine: p.engine }; return getStt().start(ctx.settings.voiceLang); });
  h("stt:stop", async () => ({ text: await getStt().stop() }));
  h("stt:cancel", () => { winStt?.cancel(); return true; });
  h("stt:recheck", () => { getStt().clearCache(); return sttPlan(); });
  // Mở đúng trang Cài đặt Windows để người dùng tự bật "Nhận dạng giọng nói trực tuyến" (app không tự bật quyền riêng tư).
  h("stt:open-windows-settings", () => { void shell.openExternal("ms-settings:privacy-speech"); return true; });
  autoFetchVoice();
  app.on("before-quit", () => winStt?.dispose());
  return { stop: async () => { await chat.stop(); try { assistantMod.endLive(true); } catch { /* chưa có */ } } };
}
