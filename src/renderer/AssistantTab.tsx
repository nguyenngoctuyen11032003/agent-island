import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { describeAction, visibleText } from "../core/actions";
import type { ChatAction, ChatMessage, Conversation, ConversationSummary } from "../core/chat-types";
import { plainForSpeech, SentenceChunker } from "../core/speech";
import type { Snapshot } from "../core/types";
import { useT } from "./i18n";
import { AppLogo, Icon } from "./icons";
import { useKeyboardGrab } from "./keyboard";
import { isWide, onLiveRequest, onWide, pinIsland, setWide } from "./liveBus";
import { voiceDecision } from "../core/voice-intent";
import { Markdown } from "./Markdown";
import { Speaker } from "./speaker";
import { useBargeIn } from "./useBargeIn";
import { useVoice } from "./voiceClient";
import { Wave } from "./Wave";

interface VoiceStatus { ready: boolean; installing: boolean; progress?: { step: string; pct: number }; error?: string; info?: { items: Array<{ name: string; size: string; from: string }> } }
type Lang = "vi" | "en";

const S = {
  vi: {
    newChat: "Cuộc trò chuyện mới", expand: "Mở rộng khung", shrink: "Thu nhỏ khung", history: "Lịch sử trò chuyện", back: "Quay lại", search: "Tìm cuộc trò chuyện…", noChats: "Chưa có cuộc trò chuyện nào.",
    del: "Xóa", delSure: "Bấm lại để xóa", clearAll: "Xóa tất cả", clearSure: "Bấm lại để xóa hết",
    greet: "Mình giúp gì cho bạn?", greetSub: "Hỏi, trao đổi, hoặc nhờ làm việc: nhắc việc, hẹn giờ, ghi chú, mở ứng dụng, giao việc cho Claude/Codex.",
    sugg: ["Các agent của tôi đang làm gì?", "Nhắc tôi uống nước sau 30 phút", "Ghi chú: mai họp lúc 9h"],
    ph: "Hỏi trợ lý…", listeningPh: "Đang nghe…", send: "Gửi", stop: "Dừng", dictate: "Nói để nhập chữ", live: "Nói chuyện trực tiếp với AI",
    copy: "Sao chép", copied: "Đã chép", proposed: "Đề xuất", confirm: "Xác nhận", skip: "Bỏ qua", done: "Đã thực hiện", dismissed: "Đã bỏ qua", failed: "Không thực hiện được",
    listening: "Đang nghe…", transcribing: "Đang chép lời…", thinking: "Đang suy nghĩ…", speaking: "Đang nói… cứ nói để chen ngang", speakingTap: "Đang nói… chạm để ngắt", waiting: "Chạm để nói",
    end: "Kết thúc", barge: "Nói chen ngang", idleStop: "Đã tắt nói trực tiếp vì lâu không nghe thấy gì.",
    noTts: "Chưa có giọng đọc tiếng Việt: trợ lý đang trả lời bằng chữ.", getVoice: "Tải giọng (offline)", voiceDone: "Xong rồi.", voiceSkipped: "Đã bỏ qua.", tapAgent: "Việc giao cho agent cần bạn bấm Xác nhận.", sayConfirm: "Nói “đồng ý” hoặc “thôi”, hoặc bấm:", pendingAct: "Có đề xuất cần bạn xác nhận bên dưới.",
    voiceNotReady: "Cần cài nhận dạng giọng nói (chạy trên máy, không gửi âm thanh đi).", install: "Tải và cài", installing: "Đang cài",
    micDenied: "Không mở được micro.", noSpeech: "Không nghe thấy giọng nói.", noCli: "Chưa thấy Claude CLI. Cài Claude Code hoặc chuyển sang API key trong Cài đặt.", noKey: "Chưa có API key. Nhập trong Cài đặt › Trợ lý.",
    msgs: "tin",
  },
  en: {
    newChat: "New chat", expand: "Expand", shrink: "Shrink", history: "Chat history", back: "Back", search: "Search chats…", noChats: "No conversations yet.",
    del: "Delete", delSure: "Click again to delete", clearAll: "Delete all", clearSure: "Click again to delete all",
    greet: "How can I help?", greetSub: "Ask, talk it through, or have me do things: reminders, timers, notes, open apps, hand tasks to Claude/Codex.",
    sugg: ["What are my agents doing?", "Remind me to drink water in 30 minutes", "Note: meeting tomorrow at 9"],
    ph: "Ask the assistant…", listeningPh: "Listening…", send: "Send", stop: "Stop", dictate: "Dictate", live: "Talk live with AI",
    copy: "Copy", copied: "Copied", proposed: "Proposed", confirm: "Confirm", skip: "Skip", done: "Done", dismissed: "Skipped", failed: "Could not run",
    listening: "Listening…", transcribing: "Transcribing…", thinking: "Thinking…", speaking: "Speaking… just talk to interrupt", speakingTap: "Speaking… tap to interrupt", waiting: "Tap to talk",
    end: "End", barge: "Allow interrupting", idleStop: "Live mode stopped after a long silence.",
    noTts: "No voice installed for this language: replies appear as text.", getVoice: "Get a voice", voiceDone: "Done.", voiceSkipped: "Skipped.", tapAgent: "Agent tasks need a tap on Confirm.", sayConfirm: "Say “yes” or “no”, or tap:", pendingAct: "A proposal below needs your confirmation.",
    voiceNotReady: "Speech recognition must be installed (runs locally; audio never leaves your PC).", install: "Download & install", installing: "Installing",
    micDenied: "Could not open the microphone.", noSpeech: "No speech heard.", noCli: "Claude CLI not found. Install Claude Code or switch to an API key in Settings.", noKey: "No API key yet. Add one in Settings › Assistant.",
    msgs: "msgs",
  },
};

