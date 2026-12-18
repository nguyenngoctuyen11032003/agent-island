// "Xuất dữ liệu" (Sao lưu và đặt lại) phải đọc được các tệp đã mã hóa nghỉ và xuất dạng ĐỌC ĐƯỢC (mang sang máy khác được).
import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { exportData } from "../../src/main/priv/export";
import { dataInventory } from "../../src/main/priv/inventory";
import { classifyData } from "../../src/core/priv-data";
import { writeJsonAtomic } from "../../src/main/safe-fs";
import { bindDataVault, dataCodec } from "../../src/main/secure/data-codec";
import { createSeal } from "../../src/main/secure/seal";
import { ENC_PREFIX, Vault } from "../../src/main/secure/vault";
import { listAll, sandbox, readAllText, type Sandbox } from "../priv/helpers";
import { fakeSafeStorage } from "./helpers";

let sb: Sandbox;
beforeEach(() => { sb = sandbox(); });
afterEach(() => { bindDataVault(undefined); sb.cleanup(); });

const T0 = Date.UTC(2026, 5, 1, 10, 0, 0);
const dest = () => { const d = join(sb.root, "Downloads"); mkdirSync(d, { recursive: true }); return d; };

async function seedEncrypted(user = "alice") {
  const v = new Vault({ seal: createSeal(fakeSafeStorage(user)), keyFile: join(sb.dataDir, "vault.key") });
  await v.init(); bindDataVault(v);
  writeJsonAtomic(join(sb.dataDir, "conversations.json"), [{ id: "c", title: "Chuyện trò", tokens: 7 }], { codec: dataCodec });
  writeJsonAtomic(join(sb.dataDir, "sessions.json"), [{ id: "s1", projectName: "du-an" }], { codec: dataCodec });
  expect(readFileSync(join(sb.dataDir, "sessions.json"), "utf8").startsWith(ENC_PREFIX)).toBe(true);
}

describe("xuất dữ liệu với tệp mã hóa nghỉ", () => {
  it("xuất dạng đọc được; vault.key KHÔNG bao giờ được xuất; README nói rõ", async () => {
    await seedEncrypted();
    const r = exportData(sb.env, dest(), { now: T0 });
    expect(r.ok).toBe(true);
    const files = listAll(r.dir!);
    expect(files).toEqual(expect.arrayContaining(["data/conversations.json", "data/sessions.json"]));
    expect(files.some((f) => f.includes("vault"))).toBe(false);
    expect(JSON.parse(readFileSync(join(r.dir!, "data", "sessions.json"), "utf8"))).toEqual([{ id: "s1", projectName: "du-an" }]);
    expect(JSON.parse(readFileSync(join(r.dir!, "data", "conversations.json"), "utf8"))[0]).toMatchObject({ title: "Chuyện trò", tokens: 7 });
    expect(readAllText(r.dir!)).not.toContain(ENC_PREFIX);
    expect(readFileSync(join(r.dir!, "README.md"), "utf8")).toMatch(/mã hóa trên đĩa[\s\S]*chữ thường|encrypted on disk[\s\S]*plain text/);
  });
  it("không giải mã được (khác tài khoản): bỏ qua tệp đó với lý do 'encrypted', không ném, không xuất rác", async () => {
    await seedEncrypted("alice");
    const other = new Vault({ seal: createSeal(fakeSafeStorage("bob")), keyFile: join(sb.root, "other.key") });
    await other.init(); bindDataVault(other);
    const r = exportData(sb.env, dest(), { now: T0 });
    expect(r.ok).toBe(true);
    const m = JSON.parse(readFileSync(join(r.dir!, "manifest.json"), "utf8")) as { skipped: Array<{ name: string; reason: string }> };
    expect(m.skipped).toEqual(expect.arrayContaining([{ name: "sessions.json", reason: "encrypted" }, { name: "conversations.json", reason: "encrypted" }]));
    expect(listAll(r.dir!).some((f) => f.endsWith("sessions.json"))).toBe(false);
  });
  it("vault.key: là bí mật, không xuất, có trong kiểm kê để xóa", async () => {
    await seedEncrypted();
    writeFileSync(join(sb.dataDir, "vault.key.unreadable-1"), "{}");
    for (const n of ["vault.key", "vault.key.bak", "vault.key.unreadable-1"]) expect(classifyData(n)).toMatchObject({ secret: true, export: "none", skip: "encrypted" });
    const inv = dataInventory(sb.env);
    expect(inv.find((i) => i.path.endsWith("/vault.key"))).toMatchObject({ secret: true, exportable: false, action: "delete" });
  });
});
