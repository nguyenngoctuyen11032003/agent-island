import { createHash } from "node:crypto";
import { describe, expect, it } from "vitest";
import {
  classifySensitivity, DEDUPE_WINDOW_MS, findMergeTarget, logicalSourceOf, luhnValid, mergeInto, normalize, PREVIEW_MAX,
  sameMessage, sha256Hex, sourceLabel, stableId, textNormOf, type DedupeShape, type MergeTarget, type NormalizedItem,
} from "../../src/core/inbox-normalize";
import type { RawInboxItem } from "../../src/core/inbox-types";
import { mulberry32 } from "./helpers/source-contract";

const NOW = Date.UTC(2026, 11, 17, 8, 0, 0);
const raw = (p: Partial<RawInboxItem> = {}): RawInboxItem => ({
  sourceId: "windows-toast", channel: "windows-toast", routeHint: "Zalo.App", kind: "message", receivedAt: NOW,
  senderName: "Nguyễn Văn An", title: "Nguyễn Văn An", body: "Chiều nay họp lúc 3 giờ nhé", ...p,
});
function ok(r: RawInboxItem, now = Math.max(NOW, r.receivedAt)): NormalizedItem {
  const res = normalize(r, { now });
  if (!res.ok) throw new Error(`bị từ chối: ${res.code}`);
  return res.item;
}

describe("sha256Hex (thuần TS, không node:crypto)", () => {
  it("khớp node:crypto với chuỗi rỗng, ASCII, tiếng Việt, dài nhiều khối", () => {
    const r = mulberry32(7);
    const samples = ["", "abc", "v1|windows-toast|x", "Nguyễn Văn Ánh 🎉", "a".repeat(55), "a".repeat(56), "a".repeat(64), "b".repeat(1000)];
    for (let i = 0; i < 50; i++) samples.push(Array.from({ length: Math.floor(r() * 300) }, () => String.fromCharCode(32 + Math.floor(r() * 0x2000))).join(""));
    for (const s of samples) expect(sha256Hex(s), JSON.stringify(s.slice(0, 20))).toBe(createHash("sha256").update(s, "utf8").digest("hex"));
  });
});

describe("stableId (mục 6.2)", () => {
  it("có externalId: sha256('v1|'+sourceId+'|'+externalId) cắt 128 bit hex", () => {
    const want = createHash("sha256").update("v1|windows-toast|Zalo.App|42|1700000000000").digest("hex").slice(0, 32);
    expect(stableId("windows-toast", "Zalo.App|42|1700000000000")).toBe(want);
    expect(want).toMatch(/^[0-9a-f]{32}$/);
  });
  it("không có externalId: theo người gửi + nội dung + giây nhận; ổn định và phân biệt", () => {
    const a = stableId("s", { senderKey: "k1", textKey: "t1", receivedAt: 1_000_400 });
    expect(stableId("s", { senderKey: "k1", textKey: "t1", receivedAt: 1_000_900 })).toBe(a); // cùng giây
    expect(stableId("s", { senderKey: "k1", textKey: "t1", receivedAt: 1_001_000 })).not.toBe(a);
    expect(stableId("s", { senderKey: "k2", textKey: "t1", receivedAt: 1_000_400 })).not.toBe(a);
    expect(stableId("s2", { senderKey: "k1", textKey: "t1", receivedAt: 1_000_400 })).not.toBe(a);
  });
  it("normalize: cùng raw ⇒ cùng id (lũy đẳng); id có externalId không phụ thuộc thời điểm", () => {
    const r1 = raw({ externalId: "Zalo.App|7|123" });
    expect(ok(r1).id).toBe(ok({ ...r1, receivedAt: NOW + 5000 }).id);
    expect(ok(raw()).id).toBe(ok(raw()).id);
    expect(ok(raw()).id).not.toBe(ok(raw({ body: "khác" })).id);
  });
});

