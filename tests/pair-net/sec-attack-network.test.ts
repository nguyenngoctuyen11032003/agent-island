/**
 * Prompt 14.3, gạch 4–6 và 8 (M10 sec-pair): thu hồi giữa phiên, phạm vi nghe, chống lạm dụng + nhật ký, máy lạ.
 * Cùng giàn thật với sec-attack-pairing.test.ts (lõi + kho tệp + TLS + máy chủ HTTPS thật trên 127.0.0.1, cổng 0).
 */
import { afterEach, describe, expect, it } from "vitest";
import { networkInterfaces } from "node:os";
import { connect as netConnect, type Socket } from "node:net";
import { connect as tlsConnect } from "node:tls";
import { Agent } from "node:https";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { PAIR_LOCKOUT_MS, PAIR_MAX_FAILS } from "../../src/core/m7-types";
import { NET_RECHECK_MS } from "../../src/main/phone/controller";
import { dangerPerm, makeRig, perm, waitFor, type Rig } from "./sec-rig";

let rig: Rig | null = null;
const extraDirs: string[] = [];
afterEach(async () => {
  await rig?.stop(); rig = null;
  for (const d of extraDirs.splice(0)) rmSync(d, { recursive: true, force: true });
});

/** Mở kết nối keep-alive đã xác thực của một thiết bị và trả socket (để xem nó bị đóng khi thu hồi). */
async function openSession(r: Rig, d: { id: string; secret: string }): Promise<{ sock: Socket; agent: Agent; closed: Promise<number> }> {
  const agent = new Agent({ keepAlive: true, rejectUnauthorized: false, maxSockets: 1 });
  const res = await r.call("GET", "/perms", { headers: r.auth(d), agent });
  expect(res.status).toBe(200);
  const free = (agent as unknown as { freeSockets: Record<string, Socket[]> }).freeSockets;
  const sock = Object.values(free).flat()[0]!;
  expect(sock).toBeTruthy();
  const closed = new Promise<number>((resolve) => { const t0 = Date.now(); sock.once("close", () => resolve(Date.now() - t0)); });
  return { sock, agent, closed };
}
const noDelay = <T,>(p: Promise<T>, ms: number) => Promise.race([p, new Promise<"timeout">((r) => setTimeout(() => r("timeout"), ms))]);

