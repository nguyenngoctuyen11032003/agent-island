import { afterEach, describe, expect, it } from "vitest";
import { runInNewContext, Script } from "node:vm";
import type { PermissionView } from "../../src/core/types";
import { PHONE_CONFIRM_TTL_MS, PhoneLink, phoneAnswerable, phoneConfirmable, phoneView, PHONE_CLIENT_LOGIC } from "../../src/main/phone";

const perm = (o: Partial<PermissionView> & { expiresAt?: number } = {}): PermissionView => ({ id: 1, sessionId: "s", tool: "Bash", target: "npm test", detail: "npm test", danger: false, createdAt: 0, ...o });

class Broker {
  items: Array<PermissionView & { expiresAt?: number }> = [perm()];
  decided: Array<[number, string, unknown]> = [];
  list() { return this.items; }
  decide(id: number, d: "allow" | "deny", opts?: unknown) {
    if (!this.items.some((p) => p.id === id)) return false;
    this.decided.push([id, d, opts]);
    this.items = this.items.filter((p) => p.id !== id);
    return true;
  }
}
let link: PhoneLink | null = null;
afterEach(() => { link?.stop(); link = null; });
const open = async (broker = new Broker(), opts: ConstructorParameters<typeof PhoneLink>[3] = {}) => {
  link = new PhoneLink(broker, () => true, () => "127.0.0.1", opts);
  const info = await link.start();
  return { broker, base: info.url };
};
const post = (base: string, route: string, body: unknown) => fetch(base + route, { method: "POST", body: typeof body === "string" ? body : JSON.stringify(body) });
const DANGER = { id: 7, danger: true, detail: "rm -rf build", target: "rm -rf build", dangerInfo: { dangerous: true, categories: ["mass-delete"] as never } };

describe("phoneView: lệnh đã che bí mật, lý do, hạn", () => {
  it("che bí mật trong lệnh (phòng thủ lần hai, dù broker đã che)", () => {
    const v = phoneView([perm({ detail: "curl -H 'Authorization: Bearer abcdef1234567890abcdef' https://x" })]);
    expect(v[0]!.what).not.toContain("abcdef1234567890abcdef");
  });
  it("lệnh nguy hiểm: cờ danger + lý do (nhóm), vẫn trả lời được (xác nhận hai bước), không phải 'pc'", () => {
    const v = phoneView([perm(DANGER)])[0]!;
    expect(v).toMatchObject({ id: 7, danger: true, reasons: ["mass-delete"], pc: false });
  });
  it("kế hoạch / câu hỏi / bị cắt: trả lời trên PC", () => {
    const v = phoneView([perm({ tool: "ExitPlanMode" }), perm({ id: 2, truncated: true }), perm({ id: 3, danger: true, truncated: true })]);
    expect(v.map((x) => x.pc)).toEqual([true, true, true]);
  });
  it("ttl = thời gian còn lại (ms) tính từ expiresAt; không âm", () => {
    const v = phoneView([perm({ expiresAt: 10_000 }), perm({ id: 2, expiresAt: 100 })], 4_000);
    expect(v[0]!.ttl).toBe(6_000);
    expect(v[1]!.ttl).toBe(0);
  });
  it("nhãn môi trường đi kèm", () => { expect(phoneView([perm({ envLabel: "WSL: Ubuntu" })])[0]!.env).toBe("WSL: Ubuntu"); });
  it("phoneAnswerable/phoneConfirmable phân vai rõ", () => {
    expect(phoneAnswerable(perm())).toBe(true);
    expect(phoneAnswerable(perm(DANGER))).toBe(false);
    expect(phoneConfirmable(perm(DANGER))).toBe(true);
    expect(phoneConfirmable(perm())).toBe(false);
    expect(phoneConfirmable(perm({ ...DANGER, truncated: true }))).toBe(false);
    expect(phoneConfirmable(perm({ ...DANGER, questions: [] as never }))).toBe(false);
    expect(phoneConfirmable(perm({ ...DANGER, tool: "ExitPlanMode" }))).toBe(false);
  });
});

