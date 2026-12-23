/**
 * Ý "kết thúc / nghỉ" bằng lời trong hội thoại giọng nói Live — THUẦN (không import electron/renderer, không đồng hồ).
 *
 * Nguyên tắc: chỉ coi là lệnh kết thúc khi TOÀN BỘ câu nói là một mệnh lệnh ngắn nói với trợ lý ("kết thúc đi", "ok nghỉ ngơi đi",
 * "tạm biệt", "that's all", "stop listening"...). Câu dài, câu có đối tượng khác ("kết thúc file này giúp tôi", "hãy dừng tiến trình npm",
 * "dừng nhạc"), câu phủ định ("đừng kết thúc", "chưa dừng") KHÔNG khớp mẫu nào ⇒ là hội thoại thường.
 * Câu mơ hồ ("dừng", "stop", "đủ rồi", "chào nhé") ⇒ "ask": trợ lý hỏi lại ngắn "bạn muốn mình dừng trò chuyện chứ?" rồi nghe có/không.
 *
 * Chữ gõ không dấu cũng nhận được ("ket thuc di"); mẫu dễ trùng nghĩa khi bỏ dấu ("dừng"/"dùng"/"đúng", "nghỉ"/"nghĩ") thì hạ từ "end" xuống "ask".
 * Lưu ý (nợ): nhận dạng giọng nói đôi khi "ảo giác" ra chữ "bye"/"thank you" khi chỉ có tiếng ồn; nơi gọi chỉ gọi khi VAD đã nghe thấy tiếng nói.
 */

export type EndIntentKind = "end" | "ask" | "none";
export interface EndIntent { readonly kind: EndIntentKind }
/** Bước tiếp theo của Live sau một câu nói: kết thúc / hỏi lại / ở lại (đã từ chối) / hội thoại thường. */
export type EndStep = "end" | "ask" | "stay" | "chat";

/** Câu dài hơn thế (tính từ) không bao giờ là lệnh kết thúc. */
export const END_MAX_WORDS = 12;
/** Câu hỏi lại "bạn muốn dừng chứ?" chỉ chờ trả lời chừng này ms. */
export const END_ASK_WINDOW_MS = 20_000;

const TONES = /[àáảãạăằắẳẵặâầấẩẫậèéẻẽẹêềếểễệìíỉĩịòóỏõọôồốổỗộơờớởỡợùúủũụưừứửữựỳýỷỹỵđ]/;
/** Bỏ dấu tiếng Việt (đ → d). */
const strip = (s: string): string => s.normalize("NFD").replace(/[\u0300-\u036f]/g, "").replace(/đ/g, "d").replace(/Đ/g, "D");

/* ---------------------------------------- mẫu (viết CÓ dấu; bản không dấu tự sinh) ---------------------------------------- */

/** Tiểu từ sau lệnh: 0+ (P0) hoặc 1+ (P1). */
const P0 = "(?: (?:nhé|nha|nhá|nhe|nhen|nghen|đi|thôi|luôn|nào|ạ|ngay|please|now|then|already))*";
const P1 = "(?: (?:nhé|nha|nhá|nhe|nhen|nghen|đi|thôi|luôn|nào|ngay|please|now|already))+";
/** Đối tượng của lệnh VI: chính cuộc trò chuyện / chế độ nghe. */
const OBJ = "(?:cuộc )?(?:chế độ )?(?:trò chuyện|nói chuyện|hội thoại|live|giọng nói|lắng nghe|nghe)(?: nữa)?";
const MIC = "(?:cái )?(?:mic|micro|micrô|mi crô|mi cro|microphone|mic ro)(?: nữa)?";
const EN_OBJ = "(?: the| this| our| my| that)? (?:conversation|chat|talk|call|voice chat|voice mode|live mode|live|listening|voice conversation)(?: now| please| here| for now| for today)*";

interface Rule { readonly re: string; readonly kind: "end" | "ask"; /** Bỏ dấu thì dễ trùng nghĩa: hạ xuống "ask". */ readonly amb?: boolean }

