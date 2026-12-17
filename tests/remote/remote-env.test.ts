import { describe, expect, it } from "vitest";
import {
  classifyIface, ipInCidr, isLoopbackAddr, isPrivateAddr, isSafeHookHost, listenCandidates, maskToPrefix, normalizeRemoteAddress,
  parseIPv4, parseWslConfig, pickListenAddress, resolveWslMode, sanitizeLabel, shQuote, type NetIfaces,
} from "../../src/core/remote-env";

describe("parseWslConfig", () => {
  it("không có tệp/rỗng/rác → NAT mặc định, chưa khai", () => {
    for (const x of [null, undefined, "", "   \n", "rác không phải ini"]) {
      expect(parseWslConfig(x as string)).toMatchObject({ networkingMode: "nat", declared: false });
    }
  });
  it("đọc mirrored/nat, khóa không phân biệt hoa thường, bỏ chú thích và dấu nháy", () => {
    expect(parseWslConfig("[wsl2]\nnetworkingMode=mirrored").networkingMode).toBe("mirrored");
    expect(parseWslConfig("[WSL2]\r\nNetworkingMode = \"Mirrored\" # ghi chú\r\n").networkingMode).toBe("mirrored");
    expect(parseWslConfig("# đầu\n[wsl2]\n; x\nnetworkingMode=nat").networkingMode).toBe("nat");
    expect(parseWslConfig("\uFEFF[wsl2]\nnetworkingMode=mirrored").networkingMode).toBe("mirrored");
  });
  it("giá trị khác: bridged, none, consomme/virtioproxy; giá trị lạ → NAT (đúng cách WSL hiểu)", () => {
    expect(parseWslConfig("[wsl2]\nnetworkingMode=bridged").networkingMode).toBe("bridged");
    expect(parseWslConfig("[wsl2]\nnetworkingMode=none").networkingMode).toBe("none");
    expect(parseWslConfig("[wsl2]\nnetworkingMode=consomme").networkingMode).toBe("consomme");
    expect(parseWslConfig("[wsl2]\nnetworkingMode=virtioproxy").networkingMode).toBe("consomme");
    const odd = parseWslConfig("[wsl2]\nnetworkingMode=quantum");
    expect(odd).toMatchObject({ networkingMode: "nat", declared: true, raw: "quantum" });
  });
  it("khóa nằm ở mục khác [wsl2] bị bỏ qua; dòng khai sau thắng", () => {
    expect(parseWslConfig("[experimental]\nnetworkingMode=mirrored").declared).toBe(false);
    expect(parseWslConfig("[wsl2]\nnetworkingMode=mirrored\nnetworkingMode=nat").networkingMode).toBe("nat");
    expect(parseWslConfig("[wsl2]\nmemory=4GB\nswap=2GB\n").declared).toBe(false); // đúng tệp .wslconfig thật của máy phát triển
  });
  it("không ném lỗi với đầu vào ngẫu nhiên", () => {
    for (let i = 0; i < 200; i++) {
      const s = Array.from({ length: 40 }, (_, k) => String.fromCharCode(((i * 31 + k * 17) % 90) + 9)).join("");
      expect(() => parseWslConfig(s)).not.toThrow();
    }
  });
});

describe("resolveWslMode", () => {
  const cfg = (m: string) => parseWslConfig(`[wsl2]\nnetworkingMode=${m}`);
  it("auto theo .wslconfig", () => {
    expect(resolveWslMode("auto", cfg("mirrored"))).toMatchObject({ mode: "mirrored", source: "wslconfig", mismatch: false });
    expect(resolveWslMode("auto", parseWslConfig(null))).toMatchObject({ mode: "nat", source: "wslconfig" });
    for (const m of ["bridged", "none", "consomme"]) expect(resolveWslMode("auto", cfg(m)).mode).toBe("unsupported");
  });
  it("người dùng ép được; ép khác .wslconfig thì cảnh báo", () => {
    expect(resolveWslMode("nat", cfg("mirrored"))).toMatchObject({ mode: "nat", source: "forced", mismatch: true, detected: "mirrored" });
    expect(resolveWslMode("mirrored", cfg("mirrored")).mismatch).toBe(false);
    expect(resolveWslMode("nat", cfg("none")).mode).toBe("nat");
  });
});