describe("điện thoại: lệnh nguy hiểm cần xác nhận hai bước", () => {
  const danger = () => { const b = new Broker(); b.items = [perm(DANGER)]; return b; };

  it("allow thiếu nonce bị từ chối (403), broker không bị gọi", async () => {
    const { broker, base } = await open(danger());
    expect((await post(base, "/decide", { id: 7, decision: "allow" })).status).toBe(403);
    expect(broker.decided).toEqual([]);
  });

  it("nonce rác / của yêu cầu khác / sai kiểu bị từ chối", async () => {
    const b = danger(); b.items.push(perm({ ...DANGER, id: 8 }));
    const { broker, base } = await open(b);
    const n8 = (await (await post(base, "/confirm", { id: 8 })).json()).nonce as string;
    for (const nonce of ["abc", "", n8 /* gắn với id 8 */, 123, null, [n8], { n: n8 }]) {
      expect((await post(base, "/decide", { id: 7, decision: "allow", nonce })).status, JSON.stringify(nonce)).toBe(403);
    }
    expect(broker.decided).toEqual([]);
  });

  it("luồng đúng: /confirm cấp nonce (kèm hạn 20 s) → /decide allow có nonce được 200 và broker nhận by=phone", async () => {
    const { broker, base } = await open(danger());
    const r = await post(base, "/confirm", { id: 7 });
    expect(r.status).toBe(200);
    const j = await r.json();
    expect(typeof j.nonce).toBe("string");
    expect(j.nonce.length).toBeGreaterThanOrEqual(16);
    expect(j.ttl).toBe(PHONE_CONFIRM_TTL_MS);
    expect(PHONE_CONFIRM_TTL_MS).toBe(20_000);
    expect((await post(base, "/decide", { id: 7, decision: "allow", nonce: j.nonce })).status).toBe(200);
    expect(broker.decided).toEqual([[7, "allow", { by: "phone" }]]);
  });

  it("nonce dùng một lần: lần hai (phát lại) bị từ chối ngay cả khi yêu cầu còn đó", async () => {
    const b = danger();
    let decideReturns = false; // broker từ chối lần đầu → yêu cầu còn, nonce vẫn phải bị đốt
    b.decide = () => decideReturns;
    const { base } = await open(b);
    const { nonce } = await (await post(base, "/confirm", { id: 7 })).json();
    expect((await post(base, "/decide", { id: 7, decision: "allow", nonce })).status).toBe(409);
    decideReturns = true;
    expect((await post(base, "/decide", { id: 7, decision: "allow", nonce })).status).toBe(403);
  });

  it("nonce hết hạn (đồng hồ giả) bị từ chối", async () => {
    let now = 1_000_000;
    const { broker, base } = await open(danger(), { now: () => now });
    const { nonce } = await (await post(base, "/confirm", { id: 7 })).json();
    now += PHONE_CONFIRM_TTL_MS - 1;
    // còn trong hạn: không tiêu thụ ở đây (kiểm bằng lần sau)
    now += 2;
    expect((await post(base, "/decide", { id: 7, decision: "allow", nonce })).status).toBe(403);
    expect(broker.decided).toEqual([]);
  });

  it("nonce còn hạn ở giây 19", async () => {
    let now = 5_000;
    const { broker, base } = await open(danger(), { now: () => now });
    const { nonce } = await (await post(base, "/confirm", { id: 7 })).json();
    now += 19_000;
    expect((await post(base, "/decide", { id: 7, decision: "allow", nonce })).status).toBe(200);
    expect(broker.decided).toHaveLength(1);
  });

  it("xin nonce mới thì nonce cũ của cùng yêu cầu vô hiệu", async () => {
    const { broker, base } = await open(danger());
    const a = (await (await post(base, "/confirm", { id: 7 })).json()).nonce;
    const b = (await (await post(base, "/confirm", { id: 7 })).json()).nonce;
    expect((await post(base, "/decide", { id: 7, decision: "allow", nonce: a })).status).toBe(403);
    expect((await post(base, "/decide", { id: 7, decision: "allow", nonce: b })).status).toBe(200);
    expect(broker.decided).toHaveLength(1);
  });

  it("từ chối (deny) lệnh nguy hiểm bằng một chạm, không cần nonce", async () => {
    const { broker, base } = await open(danger());
    expect((await post(base, "/decide", { id: 7, decision: "deny" })).status).toBe(200);
    expect(broker.decided).toEqual([[7, "deny", { by: "phone" }]]);
  });

  it("/confirm bị từ chối cho yêu cầu không nguy hiểm, bị cắt, kế hoạch, không tồn tại, hoặc khi đã tắt duyệt", async () => {
    const b = new Broker();
    b.items = [perm(), perm({ ...DANGER, id: 2, truncated: true }), perm({ ...DANGER, id: 3, tool: "ExitPlanMode" })];
    let on = true;
    link = new PhoneLink(b, () => on, () => "127.0.0.1");
    const { url } = await link.start();
    for (const id of [1, 2, 3, 99, "x", -1]) expect((await post(url, "/confirm", { id })).status, String(id)).toBe(409);
    b.items.push(perm(DANGER));
    on = false;
    expect((await post(url, "/confirm", { id: 7 })).status).toBe(409);
  });

  it("yêu cầu đã biến mất (hook hết giờ/đã trả lời ở terminal) thì nonce vô dụng: 409, không gọi broker", async () => {
    const { broker, base } = await open(danger());
    const { nonce } = await (await post(base, "/confirm", { id: 7 })).json();
    broker.items = [];
    expect((await post(base, "/decide", { id: 7, decision: "allow", nonce })).status).toBe(409);
    expect(broker.decided).toEqual([]);
  });

  it("allow không nguy hiểm vẫn một chạm (không cần nonce), nonce thừa bị bỏ qua", async () => {
    const { broker, base } = await open();
    expect((await post(base, "/decide", { id: 1, decision: "allow", nonce: "thừa" })).status).toBe(200);
    expect(broker.decided).toEqual([[1, "allow", { by: "phone" }]]);
  });

  it("/confirm: JSON hỏng/mảng/null → 400 hoặc 409, không ném lỗi", async () => {
    const { base } = await open(danger());
    for (const b of ["{bad", "[]", "null", "42", ""]) expect([400, 409], b).toContain((await post(base, "/confirm", b)).status);
    expect((await fetch(base + "/confirm")).status).toBe(405);
  });
});

