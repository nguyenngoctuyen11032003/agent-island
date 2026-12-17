/**
 * Prompt 14.3, gạch 1–3 (M10 sec-pair): TẤN CÔNG THẬT vào mã ghép, TLS và nonce.
 * Lõi thật + kho tệp thật (thư mục tạm) + TLS tự ký thật + máy chủ HTTPS thật trên 127.0.0.1 cổng 0. Chỉ đồng hồ là giả (tua thời gian).
 */
import { afterEach, describe, expect, it } from "vitest";
import { createHash } from "node:crypto";
import { connect as netConnect } from "node:net";
import { connect as tlsConnect, type TLSSocket } from "node:tls";
import { createPairingCore, NONCE_TTL_MS, CLOCK_BACK_TOLERANCE_MS } from "../../src/core/pairing";
import { PAIR_LOCKOUT_MS, PAIR_MAX_FAILS, PAIRING_CODE_TTL_MS } from "../../src/core/m7-types";
import { HOLD_MS } from "../../src/main/phone/server";
import { systemRandomBytes } from "../../src/main/phone/store";
import { dangerPerm, makeRig, perm, sha256Hex, waitFor, type Rig } from "./sec-rig";

let rig: Rig | null = null;
afterEach(async () => { await rig?.stop(); rig = null; });

const decide = (r: Rig, d: { id: string; secret: string }, body: Record<string, unknown>) => r.call("POST", "/decide", { headers: r.auth(d), body });
const wrongCode = (c: string) => (c === "000000" ? "111111" : "000000");