const ago = (ts: number, lang: Lang) => {
  const m = Math.round((Date.now() - ts) / 60000);
  if (m < 1) return lang === "vi" ? "vừa xong" : "just now";
  if (m < 60) return `${m} ${lang === "vi" ? "phút" : "min"}`;
  if (m < 1440) return `${Math.round(m / 60)} ${lang === "vi" ? "giờ" : "h"}`;
  return `${Math.round(m / 1440)} ${lang === "vi" ? "ngày" : "d"}`;
};

let handledListen = 0;

export function AssistantTab({ snap, focusSignal, autoListen, setToast }: { snap: Snapshot; focusSignal: number; autoListen: number; setToast(m: string): void }) {
  useT(); // giữ đồng bộ ngôn ngữ với island
  const lang: Lang = snap.settings.language === "en" ? "en" : "vi";
  const t = S[lang];
  const provider = snap.settings.assistantProvider;
  const settings = snap.settings as Snapshot["settings"] & { bargeIn?: boolean; voiceLang?: Lang; speak?: boolean };

  const [view, setView] = useState<"chat" | "history">("chat");
  const [list, setList] = useState<ConversationSummary[]>([]);
  const [filter, setFilter] = useState("");
  const [convId, setConvId] = useState<string | null>(null);
  const [msgs, setMsgs] = useState<ChatMessage[]>([]);
  const [busy, setBusy] = useState(false);
  const [text, setText] = useState("");
  const [arm, setArm] = useState<string | null>(null);
  const [voice, setVoice] = useState<VoiceStatus | null>(null);
  const [cli, setCli] = useState<{ found: boolean } | null>(null);
  // Nói trực tiếp
  const [live, setLive] = useState(false);
  const [speaking, setSpeaking] = useState(false);
  const [caption, setCaption] = useState({ you: "", ai: "" });
  // Nói chen ngang: bật/tắt trong Cài đặt → Giọng nói (không để nút ở màn nói trực tiếp cho gọn).
  const barge = settings.bargeIn !== false;
  const [dictating, setDictating] = useState(false);
  const [wide, setWideState] = useState(isWide);
  useEffect(() => onWide(setWideState), []);
  // Đổi cỡ mượt: mờ nội dung trong lúc khung co/giãn (tránh chữ nhảy dòng liên tục theo từng khung hình), rồi hiện lại.
  const [morph, setMorph] = useState(false);
  const toggleWide = () => {
    if (morph) return;
    if (!wide) pinIsland();
    setMorph(true);
    setTimeout(() => setWide(!wide), 90);
    setTimeout(() => { setMorph(false); const el = threadRef.current; if (el && stick.current) el.scrollTop = el.scrollHeight; }, 420);
  };

  const inputRef = useRef<HTMLTextAreaElement>(null);
  const searchRef = useRef<HTMLInputElement>(null);
  const threadRef = useRef<HTMLDivElement>(null);
  const grab = useKeyboardGrab(inputRef);
  const grabSearch = useKeyboardGrab(searchRef);
  const convRef = useRef<string | null>(null);
  const busyRef = useRef(false);
  const liveRef = useRef(false);
  const speakRef = useRef(false); // câu trả lời hiện tại có đọc to không
  const micMode = useRef<"dictate" | "oneshot" | "live" | null>(null);
  const noSpeech = useRef(0);
  Speaker.piperReady = !!snap.settings.ttsReady;
  const speaker = useRef(new Speaker(settings.voiceLang === "en" ? "en" : "vi"));
  const chunker = useRef(new SentenceChunker());
  const spokenLen = useRef(0);
  const raw = useRef("");
  const stick = useRef(true);
  const frame = useRef(0);
  const msgsRef = useRef<ChatMessage[]>([]);
  convRef.current = convId; busyRef.current = busy; liveRef.current = live; msgsRef.current = msgs;

  const refresh = useCallback(async () => setList(await window.island.invoke<ConversationSummary[]>("chat:list")), []);

  /* ---- khởi tạo: mở lại cuộc trò chuyện gần nhất (trong 6 giờ) để nói tiếp ---- */
  useEffect(() => {
    void (async () => {
      const l = await window.island.invoke<ConversationSummary[]>("chat:list");
      setList(l);
      if (!convRef.current && l[0] && Date.now() - l[0].updatedAt < 6 * 3600_000) {
        const c = await window.island.invoke<Conversation | null>("chat:get", l[0].id);
        if (c && !convRef.current) { setConvId(c.id); convRef.current = c.id; setMsgs(c.messages); }
      }
    })();
    // Tab được dựng lại khi trợ lý vẫn đang trả lời: mở đúng cuộc đó và hiện trạng thái đang bận.
    void window.island.invoke<{ busy: boolean; convId: string | null }>("chat:status").then(async (st) => {
      if (!st.busy || !st.convId) return;
      const c = await window.island.invoke<Conversation | null>("chat:get", st.convId);
      if (c) { setConvId(c.id); convRef.current = c.id; setMsgs(c.messages); setBusy(true); busyRef.current = true; }
    });
    void window.island.invoke<VoiceStatus>("voice:status").then(setVoice);
    return window.island.onVoice((ev) => { if (ev.type === "voice") setVoice((v) => ({ ...(v ?? { ready: false, installing: false }), ...ev.status })); });
  }, []);
  useEffect(() => { if (provider === "cli") void window.island.invoke<{ found: boolean }>("assistant:cli-status").then(setCli); }, [provider]);
  useEffect(() => { if (focusSignal && !liveRef.current) setTimeout(() => inputRef.current?.focus(), 120); }, [focusSignal]);
  useEffect(() => onLiveRequest(() => { setView("chat"); setLive(true); }), []);
  // Tab bị đóng (island thu lại / chuyển tab): ngừng đọc ngay, không để giọng nói chạy "ma".
  useEffect(() => () => speaker.current.cancel(), []);

  /* ---- đọc to từng câu ---- */
  const say = useCallback((chunks: string[]) => {
    const sp = speaker.current;
    if (!sp.available()) return;
    for (const c of chunks) { sp.say(c); setSpeaking(true); sp.whenIdle(() => setSpeaking(false)); }
  }, []);
  const hush = useCallback(() => { speaker.current.cancel(); setSpeaking(false); }, []);

  /* ---- sự kiện từ main ---- */
  useEffect(() => window.island.onChat((ev) => {
    if (ev.type === "start") {
      void refresh();
      if (ev.convId !== convRef.current) { setConvId(ev.convId); convRef.current = ev.convId; setMsgs([]); }
      setMsgs((m) => [...m.filter((x) => x.id !== ev.userMsg.id && x.id !== ev.assistantMsg.id), ev.userMsg, ev.assistantMsg]);
      setBusy(true); busyRef.current = true;
      raw.current = ""; spokenLen.current = 0; chunker.current = new SentenceChunker();
      if (liveRef.current) setCaption({ you: ev.userMsg.content, ai: "" });
      return;
    }
    if (ev.convId !== convRef.current) { if (ev.type === "done" || ev.type === "error") { setBusy(false); busyRef.current = false; void refresh(); } return; }
    if (ev.type === "delta") {
      raw.current += ev.text;
      // Gộp các đoạn chữ về một lần vẽ mỗi khung hình (API gửi hàng chục đoạn/giây).
      if (!frame.current) {
        const msgId = ev.msgId;
        frame.current = requestAnimationFrame(() => { frame.current = 0; setMsgs((m) => m.map((x) => (x.id === msgId ? { ...x, content: raw.current } : x))); });
      }
      if (speakRef.current) {
        const vis = visibleText(raw.current);
        say(chunker.current.push(vis.slice(spokenLen.current))); spokenLen.current = vis.length;
        if (liveRef.current) setCaption((c) => ({ ...c, ai: plainForSpeech(vis) }));
      }
    } else if (ev.type === "done") {
      if (frame.current) { cancelAnimationFrame(frame.current); frame.current = 0; }
      setMsgs((m) => m.map((x) => (x.id === ev.msgId ? { ...x, content: ev.text, actions: ev.actions?.length ? ev.actions : undefined } : x)));
      if (speakRef.current && !ev.stopped) {
        const vis = visibleText(ev.text);
        say(chunker.current.push(vis.slice(spokenLen.current))); say(chunker.current.flush());
        if (liveRef.current) setCaption((c) => ({ ...c, ai: plainForSpeech(vis) }));
      }
      setBusy(false); busyRef.current = false; void refresh();
    } else if (ev.type === "error") {
      if (frame.current) { cancelAnimationFrame(frame.current); frame.current = 0; }
      setMsgs((m) => m.map((x) => (x.id === ev.msgId ? { ...x, content: ev.message, error: true } : x)));
      setBusy(false); busyRef.current = false; void refresh();
      if (liveRef.current) { setLive(false); setToast(ev.message); }
    } else if (ev.type === "action") {
      setMsgs((m) => m.map((x) => (x.id === ev.msgId && x.actions ? { ...x, actions: x.actions.map((a, i) => (i === ev.index ? { ...a, state: ev.state, note: ev.note } : a)) } : x)));
    }
  }), [refresh, say, setToast]);

  /* ---- cuộn: chỉ tự cuộn khi đang ở cuối ---- */
  useEffect(() => { const el = threadRef.current; if (el && stick.current) el.scrollTop = el.scrollHeight; }, [msgs, view]);
  const onScroll = () => {
    const el = threadRef.current; if (!el) return;
    stick.current = el.scrollHeight - el.scrollTop - el.clientHeight < 60;
    // Tiêu đề (= câu hỏi đầu) chỉ hiện khi câu hỏi đó đã cuộn khuất, tránh lặp hai lần cùng lúc.
    el.parentElement?.classList.toggle("ai-scrolled", el.scrollTop > 48);
  };

  /* ---- gửi ---- */
  const send = useCallback(async (q: string, mode: "text" | "voice") => {
    q = q.trim();
    if (!q || busyRef.current) return;
    stick.current = true;
    speakRef.current = mode === "voice" || !!settings.speak;
    const r = await window.island.invoke<{ ok: boolean; message?: string }>("chat:send", convRef.current, q, mode);
    if (!r.ok) setToast(r.message ?? "Error");
  }, [settings.speak, setToast]);
  const submit = () => { const q = text; if (!q.trim() || busy) return; setText(""); void send(q, "text"); };

  /* ---- micro: nhập chữ / hỏi một câu (phím tắt nói) / nói trực tiếp ---- */
  const mic = useVoice(useCallback((s: string) => {
    const mode = micMode.current;
    micMode.current = null;
    if (mode === "dictate") { setDictating(false); setText((x) => (x ? x.trimEnd() + " " : "") + s); setTimeout(() => inputRef.current?.focus(), 50); return; }
    noSpeech.current = 0;
    // Đang có đề xuất chờ: "đồng ý" / "thôi" trả lời luôn bằng giọng nói (giao việc cho agent vẫn phải bấm).
    const last = msgsRef.current.at(-1);
    const pending = (last?.actions ?? []).map((a, i) => ({ a, i })).filter((x) => x.a.state === "pending");
    const d = pending.length && convRef.current ? voiceDecision(s) : null;
    if (d && last && convRef.current) {
      const id = convRef.current;
      const doable = pending.filter((x) => d === "dismiss" || x.a.action.type !== "agent");
      for (const x of doable) void window.island.invoke("chat:action", id, last.id, x.i, d);
      const left = pending.length - doable.length;
      const reply = d === "dismiss" ? t.voiceSkipped : left ? `${t.voiceDone} ${t.tapAgent}` : t.voiceDone;
      setCaption({ you: s, ai: reply });
      if (mode === "live" || mode === "oneshot") say([reply]);
      return;
    }
    void send(s, "voice");
  }, [send, say, t.voiceDone, t.voiceSkipped, t.tapAgent]), useCallback((m: string) => {
    const mode = micMode.current;
    micMode.current = null;
    if (mode !== "live") { setDictating(false); setToast(m); return; }
    if (m === t.micDenied) { setLive(false); setToast(m); return; }
    if (++noSpeech.current >= 3) { noSpeech.current = 0; setLive(false); setToast(t.idleStop); }
  }, [setToast, t.micDenied, t.idleStop]));
  const listen = useCallback((mode: "dictate" | "oneshot" | "live") => {
    if (!voice?.ready) return false;
    micMode.current = mode;
    void mic.start({ micDenied: t.micDenied, noSpeech: t.noSpeech });
    return true;
  }, [voice?.ready, mic, t.micDenied, t.noSpeech]);

  // Phím tắt "nói": nghe một câu rồi gửi (và đọc câu trả lời).
  useEffect(() => {
    if (!autoListen || autoListen <= handledListen || !voice || busy) return;
    handledListen = autoListen;
    if (voice.ready) listen("oneshot"); else { pinIsland(); setLive(true); } // chưa cài nhận dạng: hiện hướng dẫn cài
  }, [autoListen, voice?.ready]); // eslint-disable-line react-hooks/exhaustive-deps

  // Vòng nói trực tiếp: nghe → trả lời + đọc → nghe tiếp. Không mở mic khi trợ lý đang nói (trừ bộ nghe chen ngang).
  useEffect(() => {
    if (!live || !voice?.ready || busy || speaking || mic.state !== "idle") return;
    const id = setTimeout(() => { if (liveRef.current && !busyRef.current) listen("live"); }, 250);
    return () => clearTimeout(id);
  }, [live, voice?.ready, busy, speaking, mic.state]); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => {
    if (live) { setView("chat"); pinIsland(); return; }
    if (micMode.current === "live") { micMode.current = null; mic.cancel(); }
    hush(); noSpeech.current = 0; setCaption({ you: "", ai: "" });
  }, [live]); // eslint-disable-line react-hooks/exhaustive-deps

  const phase = mic.state === "listening" ? "listening" : mic.state === "transcribing" ? "transcribing" : busy ? "thinking" : speaking ? "speaking" : "waiting";
  // Chỉ khi trợ lý đang thực sự nói: lúc "đang nghĩ" mà huỷ vì tiếng ồn thì mất cả câu hỏi (CLI nghĩ 6–18 s).
  useBargeIn(live && barge && speaking, () => { if (busyRef.current) void window.island.invoke("chat:stop"); hush(); });
  const orbTap = () => {
    if (phase === "listening") mic.stop();
    else if (phase === "speaking") hush();
    else if (phase === "thinking") void window.island.invoke("chat:stop");
    else listen("live");
  };
  const toggleDictate = () => {
    if (dictating) { mic.stop(); return; }
    if (!voice?.ready) { setLive(true); return; } // hiện hướng dẫn cài
    if (mic.state !== "idle") return;
    if (listen("dictate")) setDictating(true);
  };

  /* ---- phiên trò chuyện ---- */
  const openConv = async (id: string) => {
    const c = await window.island.invoke<Conversation | null>("chat:get", id);
    if (!c) return;
    hush();
    setConvId(c.id); convRef.current = c.id; setMsgs(c.messages); stick.current = true; setView("chat");
  };
  const newChat = () => {
    if (busyRef.current) void window.island.invoke("chat:stop");
    hush(); setConvId(null); convRef.current = null; setMsgs([]); setView("chat"); setText("");
    setTimeout(() => inputRef.current?.focus(), 60);
  };
  const del = async (id: string) => {
    if (arm !== id) { setArm(id); setTimeout(() => setArm((x) => (x === id ? null : x)), 3000); return; }
    setArm(null);
    setList(await window.island.invoke<ConversationSummary[]>("chat:delete", id));
    if (convRef.current === id) { setConvId(null); convRef.current = null; setMsgs([]); }
  };
  const delAll = async () => {
    if (arm !== "*") { setArm("*"); setTimeout(() => setArm((x) => (x === "*" ? null : x)), 3000); return; }
    setArm(null);
    for (const c of list) await window.island.invoke("chat:delete", c.id);
    setList([]); setConvId(null); convRef.current = null; setMsgs([]); setView("chat");
  };
  const decide = (m: ChatMessage, i: number, d: "confirm" | "dismiss") => {
    if (!convId) return;
    void window.island.invoke<{ ok: boolean; message?: string }>("chat:action", convId, m.id, i, d).then((r) => { if (!r.ok && r.message) setToast(r.message); });
  };

  const shown = useMemo(() => { const f = filter.trim().toLowerCase(); return f ? list.filter((c) => `${c.title} ${c.preview}`.toLowerCase().includes(f)) : list; }, [list, filter]);
  const title = convId ? list.find((c) => c.id === convId)?.title ?? msgs[0]?.content.slice(0, 60) ?? t.newChat : t.newChat;
  const stateLabel = (a: ChatAction) => (a.state === "done" ? `✓ ${a.note || t.done}` : a.state === "dismissed" ? t.dismissed : `! ${a.note || t.failed}`);
  const pendingAct = msgs.at(-1)?.actions?.some((a) => a.state === "pending");

  return (
    <div className={`assistant ai ${morph ? "morph" : ""}`}>
      <div className="ai-head">
        {view === "history"
          ? <button className="ai-ib" onClick={() => setView("chat")} title={t.back} aria-label={t.back}><Icon name="back" size={16} /></button>
          : <button className="ai-ib" onClick={() => { setView("history"); void refresh(); }} title={t.history} aria-label={t.history}><Icon name="history" size={16} /></button>}
        <div className={`ai-title ${view === "history" ? "show" : ""}`} title={view === "history" ? t.history : title}>{view === "history" ? t.history : title}</div>
        <button className="ai-ib" onClick={toggleWide} title={wide ? t.shrink : t.expand} aria-label={wide ? t.shrink : t.expand} aria-pressed={wide}><Icon name={wide ? "shrink" : "expand"} size={15} /></button>
        <button className="ai-ib" onClick={newChat} title={t.newChat} aria-label={t.newChat}><Icon name="compose" size={16} /></button>
      </div>

      {provider === "cli" && cli && !cli.found && <div className="banner warn">{t.noCli}</div>}
      {provider === "api" && !snap.settings.hasApiKey && <div className="banner warn">{t.noKey}</div>}

      {view === "history" ? (
        <div className="ai-hist">
          <input ref={searchRef} className="input ai-search" placeholder={t.search} value={filter} onPointerDown={grabSearch} onChange={(e) => setFilter(e.target.value)} />
          <div className="ai-hlist">
            {shown.length === 0 && <div className="ai-muted">{t.noChats}</div>}
            {shown.map((c) => (
              <div key={c.id} className={`ai-hitem ${c.id === convId ? "on" : ""}`}>
                <button className="ai-hmain" onClick={() => void openConv(c.id)}>
                  <span className="ai-ht">{c.title}</span>
                  <span className="ai-hs">{ago(c.updatedAt, lang)} · {c.count} {t.msgs}</span>
                </button>
                <button className={`ai-ib sm ${arm === c.id ? "arm" : ""}`} onClick={() => void del(c.id)} title={arm === c.id ? t.delSure : t.del} aria-label={t.del}><Icon name="trash" size={14} /></button>
              </div>
            ))}
          </div>
          {list.length > 1 && <button className={`link ai-clear ${arm === "*" ? "arm" : ""}`} onClick={() => void delAll()}>{arm === "*" ? t.clearSure : t.clearAll}</button>}
        </div>
      ) : live ? (
        <div className="ai-live">
          {voice && !voice.ready ? (
            <div className="ai-setup">
              <div className="sub wrap">{t.voiceNotReady}</div>
              {voice.info && <ul className="src-list">{voice.info.items.map((i) => <li key={i.name}><b>{i.name}</b> · {i.size}</li>)}</ul>}
              {voice.installing
                ? <div><div className="m-bar"><i style={{ width: `${voice.progress?.pct ?? 0}%` }} /></div><div className="sub">{t.installing}: {voice.progress?.step} {voice.progress?.pct ?? 0}%</div></div>
                : <button className="btn primary small" onClick={() => void window.island.invoke("voice:install")}><Icon name="download" size={14} /> {t.install}</button>}
              {voice.error && <div className="banner warn">{voice.error}</div>}
            </div>
          ) : (
            <>
              <button className={`ai-orb ${phase}`} style={{ ["--lv" as string]: String(1 + mic.level * 0.5) }} onClick={orbTap} aria-label={phase}><span /><span /><span /></button>
              <div className="ai-state" aria-live="polite">{phase === "listening" ? t.listening : phase === "transcribing" ? t.transcribing : phase === "thinking" ? t.thinking : phase === "speaking" ? (barge ? t.speaking : t.speakingTap) : t.waiting}</div>
              <div className="ai-cap sens">
                {caption.you && <div className="ai-you">{caption.you}</div>}
                {caption.ai && <div className="ai-said">{caption.ai}</div>}
              </div>
              {!speaker.current.available() && <div className="ai-warn">{t.noTts} <button className="link" onClick={() => void window.island.invoke("app:settings", "#voice")}>{t.getVoice}</button></div>}
              {pendingAct && msgs.at(-1) && (
                <div className="ai-live-acts">
                  <div className="sub">{t.sayConfirm}</div>
                  {msgs.at(-1)!.actions!.map((a, j) => a.state === "pending" && (
                    <div key={j} className="action-card pending">
                      <div className="act-text">{describeAction(a.action, lang)}</div>
                      {a.preview && <div className="sub wrap">{a.preview}</div>}
                      <div className="actions"><button className="btn primary small" onClick={() => decide(msgs.at(-1)!, j, "confirm")}>{t.confirm}</button><button className="btn small" onClick={() => decide(msgs.at(-1)!, j, "dismiss")}>{t.skip}</button></div>
                    </div>
                  ))}
                </div>
              )}
            </>
          )}
          <div className="ai-live-foot">
            <button className="btn small ai-end" onClick={() => setLive(false)}>{t.end}</button>
          </div>
        </div>
      ) : (
        <div className={`ai-thread ${msgs.length ? "filled" : ""}`} ref={threadRef} onScroll={onScroll}>
          {msgs.length === 0 ? (
            <div className="ai-hello">
              <AppLogo size={44} />
              <div className="ai-greet">{t.greet}</div>
              <div className="sub wrap">{t.greetSub}</div>
              <div className="ai-chips">{t.sugg.map((s) => <button key={s} onClick={() => void send(s, "text")}>{s}</button>)}</div>
            </div>
          ) : msgs.map((m, i) => {
            const body = m.role === "assistant" ? visibleText(m.content) : m.content;
            const last = i === msgs.length - 1;
            return (
              <div key={m.id} className={`bubble ${m.role} ${m.error ? "err" : ""} sens`}>
                {m.role === "user" ? body
                  : body ? (m.error ? body : <Markdown text={body} copyLabel={t.copy} copiedLabel={t.copied} />)
                    : busy && last ? <span className="dots"><i /><i /><i /></span> : null}
                {m.role === "assistant" && body && !m.error && !(busy && last) && <button className="link copy" onClick={() => void navigator.clipboard.writeText(body)}>{t.copy}</button>}
                {m.actions?.map((a, j) => (
                  <div key={j} className={`action-card ${a.state}`}>
                    <div className="sub">{t.proposed}</div>
                    <div className="act-text">{describeAction(a.action, lang)}</div>
                    {a.preview && <div className="sub wrap">{a.preview}</div>}
                    {a.state === "pending"
                      ? <div className="actions"><button className="btn primary small" onClick={() => decide(m, j, "confirm")}>{t.confirm}</button><button className="btn small" onClick={() => decide(m, j, "dismiss")}>{t.skip}</button></div>
                      : <div className="sub">{stateLabel(a)}</div>}
                  </div>
                ))}
              </div>
            );
          })}
        </div>
      )}

      {view === "chat" && !live && (
        <div className={`ai-compose ${busy ? "busy" : ""} ${dictating ? "rec" : ""}`}>
          <textarea ref={inputRef} className="ai-input" rows={1} value={text} placeholder={dictating ? t.listeningPh : t.ph} onPointerDown={grab} aria-label={t.ph}
            onChange={(e) => { setText(e.target.value); e.target.style.height = "auto"; e.target.style.height = Math.min(e.target.scrollHeight, 96) + "px"; }}
            onKeyDown={(e) => { if (e.key === "Enter" && !e.shiftKey && !e.nativeEvent.isComposing) { e.preventDefault(); submit(); (e.target as HTMLTextAreaElement).style.height = "auto"; } }} />
          <div className="ai-tools">
            <button className={`ai-tool ${dictating ? "on" : ""}`} onClick={toggleDictate} title={t.dictate} aria-label={t.dictate} aria-pressed={dictating} style={{ ["--lvl" as string]: mic.level }}>
              {dictating && mic.state === "listening" ? <Wave active bars={4} size={16} /> : dictating && mic.state === "transcribing" ? <span className="dots"><i /><i /><i /></span> : <Icon name="mic" size={18} />}
            </button>
            <button className="ai-tool live" onClick={() => setLive(true)} title={t.live} aria-label={t.live}><Icon name="live" size={19} /></button>
            {busy
              ? <button className="ai-send stop" onClick={() => void window.island.invoke("chat:stop")} aria-label={t.stop} title={t.stop}><Icon name="stop" size={13} /></button>
              : <button className="ai-send" onClick={submit} disabled={!text.trim()} aria-label={t.send} title={t.send}><Icon name="send" size={15} /></button>}
          </div>
        </div>
      )}
    </div>
  );
}
