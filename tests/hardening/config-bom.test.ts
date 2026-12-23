import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { execFile } from "node:child_process";
import { createServer, type Server } from "node:http";
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";

// Lỗi thật: config.json do PowerShell 5.1 ghi có BOM UTF-8 → JSON.parse lỗi → hook (và app) âm thầm dùng mặc định,
// kể cả cổng 47631, nên sự kiện đi nhầm chỗ.
let dir: string;
let server: Server;
beforeEach(() => { dir = mkdtempSync(join(tmpdir(), "ai-bom-")); });
afterEach(async () => {
  await new Promise<void>((r) => (server ? server.close(() => r()) : r()));
  await new Promise((r) => setTimeout(r, 50));
  rmSync(dir, { recursive: true, force: true, maxRetries: 5, retryDelay: 100 });
});

describe("hook.js đọc config.json có BOM", () => {
  it("vẫn dùng đúng cổng trong config", async () => {
    const got: string[] = [];
    server = createServer((req, res) => {
      let b = "";
      req.on("data", (c) => (b += c));
      req.on("end", () => { got.push(`${req.url} ${b}`); res.end("{}"); });
    });
    await new Promise<void>((r) => server.listen(0, "127.0.0.1", () => r()));
    const port = (server.address() as { port: number }).port;

    const home = join(dir, "home");
    mkdirSync(join(home, ".agent-island"), { recursive: true });
    writeFileSync(join(home, ".agent-island", "config.json"), "﻿" + JSON.stringify({ port }));

    const hook = resolve(__dirname, "../../hook/hook.js");
    await new Promise<void>((res, rej) => {
      const p = execFile(process.execPath, [hook], { env: { ...process.env, USERPROFILE: home, HOME: home, AGENT_ISLAND_HOME: "", AGENT_ISLAND_INTERNAL: "" }, timeout: 10_000 }, (e) => (e ? rej(e) : res()));
      p.stdin!.end("﻿" + JSON.stringify({ hook_event_name: "Stop", session_id: "bom" }));
    });

    expect(got).toHaveLength(1);
    expect(got[0]).toContain("/event");
    expect(got[0]).toContain('"session_id":"bom"');
  });
});