describe("1. mã ghép: ngẫu nhiên (CSPRNG), dùng một lần, hết hạn 2 phút", () => {
  it("mã 6 chữ số lấy từ CSPRNG của hệ điều hành: phân bố đều, không lặp bất thường", () => {
    // Kho bộ nhớ: test này không cần (và không được) ghi ra đĩa.
    const mem = { devices: [] as never[], loadDevices: () => [], saveDevices: () => {}, appendLog: () => {}, readLog: () => [], clearLog: () => 0, pruneLog: () => {} };
    const c = createPairingCore({ store: mem, randomBytes: systemRandomBytes, now: () => 1 });
    const N = 3000;
    const counts = Array<number>(10).fill(0);
    const seen = new Map<string, number>();
    for (let i = 0; i < N; i++) {
      const { code } = c.startPairing(1);
      expect(code).toMatch(/^\d{6}$/);
      for (const ch of code) counts[Number(ch)]!++;
      seen.set(code, (seen.get(code) ?? 0) + 1);
    }
    const total = N * 6, exp = total / 10;
    const chi = counts.reduce((a, x) => a + (x - exp) ** 2 / exp, 0);
    // 9 bậc tự do; ngưỡng 45 ứng với xác suất dương tính giả ~ 1e-6 (không phải test "flaky" mà là bất biến thống kê).
    expect(chi).toBeLessThan(45);
    // Sinh nhật: kỳ vọng ~ N²/(2·10⁶) ≈ 4,5 cặp trùng; 40 là rất dư.
    const dup = [...seen.values()].reduce((a, x) => a + (x - 1), 0);
    expect(dup).toBeLessThan(40);
  });

  it("dùng đúng MỘT lần: mã dùng lại bị từ chối, không sinh thiết bị thứ hai", async () => {
    rig = await makeRig();
    const code = await rig.openPairing();
    const a = await rig.call("POST", "/pair", { body: { code, name: "A" } });
    expect(a.status).toBe(200);
    const b = await rig.call("POST", "/pair", { body: { code, name: "B" } });
    expect(b.status).toBe(409);
    expect(b.json.error).toBe("no-pairing");
    expect(rig.core.listDevices()).toHaveLength(1);
    expect(b.text).not.toContain(a.json.secret as string);
  });

  it("mã còn sống đúng 2 phút: còn 1 ms thì dùng được, đủ 2 phút thì 'hết hạn', sau 10 phút không còn tiết lộ gì", async () => {
    rig = await makeRig();
    // (a) 1 ms trước hạn
    let code = await rig.openPairing();
    rig.clock.t += PAIRING_CODE_TTL_MS - 1;
    expect((await rig.call("POST", "/pair", { body: { code } })).status).toBe(200);
    // (b) đúng hạn: gõ ĐÚNG mã nhưng trễ → 410 expired
    code = await rig.openPairing();
    rig.clock.t += PAIRING_CODE_TTL_MS;
    const late = await rig.call("POST", "/pair", { body: { code } });
    expect(late.status).toBe(410);
    expect(late.json.error).toBe("expired");
    expect(rig.core.listDevices()).toHaveLength(1);
    // (c) quá 10 phút: không còn nhớ mã cũ → chỉ báo chung chung (không xác nhận mã từng đúng)
    rig.clock.t += 10 * 60_000 + 1;
    const stale = await rig.call("POST", "/pair", { body: { code } });
    expect(stale.json.error).not.toBe("expired");
    expect(rig.core.pairingState(rig.clock.t).code).toBeUndefined();
  });

  it("ĐOÁN MÃ: sau 5 lần sai nguồn bị khóa 5 phút, kể cả khi lần sau gõ đúng; hết khóa thì ghép lại được", async () => {
    rig = await makeRig({ limits: { badPerMinute: 1000 } });
    let code = await rig.openPairing();
    for (let i = 0; i < PAIR_MAX_FAILS - 1; i++) expect((await rig.call("POST", "/pair", { body: { code: wrongCode(code) } })).status).toBe(403);
    const fifth = await rig.call("POST", "/pair", { body: { code: wrongCode(code) } });
    expect(fifth.status).toBe(429);
    expect(typeof fifth.json.lockedUntil).toBe("number");
    const right = await rig.call("POST", "/pair", { body: { code } });
    expect(right.status).toBe(429); // đúng mã nhưng đang khóa
    expect(rig.core.listDevices()).toHaveLength(0);
    expect(rig.logs().some((l) => l.kind === "lockout")).toBe(true);
    // mã đã hết hạn trong lúc khóa; sau khóa mở phiên mới và ghép bình thường
    rig.clock.t += PAIR_LOCKOUT_MS + 1;
    code = await rig.openPairing();
    expect((await rig.call("POST", "/pair", { body: { code } })).status).toBe(200);
  });

  it("ĐOÁN MÃ phân tán nhiều nguồn (3 địa chỉ, mỗi nguồn dưới ngưỡng khóa): tổng 10 lần sai hủy mã, mã đúng sau đó vô dụng", async () => {
    rig = await makeRig({ netmask: "255.0.0.0", limits: { badPerMinute: 1000 } });
    const code = await rig.openPairing();
    const bad = wrongCode(code);
    const plan: Array<[string, number]> = [["127.0.0.1", 4], ["127.0.0.2", 3], ["127.0.0.3", 3]];
    for (const [src, n] of plan) {
      for (let i = 0; i < n; i++) {
        const r = await rig.call("POST", "/pair", { body: { code: bad }, localAddress: src });
        expect(r.status).toBe(403); // chưa nguồn nào bị khóa (mỗi nguồn < 5)
      }
    }
    expect(rig.core.pairingState(rig.clock.t).code).toBeUndefined(); // mã đã bị hủy
    const lateRight = await rig.call("POST", "/pair", { body: { code }, localAddress: "127.0.0.4" });
    expect(lateRight.status).not.toBe(200);
    expect(rig.core.listDevices()).toHaveLength(0);
  });

  it("nhiều thiết bị cùng thử MÃ ĐÚNG cùng lúc: đúng một thiết bị được ghép", async () => {
    rig = await makeRig({ netmask: "255.0.0.0" });
    const code = await rig.openPairing();
    const srcs = ["127.0.0.1", "127.0.0.2", "127.0.0.3", "127.0.0.4"];
    const rs = await Promise.all(srcs.map((s, i) => rig!.call("POST", "/pair", { body: { code, name: `Máy ${i}` }, localAddress: s })));
    expect(rs.filter((r) => r.status === 200)).toHaveLength(1);
    expect(rig.core.listDevices()).toHaveLength(1);
    const winner = rs.find((r) => r.status === 200)!;
    for (const r of rs) if (r !== winner) expect(r.text).not.toContain(winner.json.secret as string);
  });
});

