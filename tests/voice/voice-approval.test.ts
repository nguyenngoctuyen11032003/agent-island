import { describe, expect, it } from "vitest";
import { cardReply, voiceVerdict } from "../../src/core/voice-intent";
import {
  APPROVE_ARM_MS, TTS_TAIL_MS, VOICE_RECENT_MS, appAsk, captureFloor, chatAsk, containsApprovalPhrase, cuAsk, judgeApproval, permAsk, pickAsk, planAnswerTurn, clampPreMs, needsNewTurn, noticeKey, voiceRecently,
  type HeardTurn, type PlanIn, type VoiceAsk,
} from "../../src/core/voice-approval";
import type { CuPromptView } from "../../src/core/cu/types";

const prompt = (o: Partial<CuPromptView> = {}): CuPromptView => ({ id: "p1", kind: "action", risk: "medium", title: "Nhấp chuột", reasons: ["medium"], preview: null, textLength: null, expiresAt: 99_999, ...o });
const SHOWN = 10_000;
/** Lượt nghe hợp lệ: mở sau khi thẻ hiện đủ lâu, gắn đúng thẻ, loa im. */
const turn = (ask: VoiceAsk, o: Partial<HeardTurn> = {}): HeardTurn => ({ askId: ask.id, startedAt: SHOWN + 1000, bargeIn: false, overlapTts: false, ttsEndedAt: -Infinity, ...o });
const judge = (text: string, ask: VoiceAsk, o: Partial<HeardTurn> & { lowTrust?: boolean } = {}) => {
  const { lowTrust = false, ...t } = o;
  return judgeApproval(text, ask, turn(ask, t), { shownAt: SHOWN, lowTrust });
};

const normal = cuAsk(prompt());
const resume = cuAsk(prompt({ kind: "resume", risk: "low", reasons: [] }));
const propose = cuAsk(prompt({ kind: "propose", risk: "low", reasons: [] }));
const send = cuAsk(prompt({ risk: "high", reasons: ["high:send"] }));
const del = cuAsk(prompt({ risk: "high", reasons: ["high:delete"] }));
const buy = cuAsk(prompt({ risk: "high", reasons: ["high:purchase"] }));
const shell = cuAsk(prompt({ risk: "high", reasons: ["high:shell"], preview: "dir", textLength: 3 }));

