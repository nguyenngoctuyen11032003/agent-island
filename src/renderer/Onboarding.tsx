import { useEffect, useState } from "react";
import { Icon, AppLogo } from "./icons";
import { ThemePicker } from "./ThemePicker";
import { Wave } from "./Wave";
import { api } from "./ipc-ns";
import { VIP_SUGGESTIONS } from "../core/notif-rules";
import { prettyAccelerator } from "../core/hotkey";
import { Progress } from "./settings-ui";

interface D { settings: { language: "vi" | "en"; theme: string; modules: Record<string, boolean>; assistantProvider: "cli" | "api"; hotkey: string; assistantHotkey: string; voiceHotkey: string; features?: Record<string, Record<string, unknown> | undefined> }; hooks: { installed: boolean; error?: string } }
interface VoiceSt { ready: boolean; installing: boolean; progress?: { step: string; pct: number }; error?: string; info?: { items: Array<{ name: string; size: string; from: string }>; total?: string } }

const FEATURES: Array<{ id: string; icon: string; vi: [string, string, string]; en: [string, string, string] }> = [
  { id: "agents", icon: "agent", vi: ["Agent Claude", "Thấy Claude Code đang chạy, chờ bạn hay đã xong; duyệt quyền ngay từ island.", "Cần cài hook ở bước sau. Chỉ đọc trạng thái, không gửi đi đâu."], en: ["Claude agents", "See Claude Code running, waiting or done; approve permissions from the island.", "Needs the hook (next steps). Reads status only, sends nothing."] },
  { id: "media", icon: "music", vi: ["Nhạc & video", "Thẻ nhạc với nút tua/phát; chỉ hiện khi bạn đang nghe hoặc xem.", "Đọc tên bài đang phát của Windows. Không cần quyền đặc biệt."], en: ["Music & video", "A now-playing card with controls; only shows when something plays.", "Reads Windows' now-playing info. No special permission."] },
  { id: "calls", icon: "phone", vi: ["Cuộc gọi & họp", "Biết khi mic/camera đang được dùng và tự bật Không làm phiền.", "Chỉ đọc trạng thái mic/camera của Windows, không nghe/không ghi."], en: ["Calls & meetings", "Knows when mic/camera is in use and turns on Do Not Disturb.", "Only reads Windows' mic/camera in-use state; never listens or records."] },
  { id: "pomodoro", icon: "timer", vi: ["Tập trung & hẹn giờ", "Pomodoro, hẹn giờ; tập trung sẽ tắt thông báo.", "Không cần quyền."], en: ["Focus & timers", "Pomodoro and timers; focus silences notifications.", "No permissions."] },
  { id: "system", icon: "system", vi: ["Hiệu năng máy", "CPU, RAM, pin; cảnh báo khi máy quá tải.", "Đọc số liệu hệ thống. Không cần quyền quản trị."], en: ["System health", "CPU, RAM, battery; alerts when the PC is overloaded.", "Reads system stats. No admin rights."] },
  { id: "notes", icon: "note", vi: ["Ghi chú nhanh", "Gõ hoặc nói, lưu thành file Markdown.", "Ghi file vào thư mục ghi chú của bạn."], en: ["Quick notes", "Type or speak; saved as Markdown files.", "Writes files to your notes folder."] },
  { id: "assistant", icon: "sparkle", vi: ["Trợ lý Claude + giọng nói", "Hỏi đáp, đặt lịch nhắc / lịch kiểm tra thông tin bằng chat hoặc giọng nói.", "Qua Claude CLI bạn đã đăng nhập. Chỉ gửi khi bạn hỏi; mic chỉ mở khi bạn bấm."], en: ["Claude assistant + voice", "Q&A and reminders / scheduled checks by chat or voice.", "Through your signed-in Claude CLI. Sent only when you ask; mic opens only when you tap."] },
];