describe("2. sau ghép: khóa riêng từng thiết bị; TLS có ghim; không HTTP trần", () => {
  it("mỗi thiết bị có bí mật 256-bit riêng; bí mật của máy này không dùng được cho id của máy kia; đĩa chỉ có băm", async () => {
    rig = await makeRig();
    const a = await rig.pairDevice("A");
    const b = await rig.pairDevice("B");
    expect(a.secret).not.toBe(b.secret);
    expect(a.id).not.toBe(b.id);
    expect(a.secret).toMatch(/^[A-Za-z0-9_-]{43}$/); // 32 byte base64url
    expect((await rig.call("GET", "/perms", { headers: rig.auth(a) })).status).toBe(200);
    expect((await rig.call("GET", "/perms", { headers: rig.auth(b) })).status).toBe(200);
    expect((await rig.call("GET", "/perms", { headers: { "x-device-id": a.id, authorization: `Bearer ${b.secret}` } })).status).toBe(401);
    const disk = rig.rawDevicesFile();
    expect(disk).not.toContain(a.secret);
    expect(disk).not.toContain(b.secret);
    expect(disk).toContain(sha256Hex("agent-island/pair/v1/secret\0" + a.secret)); // chỉ băm có tiền tố tách miền
    // bí mật không nằm ở bất kỳ tệp nào trong thư mục dữ liệu (nhật ký, chứng chỉ, cổng…)
    expect(rig.rawLogFile()).not.toContain(a.secret);
  });

  it("socket thật là TLS: HTTP trần gửi vào cổng KHÔNG nhận được phản hồi HTTP, và bị ghi nhật ký", async () => {
    rig = await makeRig();
    await rig.openPairing();
    const port = rig.port();
    const got = await new Promise<Buffer>((resolve, reject) => {
      const s = netConnect({ host: "127.0.0.1", port }, () => s.write(`GET / HTTP/1.1\r\nHost: 127.0.0.1:${port}\r\n\r\n`));
      const chunks: Buffer[] = [];
      s.on("data", (c) => chunks.push(c));
      s.on("close", () => resolve(Buffer.concat(chunks)));
      s.on("error", reject);
      setTimeout(() => s.destroy(), 3000).unref();
    });
    expect(got.toString("latin1").startsWith("HTTP/")).toBe(false); // không có HTTP trần
    await waitFor(() => rig!.logs().some((l) => l.kind === "reject" && /TLS/.test(l.detail ?? "")), 3000, "nhật ký bắt tay TLS");
  });

  it("TLS ≥ 1.2: máy khách chỉ biết TLS 1.0/1.1 không bắt tay được; kết nối thường thương lượng TLS 1.2/1.3", async () => {
    rig = await makeRig();
    await rig.openPairing();
    const port = rig.port();
    const ok = await new Promise<TLSSocket>((resolve, reject) => {
      const s = tlsConnect({ host: "127.0.0.1", port, rejectUnauthorized: false }, () => resolve(s));
      s.on("error", reject);
    });
    expect(["TLSv1.2", "TLSv1.3"]).toContain(ok.getProtocol());
    ok.destroy();
    const old = await new Promise<string>((resolve) => {
      let s: TLSSocket;
      try {
        s = tlsConnect({ host: "127.0.0.1", port, rejectUnauthorized: false, minVersion: "TLSv1", maxVersion: "TLSv1.1", ciphers: "DEFAULT:@SECLEVEL=0" }, () => { resolve("connected:" + s.getProtocol()); s.destroy(); });
      } catch (e) { return resolve("local-refused"); } // OpenSSL cục bộ không chịu đưa TLS 1.1 ra: máy khách kiểu này cũng không tồn tại
      s.on("error", (e) => resolve("error:" + (e as NodeJS.ErrnoException).code));
      setTimeout(() => { s.destroy(); resolve("timeout"); }, 3000).unref();
    });
    // Trên Node 24 + Windows kết quả thật là "error:ERR_SSL_TLSV1_ALERT_PROTOCOL_VERSION" (máy chủ từ chối); "local-refused" chỉ khi OpenSSL cục bộ không đưa TLS 1.1 ra.
    expect(old.startsWith("connected")).toBe(false);
  });

  it("GHIM: dấu vân tay island hiển thị == chứng chỉ máy chủ thật; ghim đúng vào được, ghim sai bị chặn; không CA công cộng nào tin chứng chỉ này", async () => {
    rig = await makeRig();
    await rig.openPairing();
    const port = rig.port();
    const shown = (rig.ctrl.status().certFingerprint ?? "").replace(/\s/g, "").toLowerCase();
    expect(shown).toMatch(/^[0-9a-f]{64}$/);

    // Cách ghim chuẩn với Node: tắt kiểm CA (chứng chỉ tự ký không có CA) rồi tự so băm chứng chỉ ngay sau bắt tay.
    const pinned = (expected: string) => new Promise<{ ok: boolean; err?: string }>((resolve) => {
      const s = tlsConnect({ host: "127.0.0.1", port, rejectUnauthorized: false }, () => {
        const ok = sha256Der(s.getPeerCertificate().raw) === expected;
        resolve(ok ? { ok: true } : { ok: false, err: "PIN_MISMATCH" });
        s.destroy();
      });
      s.on("error", (e) => resolve({ ok: false, err: e.message }));
    });
    expect((await pinned(shown)).ok).toBe(true);
    const wrong = await pinned("00".repeat(32));
    expect(wrong.ok).toBe(false);
    expect(wrong.err).toBe("PIN_MISMATCH");

    // Không ghim, không rejectUnauthorized:false → chứng chỉ tự ký không được tin (không có neo tin cậy nào khác ngoài việc ghim).
    const strict = await new Promise<string>((resolve) => {
      const s = tlsConnect({ host: "127.0.0.1", port, rejectUnauthorized: true }, () => { resolve("trusted"); s.destroy(); });
      s.on("error", (e) => resolve((e as NodeJS.ErrnoException).code ?? e.message));
    });
    expect(strict).toMatch(/SELF_SIGNED|UNABLE_TO_VERIFY|CERT/);

    // Trang phục vụ qua đúng kênh đó chứa đúng dấu vân tay (người dùng so với island)
    const page = await rig.call("GET", "/");
    expect(page.peerFp.replace(/:/g, "").toLowerCase()).toBe(shown);
    expect(page.text.replace(/\s/g, "").toLowerCase()).toContain(shown);
  });
});