describe("route, logicalSource, nhãn", () => {
  it("route = sourceId (+ AUMID với toast)", () => {
    expect(ok(raw()).route).toBe("windows-toast|Zalo.App");
    expect(ok(raw({ sourceId: "gmail:acc_1", channel: "api", routeHint: undefined })).route).toBe("gmail:acc_1");
    expect(ok(raw({ sourceId: "gmail:acc_1", channel: "api", routeHint: "" })).route).toBe("gmail:acc_1");
  });
  it("ánh xạ AUMID → nguồn logic; logicalSource tường minh thắng; nguồn API lấy tiền tố sourceId", () => {
    const cases: Array<[string, string]> = [
      ["Zalo.App", "zalo"], ["com.squirrel.Teams.Teams", "teams"], ["MSTeams_8wekyb3d8bbwe!MSTeams", "teams"],
      ["TelegramDesktop.TelegramDesktop", "telegram"], ["com.squirrel.slack.slack", "slack"], ["com.squirrel.Discord.Discord", "discord"],
      ["5319275A.WhatsAppDesktop_cv1g1gvanyjgm!App", "whatsapp"], ["Microsoft.YourPhone_8wekyb3d8bbwe!App", "phone-link"],
      ["Microsoft.OutlookForWindows_8wekyb3d8bbwe!Microsoft.OutlookforWindows", "outlook"], ["Chrome", "browser"], ["MSEdge", "browser"],
      ["Some.Unknown.App", "app:some.unknown.app"],
    ];
    for (const [aumid, want] of cases) expect(logicalSourceOf({ sourceId: "windows-toast", channel: "windows-toast", routeHint: aumid }), aumid).toBe(want);
    expect(logicalSourceOf({ sourceId: "windows-toast", channel: "windows-toast", routeHint: "Chrome", logicalSource: "gmail" })).toBe("gmail");
    expect(logicalSourceOf({ sourceId: "gmail:acc_k3x9", channel: "api" })).toBe("gmail");
    expect(logicalSourceOf({ sourceId: "calendar", channel: "ical" })).toBe("calendar");
    expect(sourceLabel("zalo")).toBe("Zalo");
    expect(sourceLabel("app:some.unknown.app")).toBe("some.unknown.app");
  });
});

describe("thời gian", () => {
  it("kẹp receivedAt ≤ now + 60 s; giữ sourceTs nguyên", () => {
    const n = ok(raw({ receivedAt: NOW + 3_600_000, sourceTs: NOW + 3_600_000 }), NOW);
    expect(n.receivedAt).toBe(NOW + 60_000);
    expect(n.futureClamped).toBe(true);
    expect(n.sourceTs).toBe(NOW + 3_600_000);
    expect(ok(raw({ receivedAt: NOW + 59_000 }), NOW).receivedAt).toBe(NOW + 59_000);
    expect(ok(raw({ receivedAt: NOW - 5000 })).futureClamped).toBe(false);
    expect(ok(raw()).capturedAt).toBe(NOW);
  });
  it("từ chối dữ liệu hỏng có mã lý do (không ném)", () => {
    expect(normalize(raw({ sourceId: "" }), { now: NOW })).toEqual({ ok: false, code: "bad-source" });
    expect(normalize(raw({ receivedAt: Number.NaN }), { now: NOW })).toEqual({ ok: false, code: "bad-time" });
    expect(normalize(raw({ kind: "nope" as never }), { now: NOW })).toEqual({ ok: false, code: "bad-kind" });
    expect(normalize(raw({ channel: "fax" as never }), { now: NOW })).toEqual({ ok: false, code: "bad-channel" });
    expect(normalize(raw({ title: "", body: "", senderName: undefined }), { now: NOW })).toEqual({ ok: false, code: "empty" });
  });
});

describe("cuộc trò chuyện và người gửi", () => {
  it("có conversationKey ⇒ exact; toast không có ⇒ derived từ AUMID + tiêu đề; id cuộc trò chuyện ổn định", () => {
    const a = ok(raw({ sourceId: "telegram:acc_1", channel: "api", routeHint: undefined, conversationKey: "chat-9", conversationKind: "group" }));
    expect(a.conversation).toMatchObject({ externalKey: "chat-9", keyQuality: "exact", kind: "group" });
    expect(a.conversation!.id).toBe(stableId("telegram:acc_1", "chat-9"));
    const t = ok(raw());
    expect(t.conversation!.keyQuality).toBe("derived");
    expect(t.conversation!.kind).toBe("unknown");
    expect(ok(raw({ title: "NGUYEN VAN AN", body: "khác" })).conversation!.id).toBe(t.conversation!.id); // fold tiêu đề
    expect(ok(raw({ title: "Trần Thị B", senderName: "Trần Thị B" })).conversation!.id).not.toBe(t.conversation!.id);
  });
  it("khóa người gửi: fold(tên)|fold(handle); key là băm có khóa tiêm được", () => {
    const n = ok(raw({ senderHandle: "An@Mail.com" }));
    expect(n.sender!.norm).toBe("nguyen van an|an@mail.com");
    const r = normalize(raw(), { now: NOW, keyedHash: (p, d) => `${p}:${d.length}` });
    if (!r.ok) throw new Error();
    expect(r.item.sender!.key).toBe(`sender:${"nguyen van an|".length}`);
    expect(r.item.dedupeKey.startsWith("dedupe:")).toBe(true);
  });
});

