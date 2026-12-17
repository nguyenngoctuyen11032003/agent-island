import { describe, expect, it } from "vitest";
import { DEFAULT_PAIRING_SETTINGS, PAIRING_CODE_TTL_MS, type NetIface, type PairStatus, type PairingLogEntry, type PhoneDevice } from "../../src/core/m7-types";
import {
  activeDevices, cleanDetail, codeFraction, countdownBucket, deriveView, describeLog, filterLog, fingerprintRows, formatClock, formatCode, formatCountdown, formatWhen, fullFingerprint,
  groupFingerprint, ifaceKind, isWildcardAddress, keepDaysOptions, matchIface, normalizeFingerprint, normalizePublicNetwork, relativeTime, safeHttpsUrl, selectableIfaces, shortFingerprint,
  spokenCode, validateDeviceName, validCode, withinKeepDays, type PhoneViewInput,
} from "../../src/renderer/phone/model";

const NOW = Date.UTC(2026, 4, 12, 9, 30, 0);
const dev = (p: Partial<PhoneDevice> & { id: string }): PhoneDevice => ({ name: p.id, pairedAt: NOW - 86_400_000, lastSeenAt: NOW - 60_000, keyFingerprint: "AB12CD34EF56", ...p });
const net = (p: Partial<NetIface> & { name: string; address: string }): NetIface => ({ family: "IPv4", internal: false, likelyVirtual: false, ...p });
const FP = "AB:CD:EF:01:23:45:67:89:AA:BB:CC:DD:EE:FF:00:11:22:33:44:55:66:77:88:99:12:34:56:78:9A:BC:DE:F0";

describe("mã ghép và đếm ngược", () => {
  it("chỉ nhận đúng 6 chữ số", () => {
    expect(validCode("123456")).toBe(true);
    for (const bad of ["12345", "1234567", "12345a", "", " 12345", undefined, null, 123456, "١٢٣٤٥٦"]) expect(validCode(bad)).toBe(false);
  });
  it("formatCode nhóm 3+3, mã lạ → rỗng (không hiện chuỗi lạ như một mã)", () => {
    expect(formatCode("123456")).toBe("123 456");
    expect(formatCode("abc")).toBe("");
    expect(formatCode(undefined)).toBe("");
    expect(spokenCode("123456")).toBe("1 2 3 4 5 6");
    expect(spokenCode("<script>")).toBe("");
  });
  it("formatCountdown làm tròn lên, không âm, chịu giá trị xấu", () => {
    expect(formatCountdown(PAIRING_CODE_TTL_MS)).toBe("2:00");
    expect(formatCountdown(119_400)).toBe("2:00");
    expect(formatCountdown(119_000)).toBe("1:59");
    expect(formatCountdown(61_000)).toBe("1:01");
    expect(formatCountdown(1)).toBe("0:01");
    expect(formatCountdown(0)).toBe("0:00");
    expect(formatCountdown(-5000)).toBe("0:00");
    expect(formatCountdown(Number.NaN)).toBe("0:00");
    expect(formatCountdown(Infinity)).toBe("0:00");
    expect(formatCountdown(3_599_000)).toBe("59:59");
  });
  it("mốc aria-live đổi đúng ở 60 s, 30 s, 10 s, hết hạn", () => {
    expect(countdownBucket(120_000)).toBe("gt1m");
    expect(countdownBucket(60_001)).toBe("gt1m");
    expect(countdownBucket(60_000)).toBe("lt1m");
    expect(countdownBucket(30_001)).toBe("lt1m");
    expect(countdownBucket(30_000)).toBe("lt30s");
    expect(countdownBucket(10_001)).toBe("lt30s");
    expect(countdownBucket(10_000)).toBe("lt10s");
    expect(countdownBucket(1)).toBe("lt10s");
    expect(countdownBucket(0)).toBe("expired");
    expect(countdownBucket(-1)).toBe("expired");
    expect(countdownBucket(Number.NaN)).toBe("expired");
  });
  it("trong 120 s chỉ có tối đa 4 lần đổi mốc (không đọc từng giây)", () => {
    let last = "", changes = 0;
    for (let ms = 120_000; ms >= 0; ms -= 1000) { const b = countdownBucket(ms); if (b !== last) { changes++; last = b; } }
    expect(changes).toBe(5);
  });
  it("codeFraction kẹp 0..1", () => {
    expect(codeFraction(PAIRING_CODE_TTL_MS)).toBe(1);
    expect(codeFraction(PAIRING_CODE_TTL_MS / 2)).toBe(0.5);
    expect(codeFraction(-10)).toBe(0);
    expect(codeFraction(PAIRING_CODE_TTL_MS * 5)).toBe(1);
    expect(codeFraction(Number.NaN)).toBe(0);
    expect(codeFraction(100, 0)).toBe(0);
  });
});

