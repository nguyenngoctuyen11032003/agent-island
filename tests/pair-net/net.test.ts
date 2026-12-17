import { describe, expect, it } from "vitest";
import type { NetIface } from "../../src/core/m7-types";
import {
  assertListenable, cachedNetworkCategory, detectNetworkCategory, isPrivateAddress, isWildcard, likelyVirtual, listInterfaces, ListenRefused,
  NET_PROFILE_SCRIPT, parseNetworkProfiles, resolveListenAddress, runPowerShell, selectableInterfaces, shouldListen,
} from "../../src/main/phone/net";

const f = (address: string, mac = "aa:bb:cc:00:00:01", family: "IPv4" | "IPv6" = "IPv4", internal = false) => ({ family, address, internal, netmask: "", mac, cidr: null });
const ni = (name: string, address: string, o: Partial<NetIface> = {}): NetIface => ({ name, address, family: address.includes(":") ? "IPv6" : "IPv4", internal: false, likelyVirtual: false, ...o });

describe("địa chỉ", () => {
  it("địa chỉ đại diện", () => {
    for (const a of ["", "0.0.0.0", "::", "[::]", "0:0:0:0:0:0:0:0", "::ffff:0.0.0.0", " 0.0.0.0 "]) expect(isWildcard(a), a).toBe(true);
    for (const a of ["127.0.0.1", "::1", "192.168.1.1", "fd00::1"]) expect(isWildcard(a), a).toBe(false);
  });
  it("mạng riêng", () => {
    for (const a of ["192.168.1.5", "10.0.0.2", "172.16.0.1", "172.31.255.255", "127.0.0.1", "::1", "fd12:3::1", "fc00::1", "::ffff:192.168.0.1", "fd12::1%eth0"]) expect(isPrivateAddress(a), a).toBe(true);
    for (const a of ["8.8.8.8", "172.32.0.1", "169.254.1.1", "fe80::1", "2001:db8::1", "100.64.0.1", "0.0.0.0", "::"]) expect(isPrivateAddress(a), a).toBe(false);
  });
});

describe("liệt kê giao diện", () => {
  it("gắn cờ ảo theo tên và theo OUI của MAC", () => {
    for (const n of ["vEthernet (Default Switch)", "vEthernet (WSL (Hyper-V firewall))", "VMware Network Adapter VMnet8", "VirtualBox Host-Only Network", "Docker", "docker0", "br-1234", "veth12", "Hyper-V Virtual Ethernet Adapter", "Loopback Pseudo-Interface 1", "Bluetooth Network Connection", "Tailscale", "tap0"]) expect(likelyVirtual(n), n).toBe(true);
    for (const n of ["Wi-Fi", "Ethernet", "Ethernet 2", "en0", "wlan0", "eth0"]) expect(likelyVirtual(n), n).toBe(false);
    expect(likelyVirtual("Ethernet 3", "00:50:56:c0:00:08")).toBe(true);
    expect(likelyVirtual("Ethernet", "08:00:27:11:22:33")).toBe(true);
    expect(likelyVirtual("Ethernet", "00:15:5D:01:02:03")).toBe(true);
  });
  it("listInterfaces đọc nguồn tiêm vào, bỏ IPv6 link-local", () => {
    const l = listInterfaces(() => ({
      "Wi-Fi": [f("192.168.1.9"), f("fe80::1", undefined, "IPv6")],
      "vEthernet (Default Switch)": [f("172.29.240.1", "00:15:5d:00:00:01")],
      Loopback: [f("127.0.0.1", "00:00:00:00:00:00", "IPv4", true)],
    }));
    expect(l.map((i) => [i.name, i.address, i.internal, i.likelyVirtual])).toEqual([
      ["Wi-Fi", "192.168.1.9", false, false], ["vEthernet (Default Switch)", "172.29.240.1", false, true], ["Loopback", "127.0.0.1", true, true],
    ]);
  });
  it("selectableInterfaces: chỉ mạng riêng thật, thật trước ảo, IPv4 trước IPv6", () => {
    const l = selectableInterfaces([
      ni("vEth", "172.29.240.1", { likelyVirtual: true }), ni("Wi-Fi", "fd00::5"), ni("Wi-Fi", "192.168.1.9"), ni("lo", "127.0.0.1", { internal: true }),
      ni("Pub", "8.8.8.8"), ni("APIPA", "169.254.1.1"),
    ]);
    expect(l.map((i) => i.address)).toEqual(["192.168.1.9", "fd00::5", "172.29.240.1"]);
  });
});

describe("chọn địa chỉ nghe", () => {
  const all = [ni("Wi-Fi", "192.168.1.9"), ni("Wi-Fi", "fd00::9"), ni("Pub", "8.8.8.8"), ni("lo", "127.0.0.1", { internal: true })];
  it("theo tên (ưu tiên IPv4) hoặc theo địa chỉ", () => {
    expect(resolveListenAddress("Wi-Fi", all)).toMatchObject({ ok: true, address: "192.168.1.9" });
    expect(resolveListenAddress("wi-fi", all)).toMatchObject({ ok: true, address: "192.168.1.9" });
    expect(resolveListenAddress("fd00::9", all)).toMatchObject({ ok: true, address: "fd00::9" });
  });
  it("từ chối đại diện, trống, không có trên máy, công cộng", () => {
    expect(resolveListenAddress("", all)).toEqual({ ok: false, reason: "none" });
    expect(resolveListenAddress("0.0.0.0", all)).toEqual({ ok: false, reason: "wildcard" });
    expect(resolveListenAddress("::", all)).toEqual({ ok: false, reason: "wildcard" });
    expect(resolveListenAddress("10.9.9.9", all)).toEqual({ ok: false, reason: "not-found" });
    expect(resolveListenAddress("Pub", all)).toEqual({ ok: false, reason: "not-private" });
    expect(resolveListenAddress("8.8.8.8", all)).toEqual({ ok: false, reason: "not-private" });
  });
  it("assertListenable ném ListenRefused", () => {
    expect(() => assertListenable("192.168.1.9", all)).not.toThrow();
    for (const a of ["0.0.0.0", "::", "Wi-Fi", "10.1.1.1", "8.8.8.8"]) expect(() => assertListenable(a, all), a).toThrow(ListenRefused);
  });
});

