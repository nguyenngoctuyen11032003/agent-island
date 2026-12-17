import { describe, expect, it } from "vitest";
import { X509Certificate } from "node:crypto";
import { createServer, request } from "node:https";
import type { AddressInfo } from "node:net";
import { mkdtempSync, rmSync, readFileSync, statSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { certFingerprint, derInteger, derOid, derTime, fileSecretFiles, generateSelfSigned, ipBytes, loadOrCreateTls, memorySecretFiles, sameFingerprint, TLS_CERT_FILE, TLS_KEY_FILE } from "../../src/main/phone/tls";

describe("ASN.1 tối giản", () => {
  it("INTEGER, OID, thời gian", () => {
    expect([...derInteger(2)]).toEqual([0x02, 0x01, 0x02]);
    expect([...derInteger(Buffer.from([0x80]))]).toEqual([0x02, 0x02, 0x00, 0x80]);
    expect([...derInteger(Buffer.from([0x00, 0x00, 0x7f]))]).toEqual([0x02, 0x01, 0x7f]);
    expect(derOid("1.2.840.10045.4.3.2").toString("hex")).toBe("06082a8648ce3d040302");
    expect(derOid("2.5.29.17").toString("hex")).toBe("0603551d11");
    expect(derTime(Date.UTC(2030, 0, 2, 3, 4, 5)).toString("ascii")).toContain("300102030405Z");
    expect(derTime(Date.UTC(2055, 0, 2, 3, 4, 5))[0]).toBe(0x18);
  });
  it("IP → byte", () => {
    expect([...ipBytes("192.168.1.5")!]).toEqual([192, 168, 1, 5]);
    expect(ipBytes("::1")!.length).toBe(16);
    expect(ipBytes("fd12:3456::1")!.toString("hex")).toBe("fd123456000000000000000000000001");
    expect([...ipBytes("::ffff:1.2.3.4")!.subarray(12)]).toEqual([1, 2, 3, 4]);
    expect(ipBytes("không phải ip")).toBeNull();
  });
});

describe("chứng chỉ tự ký", () => {
  it("Node đọc được, SAN đúng IP, ECDSA P-256, đúng hạn", () => {
    const now = Date.UTC(2026, 5, 1);
    const g = generateSelfSigned({ ip: "192.168.1.23", now });
    const x = new X509Certificate(g.certPem);
    expect(x.subject).toBe("CN=Agent Island");
    expect(x.subjectAltName).toBe("IP Address:192.168.1.23");
    expect(x.checkIP("192.168.1.23")).toBe("192.168.1.23");
    expect(x.checkIP("192.168.1.24")).toBeUndefined();
    expect(x.ca).toBe(false);
    expect(x.publicKey.asymmetricKeyType).toBe("ec");
    expect(x.publicKey.asymmetricKeyDetails?.namedCurve).toBe("prime256v1");
    expect(x.verify(x.publicKey)).toBe(true); // tự ký, chữ ký hợp lệ
    expect(Date.parse(x.validTo)).toBe(Math.floor(g.notAfter / 1000) * 1000);
    expect(Date.parse(x.validTo) - now).toBeGreaterThan(360 * 86_400_000);
    expect(x.keyUsage).toEqual(["1.3.6.1.5.5.7.3.1"]);
  });
  it("hai lần sinh cho serial và khóa khác nhau", () => {
    const a = new X509Certificate(generateSelfSigned({ ip: "10.0.0.1" }).certPem), b = new X509Certificate(generateSelfSigned({ ip: "10.0.0.1" }).certPem);
    expect(a.serialNumber).not.toBe(b.serialNumber);
    expect(a.fingerprint256).not.toBe(b.fingerprint256);
  });
  it("IPv6 vào SAN", () => {
    const x = new X509Certificate(generateSelfSigned({ ip: "fd12::5" }).certPem);
    expect(x.checkIP("fd12::5")).toBeDefined();
  });
  it("IP rác thì ném lỗi", () => {
    expect(() => generateSelfSigned({ ip: "abc" })).toThrow();
  });
  it("dấu vân tay: nhóm 4 hex, khớp fingerprint256 của Node", () => {
    const g = generateSelfSigned({ ip: "10.1.1.1" });
    const fp = certFingerprint(g.certPem);
    expect(fp).toMatch(/^([0-9A-F]{4} ){15}[0-9A-F]{4}$/);
    expect(sameFingerprint(fp, new X509Certificate(g.certPem).fingerprint256)).toBe(true);
    expect(sameFingerprint(fp, "AA")).toBe(false);
  });
  it("https.createServer chạy thật với chứng chỉ này", async () => {
    const g = generateSelfSigned({ ip: "127.0.0.1" });
    const srv = createServer({ key: g.keyPem, cert: g.certPem }, (_q, r) => r.end("ok"));
    await new Promise<void>((r) => srv.listen(0, "127.0.0.1", r));
    try {
      const body = await new Promise<string>((res, rej) => {
        const q = request({ host: "127.0.0.1", port: (srv.address() as AddressInfo).port, rejectUnauthorized: false }, (r) => {
          const fp = (r.socket as import("node:tls").TLSSocket).getPeerCertificate().fingerprint256;
          expect(sameFingerprint(fp, certFingerprint(g.certPem))).toBe(true);
          let d = ""; r.on("data", (c) => (d += c)); r.on("end", () => res(d));
        });
        q.on("error", rej); q.end();
      });
      expect(body).toBe("ok");
    } finally { srv.closeAllConnections(); srv.close(); }
  });
});

describe("nạp hoặc tạo", () => {
  const now = Date.UTC(2026, 5, 1);
  it("tạo rồi dùng lại; đổi IP hoặc sắp hết hạn thì tái sinh", () => {
    const files = memorySecretFiles();
    const a = loadOrCreateTls({ files, ip: "192.168.1.5", now });
    expect(a.ok && a.regenerated).toBe(true);
    const b = loadOrCreateTls({ files, ip: "192.168.1.5", now: now + 86_400_000 });
    expect(b.ok && !b.regenerated).toBe(true);
    if (a.ok && b.ok) expect(b.fingerprint).toBe(a.fingerprint);
    const c = loadOrCreateTls({ files, ip: "192.168.1.6", now });
    expect(c.ok && c.regenerated).toBe(true);
    if (a.ok && c.ok) expect(c.fingerprint).not.toBe(a.fingerprint);
    const d = loadOrCreateTls({ files, ip: "192.168.1.6", now: now + 340 * 86_400_000 });
    expect(d.ok && d.regenerated).toBe(true);
  });
  it("khóa không khớp chứng chỉ hoặc file hỏng → tái sinh, không ném", () => {
    const files = memorySecretFiles();
    loadOrCreateTls({ files, ip: "10.0.0.2", now });
    files.files.set(TLS_KEY_FILE, generateSelfSigned({ ip: "10.0.0.2" }).keyPem);
    const r = loadOrCreateTls({ files, ip: "10.0.0.2", now });
    expect(r.ok && r.regenerated).toBe(true);
    files.files.set(TLS_CERT_FILE, "rác");
    const r2 = loadOrCreateTls({ files, ip: "10.0.0.2", now });
    expect(r2.ok && r2.regenerated).toBe(true);
  });
  it("IP lỗi hoặc kho ghi lỗi → ok:false", () => {
    expect(loadOrCreateTls({ files: memorySecretFiles(), ip: "xyz" }).ok).toBe(false);
    const bad = { read: () => null, write: () => { throw new Error("đĩa đầy"); } };
    const r = loadOrCreateTls({ files: bad, ip: "10.0.0.2" });
    expect(r).toEqual({ ok: false, error: "đĩa đầy" });
  });
  it("kho file thật: ghi vào thư mục, đọc lại được, không để file tmp", () => {
    const dir = mkdtempSync(join(tmpdir(), "ai-tls-"));
    try {
      const files = fileSecretFiles(join(dir, "sub"), { restrictAcl: false });
      const r = loadOrCreateTls({ files, ip: "127.0.0.1" });
      expect(r.ok).toBe(true);
      expect(readFileSync(join(dir, "sub", TLS_KEY_FILE), "utf8")).toContain("PRIVATE KEY");
      if (process.platform !== "win32") expect(statSync(join(dir, "sub", TLS_KEY_FILE)).mode & 0o077).toBe(0);
      const again = loadOrCreateTls({ files, ip: "127.0.0.1" });
      expect(again.ok && !again.regenerated).toBe(true);
    } finally { rmSync(dir, { recursive: true, force: true }); }
  });
});