describe("thời gian", () => {
  it("thời gian tương đối", () => {
    expect(relativeTime(0, NOW)).toEqual({ key: "never" });
    expect(relativeTime(undefined, NOW)).toEqual({ key: "never" });
    expect(relativeTime(Number.NaN, NOW)).toEqual({ key: "never" });
    expect(relativeTime(NOW - 10_000, NOW)).toEqual({ key: "t_now" });
    expect(relativeTime(NOW + 600_000, NOW)).toEqual({ key: "t_now" });
    expect(relativeTime(NOW - 44_000, NOW)).toEqual({ key: "t_now" });
    expect(relativeTime(NOW - 50_000, NOW)).toEqual({ key: "t_min", n: 1 });
    expect(relativeTime(NOW - 5 * 60_000, NOW)).toEqual({ key: "t_min", n: 5 });
    expect(relativeTime(NOW - 59 * 60_000, NOW)).toEqual({ key: "t_min", n: 59 });
    expect(relativeTime(NOW - 3 * 3_600_000, NOW)).toEqual({ key: "t_hour", n: 3 });
    expect(relativeTime(NOW - 23 * 3_600_000, NOW)).toEqual({ key: "t_hour", n: 23 });
    expect(relativeTime(NOW - 2 * 86_400_000, NOW)).toEqual({ key: "t_day", n: 2 });
    expect(relativeTime(NOW - 400 * 86_400_000, NOW)).toEqual({ key: "t_day", n: 400 });
  });
  it("formatWhen/formatClock theo múi giờ, rỗng khi không hợp lệ", () => {
    expect(formatWhen(NOW, "vi", "UTC")).toBe("12/05 09:30");
    expect(formatWhen(NOW, "en", "UTC")).toBe("05/12 09:30");
    expect(formatWhen(Date.UTC(2026, 0, 3, 0, 5), "vi", "UTC")).toBe("03/01 00:05");
    expect(formatWhen(0, "vi")).toBe("");
    expect(formatWhen(undefined, "en")).toBe("");
    expect(formatWhen(NOW, "vi", "Khong/CoThat")).toBe("");
    expect(formatClock(NOW, "UTC")).toBe("09:30");
    expect(formatClock(Number.NaN)).toBe("");
  });
});

describe("dấu vân tay", () => {
  it("chuẩn hóa: chỉ hex, viết hoa", () => {
    expect(normalizeFingerprint("ab:cd ef-01")).toBe("ABCDEF01");
    expect(normalizeFingerprint(undefined)).toBe("");
    expect(normalizeFingerprint("zzz")).toBe("");
  });
  it("nhóm 4 ký tự, hàng 8 nhóm (SHA-256 = 2 hàng)", () => {
    const g = groupFingerprint(FP);
    expect(g).toHaveLength(16);
    expect(g.every((x) => x.length === 4)).toBe(true);
    expect(g[0]).toBe("ABCD");
    const rows = fingerprintRows(FP);
    expect(rows).toHaveLength(2);
    expect(rows[0]).toHaveLength(8);
    expect(rows.flat().join("")).toBe(normalizeFingerprint(FP));
  });
  it("nhóm cuối ngắn vẫn giữ; rỗng → không hàng", () => {
    expect(groupFingerprint("ABCDEF1")).toEqual(["ABCD", "EF1"]);
    expect(fingerprintRows("")).toEqual([]);
    expect(fingerprintRows(undefined)).toEqual([]);
  });
  it("rút gọn có dấu … chỉ khi còn nữa", () => {
    expect(shortFingerprint(FP)).toBe("ABCD EF01…");
    expect(shortFingerprint("AB12CD34")).toBe("AB12 CD34");
    expect(shortFingerprint("AB12")).toBe("AB12");
    expect(shortFingerprint("")).toBe("");
    expect(shortFingerprint(FP, 4)).toBe("ABCD EF01 2345 6789…");
  });
  it("fullFingerprint cách nhau bằng khoảng trắng", () => {
    expect(fullFingerprint("ABCDEF0123")).toBe("ABCD EF01 23");
  });
});