describe("cardReply: câu trả lời ngắn cho một thẻ", () => {
  it("đồng ý, kể cả có tiểu từ và lời đệm tự nhiên", () => {
    for (const s of ["đồng ý", "Xác nhận.", "cho phép", "ừ làm đi", "ok làm luôn", "tiếp tục", "ừ bạn làm đi", "được đấy làm đi", "rồi làm giúp mình đi", "được, làm luôn", "triển đi", "chơi luôn", "cho phép đi bạn ơi", "đồng ý nha bạn", "tiếp tục giúp tôi", "continue", "allow"]) {
      expect(cardReply(s)?.type, s).toBe("yes");
      expect((cardReply(s) as { level: string }).level, s).not.toBe("weak");
    }
    for (const s of ["ừ", "ok", "có", "có chứ", "đúng rồi đấy", "ok nha bạn", "ừ được", "được đấy", "yes please"]) expect(cardReply(s), s).toMatchObject({ type: "yes", level: "weak" });
  });
  it("chỉ đồng ý / xác nhận / cho phép mới là lời RÕ NHẤT", () => {
    for (const s of ["đồng ý", "xác nhận", "cho phép", "tôi đồng ý", "ừ đồng ý", "ok xác nhận đi", "confirm", "approve", "allow it", "i agree"]) expect(cardReply(s), s).toMatchObject({ type: "yes", level: "strict" });
    for (const s of ["làm đi", "làm luôn", "tiếp tục", "thực hiện", "go ahead", "do it", "duyệt"]) expect(cardReply(s), s).toMatchObject({ type: "yes", level: "explicit" });
    expect(cardReply("đồng ý xóa")).toMatchObject({ type: "yes", level: "strict", category: "delete" });
    expect(cardReply("cho phép gỡ đi")).toMatchObject({ category: "delete" });
    expect(cardReply("đồng ý gửi")).toMatchObject({ category: "send" });
    expect(cardReply("xác nhận thanh toán")).toMatchObject({ category: "purchase" });
  });
  it("từ chối; 'dừng/huỷ' còn là lệnh dừng việc", () => {
    for (const s of ["thôi", "không", "Không đồng ý", "không cho phép", "đừng", "từ chối", "thôi đi", "thôi bạn ơi", "đừng gửi", "đừng làm nữa", "bỏ qua", "no", "cancel", "deny"]) expect(cardReply(s), s).toMatchObject({ type: "no" });
    for (const s of ["dừng", "dừng lại", "dừng lại đi", "ngừng", "hủy", "huỷ đi", "stop"]) expect(cardReply(s), s).toEqual({ type: "no", stop: true });
    expect(cardReply("thôi")).toEqual({ type: "no", stop: false });
  });
  it("câu phủ định, câu hỏi lại, lệnh mới hay câu dài KHÔNG BAO GIỜ là đồng ý", () => {
    for (const s of [
      "không được", "chưa đồng ý", "đừng có làm", "tôi không cho phép đâu", "không, làm đi", "đồng ý không", "đồng ý chưa", "cho phép à", "làm luôn hả", "được không", "được đâu",
      "mở Chrome", "xóa đi", "gửi đi", "xóa hết đi", "làm cho tôi một bài thơ", "đồng ý nhưng đổi sang 5 giờ", "ok vậy mấy giờ rồi", "tiếp tục phát nhạc", "cho phép thông báo", "bạn có đồng ý",
      "hôm qua anh ấy nói đồng ý", "nếu đồng ý thì bấm nút", "đồng ý đồng ý đồng ý đồng ý đồng ý", "I don't agree", "do not allow", "never confirm", "", "rồi", "đi",
    ]) expect(cardReply(s)?.type, s).not.toBe("yes");
  });
  it("voiceVerdict (thẻ trong cuộc trò chuyện) nhận thêm cách nói tự nhiên, vẫn chặn câu hỏi", () => {
    for (const s of ["ừ bạn làm đi", "được đấy làm đi", "rồi làm giúp mình đi", "được, làm luôn", "cho phép", "triển đi"]) expect(voiceVerdict(s), s).toEqual({ decision: "confirm", explicit: true });
    // "tiếp tục" trả lời được thẻ (cardReply) nhưng ngoài thẻ là lệnh làm tiếp việc.
    for (const s of ["tiếp tục", "làm tiếp đi"]) expect(voiceVerdict(s), s).toBeNull();
    for (const s of ["đúng rồi đấy", "có chứ", "ok nha bạn"]) expect(voiceVerdict(s), s).toEqual({ decision: "confirm", explicit: false });
    for (const s of ["đồng ý à?", "được không", "không cho phép à"]) expect(voiceVerdict(s)?.decision, s).not.toBe("confirm");
  });
});

