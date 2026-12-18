import { describe, expect, it } from "vitest";
import { isLocalPeer, lanAddress, qrSvg } from "../../src/main/shelf/lan";

describe("tiện ích mạng nội bộ của chia sẻ Kệ", () => {
  it("chỉ nhận ngang hàng mạng nội bộ", () => {
    for (const a of ["192.168.1.5", "10.0.0.2", "172.16.4.4", "172.31.255.1", "::ffff:192.168.1.9", "127.0.0.1", "fd12::1"]) expect(isLocalPeer(a)).toBe(true);
    for (const a of ["8.8.8.8", "172.32.0.1", "1.2.3.4", "::ffff:8.8.8.8", "2001:db8::1", undefined, ""]) expect(isLocalPeer(a)).toBe(false);
  });
  it("chọn IP mạng nội bộ, bỏ loopback/APIPA/công cộng", () => {
    const f = (address: string, internal = false) => ({ family: "IPv4" as const, address, internal, netmask: "", mac: "", cidr: null });
    expect(lanAddress({ a: [f("169.254.1.1")], b: [f("10.1.1.1")], c: [f("192.168.0.7")], d: [f("127.0.0.1", true)], e: [f("8.8.8.8")] })).toBe("192.168.0.7");
    expect(lanAddress({ a: [f("169.254.1.1")] })).toBeNull();
  });
  it("QR là SVG hợp lệ", () => {
    const svg = qrSvg("http://192.168.1.5:50000/p/abcDEF123_-xyzABCDEF12");
    expect(svg.startsWith("<svg")).toBe(true);
    expect(svg).toContain("<path");
  });
});
