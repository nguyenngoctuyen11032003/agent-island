// Khi nào phát tiếng gì: đọc khung của não, trả về các tiếng vừa tới lúc, và lời nhắn tắt dần khi hành động gây ra tiếng đã dừng giữa chừng.
// Giới hạn tần suất ở đây nên không bao giờ thành tràng. Chủ đang gõ chữ thì im hẳn.
import { VOICE_FULL_ONLY, VOICE_GAP, type Cue, type Voice } from "./voice";
import { POUNCE_AT, type SymbiAct, type SymbiFrame, type SymbiSound, type SymbiWhim } from "./types";

const ENTER: Partial<Record<SymbiAct, Voice>> = { grip: "grip", roar: "call", purr: "content", dizzy: "daze", sleep: "rest", wake: "wake", charge: "charge" };
/** việc tự làm → tiếng, vang lên khi việc đi tới mốc nào (khớp lúc miệng mở, chân chạm) */
const WHIM: Record<SymbiWhim, readonly (readonly [at: number, Voice])[]> = {
  gaze: [], groom: [[0.17, "groom"]], stretch: [[0.1, "stretch"]], stalk: [[0.32, "stalk"], [POUNCE_AT, "pounce"]], sniff: [[0.08, "sniff"]], nuzzle: [[0.12, "nuzzle"]], yawn: [[0.1, "yawn"]],
};
/** việc lúc rảnh chỉ thỉnh thoảng mới kèm tiếng (ms); mức "Nhỏ" còn thưa hơn */
const HUSH = { off: Infinity, subtle: 90_000, full: 40_000 } as const;
/** việc bị bỏ dở trước mốc này (phần của việc tự làm; giây của hành động) thì tiếng tắt theo; hành động không có mốc thì hễ dừng là tắt */
const DONE = 0.9, OVER: Partial<Record<Voice, number>> = { call: 1.2, wake: 1.3, content: 2.5, daze: 2.4 };
/** bị chạm thì đáp sau chừng này ms: chân chạm xong mới lên tiếng, như phản xạ thật */
const REPLY_MS = 95;
/** con trỏ nằm ở ô chữ quá chừng này giây mới là đang gõ: lướt ngang một dòng chữ thì không tắt tiếng. Rời ô chữ thì có tiếng lại ngay. */
const TYPING_SEC = 0.09;
/** chỉ đáp khi đang tỉnh táo: đang choáng, gào, cuộn tròn thì không */
const CALM: ReadonlySet<SymbiAct> = new Set<SymbiAct>(["idle", "move", "run"]);

export interface Cues {
  (f: SymbiFrame, level: SymbiSound, now: number): Cue[];
  /** Vừa bấm chuột: tiếng vỗ kêu ngay, không đợi khung kế tiếp cũng không đợi thú cưng chạy tới. Im khi đang gõ chữ, đang choáng, đang tan đi. */
  press(level: SymbiSound, now: number): Cue[];
}