const RULES: readonly Rule[] = [
  // ---- tiếng Việt: kết thúc ----
  { kind: "end", re: `(?:kết thúc|chấm dứt|tắt|thoát|rời khỏi|rời|thôi|khỏi|ngừng|ngưng) ${OBJ}${P0}` },
  { kind: "end", re: `dừng(?: lại)? ${OBJ}${P0}`, amb: true },
  { kind: "end", re: `(?:kết thúc|chấm dứt|tắt|ngắt|ngừng|ngưng) ${MIC}${P0}` },
  { kind: "end", re: `dừng ${MIC}${P0}`, amb: true },
  { kind: "end", re: `(?:kết thúc|chấm dứt)${P1}` },
  { kind: "end", re: `(?:kết thúc|chấm dứt|ngừng|ngưng) (?:ở )?(?:đây|tại đây)${P0}` },
  { kind: "end", re: `dừng (?:ở )?(?:đây|tại đây)${P0}`, amb: true },
  { kind: "end", re: `(?:ngừng|ngưng)(?: lại)?${P1}` },
  { kind: "end", re: `dừng(?: lại)?${P1}`, amb: true },
  { kind: "end", re: `(?:tạm biệt|chào tạm biệt|hẹn gặp lại(?: sau)?|gặp lại sau|chúc ngủ ngon|ngủ ngon|bye bye|bye|goodbye|good bye|farewell|cya|see ya|see you(?: later| soon| tomorrow| next time)?|talk to you later|talk later|catch you later|ttyl|good night|goodnight|have a good (?:day|night))${P0}` },
  { kind: "end", re: `(?:đi )?nghỉ ngơi${P1}` },
  { kind: "end", re: `(?:đi )?nghỉ${P1}`, amb: true },
  { kind: "end", re: `(?:nghỉ ngơi|nghỉ) (?:một chút|chút|một lát|lát|đã)${P0}`, amb: true },
  { kind: "end", re: `(?:đi ngủ|ngủ)${P1}` },
  { kind: "end", re: `(?:mình |tôi )?đi ngủ đây` },
  { kind: "end", re: `thôi(?: (?:nhé|nha|nhá|nhe|nhen|nghen))+` },
  { kind: "end", re: `(?:hôm nay |nay )?(?:chỉ )?(?:có )?(?:thế|vậy) thôi${P0}` },
  // ---- tiếng Anh: kết thúc ----
  { kind: "end", re: `(?:stop|end|quit|exit)${EN_OBJ}` },
  { kind: "end", re: `(?:stop|quit) listening(?: to me)?(?: now| please| for now| for today)*` },
  { kind: "end", re: `turn off(?: the)? (?:mic|microphone|listening|voice mode|live mode|voice chat)${P0}` },
  { kind: "end", re: `(?:go to sleep|go to bed|take a (?:break|rest|nap)|rest now|rest up|get some rest|sleep now|hang up)${P0}` },
  { kind: "end", re: `(?:that'?s|that is|thats) (?:all|it for (?:now|today|tonight))(?: for now| for today| for tonight| from me| i need| i wanted| i have| folks)*` },
  { kind: "end", re: `that(?:'ll| will) be all(?: for now| for today)*` },
  { kind: "end", re: `(?:we(?:'re| are)|i(?:'m| am)) done (?:here|for (?:now|today|tonight))` },
  { kind: "end", re: `end (?:the )?(?:call|conversation)${P0}` },
  // ---- mơ hồ: hỏi lại ----
  { kind: "ask", re: "(?:kết thúc|chấm dứt|dừng|dừng lại|ngừng|ngừng lại|ngưng|ngưng lại|nghỉ|nghỉ ngơi|đi ngủ|thoát|rời đi|tắt|tắt đi|đủ rồi|đủ|thôi đi|chào nhé|chào nha)" },
  { kind: "ask", re: `(?:đừng|không cần|khỏi) (?:nghe|lắng nghe|nói chuyện|trò chuyện)(?: nữa)?${P0}` },
  { kind: "ask", re: "(?:stop|stop it|stop now|quit|exit|enough|that'?s enough|that is enough|end it|end this|end now|end session|end the session|that'?s it|that is it|we(?:'re| are) done|i(?:'m| am) done|all done|done for now|i(?:'m| am) done for now)" },
];

