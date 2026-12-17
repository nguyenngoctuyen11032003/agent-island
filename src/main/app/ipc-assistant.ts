import { ipcMain, shell } from "electron";
import { validateAction } from "../../core/actions";
import { appIcons } from "../appicons";
import { registerChatIpc } from "../chat";
import { ChatController } from "../chat-controller";
import { resolveProject } from "../launch";
import { setKey } from "../modules/assistant";
import { VOICE_DIR } from "../modules/voice";
import { safeSend } from "../integrate";
import { chatStore, ctx, inTempDir, launcherIndex, mods, store } from "./context";
import { findOnPc, runAction } from "./actions";
import { getInbox } from "../modules/inbox";
import { setInboxContextSource } from "../chat-context";
import { pushState } from "./snapshot";

/** Giọng đọc tiếng Việt offline (Piper). Sự kiện đi chung kênh voice:event, type "tts"; trạng thái sẵn sàng đi kèm snapshot. */
let ensuring = false;
/**
 * Tự cài giọng nói khi cần (gọi nhiều lần cũng chỉ chạy một lượt).
 * Nhận dạng: tải bản Nhanh (~190 MB) trước để dùng được sớm; máy mới cài lần đầu thì tải tiếp phần nặng hơn
 * theo Chất lượng đã chọn (Tự động + GPU NVIDIA → Chính xác) ở nền, xong là tự dùng.
 * Giọng đọc tiếng Việt (Piper ~80 MB) tải song song. Lỗi thì dừng, người dùng bấm Thử lại.
 */
function ensureVoice() {
  if (ensuring) return;
  ensuring = true;
  const { ttsMod, voiceMod } = mods;
  const jobs: Array<Promise<unknown>> = [];
  if (ctx.settings.voiceLang === "vi" && !ttsMod.status().ready && !ttsMod.status().installing) jobs.push(ttsMod.install());
  jobs.push((async () => {
    if (voiceMod.status().ready || voiceMod.status().installing) return;
    if (!(await voiceMod.install("fast", false)).ready) return;
    if (voiceMod.plan(ctx.settings.voiceQuality, ctx.settings.voiceGpu).length) await voiceMod.install(ctx.settings.voiceQuality, ctx.settings.voiceGpu);
  })());
  void Promise.allSettled(jobs).then(() => { ensuring = false; });
}

/** IPC trợ lý: assistant:*, chat:* (qua registerChatIpc), schedule:*, app:icons, tts:*, voice:*. */
export function registerAssistantIpc() {
  const h = ipcMain.handle.bind(ipcMain);
  const { assistantMod, ttsMod, voiceMod, scheduleMod } = mods;
  h("assistant:send", (_e, id: number, text: string, withAgents: boolean) => { void assistantMod.send(id, String(text), withAgents); });
  h("assistant:stop", () => assistantMod.stopStream());
  h("assistant:history", () => assistantMod.history());
  h("assistant:clear", () => assistantMod.clear());
  h("assistant:models", async () => { try { return { ok: true, models: await assistantMod.models() }; } catch (e) { return { ok: false, message: (e as Error).message }; } });
  h("assistant:set-key", (_e, key: string | null) => { try { setKey(key); pushState(); return { ok: true }; } catch (e) { return { ok: false, message: (e as Error).message }; } });
  h("assistant:cli-status", () => assistantMod.cliStatus());
  h("assistant:confirm", (_e, raw: unknown) => {
    const a = validateAction(raw);
    if (!a) return { ok: false, message: "Đề xuất không hợp lệ hoặc đã quá hạn." };
    return runAction(a);
  });
  const chat = new ChatController({
    store: chatStore, emit: (ev) => safeSend(ctx.island, "chat:event", ev), runAction,
    converse: (o) => assistantMod.converse(o),
    outgoing: (o) => assistantMod.preview(o),
    projects: () => [...new Set(store.all().filter((s) => !/assistant-cwd/i.test(s.cwd ?? "") && !inTempDir(s.cwd) && !ctx.settings.hiddenProjects.includes(s.projectName)).map((s) => s.projectName))].slice(0, 30),
    preview: (a) => {
      if (a.type === "agent") return a.project ? (resolveProject(a.project, store.all()) ? `Dự án: ${a.project}` : "Không tìm thấy dự án này") : undefined;
      if (a.type === "open") {
        if (!launcherIndex.ready()) { launcherIndex.resume(); void launcherIndex.refresh(); return "Sẽ tìm trên máy khi bạn xác nhận"; }
        const hit = findOnPc(a.query); return hit ? hit.path : "Không tìm thấy trên máy";
      }
      return undefined;
    },
  });
  registerChatIpc(chat, chatStore, (u) => void shell.openExternal(u));
  // M6: "Sẽ gửi: …" (cùng hàm ghép với lượt gửi thật) và quyền hạn thực sự của CLI trợ lý.
  h("chat:preview", (_e, convId: unknown, text: unknown, context: unknown) => chat.preview(typeof convId === "string" ? convId.slice(0, 200) : null, typeof text === "string" ? text.slice(0, 8000) : "", context));
  h("chat:safety", () => assistantMod.safety());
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
    try { const wav = await ttsMod.speak(text); return { ok: true, wav: new Uint8Array(wav) }; } catch (e) { return { ok: false, message: (e as Error).message }; }
  });
  const voicePrefs = () => ({ lang: ctx.settings.voiceLang, quality: ctx.settings.voiceQuality, gpu: ctx.settings.voiceGpu });
  h("voice:status", () => {
    const items = voiceMod.plan(ctx.settings.voiceQuality, ctx.settings.voiceGpu, ctx.settings.language);
    const mb = items.reduce((a, i) => a + Number(/([\d.]+)\s*MB/.exec(i.size)?.[1] ?? 0), 0);
    const total = mb >= 1000 ? `≈ ${(mb / 1000).toFixed(1)} GB` : `≈ ${Math.round(mb)} MB`;
    return { ...voiceMod.status(), active: voiceMod.active(voicePrefs()), info: { items, dir: VOICE_DIR, total } };
  });
  h("voice:install", () => voiceMod.install(ctx.settings.voiceQuality, ctx.settings.voiceGpu));
  // Mic đã chọn (theo tên thiết bị — mã thiết bị của Chromium có thể đổi) và có bật lọc ồn của trình duyệt không.
  h("voice:prefs", () => ({ mic: ctx.settings.voiceMic, noise: ctx.settings.voiceNoise }));
  h("voice:uninstall", () => voiceMod.uninstall());
  // Bấm mic: nạp mô hình whisper sẵn trong lúc bạn nói (xem modules/voice.ts).
  h("voice:warm", () => { voiceMod.warm(voicePrefs()); return true; });
  // Mở trò chuyện / bấm mic lần đầu: tự tải phần còn thiếu ở nền, không bắt vào Cài đặt bấm "Tải về".
  h("voice:ensure", () => { ensureVoice(); return true; });
  h("voice:transcribe", async (_e, wav: ArrayBuffer) => {
    try { const r = await voiceMod.transcribe(Buffer.from(wav), voicePrefs()); return { ok: true, ...r }; }
    catch (e) { return { ok: false, message: (e as Error).message }; }
  });
}
