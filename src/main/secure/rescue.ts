/**
 * Tự cứu dữ liệu đã bị gạt sang `<tệp>.unreadable-<ts>` khi khóa của nó mở lại được: gom mọi DEK mở được (khóa hiện tại, `vault.key.unreadable-*` mở bằng
 * safeStorage, bằng bản bọc DPAPI, hoặc bằng khóa os_crypt trong một `Local State` khác), giải mã, GỘP vào kho đang chạy (kho quyết định cái nào mới hơn).
 * Thứ tự an toàn: gộp → kho báo đã ghi đĩa → mới đổi tên bản bị gạt thành `.recovered-<ts>` (không xóa). Không mở được thì để nguyên, lần sau thử lại;
 * PowerShell chỉ chạy khi có tổ hợp khóa/tệp mới. Không log nội dung, tên hội thoại hay khóa. Không import electron. Không ném.
 */
import { createHash } from "node:crypto";
import { readdirSync, readFileSync, renameSync } from "node:fs";
import { join } from "node:path";
import { readJsonSafe, writeJsonAtomic } from "../safe-fs";
import type { Dpapi, DpapiJob } from "./dpapi";
import { openOsCrypt, readOsKeyBlob } from "./os-key";
import type { Seal } from "./seal";
import { decryptText, keyShape, parseDek, wrapsOf, type KeyFile, type Vault } from "./vault";

export interface RescueStore {
  /** Tên tệp dữ liệu, ví dụ `conversations.json`. */
  base: string;
  /** Gộp giá trị đã giải mã và GHI ĐĨA; trả số mục thêm/cập nhật, undefined = chưa ghi được (giữ tệp để thử lại). */
  merge(value: unknown): number | undefined;
}
export interface RescueDeps {
  dir: string;
  seal: Seal;
  vault: Vault;
  dpapi?: Dpapi;
  localStates: () => string[];
  stores: readonly RescueStore[];
  log?: (m: string) => void;
}
export interface RescueResult { /** Số tệp đã cứu. */ recovered: number; /** Số mục được thêm/cập nhật. */ items: number; /** Số tệp vẫn chưa mở được. */ pending: number }

const STATE = "key-rescue.json";
const KEY_RE = /^vault\.key(?:\.bak)?\.unreadable-\d+$/;

export async function rescueSetAside(d: RescueDeps): Promise<RescueResult> {
  const res: RescueResult = { recovered: 0, items: 0, pending: 0 };
  try {
    if (!d.vault.active()) return res;
    const names = readdirSync(d.dir);
    let pending = names.flatMap((name) => {
      const m = /^(.+?)(?:\.bak)?\.unreadable-(\d+)$/.exec(name);
      const store = m && d.stores.find((s) => s.base === m[1]);
      return store ? [{ name, ts: Number(m[2]), store }] : [];
    }).sort((a, b) => a.ts - b.ts);
    if (!pending.length) return res;

    const attempt = (open: (raw: string) => string | undefined): void => {
      pending = pending.filter((p) => {
        const file = join(d.dir, p.name);
        try {
          const text = open(readFileSync(file, "utf8"));
          if (text === undefined) return true;
          const n = p.store.merge(JSON.parse(text));
          if (n === undefined) return true;
          renameSync(file, join(d.dir, p.name.replace(".unreadable-", ".recovered-")));
          res.recovered++; res.items += n;
          return false;
        } catch { return true; }
      });
    };
    const withDek = (dek: Buffer) => (raw: string): string | undefined => { try { return decryptText(dek, raw); } catch { return undefined; } };

    attempt((raw) => { try { return d.vault.decode(raw); } catch { return undefined; } });
    const locked: Array<{ name: string; key: KeyFile }> = [];
    for (const name of names.filter((n) => KEY_RE.test(n))) {
      if (!pending.length) break;
      let key: KeyFile | undefined;
      try { key = keyShape(JSON.parse(readFileSync(join(d.dir, name), "utf8"))); } catch { /* hỏng */ }
      if (!key) continue;
      let dek: Buffer | undefined;
      for (const w of wrapsOf(key)) { try { dek = parseDek(await d.seal.open(w)); if (dek) break; } catch { /* của view khác */ } }
      if (dek) attempt(withDek(dek)); else locked.push({ name, key });
    }

    if (pending.length && locked.length && d.dpapi) {
      const osKeys = [...new Set(d.localStates().map(readOsKeyBlob).filter((b): b is string => !!b))];
      const escrow = locked.filter((l) => l.key.dp);
      const jobs: DpapiJob[] = [...escrow.map((l) => ({ op: "open" as const, data: l.key.dp! })), ...osKeys.map((data) => ({ op: "os-key" as const, data }))];
      const stateFile = join(d.dir, STATE);
      const tried = createHash("sha256").update(JSON.stringify([pending.map((p) => p.name), locked.map((l) => l.name).sort(), jobs.map((j) => j.data).sort()])).digest("hex");
      if (jobs.length && readJsonSafe<{ tried?: unknown }>(stateFile, { quarantine: false }).value?.tried !== tried) {
        const out = await d.dpapi.run(jobs);
        if (out) {
          out.forEach((o, i) => {
            if (o === undefined || !pending.length) return;
            if (jobs[i]!.op === "open") { const dek = parseDek(o); if (dek) attempt(withDek(dek)); return; }
            const k = Buffer.from(o, "base64");
            for (const l of locked) for (const w of wrapsOf(l.key)) { const dek = parseDek(openOsCrypt(k, Buffer.from(w, "base64"))); if (dek) attempt(withDek(dek)); }
          });
          if (pending.length) { try { writeJsonAtomic(stateFile, { v: 1, tried }, { backup: false }); } catch { /* lần sau thử lại */ } }
        }
      }
    }
    res.pending = pending.length;
    if (res.recovered) d.log?.(`đã tự khôi phục ${res.recovered} tệp dữ liệu từng không mở được (${res.items} mục được gộp lại)`);
    if (res.pending) d.log?.(`còn ${res.pending} tệp chưa mở được khóa: giữ nguyên, sẽ thử lại`);
  } catch (e) { d.log?.(`khôi phục dữ liệu lỗi (${e instanceof Error ? e.name : "lỗi"}): tệp giữ nguyên`); }
  return res;
}