/** Lời đáp xác nhận / từ chối sau câu hỏi lại. */
const YES = "(?:có|có chứ|có nhé|có nha|đúng|đúng rồi|đúng vậy|đúng thế|phải|phải rồi|chính xác|ừ|ừm|vâng|dạ|ok|oke|okay|được|được rồi|yes|yeah|yep|yup|sure|correct|that'?s right|right|please do|go ahead|do it|i do|stop|end it)";
const NO = "(?:không|không phải|không cần|không dừng|chưa|chưa cần|đừng|đừng dừng|khoan|khoan đã|tiếp tục|tiếp đi|nói tiếp|cứ tiếp tục|cứ nói tiếp|no|nope|nah|not yet|keep going|continue|go on|don'?t|do not|never mind|nevermind|wait|hold on|no thanks)";

/** Từ đệm đầu câu / đuôi câu (bóc dần, mỗi lần bóc đều thử khớp lại). */
const LEAD = "(?:yeah|yep|yup|sure|ok|okay|oke|okie|ô kê|ờ|ừ|ừm|à|ờm|um|uh|hm|hmm|vâng|dạ|rồi|được rồi|vậy thì|vậy là|vậy|thế thì|thế là|thế|thì|nào|này|ê|hey|hi|bạn ơi|bạn|mình|em|anh|chị|island|claude|trợ lý|assistant|well|so|alright|all right|right|then|now|bây giờ|giờ|hãy|xin hãy|làm ơn|xin|please|can you|could you|would you|will you|you can|bạn có thể|cứ|(?:cảm ơn|cám ơn)(?: bạn| nhiều| em| nhé| nha)*|thanks|thank you)";
const TRAIL = "(?:please|thanks|thank you|thanks a lot|cảm ơn|cám ơn|cảm ơn bạn|giúp tôi|giúp mình|giúp với|giúp|giùm|dùm|cho tôi|cho mình|với|bạn|for me|right now|ngay bây giờ|ngay lúc này|lúc này|bây giờ|hôm nay|for now|for today|for the day|tonight|for tonight|nhá|nè)";
/** Mệnh đề chỉ là lời xã giao / đồng ý, không mang việc gì (đi kèm một lệnh kết thúc vẫn là kết thúc). */
const ACK = "(?:cảm ơn|cám ơn|cảm ơn bạn|cảm ơn nhiều|cảm ơn nhé|thanks|thank you|thanks a lot|thank you so much|tốt|tốt rồi|hay|hay lắm|tuyệt|tuyệt vời|great|cool|nice|good|perfect|được rồi|ok rồi|xong|vâng|dạ|yes|yeah|ừ|ok|okay)";

type Compiled = { rules: { re: RegExp; kind: "end" | "ask"; amb: boolean }[]; lead: RegExp; trail: RegExp; ack: RegExp; yes: RegExp; no: RegExp; plain: boolean };
const build = (plain: boolean): Compiled => {
  const f = (s: string) => (plain ? strip(s) : s);
  const whole = (s: string) => new RegExp(`^(?:${f(s)})$`);
  return {
    plain,
    rules: RULES.map((r) => ({ re: whole(r.re), kind: r.kind, amb: !!r.amb })),
    lead: new RegExp(`^${f(LEAD)} `),
    trail: new RegExp(` ${f(TRAIL)}$`),
    ack: whole(ACK), yes: whole(YES), no: whole(NO),
  };
};
const TONE = build(false), PLAIN = build(true);

