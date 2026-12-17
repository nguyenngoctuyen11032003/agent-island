/**
 * CLI `island` (Prompt 13.2) — lõi thuần-ish để test được: mọi thứ bên ngoài (env, stdin/stdout, fs, http, đồng hồ) truyền vào.
 * `island.ts` chỉ là vỏ nối `process` vào `runCli`.
 *
 * Quy tắc bất biến: TOKEN KHÔNG BAO GIỜ vào stdout/stderr (kể cả thông báo lỗi mạng). Mọi đầu ra qua `redact()` như lưới an toàn thứ hai.
 */
import { LA_API_VERSION, LA_DEFAULT_PORT, LA_HOST, LA_LIMITS, LA_TOKEN_PREFIX } from "../core/m9-types";
import { CliError, EXIT, buildPushInput, flagValue, parseArgv, parsePort, usageError } from "./island-args";
import type { ParsedArgs } from "./island-args";
import { configPath, loadConfig, saveConfig } from "./island-config";
import type { CliConfig, CliFs } from "./island-config";
import { callApi, parseServerError, safeText } from "./island-http";
import type { ApiResult, HttpLike } from "./island-http";

export const CLI_VERSION = "1.0.0";

export interface CliStdin extends AsyncIterable<string | Uint8Array> { isTTY?: boolean }
export interface CliOut { write(chunk: string): unknown }
export interface CliIo {
  env: Record<string, string | undefined>;
  stdin: CliStdin;
  stdout: CliOut;
  stderr: CliOut;
  fs: CliFs;
  /** Mặc định `node:http`. Chỉ để test. */
  http?: HttpLike;
  /** Mặc định `Date.now`. */
  now?: () => number;
  /** Thư mục home (mặc định `os.homedir()`); chỉ để test. */
  home?: string;
  timeouts?: { connectMs?: number; responseMs?: number };
  /** Thu hẹp quyền tệp cấu hình (Windows: icacls; POSIX: chmod 600). Trả false nếu không làm được. */
  hardenFile?: (path: string) => boolean;
  /** Đọc bí mật từ terminal KHÔNG hiện ký tự gõ (chỉ vỏ có TTY mới cung cấp). */
  readSecret?: (prompt: string) => Promise<string>;
}

export const HELP = `island — đẩy Live Activity lên Agent Island (API cục bộ 127.0.0.1)

Cú pháp:
  island push --title "Build" [--progress 0.4] [--expires 600] [tùy chọn]
  island remove <id>
  island list
  island ping
  island login            đọc token từ stdin, lưu vào tệp cấu hình
  island help | island version

push — trường:
  --id <id>               mã activity (mặc định "cli"); cùng id = cập nhật
  --title <văn bản>       BẮT BUỘC
  --subtitle <văn bản>
  --kind progress|timer|status|list|alert
                          mặc định: progress nếu có --progress; timer nếu có --ends-at;
                          list nếu có --item; ngược lại status
  --progress <0..1>       tiến độ (0.4 = 40%)
  --ends-at <mốc>         epoch MILI GIÂY hoặc ISO-8601 (ví dụ 2026-12-31T17:00:00+07:00)
  --expires <giây>        sống tối đa bao lâu; mặc định 600 (máy chủ yêu cầu 1..${LA_LIMITS.maxExpiresInSec})
  --icon <tên|svg>        tên icon của island hoặc chuỗi <svg …>
  --priority low|normal|high   (high cần quyền priority.high của plugin)
  --tone run|wait|done|warn|danger|info
  --privacy public|private
  --action id:Nhãn        nút bấm, lặp tối đa ${LA_LIMITS.maxActions} lần (cần quyền actions.callback)
  --item "nhãn=giá trị"   dòng danh sách, lặp tối đa ${LA_LIMITS.maxListItems} lần
  --json '<json>' | --json -
                          gửi nguyên đối tượng LiveActivityInput (\`-\` = đọc stdin);
                          không dùng chung với các cờ trường ở trên

Kết nối:
  Luôn là 127.0.0.1 (không có cờ đổi host).
  Cổng:  --port > ISLAND_PORT > tệp cấu hình > ${LA_DEFAULT_PORT}
  Token: ISLAND_TOKEN > tệp cấu hình (~/.agent-island/island-cli.json; đổi bằng ISLAND_CONFIG)
  KHÔNG nhận token qua cờ dòng lệnh (lộ trong lịch sử shell/danh sách tiến trình).
  Lưu token:   "<token>" | island login        (hoặc gõ khi được hỏi)

Tùy chọn chung:
  --quiet, -q       im lặng khi thành công (list: chỉ in id)
  --json-output     kết quả (stdout) và lỗi (stderr) dạng JSON một dòng
  --port <n>        cổng của island

Mã thoát: 0 ok | 1 sai cú pháp | 2 không kết nối được | 3 máy chủ trả lỗi | 4 xác thực/quyền (401/403)
`;