describe("textNorm (mục 6.1)", () => {
  it("fold, bỏ dấu ba chấm cuối, gộp khoảng trắng, 48 ký tự đầu; bỏ tiêu đề trùng tên người gửi", () => {
    expect(textNormOf({ title: "Nguyễn Văn An", body: "Chiều  nay HỌP…", senderName: "Nguyễn Văn An" })).toBe("chieu nay hop");
    expect(textNormOf({ title: "Báo cáo", body: "xong rồi...", senderName: "An" })).toBe("bao cao xong roi");
    expect(textNormOf({ body: "x".repeat(100) })).toHaveLength(48);
  });
  it("preview ≤ 200 ký tự, đã redact; title đã redact", () => {
    const n = ok(raw({ body: "chữ ".repeat(200) }));
    expect(n.preview.length).toBeLessThanOrEqual(PREVIEW_MAX);
    expect(n.preview.endsWith("…")).toBe(true);
    // Chữ có bí mật (redact đổi được) bị coi là nhạy cảm: rỗng hẳn thay vì chỉ che một phần.
    const s = ok(raw({ body: "link https://x.y/?sig=SIGVALUE123 nhé" }));
    expect(s.sensitivity).toBe("credential");
    expect(JSON.stringify(s)).not.toContain("SIGVALUE123");
  });
});

describe("sameMessage / findMergeTarget (P7)", () => {
  const toast = (p: Partial<RawInboxItem> = {}) => ok(raw({ sourceId: "windows-toast", channel: "windows-toast", routeHint: "Chrome", logicalSource: "gmail", senderName: "Bình", title: "Bình", body: "Hợp đồng đã ký, anh xem file đính kèm giúp em trước 5 giờ chiều nay nhé…", ...p }));
  const api = (p: Partial<RawInboxItem> = {}) => ok(raw({ sourceId: "gmail:acc_1", channel: "api", routeHint: undefined, logicalSource: "gmail", externalId: "m1", senderName: "Bình", title: undefined, body: "Hợp đồng đã ký, anh xem file đính kèm giúp em trước 5 giờ chiều nay nhé. Cảm ơn anh rất nhiều.", ...p }));

  it("khác đường, cùng người, cùng tiền tố 48, ≤ 90 s ⇒ gộp; 91 s ⇒ không; đối xứng", () => {
    const a = toast(), b = api({ receivedAt: NOW + 90_000 });
    expect(sameMessage(a, b)).toBe(true);
    expect(sameMessage(b, a)).toBe(true);
    expect(sameMessage(a, api({ receivedAt: NOW + 91_000 }))).toBe(false);
    expect(sameMessage(a, api({ receivedAt: NOW - 90_000 }))).toBe(true);
    expect(DEDUPE_WINDOW_MS).toBe(90_000);
  });
  it("toast bị cắt '…' gộp được với bản API đủ chữ", () => {
    expect(toast().textNorm).toBe(api().textNorm);
  });
  it("cùng đường không bao giờ gộp (hai tin 'ok' thật)", () => {
    const a = ok(raw({ body: "ok" })), b = ok(raw({ body: "ok", receivedAt: NOW + 2000 }));
    expect(a.id).not.toBe(b.id);
    expect(sameMessage(a, b)).toBe(false);
  });
  it("khác người gửi ⇒ không; khác nguồn logic ⇒ không", () => {
    expect(sameMessage(toast(), api({ senderName: "Cường" }))).toBe(false);
    expect(sameMessage(toast(), api({ logicalSource: "outlook" }))).toBe(false);
  });
  it("tin nhạy cảm không bao giờ gộp", () => {
    const a = toast({ body: "Mã OTP của bạn là 482913" }), b = api({ body: "Mã OTP của bạn là 482913" });
    expect(a.sensitivity).toBe("otp");
    expect(sameMessage(a, b)).toBe(false);
  });
  it("bắc cầu A–B–C: so với item SỚM nhất, C cách A 160 s không gộp", () => {
    const A: DedupeShape = { ...toast(), receivedAt: NOW };
    const B = { ...api(), receivedAt: NOW + 80_000 };
    const C = { ...ok(raw({ sourceId: "imap:acc_2", channel: "imap", routeHint: undefined, logicalSource: "gmail", senderName: "Bình", title: undefined, body: api().textNorm })), receivedAt: NOW + 160_000 };
    expect(findMergeTarget([A], B)?.id).toBe(A.id);
    // B đã gộp vào A (chỉ còn alias) ⇒ ứng viên của C chỉ là A
    expect(findMergeTarget([A], C)).toBeUndefined();
    // Nếu B là item riêng (khác đường với C) thì C gộp vào B
    expect(findMergeTarget([A, B], C)?.id).toBe(B.id);
  });
  it("findMergeTarget chọn item sớm nhất, xác định với thứ tự đầu vào bất kỳ (seed in khi lỗi)", () => {
    for (let seed = 1; seed <= 20; seed++) {
      const r = mulberry32(seed);
      const base = api();
      const cands: DedupeShape[] = Array.from({ length: 6 }, (_, i) => ({ ...toast(), id: `c${i}`, route: `r${i}`, receivedAt: NOW + Math.floor(r() * 180_000) - 90_000 }));
      const shuffled = [...cands].sort(() => r() - 0.5);
      expect(findMergeTarget(shuffled, base)?.id, `seed=${seed}`).toBe(findMergeTarget(cands, base)?.id);
    }
  });
});

