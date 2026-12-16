#!/usr/bin/env node
// Agent Island hook: nhanh, im lặng, luôn thoát 0.
// Claude Code truyền JSON sự kiện qua stdin. Gửi POST tới app (<=500 ms); nếu lỗi thì ghi vào spool.
// Riêng PermissionRequest (chỉ khi bật "duyệt từ island"): chờ quyết định và in ra stdout.
"use strict";
const fs = require("fs");
const os = require("os");
const path = require("path");
const http = require("http");

const HOME = path.join(os.homedir(), ".agent-island");
const started = Date.now();
// `hook.js --status`: dùng làm status line của Claude Code (nhận JSON có rate_limits/context_window). Không bao giờ in gì.
const STATUS = process.argv.includes("--status");
// `hook.js --source codex`: sự kiện đến từ Codex (cùng định dạng hook của Claude Code).
const AGENT = process.argv.includes("codex") && process.argv.includes("--source") ? "codex" : "claude";

function done() {
  process.exit(0);
}

// Phiên `claude` do chính Agent Island khởi chạy (trợ lý CLI) không phải agent của bạn: bỏ qua.
if (process.env.AGENT_ISLAND_INTERNAL) done();

let input = "";
process.stdin.setEncoding("utf8");
process.stdin.on("data", (c) => (input += c));
process.stdin.on("end", main);
process.stdin.on("error", done);
// Phòng khi stdin không đóng.
setTimeout(() => { if (!input) done(); }, 3000).unref();

function readJson(file) {
  try { return JSON.parse(fs.readFileSync(file, "utf8").replace(/^\uFEFF/, "")); } catch { return null; }
}

function main() {
  try {
    let payload;
    try { payload = JSON.parse((input || "{}").replace(/^\uFEFF/, "")); } catch { return done(); }
    const env = {
      entrypoint: process.env.CLAUDE_CODE_ENTRYPOINT,
      termProgram: process.env.TERM_PROGRAM,
      wtSession: !!process.env.WT_SESSION,
      vscode: Object.keys(process.env).some((k) => k.startsWith("VSCODE_")),
    };
    const claudePid = parseInt(process.env.CLAUDE_PID || "", 10);
    const envelope = {
      v: 1,
      agent: AGENT,
      ts: started,
      claudePid: Number.isFinite(claudePid) ? claudePid : undefined,
      ppid: process.ppid,
      env,
      payload,
    };
    const cfg = readJson(path.join(HOME, "config.json")) || {};
    const token = (() => { try { return fs.readFileSync(path.join(HOME, "token"), "utf8").trim(); } catch { return ""; } })();
    const port = cfg.port || 47631;
    if (STATUS) return sendStatus(payload, cfg, token);
    const wantsDecision = payload.hook_event_name === "PermissionRequest";
    if (wantsDecision && !cfg.approveFromIsland) return done(); // để terminal tự hỏi

    const body = JSON.stringify(envelope);
    const req = http.request(
      {
        host: "127.0.0.1",
        port,
        path: wantsDecision ? "/permission" : "/event",
        method: "POST",
        headers: { "content-type": "application/json", "content-length": Buffer.byteLength(body), "x-agent-island-token": token },
        timeout: wantsDecision ? 590000 : 500,
      },
      (res) => {
        let out = "";
        res.setEncoding("utf8");
        res.on("data", (c) => (out += c));
        res.on("end", () => {
          if (res.statusCode !== 200) return wantsDecision ? done() : spool(body);
          if (wantsDecision && out && out !== "{}") process.stdout.write(out);
          done();
        });
      },
    );
    const fail = () => (wantsDecision ? done() : spool(body));
    req.on("timeout", () => { req.destroy(); fail(); });
    req.on("error", fail);
    req.end(body);
  } catch {
    done();
  }
}

function sendStatus(payload, cfg, token) {
  const body = JSON.stringify({ v: 1, ts: started, payload });
  const req = http.request(
    { host: "127.0.0.1", port: cfg.port || 47631, path: "/status", method: "POST", timeout: 500,
      headers: { "content-type": "application/json", "content-length": Buffer.byteLength(body), "x-agent-island-token": token } },
    (res) => { res.resume(); res.on("end", done); },
  );
  req.on("timeout", () => { req.destroy(); done(); });
  req.on("error", done);
  req.end(body);
}

// Trùng với SPOOL_MAX_BYTES trong src/main/spool.ts: app tắt lâu thì spool không phình vô hạn
// (tối đa 2 file: spool.ndjson + spool.old.ndjson).
const SPOOL_MAX = 4 * 1024 * 1024;

function spool(body) {
  try {
    fs.mkdirSync(HOME, { recursive: true });
    const file = path.join(HOME, "spool.ndjson");
    let size = 0;
    try { size = fs.statSync(file).size; } catch { /* chưa có */ }
    if (size > SPOOL_MAX) {
      try { fs.renameSync(file, path.join(HOME, "spool.old.ndjson")); } catch { /* hook khác vừa xoay: bỏ qua */ }
    }
    fs.appendFileSync(file, body + "\n");
  } catch { /* im lặng */ }
  done();
}