describe("tên thiết bị", () => {
  const others = [dev({ id: "a", name: "Điện thoại 1" }), dev({ id: "b", name: "Pixel", revoked: true })];
  it("chuẩn hóa khoảng trắng và cắt đầu/cuối", () => {
    expect(validateDeviceName("  Điện   thoại   của   Tuyền ", others)).toEqual({ ok: true, name: "Điện thoại của Tuyền" });
  });
  it("từ chối rỗng, quá dài (đếm ký tự, không đếm byte), ký tự điều khiển/đảo chiều", () => {
    expect(validateDeviceName("", others)).toEqual({ ok: false, reason: "empty" });
    expect(validateDeviceName("   ", others)).toEqual({ ok: false, reason: "empty" });
    expect(validateDeviceName("a".repeat(41), others)).toEqual({ ok: false, reason: "long" });
    expect(validateDeviceName("a".repeat(40), others).ok).toBe(true);
    expect(validateDeviceName("ă".repeat(40), others).ok).toBe(true);
    expect(validateDeviceName("x\u0000y", others)).toEqual({ ok: false, reason: "chars" });
    expect(validateDeviceName("evil\u202Egnp.exe", others)).toEqual({ ok: false, reason: "chars" });
    expect(validateDeviceName("a\u200Fb", others)).toEqual({ ok: false, reason: "chars" });
  });
  it("tab/xuống dòng được gộp thành khoảng trắng (không bị coi là ký tự lạ)", () => {
    expect(validateDeviceName("a\tb\nc", others)).toEqual({ ok: true, name: "a b c" });
  });
  it("trùng tên (không phân biệt hoa thường/Unicode) với thiết bị khác còn hiệu lực bị từ chối; chính nó hoặc đã thu hồi thì được", () => {
    expect(validateDeviceName("điện thoại 1", others)).toEqual({ ok: false, reason: "dup" });
    expect(validateDeviceName("điện thoại 1", others, "a")).toEqual({ ok: true, name: "điện thoại 1" });
    expect(validateDeviceName("Pixel", others)).toEqual({ ok: true, name: "Pixel" });
    // NFD vs NFC
    expect(validateDeviceName("Điện thoại 1".normalize("NFD"), others)).toEqual({ ok: false, reason: "dup" });
  });
  it("activeDevices bỏ thiết bị đã thu hồi, mới thấy nhất lên đầu", () => {
    const l = activeDevices([dev({ id: "old", lastSeenAt: 1000 }), dev({ id: "rev", revoked: true }), dev({ id: "new", lastSeenAt: 9000 }), dev({ id: "never", lastSeenAt: 0, pairedAt: 5 })]);
    expect(l.map((d) => d.id)).toEqual(["new", "old", "never"]);
  });
});

