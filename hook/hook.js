#!/usr/bin/env node
// Agent Island hook: nhanh, im lặng, luôn thoát 0.
// Claude Code truyền JSON sự kiện qua stdin. Gửi POST tới app (<=500 ms); nếu lỗi thì ghi vào spool.
// Riêng PermissionRequest (chỉ khi bật "duyệt từ island"): chờ quyết định và in ra stdout.
// Chạy trong WSL2/SSH/container (M6-remote, mục 10.4): đặt AGENT_ISLAND_HOST/PORT/ENV_ID/ENV_TOKEN thì gửi tới island bằng TOKEN RIÊNG của môi trường
// (header x-agent-island-env-token + envId trong phong bì), không đọc token chính của máy. Sự kiện thường gửi hỏng thì vào spool CỤC BỘ của
// môi trường này (hook từ xa không phát lại spool; island chỉ phát lại spool cùng máy). Quyền thất bại thì rơi về terminal như cũ.
// Giữ cú pháp cũ (không ?. ??) vì hook có thể chạy bằng Node cũ trên máy từ xa.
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
// `hook.js --status --chain <base64url>`: NỐI status line sẵn có của người dùng (xem src/core/statusline-chain.ts): gửi số liệu cho island,
// rồi chạy lệnh gốc với cùng đầu vào và in lại đúng đầu ra của nó. Lệnh gốc hỏng/quá 4 s thì in những gì đã có; luôn thoát 0.
const CHAIN = (() => {
  if (!STATUS) return "";
  const i = process.argv.indexOf("--chain");
  const v = i >= 0 ? process.argv[i + 1] || "" : "";
  if (!/^[A-Za-z0-9_-]{1,4000}$/.test(v)) return "";
  try { return Buffer.from(v.replace(/-/g, "+").replace(/_/g, "/"), "base64").toString("utf8"); } catch (e) { return ""; }
})();
// `hook.js --source <agent>`: sự kiện đến từ agent khác (cùng định dạng hook của Claude Code). Chỉ nhận id đã biết; mặc định "claude".
const KNOWN_AGENTS = ["claude", "codex", "gemini", "cursor", "copilot", "opencode", "aider"];
const AGENT = (() => { const i = process.argv.indexOf("--source"); const v = i >= 0 ? process.argv[i + 1] : ""; return KNOWN_AGENTS.includes(v) ? v : "claude"; })();

// Chế độ nối: phần gửi status cho island xong thì chưa thoát ngay, chờ lệnh gốc (xem mainChain).
let chainWait = null;
function done() {
  if (chainWait) return chainWait.statusDone();
  process.exit(0);
}
// Lưới an toàn cuối: lỗi bất ngờ nào cũng thoát 0 và không in gì (terminal tự hỏi), không bao giờ làm Claude Code thấy hook lỗi.
process.on("uncaughtException", done);
process.on("unhandledRejection", done);

/** Host từ xa được phép nhận token: localhost, host.docker.internal, IPv4 loopback hoặc RIÊNG (RFC 1918). Bản sao của isSafeHookHost trong src/core/remote-env.ts (có test đối chiếu). */
function safeHost(h) {
  if (h === "localhost" || h === "host.docker.internal") return true;
  const m = /^(\d{1,3})\.(\d{1,3})\.(\d{1,3})\.(\d{1,3})$/.exec(h);
  if (!m) return false;
  const o = [];
  for (let i = 1; i <= 4; i++) { if (m[i].length > 1 && m[i][0] === "0") return false; const n = Number(m[i]); if (n > 255) return false; o.push(n); }
  return o[0] === 127 || o[0] === 10 || (o[0] === 172 && o[1] >= 16 && o[1] <= 31) || (o[0] === 192 && o[1] === 168);
}
/**
 * null = chạy cục bộ (hành vi cũ). Có bất kỳ biến AGENT_ISLAND_{HOST,PORT,ENV_ID,ENV_TOKEN} => chế độ từ xa:
 * hợp lệ => {host,port,envId,token}; sai/thiếu => {invalid:true}: KHÔNG gửi đi đâu (token không bao giờ tới host lạ), không rơi về token chính.
 */
function remoteTarget() {
  const e = process.env;
  const host = (e.AGENT_ISLAND_HOST || "").trim();
  const portS = (e.AGENT_ISLAND_PORT || "").trim();
  const envId = (e.AGENT_ISLAND_ENV_ID || "").trim();
  const token = (e.AGENT_ISLAND_ENV_TOKEN || "").trim();
  if (!host && !portS && !envId && !token) return null;
  const port = portS ? (/^\d{1,5}$/.test(portS) ? Number(portS) : 0) : 47631;
  const h = host || "127.0.0.1";
  if (!safeHost(h) || !(port >= 1 && port <= 65535) || !/^[A-Za-z0-9_-]{1,64}$/.test(envId) || !/^[A-Za-z0-9_-]{16,256}$/.test(token)) return { invalid: true };
  return { host: h, port: port, envId: envId, token: token, approve: e.AGENT_ISLAND_APPROVE !== "0" };
}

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
process.stdin.on("end", () => (CHAIN ? mainChain() : main()));
process.stdin.on("error", done);
// Phòng khi stdin không đóng.
setTimeout(() => { if (!input) done(); }, 3000).unref();