describe("4. danh sách thiết bị: xem, đặt tên, thu hồi NGAY và đóng mọi phiên", () => {
  it("THU HỒI giữa phiên: socket đang mở của thiết bị bị ngắt ngay, token cũ 401, nonce đang cầm vô hiệu; thiết bị khác không bị ảnh hưởng", async () => {
    rig = await makeRig();
    rig.perms.consume = false;
    const a = await rig.pairDevice("Máy A");
    const b = await rig.pairDevice("Máy B");
    const sa = await openSession(rig, a);
    const sb = await openSession(rig, b);
    const heldNonce = await rig.nonce(a, 1); // kẻ cầm điện thoại A đã xin sẵn nonce

    const t0 = Date.now();
    expect(await rig.ctrl.revoke(a.id)).toBe(true);
    const took = await noDelay(sa.closed, 2000);
    expect(took).not.toBe("timeout");
    expect(Date.now() - t0).toBeLessThan(1000); // "ngay": dưới 1 giây (thực tế vài ms; sweeper chỉ là lưới an toàn)

    expect(sa.sock.destroyed).toBe(true);
    expect((await rig.call("GET", "/perms", { headers: rig.auth(a) })).status).toBe(401);
    expect((await rig.call("POST", "/decide", { headers: rig.auth(a), body: { permId: 1, decision: "allow", nonce: heldNonce } })).status).toBe(401);
    expect(rig.perms.decided).toEqual([]);
    // B vẫn chạy bình thường trên đúng socket cũ
    expect(sb.sock.destroyed).toBe(false);
    expect((await rig.call("GET", "/perms", { headers: rig.auth(b), agent: sb.agent })).status).toBe(200);
    expect(rig.ctrl.devices().map((d) => d.name)).toEqual(["Máy B"]);
    expect(rig.logs().some((l) => l.kind === "revoke" && l.deviceId === a.id)).toBe(true);

    // thu hồi thiết bị CUỐI: socket đóng và cổng đóng hẳn (không còn thiết bị nào → không nghe)
    const port = rig.port();
    await rig.ctrl.revoke(b.id);
    expect(await noDelay(sb.closed, 2000)).not.toBe("timeout");
    expect(rig.ctrl.server).toBeNull();
    await expect(new Promise((res, rej) => { const s = netConnect({ host: "127.0.0.1", port }, () => { s.destroy(); res(true); }); s.on("error", rej); })).rejects.toMatchObject({ code: "ECONNREFUSED" });
    sa.agent.destroy(); sb.agent.destroy();
  });

  it("thu hồi cả khi yêu cầu đang ở GIỮA CHỪNG (đã gửi header, chưa gửi hết thân): kết nối bị cắt, quyết định không được thực hiện", async () => {
    rig = await makeRig();
    const d = await rig.pairDevice();
    await rig.pairDevice("khác"); // giữ cổng mở sau khi thu hồi d
    const n = await rig.nonce(d, 1);
    const sock = await new Promise<import("node:tls").TLSSocket>((resolve, reject) => {
      const s = tlsConnect({ host: "127.0.0.1", port: rig!.port(), rejectUnauthorized: false }, () => resolve(s));
      s.on("error", reject);
    });
    const body = JSON.stringify({ permId: 1, decision: "allow", nonce: n });
    // header đầy đủ + xác thực hợp lệ nhưng chỉ gửi nửa đầu của thân
    sock.write(`POST /decide HTTP/1.1\r\nhost: 127.0.0.1:${rig.port()}\r\ncontent-type: application/json\r\ncontent-length: ${body.length}\r\nx-device-id: ${d.id}\r\nauthorization: Bearer ${d.secret}\r\n\r\n${body.slice(0, 10)}`);
    await new Promise((r) => setTimeout(r, 80));
    const closed = new Promise<void>((r) => sock.once("close", () => r()));
    await rig.ctrl.revoke(d.id);
    expect(await noDelay(closed, 2000)).not.toBe("timeout");
    expect(rig.perms.decided).toEqual([]);
  });

  it("đặt tên: tên được làm sạch (không HTML/ký tự điều khiển), lưu ra đĩa, thiết bị vẫn đăng nhập được bằng bí mật cũ sau khi khởi động lại; thu hồi cũng bền qua khởi động lại", async () => {
    const dir = mkdtempSync(join(tmpdir(), "ai-secpair-r-"));
    extraDirs.push(dir);
    rig = await makeRig({ dir });
    const a = await rig.pairDevice("Máy A");
    const b = await rig.pairDevice("Máy B");
    expect(rig.ctrl.rename(a.id, "<img src=x onerror=alert(1)>Điện\u202Ethoại\u0000 của tôi")).toBe(true);
    const nameA = rig.ctrl.devices().find((d) => d.id === a.id)!.name;
    expect(nameA).not.toMatch(/[<>"'&\u0000\u202E]/);
    expect(nameA.length).toBeGreaterThan(0);
    expect(rig.ctrl.rename("khong-co-id", "x")).toBe(false);
    expect(rig.rawDevicesFile()).toContain(nameA);

    // khởi động lại (đóng rig, dựng lại trên cùng thư mục dữ liệu)
    await rig.stop(); rig = null;
    rig = await makeRig({ dir });
    expect(rig.ctrl.devices().map((d) => d.name)).toContain(nameA);
    await rig.ctrl.refresh(); // có thiết bị đã ghép → nghe lại
    expect(rig.ctrl.server?.listening).toBe(true);
    expect((await rig.call("GET", "/perms", { headers: rig.auth(a) })).status).toBe(200);
    expect(await rig.ctrl.revoke(a.id)).toBe(true);
    await rig.stop(); rig = null;
    rig = await makeRig({ dir });
    await rig.ctrl.refresh();
    expect(rig.ctrl.devices().map((d) => d.id)).toEqual([b.id]);
    expect((await rig.call("GET", "/perms", { headers: rig.auth(a) })).status).toBe(401); // đã thu hồi vẫn bị từ chối sau khởi động lại
    expect((await rig.call("GET", "/perms", { headers: rig.auth(b) })).status).toBe(200);
  });
});

describe("5. phạm vi: chỉ nghe giao diện đã chọn, TẮT khi chưa ghép, cảnh báo mạng Công cộng", () => {
  it("cài đặt MẶC ĐỊNH của sản phẩm: không nghe cổng nào, không tạo chứng chỉ, không gọi PowerShell", async () => {
    rig = await makeRig({ productDefaults: true });
    await rig.ctrl.refresh();
    expect(rig.ctrl.server).toBeNull();
    expect(rig.ctrl.status()).toMatchObject({ enabled: false, listening: false });
    expect(rig.netCalls).toBe(0);
    const r = await rig.ctrl.startPairing();
    expect(r.ok).toBe(false);
    expect(rig.core.pairingState(rig.clock.t).code).toBeUndefined(); // không mở phiên ghép khi tính năng tắt
  });

  it("bật + chọn giao diện nhưng CHƯA ghép thiết bị nào và không có phiên ghép: vẫn không nghe", async () => {
    rig = await makeRig();
    await rig.ctrl.refresh();
    expect(rig.ctrl.server).toBeNull();
    expect(rig.ctrl.status().listening).toBe(false);
  });

  it("không bao giờ 'nghe mọi nơi': đặt 0.0.0.0, ::, rỗng, địa chỉ lạ đều bị từ chối và không mở cổng", async () => {
    rig = await makeRig({ settings: { iface: "" } });
    for (const bad of ["0.0.0.0", "::", "[::]", "", "  ", "0:0:0:0:0:0:0:0", "8.8.8.8", "không-có"]) {
      const r = await rig.ctrl.setIface(bad);
      expect(r.ok).toBe(false);
    }
    expect(rig.settings.iface).toBe("");
    expect(rig.ctrl.server).toBeNull();
  });

  it("cổng THẬT chỉ gắn vào đúng địa chỉ đã chọn: 127.0.0.2 và mọi địa chỉ mạng khác của máy này đều bị từ chối kết nối", async () => {
    rig = await makeRig();
    await rig.openPairing();
    const port = rig.port();
    const tryConnect = (host: string) => new Promise<string>((resolve) => {
      const s = netConnect({ host, port });
      s.once("connect", () => { s.destroy(); resolve("connected"); });
      s.once("error", (e) => resolve((e as NodeJS.ErrnoException).code ?? "error"));
      setTimeout(() => { s.destroy(); resolve("timeout"); }, 800).unref();
    });
    expect(await tryConnect("127.0.0.1")).toBe("connected");
    expect(await tryConnect("127.0.0.2")).toBe("ECONNREFUSED"); // nghe mọi nơi (0.0.0.0) thì 127.0.0.2 vẫn vào được
    const others = Object.values(networkInterfaces()).flat().filter((i): i is NonNullable<typeof i> => !!i && i.family === "IPv4" && !i.internal).map((i) => i.address);
    for (const ip of others.slice(0, 3)) expect(await tryConnect(ip)).not.toBe("connected");
  });

  it("CẢNH BÁO mạng Công cộng: hiện khi phát hiện, tắt khi chuyển sang Riêng; nhận diện lại định kỳ (không mỗi 5 giây) và dừng khi tắt tính năng", async () => {
    rig = await makeRig({ net: "public" });
    await rig.ctrl.refresh();
    await waitFor(() => rig!.ctrl.status().publicNetwork === true, 2000, "cảnh báo mạng công cộng");
    const calls1 = rig.netCalls;
    expect(calls1).toBeGreaterThanOrEqual(1);
    await rig.pairDevice(); // có thiết bị đã ghép → cổng cần mở → mới có nhận diện lại định kỳ
    rig.net.value = "private"; // người dùng đổi hồ sơ mạng, IP không đổi
    rig.clock.t += 30_000;
    await rig.ctrl.refresh();
    await new Promise((r) => setTimeout(r, 30));
    expect(rig.ctrl.status().publicNetwork).toBe(true); // chưa tới kỳ nhận diện lại: đừng gọi PowerShell mỗi lần rà soát
    expect(rig.netCalls).toBe(calls1);
    rig.clock.t += NET_RECHECK_MS;
    await rig.ctrl.refresh();
    await waitFor(() => rig!.ctrl.status().publicNetwork === false, 2000, "cập nhật cảnh báo");
    // tắt tính năng: không còn gọi lệnh nhận diện nào nữa
    const before = rig.netCalls;
    rig.settings.enabled = false;
    rig.clock.t += 10 * NET_RECHECK_MS;
    await rig.ctrl.refresh();
    expect(rig.netCalls).toBe(before);
    expect(rig.ctrl.server).toBeNull();
  });
});

describe("6. chống lạm dụng: giới hạn tốc độ, khóa tạm, nhật ký MỌI kết nối và quyết định", () => {
  it("xác thực sai 5 lần → khóa nguồn: kể cả thông tin ĐÚNG từ nguồn đó cũng bị 429; nguồn khác không bị vạ lây; hết khóa thì dùng lại được", async () => {
    rig = await makeRig({ netmask: "255.0.0.0", limits: { badPerMinute: 1000 } });
    const good = await rig.pairDevice();
    for (let i = 0; i < PAIR_MAX_FAILS - 1; i++) expect((await rig.call("GET", "/perms", { headers: { "x-device-id": good.id, authorization: "Bearer " + "x".repeat(43) } })).status).toBe(401);
    expect((await rig.call("GET", "/perms", { headers: { "x-device-id": good.id, authorization: "Bearer " + "y".repeat(43) } })).status).toBe(401); // lần thứ 5: khóa
    const locked = await rig.call("GET", "/perms", { headers: rig.auth(good) });
    expect(locked.status).toBe(429);
    expect(locked.json.error).toBe("locked");
    expect((await rig.call("GET", "/perms", { headers: rig.auth(good), localAddress: "127.0.0.2" })).status).toBe(200); // nguồn khác
    rig.clock.t += PAIR_LOCKOUT_MS + 1;
    expect((await rig.call("GET", "/perms", { headers: rig.auth(good) })).status).toBe(200);
  });

  it("giới hạn tốc độ theo nguồn: vượt hạn mức → 429 (kể cả với thông tin hợp lệ); cửa sổ trượt 1 phút", async () => {
    rig = await makeRig({ limits: { ratePerMinute: 12, badPerMinute: 1000 } });
    const d = await rig.pairDevice(); // đã tốn ~2 yêu cầu
    const codes: number[] = [];
    for (let i = 0; i < 14; i++) codes.push((await rig.call("GET", "/perms", { headers: rig.auth(d) })).status);
    expect(codes.slice(0, 5).every((c) => c === 200)).toBe(true);
    expect(codes.at(-1)).toBe(429);
    rig.clock.t += 61_000;
    expect((await rig.call("GET", "/perms", { headers: rig.auth(d) })).status).toBe(200);
  });

  it("nhật ký ghi ĐỦ mọi loại sự kiện: mở ghép, ghép sai, khóa, ghép đúng, kết nối, quyết định, từ chối, thu hồi", async () => {
    rig = await makeRig({ netmask: "255.255.255.255", limits: { badPerMinute: 1000 } });
    const code = await rig.openPairing();
    const stranger = await rig.call("GET", "/"); // người lạ tải trang ghép đôi
    expect(stranger.status).toBe(200);
    const bad = code === "000000" ? "111111" : "000000";
    for (let i = 0; i < PAIR_MAX_FAILS; i++) await rig.call("POST", "/pair", { body: { code: bad } });
    rig.clock.t += PAIR_LOCKOUT_MS + 1;
    const d = await rig.pairDevice("Pixel");
    rig.clock.t += 6 * 60_000; // im lặng quá 5 phút → dòng "connect" của phiên mới
    const n = await rig.nonce(d, 1);
    await rig.call("POST", "/decide", { headers: rig.auth(d), body: { permId: 1, decision: "allow", nonce: n } });
    await rig.call("GET", "/perms", { headers: { "x-device-id": "dev_khonghopqle", authorization: "Bearer " + "z".repeat(43) } }); // thiết bị chưa ghép
    await rig.call("GET", "/perms", { headers: { ...rig.auth(d), host: "evil.example:1" } }); // Host sai (DNS rebinding)
    await rig.ctrl.revoke(d.id);
    const kinds = new Set(rig.logs().map((l) => l.kind));
    for (const k of ["pair-start", "pair-fail", "lockout", "pair-ok", "connect", "decide", "reject", "revoke"] as const) expect(kinds.has(k), `thiếu "${k}"`).toBe(true);
    const text = rig.logs().map((l) => l.detail ?? "");
    expect(text.some((t) => /Host/.test(t))).toBe(true);
    expect(rig.logs().filter((l) => l.kind === "connect" && !l.deviceId).length).toBeGreaterThanOrEqual(1); // lượt tải trang của người lạ cũng có dấu vết
    expect(rig.logs().every((l) => Number.isFinite(l.at))).toBe(true);
  });

  it("nhật ký KHÔNG chứa token/bí mật/nonce/mã ghép/lệnh: kể cả khi lệnh chứa khóa API thật (đã che) và khi kẻ tấn công nhét chuỗi bí mật vào tên, id, thân yêu cầu", async () => {
    rig = await makeRig({ limits: { badPerMinute: 1000 } });
    const SECRET_CMD = "curl -H 'Authorization: Bearer abcdefghijklmnopqrstuvwxyz0123456789ABCD' https://x.test && echo sk-ant-api03-AAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAA";
    rig.perms.items = [perm({ id: 1, detail: SECRET_CMD, target: SECRET_CMD })];
    const code = await rig.openPairing();
    const trap = "TOKEN-" + "Q".repeat(40);
    const pr = await rig.call("POST", "/pair", { body: { code, name: trap } });
    expect(pr.status).toBe(200);
    const d = { id: pr.json.deviceId as string, secret: pr.json.secret as string };
    const list = await rig.call("GET", "/perms", { headers: rig.auth(d) });
    expect(list.text).not.toContain("abcdefghijklmnopqrstuvwxyz0123456789ABCD");
    expect(list.text).not.toContain("sk-ant-api03-AAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAA");
    const n = await rig.nonce(d, 1);
    await rig.call("POST", "/decide", { headers: rig.auth(d), body: { permId: 1, decision: "allow", nonce: n } });
    await rig.call("POST", "/decide", { headers: rig.auth(d), body: { permId: 1, decision: "allow", nonce: n } }); // phát lại
    await rig.call("GET", `/perms?secret=${d.secret}`, { headers: { "x-device-id": d.id + "x", authorization: "Bearer " + trap } });
    const raw = rig.rawLogFile();
    expect(raw.length).toBeGreaterThan(50);
    for (const forbidden of [d.secret, n, trap, "abcdefghijklmnopqrstuvwxyz0123456789ABCD", "sk-ant-api03", "curl -H", "echo sk-"]) expect(raw, `nhật ký lộ "${forbidden.slice(0, 12)}…"`).not.toContain(forbidden);
    // mã ghép (đúng là chuỗi 6 chữ số hiện trên island) không nằm trong BẤT KỲ trường văn bản nào của nhật ký
    for (const e of rig.logs()) for (const v of [e.detail, e.deviceName, e.remote, e.deviceId]) expect(v ?? "").not.toContain(code);
    // thiết bị lưu đĩa cũng không có chuỗi bẫy
    expect(rig.rawDevicesFile()).not.toContain(d.secret);
  });
});

describe("8. máy lạ: ngoài mạng của giao diện đã chọn, thiết bị chưa ghép, chứng chỉ sai → chặn + ghi log", () => {
  it("nguồn NGOÀI mạng con của giao diện đã chọn bị cắt TRƯỚC bắt tay TLS (không lấy được cả chứng chỉ) và có dòng nhật ký", async () => {
    rig = await makeRig({ netmask: "255.255.255.255" }); // chỉ 127.0.0.1 là "cùng mạng"
    await rig.openPairing();
    const port = rig.port();
    const outcome = await new Promise<string>((resolve) => {
      const s = tlsConnect({ host: "127.0.0.1", port, localAddress: "127.0.0.2", rejectUnauthorized: false }, () => { resolve("handshake-ok"); s.destroy(); });
      s.on("error", (e) => resolve("error:" + ((e as NodeJS.ErrnoException).code ?? e.message)));
      setTimeout(() => { s.destroy(); resolve("timeout"); }, 3000).unref();
    });
    expect(outcome).not.toBe("handshake-ok");
    expect(outcome).not.toBe("timeout");
    await waitFor(() => rig!.logs().some((l) => l.kind === "reject" && l.remote === "127.0.0.2" && /ngoài mạng/.test(l.detail ?? "")), 3000, "nhật ký nguồn lạ");
    // máy hợp lệ cùng giàn vẫn vào được
    expect((await rig.call("GET", "/")).status).toBe(200);
    // ghép đôi từ máy lạ cũng không được, dù có mã đúng
    const code = rig.ctrl.status().code!;
    await expect(rig.call("POST", "/pair", { body: { code }, localAddress: "127.0.0.2" })).rejects.toBeTruthy();
    expect(rig.core.listDevices()).toHaveLength(0);
  });

  it("máy lạ cùng mạng nhưng CHƯA ghép: id/bí mật bịa đều 401 + nhật ký 'reject'; thử nhiều thì bị khóa", async () => {
    rig = await makeRig({ netmask: "255.0.0.0", limits: { badPerMinute: 1000 } });
    await rig.pairDevice("Thật"); // có thiết bị thật nên cổng mở
    for (let i = 0; i < PAIR_MAX_FAILS; i++) {
      const r = await rig.call("GET", "/perms", { headers: { "x-device-id": "dev_" + "ab".repeat(8), authorization: "Bearer " + "k".repeat(43) }, localAddress: "127.0.0.3" });
      expect([401, 429]).toContain(r.status);
    }
    expect((await rig.call("GET", "/perms", { headers: { "x-device-id": "dev_" + "ab".repeat(8), authorization: "Bearer " + "k".repeat(43) }, localAddress: "127.0.0.3" })).status).toBe(429);
    expect(rig.logs().filter((l) => l.kind === "reject" && l.remote === "127.0.0.3").length).toBeGreaterThanOrEqual(1);
    expect(rig.logs().some((l) => l.kind === "lockout" && l.remote === "127.0.0.3")).toBe(true);
  });

  it("CHỨNG CHỈ SAI: máy khách không tin chứng chỉ (huỷ bắt tay) hoặc nói HTTP trần → bị ghi nhật ký, không có phiên", async () => {
    rig = await makeRig();
    await rig.openPairing();
    const port = rig.port();
    const err = await new Promise<string>((resolve) => {
      const s = tlsConnect({ host: "127.0.0.1", port, rejectUnauthorized: true }, () => { resolve("trusted"); s.destroy(); });
      s.on("error", (e) => resolve((e as NodeJS.ErrnoException).code ?? e.message));
    });
    expect(err).not.toBe("trusted");
    await waitFor(() => rig!.logs().some((l) => l.kind === "reject" && /TLS/.test(l.detail ?? "")), 3000, "nhật ký bắt tay TLS hỏng");
  });

  it("máy lạ cố vượt hạn mức số kết nối cùng lúc: bị cắt và có nhật ký", async () => {
    rig = await makeRig({ limits: { maxConnPerRemote: 3 } });
    await rig.openPairing();
    const socks: Socket[] = [];
    for (let i = 0; i < 6; i++) { const s = netConnect({ host: "127.0.0.1", port: rig.port() }); s.on("error", () => {}); socks.push(s); }
    await waitFor(() => rig!.logs().some((l) => l.kind === "reject" && /quá nhiều kết nối/.test(l.detail ?? "")), 3000, "nhật ký quá số kết nối");
    for (const s of socks) s.destroy();
  });

  it("Origin lạ (trang web độc hại mở trên điện thoại/PC cùng mạng) bị chặn và ghi log; Host lạ (DNS rebinding) 421", async () => {
    rig = await makeRig();
    const d = await rig.pairDevice();
    const o = await rig.call("GET", "/perms", { headers: { ...rig.auth(d), origin: "https://evil.example" } });
    expect(o.status).toBe(403);
    const h = await rig.call("GET", "/perms", { headers: { ...rig.auth(d), host: "attacker.example" } });
    expect(h.status).toBe(421);
    expect(rig.logs().some((l) => l.kind === "reject" && /Origin/.test(l.detail ?? ""))).toBe(true);
    expect(rig.logs().some((l) => l.kind === "reject" && /Host/.test(l.detail ?? ""))).toBe(true);
  });
});

describe("điều kiện mặc định (khóa bằng test)", () => {
  it("dangerPerm giả có thật sự nguy hiểm (kiểm tra giàn thử)", () => {
    expect(dangerPerm().danger).toBe(true);
  });
});
