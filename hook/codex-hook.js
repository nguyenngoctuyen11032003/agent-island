#!/usr/bin/env node
// Agent Island — hook cho Codex. Nhanh, im lặng, LUÔN thoát mã 0 (lỗi của hook không bao giờ chặn Codex).
// Codex đưa JSON sự kiện qua stdin (Windows: qua dòng PowerShell trong hooks.json). Gửi tới app ở 127.0.0.1 kèm token;
// app không chạy → ghi spool để app bù khi mở lại. PermissionRequest (chỉ khi bật "duyệt từ island"): chờ quyết định,
// in ra stdout đúng schema Codex (chỉ allow/deny); hết hạn / lỗi → không in gì = Codex tự hỏi ở terminal.
"use strict";
const fs = require("fs");
const os = require("os");
const path = require("path");
const http = require("http");

const MAX_INPUT = 4 * 1024 * 1024;
const MAX_SPOOL = 5 * 1024 * 1024;
const EVENT_TIMEOUT = 500;
/** Nhỏ hơn timeout 600 s trong hooks.json: tự trả về terminal trước khi Codex giết hook. */
const DECISION_TIMEOUT = 590000;

/** AGENT_ISLAND_DECISION_TIMEOUT_MS chỉ để rút ngắn (dùng cho test); không bao giờ kéo dài quá hạn mặc định. */
function decisionTimeout() {
  const v = Number(process.env.AGENT_ISLAND_DECISION_TIMEOUT_MS);
  return Number.isFinite(v) && v > 0 ? Math.min(v, DECISION_TIMEOUT) : DECISION_TIMEOUT;
}

const obj = (v) => (v && typeof v === "object" && !Array.isArray(v) ? v : {});

/** Chỉ giữ behavior allow/deny (+message). Bản TS tương đương: src/adapters/codex.ts sanitizeCodexDecision. */
function sanitizeDecision(raw) {
  let j;
  try { j = JSON.parse(raw); } catch { return ""; }
  const h = obj(obj(j).hookSpecificOutput);
  if (h.hookEventName !== "PermissionRequest") return "";
  const d = obj(h.decision);
  if (d.behavior !== "allow" && d.behavior !== "deny") return "";
  const decision = { behavior: d.behavior };
  // Giống shorten(message, 300) của bản TS: gộp khoảng trắng, cắt 299 ký tự + "…". (Bản TS còn che bí mật; thông điệp này do chính app tạo.)
  if (d.behavior === "deny") {
    const flat = typeof d.message === "string" ? d.message.replace(/\s+/g, " ").trim() : "";
    decision.message = flat ? (flat.length > 300 ? flat.slice(0, 299) + "…" : flat) : "Người dùng đã từ chối từ Agent Island.";
  }
  return JSON.stringify({ hookSpecificOutput: { hookEventName: "PermissionRequest", decision } });
}

function buildEnvelope(payload, env, ts, ppid) {
  return {
    v: 1,
    agent: "codex",
    ts,
    ppid,
    env: {
      termProgram: env.TERM_PROGRAM,
      wtSession: !!env.WT_SESSION,
      vscode: Object.keys(env).some((k) => k.startsWith("VSCODE_")),
    },
    payload,
  };
}

function run() {
  // Cùng quy tắc với src/main/paths.ts (AGENT_ISLAND_HOME tuyệt đối, không thì ~/.agent-island).
  const home = (() => { const v = (process.env.AGENT_ISLAND_HOME || "").trim(); return v && path.isAbsolute(v) ? v : path.join(os.homedir(), ".agent-island"); })();
  const started = Date.now();
  const done = () => process.exit(0);
  // Lưới an toàn cuối: lỗi bất ngờ nào cũng thoát 0, không in gì (Codex tự hỏi ở terminal).
  process.on("uncaughtException", done);
  process.on("unhandledRejection", done);
  // Phiên do chính Agent Island chạy (trợ lý) không phải agent của bạn.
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
      try { payload = JSON.parse((input || "{}").replace(/^﻿/, "")); } catch { return done(); }
      if (!payload || typeof payload !== "object" || Array.isArray(payload) || typeof payload.hook_event_name !== "string") return done();
      const cfg = readJson(path.join(home, "config.json")) || {};
      let token = "";
      try { token = fs.readFileSync(path.join(home, "token"), "utf8").trim(); } catch { /* không có token: server sẽ từ chối */ }
      const port = Number.isInteger(cfg.port) && cfg.port > 0 && cfg.port < 65536 ? cfg.port : 47631;
      const wantsDecision = payload.hook_event_name === "PermissionRequest";
      if (wantsDecision && !cfg.approveFromIsland) return done();

      const body = JSON.stringify(buildEnvelope(payload, process.env, started, process.ppid));
      const req = http.request(
        {
          host: "127.0.0.1",
          port,
          path: wantsDecision ? "/permission" : "/event",
          method: "POST",
          headers: { "content-type": "application/json", "content-length": Buffer.byteLength(body), "x-agent-island-token": token },
          timeout: wantsDecision ? decisionTimeout() : EVENT_TIMEOUT,
        },
        (res) => {
          let out = "";
          res.setEncoding("utf8");
          res.on("data", (c) => { if (out.length < 65536) out += c; });
          res.on("end", () => {
            if (res.statusCode !== 200) return wantsDecision ? done() : spool(body);
            if (wantsDecision) {
              const answer = sanitizeDecision(out);
              if (answer) return process.stdout.write(answer, done);
            }
            done();
          });
          res.on("error", () => (wantsDecision ? done() : spool(body)));
        },
      );
      const fail = () => (wantsDecision ? done() : spool(body));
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
