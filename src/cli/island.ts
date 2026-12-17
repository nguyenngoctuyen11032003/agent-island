#!/usr/bin/env node
/**
 * CLI `island` — vỏ mỏng: nối `process`/`node:fs`/`node:http` vào `runCli` (island-cli.ts).
 * Dùng: island push --title "Build" --progress 0.4 --expires 600
 */
import * as fs from "node:fs";
import { chmodSync } from "node:fs";
import { spawnSync } from "node:child_process";
import { join } from "node:path";
import { runCli } from "./island-cli";
import type { CliIo } from "./island-cli";

/** Thu hẹp quyền tệp chứa token: Windows dùng icacls (bỏ kế thừa, chỉ người dùng hiện tại); nơi khác chmod 600. */
function hardenFile(path: string): boolean {
  try {
    if (process.platform === "win32") {
      const user = process.env.USERNAME;
      if (!user) return false;
      const icacls = join(process.env.SystemRoot ?? "C:\\Windows", "System32", "icacls.exe");
      const r = spawnSync(icacls, [path, "/inheritance:r", "/grant:r", `${user}:F`], { windowsHide: true, stdio: "ignore" });
      return r.status === 0;
    }
    chmodSync(path, 0o600);
    return true;
  } catch {
    return false;
  }
}

/** Đọc một dòng bí mật từ TTY mà không hiện ký tự. */
function readSecret(prompt: string): Promise<string> {
  return new Promise((resolve, reject) => {
    const stdin = process.stdin;
    if (typeof stdin.setRawMode !== "function") return reject(new Error("no raw mode"));
    process.stderr.write(prompt);
    let buf = "";
    stdin.setRawMode(true);
    stdin.resume();
    stdin.setEncoding("utf8");
    const done = (fn: () => void) => {
      stdin.setRawMode(false);
      stdin.pause();
      stdin.removeListener("data", onData);
      process.stderr.write("\n");
      fn();
    };
    const onData = (chunk: string) => {
      for (const ch of chunk) {
        if (ch === "\r" || ch === "\n") return done(() => resolve(buf));
        if (ch === "\u0003" || ch === "\u0004") return done(() => resolve(""));
        if (ch === "\u007f" || ch === "\b") buf = buf.slice(0, -1);
        else buf += ch;
      }
    };
    stdin.on("data", onData);
  });
}

async function main(): Promise<void> {
  const io: CliIo = {
    env: process.env,
    stdin: process.stdin,
    stdout: process.stdout,
    stderr: process.stderr,
    fs,
    hardenFile,
    readSecret: process.stdin.isTTY ? readSecret : undefined,
  };
  // exitCode (không gọi process.exit) để stdout/stderr được xả hết.
  process.exitCode = await runCli(process.argv.slice(2), io);
}

if (require.main === module) void main();