describe("mức chặt của từng thẻ", () => {
  it("thẻ điều khiển máy", () => {
    expect(normal).toMatchObject({ id: "cu:p1", source: "cu", tier: "easy" });
    expect(resume).toMatchObject({ tier: "explicit", resume: true });
    expect(propose.tier).toBe("explicit");
    expect(cuAsk(prompt({ reasons: ["medium:new-app"] })).tier).toBe("explicit");
    expect(send).toMatchObject({ tier: "strict", category: "send" });
    expect(del).toMatchObject({ tier: "strict", category: "delete" });
    expect(buy).toMatchObject({ tier: "strict", category: "purchase" });
    expect(shell.tier).toBe("strict");
    expect(cuAsk(prompt({ reasons: ["high:hotkey"] })).tier).toBe("strict"); // lý do cao thì chặt dù risk ghi lệch
  });
  it("mật khẩu / UAC / bảo mật / chữ bị ẩn vì nhạy cảm: chỉ bấm nút", () => {
    for (const r of ["high:password", "high:uac", "high:security"]) expect(cuAsk(prompt({ risk: "high", reasons: [r] })).tier, r).toBe("button");
    expect(cuAsk(prompt({ risk: "high", reasons: ["high:focus-unknown"], preview: null, textLength: 12 })).tier).toBe("button");
    expect(cuAsk(prompt({ risk: "high", reasons: ["high:send"], preview: null, textLength: 12 })).tier).toBe("button");
  });
  it("thẻ quyền của công cụ ngoài (MCP): gửi/xóa/đăng chỉ bấm nút, việc khác cần lời rõ nhất", () => {
    const p = (tool: string, summary = "x") => permAsk([{ permId: 3, tool, summary, danger: false }])!.tier;
    for (const tool of ["claude_ai_Gmail·send_message", "claude_ai_Google_Drive·trash_file", "claude_ai_Google_Calendar·delete_event", "slack·post_message", "mcp__slack__post_message", "gmail·reply", "drive·share_file"]) expect(p(tool), tool).toBe("button");
    expect(p("gmail", "Send the message to boss@example.com")).toBe("button");
    for (const tool of ["claude_ai_Gmail·search_threads", "codex-network", "codex-stdin"]) expect(p(tool), tool).toBe("strict");
    for (const tool of ["Write", "Edit", "edit", "Read", "WebSearch", "Task", "apply_patch"]) expect(p(tool), tool).toBe("explicit");
  });
  it("thẻ quyền của chế độ làm việc", () => {
    const p = (o: Partial<{ permId: number; tool: string; summary: string; danger: boolean }> = {}) => ({ permId: 3, tool: "Write", summary: "tạo a.txt", danger: false, ...o });
    expect(permAsk([p()])).toMatchObject({ id: "perm:3", source: "perm", tier: "explicit" });
    expect(permAsk([p({ tool: "Bash", summary: "ls" })])!.tier).toBe("strict");
    expect(permAsk([p({ tool: "PowerShell", summary: "Get-ChildItem" })])!.tier).toBe("strict");
    expect(permAsk([p({ danger: true })])!.tier).toBe("button");
    for (const summary of ["Đọc C:/Users/a/.ssh/id_rsa", "cat .env", "ghi mật khẩu vào tệp", "set API_KEY"]) expect(permAsk([p({ summary })])!.tier, summary).toBe("button");
    expect(permAsk([p(), p({ permId: 4 })])).toMatchObject({ id: "perm:3,4", tier: "button" });
    expect(permAsk([])).toBeNull();
  });
  it("thứ tự ưu tiên: thẻ máy > quyền > đề xuất trong trò chuyện", () => {
    const perms = [{ permId: 1, tool: "Write", summary: "x", danger: false }], chat = { msgId: "m", indices: [0, 1] };
    expect(pickAsk({ cu: prompt(), perms, chat })!.source).toBe("cu");
    expect(pickAsk({ cu: null, perms, chat })!.source).toBe("perm");
    expect(pickAsk({ cu: null, perms: [], chat })).toEqual(chatAsk("m", [0, 1]));
    expect(pickAsk({ cu: null, perms: [], chat: { msgId: "m", indices: [] } })).toBeNull();
    // Câu vừa được hỏi là "Mở X nhé?": "đồng ý" trả lời nó, không duyệt đề xuất cũ còn nằm trong trò chuyện.
    expect(pickAsk({ cu: null, perms: [], chat, appAskedAt: 123 })).toEqual(appAsk(123));
    expect(pickAsk({ cu: prompt(), perms: [], chat, appAskedAt: 123 })!.source).toBe("cu");
    expect(chatAsk("m", [0])!.id).not.toBe(chatAsk("m", [1])!.id);
  });
});

