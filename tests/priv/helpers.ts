import { mkdirSync, mkdtempSync, readFileSync, readdirSync, rmSync, statSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import type { PrivEnv } from "../../src/main/priv/inventory";
import { nodePrivFs } from "../../src/main/priv/fs";

/** Giá trị GIẢ có dấu hiệu nhận diện, để kiểm chúng không bao giờ lọt vào bản xuất. Không phải bí mật thật. */
export const MARK = {
  token: "FAKE-HOOK-TOKEN-0001", apiKey: "FAKE-ENC-APIKEY-0002", la: "FAKE-LA-SECRET-0003", plugin: "FAKE-PLUGIN-HASH-0004", cal: "FAKE-CAL-ACCOUNT-0005",
  ical: "FAKE-ICAL-LINK-0006", env: "FAKE-ENV-HASH-0007", dev: "FAKE-DEVICE-HASH-0008", tls: "FAKE-TLS-PRIVATE-0009", cli: "FAKE-CLI-TOKEN-0010", clip: "FAKE-CLIP-BLOB-0011",
  inboxKey: "FAKE-INBOX-KEY-0012", inboxDb: "FAKE-INBOX-DB-0013", unknownSecret: "FAKE-UNKNOWN-TOKEN-0014", nestedKey: "FAKE-NESTED-APIKEY-0015",
};
export const FAKE_ANTHROPIC = "sk-ant-api03-" + "Ab1".repeat(14);

export interface Sandbox { root: string; home: string; dataDir: string; outside: string; env: PrivEnv; cleanup(): void }

export function sandbox(): Sandbox {
  const root = mkdtempSync(join(tmpdir(), "ai-priv-"));
  const home = join(root, "home");
  const dataDir = join(home, ".agent-island");
  const outside = join(root, "outside");
  mkdirSync(dataDir, { recursive: true });
  mkdirSync(outside, { recursive: true });
  mkdirSync(join(home, ".claude"), { recursive: true });
  mkdirSync(join(home, ".codex"), { recursive: true });
  const env: PrivEnv = { dataDir, home, fs: nodePrivFs, claudeDir: join(home, ".claude"), codexDir: join(home, ".codex") };
  return { root, home, dataDir, outside, env, cleanup: () => rmSync(root, { recursive: true, force: true }) };
}

const w = (dir: string, rel: string, text: string) => {
  const p = join(dir, rel);
  mkdirSync(join(p, ".."), { recursive: true });
  writeFileSync(p, text);
};

/** Thư mục dữ liệu giả, đủ mọi loại tệp mà app tạo ra. */
export function seed(dir: string): void {
  w(dir, "config.json", JSON.stringify({ port: 47631, language: "vi", features: { calendar: { googleClientSecret: "CLIENT-SECRET-0099" } } }));
  w(dir, "token", MARK.token);
  w(dir, "secrets.json", JSON.stringify({ key: MARK.apiKey }));
  w(dir, "la-secrets.json", JSON.stringify({ v: 1, items: { "la.obs.password": { k: "s", d: MARK.la } } }));
  w(dir, "la-plugins.json", JSON.stringify({ plugins: [{ id: "p1", tokenHash: MARK.plugin }] }));
  w(dir, "calendar-accounts.json", JSON.stringify({ v: 1, accounts: { a: { provider: "google", enc: MARK.cal } } }));
  w(dir, "calendars.json", JSON.stringify({ calendars: [{ id: "c1", enc: MARK.ical }] }));
  w(dir, "remote-envs.json", JSON.stringify([{ id: "e", hash: MARK.env }]));
  w(dir, "paired-devices.json", JSON.stringify([{ id: "d", hash: MARK.dev }]));
  w(dir, "phone-tls-key.pem", `-----BEGIN PRIVATE KEY-----\n${MARK.tls}\n-----END PRIVATE KEY-----\n`);
  w(dir, "island-cli.json", JSON.stringify({ token: MARK.cli, port: 47841 }));
  w(dir, "clip.bin", MARK.clip);
  w(dir, "inbox/inbox.db", MARK.inboxDb);
  w(dir, "inbox/inbox.key", MARK.inboxKey);
  w(dir, "weird-token.txt", MARK.unknownSecret);
  w(dir, "mystery.dat", "không rõ");
  w(dir, "conversations.json", JSON.stringify([{ id: "c", title: "Chuyện trò", text: `hỏi gì đó, khóa của tôi là ${FAKE_ANTHROPIC} nhé`, apiKey: MARK.nestedKey, tokens: 120 }]));
  w(dir, "tasks.json", JSON.stringify({ tasks: [{ id: "t1", title: "Mua sữa" }] }));
  w(dir, "focus.json", JSON.stringify({ days: { "2026-06-01": 25 } }));
  w(dir, "shelf.json", JSON.stringify({ items: [{ name: "a.txt" }] }));
  w(dir, "perm-rules.json", JSON.stringify({ rules: [] }));
  w(dir, "perm-log/decisions.ndjson", `${JSON.stringify({ at: 1, tool: "Bash", answer: "allow" })}\nđây không phải json\n${JSON.stringify({ at: 2, password: "hunter2hunter2" })}\n`);
  w(dir, "perm-log/other.tmp", "x");
  w(dir, "phone-log.ndjson", JSON.stringify({ at: 3, ev: "pair" }) + "\n");
  w(dir, "spool.ndjson", JSON.stringify({ cmd: "echo spool" }) + "\n");
  w(dir, "calendar-cache.json", JSON.stringify({ events: [] }));
  w(dir, "hook.js", "// hook");
  w(dir, "codex-hook.js", "// codex hook");
  w(dir, "audio-helper.ps1", "# ps");
  w(dir, "lyrics/a.lrc", "[00:01] la");
  w(dir, "voice/model.bin", "x".repeat(2000));
  w(dir, "logs/main.log", "log");
}

export function listAll(dir: string, base = dir): string[] {
  const out: string[] = [];
  for (const n of readdirSync(dir)) {
    const p = join(dir, n);
    const rel = p.slice(base.length + 1).replace(/\\/g, "/");
    if (statSync(p).isDirectory()) out.push(rel + "/", ...listAll(p, base)); else out.push(rel);
  }
  return out.sort();
}
export const readAllText = (dir: string): string => listAll(dir).filter((f) => !f.endsWith("/")).map((f) => readFileSync(join(dir, f), "utf8")).join("\n");