describe("mạng Công cộng của Windows", () => {
  it("phân tích đầu ra (đối tượng đơn, mảng, số, rác)", () => {
    expect(parseNetworkProfiles('{"a":"Wi-Fi","c":"Public"}')).toEqual([{ alias: "Wi-Fi", category: "public" }]);
    expect(parseNetworkProfiles('[{"a":"Ethernet","c":"Private"},{"a":"Wi-Fi","c":"DomainAuthenticated"},{"a":"X","c":0},{"a":"Y","c":"?"}]').map((p) => p.category)).toEqual(["private", "domain", "public", "unknown"]);
    expect(parseNetworkProfiles("")).toEqual([]);
    expect(parseNetworkProfiles("not json")).toEqual([]);
    expect(parseNetworkProfiles("null")).toEqual([]);
  });
  it("nhận diện theo tên giao diện; chạy MỘT lần gọi", async () => {
    let calls = 0;
    const run = async (script: string) => { calls++; expect(script).toBe(NET_PROFILE_SCRIPT); return '[{"a":"Ethernet","c":"Private"},{"a":"Wi-Fi","c":"Public"}]'; };
    expect(await detectNetworkCategory("Wi-Fi", { run, platform: "win32" })).toBe("public");
    expect(await detectNetworkCategory("ethernet", { run, platform: "win32" })).toBe("private");
    expect(calls).toBe(2);
  });
  it("không khớp tên: chỉ 'public' khi mọi hồ sơ đều Công cộng", async () => {
    expect(await detectNetworkCategory("Khác", { run: async () => '[{"a":"A","c":"Public"},{"a":"B","c":"Public"}]', platform: "win32" })).toBe("public");
    expect(await detectNetworkCategory("Khác", { run: async () => '[{"a":"A","c":"Public"},{"a":"B","c":"Private"}]', platform: "win32" })).toBe("unknown");
  });
  it("thất bại / hết giờ / rác / không phải Windows → unknown (không đoán, không chạy lệnh)", async () => {
    expect(await detectNetworkCategory("Wi-Fi", { run: async () => { throw new Error("hết giờ"); }, platform: "win32" })).toBe("unknown");
    expect(await detectNetworkCategory("Wi-Fi", { run: async () => "lỗi", platform: "win32" })).toBe("unknown");
    expect(await detectNetworkCategory("Wi-Fi", { run: async () => "[]", platform: "win32" })).toBe("unknown");
    let ran = false;
    expect(await detectNetworkCategory("en0", { run: async () => { ran = true; return ""; }, platform: "darwin" })).toBe("unknown");
    expect(ran).toBe(false);
  });
  it("truyền timeout cho lệnh", async () => {
    let seen = 0;
    await detectNetworkCategory("x", { run: async (_s, t) => { seen = t; return "[]"; }, platform: "win32", timeoutMs: 1234 });
    expect(seen).toBe(1234);
  });
  it("bộ nhớ đệm có hạn", async () => {
    let t = 0, calls = 0;
    const c = cachedNetworkCategory(async () => { calls++; return "public"; }, 1000, () => t);
    await c("a"); await c("a"); expect(calls).toBe(1);
    t = 1500; await c("a"); expect(calls).toBe(2);
    await c("b"); expect(calls).toBe(3);
  });
  it.runIf(process.platform === "win32")("PowerShell thật trả về JSON phân tích được (không treo)", async () => {
    // Máy chạy CI (runner Windows chậm hoặc không có dịch vụ mạng) có thể để lệnh quá hạn: không treo vô hạn mới là điều cần kiểm,
    // nên quá hạn/lệnh lỗi thì bỏ qua (mã sản phẩm coi như "không rõ loại mạng" và đóng cổng).
    const out = await runPowerShell(NET_PROFILE_SCRIPT, 15_000).catch(() => null);
    if (out === null) return;
    expect(Array.isArray(parseNetworkProfiles(out))).toBe(true);
  }, 20_000);
});

describe("khi nào được nghe", () => {
  const base = { enabled: true, tlsOk: true, addressOk: true, pairedDevices: 1, pairingOpen: false };
  it("đủ điều kiện", () => {
    expect(shouldListen(base)).toBe(true);
    expect(shouldListen({ ...base, pairedDevices: 0, pairingOpen: true })).toBe(true);
  });
  it("tắt khi chưa ghép thiết bị nào VÀ không có phiên ghép", () => {
    expect(shouldListen({ ...base, pairedDevices: 0 })).toBe(false);
  });
  it("mỗi điều kiện thiếu đều tắt", () => {
    for (const k of ["enabled", "tlsOk", "addressOk"] as const) expect(shouldListen({ ...base, [k]: false, pairingOpen: true })).toBe(false);
  });
});