const sha256Der = (b: Buffer) => createHash("sha256").update(b).digest("hex");

describe("3. mỗi yêu cầu duyệt có nonce + hạn ngắn (lõi thật)", () => {
  it("PHÁT LẠI đúng yêu cầu đã bắt được (cùng nonce, cùng thân): lần hai bị từ chối, chỉ quyết định MỘT lần", async () => {
    rig = await makeRig();
    rig.perms.consume = false; // giữ yêu cầu lại: ép kiểm tra nonce chứ không phải "yêu cầu đã biến mất"
    const d = await rig.pairDevice();
    const n = await rig.nonce(d, 1);
    const body = { permId: 1, decision: "allow", nonce: n };
    expect((await decide(rig, d, body)).status).toBe(200);
    const replay = await decide(rig, d, body);
    expect(replay.status).toBe(403);
    expect(replay.json.error).toBe("nonce");
    expect(rig.perms.decided).toEqual([[1, "allow"]]);
    expect(rig.logs().some((l) => l.kind === "reject" && /nonce/.test(l.detail ?? ""))).toBe(true);
  });

  it("nonce lạ / sai kiểu / quá dài / của yêu cầu khác / của thiết bị khác đều bị từ chối; nonce thật vẫn dùng được sau đó", async () => {
    rig = await makeRig();
    rig.perms.consume = false;
    rig.perms.items = [perm({ id: 1 }), perm({ id: 2 })];
    const a = await rig.pairDevice("A");
    const b = await rig.pairDevice("B");
    const nA1 = await rig.nonce(a, 1);
    const nB1 = await rig.nonce(b, 1);
    const nA2 = await rig.nonce(a, 2);
    for (const bad of ["AAAAAAAAAAAAAAAAAAAAAA", "", "x".repeat(200), null, 12345, ["a"], { n: 1 }]) {
      const r = await decide(rig, a, { permId: 1, decision: "allow", nonce: bad });
      expect(r.status).toBe(403);
    }
    expect((await decide(rig, a, { permId: 1, decision: "allow", nonce: nA2 })).status).toBe(403); // nonce của yêu cầu #2 dùng cho #1
    expect((await decide(rig, a, { permId: 1, decision: "allow", nonce: nB1 })).status).toBe(403); // nonce của thiết bị B
    expect(rig.perms.decided).toEqual([]);
    expect((await decide(rig, a, { permId: 1, decision: "allow", nonce: nA1 })).status).toBe(200);
    expect(rig.perms.decided).toEqual([[1, "allow"]]);
  });

  it("nonce sống đúng 30 giây theo đồng hồ MÁY CHỦ: còn 1 ms dùng được, đủ 30 s thì hết", async () => {
    rig = await makeRig();
    rig.perms.consume = false;
    const d = await rig.pairDevice();
    const n1 = await rig.nonce(d, 1);
    rig.clock.t += NONCE_TTL_MS - 1;
    expect((await decide(rig, d, { permId: 1, decision: "deny", nonce: n1 })).status).toBe(200);
    const n2 = await rig.nonce(d, 1);
    rig.clock.t += NONCE_TTL_MS;
    const late = await decide(rig, d, { permId: 1, decision: "deny", nonce: n2 });
    expect(late.status).toBe(403);
    expect(rig.perms.decided).toEqual([[1, "deny"]]);
  });

  it("nonce mới thay nonce cũ của cùng (thiết bị, yêu cầu): nonce cũ vô hiệu", async () => {
    rig = await makeRig();
    rig.perms.consume = false;
    const d = await rig.pairDevice();
    const n1 = await rig.nonce(d, 1);
    const n2 = await rig.nonce(d, 1);
    expect((await decide(rig, d, { permId: 1, decision: "allow", nonce: n1 })).status).toBe(403);
    expect((await decide(rig, d, { permId: 1, decision: "allow", nonce: n2 })).status).toBe(200);
  });

  it("YÊU CẦU QUÁ HẠN: hook đã hết giờ thì không còn thấy và không quyết định được dù nonce còn hạn", async () => {
    rig = await makeRig();
    const d = await rig.pairDevice();
    rig.perms.items = [perm({ id: 1, expiresAt: rig.clock.t + 5000 })];
    expect(((await rig.call("GET", "/perms", { headers: rig.auth(d) })).json.items as unknown[]).length).toBe(1);
    const n = await rig.nonce(d, 1);
    rig.clock.t += 5001;
    expect(((await rig.call("GET", "/perms", { headers: rig.auth(d) })).json.items as unknown[]).length).toBe(0);
    const r = await decide(rig, d, { permId: 1, decision: "allow", nonce: n });
    expect(r.status).toBe(409);
    expect(rig.perms.decided).toEqual([]);
  });

  it("ĐỒNG HỒ LỆCH (điện thoại): máy chủ chỉ tin đồng hồ của chính nó, mọi tiêu đề/trường giờ do điện thoại gửi bị bỏ qua", async () => {
    rig = await makeRig();
    const d = await rig.pairDevice();
    const n = await rig.nonce(d, 1);
    const skew = { date: "Mon, 01 Jan 1990 00:00:00 GMT", "x-client-time": "0", "x-timestamp": String(Date.now() + 10 * 365 * 86_400_000) };
    const r = await rig.call("POST", "/decide", { headers: { ...rig.auth(d), ...skew }, body: { permId: 1, decision: "allow", nonce: n, ts: 0, clientTime: 4102444800000, expiresAt: 4102444800000 } });
    expect(r.status).toBe(200);
  });

  it("ĐỒNG HỒ LỆCH (máy chủ bị chỉnh LÙI 1 giờ): nonce cấp trước đó không được sống thêm 1 giờ", async () => {
    rig = await makeRig();
    rig.perms.consume = false;
    const d = await rig.pairDevice();
    const n = await rig.nonce(d, 1);
    rig.clock.t -= 60 * 60_000;
    const r = await decide(rig, d, { permId: 1, decision: "allow", nonce: n });
    expect(r.status).toBe(403);
    expect(rig.perms.decided).toEqual([]);
  });

  it("lõi: nhích lùi nhỏ (≤ dung sai, kiểu NTP) không làm hỏng nonce; lùi lớn thì mã ghép cũng hết hạn", () => {
    const mem = { loadDevices: () => [], saveDevices: () => {}, appendLog: () => {}, readLog: () => [], clearLog: () => 0, pruneLog: () => {} };
    let t = 1_000_000;
    const c = createPairingCore({ store: mem, randomBytes: systemRandomBytes, now: () => t });
    const { code } = c.startPairing(t);
    const r = c.redeem(code, "192.168.1.9", "x", t);
    if (!r.ok) throw new Error("redeem");
    const g = c.issueNonce(r.device.id, 5, t);
    expect(c.consumeNonce(r.device.id, 5, g.nonce, t - CLOCK_BACK_TOLERANCE_MS)).toBe(true);
    const g2 = c.issueNonce(r.device.id, 5, t);
    expect(c.consumeNonce(r.device.id, 5, g2.nonce, t - CLOCK_BACK_TOLERANCE_MS - 1)).toBe(false);
    const c2 = createPairingCore({ store: mem, randomBytes: systemRandomBytes, now: () => t });
    const open = c2.startPairing(t);
    expect(c2.pairingState(t - 3_600_000).code).toBeUndefined();
    const late = c2.redeem(open.code, "192.168.1.9", "x", t - 3_600_000);
    expect(late.ok).toBe(false);
  });
});

