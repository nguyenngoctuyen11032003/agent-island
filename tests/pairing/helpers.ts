import { createPairingCore, type PairingStorePort, type StoredPhoneDevice, type PairingCoreOptions } from "../../src/core/pairing";
import type { PairingLogEntry } from "../../src/core/m7-types";

/** PRNG hạt giống cố định (mulberry32) → byte. Chỉ dùng cho test. */
export function seededBytes(seed: number): (n: number) => Uint8Array {
  let a = seed >>> 0;
  const next = () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
  return (n) => Uint8Array.from({ length: n }, () => Math.floor(next() * 256));
}

export class MemStore implements PairingStorePort {
  devices: StoredPhoneDevice[] = [];
  log: PairingLogEntry[] = [];
  saves = 0;
  failSave = false;
  loadDevices() { return this.devices.map((d) => ({ ...d })); }
  saveDevices(d: StoredPhoneDevice[]) {
    if (this.failSave) throw new Error("disk full");
    this.saves++;
    this.devices = d.map((x) => ({ ...x }));
  }
  appendLog(e: PairingLogEntry) { this.log.push({ ...e }); }
  readLog(limit: number) { return this.log.slice(-limit).reverse(); }
  clearLog() { const n = this.log.length; this.log = []; return n; }
  pruneLog(olderThan: number, max: number) { this.log = this.log.filter((e) => e.at >= olderThan).slice(-max); }
}

export const T0 = 1_700_000_000_000;
export function setup(over: Partial<PairingCoreOptions> & { seed?: number } = {}) {
  const store = (over.store as MemStore | undefined) ?? new MemStore();
  const clock = { t: T0 };
  const core = createPairingCore({ store, randomBytes: seededBytes(over.seed ?? 1), now: () => clock.t, ...over });
  return { core, store, clock };
}
/** Ghép một thiết bị qua đường chính thức; trả id + bí mật. */
export function pairOne(core: ReturnType<typeof createPairingCore>, now: number, remote = "192.168.1.50", name?: string) {
  const { code } = core.startPairing(now);
  const r = core.redeem(code, remote, name, now + 1000);
  if (!r.ok) throw new Error("ghép thất bại: " + r.reason);
  return { id: r.device.id, secret: r.secret, device: r.device };
}
