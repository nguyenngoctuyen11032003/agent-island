import { describe, expect, it } from "vitest";
import { parseConsent } from "../src/main/modules/calls";

const OUT = `
HKEY_CURRENT_USER\\Software\\Microsoft\\Windows\\CurrentVersion\\CapabilityAccessManager\\ConsentStore\\microphone\\NonPackaged
    Value    REG_SZ    Allow

HKEY_CURRENT_USER\\Software\\Microsoft\\Windows\\CurrentVersion\\CapabilityAccessManager\\ConsentStore\\microphone\\NonPackaged\\C:#Program Files#Zoom#bin#Zoom.exe
    Value    REG_SZ    Allow
    LastUsedTimeStart    REG_QWORD    0x1dc6b9b6c0f7e00
    LastUsedTimeStop    REG_QWORD    0x0

HKEY_CURRENT_USER\\Software\\Microsoft\\Windows\\CurrentVersion\\CapabilityAccessManager\\ConsentStore\\microphone\\NonPackaged\\C:#Program Files#obs#obs64.exe
    LastUsedTimeStart    REG_QWORD    0x1dc6b9b6c0f7e00
    LastUsedTimeStop    REG_QWORD    0x1dc6b9b7c0f7e00
`;
describe("parseConsent", () => {
  it("chỉ lấy ứng dụng đang dùng (Stop = 0)", () => {
    const r = parseConsent(OUT, "mic");
    expect(r.map((x) => x.app)).toEqual(["Zoom"]);
    expect(r[0]!.since).toBeGreaterThan(1.5e12);
  });
  it("khóa sót lại từ trước lần khởi động máy này (app tắt đột ngột) không bị coi là đang gọi", () => {
    const since = parseConsent(OUT, "mic")[0]!.since;
    expect(parseConsent(OUT, "mic", undefined, since + 1)).toEqual([]);
    expect(parseConsent(OUT, "mic", undefined, since - 1)).toHaveLength(1);
  });
  it("bỏ qua chính Agent Island", () => {
    const own = OUT.replace("C:#Program Files#obs#obs64.exe", "C:#Apps#Agent Island#Agent Island.exe").replace(/0x0\n$/m, "0x0\n");
    const out = own + "\nHKEY_CURRENT_USER\\X\\C:#Apps#Agent Island#Agent Island.exe\n    LastUsedTimeStart    REG_QWORD    0x1dc6b9b6c0f7e00\n    LastUsedTimeStop    REG_QWORD    0x0\n";
    expect(parseConsent(out, "mic", "C:\\Apps\\Agent Island\\Agent Island.exe").map((x) => x.app)).toEqual(["Zoom"]);
  });
  it("không có gì đang dùng", () => expect(parseConsent("", "cam")).toEqual([]));
});
