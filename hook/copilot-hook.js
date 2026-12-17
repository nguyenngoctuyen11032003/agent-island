#!/usr/bin/env node
// Agent Island — hook cho GitHub Copilot CLI. Nhanh, im lặng, LUÔN thoát mã 0 (preToolUse "fail closed" nên ta KHÔNG đăng ký nó,
// và mọi hook của ta đều thoát 0). Tài liệu: https://docs.github.com/en/copilot/reference/hooks-configuration
// Copilot (camelCase) KHÔNG đặt tên sự kiện trong payload → cấu hình truyền `--event <tên>`; ta gắn vào `hook_event_name`.
// Gửi tới app ở 127.0.0.1 kèm token; app không chạy → ghi spool. `permissionRequest` (chỉ khi bật "duyệt từ island"): chờ quyết định,
// in đúng schema Copilot { behavior: allow|deny, message? }; hết hạn/lỗi → không in gì = Copilot hỏi như bình thường.
"use strict";
const fs = require("fs");
const os = require("os");
const path = require("path");
const http = require("http");

const AGENT = "copilot";
const MAX_INPUT = 4 * 1024 * 1024;
const MAX_SPOOL = 5 * 1024 * 1024;
const EVENT_TIMEOUT = 500;
/** Nhỏ hơn timeoutSec 600 trong cấu hình: tự trả về Copilot trước khi nó giết hook. */
const DECISION_TIMEOUT = 590000;
const PERMISSION_EVENT = "permissionRequest";

/** AGENT_ISLAND_DECISION_TIMEOUT_MS chỉ để rút ngắn (dùng cho test); không bao giờ kéo dài quá hạn mặc định. */
function decisionTimeout() {
  const v = Number(process.env.AGENT_ISLAND_DECISION_TIMEOUT_MS);
  return Number.isFinite(v) && v > 0 ? Math.min(v, DECISION_TIMEOUT) : DECISION_TIMEOUT;
}

const obj = (v) => (v && typeof v === "object" && !Array.isArray(v) ? v : {});
const flat = (s) => String(s).replace(/\s+/g, " ").trim();

/**
 * Chỉ in allow/deny (+message) đúng schema Copilot. Nhận cả dạng Copilot ({behavior}) lẫn dạng Claude ({hookSpecificOutput.decision})
 * để không phụ thuộc việc app đã bọc câu trả lời hay chưa. Rác / "{}" / sai hình → "" (không in gì).
 * Bản TS tương đương: src/adapters/copilot.ts sanitizeCopilotDecision.
 */
function sanitizeDecision(raw) {
  let j;
  try { j = JSON.parse(raw); } catch { return ""; }
  const top = obj(j);
  const d = typeof top.behavior === "string" ? top : obj(obj(top.hookSpecificOutput).decision);
  if (d.behavior !== "allow" && d.behavior !== "deny") return "";
  if (d.behavior === "allow") return JSON.stringify({ behavior: "allow" });
  const m = typeof d.message === "string" ? flat(d.message) : "";
  return JSON.stringify({ behavior: "deny", message: m ? (m.length > 300 ? m.slice(0, 299) + "…" : m) : "Người dùng đã từ chối từ Agent Island." });
}

const buildEnvelope = (payload, env, ts, ppid) => ({
  v: 1,
  agent: AGENT,
  ts,
  ppid,
  env: { termProgram: env.TERM_PROGRAM, wtSession: !!env.WT_SESSION, vscode: Object.keys(env).some((k) => k.startsWith("VSCODE_")) },
  payload,
});

const argEvent = () => { const i = process.argv.indexOf("--event"); const v = i >= 0 ? process.argv[i + 1] : ""; return /^[A-Za-z]{1,40}$/.test(v || "") ? v : ""; };

function run() {
  const home = (() => { const v = (process.env.AGENT_ISLAND_HOME || "").trim(); return v && path.isAbsolute(v) ? v : path.join(os.homedir(), ".agent-island"); })();
  const started = Date.now();
  const done = () => process.exit(0);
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
      if (!payload || typeof payload !== "object" || Array.isArray(payload)) return done();
      // Không có mã phiên thì island không dựng được phiên: bỏ (tránh gửi/spool rác khi stdin rỗng).
      if (typeof (payload.sessionId || payload.session_id) !== "string") return done();
      const event = typeof payload.hook_event_name === "string" && payload.hook_event_name ? payload.hook_event_name : argEvent();
      if (!event) return done();
      payload.hook_event_name = event;
      const cfg = readJson(path.join(home, "config.json")) || {};
      let token = "";
      try { token = fs.readFileSync(path.join(home, "token"), "utf8").trim(); } catch { /* không có token: server sẽ từ chối */ }
      const port = Number.isInteger(cfg.port) && cfg.port > 0 && cfg.port < 65536 ? cfg.port : 47631;
      const wantsDecision = event === PERMISSION_EVENT;
      if (wantsDecision && !cfg.approveFromIsland) return done(); // để Copilot tự hỏi

      const body = JSON.stringify(buildEnvelope(payload, process.env, started, process.ppid));
      const fail = () => (wantsDecision ? done() : spool(body));
      const req = http.request(
        { host: "127.0.0.1", port, path: wantsDecision ? "/permission" : "/event", method: "POST", timeout: wantsDecision ? decisionTimeout() : EVENT_TIMEOUT,
          headers: { "content-type": "application/json", "content-length": Buffer.byteLength(body), "x-agent-island-token": token } },
        (res) => {
          let out = "";
          res.setEncoding("utf8");
          res.on("data", (c) => { if (out.length < 65536) out += c; });
          res.on("end", () => {
            if (res.statusCode !== 200) return fail();
            if (wantsDecision) {
              const answer = sanitizeDecision(out);
              if (answer) return process.stdout.write(answer, done);
            }
            done();
          });
          res.on("error", fail);
        },
      );
      req.on("timeout", () => { req.destroy(); fail(); });
      req.on("error", fail);
      req.end(body);
    } catch {
      done();
    }
  });
}

if (require.main === module) run();
else module.exports = { sanitizeDecision, buildEnvelope };