const MAX_STDIN_BYTES = LA_LIMITS.maxBodyBytes;
const MAX_LOGIN_BYTES = 1024;

async function readStdinText(stdin: CliStdin, max: number): Promise<string> {
  const chunks: Buffer[] = [];
  let total = 0;
  for await (const c of stdin) {
    const b = typeof c === "string" ? Buffer.from(c, "utf8") : Buffer.from(c);
    total += b.length;
    if (total > max) throw usageError(`Dữ liệu từ stdin vượt quá ${max} byte.`);
    chunks.push(b);
  }
  return Buffer.concat(chunks).toString("utf8").replace(/^\uFEFF/, "");
}

/** Lỗi mạng → CliError mã 2 với hướng dẫn. Chỉ dùng mã hệ thống, KHÔNG dùng thông điệp lỗi thô. */
function networkError(r: Extract<ApiResult, { ok: false }>, port: number): CliError {
  const where = `${LA_HOST}:${port}`;
  switch (r.reason) {
    case "refused":
      return new CliError(
        EXIT.network,
        `Không kết nối được tới island tại ${where}${r.errno ? ` (${r.errno})` : ""}.\n` +
          "Island chưa chạy hoặc máy chủ Live Activity đang tắt (mặc định TẮT).\n" +
          "Cách bật: mở Agent Island → Cài đặt → Live Activity → bật máy chủ cục bộ. Nếu đã đổi cổng, dùng --port hoặc ISLAND_PORT.",
        "unreachable",
      );
    case "connect_timeout":
      return new CliError(EXIT.network, `Hết thời gian chờ kết nối tới ${where} (3 giây). Island có đang chạy và cổng Live Activity đã bật chưa?`, "timeout");
    case "timeout":
      return new CliError(EXIT.network, `Island tại ${where} đã nhận kết nối nhưng không phản hồi kịp (quá thời gian chờ).`, "timeout");
    case "closed":
      return new CliError(EXIT.network, `Kết nối tới ${where} bị đóng giữa chừng trước khi nhận đủ phản hồi. Thử lại; nếu lặp lại, kiểm tra island đang chạy.`, "closed");
    case "too_large":
      return new CliError(EXIT.server, `Phản hồi từ ${where} vượt quá 64 KB nên bị bỏ (không phải máy chủ Live Activity?).`, "too_large");
    default:
      return new CliError(EXIT.network, `Lỗi mạng khi gọi ${where}${r.errno ? ` (${r.errno})` : ""}.`, "network");
  }
}