describe("địa chỉ IPv4", () => {
  it("parseIPv4 chặt: không số 0 đầu, không > 255, không thiếu/thừa", () => {
    expect(parseIPv4("10.0.0.1")).toEqual([10, 0, 0, 1]);
    for (const x of ["", "1.2.3", "1.2.3.4.5", "256.1.1.1", "01.2.3.4", "1.2.3.-4", "a.b.c.d", "1.2.3.4 ", "::1", "0x7f.0.0.1", "127.1"]) expect(parseIPv4(x), x).toBeNull();
  });
  it("isPrivateAddr: RFC 1918; không 0.0.0.0, link-local, CGNAT, công cộng; loopback tùy chọn", () => {
    for (const x of ["10.0.0.1", "10.255.255.254", "172.16.0.1", "172.31.255.254", "192.168.0.1", "192.168.20.41", "172.29.240.1"]) expect(isPrivateAddr(x), x).toBe(true);
    for (const x of ["0.0.0.0", "8.8.8.8", "172.15.0.1", "172.32.0.1", "192.169.0.1", "169.254.1.1", "100.64.0.1", "224.0.0.1", "255.255.255.255", "::1", "", "localhost"]) expect(isPrivateAddr(x), x).toBe(false);
    expect(isPrivateAddr("127.0.0.1")).toBe(false);
    expect(isPrivateAddr("127.0.0.1", { loopback: true })).toBe(true);
    expect(isLoopbackAddr("127.5.5.5")).toBe(true);
    expect(isLoopbackAddr("128.0.0.1")).toBe(false);
  });
  it("normalizeRemoteAddress, maskToPrefix, ipInCidr", () => {
    expect(normalizeRemoteAddress("::ffff:172.29.240.5")).toBe("172.29.240.5");
    expect(normalizeRemoteAddress("::FFFF:10.0.0.1")).toBe("10.0.0.1");
    expect(normalizeRemoteAddress(undefined)).toBe("");
    expect(normalizeRemoteAddress("fe80::1")).toBe("fe80::1");
    expect(maskToPrefix("255.255.240.0")).toBe(20);
    expect(maskToPrefix("255.255.255.255")).toBe(32);
    expect(maskToPrefix("0.0.0.0")).toBe(0);
    expect(maskToPrefix("255.0.255.0")).toBeNull();
    expect(maskToPrefix("abc")).toBeNull();
    expect(ipInCidr("172.29.240.7", "172.29.240.0/20")).toBe(true);
    expect(ipInCidr("172.29.255.254", "172.29.240.0/20")).toBe(true);
    expect(ipInCidr("172.30.0.1", "172.29.240.0/20")).toBe(false);
    expect(ipInCidr("10.0.0.1", "10.0.0.1/32")).toBe(true);
    for (const bad of ["", "10.0.0.0", "10.0.0.0/33", "x/8", "10.0.0.0/-1"]) expect(ipInCidr("10.0.0.1", bad), bad).toBe(false);
  });
});

// Mô phỏng os.networkInterfaces() của máy phát triển (WSL đang chạy) + vài bẫy.
const v4 = (address: string, netmask: string, internal = false) => ({ address, netmask, family: "IPv4", internal, cidr: null });
const IFACES: NetIfaces = {
  "Wi-Fi": [v4("192.168.20.41", "255.255.255.0")],
  "Ethernet": [v4("169.254.147.173", "255.255.0.0")],
  "Loopback Pseudo-Interface 1": [v4("127.0.0.1", "255.0.0.0", true)],
  "vEthernet (Default Switch)": [v4("172.29.240.1", "255.255.240.0")],
  "vEthernet (WSL (Hyper-V firewall))": [v4("172.24.64.1", "255.255.240.0"), { address: "fe80::1", netmask: "ffff::", family: "IPv6", internal: false }],
  "vEthernet (External)": [v4("192.168.1.50", "255.255.255.0")],
  "vEthernet (DockerNAT)": [v4("10.0.75.1", "255.255.255.0")],
  "Công cộng giả": [v4("8.8.8.8", "255.255.255.0")],
};

