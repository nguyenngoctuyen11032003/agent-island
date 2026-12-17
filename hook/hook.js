#!/usr/bin/env node
// Agent Island hook: nhanh, im lặng, luôn thoát 0.
// Claude Code truyền JSON sự kiện qua stdin. Gửi POST tới app (<=500 ms); nếu lỗi thì ghi vào spool.
// Riêng PermissionRequest (chỉ khi bật "duyệt từ island"): chờ quyết định và in ra stdout.
"use strict";
const fs = require("fs");
const os = require("os");
const path = require("path");
const http = require("http");

// Cùng quy tắc với src/main/paths.ts: AGENT_ISLAND_HOME (tuyệt đối) dùng cho thử nghiệm/đo hiệu năng; không thì ~/.agent-island.
const HOME = (() => { const v = (process.env.AGENT_ISLAND_HOME || "").trim(); return v && path.isAbsolute(v) ? v : path.join(os.homedir(), ".agent-island"); })();
const started = Date.now();
// `hook.js --status`: dùng làm status line của Claude Code (nhận JSON có rate_limits/context_window). Không bao giờ in gì.
const STATUS = process.argv.includes("--status");
// `hook.js --source <agent>`: sự kiện đến từ agent khác (cùng định dạng hook của Claude Code). Chỉ nhận id đã biết; mặc định "claude".
const KNOWN_AGENTS = ["claude", "codex", "gemini", "cursor", "copilot", "opencode", "aider"];
const AGENT = (() => { const i = process.argv.indexOf("--source"); const v = i >= 0 ? process.argv[i + 1] : ""; return KNOWN_AGENTS.includes(v) ? v : "claude"; })();

function done() {
  process.exit(0);
}
// Lưới an toàn cuối: lỗi bất ngờ nào cũng thoát 0 và không in gì (terminal tự hỏi), không bao giờ làm Claude Code thấy hook lỗi.
process.on("uncaughtException", done);
process.on("unhandledRejection", done);

/** Hạn chờ quyết định: nhỏ hơn timeout 600 s trong settings.json để tự trả về terminal trước khi Claude Code giết hook. */
const DECISION_TIMEOUT_MAX = 590000;
/** AGENT_ISLAND_DECISION_TIMEOUT_MS chỉ để rút ngắn (dùng cho test); không bao giờ kéo dài quá 590 s. */
function decisionTimeout() {
  const v = Number(process.env.AGENT_ISLAND_DECISION_TIMEOUT_MS);
  return Number.isFinite(v) && v > 0 ? Math.min(v, DECISION_TIMEOUT_MAX) : DECISION_TIMEOUT_MAX;
}

/**
 * Chỉ in đúng một quyết định PermissionRequest hợp lệ (allow/deny). Mọi thứ khác (thân rỗng, "{}", rác, JSON sai hình dạng)
 * => "" => không in gì => terminal tự hỏi. Giữ nguyên updatedPermissions/updatedInput của Claude Code.
 */
function validDecision(raw) {
  let j;
  try { j = JSON.parse(raw); } catch { return ""; }
  const h = j && typeof j === "object" ? j.hookSpecificOutput : null;
  const d = h && typeof h === "object" ? h.decision : null;
  if (!h || h.hookEventName !== "PermissionRequest" || !d || typeof d !== "object") return "";
  return d.behavior === "allow" || d.behavior === "deny" ? raw : "";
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
        timeout: wantsDecision ? decisionTimeout() : 500,
      },
      (res) => {
        let out = "";
        res.setEncoding("utf8");
        res.on("data", (c) => (out += c));
        res.on("end", () => {
          if (res.statusCode !== 200) return wantsDecision ? done() : spool(body);
          const answer = wantsDecision ? validDecision(out) : "";
          if (answer) return process.stdout.write(answer, done);
          done();
        });
        res.on("error", () => (wantsDecision ? done() : spool(body)));
        res.on("aborted", () => (wantsDecision ? done() : spool(body)));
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
