// Sinh KỊCH BẢN bash để NGƯỜI DÙNG tự chạy trong WSL/SSH/container (Agent Island không tự chạy gì trong WSL của bạn).
// An toàn: mọi heredoc đều có trích dẫn (không bung biến/lệnh), giá trị đưa vào kịch bản đã kiểm theo regex chặt, không `curl | sh`,
// tệp chứa token có quyền 600. Token (nếu có) chỉ nằm trong kịch bản vừa tạo; Agent Island không lưu lại.
import { randomBytes } from "node:crypto";
import { EVENTS, PERMISSION_EVENT } from "../../cli/hooks-config";
import type { RemoteKind } from "../../core/agent-types";
import { isSafeHookHost, shQuote } from "../../core/remote-env";

export interface ScriptInput {
  kind: RemoteKind;
  label: string;
  envId: string;
  /** Token vừa tạo. Vắng => kịch bản hỏi token lúc chạy (đọc ẩn), không nhúng gì. */
  token?: string;
  /** Mã nguồn hook/hook.js để nhúng. */
  hookSource: string;
  /** Cổng island (listener 127.0.0.1 / listener từ xa). */
  port: number;
  /** Chế độ WSL đã chốt (chỉ dùng cho kind "wsl"). */
  wslMode?: "nat" | "mirrored";
  /** NAT: địa chỉ vEthernet đã chọn (dự phòng nếu `ip route` phía WSL không trả gì). */
  natAddress?: string;
  /** ssh: cổng ở đầu máy từ xa của `ssh -R` (mặc định bằng `port`). */
  remotePort?: number;
}

export interface ScriptResult {
  script: string;
  /** Host mà hook sẽ dùng (hoặc "tự dò" ở NAT). */
  host: string;
  /** Lệnh `ssh -R` mẫu (chạy trên máy WINDOWS) cho kind "ssh". */
  sshCommand?: string;
  /** Chỉ dẫn tường lửa (PowerShell quản trị, người dùng tự chạy) cho WSL NAT. */
  firewallCommand?: string;
}

const ID_RE = /^[A-Za-z0-9_-]{1,64}$/;
const TOKEN_RE = /^[A-Za-z0-9_-]{16,256}$/;

/** Dấu kết heredoc ngẫu nhiên, chắc chắn không xuất hiện trong nội dung nhúng. */
function delimiter(content: string): string {
  for (let i = 0; i < 8; i++) {
    const d = `AGENT_ISLAND_EOF_${randomBytes(6).toString("hex").toUpperCase()}`;
    if (!content.includes(d)) return d;
  }
  throw new Error("không chọn được dấu kết heredoc");
}

/** Mẫu `hooks` cho ~/.claude/settings.json của môi trường từ xa (khớp định dạng src/cli/hooks-config.ts). */
export function sampleClaudeHooks(): string {
  const cmd = '. "$HOME/.agent-island/env.sh" 2>/dev/null; node "$HOME/.agent-island/hook.js"';
  const hooks: Record<string, unknown[]> = {};
  for (const ev of [...EVENTS, PERMISSION_EVENT]) {
    hooks[ev] = [{ matcher: "*", hooks: [{ type: "command", command: cmd, timeout: ev === PERMISSION_EVENT ? 600 : 5 }] }];
  }
  return JSON.stringify({ hooks }, null, 2);
}

/** Chuỗi chú thích an toàn cho dòng `#` của bash (bỏ xuống dòng/điều khiển). */
const comment = (s: string) => s.replace(/[\u0000-\u001f\u007f]+/g, " ").slice(0, 80);