describe("chọn địa chỉ nghe (chỉ giao diện ảo cục bộ, IPv4 riêng)", () => {
  it("classifyIface: WSL/Default Switch/Docker được; External/LAN/Wi-Fi không", () => {
    expect(classifyIface("vEthernet (WSL)")).toBe("wsl");
    expect(classifyIface("vEthernet (WSL (Hyper-V firewall))")).toBe("wsl");
    expect(classifyIface("vEthernet (Default Switch)")).toBe("hyperv");
    expect(classifyIface("vEthernet (DockerNAT)")).toBe("docker");
    expect(classifyIface("docker0")).toBe("docker");
    for (const x of ["vEthernet (External)", "Wi-Fi", "Ethernet", "Loopback Pseudo-Interface 1", "VPN", "vEthernet"]) expect(classifyIface(x), x).toBeNull();
  });
  it("ứng viên: WSL trước, rồi Default Switch, rồi Docker; kèm CIDR đúng; loại LAN, link-local, loopback, công cộng, IPv6", () => {
    const c = listenCandidates(IFACES);
    expect(c.map((x) => `${x.kind}:${x.address}:${x.cidr}`)).toEqual([
      "wsl:172.24.64.1:172.24.64.0/20", "hyperv:172.29.240.1:172.29.240.0/20", "docker:10.0.75.1:10.0.75.0/24",
    ]);
    for (const x of c) expect(isPrivateAddr(x.address)).toBe(true);
    expect(c.map((x) => x.address)).not.toContain("0.0.0.0");
  });
  it("pickListenAddress: ưu tiên WSL; người dùng chỉ định phải nằm trong ứng viên; không có → null", () => {
    expect(pickListenAddress(IFACES)?.address).toBe("172.24.64.1");
    expect(pickListenAddress(IFACES, "172.29.240.1")?.iface).toBe("vEthernet (Default Switch)");
    expect(pickListenAddress(IFACES, "192.168.20.41")).toBeNull(); // Wi-Fi LAN: không bao giờ
    expect(pickListenAddress(IFACES, "0.0.0.0")).toBeNull();
    expect(pickListenAddress({ "Wi-Fi": IFACES["Wi-Fi"] })).toBeNull();
    expect(pickListenAddress({})).toBeNull();
  });
  it("bỏ mặt nạ lạ, giao diện internal, family số", () => {
    const odd: NetIfaces = {
      "vEthernet (WSL)": [v4("172.20.0.1", "255.0.255.0"), v4("172.20.1.1", "255.255.255.255"), v4("172.20.2.1", "255.255.240.0", true), { address: "172.20.3.1", netmask: "255.255.240.0", family: 4, internal: false }],
    };
    expect(listenCandidates(odd).map((x) => x.address)).toEqual(["172.20.3.1"]);
  });
});

describe("isSafeHookHost / nhãn / shQuote", () => {
  it("chỉ localhost, host.docker.internal, IPv4 loopback/riêng", () => {
    for (const x of ["localhost", "host.docker.internal", "127.0.0.1", "10.1.2.3", "172.24.64.1", "192.168.1.9"]) expect(isSafeHookHost(x), x).toBe(true);
    for (const x of ["", "evil.example.com", "8.8.8.8", "0.0.0.0", "::1", "localhost.evil.com", "host.docker.internal.evil.com", "127.0.0.1.evil.com", "169.254.169.254", "LOCALHOST", " localhost"]) expect(isSafeHookHost(x), x).toBe(false);
  });
  it("sanitizeLabel: bỏ điều khiển/bidi/vô hình, gộp khoảng trắng, ≤ 40 điểm mã, không ném lỗi", () => {
    expect(sanitizeLabel("  WSL:\tUbuntu\n22.04 ")).toBe("WSL: Ubuntu 22.04");
    expect(sanitizeLabel("a\u202eb\u200bc\u0000d")).toBe("a b c d");
    expect(sanitizeLabel("x".repeat(100))).toHaveLength(40);
    expect(Array.from(sanitizeLabel("😀".repeat(60)))).toHaveLength(40);
    expect(sanitizeLabel("ssh: máy-chủ")).toBe("ssh: máy-chủ");
    for (const v of [null, undefined, 5, {}, [], "   ", "\u0000\u0001"]) expect(sanitizeLabel(v)).toBe("");
  });
  it("shQuote: nháy đơn an toàn cho bash", () => {
    expect(shQuote("abc")).toBe("'abc'");
    expect(shQuote("a'b")).toBe(`'a'\\''b'`);
    expect(shQuote("$(rm -rf /)`x`")).toBe("'$(rm -rf /)`x`'");
    expect(shQuote("a\nb\0c")).toBe("'abc'");
  });
});