describe("mergeInto (P8 phần thuần)", () => {
  const T = (p: Partial<MergeTarget> = {}): MergeTarget => ({
    id: "a", channels: ["windows-toast"], externalId: undefined, title: "Bình", preview: "Hợp đồng đã ký…", deepLink: { kind: "aumid", aumid: "Chrome" },
    kind: "message", actions: ["open"], state: "new", stateChangedAt: NOW, remind: { count: 0, nextAt: NOW + 900_000 }, ...p,
  });
  const inc = { id: "b", channel: "api" as const, externalId: "m1", title: "Hợp đồng", preview: "Hợp đồng đã ký, đầy đủ", deepLink: { kind: "uri" as const, uri: "https://mail.google.com/x" }, kind: "email" as const, actions: ["open", "reply"] as MergeTarget["actions"] };

  it("kênh giàu hơn thắng nội dung; channels hợp nhất, sắp xếp", () => {
    const m = mergeInto(T(), inc);
    expect(m.id).toBe("a");
    expect(m.channels).toEqual(["api", "windows-toast"]);
    expect(m.preview).toBe("Hợp đồng đã ký, đầy đủ");
    expect(m.kind).toBe("email");
    expect(m.contentId).toBe("b");
  });
  it("kênh kém hơn đến sau không thay nội dung", () => {
    const m = mergeInto(T({ channels: ["api"], preview: "đủ", contentId: "a" }), { ...inc, channel: "windows-toast", preview: "cắt…" });
    expect(m.preview).toBe("đủ");
    expect(m.channels).toEqual(["api", "windows-toast"]);
  });
  it("không hồi sinh item đã handled/dismissed; không nhân đôi nhắc lại", () => {
    for (const state of ["handled", "dismissed", "read"] as const) {
      const m = mergeInto(T({ state, stateChangedAt: NOW - 1, remind: { count: 2, nextAt: undefined } }), inc);
      expect(m.state).toBe(state);
      expect(m.stateChangedAt).toBe(NOW - 1);
      expect(m.remind).toEqual({ count: 2, nextAt: undefined });
    }
  });
  it("giao hoán về nội dung: hòa hạng ⇒ có externalId thắng, rồi id nhỏ hơn", () => {
    const x = { id: "x1", channel: "windows-toast" as const, externalId: undefined, title: "X", preview: "px", deepLink: { kind: "none" as const }, kind: "message" as const, actions: ["open"] as MergeTarget["actions"] };
    const y = { ...x, id: "x0", title: "Y", preview: "py" };
    const asTarget = (v: typeof x): MergeTarget => ({ ...v, channels: [v.channel], state: "new", stateChangedAt: NOW, remind: { count: 0 } });
    expect(mergeInto(asTarget(x), y).preview).toBe(mergeInto(asTarget(y), x).preview);
    expect(mergeInto(asTarget(x), y).preview).toBe("py");
    const z = { ...x, id: "z9", externalId: "e", preview: "pz" };
    expect(mergeInto(asTarget(x), z).preview).toBe("pz");
    expect(mergeInto(asTarget(z), x).preview).toBe("pz");
  });
});

