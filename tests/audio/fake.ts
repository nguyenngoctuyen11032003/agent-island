import type { AudioHelperHandle, AudioLauncher } from "../../src/main/audio/helper";

/** Helper giả: ghi lại lệnh nhận được; test chủ động "in dòng" và "chết". */
export class FakeHelper implements AudioHelperHandle {
  sent: string[] = [];
  killed = false;
  private lineCb: (l: string) => void = () => {};
  private exitCb: (code: number | null, err: string) => void = () => {};
  send(line: string): void { this.sent.push(line); }
  kill(): void { this.killed = true; }
  onLine(cb: (l: string) => void): void { this.lineCb = cb; }
  onExit(cb: (code: number | null, err: string) => void): void { this.exitCb = cb; }
  say(o: unknown): void { this.lineCb(typeof o === "string" ? o : JSON.stringify(o)); }
  die(code: number | null = 1, err = "boom"): void { this.exitCb(code, err); }
}

export function fakeLauncher(): { launch: AudioLauncher; helpers: FakeHelper[]; opts: Array<{ allowSwitch: boolean }> } {
  const helpers: FakeHelper[] = [];
  const opts: Array<{ allowSwitch: boolean }> = [];
  const launch: AudioLauncher = (o) => { const h = new FakeHelper(); helpers.push(h); opts.push(o); return h; };
  return { launch, helpers, opts };
}

export const APP_A = { id: "chrome|92f1fec3", exe: "chrome", name: "Google Chrome", pid: 100, volume: 0.5, muted: false, peak: 0, active: true };
export const APP_B = { id: "zalo|cb87f5ba", exe: "zalo", name: "Zalo", pid: 200, volume: 1, muted: false, peak: 0, active: false };
export const DEV_1 = { id: "{0.0.0.00000000}.{aaa}", name: "Loa", isDefault: true };
export const DEV_2 = { id: "{0.0.0.00000000}.{bbb}", name: "Tai nghe", isDefault: false, bluetooth: true, battery: 80 };

export function listMsg(over: Record<string, unknown> = {}): Record<string, unknown> {
  return { t: "list", master: { volume: 0.4, muted: false, peak: 0 }, apps: [APP_A, APP_B], devices: [DEV_1, DEV_2], ...over };
}