export function Onboarding({ d, reload, done }: { d: D; reload(): void; done(): void }) {
  const [step, setStep] = useState(0);
  const s = d.settings;
  const vi = s.language === "vi";
  const [msg, setMsg] = useState("");
  const [saveErr, setSaveErr] = useState("");
  const [hookBusy, setHookBusy] = useState(false);
  const [finishing, setFinishing] = useState(false);
  const set = async (patch: Record<string, unknown>) => {
    try { await window.island.invoke("settings:set", patch); setSaveErr(""); }
    catch (e) { setSaveErr(`${vi ? "Không lưu được:" : "Could not save:"} ${String((e as Error)?.message ?? e)}`); }
    reload();
  };
  const installHook = async () => {
    setHookBusy(true);
    try { const r = await window.island.invoke<{ ok: boolean; message: string }>("hooks:install", false); setMsg(r.message); }
    catch (e) { setMsg(String((e as Error)?.message ?? e)); }
    finally { setHookBusy(false); reload(); }
  };
  const finish = async () => { if (finishing) return; setFinishing(true); try { await done(); } finally { setFinishing(false); } };
  /** Phím tắt đã đặt (người dùng có thể để trống): không in ô phím rỗng. */
  const keyOf = (acc: string) => (acc ? <span className="kbd">{prettyAccelerator(acc)}</span> : null);
  const [cli, setCli] = useState<{ found: boolean; version?: string } | null>(null);
  const [voice, setVoice] = useState<VoiceSt | null>(null);
  useEffect(() => { void window.island.invoke<{ found: boolean; version?: string }>("assistant:cli-status").then(setCli); void window.island.invoke<VoiceSt>("voice:status").then(setVoice); return window.island.onVoice((ev) => { if (ev.type === "voice") setVoice((v) => ({ ...v, ...ev.status })); }); }, []);

  // Bước "Không bỏ lỡ tin": chép thông báo Windows (module Thông báo + đồng ý), tùy chọn chọn app ưu tiên.
  const nf = (s.features?.notifications ?? {}) as { mirrorWindows?: boolean; vipList?: string[] };
  const notifOn = s.modules.notifications === true && nf.mirrorWindows === true;
  const vipList = Array.isArray(nf.vipList) ? nf.vipList : [];
  const [access, setAccess] = useState<NotifAccessStatus | null>(null);
  useEffect(() => {
    if (!notifOn) { setAccess(null); return; }
    let live = true;
    const poll = () => void api("notif").access().then((a) => { if (live) setAccess(a.status); }, () => {});
    poll();
    const id = setInterval(poll, 2000);
    return () => { live = false; clearInterval(id); };
  }, [notifOn]);
  const setNotif = (on: boolean) => set(on
    ? { modules: { notifications: true }, features: { notifications: { mirrorConsent: true, mirrorWindows: true } } }
    : { modules: { notifications: false }, features: { notifications: { mirrorConsent: false, mirrorWindows: false } } });
  const toggleVip = (v: string) => set({ features: { notifications: { vipList: vipList.includes(v) ? vipList.filter((x) => x !== v) : [...vipList, v] } } });

  const N = 7;
  const steps = [
    // 0: chào
    <>
      <div className="hero"><span className="pillbig"><Icon name="agent" size={18} /><Wave bars={5} size={20} /></span></div>
      <h1>{vi ? "Chào mừng đến Agent Island" : "Welcome to Agent Island"}</h1>
      <p>{vi ? "Một “đảo” nhỏ ở mép trên màn hình, gom mọi thứ bạn đang làm: agent Claude, nhạc, cuộc gọi, hẹn giờ, trợ lý giọng nói. Chức năng nào chưa dùng thì không hiện; bạn dùng tới đâu nó tự hiện ra tới đó." : "A small “island” at the top of your screen that gathers what you are doing: Claude agents, music, calls, timers, a voice assistant. Anything you haven't used stays hidden and appears on its own once you do."}</p>
      <div className="lbl">{vi ? "Ngôn ngữ" : "Language"}</div>
      <div className="seg" role="group" aria-label={vi ? "Ngôn ngữ" : "Language"}><button className={s.language === "vi" ? "on" : ""} aria-pressed={s.language === "vi"} onClick={() => set({ language: "vi" })}>Tiếng Việt</button><button className={s.language === "en" ? "on" : ""} aria-pressed={s.language === "en"} onClick={() => set({ language: "en" })}>English</button></div>
    </>,
    // 1: tính năng
    <>
      <h1>{vi ? "Bạn muốn dùng gì?" : "What do you want to use?"}</h1>
      <p>{vi ? "Bật/tắt bất cứ lúc nào ở Cài đặt. Mỗi mục ghi rõ nó đọc gì." : "Toggle any time in Settings. Each item says exactly what it reads."}</p>
      <div className="feats">
      {FEATURES.map((f) => {
        const [name, what, perm] = f[s.language];
        const on = s.modules[f.id] !== false;
        return (
          <div className="feat" key={f.id}>
            <span className="ic">{f.id === "assistant" ? <AppLogo size={22} glow={false} /> : <Icon name={f.icon} size={18} />}</span>
            <div className="tx"><b>{name}</b><small>{what}</small><small className="muted">{perm}</small></div>
            <button className={`tg ${on ? "on" : ""}`} role="switch" aria-checked={on} aria-label={name} onClick={() => set({ modules: { ...s.modules, [f.id]: !on } })} />
          </div>
        );
      })}
      </div>
      <small>{vi ? "Lịch sử clipboard tắt mặc định (nhạy cảm); bật ở Cài đặt nếu cần." : "Clipboard history is off by default (sensitive); enable it in Settings if you want."}</small>
    </>,
    // 2: không bỏ lỡ tin (thông báo Windows) — bỏ qua được: không bật gì thì bấm Tiếp tục.
    <>
      <h1>{vi ? "Không bỏ lỡ tin nhắn công việc" : "Never miss a work message"}</h1>
      <p>{vi ? "Tin mới từ Teams, Outlook, Zalo, Slack, Messenger… hiện ngay trên island. Lúc tập trung hay đang họp, tin được giữ lại và island báo “Bạn có N tin” khi xong; tin từ người hoặc app bạn chọn là ưu tiên thì vẫn bung lên." : "New messages from Teams, Outlook, Zalo, Slack, Messenger… show up on the island. While you focus or are in a meeting they are held, and the island tells you “You got N messages” afterwards; priority people or apps still pop up."}</p>
      <div className="feats">
        <div className="feat">
          <span className="ic"><Icon name="bell" size={18} /></span>
          <div className="tx">
            <b>{vi ? "Chép thông báo Windows lên island" : "Mirror Windows notifications to the island"}</b>
            <small>{vi ? "Đọc tên app, tiêu đề và nội dung các thông báo MỚI trong trung tâm thông báo Windows. Chỉ giữ trong bộ nhớ (tối đa 50), không ghi đĩa, không ghi log, không gửi đi đâu." : "Reads the app name, title and text of NEW toasts in the Windows notification centre. Kept in memory only (max 50), never written to disk or logs, never sent anywhere."}</small>
            <small className="muted">{vi ? "Cần quyền “Cho phép ứng dụng truy cập thông báo” của Windows (Cài đặt › Quyền riêng tư › Thông báo). Windows không cho trả lời hay bấm nút thay app: bấm thông báo sẽ mở app. Tắt bất cứ lúc nào ở Cài đặt › Thông báo & tập trung." : "Needs Windows' “Let apps access your notifications” permission (Settings › Privacy › Notifications). Windows does not let other apps reply or press buttons: clicking a notification opens its app. Turn it off any time in Settings › Notifications & focus."}</small>
          </div>
          <button className={`tg ${notifOn ? "on" : ""}`} role="switch" aria-checked={notifOn} aria-label={vi ? "Chép thông báo Windows" : "Mirror Windows notifications"} onClick={() => void setNotif(!notifOn)} />
        </div>
      </div>
      {notifOn && access === "Denied" && (
        <div className="step-card">
          <p className="err" style={{ margin: 0 }}>{vi ? "Windows đang chặn quyền đọc thông báo." : "Windows is blocking notification access."}</p>
          <div className="row"><button onClick={() => void api("notif")["open-settings"]()}>{vi ? "Mở cài đặt Windows" : "Open Windows settings"}</button></div>
        </div>
      )}
      {notifOn && access === "Allowed" && <small className="ok">✓ {vi ? "Windows đã cho phép đọc thông báo." : "Windows allows notification access."}</small>}
      {notifOn && (
        <>
          <div className="lbl">{vi ? "Ưu tiên (tùy chọn): tin từ đây vẫn bung khi Không làm phiền" : "Priority (optional): these still pop up during Do Not Disturb"}</div>
          <div className="chips" role="group" aria-label={vi ? "Ưu tiên" : "Priority"}>{VIP_SUGGESTIONS.map((v) => <button key={v} className={vipList.includes(v) ? "on" : ""} aria-pressed={vipList.includes(v)} onClick={() => void toggleVip(v)}>{vipList.includes(v) && <Icon name="tick" size={12} />}{v}</button>)}</div>
          <small>{vi ? "Thêm tên người gửi ở Cài đặt › Thông báo & tập trung." : "Add sender names in Settings › Notifications & focus."}</small>
        </>
      )}
      <small>{vi ? "Không muốn? Bấm Tiếp tục để bỏ qua, bật sau ở Cài đặt." : "Not now? Press Continue to skip; you can turn it on later in Settings."}</small>
    </>,
    // 3: kết nối Claude Code
    <>
      <h1>{vi ? "Kết nối Claude Code" : "Connect Claude Code"}</h1>
      <p>{vi ? "Để thấy các phiên Claude Code, app thêm một hook nhỏ vào ~/.claude/settings.json. Có sao lưu, giữ nguyên hook của bạn, gỡ được bằng một nút." : "To see Claude Code sessions the app adds a small hook to ~/.claude/settings.json. It is backed up, keeps your own hooks, and can be removed with one click."}</p>
      <div className="step-card">
        <h3>{d.hooks.installed ? (vi ? "✓ Đã cài hook" : "✓ Hook installed") : (vi ? "Chưa cài hook" : "Hook not installed")}</h3>
        {d.hooks.error && <p className="err">{d.hooks.error}</p>}
        <div className="row"><button disabled={hookBusy} aria-busy={hookBusy || undefined} onClick={() => void installHook()}>{hookBusy ? (vi ? "Đang cài…" : "Installing…") : d.hooks.installed ? (vi ? "Cài lại / cập nhật" : "Reinstall") : (vi ? "Cài hook" : "Install hook")}</button></div>
        {msg && <small className="wz-msg" role="status">{msg}</small>}
        <small>{vi ? "Phiên Claude đang mở cần khởi động lại để nhận hook." : "Open Claude sessions must be restarted to pick up the hook."}</small>
      </div>
      <div className="step-card">
        <h3>{vi ? "Trợ lý: kết nối bằng CLI" : "Assistant: CLI connection"}</h3>
        <p style={{ margin: 0 }}>{cli === null ? <span className="muted" role="status">{vi ? "Đang kiểm tra…" : "Checking…"}</span> : cli.found ? <span className="ok">✓ {vi ? "Đã thấy Claude CLI" : "Claude CLI found"}{cli.version ? ` (${cli.version})` : ""} {vi ? "— dùng tài khoản bạn đã đăng nhập, không cần API key." : "— uses your signed-in account, no API key needed."}</span> : <span className="err">{vi ? "Chưa thấy lệnh `claude`. Cài Claude Code và chạy `claude` một lần để đăng nhập; hoặc chọn API key trong Cài đặt." : "`claude` not found. Install Claude Code and run `claude` once to sign in; or pick an API key in Settings."}</span>}</p>
        <small>{vi ? "Mỗi câu hỏi chạy `claude -p` ở thư mục trung lập, tắt mọi công cụ; tính vào hạn mức gói Claude của bạn." : "Each question runs `claude -p` in a neutral folder with all tools off; it counts against your Claude plan."}</small>
      </div>
    </>,
    // 4: giọng nói
    <>
      <h1>{vi ? "Nói chuyện với trợ lý" : "Talk to the assistant"}</h1>
      <p>{vi ? "Bấm nút mic để hỏi, hoặc nói “nhắc tôi 3 giờ chiều họp”, “mỗi sáng 8 giờ hỏi Claude tin AI mới”. Trợ lý chỉ đề xuất; bạn xác nhận trên thẻ rồi mới có hiệu lực." : "Tap the mic to ask, or say “remind me at 3 pm about the meeting”. The assistant only proposes; nothing happens until you confirm the card."}</p>
      <div className="step-card">
        <h3>{voice?.ready ? (vi ? "✓ Giọng nói đã sẵn sàng" : "✓ Voice is ready") : (vi ? "Cần tải nhận dạng giọng nói (một lần)" : "Speech recognition needs a one-time download")}</h3>
        <p style={{ margin: 0 }}>{vi ? "Windows không có nhận dạng tiếng Việt sẵn, nên app dùng whisper.cpp chạy hoàn toàn trên máy: âm thanh không gửi đi và không lưu." : "Windows has no built-in Vietnamese recognizer, so the app uses whisper.cpp fully on this PC: audio is never sent or stored."}</p>
        {!voice?.ready && voice?.info && <ul className="srcs">{voice.info.items.map((i) => <li key={i.name}><b>{i.name}</b> · {i.size}<br /><span className="muted">{i.from}</span></li>)}</ul>}
        {!voice?.ready && <div className="row"><button disabled={!voice || voice.installing} onClick={() => { void window.island.invoke("voice:install").catch((e: unknown) => setVoice((v) => (v ? { ...v, installing: false, error: String((e as Error)?.message ?? e) } : v))); }}>{voice?.installing ? (vi ? "Đang tải…" : "Downloading…") : `${voice?.error ? (vi ? "Thử lại" : "Retry") : (vi ? "Tải về" : "Download")}${voice?.info?.total ? ` (${voice.info.total})` : ""}`}</button></div>}
        {!voice?.ready && voice?.installing && <Progress pct={voice.progress?.pct ?? 0} label={voice.progress?.step || (vi ? "Đang chuẩn bị" : "Preparing")} />}
        {voice?.error && !voice.installing && <p className="err" role="alert">{voice.error}</p>}
        <small>{vi ? "Có thể bỏ qua và làm sau: chat bằng bàn phím vẫn dùng được." : "You can skip this: typing still works."}</small>
      </div>
    </>,
    // 5: theme
    <>
      <h1>{vi ? "Chọn giao diện" : "Pick a look"}</h1>
      <p>{vi ? "Đổi được bất cứ lúc nào." : "You can change it any time."}</p>
      <ThemePicker value={s.theme} lang={s.language} onPick={(id) => set({ theme: id })} />
    </>,
    // 6: xong
    <>
      <div className="hero"><span className="pillbig"><Icon name="check" size={18} /><span>{vi ? "Sẵn sàng" : "Ready"}</span><Wave bars={5} size={20} /></span></div>
      <h1>{vi ? "Xong! Mẹo nhỏ" : "All set! Quick tips"}</h1>
      <div className="step-card"><b>{vi ? "Di chuột lên island" : "Hover the island"}</b><small>{vi ? "để bung ra; rời chuột để thu lại. Bấm vào để ghim." : "to expand; move away to collapse. Click to pin."}</small></div>
      <div className="step-card">
        <b>{vi ? "Phím tắt" : "Shortcuts"}</b>
        {s.hotkey || s.voiceHotkey || s.assistantHotkey
          ? <ul className="wz-keys">
              {s.hotkey && <li>{keyOf(s.hotkey)}<span>{vi ? "bung / thu island" : "toggle the island"}</span></li>}
              {s.voiceHotkey && <li>{keyOf(s.voiceHotkey)}<span>{vi ? "nói với trợ lý" : "talk to the assistant"}</span></li>}
              {s.assistantHotkey && <li>{keyOf(s.assistantHotkey)}<span>{vi ? "gõ câu hỏi" : "type a question"}</span></li>}
            </ul>
          : <small>{vi ? "Chưa đặt phím tắt nào. Đặt ở Cài đặt › Chung › Phím tắt." : "No shortcuts set yet. Set them in Settings › General › Shortcuts."}</small>}
      </div>
      <div className="step-card"><b>{vi ? "Chức năng nào chưa dùng thì chưa hiện." : "Unused features stay hidden."}</b><small>{vi ? "Phát nhạc, gọi họp, chạy Claude… thẻ tương ứng tự xuất hiện." : "Play music, join a call, run Claude… the matching card appears by itself."}</small></div>
    </>,
  ];

  return (
    <div className="wz">
      <div className="wz-dots" role="progressbar" aria-label={vi ? `Bước ${step + 1} trên ${N}` : `Step ${step + 1} of ${N}`} aria-valuemin={1} aria-valuemax={N} aria-valuenow={step + 1}>{Array.from({ length: N }, (_, i) => <i key={i} className={i <= step ? "on" : ""} />)}</div>
      <div className="wz-scroll"><div className="wz-in" key={step}>{steps[step]}{saveErr && <p className="err wz-msg" role="alert">{saveErr}</p>}</div></div>
      <div className="wz-foot"><div className="wz-in wz-nav">
        <button className="big ghost" disabled={finishing} onClick={() => (step === 0 ? void finish() : setStep(step - 1))}>{step === 0 ? (vi ? "Bỏ qua" : "Skip") : (vi ? "Quay lại" : "Back")}</button>
        <span className="wz-count" aria-hidden="true">{step + 1} / {N}</span>
        <button className="big primary" disabled={finishing} onClick={() => (step === N - 1 ? void finish() : setStep(step + 1))}>{step === N - 1 ? (vi ? "Bắt đầu" : "Start") : (vi ? "Tiếp tục" : "Continue")}</button>
      </div></div>
    </div>
  );
}