describe("phân loại nhạy cảm (P12 phần phân loại)", () => {
  const SENSITIVE: Array<[string, string]> = [
    ["Mã OTP của bạn là 482913. Không chia sẻ cho ai.", "otp"],
    ["Your verification code is 739 104", "otp"],
    ["G-582039 is your Google verification code.", "otp"],
    ["Ma xac thuc giao dich: 55621", "otp"],
    ["Mã xác thực đăng nhập của bạn sẽ hết hạn sau 5 phút", "otp"],
    ["Mật khẩu mới của bạn là Abc@12345", "credential"],
    ["Your new password: hunter2!x", "credential"],
    ["Here is the key sk-proj-AAAAAAAAAAAAAAAAAAAAAAAA", "credential"],
    ["TK 0123456789 +1,500,000VND luc 08:00. SD: 12,300,000VND", "bank"],
    ["Biến động số dư: -250.000đ, số dư khả dụng 3.200.000đ", "bank"],
    ["Số tài khoản: 1903 4567 8901 23 Techcombank", "bank"],
    ["Card 4111 1111 1111 1111 was charged $20", "bank"],
    ["Your available balance is $1,204.33", "bank"],
    ["Vietcombank: +500,000VND tu NGUYEN VAN A", "bank"],
    ["MoMo: Bạn vừa nhận 200.000đ", "bank"],
    ["Kết quả xét nghiệm máu của bạn đã có tại bệnh viện", "health"],
    ["Your lab results are ready. Log in to view your diagnosis.", "health"],
  ];
  const BENIGN = [
    "Chiều nay họp lúc 3 giờ nhé", "Đơn hàng #12345 đã được giao", "Gọi lại cho anh số 0912 345 678",
    "Giá vé là 1.250.000đ nhé", "PR 4821 merged", "Phòng 1203 tầng 12", "ok", "Hẹn gặp lúc 14:30 ngày 16/12/2026",
    "Ảnh của bạn có 1234 lượt thích", "Build 20261217 passed", "mình đang giao dịch với khách bên kia, lát gọi lại",
    "Tối nay ăn ở quán gần ACB nhé", "chuyển qua momo cho tiện",
  ];
  it.each(SENSITIVE)("nhạy cảm #%#", (text, want) => {
    expect(classifySensitivity(text)).toBe(want);
  });
  it.each(BENIGN)("bình thường #%#", (text) => {
    expect(classifySensitivity(text)).toBe("none");
  });
  it("Luhn", () => {
    expect(luhnValid("4111111111111111")).toBe(true);
    expect(luhnValid("4111111111111112")).toBe(false);
  });
  it("từ khóa người dùng và app người dùng đánh dấu ⇒ user-marked; từ khóa mặc định giữ đúng loại", () => {
    expect(classifySensitivity("Hồ sơ ly hôn đã nộp", { sensitiveKeywords: ["ly hôn"] })).toBe("user-marked");
    expect(classifySensitivity("nhập mật khẩu đi", { sensitiveKeywords: ["mật khẩu"] })).toBe("credential");
    const r = normalize(raw({ routeHint: "VCB.Digibank", body: "Chào bạn" }), { now: NOW, sensitiveApps: ["vcb.digibank"] });
    expect(r.ok && r.item.sensitivity).toBe("user-marked");
  });
  it("property: tin nhạy cảm sinh ngẫu nhiên (vi+en) ⇒ title/preview rỗng, aiEligible=false, mã/chữ không nằm trong item", () => {
    const tpl = [
      (c: string) => `Mã OTP của bạn là ${c}. Hiệu lực 5 phút`, (c: string) => `Your one-time passcode is ${c}`,
      (c: string) => `${c} là mã xác minh tài khoản của bạn`, (c: string) => `Use ${c} as your login code`,
      (c: string) => `Mật khẩu tạm thời: Pw${c}!`, (c: string) => `STK ${c}${c} vừa nhận +2,000,000 VND`,
      (c: string) => `So du TK ${c}88: 12,000,000 VND`,
    ];
    for (let seed = 1; seed <= 200; seed++) {
      const r = mulberry32(seed);
      const code = String(Math.floor(r() * 900000) + 100000);
      const body = tpl[Math.floor(r() * tpl.length)]!(code);
      const res = normalize(raw({ body, title: "Ngân hàng XYZ", senderName: "Ngân hàng XYZ", externalId: r() < 0.5 ? `e${seed}` : undefined }), { now: NOW });
      expect(res.ok, `seed=${seed}`).toBe(true);
      if (!res.ok) continue;
      const it = res.item;
      expect(it.sensitivity, `seed=${seed} ${body}`).not.toBe("none");
      expect(it.aiEligible).toBe(false);
      expect(it.title).toBe("");
      expect(it.preview).toBe("");
      expect(it.textNorm.startsWith("[sensitive]")).toBe(true);
      const dump = JSON.stringify(it);
      expect(dump, `seed=${seed}`).not.toContain(code);
      expect(dump).not.toContain("Ngân hàng XYZ");
    }
  });
  it("OTP: mã chỉ trả ra riêng (RAM), có hạn 10 phút", () => {
    const r = normalize(raw({ body: "Mã OTP: 482913" }), { now: NOW });
    // issuer = người gửi do nguồn khai (fixture "Nguyễn Văn An"); M10: có nơi gửi thì trả kèm, không có thì để trống.
    expect(r.ok && r.secret).toEqual({ code: "482913", until: NOW + 600_000, issuer: "Nguyễn Văn An" });
    expect(r.ok && r.item.sensitiveUntil).toBe(NOW + 600_000);
    const anon = normalize(raw({ body: "Mã OTP: 482913", senderName: undefined, senderHandle: undefined }), { now: NOW });
    expect(anon.ok && anon.secret).toEqual({ code: "482913", until: NOW + 600_000, issuer: "Zalo" }); // không có người gửi → tên ứng dụng
    const generic = normalize(raw({ body: "Mã OTP: 482913", senderName: undefined, senderHandle: undefined, routeHint: undefined, sourceId: "windows-toast" }), { now: NOW });
    expect(generic.ok && generic.secret).toEqual({ code: "482913", until: NOW + 600_000 }); // kênh chung: không bịa nơi gửi
    const ttl = normalize(raw({ body: "Mã OTP: 482913" }), { now: NOW, codeTtlMs: 3 * 60_000 });
    expect(ttl.ok && ttl.secret?.until).toBe(NOW + 180_000);
    const plain = normalize(raw(), { now: NOW });
    expect(plain.ok && plain.secret).toBeUndefined();
    expect(plain.ok && plain.item.aiEligible).toBe(true);
  });
  it("deep link: chỉ scheme cho phép", () => {
    // uri bị cấm ⇒ bỏ, lùi về AUMID của toast (nếu có), không thì "none"
    expect(ok(raw({ deepLink: { kind: "uri", uri: "javascript:alert(1)" } })).deepLink).toEqual({ kind: "aumid", aumid: "Zalo.App" });
    const api = { sourceId: "gmail:acc_1", channel: "api" as const, routeHint: undefined };
    expect(ok(raw({ ...api, deepLink: { kind: "uri", uri: "javascript:alert(1)" } })).deepLink).toEqual({ kind: "none" });
    expect(ok(raw({ ...api, deepLink: { kind: "uri", uri: "file:///c:/x" } })).deepLink).toEqual({ kind: "none" });
    expect(ok(raw({ ...api, deepLink: { kind: "uri", uri: "data:text/html,x" } })).deepLink).toEqual({ kind: "none" });
    expect(ok(raw({ deepLink: { kind: "uri", uri: "https://x.y" } })).deepLink).toEqual({ kind: "uri", uri: "https://x.y" });
    expect(ok(raw({ deepLink: undefined })).deepLink).toEqual({ kind: "aumid", aumid: "Zalo.App" });
  });
});
