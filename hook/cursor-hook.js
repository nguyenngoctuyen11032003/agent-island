#!/usr/bin/env node
// Agent Island — hook cho Cursor. Nhanh, im lặng, LUÔN thoát mã 0 (lỗi của hook không bao giờ chặn Cursor).
// Cursor đưa JSON sự kiện qua stdin (tài liệu hooks của Cursor; Windows: Cursor chạy lệnh qua PowerShell và pipe JSON vào).
// Gửi tới app ở 127.0.0.1 kèm token; app không chạy → ghi spool. CHỈ quan sát: không bao giờ in quyết định cho hook quyền.
// stdout: duy nhất `{"continue":true}` cho beforeSubmitPrompt (hook có thể chặn lượt gửi nên ta nói rõ là cho đi tiếp); sự kiện khác không in gì.
"use strict";
const fs = require("fs");
const os = require("os");
const path = require("path");
const http = require("http");

const AGENT = "cursor";
const MAX_INPUT = 4 * 1024 * 1024;
const MAX_SPOOL = 5 * 1024 * 1024;
const EVENT_TIMEOUT = 500;

const buildEnvelope = (payload, env, ts, ppid) => ({
  v: 1,
  agent: AGENT,
  ts,
  ppid,
  env: { termProgram: env.TERM_PROGRAM, wtSession: !!env.WT_SESSION, vscode: Object.keys(env).some((k) => k.startsWith("VSCODE_")) },
  payload,
});

function run() {
  const home = (() => { const v = (process.env.AGENT_ISLAND_HOME || "").trim(); return v && path.isAbsolute(v) ? v : path.join(os.homedir(), ".agent-island"); })();
  const started = Date.now();
  let reply = ""; // chỉ đặt khi biết đây là beforeSubmitPrompt
  let finished = false;
  const done = () => {
    if (finished) return; finished = true;
    if (!reply) return process.exit(0);
    try { process.stdout.write(reply, () => process.exit(0)); } catch { process.exit(0); }
    setTimeout(() => process.exit(0), 300).unref();
  };
  process.on("uncaughtException", done);
  process.on("unhandledRejection", done);
  if (process.env.AGENT_ISLAND_INTERNAL) return done();

  const readJson = (f) => { try { return JSON.parse(fs.readFileSync(f, "utf8").replace(/^\uFEFF/, "")); } catch { return null; } };
  const spool = (body) => {
    try {
      fs.mkdirSync(home, { recursive: true });
      const f = path.join(home, "spool.ndjson");
      let size = 0;
      try { size = fs.statSync(f).size; } catch { /* chưa có */ }
      if (size < MAX_SPOOL) fs.appendFileSync(f, body + "\n");
    } catch { /* im lặng */ }
    done();
  };

  let input = "";
  process.stdin.setEncoding("utf8");
  process.stdin.on("data", (c) => { input += c; if (input.length > MAX_INPUT) done(); });
  process.stdin.on("error", done);
  setTimeout(() => { if (!input) done(); }, 3000).unref();
  process.stdin.on("end", () => {
    try {
      let payload;
      try { payload = JSON.parse((input || "{}").replace(/^\uFEFF/, "")); } catch { return done(); }
      if (!payload || typeof payload !== "object" || Array.isArray(payload) || typeof payload.hook_event_name !== "string") return done();
      if (payload.hook_event_name === "beforeSubmitPrompt") reply = '{"continue":true}';
      const cfg = readJson(path.join(home, "config.json")) || {};
      let token = "";
      try { token = fs.readFileSync(path.join(home, "token"), "utf8").trim(); } catch { /* không có token: server sẽ từ chối */ }
      const port = Number.isInteger(cfg.port) && cfg.port > 0 && cfg.port < 65536 ? cfg.port : 47631;
      const body = JSON.stringify(buildEnvelope(payload, process.env, started, process.ppid));
      const req = http.request(
        { host: "127.0.0.1", port, path: "/event", method: "POST", timeout: EVENT_TIMEOUT,
          headers: { "content-type": "application/json", "content-length": Buffer.byteLength(body), "x-agent-island-token": token } },
        (res) => {
          res.resume();
          res.on("end", () => (res.statusCode === 200 ? done() : spool(body)));
          res.on("error", () => spool(body));
        },
      );
      req.on("timeout", () => { req.destroy(); spool(body); });
      req.on("error", () => spool(body));
      req.end(body);
    } catch {
      done();
    }
  });
}

if (require.main === module) run();
else module.exports = { buildEnvelope };