describe("nhật ký", () => {
  const L = (p: Partial<PairingLogEntry> & { at: number; kind: PairingLogEntry["kind"] }): PairingLogEntry => ({ ...p });
  const log = [
    L({ at: 100, kind: "pair-start" }),
    L({ at: 200, kind: "pair-ok", deviceName: "Pixel", deviceId: "p" }),
    L({ at: 300, kind: "connect", deviceName: "Pixel", deviceId: "p", remote: "192.168.1.20" }),
    L({ at: 400, kind: "decide", deviceName: "iPhone", deviceId: "i", detail: "allow npm test" }),
    L({ at: 500, kind: "lockout", remote: "192.168.1.99" }),
    L({ at: 500, kind: "reject", remote: "192.168.1.98" }),
    L({ at: 600, kind: "revoke", deviceName: "Pixel", deviceId: "p" }),
  ];
  it("sắp xếp mới nhất lên đầu, cùng giờ thì mục sau lên trước (ổn định)", () => {
    const r = filterLog(log, { group: "all", query: "" });
    expect(r.map((e) => e.at)).toEqual([600, 500, 500, 400, 300, 200, 100]);
    expect(r[1]!.kind).toBe("reject");
    expect(r[2]!.kind).toBe("lockout");
  });
  it("không sửa mảng gốc", () => {
    const copy = [...log];
    filterLog(log, { group: "all", query: "" });
    expect(log).toEqual(copy);
  });
  it("lọc theo nhóm", () => {
    expect(filterLog(log, { group: "pairing", query: "" }).map((e) => e.kind)).toEqual(["pair-ok", "pair-start"]);
    expect(filterLog(log, { group: "connect", query: "" })).toHaveLength(1);
    expect(filterLog(log, { group: "decide", query: "" })).toHaveLength(1);
    expect(filterLog(log, { group: "security", query: "" }).map((e) => e.kind).sort()).toEqual(["lockout", "reject", "revoke"]);
  });
  it("lọc theo từ khóa (tên, địa chỉ, chi tiết; không phân biệt hoa thường) và theo thiết bị", () => {
    expect(filterLog(log, { group: "all", query: "PIXEL" })).toHaveLength(3);
    expect(filterLog(log, { group: "all", query: "192.168.1.9" })).toHaveLength(2);
    expect(filterLog(log, { group: "all", query: "npm" })).toHaveLength(1);
    expect(filterLog(log, { group: "all", query: "  " })).toHaveLength(7);
    expect(filterLog(log, { group: "all", query: "không-có" })).toEqual([]);
    expect(filterLog(log, { group: "all", query: "", deviceId: "p" })).toHaveLength(3);
    expect(filterLog(log, { group: "connect", query: "pixel", deviceId: "i" })).toEqual([]);
  });
  it("loại sự kiện lạ không vỡ", () => {
    const odd = [{ at: 1, kind: "future-kind" as never }];
    expect(filterLog(odd, { group: "all", query: "" })).toHaveLength(1);
    expect(filterLog(odd, { group: "security", query: "" })).toHaveLength(0);
    expect(describeLog(odd[0]!).key).toBe("log_unknown");
  });
  it("describeLog đặt khóa theo loại, cắt chi tiết, bỏ ký tự điều khiển", () => {
    expect(describeLog(L({ at: 1, kind: "pair-ok", deviceName: "Pixel" }))).toMatchObject({ key: "log_pair_ok", name: "Pixel" });
    expect(describeLog(L({ at: 1, kind: "connect" })).name).toBe("");
    expect(cleanDetail("a\u0000b\n\nc")).toBe("a b c");
    expect(cleanDetail("x".repeat(500)).length).toBe(160);
    expect(cleanDetail("x".repeat(500)).endsWith("…")).toBe(true);
    expect(cleanDetail(undefined)).toBe("");
  });
  it("cửa sổ N ngày", () => {
    const day = 86_400_000;
    const es = [L({ at: NOW - 40 * day, kind: "connect" }), L({ at: NOW - 5 * day, kind: "connect" })];
    expect(withinKeepDays(es, 30, NOW)).toHaveLength(1);
    expect(withinKeepDays(es, 90, NOW)).toHaveLength(2);
    expect(withinKeepDays(es, 0, NOW)).toHaveLength(2);
  });
  it("keepDaysOptions chứa giá trị hiện tại lạ, sắp tăng dần, không trùng", () => {
    expect(keepDaysOptions(30)).toEqual([7, 30, 90, 180, 365]);
    expect(keepDaysOptions(45)).toEqual([7, 30, 45, 90, 180, 365]);
    expect(keepDaysOptions(Number.NaN)).toEqual([7, 30, 90, 180, 365]);
  });
});