/** Tách thành các mệnh đề sạch (không dấu câu). */
function clauses(text: string, plain: boolean): string[] {
  let s = text.toLowerCase().normalize("NFC").replace(/[’‘`]/g, "'");
  if (plain) s = strip(s);
  return s.split(/[,.;:!?…\n]+|\s[-–—]\s|\s(?:và|va|and)\s/).map((c) => c.replace(/[^\p{L}\p{N}' ]+/gu, " ").replace(/\s+/g, " ").trim()).filter(Boolean);
}

type K = "end" | "ask" | "ack" | "other";
function classify(clause: string, c: Compiled): K {
  let cur = clause;
  for (let guard = 0; guard < 8; guard++) {
    for (const r of c.rules) if (r.re.test(cur)) return c.plain && r.amb && r.kind === "end" ? "ask" : r.kind;
    if (c.ack.test(cur)) return "ack";
    const a = cur.replace(c.lead, "");
    if (a !== cur) { cur = a.trim(); if (!cur) return "ack"; continue; }
    const b = cur.replace(c.trail, "");
    if (b !== cur) { cur = b.trim(); if (!cur) return "ack"; continue; }
    break;
  }
  return "other";
}

/** Câu nói này có phải ý kết thúc cuộc trò chuyện Live không? Thuần, không lỗi với mọi chuỗi. */
export function detectEndIntent(text: string): EndIntent {
  if (typeof text !== "string" || !text.trim()) return { kind: "none" };
  if (text.trim().split(/\s+/).length > END_MAX_WORDS) return { kind: "none" };
  const c = TONES.test(text.toLowerCase()) ? TONE : PLAIN;
  const parts = clauses(text, c.plain);
  if (!parts.length) return { kind: "none" };
  const ks = parts.map((p) => classify(p, c));
  if (ks.includes("other")) return { kind: "none" };
  if (ks.includes("end")) return { kind: "end" };
  if (ks.includes("ask")) return { kind: "ask" };
  return { kind: "none" };
}

/** Lời đáp cho câu hỏi lại "bạn muốn mình dừng trò chuyện chứ?": đồng ý / từ chối / không liên quan (null). */
export function confirmEnd(text: string): "yes" | "no" | null {
  if (typeof text !== "string" || !text.trim() || text.trim().split(/\s+/).length > 8) return null;
  const c = TONES.test(text.toLowerCase()) ? TONE : PLAIN;
  const parts = clauses(text, c.plain);
  if (!parts.length) return null;
  const forms = (p: string): string[] => { const out = [p]; let cur = p; for (let i = 0; i < 6; i++) { const a = cur.replace(c.lead, "").trim(); if (a === cur || !a) break; out.push(a); cur = a; } return out; };
  let yes = false;
  for (const p of parts) {
    const fs = forms(p);
    if (fs.some((x) => c.no.test(x))) return "no";
    if (fs.some((x) => c.yes.test(x)) || classify(p, c) === "end" || classify(p, c) === "ask") yes = true;
    else if (classify(p, c) !== "ack") return null;
  }
  return yes ? "yes" : null;
}

/** Bước kế tiếp: `awaiting` = trợ lý vừa hỏi lại "bạn muốn dừng chứ?" (còn trong END_ASK_WINDOW_MS). */
export function endStep(text: string, awaiting: boolean): EndStep {
  if (awaiting) {
    const a = confirmEnd(text);
    if (a === "yes") return "end";
    if (a === "no") return "stay";
  }
  const k = detectEndIntent(text).kind;
  return k === "end" ? "end" : k === "ask" ? "ask" : "chat";
}

/** Lời nói của trợ lý (theo ngôn ngữ giọng đọc): chào kết, hỏi lại, xác nhận tiếp tục. */
export function endReplies(lang: "vi" | "en"): { farewell: string; ask: string; stay: string } {
  return lang === "en"
    ? { farewell: "Okay, I'll rest now. Talk to you later.", ask: "Do you want me to stop the conversation?", stay: "Okay, I'm still listening." }
    : { farewell: "Ok, mình nghỉ nhé.", ask: "Bạn muốn mình dừng trò chuyện chứ?", stay: "Ok, mình vẫn đang nghe." };
}