/** HTTP không phải 2xx → CliError (mã 4 cho 401/403, 3 còn lại). */
function httpError(status: number, text: string, headers: Extract<ApiResult, { ok: true }>["headers"], hadToken: boolean): CliError {
  const e = parseServerError(text, headers);
  const code = e.code ?? `http_${status}`;
  const tag = `HTTP ${status}${e.code ? `, ${e.code}` : ""}`;
  const detail = e.message ? `: ${e.message}` : "";
  const field = e.field ? ` [trường: ${e.field}]` : "";
  if (status === 401) {
    return new CliError(
      EXIT.auth,
      `Xác thực thất bại (${tag})${detail}\n` +
        (hadToken
          ? "Token sai, đã bị thu hồi hoặc đã xoay. Lấy token mới ở Cài đặt → Live Activity → Plugin rồi chạy `island login` (hoặc đặt ISLAND_TOKEN)."
          : "Chưa có token. Chạy `island login` (đọc token từ stdin) hoặc đặt biến môi trường ISLAND_TOKEN."),
      code,
    );
  }
  if (status === 403) {
    return new CliError(
      EXIT.auth,
      `Không đủ quyền (${tag})${detail}\nKiểm tra quyền của plugin trong Cài đặt → Live Activity → Plugin (cần liveActivity.write; nút bấm cần actions.callback; mức high cần priority.high).`,
      code,
    );
  }
  let hint = "";
  if (status === 429) hint = e.retryAfterSec !== undefined ? ` Thử lại sau ${e.retryAfterSec} giây.` : " Gửi chậm lại rồi thử lại.";
  else if (status === 503) hint = " Máy chủ Live Activity đang tắt: bật trong Cài đặt → Live Activity.";
  else if (status === 413) hint = ` Thân yêu cầu quá lớn (tối đa ${LA_LIMITS.maxActivityBytes} byte cho một activity).`;
  return new CliError(EXIT.server, `Máy chủ trả lỗi (${tag})${detail}${field}.${hint}`.replace(/\.\./g, "."), code);
}

function fmtRemaining(ms: number): string {
  if (!Number.isFinite(ms)) return "";
  if (ms <= 0) return "hết hạn";
  const s = Math.round(ms / 1000);
  if (s < 60) return `${s}s`;
  const m = Math.floor(s / 60);
  if (m < 60) return `${m}m ${s % 60}s`;
  const h = Math.floor(m / 60);
  return `${h}h ${m % 60}m`;
}

function extractList(text: string): Record<string, unknown>[] {
  let j: unknown;
  try {
    j = JSON.parse(text);
  } catch {
    throw new CliError(EXIT.server, "Phản hồi của máy chủ không phải JSON hợp lệ.", "bad_response");
  }
  const arr = Array.isArray(j) ? j : typeof j === "object" && j !== null && Array.isArray((j as Record<string, unknown>).activities) ? ((j as Record<string, unknown>).activities as unknown[]) : undefined;
  if (!arr) throw new CliError(EXIT.server, "Phản hồi của máy chủ không đúng dạng danh sách activity.", "bad_response");
  return arr.filter((x): x is Record<string, unknown> => typeof x === "object" && x !== null);
}

function renderTable(rows: Record<string, unknown>[], now: number): string {
  if (rows.length === 0) return "Không có activity nào.";
  const head = ["ID", "LOẠI", "TIÊU ĐỀ", "TIẾN ĐỘ", "CÒN LẠI"];
  const body = rows.map((a) => [
    safeText(a.id, 40),
    safeText(a.kind, 10),
    safeText(a.title, 40),
    typeof a.progress === "number" ? `${Math.round(a.progress * 100)}%` : "",
    typeof a.expiresAt === "number" ? fmtRemaining(a.expiresAt - now) : "",
  ]);
  const w = head.map((h, i) => Math.max(h.length, ...body.map((r) => (r[i] ?? "").length)));
  const line = (r: string[]) => r.map((c, i) => c.padEnd(w[i] ?? 0)).join("  ").trimEnd();
  return [line(head), ...body.map(line)].join("\n");
}

