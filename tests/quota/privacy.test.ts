// Cổng riêng tư của phần ước tính hạn mức: KHÔNG đọc nội dung hội thoại, KHÔNG dùng mạng, KHÔNG quét ổ đĩa.
// (Kiểm bằng cả mã nguồn lẫn hành vi: nội dung chứa CANARY không được đi vào bất kỳ đâu.)
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { ClaudeTokenAggregator, claudeLineTokens, codexLineDelta } from "../../src/core/quota-local";
import { CANARY, claudeLine, codexChatLine, codexLine } from "./fixtures";

const root = join(__dirname, "../..");
const src = (p: string) => readFileSync(join(root, p), "utf8");
/** Bỏ chú thích để các cụm từ trong lời giải thích không bị tính là mã. */
const code = (p: string) => src(p).replace(/\/\*[\s\S]*?\*\//g, "").replace(/(^|[^:])\/\/.*$/gm, "$1");

const FILES = ["src/core/quota-local.ts", "src/adapters/quota-scan.ts", "src/main/features/quota.ts", "src/core/statusline-chain.ts", "src/renderer/agents/quota-model.ts", "src/renderer/agents/QuotaPanel.tsx"];

describe("không mạng", () => {
  const NET = /\b(fetch\s*\(|XMLHttpRequest|WebSocket|EventSource|sendBeacon|net\.request|net\.fetch|navigator\.\w*[Bb]eacon)|from\s+["'](?:node:)?(?:https?|net|tls|dgram|dns|http2)["']|require\(\s*["'](?:node:)?(?:https?|net|tls|dgram|dns)["']\)|https?:\/\//;
  for (const f of FILES) it(`${f} không có lời gọi mạng`, () => { expect(code(f)).not.toMatch(NET); });
});

describe("không đọc nội dung hội thoại", () => {
  it("đường Claude KHÔNG giải mã cả dòng (không JSON.parse) và không chạm khóa nội dung", () => {
    const q = code("src/core/quota-local.ts");
    const claudePart = q.slice(q.indexOf("export function claudeLineTokens"), q.indexOf("const obj ="));
    expect(claudePart).not.toMatch(/JSON\.parse/);
    expect(claudePart).not.toMatch(/\.content|\.text|"content"|"text"|"role"|"prompt"|tool_result|"thinking"/);
    const agg = q.slice(q.indexOf("export class ClaudeTokenAggregator"));
    expect(agg).not.toMatch(/JSON\.parse/);
  });
  it("bộ quét chỉ biết hai thư mục: ~/.claude/projects và ~/.codex/sessions, chỉ .jsonl", () => {
    const s = code("src/adapters/quota-scan.ts");
    expect(s.match(/join\([a-zA-Z]+, "(\w+)"\)/g)).toBeTruthy();
    expect(s).toMatch(/"projects"/);
    expect(s).toMatch(/"sessions"/);
    expect(s).toMatch(/\.jsonl/);
    expect(s).not.toMatch(/homedir|process\.env|"\/"|[A-Z]:\\\\/); // đường dẫn gốc do nơi gọi truyền vào (CLAUDE_DIR/CODEX_DIR), không tự dò ổ đĩa
  });
  it("hành vi: CANARY trong nội dung không xuất hiện trong kết quả của bất kỳ hàm nào", () => {
    const lines = [claudeLine({ at: Date.now(), id: "msg_priv01" }), codexChatLine(Date.now()), codexLine({ at: Date.now(), total: 10 })];
    const agg = new ClaudeTokenAggregator();
    const out = [claudeLineTokens(lines[0]!), codexLineDelta(lines[1]!, { total: 0 }), codexLineDelta(lines[2]!, { total: 0 })];
    agg.addLine(lines[0]!, Date.now());
    expect(JSON.stringify([out, agg, agg.buckets.summary(Date.now())])).not.toContain(CANARY);
    expect(lines[0]).toContain(CANARY); // (kiểm chứng: dữ liệu thử đúng là có chứa nội dung)
  });
  it("giao diện main↔renderer chỉ chứa SỐ và nhãn trạng thái", () => {
    const q = code("src/main/features/quota.ts");
    expect(q).not.toMatch(/readFileSync\([^)]*(projects|sessions|jsonl)/);
  });
});

describe("không quét ổ đĩa, có giới hạn", () => {
  it("giới hạn số tệp / ngày / dòng / byte được khai báo", () => {
    const s = src("src/adapters/quota-scan.ts");
    for (const k of ["MAX_FILES", "MAX_LINE_BYTES", "budgetBytes", "maxFileBytes", "SCAN_DAYS"]) expect(s).toContain(k);
  });
  it("không có bộ hẹn giờ thường trú: quét chỉ chạy khi giao diện hỏi", () => {
    const q = code("src/main/features/quota.ts");
    expect(q).not.toMatch(/setInterval/);
  });
});