export function buildSetupScript(i: ScriptInput): ScriptResult {
  if (!ID_RE.test(i.envId)) throw new RangeError("envId không hợp lệ");
  if (i.token !== undefined && !TOKEN_RE.test(i.token)) throw new RangeError("token không hợp lệ");
  if (!Number.isInteger(i.port) || i.port < 1 || i.port > 65535) throw new RangeError("cổng không hợp lệ");
  const remotePort = i.remotePort ?? i.port;
  if (!Number.isInteger(remotePort) || remotePort < 1 || remotePort > 65535) throw new RangeError("cổng từ xa không hợp lệ");

  // ---- host theo loại/chế độ
  let hostLines: string[];
  let host: string;
  let sshCommand: string | undefined;
  let firewallCommand: string | undefined;
  let envPort = i.port;
  const notes: string[] = [];
  if (i.kind === "container") {
    host = "host.docker.internal";
    hostLines = ["export AGENT_ISLAND_HOST=host.docker.internal"];
    notes.push("Container: cần chạy với --add-host=host.docker.internal:host-gateway (Docker Desktop trên Windows có sẵn).");
  } else if (i.kind === "ssh") {
    host = "127.0.0.1";
    envPort = remotePort;
    hostLines = ["export AGENT_ISLAND_HOST=127.0.0.1"];
    sshCommand = `ssh -R ${remotePort}:127.0.0.1:${i.port} <người-dùng>@<máy-chủ>`;
    notes.push(`SSH: giữ phiên mở với đường hầm trên máy Windows: ${sshCommand}`);
    notes.push(`Cổng ${remotePort} ở máy chủ chỉ nghe 127.0.0.1 của chính máy chủ (đừng bật GatewayPorts).`);
  } else if (i.wslMode === "nat") {
    host = i.natAddress ?? "(tự dò)";
    if (i.natAddress !== undefined && !isSafeHookHost(i.natAddress)) throw new RangeError("địa chỉ NAT không hợp lệ");
    hostLines = [
      "# NAT: 127.0.0.1 của Windows KHÔNG tới được từ WSL; địa chỉ máy chủ Windows chính là cổng mặc định (theo tài liệu Microsoft).",
      `AGENT_ISLAND_HOST="$(ip route show default 2>/dev/null | awk '/^default/ {print $3; exit}')"`,
      ...(i.natAddress ? [`[ -n "$AGENT_ISLAND_HOST" ] || AGENT_ISLAND_HOST=${shQuote(i.natAddress)}`] : []),
      "export AGENT_ISLAND_HOST",
    ];
    if (i.natAddress) {
      firewallCommand = `New-NetFirewallRule -DisplayName "Agent Island (WSL)" -Direction Inbound -Action Allow -Protocol TCP -LocalPort ${i.port} -LocalAddress ${i.natAddress} -RemoteAddress LocalSubnet`;
    }
    notes.push("WSL NAT: island phải đang BẬT remote (listener thứ hai nghe riêng ở địa chỉ vEthernet). Địa chỉ này đổi khi WSL khởi động lại; hook dò lại mỗi lần chạy.");
  } else {
    // mirrored (mặc định cho wsl khi không rõ)
    host = "127.0.0.1";
    hostLines = ["export AGENT_ISLAND_HOST=127.0.0.1"];
    notes.push("WSL mirrored: localhost dùng chung với Windows nên hook gọi thẳng 127.0.0.1.");
  }
  if (host !== "(tự dò)" && !isSafeHookHost(host)) throw new RangeError("host không hợp lệ");

  const hookDelim = delimiter(i.hookSource);
  const sample = sampleClaudeHooks();
  const sampleDelim = delimiter(sample);

  const tokenLines = i.token
    ? [`AI_TOKEN=${shQuote(i.token)}`]
    : [
        "# Không có token trong kịch bản này: hãy dán token đã lưu khi tạo môi trường (nhập ẩn, không hiện trên màn hình).",
        'printf "Dán token môi trường rồi Enter: " >&2',
        "IFS= read -r -s AI_TOKEN; echo >&2",
      ];

  const lines: string[] = [
    "#!/usr/bin/env bash",
    `# Agent Island: cài hook cho môi trường "${comment(i.label)}" (${i.kind}).`,
    "# Kịch bản này do Agent Island sinh ra để BẠN tự chạy và tự đọc trước khi chạy. Nó chỉ ghi vào ~/.agent-island/ và KHÔNG sửa ~/.claude.",
    i.token ? "# CẢNH BÁO: kịch bản chứa token riêng của môi trường này. Agent Island không lưu token và không hiện lại; đừng chia sẻ kịch bản." : "# Kịch bản không chứa token (sẽ hỏi lúc chạy).",
    ...notes.map((n) => `# ${comment(n)}`),
    "set -eu",
    "umask 077",
    'AI_DIR="$HOME/.agent-island"',
    'mkdir -p "$AI_DIR"',
    "",
    "# 1) Chép hook (nội dung nhúng bên dưới, heredoc có trích dẫn nên không bị shell bung).",
    `cat > "$AI_DIR/hook.js" <<'${hookDelim}'`,
    i.hookSource.replace(/\r\n/g, "\n").replace(/\n$/, ""),
    hookDelim,
    'chmod 700 "$AI_DIR/hook.js"',
    "",
    "# 2) Biến môi trường riêng của môi trường này (tệp 600).",
    ...tokenLines,
    "{",
    "  printf '%s\\n' '# Agent Island: biến môi trường cho hook từ xa. Tệp riêng tư (chmod 600), chứa token của MÔI TRƯỜNG NÀY.'",
    `  printf '%s\\n' ${shQuote(`export AGENT_ISLAND_ENV_ID=${i.envId}`)}`,
    '  printf "export AGENT_ISLAND_ENV_TOKEN=\'%s\'\\n" "$AI_TOKEN"',
    `  printf '%s\\n' ${shQuote(`export AGENT_ISLAND_PORT=${envPort}`)}`,
    ...hostLines.map((l) => `  printf '%s\\n' ${shQuote(l)}`),
    '} > "$AI_DIR/env.sh.tmp"',
    'chmod 600 "$AI_DIR/env.sh.tmp"',
    'mv "$AI_DIR/env.sh.tmp" "$AI_DIR/env.sh"',
    "unset AI_TOKEN",
    "",
    "# 3) Mẫu hooks cho Claude Code ở máy này (KHÔNG tự ghi đè settings.json của bạn).",
    `cat > "$AI_DIR/claude-hooks.sample.json" <<'${sampleDelim}'`,
    sample,
    sampleDelim,
    "",
    "# 4) Kiểm tra: có Node không, có tới được island không (chỉ nối TCP, không gửi dữ liệu).",
    'if ! command -v node >/dev/null 2>&1; then echo "Cảnh báo: chưa có node trong PATH; hook cần Node.js." >&2; fi',
    "( . \"$AI_DIR/env.sh\"; node -e '" +
      "var n=require(\"net\"),s=n.connect(Number(process.env.AGENT_ISLAND_PORT),process.env.AGENT_ISLAND_HOST);" +
      "s.setTimeout(3000);" +
      "s.on(\"connect\",function(){console.log(\"OK: tới được Agent Island tại \"+process.env.AGENT_ISLAND_HOST+\":\"+process.env.AGENT_ISLAND_PORT);s.destroy()});" +
      "s.on(\"timeout\",function(){console.log(\"Chưa tới được island (hết giờ). Kiểm tra bật Remote, chế độ WSL, tường lửa.\");s.destroy()});" +
      "s.on(\"error\",function(e){console.log(\"Chưa tới được island: \"+e.code)})' ) 2>/dev/null || true",
    "",
    'echo "Đã cài xong vào $AI_DIR. Bước cuối (làm tay): gộp phần \\"hooks\\" trong $AI_DIR/claude-hooks.sample.json vào ~/.claude/settings.json của máy này."',
    "",
  ];
  return { script: lines.join("\n"), host, sshCommand, firewallCommand };
}
