// Khi nào phát tiếng gì: đọc khung của não, trả về các tiếng vừa tới lúc, và lời nhắn tắt dần khi hành động gây ra tiếng đã dừng giữa chừng.
// Giới hạn tần suất ở đây nên không bao giờ thành tràng. Chủ đang gõ chữ thì im hẳn.
import { rollCue, VOICE_FULL_ONLY, VOICE_GAP, type Cue, type Voice } from "./voice";
import { LEAP_CHARGE, POUNCE_AT, VENOM_BREATH, type SymbiAct, type SymbiFrame, type SymbiSound, type SymbiWhim } from "./types";

const ENTER: Partial<Record<SymbiAct, Voice>> = { grip: "grip", roar: "call", dizzy: "daze" };
/** việc tự làm → tiếng, vang lên khi việc đi tới mốc nào (khớp lúc miệng mở, chân chạm) */
const WHIM: Record<SymbiWhim, readonly (readonly [at: number, Voice])[]> = {
  gaze: [], groom: [[0.16, "groom"]], stretch: [[0.2, "stretch"]], stalk: [[POUNCE_AT, "pounce"]], sniff: [[0.08, "sniff"]], nuzzle: [[0.12, "nuzzle"]], yawn: [[0.16, "yawn"]],
};
/** các mốc trên đo theo thân mèo, chó; Umbra cử động kiểu riêng nên giữ mốc của nó */
const WHIM_UMBRA: typeof WHIM = { ...WHIM, groom: [[0.17, "groom"]], stretch: [[0.1, "stretch"]], yawn: [[0.1, "yawn"]] };
/** việc lúc rảnh chỉ thỉnh thoảng mới kèm tiếng (ms); mức "Nhỏ" còn thưa hơn */
const HUSH = { off: Infinity, subtle: 90_000, full: 40_000 } as const;
/** việc bị bỏ dở trước mốc này (phần của việc tự làm; giây của hành động) thì tiếng tắt theo; hành động không có mốc thì hễ dừng là tắt */
/** thân đáp xuống ở mốc này của việc rình (brain.ts) */
const LANDS = 0.86;
const DONE = 0.9, OVER: Partial<Record<Voice, number>> = { call: 1.2, daze: 2.4 };
/** nằm xuống chừng này giây là đã cuộn tròn: tiếng ngủ bắt đầu. Mèo, chó đã nằm nghỉ sẵn từ trước (rest) thì mắt nhắm gần như ngay, chỉ đợi LAIN.
 *  Bị ngắt giữa chừng (gõ chữ, hiện menu) mà giấc còn sớm thì ngủ kêu lại, đã lâu thì thôi. */
const CURLED = 1.8, LAIN = 0.2, EARLY = 20;
/** dụi đầu tới mốc này thì tiếng gừ nối theo tiếng chào */
const RUB_AT = 0.34;
/** thôi được vuốt chừng này ms thì tiếng gừ mới dứt: chuột xoa qua lại làm dáng ngắt quãng, tiếng thì liền một mạch */
const LINGER_MS = 1700;
/** đang lăn thì nhắc tốc độ cho loa mỗi chừng này ms; loa không được nhắc thì tự tắt */
const ROLL_MS = 100;
/** bị chạm thì đáp sau chừng này ms: chân chạm xong mới lên tiếng, như phản xạ thật */
const REPLY_MS = 95;
/** con trỏ nằm ở ô chữ quá chừng này giây mới là đang gõ: lướt ngang một dòng chữ thì không tắt tiếng. Rời ô chữ thì có tiếng lại ngay. */
const TYPING_SEC = 0.09;
/** chỉ đáp khi đang tỉnh táo: đang choáng, gào, cuộn tròn thì không */
const CALM: ReadonlySet<SymbiAct> = new Set<SymbiAct>(["idle", "move", "run"]);

/** Khung trễ được chia nhỏ (flow.slices) thì cú vỗ của mèo, chó dời xuống bước cuối. Nằm ở bước đầu thì phần giờ còn lại của khung bước qua
 *  luôn đà vung: chân chạm ngay khung đầu, trước cả tiếng (loa còn trễ). Umbra kêu từ lúc bấm nên giữ nguyên. */
export function strikeLast(parts: SymbiFrame[]): SymbiFrame[] {
  const first = parts[0]!;
  if (parts.length > 1 && first.paws) { parts[parts.length - 1]!.hits = first.hits; first.hits = []; }
  return parts;
}

/** Nhịp thở lúc ngủ trên hình (rad/giây, xem beast.ts, venom-pet.ts); vòng tiếng ngủ của Umbra, của bản tổng hợp dài đúng hai chu kỳ này */
export const SLEEP_BREATH = { cat: 1.7, dog: 1.6, venom: VENOM_BREATH } as const;
/** Pha thở đang thấy trên hình: `sec` giây đã qua kể từ đầu hơi hít, đo lúc `at` (ms). Lớp vẽ ghi, loa đọc để vào tiếng ngủ đúng hơi. */
export const breathSeen = { sec: 0, at: -Infinity };
/** Đọc pha thở từ một bán kính đang phập phồng hình sin qua ba khung liền nhau (không cần biết thân thú tính nhịp ra sao):
 *  nhận bán kính và quãng giữa hai khung, trả về giây đã qua kể từ lúc bắt đầu phồng lên. */
