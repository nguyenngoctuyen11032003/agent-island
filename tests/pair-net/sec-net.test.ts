/** Luật "nguồn nào được nói chuyện với cổng điện thoại" (14.3 gạch Phạm vi + Máy lạ): thuần, không mạng. */
import { describe, expect, it } from "vitest";
import type { NetworkInterfaceInfo } from "node:os";
import { listInterfaces, sameNetwork, sourceAllowed, type NetIfaceEx } from "../../src/main/phone/net";

const wifi = (address: string, netmask?: string): NetIfaceEx => ({ name: "Wi-Fi", address, family: address.includes(":") ? "IPv6" : "IPv4", internal: false, likelyVirtual: false, ...(netmask ? { netmask } : {}) });

describe("sameNetwork", () => {
  it("IPv4 theo mặt nạ", () => {
    expect(sameNetwork("192.168.1.77", "192.168.1.10", "255.255.255.0")).toBe(true);
    expect(sameNetwork("192.168.2.77", "192.168.1.10", "255.255.255.0")).toBe(false);
    expect(sameNetwork("192.168.2.77", "192.168.1.10", "255.255.0.0")).toBe(true);
    expect(sameNetwork("10.0.0.5", "192.168.1.10", "255.255.255.0")).toBe(false);
    expect(sameNetwork("192.168.1.11", "192.168.1.10", "255.255.255.255")).toBe(false);
    expect(sameNetwork("192.168.1.10", "192.168.1.10", "255.255.255.255")).toBe(true);
  });
  it("IPv4 ánh xạ trong IPv6 và vùng %zone được chuẩn hóa", () => {
    expect(sameNetwork("::ffff:192.168.1.77", "192.168.1.10", "255.255.255.0")).toBe(true);
    expect(sameNetwork("fd00::5%eth0", "fd00::1", "ffff:ffff:ffff:ffff::")).toBe(true);
  });
  it("IPv6 theo tiền tố /64", () => {
    expect(sameNetwork("fd12:3456:789a:1::99", "fd12:3456:789a:1::1", "ffff:ffff:ffff:ffff::")).toBe(true);
    expect(sameNetwork("fd12:3456:789a:2::99", "fd12:3456:789a:1::1", "ffff:ffff:ffff:ffff::")).toBe(false);
  });
  it("khác họ địa chỉ / đầu vào rác → null (không đoán)", () => {
    expect(sameNetwork("192.168.1.1", "fd00::1", "255.255.255.0")).toBeNull();
    expect(sameNetwork("192.168.1.1", "192.168.1.2", "ffff:ffff:ffff:ffff::")).toBeNull();
    expect(sameNetwork("không-phải-ip", "192.168.1.2", "255.255.255.0")).toBeNull();
    expect(sameNetwork("192.168.1.1", "192.168.1.2", "rác")).toBeNull();
  });
});

describe("sourceAllowed", () => {
  const all = [wifi("192.168.1.10", "255.255.255.0"), wifi("10.5.0.2", "255.255.0.0")];
  it("cùng mạng con của giao diện đang nghe → được", () => {
    expect(sourceAllowed("192.168.1.55", "192.168.1.10", all)).toBe(true);
    expect(sourceAllowed("::ffff:192.168.1.55", "192.168.1.10", all)).toBe(true);
  });
  it("máy lạ: mạng riêng NHƯNG khác mạng con (kể cả mạng riêng của giao diện KHÁC trên cùng máy) → chặn", () => {
    expect(sourceAllowed("192.168.2.55", "192.168.1.10", all)).toBe(false);
    expect(sourceAllowed("10.5.0.9", "192.168.1.10", all)).toBe(false);
    expect(sourceAllowed("172.16.0.9", "192.168.1.10", all)).toBe(false);
  });
  it("địa chỉ công cộng, loopback (khi đang nghe trên LAN), rác → chặn", () => {
    for (const ip of ["8.8.8.8", "1.1.1.1", "127.0.0.1", "169.254.1.1", "", "rác", "2001:db8::1"]) expect(sourceAllowed(ip, "192.168.1.10", all)).toBe(false);
  });
  it("mặt nạ có mà hỏng → đóng (từ chối) thay vì mở", () => {
    expect(sourceAllowed("192.168.1.55", "192.168.1.10", [wifi("192.168.1.10", "rác")])).toBe(false);
  });
  it("không có mặt nạ (nguồn liệt kê cũ/giả): giữ luật 'chỉ mạng riêng'", () => {
    expect(sourceAllowed("192.168.7.7", "192.168.1.10", [wifi("192.168.1.10")])).toBe(true);
    expect(sourceAllowed("8.8.8.8", "192.168.1.10", [wifi("192.168.1.10")])).toBe(false);
    expect(sourceAllowed("192.168.7.7", "192.168.1.10", [])).toBe(true);
  });
});

describe("listInterfaces mang theo mặt nạ", () => {
  it("lấy netmask từ hệ điều hành", () => {
    const info = (o: Partial<NetworkInterfaceInfo>): NetworkInterfaceInfo => ({ address: "192.168.1.10", netmask: "255.255.255.0", family: "IPv4", mac: "aa:bb:cc:dd:ee:ff", internal: false, cidr: "192.168.1.10/24", ...o } as NetworkInterfaceInfo);
    const out = listInterfaces(() => ({ "Wi-Fi": [info({})], Lo: [info({ address: "127.0.0.1", netmask: "255.0.0.0", internal: true })] }));
    expect(out.find((i) => i.address === "192.168.1.10")?.netmask).toBe("255.255.255.0");
    expect(out.find((i) => i.address === "127.0.0.1")?.netmask).toBe("255.0.0.0");
  });
});