function mainChain() {
  let out = "";
  let waitStatus = true;
  let waitChild = true;
  let flushed = false;
  let child = null;
  const flush = () => {
    if (flushed) return;
    flushed = true;
    try { if (child) child.kill(); } catch (e) { /* đã thoát */ }
    setTimeout(() => process.exit(0), 1000).unref();
    try { process.stdout.write(out, () => process.exit(0)); } catch (e) { process.exit(0); }
  };
  const check = () => { if (!waitStatus && !waitChild) flush(); };
  chainWait = { statusDone: () => { waitStatus = false; check(); } };
  setTimeout(() => { waitStatus = false; waitChild = false; flush(); }, 4000).unref();
  try {
    child = require("child_process").spawn(CHAIN, { shell: true, windowsHide: true, stdio: ["pipe", "pipe", "ignore"], env: process.env });
    child.stdout.setEncoding("utf8");
    child.stdout.on("data", (c) => { if (out.length < 65536) out += c; });
    child.on("error", () => { waitChild = false; check(); });
    child.on("close", () => { waitChild = false; check(); });
    child.stdin.on("error", () => { /* lệnh gốc không đọc stdin */ });
    child.stdin.end(input);
  } catch (e) { waitChild = false; }
  main();
}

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
      // "1" = phiên có người tương tác, "0" = `claude -p` chạy nền (kể cả do phiên khác sinh ra). Đã quan sát trên Claude Code 2.1.354.
      attended: process.env.CLAUDE_CODE_SESSION_ATTENDED === "1" ? true : process.env.CLAUDE_CODE_SESSION_ATTENDED === "0" ? false : undefined,
    };
    const claudePid = parseInt(process.env.CLAUDE_PID || "", 10);
    const remote = remoteTarget();
    const envelope = {
      v: 1,
      agent: AGENT,
      ts: started,
      claudePid: Number.isFinite(claudePid) ? claudePid : undefined,
      ppid: process.ppid,
      env,
      payload,
    };
    if (remote && !remote.invalid) envelope.envId = remote.envId;
    // Chế độ từ xa: không đọc config/token chính của máy này (đó là của island cục bộ, nếu có).
    const cfg = remote ? {} : readJson(path.join(HOME, "config.json")) || {};
    const token = remote ? "" : (() => { try { return fs.readFileSync(path.join(HOME, "token"), "utf8").trim(); } catch { return ""; } })();
    const port = remote && !remote.invalid ? remote.port : cfg.port || 47631;
    if (STATUS) return remote ? done() : sendStatus(payload, cfg, token); // số liệu hạn mức của máy khác không trộn vào island này
    const wantsDecision = payload.hook_event_name === "PermissionRequest";
    // Từ xa: luôn hỏi island (island tự trả {} nếu đang tắt duyệt từ island); đặt AGENT_ISLAND_APPROVE=0 để để terminal hỏi luôn.
    if (wantsDecision && (remote ? remote.invalid || !remote.approve : !cfg.approveFromIsland)) return done(); // để terminal tự hỏi

    const body = JSON.stringify(envelope);
    if (remote && remote.invalid) return spool(body); // cấu hình từ xa sai: không gửi đi đâu
    const headers = { "content-type": "application/json", "content-length": Buffer.byteLength(body) };
    if (remote) { headers["x-agent-island-env-token"] = remote.token; headers["x-agent-island-env-id"] = remote.envId; }
    else headers["x-agent-island-token"] = token;
    const req = http.request(
      {
        host: remote ? remote.host : "127.0.0.1",
        port,
        path: wantsDecision ? "/permission" : "/event",
        method: "POST",
        headers,
        timeout: wantsDecision ? decisionTimeout() : remote ? 1500 : 500,
      },
      (res) => {
        let out = "";
        res.setEncoding("utf8");
        // Quyết định hợp lệ chỉ vài trăm byte: phần thừa bị bỏ (thân bị cắt thì validDecision từ chối => terminal), tránh phình bộ nhớ vì phản hồi khổng lồ.
        res.on("data", (c) => { if (out.length < 1048576) out += c; });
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
    // Từ xa: gói bị tường lửa thả (không từ chối) sẽ treo tới hạn chờ quyết định (590 s): giới hạn riêng thời gian KẾT NỐI.
    if (remote) req.on("socket", (s) => {
      if (!s.connecting) return;
      const t = setTimeout(() => req.destroy(), 3000);
      s.once("connect", () => clearTimeout(t));
      s.once("close", () => clearTimeout(t));
    });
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