export function createBreath(rate: number): (r: number, dt: number) => number {
  let a = 0, b = 0, last = 0, seen = 0, sec = 0;
  return (r, dt) => {
    if (dt <= 0) return sec;
    if (seen >= 2) {
      const d1 = (b - a) / last, d2 = (r - b) / dt, v = (d1 * dt + d2 * last) / (last + dt), acc = (2 * (d2 - d1)) / (last + dt), turn = (2 * Math.PI) / rate;
      sec = (((Math.atan2(-acc / rate, v) + Math.PI / 2) / rate + dt) % turn + turn) % turn;
    }
    a = b; b = r; last = dt; seen++; return sec;
  };
}

export interface Cues {
  (f: SymbiFrame, level: SymbiSound, now: number): Cue[];
  /** Vừa bấm chuột. Mèo, chó: chỉ đánh thức thiết bị âm thanh, tiếng vỗ đợi khung có `f.hits`, tức đúng lúc bàn chân bắt đầu vỗ.
   *  Umbra: tiếng vỗ kêu ngay, không đợi khung kế tiếp cũng không đợi nó chạy tới; im khi đang gõ chữ, đang choáng, đang tan đi. */
  press(level: SymbiSound, now: number): Cue[];
  /** Loa vừa bị tắt từ ngoài (đổi con, đổi mức, khung bị khuất): quên các tiếng đang kêu để tiếng nền được mở lại từ đầu */
  reset(): void;
}