describe("giao diện mạng", () => {
  it("nhận diện ảo/WSL", () => {
    expect(ifaceKind(net({ name: "Wi-Fi", address: "192.168.1.5" }))).toBe("real");
    expect(ifaceKind(net({ name: "vEthernet (WSL (Hyper-V firewall))", address: "172.20.0.1" }))).toBe("wsl");
    expect(ifaceKind(net({ name: "vEthernet (Default Switch)", address: "172.20.0.1" }))).toBe("virtual");
    expect(ifaceKind(net({ name: "Ethernet 2", address: "10.0.0.2", likelyVirtual: true }))).toBe("virtual");
    expect(ifaceKind(net({ name: "VMware Network Adapter VMnet8", address: "192.168.5.1" }))).toBe("virtual");
  });
  it("không bao giờ có lựa chọn 'tất cả' hay loopback", () => {
    const l = selectableIfaces([
      net({ name: "all", address: "0.0.0.0" }), net({ name: "all6", address: "::", family: "IPv6" }), net({ name: "lo", address: "127.0.0.1", internal: true }),
      net({ name: "x", address: "" }), net({ name: "ll", address: "fe80::1", family: "IPv6" }), net({ name: "Wi-Fi", address: "192.168.1.5" }),
    ]);
    expect(l.map((i) => i.address)).toEqual(["192.168.1.5"]);
    expect(isWildcardAddress("0.0.0.0")).toBe(true);
    expect(isWildcardAddress(" :: ")).toBe(true);
    expect(isWildcardAddress("*")).toBe(true);
    expect(isWildcardAddress("192.168.1.5")).toBe(false);
  });
  it("thật trước ảo, IPv4 trước IPv6", () => {
    const l = selectableIfaces([
      net({ name: "vEthernet (WSL)", address: "172.20.0.1" }), net({ name: "VirtualBox Host-Only", address: "192.168.56.1" }),
      net({ name: "Wi-Fi", address: "2001:db8::5", family: "IPv6" }), net({ name: "Ethernet", address: "192.168.1.10" }),
    ]);
    expect(l.map((i) => i.name)).toEqual(["Ethernet", "Wi-Fi", "VirtualBox Host-Only", "vEthernet (WSL)"]);
  });
  it("matchIface theo địa chỉ hoặc tên; wildcard/rỗng → null", () => {
    const l = [net({ name: "Wi-Fi", address: "192.168.1.5" })];
    expect(matchIface(l, "192.168.1.5")?.name).toBe("Wi-Fi");
    expect(matchIface(l, "wi-fi")?.address).toBe("192.168.1.5");
    expect(matchIface(l, "")).toBeNull();
    expect(matchIface(l, "0.0.0.0")).toBeNull();
    expect(matchIface(l, "10.9.9.9")).toBeNull();
  });
  it("normalizePublicNetwork chấp nhận boolean/đối tượng, còn lại không biết", () => {
    expect(normalizePublicNetwork(true)).toBe(true);
    expect(normalizePublicNetwork(false)).toBe(false);
    expect(normalizePublicNetwork({ publicNetwork: true })).toBe(true);
    expect(normalizePublicNetwork({ public: false })).toBe(false);
    expect(normalizePublicNetwork({ category: "Public" })).toBe(true);
    expect(normalizePublicNetwork({ category: "Private" })).toBe(false);
    expect(normalizePublicNetwork(null)).toBeUndefined();
    expect(normalizePublicNetwork("x")).toBeUndefined();
  });
});

describe("safeHttpsUrl", () => {
  it("chỉ https, không địa chỉ 'tất cả'", () => {
    expect(safeHttpsUrl("https://192.168.1.5:8443/")).toBe("https://192.168.1.5:8443/");
    expect(safeHttpsUrl("http://192.168.1.5:8443/")).toBeUndefined();
    expect(safeHttpsUrl("https://0.0.0.0:8443/")).toBeUndefined();
    expect(safeHttpsUrl("https://[::]:8443/")).toBeUndefined();
    expect(safeHttpsUrl("javascript:alert(1)")).toBeUndefined();
    expect(safeHttpsUrl("không phải url")).toBeUndefined();
    expect(safeHttpsUrl(undefined)).toBeUndefined();
  });
});