describe("judgeApproval: khi nào lời nói được tính", () => {
  it("thẻ thường: mọi kiểu đồng ý; thẻ tiếp tục/đề xuất: cần động từ", () => {
    for (const s of ["ừ", "ok", "đồng ý", "làm đi"]) expect(judge(s, normal).kind, s).toBe("allow");
    for (const a of [resume, propose]) {
      expect(judge("làm đi", a).kind).toBe("allow");
      expect(judge("đồng ý", a).kind).toBe("allow");
      expect(judge("ừ", a)).toEqual({ kind: "refused", why: "weak" });
    }
    expect(judge("tiếp tục", resume).kind).toBe("allow");
  });
  it("thẻ nguy hiểm: chỉ đồng ý / xác nhận / cho phép", () => {
    for (const s of ["đồng ý", "xác nhận", "cho phép"]) expect(judge(s, shell), s).toMatchObject({ kind: "allow" });
    for (const s of ["ừ", "ok", "có", "làm đi", "ok làm luôn", "tiếp tục", "go ahead"]) expect(judge(s, shell), s).toEqual({ kind: "refused", why: "weak" });
  });
  it("xóa / gửi / trả tiền: phải nói kèm đúng loại việc, một tiếng 'đồng ý' (tivi, người bên cạnh) không đủ", () => {
    for (const a of [send, del, buy]) for (const s of ["đồng ý", "xác nhận", "cho phép", "ừ", "làm đi", "confirm", "allow"]) expect(judge(s, a), `${a.category} ${s}`).toEqual({ kind: "refused", why: "category" });
    for (const [s, a] of [["đồng ý xóa", del], ["cho phép gỡ", del], ["confirm delete", del], ["đồng ý gửi", send], ["confirm send", send], ["đồng ý mua", buy], ["xác nhận thanh toán", buy], ["confirm purchase", buy]] as const) expect(judge(s, a).kind, s).toBe("allow");
    expect(judge("đồng ý xóa", send)).toEqual({ kind: "refused", why: "category" });
    expect(judge("đồng ý gửi", del)).toEqual({ kind: "refused", why: "category" });
    expect(judge("đồng ý xóa", normal)).toEqual({ kind: "refused", why: "weak" });
    expect(judge("thôi", del)).toEqual({ kind: "deny", stop: false });
  });
  it("'tiếp tục' chỉ trả lời thẻ tạm dừng: thẻ đang chặn việc thì không tính, đề xuất trong trò chuyện thì là câu nói thường", () => {
    for (const a of [normal, propose, del, permAsk([{ permId: 1, tool: "Write", summary: "x", danger: false }])!]) expect(judge("tiếp tục", a).kind, a.id).toBe("refused");
    for (const a of [chatAsk("m", [0], ["computer"]), chatAsk("m", [0], ["reminder"]), appAsk(SHOWN)]) expect(judge("tiếp tục", a), a.id).toEqual({ kind: "none" });
  });
  it("đề xuất trong trò chuyện giao việc (thao tác máy, làm việc thật): chỉ đồng ý / xác nhận / cho phép", () => {
    for (const type of ["computer", "work", "agent", "steer"]) {
      const a = chatAsk("m", [0, 1], ["reminder", type]);
      expect(a.tier, type).toBe("strict");
      for (const s of ["làm đi", "ừ", "go ahead"]) expect(judge(s, a), s).toEqual({ kind: "refused", why: "weak" });
      expect(judge("đồng ý", a).kind).toBe("allow");
    }
    expect(chatAsk("m", [0], ["reminder"]).tier).toBe("easy");
  });
  it("mic nhỏ (lowTrust): 'đồng ý' rõ chữ vẫn duyệt được thẻ vô hại, không duyệt được thẻ nào khác", () => {
    const easy = chatAsk("m", [0], ["reminder"]);
    for (const a of [easy, appAsk(SHOWN)]) {
      expect(judge("đồng ý", a, { lowTrust: true }).kind, a.id).toBe("allow");
      expect(judge("ừ", a, { lowTrust: true }), a.id).toEqual({ kind: "refused", why: "low-trust" });
    }
    for (const a of [normal, shell, chatAsk("m", [0], ["computer"])]) expect(judge("đồng ý", a, { lowTrust: true }), a.id).toEqual({ kind: "refused", why: "low-trust" });
  });
  it("thẻ chỉ bấm nút: không lời nào duyệt được, từ chối thì được", () => {
    const a = cuAsk(prompt({ risk: "high", reasons: ["high:password"] }));
    for (const s of ["đồng ý", "xác nhận", "cho phép", "ừ"]) expect(judge(s, a)).toEqual({ kind: "refused", why: "button" });
    expect(judge("thôi", a)).toEqual({ kind: "deny", stop: false });
  });
  it("chống đồng ý giả: thẻ khác, quá sớm, đuôi tiếng loa, nói chen, nghe không chắc", () => {
    expect(judge("đồng ý", normal, { askId: null })).toEqual({ kind: "refused", why: "stale" });
    expect(judge("đồng ý", normal, { askId: "cu:cu-truoc" })).toEqual({ kind: "refused", why: "stale" });
    expect(judge("đồng ý", normal, { startedAt: SHOWN - 500 })).toEqual({ kind: "refused", why: "early" });
    expect(judge("đồng ý", normal, { startedAt: SHOWN + APPROVE_ARM_MS - 1 })).toEqual({ kind: "refused", why: "early" });
    expect(judge("đồng ý", normal, { startedAt: SHOWN + APPROVE_ARM_MS }).kind).toBe("allow");
    expect(judge("đồng ý", normal, { ttsEndedAt: SHOWN + 1000 - TTS_TAIL_MS + 1 })).toEqual({ kind: "refused", why: "echo" });
    expect(judge("đồng ý", normal, { ttsEndedAt: Infinity })).toEqual({ kind: "refused", why: "echo" });
    expect(judge("đồng ý", normal, { ttsEndedAt: SHOWN + 1000 - TTS_TAIL_MS }).kind).toBe("allow");
    expect(judge("đồng ý", normal, { overlapTts: true })).toEqual({ kind: "refused", why: "echo" });
    expect(judge("đồng ý", normal, { bargeIn: true })).toEqual({ kind: "refused", why: "barge-in" });
    expect(judge("đồng ý", normal, { lowTrust: true })).toEqual({ kind: "refused", why: "low-trust" });
  });
  it("từ chối là hướng an toàn: nói chen/nghe không chắc vẫn từ chối, nhưng phải đúng thẻ đã thấy", () => {
    expect(judge("thôi", normal, { bargeIn: true, lowTrust: true, startedAt: SHOWN })).toEqual({ kind: "deny", stop: false });
    expect(judge("dừng lại", normal)).toEqual({ kind: "deny", stop: true });
    expect(judge("thôi", normal, { askId: null })).toEqual({ kind: "refused", why: "stale" });
  });
  it("câu không phải trả lời thì xử lý như thường", () => {
    for (const s of ["mở Chrome", "mấy giờ rồi", "đồng ý không", "tôi chưa đồng ý đâu nhé nhưng mà"]) expect(judge(s, normal), s).toEqual({ kind: "none" });
  });
  it("câu hỏi 'Mở X nhé?' là lời nói, không phải thẻ: không có độ trễ bấm nhầm nhưng vẫn phải sau tiếng loa", () => {
    const a = appAsk(SHOWN);
    expect(judge("ừ", a, { startedAt: SHOWN + 10 }).kind).toBe("allow");
    expect(judge("ừ", a, { startedAt: SHOWN - 10 })).toEqual({ kind: "refused", why: "early" });
    expect(judge("ừ", a, { lowTrust: true })).toEqual({ kind: "refused", why: "low-trust" });
  });
  it("captureFloor: sau cả độ trễ thẻ lẫn đuôi tiếng loa", () => {
    expect(captureFloor(normal, SHOWN, -Infinity)).toBe(SHOWN + APPROVE_ARM_MS);
    expect(captureFloor(normal, SHOWN, SHOWN + 5000)).toBe(SHOWN + 5000 + TTS_TAIL_MS);
    expect(captureFloor(appAsk(SHOWN), SHOWN, -Infinity)).toBe(SHOWN);
  });
});