/** chatty: khung thử trong Cài đặt, bấm trò nào nghe tiếng trò đó, không giữ khoảng lặng */
export function createCues(chatty = false): Cues {
  let last: SymbiAct = "idle", age = 0, whim: SymbiWhim | null = null, wu = 0, step = 0, quiet = -Infinity, calls = 0, actOn: Voice | null = null, whimOn: Voice | null = null;
  let bed: Voice | null = null, rubbed = false, rolled = 0, stroked = -Infinity, curled = CURLED;
  /** sức đã dồn trong lần nhấn giữ đang hay vừa rồi */ let wound = 0;
  let life = 0, reply: Voice | null = null, replyAt = 0, burst = 0, burstAt = 0, ran = 0, muted = false, typed = 0, paws = false, quietNow = false, fading = false;
  const at = new Map<Voice, number>();
  /** một cú vỗ tới lúc kêu: không thành tràng, bấm liên tiếp thì các nhịp sau vỗ nhẹ tay hơn */
  const tap = (now: number, rolling: boolean): Cue[] => {
    if (now - (at.get("tap") ?? -Infinity) < VOICE_GAP.tap) return [];
    burst = burst * Math.exp(-0.0025 * Math.max(0, now - burstAt)) + 1; burstAt = now; at.set("tap", now);
    return [burst > 2.6 || rolling ? "tap:soft" : "tap"];
  };
  // choáng nằm lăn ra thì không vỗ, nên cũng không có tiếng vỗ
  const press = (level: SymbiSound, now: number): Cue[] => (level === "off" ? [] : paws ? ["wake"] : quietNow || fading || last === "dizzy" ? [] : tap(now, last === "scroll"));
  return Object.assign((f: SymbiFrame, level: SymbiSound, now: number): Cue[] => {
    const out: Cue[] = [], typing = (typed = f.typing ? typed + f.dt : 0) > TYPING_SEC, menu = !!f.aside && !typing; paws = !!f.paws; quietNow = typing; fading = f.life < life;
    // thú cưng đang tan đi (toàn màn hình, bị tắt): im theo, không kêu từ chỗ trống
    if (f.life < life) { if (actOn) out.push(`${actOn}:stop`); if (whimOn) out.push(`${whimOn}:stop`); if (bed) out.push(`${bed}:stop`); actOn = whimOn = reply = bed = null; life = f.life; last = f.act; whim = f.whim; wu = f.wu; step = 9; ran = 0; return level === "off" ? [] : out; }
    life = f.life;
    // chủ đang gõ chữ: tắt dần mọi tiếng đang phát, kể cả tiếng gió, cho tới khi gõ xong
    if (level !== "off" && typing !== muted) { muted = typing; out.push(typing ? "mute" : "unmute"); if (typing) actOn = whimOn = reply = bed = null; }
    // mệt thì kêu khẽ
    const say = (v: Voice, soft = f.energy < 0.3 && v !== "tired"): boolean => {
      if (level === "off" || typing || menu || (level === "subtle" && VOICE_FULL_ONLY.has(v)) || now - (at.get(v) ?? -Infinity) < (chatty ? Math.min(VOICE_GAP[v], 2500) : VOICE_GAP[v])) return false;
      at.set(v, now); out.push(soft ? `${v}:soft` : v); return true;
    };
    /** vừa được vuốt thêm một lượt */ const again = f.act === "purr" && (last !== "purr" || f.at < age);
    if (f.act !== last) {
      if (actOn && age < (OVER[actOn] ?? Infinity)) out.push(`${actOn}:stop`);
      actOn = null;
      if (f.act === "sleep") curled = paws && last === "rest" ? LAIN : CURLED;
      // thôi thu mình thì phóng đi
      if (last === "charge" && f.act !== "grip" && f.act !== "dizzy" && wound >= LEAP_CHARGE) say("leap");
      const v = ENTER[f.act];
      if (v && say(v)) { actOn = v; reply = null; }
      if (f.act === "purr") reply = null;
      last = f.act;
    }
    // tiếng dồn sức đợi tới lúc giữ thật (đủ để bật nhảy): kéo hay bấm chậm tay không kêu
    if (f.act === "charge" && f.charge >= LEAP_CHARGE && wound < LEAP_CHARGE && say("charge")) actOn = "charge";
    age = f.at; if (f.act === "purr") stroked = now; if (f.act === "charge") wound = f.charge;
    if (f.hits.length) {
      // Mèo, chó: bàn chân bắt đầu vỗ ở đúng khung này (loa hẹn cho khớp lúc chạm). Choáng nằm lăn ra thì không vỗ, nên cũng không có tiếng.
      if (paws && !typing && f.act !== "dizzy") out.push(...tap(now, f.act === "scroll"));
      // bấm dồn thì bực; đang quấn chủ mà được chạm nhẹ thì thỉnh thoảng đáp một tiếng
      const v = f.wary > 0.45 ? "huff" : f.bond > 0.6 && f.wary < 0.1 && f.energy > 0.3 && ++calls % 3 === 1 ? "perk" : null;
      if (v && !reply && CALM.has(f.act)) { reply = v; replyAt = now + REPLY_MS; }
    }
    if (reply && now >= replyAt) { if (CALM.has(f.act)) say(reply); reply = null; }
    // vừa chạy tới mệt mà dừng lại: thở dốc
    ran = f.act === "run" ? 1.5 : Math.max(0, ran - f.dt);
    if (ran > 0 && f.act === "idle" && f.energy < 0.4 && f.at > 0.25 && say("tired")) { actOn = "tired"; ran = 0; quiet = now; }

    if (f.whim !== whim || f.wu < wu) {
      if (whimOn && wu < DONE) out.push(`${whimOn}:stop`);
      // Umbra: cú vồ bị bỏ giữa đường bay (bấm trúng, có menu) thì không có chỗ đáp, tiếng "bộp" và "yay" phải tắt theo
      if (!paws && whim === "stalk" && wu >= POUNCE_AT && wu < LANDS) out.push("pounce:stop");
      whim = f.whim; step = 0; whimOn = null; rubbed = false;
    }
    wu = f.wu;
    if (whim) for (const plan = (paws ? WHIM : WHIM_UMBRA)[whim]; step < plan.length && wu >= plan[step]![0]; step++) {
      const v = plan[step]![1];
      if (v !== "pounce" && !chatty && now - quiet < HUSH[level]) continue;
      // đã bay lên thì thế nào cũng đáp xuống: tiếng vồ không tắt giữa chừng
      if (say(v)) { rubbed = v === "nuzzle"; whimOn = v === "pounce" ? null : v; if (v !== "pounce") quiet = now; }
    }
    // Tiếng nền: mỗi lúc nhiều nhất một. Đổi việc thì tắt cái đang kêu trước rồi mới mở cái mới.
    const spin = Math.abs(f.spin), want: Voice | null = level === "off" || typing || menu ? null
      : f.act === "purr" ? "content"
      : f.act === "scroll" ? (level === "full" && spin > (bed === "coil" ? 0.3 : 0.5) ? "coil" : null)
      : bed === "content" && now - stroked < LINGER_MS && CALM.has(f.act) ? "content"
      : f.act === "sleep" ? (bed === "rest" || (f.at >= curled && f.at < EARLY) ? "rest" : null)
      : whim === "nuzzle" && rubbed && wu >= RUB_AT ? "content" : null;
    if (want !== bed) { if (bed) out.push(`${bed}:stop`); if (want) { out.push(f.energy < 0.3 && want !== "rest" ? `${want}:soft` : want); rolled = now; } bed = want; }
    else if (bed === "content" && again) out.push("content");
    else if (bed === "coil" && now - rolled >= ROLL_MS) { rolled = now; out.push(rollCue(spin)); }
    return level === "off" ? [] : out;
  }, { press, reset() { actOn = whimOn = reply = bed = null; stroked = -Infinity; } });
}