describe("tùy chọn tắt cho phép lệnh nguy hiểm từ điện thoại", () => {
  it("allowDanger=false: lệnh nguy hiểm chỉ từ chối được; /confirm và allow bị 409 (như trước M6)", async () => {
    const b = new Broker(); b.items = [perm(DANGER)];
    const { base } = await open(b, { allowDanger: () => false });
    expect((await (await fetch(base + "/list")).json())[0].pc).toBe(true);
    expect((await post(base, "/confirm", { id: 7 })).status).toBe(409);
    expect((await post(base, "/decide", { id: 7, decision: "allow" })).status).toBe(409);
    expect(b.decided).toEqual([]);
    expect((await post(base, "/decide", { id: 7, decision: "deny" })).status).toBe(200);
    expect(b.decided).toEqual([[7, "deny", { by: "phone" }]]);
  });
});

describe("điện thoại: yêu cầu tự biến mất khi hết hạn", () => {
  it("/list bỏ yêu cầu đã quá expiresAt dù broker chưa kịp dọn; kèm ttl", async () => {
    let now = 1_000;
    const b = new Broker();
    b.items = [perm({ id: 1, expiresAt: 5_000 }), perm({ id: 2, expiresAt: 1_500 })];
    const { base } = await open(b, { now: () => now });
    let list = await (await fetch(base + "/list")).json();
    expect(list.map((x: { id: number; ttl: number }) => [x.id, x.ttl])).toEqual([[1, 4_000], [2, 500]]);
    now = 2_000;
    list = await (await fetch(base + "/list")).json();
    expect(list.map((x: { id: number }) => x.id)).toEqual([1]);
  });
  it("/decide cho yêu cầu đã quá hạn → 409, broker không bị gọi", async () => {
    let now = 1_000;
    const b = new Broker(); b.items = [perm({ expiresAt: 1_500 })];
    const { base } = await open(b, { now: () => now });
    now = 1_600;
    expect((await post(base, "/decide", { id: 1, decision: "allow" })).status).toBe(409);
    expect(b.decided).toEqual([]);
  });
});