describe("planAnswerTurn: tự mở MỘT lượt nghe để trả lời", () => {
  const base: PlanIn = { ask: normal, live: false, voiceReady: true, lastVoiceAt: 1000, now: 2000, tries: 0, allowed: 1, micIdle: true, speaking: false, busy: false, dictating: false };
  it("chỉ khi vừa nói bằng giọng, mic rảnh, chưa mở cho thẻ này", () => {
    expect(planAnswerTurn(base)).toBe("listen");
    expect(planAnswerTurn({ ...base, micIdle: false })).toBe("wait");
    expect(planAnswerTurn({ ...base, speaking: true })).toBe("wait");
    expect(planAnswerTurn({ ...base, busy: true })).toBe("wait");
  });
  it("thẻ nguy hiểm không cần nói kèm loại việc, đề xuất mở phiên, đề xuất giao việc: app không tự mở mic", () => {
    for (const ask of [shell, propose, chatAsk("m", [0], ["computer"]), permAsk([{ permId: 1, tool: "Bash", summary: "ls", danger: false }])]) expect(planAnswerTurn({ ...base, ask }), ask!.id).toBe("no");
    for (const ask of [del, send, buy, resume, normal, chatAsk("m", [0], ["reminder"])]) expect(planAnswerTurn({ ...base, ask }), ask.id).toBe("listen");
  });
  it("không mở: nói trực tiếp (vòng nghe tự lo), gõ chữ, lần nói đã lâu, thẻ chỉ bấm nút, đã hết lượt", () => {
    expect(planAnswerTurn({ ...base, live: true })).toBe("no");
    expect(planAnswerTurn({ ...base, lastVoiceAt: 0 })).toBe("no");
    expect(planAnswerTurn({ ...base, now: base.lastVoiceAt + VOICE_RECENT_MS + 1 })).toBe("no");
    expect(planAnswerTurn({ ...base, ask: null })).toBe("no");
    expect(planAnswerTurn({ ...base, ask: cuAsk(prompt({ risk: "high", reasons: ["high:uac"] })) })).toBe("no");
    expect(planAnswerTurn({ ...base, voiceReady: false })).toBe("no");
    expect(planAnswerTurn({ ...base, dictating: true })).toBe("no");
    expect(planAnswerTurn({ ...base, tries: 1 })).toBe("no");
  });
});