/** chatty: khung thử trong Cài đặt, bấm trò nào nghe tiếng trò đó, không giữ khoảng lặng */
export function createCues(chatty = false): Cues {
  let last: SymbiAct = "idle", age = 0, whim: SymbiWhim | null = null, wu = 0, step = 0, quiet = -Infinity, calls = 0, actOn: Voice | null = null, whimOn: Voice | null = null;
  let life = 0, reply: Voice | null = null, replyAt = 0, burst = 0, burstAt = 0, roll = 1, ran = 0, muted = false, typed = 0, quietNow = false, fading = false;
  const at = new Map<Voice, number>();
  const press = (level: SymbiSound, now: number): Cue[] => {
    // choáng nằm lăn ra thì không vỗ, nên cũng không có tiếng vỗ
    if (level === "off" || quietNow || fading || last === "dizzy" || now - (at.get("tap") ?? -Infinity) < VOICE_GAP.tap) return [];
    // bấm liên tiếp thì các nhịp sau vỗ nhẹ tay hơn
    burst = burst * Math.exp(-0.0025 * Math.max(0, now - burstAt)) + 1; burstAt = now; at.set("tap", now);
    return [burst > 2.6 || last === "scroll" ? "tap:soft" : "tap"];
  };
  return Object.assign((f: SymbiFrame, level: SymbiSound, now: number): Cue[] => {
    const out: Cue[] = [], typing = (typed = f.typing ? typed + f.dt : 0) > TYPING_SEC, menu = !!f.aside && !typing; quietNow = typing; fading = f.life < life;
    // thú cưng đang tan đi (toàn màn hình, bị tắt): im theo, không kêu từ chỗ trống
    if (f.life < life) { if (actOn) out.push(`${actOn}:stop`); if (whimOn) out.push(`${whimOn}:stop`); actOn = whimOn = reply = null; life = f.life; last = f.act; whim = f.whim; wu = f.wu; step = 9; ran = 0; return level === "off" ? [] : out; }
    life = f.life;
    // chủ đang gõ chữ: tắt dần mọi tiếng đang phát, kể cả tiếng gió, cho tới khi gõ xong
    if (level !== "off" && typing !== muted) { muted = typing; out.push(typing ? "mute" : "unmute"); if (typing) actOn = whimOn = reply = null; }
    // mệt thì kêu khẽ
    const say = (v: Voice, soft = f.energy < 0.3 && v !== "tired"): boolean => {
      if (level === "off" || typing || menu || (level === "subtle" && VOICE_FULL_ONLY.has(v)) || now - (at.get(v) ?? -Infinity) < (chatty ? Math.min(VOICE_GAP[v], 2500) : VOICE_GAP[v])) return false;
      at.set(v, now); out.push(soft ? `${v}:soft` : v); return true;
    };
    if (f.act !== last) {
      if (actOn && age < (OVER[actOn] ?? Infinity)) out.push(`${actOn}:stop`);
      actOn = null;
      // buông vật đang giằng thì chạm đất; thôi thu mình thì phóng đi
      if (last === "charge" && f.act !== "grip" && f.act !== "dizzy") say("leap"); else if (last === "grip") say("release");
      const v = ENTER[f.act];
      if (v && say(v)) { actOn = v; reply = null; }
      last = f.act;
    }
    // được vuốt ve liên tục: gừ tiếp
    if (f.act === "purr" && f.at < age && say("content")) actOn = "content";
    age = f.at;
    if (f.hits.length) {
      // bấm dồn thì bực; đang quấn chủ mà được chạm nhẹ thì thỉnh thoảng đáp một tiếng
      const v = f.wary > 0.45 ? "huff" : f.bond > 0.6 && f.wary < 0.1 && f.energy > 0.3 && ++calls % 3 === 1 ? "perk" : null;
      if (v && !reply && CALM.has(f.act)) { reply = v; replyAt = now + REPLY_MS; }
    }
    if (reply && now >= replyAt) { if (CALM.has(f.act)) say(reply); reply = null; }
    // cuộn: mỗi vòng lăn một tiếng, lăn nhanh thì dồn, lăn chậm thì thưa
    if (f.act === "scroll" && Math.abs(f.spin) > 0.5) { roll += Math.abs(f.spin) * f.dt; if (roll >= 1) { roll %= 1; say("coil"); } } else roll = 1;
    // vừa chạy tới mệt mà dừng lại: thở dốc
    ran = f.act === "run" ? 1.5 : Math.max(0, ran - f.dt);
    if (ran > 0 && f.act === "idle" && f.energy < 0.4 && f.at > 0.25 && say("tired")) { actOn = "tired"; ran = 0; quiet = now; }

    if (f.whim !== whim || f.wu < wu) {
      if (whimOn && wu < DONE) out.push(`${whimOn}:stop`);
      whim = f.whim; step = 0; whimOn = null;
    }
    wu = f.wu;
    if (whim) for (const plan = WHIM[whim]; step < plan.length && wu >= plan[step]![0]; step++) {
      const v = plan[step]![1];
      if (v !== "pounce" && !chatty && now - quiet < HUSH[level]) continue;
      // đã bay lên thì thế nào cũng đáp xuống: tiếng vồ không tắt giữa chừng
      if (say(v)) { whimOn = v === "pounce" ? null : v; if (v !== "pounce") quiet = now; }
    }
    return level === "off" ? [] : out;
  }, { press });
}