describe("trang điện thoại", () => {
  const getPage = async (accept = "vi") => {
    const { base } = await open();
    return (await fetch(base, { headers: { "accept-language": accept } })).text();
  };
  it("biên dịch được, không dùng innerHTML/eval; chỉ textContent", async () => {
    const html = await getPage();
    const script = /<script>([\s\S]*)<\/script>/.exec(html)![1]!;
    expect(() => new Script(script)).not.toThrow();
    expect(html).not.toMatch(/innerHTML|outerHTML|insertAdjacentHTML|document\.write|eval\(/);
    expect(html).toContain("textContent");
  });
  it("có chuỗi vi/en cho hết hạn, xác nhận, nhóm nguy hiểm và thông báo", async () => {
    const vi = await getPage("vi"), en = await getPage("en");
    for (const k of ["mass-delete", "force-push", "pipe-to-shell", "permission-change", "write-outside", "read-secret", "network-out", "system-config", "obfuscated", "too-long"]) {
      expect(vi, k).toContain(`"${k}"`); expect(en, k).toContain(`"${k}"`);
    }
    expect(vi).toContain("Xác nhận"); expect(en).toContain("Confirm");
    expect(vi).toContain("hết hạn"); expect(en).toContain("expired");
    expect(vi).toContain("Notification"); expect(vi).toContain("vibrate");
  });
  it("có vùng aria-live cho yêu cầu mới và nút ≥ 44px", async () => {
    const html = await getPage();
    expect(html).toContain('aria-live="polite"');
    expect(html).toMatch(/height:\s*4[4-9]px|min-height:\s*4[4-9]px/);
  });
});

/** Logic thuần của trang (chạy được ngoài trình duyệt). */
describe("trang điện thoại: reconcile (logic thuần, chạy trong vm)", () => {
  const L = runInNewContext(`${PHONE_CLIENT_LOGIC}; ({ reconcile, fmtLeft })`) as {
    reconcile(cards: unknown[], items: unknown[], now: number, keepMs: number): { cards: Array<Record<string, unknown>>; fresh: number[] };
    fmtLeft(ms: number): string;
  };
  const it1 = (id: number, extra: Record<string, unknown> = {}) => ({ id, tool: "Bash", what: "npm test", pc: false, ...extra });

  it("yêu cầu mới → fresh; không đổi → không fresh", () => {
    let r = L.reconcile([], [it1(1)], 0, 8000);
    expect(r.fresh).toEqual([1]);
    r = L.reconcile(r.cards, [it1(1)], 2000, 8000);
    expect(r.fresh).toEqual([]);
  });
  it("yêu cầu biến mất khỏi danh sách → thẻ chuyển 'hết hạn' (vô hiệu), giữ keepMs rồi xóa", () => {
    let r = L.reconcile([], [it1(1), it1(2)], 0, 8000);
    r = L.reconcile(r.cards, [it1(2)], 2000, 8000);
    expect(r.cards.map((c) => [c.id, c.gone])).toEqual([[2, false], [1, true]]);
    r = L.reconcile(r.cards, [it1(2)], 2000 + 7999, 8000);
    expect(r.cards.map((c) => c.id)).toEqual([2, 1]);
    r = L.reconcile(r.cards, [it1(2)], 2000 + 8001, 8000);
    expect(r.cards.map((c) => c.id)).toEqual([2]);
  });
  it("còn trong danh sách nhưng quá hạn theo đồng hồ máy (ttl hết) → coi là hết hạn", () => {
    let r = L.reconcile([], [it1(1, { ttl: 3000 })], 0, 8000);
    expect(r.cards[0]!.gone).toBe(false);
    r = L.reconcile(r.cards, [it1(1, { ttl: 1000 })], 2500, 8000);
    expect(r.cards[0]!.gone).toBe(false);
    r = L.reconcile(r.cards, [it1(1, { ttl: 1000 })], 3600, 8000);
    expect(r.cards[0]!.gone).toBe(true);
  });
  it("trạng thái bước xác nhận được giữ qua lần làm mới", () => {
    let r = L.reconcile([], [it1(1, { danger: true })], 0, 8000);
    r.cards[0]!.stage = "confirm"; r.cards[0]!.nonce = "n";
    r = L.reconcile(r.cards, [it1(1, { danger: true })], 2000, 8000);
    expect(r.cards[0]).toMatchObject({ stage: "confirm", nonce: "n" });
  });
  it("fmtLeft: m:ss, không âm", () => {
    expect([L.fmtLeft(0), L.fmtLeft(-5), L.fmtLeft(590_000), L.fmtLeft(61_000), L.fmtLeft(1)]).toEqual(["0:00", "0:00", "9:50", "1:01", "0:01"]);
  });
});
