import { breathSeen } from "../../core/symbi/cues";
import { BEDS, CONTACT_MS, GLIDE, GLIDE_SPEED, glideAmount, ROLL_RATE, rollSpeed, variantsOf, voiceSteps, VOICE_FULL_ONLY, VOICE_RATE, VOICE_VARIANTS, VOICES, windSteps, type Cue, type Voice } from "../../core/symbi/voice";
import type { TakeBank } from "../../core/symbi/takes";
import type { SymbiKind, SymbiSound } from "../../core/symbi/types";
import { loadTakes } from "./sounds";

/** Phát tiếng thú cưng bằng WebAudio, ưu tiên không trễ: mẫu tính sẵn từng lát lúc máy rảnh nên không khựng hình, thiết bị âm thanh thức dậy
 *  ngay khi chuột nhúc nhích, còn tiếng vuốt là một luồng gió chạy liên tục mà độ to và cao độ bám theo tốc độ chuột từng khung. */
const LEVEL: Record<SymbiSound, number> = { off: 0, subtle: 0.32, full: 0.95 };
/** mức nhỏ đã khẽ sẵn, tiếng ngủ lại khẽ nhất: nâng lên chút cho còn nghe ra */
const REST_LIFT = 1.45;
const MAX_LIVE = 6;
/** Mèo, chó: tiếng vỗ được gọi ở khung bàn chân bắt đầu vỗ; chân chạm sau đó CONTACT_MS cộng chừng 10 ms lên hình, còn loa trễ sẵn
 *  `outputLatency`. Tiếng lùi lại phần chênh (không quá 70 ms) để nghe đúng lúc đệm chân chạm chứ không đi trước vài khung. */
const TAP_AHEAD = 0.01, TAP_WAIT = 0.07;
/** Im lâu chừng này thì trả thiết bị âm thanh. Đánh thức thiết bị mất 13–600 ms nên để lâu hơn hẳn quãng giữa hai tiếng lúc rảnh (40–90 giây):
 *  tiếng đầu sau một lúc yên không bị trễ hay cụt. Thú cưng ngủ thì trả sớm (xem drop). */
const REST_MS = 180_000;
/** mỗi lần chỉ tính chừng này ms rồi nhường khung hình; tiếng đang chờ phát thì được hơn chút */
const SLICE_MS = 2, IDLE_MS = 4, RUSH_MS = 5, BUSY_MS = 0.8;
/** Tiếng chưa kịp tính mà quá chừng này ms thì bỏ: thà im còn hơn kêu trễ. Tiếng dài thì chờ được lâu hơn: trễ không quá LATE_MS vẫn kêu trọn từ đầu
 *  (thiết bị vừa dậy, không đáng cụt đầu), trễ hơn nữa thì vào đúng đoạn đang diễn ra cho khớp đầu, thân đang cử động theo giờ của việc. */
const LATE_MS = 90, LONG_MS = 600, LONG: ReadonlySet<Voice> = new Set<Voice>(["call", "daze", "charge", "groom", "stretch", "sniff", "nuzzle", "yawn", "tired"]);
/** tiếng nền lùi xuống khi có giọng chính */
const LEAD: ReadonlySet<Voice> = new Set<Voice>(["call", "daze", "huff"]);
/** Đầu ra chung: dưới 0,7 giữ nguyên, trên đó uốn mềm và không bao giờ quá 1, nên vài tiếng chồng nhau không vỡ. Không thêm độ trễ. */
function soften(c: AudioContext): AudioNode {
  const pre = c.createGain(), bow = c.createWaveShaper(), n = 1025, curve = new Float32Array(n);
  for (let i = 0; i < n; i++) { const x = ((i / (n - 1)) * 2 - 1) * 2, a = Math.abs(x); curve[i] = a < 0.7 ? x : Math.sign(x) * (0.7 + 0.28 * Math.tanh((a - 0.7) / 0.28)); }
  pre.gain.value = 0.5; bow.curve = curve; pre.connect(bow).connect(c.destination); return pre;
}
/** giây để tắt dần khi bị cắt (hằng số thời gian, tan hẳn sau chừng bốn lần): tiếng dài và êm thì tắt chậm */
const FADE: Partial<Record<Voice, number>> = { content: 0.24, rest: 0.16, coil: 0.07, nuzzle: 0.1, tired: 0.1, groom: 0.06 };
/** Tiếng nền: [dâng lên trong mấy giây, kêu đều tới giây nào, rồi nhỏ dần trong mấy giây]. Cả đường này hẹn trước ngay lúc bắt đầu, vì thú cưng ngủ
 *  sâu thì khung hình ngừng tới và không còn lời nhắn nào nữa: ngủ chừng một phút thì im hẳn. Được nhắc lại thì hẹn lại từ đầu. */