describe("containsApprovalPhrase: chữ app đọc to về một thẻ không được chứa lời duyệt", () => {
  it("nhận ra lời duyệt nằm giữa câu", () => {
    for (const s of ["Nói “đồng ý” nhé", "bạn bấm Xác nhận từng thẻ", "bạn cứ làm đi", "Say “yes” now", "Có một việc"]) expect(containsApprovalPhrase(s), s).toBe(true);
    for (const s of ["Một thao tác đang chờ bạn trả lời.", "Mở Zalo nhé?"]) expect(containsApprovalPhrase(s), s).toBe(false);
  });
});

describe("phần đệm trước lượt nghe và lời nhắc", () => {
  const cu: VoiceAsk = { id: "cu:p1", source: "cu", tier: "easy" };
  it("không lấy lại âm thanh trước lúc thẻ hiện + 700 ms hay trước khi loa im", () => {
    expect(clampPreMs(600, 10_000, null, 0, -Infinity)).toBe(600);
    expect(clampPreMs(600, 10_000, cu, 0, -Infinity)).toBe(600);
    expect(clampPreMs(600, 10_000, cu, 9_100, -Infinity)).toBe(200);
    expect(clampPreMs(600, 10_000, cu, 9_900, -Infinity)).toBe(0);
    expect(clampPreMs(600, 10_000, cu, 0, 9_600)).toBe(100);
    expect(clampPreMs(600, 10_000, cu, 0, Infinity)).toBe(0);
  });
  it("lượt đang nghe có phải mở lại cho thẻ này không", () => {
    const turn = (o: Partial<HeardTurn>): HeardTurn => ({ askId: "cu:p1", startedAt: 5_000, bargeIn: false, overlapTts: false, ttsEndedAt: -Infinity, ...o });
    expect(needsNewTurn(turn({}), cu, 1_000)).toBe(false);
    expect(needsNewTurn(turn({ askId: null }), cu, 1_000)).toBe(true);
    expect(needsNewTurn(turn({ askId: "cu:p0" }), cu, 1_000)).toBe(true);
    expect(needsNewTurn(turn({ startedAt: 1_200 }), cu, 1_000)).toBe(true);
    expect(needsNewTurn(turn({ bargeIn: true }), cu, 1_000)).toBe(true);
    expect(needsNewTurn(turn({ overlapTts: true }), cu, 1_000)).toBe(true);
  });
  it("yêu cầu gần nhất là bằng giọng: chỉ trong 10 phút; gõ chữ (0) thì không", () => {
    expect(voiceRecently(0, 1_000)).toBe(false);
    expect(voiceRecently(500, 1_000)).toBe(true);
    expect(voiceRecently(1, 1 + VOICE_RECENT_MS + 1)).toBe(false);
  });
  it("lời nhắc đọc to theo loại thẻ; đề xuất trong trò chuyện và câu hỏi mở ứng dụng không đọc thêm", () => {
    expect(noticeKey(cu)).toBe("voiceCardAsk");
    expect(noticeKey({ ...cu, tier: "explicit" })).toBe("voiceCardAsk");
    expect(noticeKey({ ...cu, tier: "strict" })).toBe("voiceCardDanger");
    expect(noticeKey({ ...cu, tier: "button" })).toBe("voiceCardButton");
    expect(noticeKey({ ...cu, tier: "explicit", resume: true })).toBe("voiceCardResume");
    expect(noticeKey({ id: "perm:1", source: "perm", tier: "explicit" })).toBe("voiceCardAsk");
    expect(noticeKey({ id: "chat:m:0", source: "chat", tier: "easy" })).toBeNull();
    expect(noticeKey({ id: "app:1", source: "app", tier: "easy" })).toBeNull();
  });
});