describe("deriveView: trạng thái → khối giao diện", () => {
  const base: PairStatus = { enabled: true, listening: false, tlsOk: true };
  const input = (p: Partial<PhoneViewInput> = {}): PhoneViewInput => ({
    load: "ready", status: base, settings: { ...DEFAULT_PAIRING_SETTINGS, enabled: true, iface: "192.168.1.5" },
    ifaces: [net({ name: "Wi-Fi", address: "192.168.1.5" })], devices: [], permEnabled: true, now: NOW, ...p,
  });
  it("tải / lỗi / sẵn sàng", () => {
    expect(deriveView(input({ load: "loading", status: null })).mode).toBe("loading");
    expect(deriveView(input({ load: "error", status: null })).mode).toBe("error");
    expect(deriveView(input()).mode).toBe("ready");
    expect(deriveView(input({ status: null })).mode).toBe("loading");
  });
  it("TLS lỗi: bị tắt, công tắc khóa, chặn ghép", () => {
    const v = deriveView(input({ status: { ...base, tlsOk: false } }));
    expect(v.tlsError).toBe(true);
    expect(v.enabled).toBe(false);
    expect(v.toggleDisabled).toBe(true);
    expect(v.pair.state).toBe("blocked");
    expect(v.pair.block).toBe("tls");
  });
  it("mặc định tắt: chặn ghép vì chưa bật", () => {
    const v = deriveView(input({ settings: { ...DEFAULT_PAIRING_SETTINGS } }));
    expect(v.enabled).toBe(false);
    expect(v.pair.block).toBe("disabled");
  });
  it("thứ tự chặn: perm → iface chưa chọn → iface mất", () => {
    expect(deriveView(input({ permEnabled: false })).pair.block).toBe("need-perm");
    expect(deriveView(input({ settings: { ...DEFAULT_PAIRING_SETTINGS, enabled: true, iface: "" } })).pair.block).toBe("need-iface");
    expect(deriveView(input({ settings: { ...DEFAULT_PAIRING_SETTINGS, enabled: true, iface: "0.0.0.0" } })).pair.block).toBe("need-iface");
    const gone = deriveView(input({ settings: { ...DEFAULT_PAIRING_SETTINGS, enabled: true, iface: "10.9.9.9" } }));
    expect(gone.pair.block).toBe("iface-missing");
    expect(gone.iface.missing).toBe(true);
    expect(gone.iface.value).toBe("");
  });
  it("sẵn sàng ghép khi đủ điều kiện", () => {
    const v = deriveView(input());
    expect(v.pair.state).toBe("idle");
    expect(v.iface.selected?.name).toBe("Wi-Fi");
    expect(v.iface.value).toBe("192.168.1.5");
    expect(v.iface.kind).toBe("real");
  });
  it("mã đang hiệu lực: đếm ngược, mốc, tỷ lệ; URL/dấu vân tay chuyển tiếp", () => {
    const v = deriveView(input({ status: { ...base, listening: true, url: "https://192.168.1.5:8443/", code: "123456", codeExpiresAt: NOW + 90_000, certFingerprint: FP } }));
    expect(v.pair.state).toBe("active");
    expect(v.pair.code).toBe("123456");
    expect(v.pair.remainingMs).toBe(90_000);
    expect(v.pair.fraction).toBeCloseTo(0.75);
    expect(v.pair.bucket).toBe("gt1m");
    expect(v.pair.certFingerprint).toBe(FP);
    expect(v.listen).toEqual({ listening: true, url: "https://192.168.1.5:8443/" });
  });
  it("mã hết hạn: trạng thái expired", () => {
    const v = deriveView(input({ status: { ...base, code: "123456", codeExpiresAt: NOW - 1 } }));
    expect(v.pair.state).toBe("expired");
    expect(v.pair.bucket).toBe("expired");
    expect(v.pair.remainingMs).toBe(0);
  });
  it("mã sai định dạng bị bỏ như không có mã", () => {
    const v = deriveView(input({ status: { ...base, code: "12ab56", codeExpiresAt: NOW + 5000 } }));
    expect(v.pair.state).toBe("idle");
    expect(v.pair.code).toBeUndefined();
  });
  it("khóa tạm theo lockedUntil trong tương lai; đã qua thì mở", () => {
    expect(deriveView(input({ status: { ...base, lockedUntil: NOW + 60_000 } })).pair).toMatchObject({ state: "locked", lockedUntil: NOW + 60_000 });
    expect(deriveView(input({ status: { ...base, lockedUntil: NOW - 1 } })).pair.state).toBe("idle");
  });
  it("cảnh báo mạng công cộng chỉ khi bật tính năng", () => {
    expect(deriveView(input({ status: { ...base, publicNetwork: true } })).publicWarning).toBe(true);
    expect(deriveView(input({ status: { ...base, publicNetwork: false } })).publicWarning).toBe(false);
    expect(deriveView(input({ status: { ...base, publicNetwork: true }, settings: { ...DEFAULT_PAIRING_SETTINGS } })).publicWarning).toBe(false);
  });
  it("giao diện ảo được đánh dấu để cảnh báo", () => {
    const v = deriveView(input({ ifaces: [net({ name: "vEthernet (WSL)", address: "192.168.1.5" })] }));
    expect(v.iface.kind).toBe("wsl");
  });
  it("url http hoặc wildcard không làm 'đang nghe'", () => {
    expect(deriveView(input({ status: { ...base, listening: true, url: "http://192.168.1.5:80/" } })).listen.listening).toBe(false);
    expect(deriveView(input({ status: { ...base, listening: true, url: "https://0.0.0.0:8443/" } })).listen.listening).toBe(false);
  });
  it("thiết bị: trống / danh sách (bỏ đã thu hồi)", () => {
    expect(deriveView(input()).devicesView).toBe("empty");
    expect(deriveView(input({ devices: [dev({ id: "r", revoked: true })] })).devicesView).toBe("empty");
    expect(deriveView(input({ devices: [dev({ id: "a" })] })).devicesView).toBe("list");
  });
});