type Shape = readonly [up: number, hold: number, down: number];
const BED: Partial<Record<Voice, Shape>> = { rest: [0.95, 44, 16], content: [0.3, 14, 5], coil: [0.08, 0.3, 0.4] };
/** tiếng ngủ của Umbra dâng chậm hơn mèo, chó */
const REST_UMBRA: Shape = [1.3, 44, 16];
/** tiếng nền chưa kịp tính thì vẫn đợi được: nó vào êm nên trễ vài giây cũng không lệch hình */
const BED_WAIT_MS = 6000;

interface Wind { kind: SymbiKind; src: AudioBufferSourceNode; band: BiquadFilterNode; top: BiquadFilterNode; gain: GainNode; at: number; tire: number }
interface Live { voice: Voice; src: AudioBufferSourceNode; gain: GainNode; /** nhường giọng chính, tách khỏi đường dâng tắt */ duck: GainNode; level: number; dying: boolean; /** đã bấm phát chưa: thiết bị đang ngủ thì còn đợi nó dậy */ begun: boolean; /** đường dâng tắt của tiếng nền */ shape?: Shape }
interface Job { key: string; make: () => Generator<void, Float32Array, void>; run: Generator<void, Float32Array, void> | null; then: (() => void) | null; until: number }

/** onStart: một tiếng vừa thật sự bắt đầu phát (có khi trễ hơn lúc gọi play) từ giây `from` của nó, để miệng nhép theo đúng nó */
export function createPlayer(onStart?: (voice: Voice, variant: number, from: number) => void) {
  let ctx: AudioContext | null = null, out: AudioNode | null = null, sleep: ReturnType<typeof setTimeout> | null = null, armed = 0, /** hạn nghỉ đang đặt là hạn ngắn sau khi thú cưng ngủ */ brief = false, wind: Wind | null = null, dead = false, opening = false, warmed = "", jobs: Job[] = [], ticking = false, spare = 0, muted = false, bank: TakeBank | undefined, /** con vật mà giọng thật đang nạp sẵn (hay đã thử nạp) */ banked = "";
  const cache = new Map<string, AudioBuffer>(), spoken = new Map<string, number>();
  let live: Live[] = [];

  /** Mở thiết bị âm thanh lần đầu. Dựng thẳng AudioContext có thể đứng hình 60–350 ms vì phải đợi Windows trả lời, nên hỏi thiết bị ở nền
   *  trước cho dịch vụ âm thanh thức dậy, dựng với đầu ra câm (còn 5–7 ms, đúng một lần) rồi mới nối sang loa, cũng ở nền. */
  function open(): void {
    if (opening || dead) return; opening = true;
    const use = (c: AudioContext): void => { if (dead) { void c.close().catch(() => {}); return; } ctx = c; out = soften(c); arm(performance.now()); if (c.state === "suspended") void c.resume(); };
    let gone = false;
    const go = (): void => {
      if (gone || dead) return; gone = true;
      const plain = (): void => { try { use(new AudioContext({ latencyHint: "interactive" })); } catch { /* máy không có loa */ } };
      try {
        const mute = new AudioContext({ latencyHint: "interactive", sinkId: { type: "none" } } as AudioContextOptions) as AudioContext & { setSinkId?: (id: string) => Promise<void> };
        if (!mute.setSinkId) { void mute.close(); plain(); return; }
        mute.setSinkId("").then(() => use(mute), () => { void mute.close().catch(() => {}); plain(); });
      } catch { plain(); }
    };
    const ask = navigator.mediaDevices?.enumerateDevices?.(); if (!ask) { go(); return; }
    void ask.then(go, go); setTimeout(go, 1500);
  }
  /** đánh thức thiết bị (chưa mở xong thì null); tự nghỉ khi im đủ lâu */
  function wake(): AudioContext | null {
    if (!ctx) { open(); return null; }
    if (ctx.state === "suspended") void ctx.resume();
    const now = performance.now();
    if (brief || now - armed > 2000 || sleep === null) arm(now);
    return ctx;
  }
  function arm(now: number, wait = REST_MS): void { armed = now; brief = wait < REST_MS; if (sleep) clearTimeout(sleep); sleep = setTimeout(() => { sleep = null; if (live.length) arm(performance.now(), wait); else void ctx?.suspend(); }, wait); }
  /** không còn gì để kêu (thú cưng đã tan, tắt tiếng, khung thử bị khuất): trả thiết bị sớm, Windows khỏi phải thức vì một luồng âm thanh câm */
  function release(): void { if (ctx) arm(performance.now(), 1500); }

  const keep = (key: string, data: Float32Array): void => { const b = new AudioBuffer({ length: data.length, numberOfChannels: 1, sampleRate: VOICE_RATE }); b.getChannelData(0).set(data); cache.set(key, b); };
  /** đang vẽ thì xin phần thừa của từng khung; không vẽ gì thì mỗi lượt xin chỉ được một lần trong 50 ms, nên làm thêm vài lát nối theo rồi xin lại */
  const later = (rush: boolean): void => { if (rush || spare > 0 || typeof requestIdleCallback !== "function") { if (!rush) spare--; setTimeout(() => tick(), rush ? 0 : 6); } else requestIdleCallback(tick, { timeout: 40 }); };
  /** làm tiếp phần tính sẵn trong một khoảng rất ngắn */
  function tick(idle?: IdleDeadline): void {
    ticking = false; if (dead) return;
    // máy bận tới mức chờ quá hạn vẫn phải nhích đều, không thì chẳng bao giờ xong
    if (idle) spare = idle.didTimeout ? 2 : idle.timeRemaining() > 20 ? 4 : 0;
    // chỉ lấy phần thời gian khung hình còn thừa; máy đang bận thì nhích từng chút
    const end = performance.now() + (jobs[0]?.then ? RUSH_MS : idle ? Math.min(IDLE_MS, Math.max(BUSY_MS, idle.timeRemaining() * 0.5)) : SLICE_MS);
    while (jobs.length && performance.now() < end) {
      const j = jobs[0]!;
      if (cache.has(j.key)) { jobs.shift(); continue; }
      j.run ??= j.make(); const r = j.run.next();
      if (r.done) { jobs.shift(); keep(j.key, r.value); if (j.then && performance.now() < j.until) j.then(); }
    }
    pump();
  }
  function pump(): void { if (!ticking && !dead && jobs.length) { ticking = true; later(jobs[0]!.then !== null); } }

  function fade(x: Live, tau: number): void { if (x.dying || !ctx) return; x.dying = true; if (!x.begun) { drop(x); return; } const t = ctx.currentTime; x.gain.gain.cancelAndHoldAtTime(t); x.gain.gain.setTargetAtTime(0, t, tau); x.src.stop(t + tau * 7); }
  function drop(x: Live): void { live = live.filter((y) => y !== x); x.gain.disconnect(); x.duck.disconnect(); if (x.voice === "rest" && !live.length) arm(performance.now(), 1500); }
  /** tắt dần một tiếng, hoặc mọi tiếng */
  function hush(voice?: Voice): void { for (const x of live) if (!voice || x.voice === voice) fade(x, FADE[x.voice] ?? 0.035); }

  function start(kind: SymbiKind, voice: Voice, variant: number, soft: boolean, level: number, since = performance.now()): boolean {
    // since: lúc lẽ ra phải kêu. Tiếng dài vào quá muộn thì bỏ phần đã qua
    const missed = (): number => { const s = performance.now() - since; return LONG.has(voice) && s > LATE_MS ? s / 1000 : 0; }, late = missed();
    const c = wake(), b = cache.get(`${kind}:${voice}:${variant}`); if (!c || !b || !out || late > b.duration * 0.6) return false;
    // cùng một giọng thì tiếng mới thay tiếng cũ; đông quá thì tiếng cũ nhất nhường chỗ
    if (voice !== "tap") hush(voice);
    const on = live.filter((x) => !x.dying); if (on.length >= MAX_LIVE) fade(on[0]!, 0.02);
    // tiếng nền lùi xuống nhường giọng chính, giọng dứt thì dâng lên lại
    if (LEAD.has(voice)) for (const x of on) if (!LEAD.has(x.voice) && x.voice !== "tap") { x.duck.gain.setTargetAtTime(0.3, c.currentTime, 0.04); x.duck.gain.setTargetAtTime(1, c.currentTime + b.duration * 0.85, 0.18); }
    // mỗi lần lệch cao độ và độ to một chút: không lần nào giống hệt lần nào
    const src = c.createBufferSource(), gain = c.createGain(), duck = c.createGain(), loud = level * (0.88 + Math.random() * 0.16) * (soft ? 0.55 : 1);
    src.buffer = b; src.playbackRate.value = (voice === "tap" ? 0.96 + Math.random() * 0.1 : 0.97 + Math.random() * 0.06) * (soft ? 0.97 : 1); gain.gain.value = loud;
    // kêu khẽ không chỉ nhỏ hơn mà còn tối hơn: ít hơi, ít gắt
    if (soft) { const dim = c.createBiquadFilter(); dim.type = "lowpass"; dim.Q.value = 0; dim.frequency.value = 2400; src.connect(dim).connect(gain); } else src.connect(gain);
    gain.connect(duck).connect(out); const me: Live = { voice, src, gain, duck, level: loud, dying: false, begun: false }; live.push(me);
    src.onended = () => drop(me);
    // vào giữa chừng thì dâng lên trong 30 ms, không thì nghe tiếng tạch
    const begin = (from: number): void => { me.begun = true; if (from > 0) { gain.gain.setValueAtTime(0, c.currentTime); gain.gain.linearRampToValueAtTime(loud, c.currentTime + 0.03); } const wait = voice === "tap" && kind !== "venom" ? Math.min(TAP_WAIT, Math.max(0, CONTACT_MS.tap[kind] / 1000 + TAP_AHEAD - (c.outputLatency || 0.04) - (performance.now() - since) / 1000)) : 0; src.start(wait ? c.currentTime + wait : 0, from); onStart?.(voice, variant, from); };
    // Thiết bị đang ngủ: phát luôn thì tiếng nằm chờ rồi kêu trễ. Đợi nó dậy; lâu quá thì bỏ tiếng ngắn, còn tiếng dài vào đúng đoạn đang diễn ra
    if (c.state === "running") begin(late);
    else c.resume().then(() => { if (me.dying) return; const from = missed(); if (LONG.has(voice) ? from < b.duration * 0.6 : performance.now() - since <= LATE_MS) begin(from); else drop(me); }, () => drop(me));
    spoken.set(`${kind}:${voice}`, variant); return true;
  }

  /** hẹn trước cả đường to nhỏ của một tiếng nền, kể từ bây giờ */
  function plan(x: Live, fresh: boolean): void {
    if (!ctx) return; const [up, hold, down] = x.shape!, t = ctx.currentTime, g = x.gain.gain;
    // gia hạn thì trượt từ độ to đang có (linearRamp sẽ nhảy bậc giữa chừng, nghe tạch)
    if (fresh) { g.setValueAtTime(0, t); g.linearRampToValueAtTime(x.level, t + up); } else { g.cancelAndHoldAtTime(t); g.setTargetAtTime(x.level, t, Math.min(up, 0.15) / 3); }
    g.setTargetAtTime(0, t + hold, down / 5); x.src.stop(t + hold + down);
  }
  /** Mở một tiếng nền, hoặc gia hạn nếu nó đang kêu. Mỗi lúc chỉ một tiếng nền: cái cũ tan đi trong khi cái mới dâng lên. */
  function lay(kind: SymbiKind, voice: Voice, soft: boolean, level: number): boolean {
    const c = wake(), b = cache.get(`${kind}:${voice}:0`); if (!c || !b || !out) return false;
    const on = live.find((x) => x.voice === voice && !x.dying); if (on) { if (on.begun) plan(on, false); return false; }
    for (const x of live) if (BEDS.has(x.voice)) fade(x, FADE[x.voice]!);
    calmWind(c);
    const src = c.createBufferSource(), gain = c.createGain(), duck = c.createGain(), me: Live = { voice, src, gain, duck, level: level * (soft ? 0.7 : 1), dying: false, begun: false, shape: kind === "venom" && voice === "rest" ? REST_UMBRA : BED[voice]! };
    src.buffer = b; src.loop = true; gain.gain.value = 0; duck.gain.value = 1; src.connect(gain).connect(duck).connect(out); src.onended = () => drop(me); live.push(me);
    // Tiếng ngủ vào đúng pha thở đang thấy trên hình (đầu vòng là đầu hơi hít); tiếng khác vào ở một chỗ bất kỳ nên không lần nào mở đầu giống lần trước
    const from = (): number => { const ago = (performance.now() - breathSeen.at) / 1000; if (voice === "rest" && ago < 1) return (breathSeen.sec + ago) % b.duration; return voice === "rest" && kind !== "venom" ? 0 : Math.random() * b.duration; };
    // miệng Umbra nhép theo chỗ trong vòng; mèo, chó giữ cách cũ
    const begin = (): void => { me.begun = true; const at = from(); src.start(c.currentTime, at); plan(me, true); onStart?.(voice, 0, kind === "venom" ? at : 0); };
    if (c.state === "running") begin(); else c.resume().then(() => { if (!me.dying) begin(); }, () => drop(me));
    return true;
  }

  function blow(c: AudioContext, kind: SymbiKind): Wind | null {
    if (wind?.kind === kind) return wind;
    const b = cache.get(`${kind}:wind`); if (!b || !out) return null;
    calmWind(c);
    const src = c.createBufferSource(), band = c.createBiquadFilter(), top = c.createBiquadFilter(), gain = c.createGain();
    src.buffer = b; src.loop = true; band.type = "bandpass"; band.Q.value = GLIDE[kind].q; band.frequency.value = GLIDE[kind].low; top.type = "lowpass"; top.Q.value = 0; top.frequency.value = GLIDE[kind].low * 1.7; gain.gain.value = 0;
    src.connect(band).connect(top).connect(gain).connect(out); src.start(0, Math.random() * b.duration);
    return (wind = { kind, src, band, top, gain, at: c.currentTime, tire: 0 });
  }
  function calmWind(c: AudioContext): void { if (!wind) return; const t = c.currentTime; wind.gain.gain.cancelAndHoldAtTime(t); wind.gain.gain.setTargetAtTime(0, t, 0.02); wind.src.stop(t + 0.15); wind = null; }

  return {
    /** tính sẵn mọi tiếng của nhân vật; gọi lại mỗi khung cũng được, chỉ làm khi nhân vật hoặc mức âm thanh đổi */
    warm(kind: SymbiKind, level: SymbiSound): void {
      const want = `${kind}:${level}`; if (warmed === want || dead) return;
      const other = !warmed.startsWith(`${kind}:`); warmed = want; jobs = [];
      if (live.length) hush(); if (other || LEVEL[level] === 0) { if (ctx) calmWind(ctx); }
      // chỉ giữ tiếng của nhân vật đang dùng cho nhẹ bộ nhớ
      for (const k of cache.keys()) if (LEVEL[level] === 0 || !k.startsWith(`${kind}:`)) cache.delete(k);
      if (LEVEL[level] === 0) { release(); return; }
      const add = (voice: Voice, v: number) => { if (v < variantsOf(kind, voice) && (level === "full" || !VOICE_FULL_ONLY.has(voice))) jobs.push({ key: `${kind}:${voice}:${v}`, make: () => voiceSteps(kind, voice, v, bank), run: null, then: null, until: 0 }); };
      // tiếng chạm chuột trước hết, rồi gió, rồi mỗi tiếng một kiểu, sau cùng mới tới các kiểu còn lại
      for (let v = 0; v < VOICE_VARIANTS.tap; v++) add("tap", v);
      jobs.push({ key: `${kind}:wind`, make: () => windSteps(kind), run: null, then: null, until: 0 });
      jobs = jobs.filter((j) => !cache.has(j.key));
      open(); pump();
      // giọng thật nạp ở nền rồi mới tính các tiếng còn lại; không nạp được thì dùng giọng tổng hợp
      const rest = (b?: TakeBank): void => { if (warmed !== want || dead) return; bank = b; if (banked !== kind) { /* tính (hay đang tính dở) trước khi nạp xong giọng thật thì bỏ, tiếng vỗ và gió không dùng giọng thu */ const uses = (k: string) => !/:(tap:|wind$)/.test(k); for (const k of cache.keys()) if (uses(k)) cache.delete(k); for (const j of jobs) if (uses(j.key)) j.run = null; banked = kind; } for (let v = 0; v < 5; v++) for (const x of VOICES) if (x !== "tap") add(x, v); jobs = jobs.filter((j, i) => !cache.has(j.key) && jobs.findIndex((q) => q.key === j.key) === i); pump(); };
      // so với giọng đang nạp chứ không với lần gọi trước: đổi con lúc tắt tiếng rồi bật lại vẫn phải bỏ giọng cũ
      if (banked !== kind) { bank = undefined; banked = ""; }
      loadTakes(kind).then(rest, () => rest());
    },
    /** trả về biến thể vừa phát (để miệng nhép theo bằng mouthOf), -1 khi không phát ngay được */
    play(kind: SymbiKind, cue: Cue, level: SymbiSound): number {
      if (cue === "wake") { if (LEVEL[level]) wake(); return -1; }
      if (cue === "mute" || cue === "unmute") { muted = cue === "mute"; if (muted) { for (const j of jobs) j.then = null; hush(); if (ctx) calmWind(ctx); } return -1; }
      const [name, how] = cue.split(":") as [Voice, string | undefined], bed = BEDS.has(name);
      if (how === "stop") { for (const j of jobs) if (j.key.startsWith(`${kind}:${name}:`)) j.then = null; hush(name); return -1; }
      if (LEVEL[level] === 0 || muted) return -1;
      const loud = LEVEL[level] * (name === "rest" && level === "subtle" ? REST_LIFT : 1), from = performance.now();
      try {
        if (bed && how && how !== "soft") {
          // đang lăn: vòng lăn nhanh chậm, to nhỏ theo bánh xe chuột; không được nhắc nữa thì tự tắt
          const x = live.find((y) => y.voice === name && !y.dying), v = rollSpeed(Number(how)); if (!x?.begun || !ctx) return -1;
          x.src.playbackRate.setTargetAtTime(Math.min(1.5, Math.max(0.7, v / ROLL_RATE)), ctx.currentTime, 0.08); x.level = loud * Math.min(1, 0.55 + v * 0.16); plan(x, false); return -1;
        }
        if (bed && cache.has(`${kind}:${name}:0`)) return lay(kind, name, how === "soft", loud) ? 0 : -1;
        // không lặp lại kiểu vừa nghe; kiểu nào có sẵn thì dùng ngay
        const was = spoken.get(`${kind}:${name}`) ?? -1, n = variantsOf(kind, name), ready: number[] = [];
        for (let v = 0; v < n; v++) if (cache.has(`${kind}:${name}:${v}`)) ready.push(v);
        const fresh = ready.length > 1 ? ready.filter((v) => v !== was) : ready, soft = how === "soft";
        if (fresh.length) { const v = fresh[Math.floor(Math.random() * fresh.length)]!; return start(kind, name, v, soft, loud) ? v : -1; }
        // chưa kịp tính: đẩy lên đầu hàng, xong trong chớp mắt thì vẫn kêu
        if (!wake()) return -1;
        const key = `${kind}:${name}:0`, i = jobs.findIndex((j) => j.key === key), j: Job = i >= 0 ? jobs.splice(i, 1)[0]! : { key, make: () => voiceSteps(kind, name, 0, bank), run: null, then: null, until: 0 };
        const long = LONG.has(name);
        j.then = () => { try { if (bed) lay(kind, name, soft, loud); else start(kind, name, 0, soft, loud, from); } catch { /* máy không có loa */ } }; j.until = from + (bed ? BED_WAIT_MS : long ? LONG_MS : LATE_MS); jobs.unshift(j);
        if (name === "tap") tick(); else pump();
      } catch { /* máy không có loa */ }
      return -1;
    },
    /** gọi mỗi khung với tốc độ chuột (px/giây) */
    glide(kind: SymbiKind, speed: number, level: SymbiSound): void {
      if (LEVEL[level] === 0 || muted || speed <= 0) return;
      try {
        // chuột vừa nhúc nhích đã đánh thức thiết bị, nên tới lúc cần tiếng là có ngay
        const c = wake(), k = live.some((x) => BEDS.has(x.voice) && !x.dying) ? 0 : glideAmount(speed); // đang có tiếng nền thì gió nhường
        if (!c || (k === 0 && !wind)) return;
        const w = blow(c, kind); if (!w) return;
        const g = GLIDE[kind], t = c.currentTime, dt = Math.min(0.1, t - w.at); w.at = t;
        // vung liên hồi thì tai quen dần: gió lùi xuống còn gần nửa, ngơi tay lại đầy
        w.tire += ((k > 0.08 ? 1 : 0) - w.tire) * (1 - Math.exp(-dt / (k > 0.08 ? 0.9 : 0.35)));
        w.gain.gain.cancelAndHoldAtTime(t); w.gain.gain.setTargetAtTime(k * (1 - 0.55 * w.tire) * g.gain * LEVEL[level], t, 0.016);
        // không có khung kế tiếp (chuột dừng, thú cưng bị ẩn) thì gió tự tắt
        w.gain.gain.setTargetAtTime(0, t + 0.05, 0.04);
        // vung càng nhanh gió càng sáng; phần xì chói phía trên luôn bị chặn
        const hz = g.low * (g.high / g.low) ** k; w.band.frequency.cancelAndHoldAtTime(t); w.band.frequency.setTargetAtTime(hz, t, 0.03); w.top.frequency.cancelAndHoldAtTime(t); w.top.frequency.setTargetAtTime(hz * 1.7, t, 0.03);
      } catch { /* máy không có loa */ }
    },
    /** không kèm tên tiếng là im hết (khung thử bị khuất, xem chậm): trả luôn thiết bị */
    hush(voice?: Voice): void { hush(voice); if (!voice) release(); },
    release,
    /** đánh thức thiết bị âm thanh trước khi cần: dậy mất 13–600 ms */
    wake(): void { wake(); },
    dispose(): void { dead = true; jobs = []; if (sleep) clearTimeout(sleep); void ctx?.close().catch(() => {}); ctx = out = null; wind = null; live = []; cache.clear(); },
  };
}

/** Tốc độ con trỏ giữa hai khung, tính từ chính vị trí chuột chứ không phải thân thú cưng (thân luôn theo sau). Lên trong một khung, xuống
 *  êm trong vài khung: chuột báo vị trí không đều nên tốc độ thô nhấp nháy, nghe sẽ rè. Có trần để chuột nhảy màn hình hay hất rất mạnh
 *  thì gió vẫn tắt ngay khi tay dừng, không ngân thêm. */
export function createSpeed(): (x: number, y: number, dt: number) => number {
  let px = NaN, py = 0, v = 0;
  return (x, y, dt) => { const now = Number.isNaN(px) ? 0 : Math.min(GLIDE_SPEED.full * 1.3, Math.hypot(x - px, y - py) / Math.max(dt, 0.004)); px = x; py = y; v += (now - v) * (1 - Math.exp(-(now > v ? 75 : 20) * dt)); return v < 1 ? 0 : v; };
}