describe("thẻ xóa dữ liệu / định dạng / kéo thả / công cụ ngoài nguy hiểm: một tiếng 'đồng ý' trơn không đủ", () => {
  it("thả tệp cần 'đồng ý gửi'; xóa vĩnh viễn, đóng mất dữ liệu, gõ lệnh phá hủy cần 'đồng ý xóa'", () => {
    for (const [reasons, category, ok] of [[["high:drop"], "send", "đồng ý gửi"], [["high:data-loss"], "delete", "đồng ý xóa"], [["high:shell", "high:danger-text"], "delete", "đồng ý xóa"], [["high:data-loss", "high:send"], "send", "đồng ý gửi"]] as const) {
      const ask = cuAsk(prompt({ risk: "high", reasons: [...reasons] }));
      expect(ask, reasons.join()).toMatchObject({ tier: "strict", category });
      expect(judge("đồng ý", ask), reasons.join()).toEqual({ kind: "refused", why: "category" });
      expect(judge(ok, ask).kind, reasons.join()).toBe("allow");
    }
  });
  it("công cụ ngoài có tên chuyển tiền / hủy / thực thi: chỉ bấm nút; tên chỉ đọc thì không bị vạ lây", () => {
    const tier = (tool: string) => permAsk([{ permId: 1, tool, summary: "x", danger: false }])!.tier;
    for (const t of ["mcp__bank__transfer", "wallet__withdraw", "db__drop_table", "db__execute_sql", "fs__destroy", "store__purge", "disk__wipe", "apps__uninstall", "auth__revoke_token", "github__merge_pull_request", "zalo__nhan_tin", "mail__dispatch", "shop·chargeCard", "db·truncateTable", "bank·chuyen_tien"]) expect(tier(t), t).toBe("button");
    for (const t of ["dropbox·list_folder", "bank·list_transfers", "claude_ai_Gmail·search_threads", "codex-network"]) expect(tier(t), t).toBe("strict");
  });
});

describe("câu hỏi lại kiểu tivi không phải lời đồng ý", () => {
  it("'anh đồng ý chứ', 'bạn đồng ý nhé' là đang hỏi người khác", () => {
    for (const s of ["Anh đồng ý chứ", "Bạn đồng ý nhé", "chị cho phép chứ.", "bạn xác nhận nha", "em đồng ý chứ", "các bạn đồng ý chứ"]) expect(cardReply(s)?.type, s).not.toBe("yes");
    for (const s of ["đồng ý nhé", "tôi đồng ý nhé", "em đồng ý", "đồng ý nha bạn", "đồng ý chứ", "cho phép đi bạn ơi"]) expect(cardReply(s)?.type, s).toBe("yes");
  });
});
