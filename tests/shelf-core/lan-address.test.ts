import { describe, expect, it } from "vitest";
import { lanAddress } from "../../src/main/shelf/lan";

// Rà soát 2026-12-23: mã QR gửi tệp sang điện thoại từng trỏ vào card mạng ảo.
const v4 = (address: string, mac = "a4:b1:c1:00:00:01") => ({ address, mac, family: "IPv4" as const, internal: false, netmask: "255.255.255.0", cidr: null });
describe("lanAddress", () => {
  it("Wi-Fi thật 10.x được chọn trước card VirtualBox 192.168.56.1 và vEthernet", () => {
    expect(lanAddress({ "VirtualBox Host-Only Network": [v4("192.168.56.1", "0a:00:27:00:00:05")], "vEthernet (Default Switch)": [v4("172.31.176.1", "00:15:5d:00:00:01")], "Wi-Fi": [v4("10.0.0.7")] })).toBe("10.0.0.7");
  });
  it("chỉ có card ảo thì vẫn dùng", () => {
    expect(lanAddress({ "vEthernet (WSL)": [v4("172.20.0.1", "00:15:5d:00:00:01")] })).toBe("172.20.0.1");
  });
});