describe("7. lệnh nguy hiểm: không bao giờ duyệt bằng MỘT chạm (lõi thật)", () => {
  it("allowDanger TẮT (mặc định sản phẩm: tắt): 'cho phép' bị chặn ở mọi đường; 'từ chối' một chạm vẫn được", async () => {
    rig = await makeRig({ settings: { allowDanger: false } });
    rig.perms.consume = false;
    rig.perms.items = [dangerPerm()];
    const d = await rig.pairDevice();
    const list = (await rig.call("GET", "/perms", { headers: rig.auth(d) })).json;
    expect((list.items as Array<{ mode: string }>)[0]!.mode).toBe("deny");
    expect(list.allowDanger).toBe(false);
    // một chạm
    let n = await rig.nonce(d, 7);
    expect((await decide(rig, d, { permId: 7, decision: "allow", nonce: n })).json.error).toBe("danger-disabled");
    // cố đi đường giữ nút
    n = await rig.nonce(d, 7);
    expect((await rig.call("POST", "/hold", { headers: rig.auth(d), body: { permId: 7, nonce: n } })).json.error).toBe("danger-disabled");
    n = await rig.nonce(d, 7);
    expect((await decide(rig, d, { permId: 7, decision: "allow", nonce: n, hold: true })).json.error).toBe("danger-disabled");
    expect(rig.perms.decided).toEqual([]);
    n = await rig.nonce(d, 7);
    expect((await decide(rig, d, { permId: 7, decision: "deny", nonce: n })).status).toBe(200);
    expect(rig.perms.decided).toEqual([[7, "deny"]]);
  });

  it("allowDanger BẬT: một chạm vẫn bị chặn; phải /hold rồi giữ ≥ 1,5 s; bỏ qua /hold, nhả sớm, giữ quá lâu, phát lại đều thất bại", async () => {
    rig = await makeRig({ settings: { allowDanger: true } });
    rig.perms.consume = false;
    rig.perms.items = [dangerPerm()];
    const d = await rig.pairDevice();
    const A = rig.auth(d);
    expect(((await rig.call("GET", "/perms", { headers: A })).json.items as Array<{ mode: string }>)[0]!.mode).toBe("hold");

    // một chạm (không hold)
    let n = await rig.nonce(d, 7);
    expect((await decide(rig, d, { permId: 7, decision: "allow", nonce: n })).status).toBe(403);
    // nhảy cóc: nonce thường kèm hold:true, không qua /hold
    n = await rig.nonce(d, 7);
    expect((await decide(rig, d, { permId: 7, decision: "allow", nonce: n, hold: true })).json.error).toBe("hold-required");
    // nhả sớm
    n = await rig.nonce(d, 7);
    const h1 = await rig.call("POST", "/hold", { headers: A, body: { permId: 7, nonce: n } });
    expect(h1.status).toBe(200);
    rig.clock.t += HOLD_MS - 1;
    expect((await decide(rig, d, { permId: 7, decision: "allow", nonce: h1.json.nonce, hold: true })).json.error).toBe("hold-short");
    // giữ quá lâu (30 s)
    n = await rig.nonce(d, 7);
    const h2 = await rig.call("POST", "/hold", { headers: A, body: { permId: 7, nonce: n } });
    rig.clock.t += 30_001;
    expect((await decide(rig, d, { permId: 7, decision: "allow", nonce: h2.json.nonce, hold: true })).status).toBe(403);
    expect(rig.perms.decided).toEqual([]);
    // đúng quy trình
    n = await rig.nonce(d, 7);
    const h3 = await rig.call("POST", "/hold", { headers: A, body: { permId: 7, nonce: n } });
    rig.clock.t += HOLD_MS;
    const ok = await decide(rig, d, { permId: 7, decision: "allow", nonce: h3.json.nonce, hold: true });
    expect(ok.status).toBe(200);
    expect(rig.perms.decided).toEqual([[7, "allow"]]);
    // phát lại gói đã bắt
    expect((await decide(rig, d, { permId: 7, decision: "allow", nonce: h3.json.nonce, hold: true })).status).toBe(403);
    expect(rig.perms.decided).toHaveLength(1);
  });

  it("tắt allowDanger GIỮA lúc đang giữ nút: bước quyết định bị chặn ngay", async () => {
    rig = await makeRig({ settings: { allowDanger: true } });
    rig.perms.items = [dangerPerm()];
    const d = await rig.pairDevice();
    const n = await rig.nonce(d, 7);
    const h = await rig.call("POST", "/hold", { headers: rig.auth(d), body: { permId: 7, nonce: n } });
    rig.clock.t += HOLD_MS;
    rig.settings.allowDanger = false;
    expect((await decide(rig, d, { permId: 7, decision: "allow", nonce: h.json.nonce, hold: true })).json.error).toBe("danger-disabled");
    expect(rig.perms.decided).toEqual([]);
  });

  it("câu hỏi, kế hoạch, lệnh bị cắt: luôn 'trả lời trên máy tính', không cấp nonce, không quyết định được", async () => {
    rig = await makeRig({ settings: { allowDanger: true } });
    rig.perms.items = [perm({ id: 1, tool: "ExitPlanMode" }), perm({ id: 2, truncated: true }), dangerPerm({ id: 3, truncated: true })];
    const d = await rig.pairDevice();
    for (const id of [1, 2, 3]) {
      expect((await rig.call("POST", "/nonce", { headers: rig.auth(d), body: { permId: id } })).json.error).toBe("pc");
      expect((await decide(rig, d, { permId: id, decision: "allow", nonce: "x" })).status).toBe(409);
    }
    expect(rig.perms.decided).toEqual([]);
  });
});
