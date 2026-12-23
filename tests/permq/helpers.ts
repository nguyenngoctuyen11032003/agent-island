import { spawn, type ChildProcess } from "node:child_process";
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { createServer as createNetServer, type Server as NetServer, type Socket } from "node:net";
import type { Server } from "node:http";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { startServer } from "../../src/main/server";
import { PermissionBroker, type BrokerOptions } from "../../src/main/permissions";
import type { HookEnvelope } from "../../src/adapters/hooks";

/** Bộ khung dùng chung của test hàng đợi: hook thật (child_process) + server thật (`startServer`) + `PermissionBroker` thật. Không đụng ~/.agent-island. */
export const HOOK = resolve(__dirname, "../../hook/hook.js");
export const CODEX_HOOK = resolve(__dirname, "../../hook/codex-hook.js");
export const TOKEN = "q".repeat(48);

export interface Run { code: number | null; out: string; err: string; ms: number }
export interface Hook { done: Promise<Run>; proc: ChildProcess }

let nextPort = 49000 + Math.floor(Math.random() * 400);
export const freePort = () => ++nextPort;

export class Rig {
  home = mkdtempSync(join(tmpdir(), "ai-permq-"));
  port = freePort();
  server: Server | undefined;
  broker: PermissionBroker;
  foreign: NetServer | undefined;
  private foreignSockets = new Set<Socket>();
  private procs: ChildProcess[] = [];

  constructor(brokerOpts: BrokerOptions = {}) {
    this.broker = new PermissionBroker(brokerOpts);
    mkdirSync(join(this.home, ".agent-island"));
  }

  writeToken(token = TOKEN) { writeFileSync(join(this.home, ".agent-island", "token"), token); }
  writeConfig(port = this.port) { writeFileSync(join(this.home, ".agent-island", "config.json"), JSON.stringify({ port, approveFromIsland: true })); }

  /** Mở server thật nối với broker thật. */
  async boot(maxPending = 64) {
    this.writeToken(); this.writeConfig();
    this.server = await startServer(this.port, TOKEN, {
      onEvent: () => {},
      onStatus: () => {},
      onPermission: (env: HookEnvelope, res) => {
        const p = (env.payload ?? {}) as Record<string, unknown>;
        this.broker.add(String(p.session_id ?? "?"), p, res);
      },
    }, { maxPending });
  }

  /** Tiến trình lạ chiếm cổng: nhận TCP và chạy `onConn` (rác, im lặng…). */
  async occupy(onConn: (s: Socket) => void) {
    this.foreign = createNetServer((s) => { this.foreignSockets.add(s); s.on("close", () => this.foreignSockets.delete(s)); s.on("error", () => {}); onConn(s); });
    await new Promise<void>((r) => this.foreign!.listen(this.port, "127.0.0.1", r));
  }

  hook(command: string, opts: { file?: string; args?: string[]; env?: Record<string, string>; session?: string } = {}): Hook {
    const t = Date.now();
    const proc = spawn(process.execPath, [opts.file ?? HOOK, ...(opts.args ?? [])], { env: { ...process.env, USERPROFILE: this.home, HOME: this.home, AGENT_ISLAND_HOME: "", AGENT_ISLAND_INTERNAL: "", ...opts.env }, windowsHide: true });
    this.procs.push(proc);
    let out = ""; let err = "";
    proc.stdout.on("data", (c) => (out += c));
    proc.stderr.on("data", (c) => (err += c));
    const done = new Promise<Run>((r) => proc.on("close", (code) => r({ code, out, err, ms: Date.now() - t })));
    proc.stdin.end(JSON.stringify({ hook_event_name: "PermissionRequest", session_id: opts.session ?? "s", tool_name: "Bash", tool_input: { command } }));
    return { done, proc };
  }

  async close() {
    for (const p of this.procs.splice(0)) p.kill();
    for (const s of this.foreignSockets) s.destroy();
    if (this.foreign) await new Promise((r) => this.foreign!.close(r));
    if (this.server) { this.server.closeAllConnections(); await new Promise((r) => this.server!.close(r)); this.server = undefined; }
    rmSync(this.home, { recursive: true, force: true });
  }
}

export async function until(cond: () => boolean, ms = 15_000) {
  const t = Date.now();
  while (!cond()) {
    if (Date.now() - t > ms) throw new Error("hết giờ chờ điều kiện");
    await new Promise((r) => setTimeout(r, 15));
  }
}
export const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));
export const behavior = (out: string) => JSON.parse(out).hookSpecificOutput.decision.behavior as string;