/** Điểm vào thử được. Trả mã thoát. */
export async function runCli(argv: string[], io: CliIo): Promise<number> {
  const secrets = new Set<string>();
  const redact = (s: string): string => {
    let out = s;
    for (const t of secrets) if (t.length >= 8) out = out.split(t).join("***");
    return out;
  };
  const stdout = (s: string) => void io.stdout.write(redact(s) + "\n");
  const stderr = (s: string) => void io.stderr.write(redact(s) + "\n");
  const now = io.now ?? Date.now;

  let jsonOutput = false;
  try {
    const p = parseArgv(argv);
    jsonOutput = p.bools.has("json-output");
    const quiet = p.bools.has("quiet");
    const flag = (n: string) => flagValue(p, n);

    if (p.command === "help") {
      stdout(HELP.trimEnd());
      return EXIT.ok;
    }
    if (p.command === "version") {
      stdout(`island ${CLI_VERSION} (Live Activity API v${LA_API_VERSION})`);
      return EXIT.ok;
    }

    const cfgFile = configPath({ env: io.env, home: io.home });
    let cfgCache: CliConfig | undefined;
    const cfg = (): CliConfig => (cfgCache ??= loadConfig(io.fs, cfgFile));

    if (p.command === "login") return await login(p, cfgFile, cfg);

    // Cổng: --port > ISLAND_PORT > tệp cấu hình > mặc định.
    const portFlag = flag("port");
    const portEnv = io.env.ISLAND_PORT?.trim();
    const port = portFlag !== undefined ? parsePort(portFlag, "--port") : portEnv ? parsePort(portEnv, "biến ISLAND_PORT") : (cfg().port ?? LA_DEFAULT_PORT);
    // Token: ISLAND_TOKEN > tệp cấu hình.
    const token = io.env.ISLAND_TOKEN?.trim() || cfg().token || undefined;
    if (token) secrets.add(token);

    const call = async (method: "GET" | "POST" | "DELETE", path: string, body?: string, needToken = true) => {
      if (needToken && !token) {
        throw new CliError(EXIT.auth, "Chưa có token. Chạy `island login` (đọc token từ stdin) hoặc đặt biến môi trường ISLAND_TOKEN.", "no_token");
      }
      const r = await callApi({ port, method, path, token, body, http: io.http, connectTimeoutMs: io.timeouts?.connectMs, responseTimeoutMs: io.timeouts?.responseMs });
      if (!r.ok) throw networkError(r, port);
      if (r.status < 200 || r.status >= 300) throw httpError(r.status, r.text, r.headers, Boolean(token));
      return r;
    };

    switch (p.command) {
      case "push": {
        const input = await buildPushInput(p, { readStdin: () => readStdinText(io.stdin, MAX_STDIN_BYTES) });
        const body = JSON.stringify(input);
        if (Buffer.byteLength(body, "utf8") > LA_LIMITS.maxBodyBytes) throw usageError(`Activity quá lớn (tối đa ${LA_LIMITS.maxBodyBytes} byte cho thân yêu cầu).`);
        const r = await call("POST", "/v1/activities", body);
        const id = safeText(input.id ?? "", 64);
        if (jsonOutput) stdout(JSON.stringify({ ok: true, id, status: r.status }));
        else if (!quiet) stdout(`Đã gửi activity "${id}" (HTTP ${r.status}).`);
        return EXIT.ok;
      }
      case "remove": {
        const id = p.positionals[0]!;
        const r = await call("DELETE", `/v1/activities/${encodeURIComponent(id)}`);
        if (jsonOutput) stdout(JSON.stringify({ ok: true, id: safeText(id, 64), status: r.status }));
        else if (!quiet) stdout(`Đã gỡ activity "${safeText(id, 64)}".`);
        return EXIT.ok;
      }
      case "list": {
        const r = await call("GET", "/v1/activities");
        if (jsonOutput) {
          stdout(r.text.trim());
          return EXIT.ok;
        }
        const rows = extractList(r.text);
        if (quiet) {
          for (const a of rows) stdout(safeText(a.id, 64));
        } else stdout(renderTable(rows, now()));
        return EXIT.ok;
      }
      case "ping": {
        const t0 = now();
        // /v1/health có thể không cần token: gửi nếu có, không bắt buộc.
        const r = await call("GET", "/v1/health", undefined, false);
        const ms = Math.max(0, now() - t0);
        let v: unknown;
        try {
          const j = JSON.parse(r.text) as Record<string, unknown>;
          v = j.v ?? j.apiVersion ?? j.version;
        } catch {
          v = undefined;
        }
        if (jsonOutput) stdout(JSON.stringify({ ok: true, port, ms, ...(typeof v === "number" || typeof v === "string" ? { v } : {}) }));
        else if (!quiet) stdout(`island đang chạy tại ${LA_HOST}:${port}${typeof v === "number" || typeof v === "string" ? ` (API v${safeText(v, 12)})` : ""}, ${ms} ms.`);
        return EXIT.ok;
      }
    }
    return EXIT.usage;
  } catch (e) {
    const ce = e instanceof CliError ? e : undefined;
    const message = ce ? ce.message : `Lỗi nội bộ không mong đợi của CLI (${e instanceof Error ? e.name : "unknown"}).`;
    const exit = ce ? ce.exit : EXIT.usage;
    if (jsonOutput) stderr(JSON.stringify({ ok: false, exit, code: ce?.code ?? "internal", message }));
    else stderr(`Lỗi: ${message}`);
    return exit;
  }

  async function login(p: ParsedArgs, cfgFile: string, cfg: () => CliConfig): Promise<number> {
    const quiet = p.bools.has("quiet");
    const portFlag = flagValue(p, "port");
    const port = portFlag !== undefined ? parsePort(portFlag, "--port") : undefined;
    let raw: string;
    if (io.stdin.isTTY && io.readSecret) {
      raw = await io.readSecret("Dán token (không hiện ký tự khi gõ), rồi nhấn Enter: ");
    } else {
      if (io.stdin.isTTY) stderr("Nhập token rồi nhấn Enter, Ctrl+D (Ctrl+Z trên Windows) để kết thúc. Lưu ý: ký tự gõ sẽ hiện trên màn hình; nên dùng ống dẫn: \"<token>\" | island login");
      raw = await readStdinText(io.stdin, MAX_LOGIN_BYTES);
    }
    const token = raw.replace(/^\uFEFF/, "").split(/\r?\n/).map((l) => l.trim()).find((l) => l.length > 0) ?? "";
    if (token) secrets.add(token);
    if (!token) throw usageError("Không đọc được token từ stdin (rỗng).");
    if (!new RegExp(`^${LA_TOKEN_PREFIX}[A-Za-z0-9_-]{16,200}$`).test(token)) {
      throw usageError(`Token không đúng định dạng (phải bắt đầu bằng ${LA_TOKEN_PREFIX}, chỉ gồm chữ, số, _ và -). Không có gì được lưu.`);
    }
    // Giữ các khóa khác trong tệp (ví dụ port).
    let old: CliConfig = {};
    try {
      old = cfg();
    } catch (e) {
      if (!(e instanceof CliError && e.code === "config")) throw e;
      // Tệp cũ hỏng: không dùng được nên ghi đè bằng tệp mới.
    }
    const next: CliConfig = { ...old, token };
    if (port !== undefined) next.port = port;
    let hardened: boolean;
    try {
      ({ hardened } = saveConfig(io.fs, cfgFile, next, { harden: io.hardenFile }));
    } catch {
      throw new CliError(EXIT.usage, `Không ghi được tệp cấu hình: ${cfgFile}`, "config");
    }
    if (!hardened && io.hardenFile) stderr(`Cảnh báo: không thu hẹp được quyền truy cập tệp ${cfgFile}; hãy tự đảm bảo chỉ bạn đọc được.`);
    if (!quiet) stdout(`Đã lưu token vào ${cfgFile}${port !== undefined ? ` (cổng ${port})` : ""}.`);
    return EXIT.ok;
  }
}
