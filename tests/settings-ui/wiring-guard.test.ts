// Cổng chống "cài đặt chỉ có vỏ": (1) mọi kênh IPC giao diện gọi đều được đăng ký ở main và preload cho qua; (2) mọi khóa cài đặt đều có nơi ĐỌC ngoài mã cài đặt.
// Kiểm bằng cách đọc mã nguồn nên chỉ bắt được "không nối dây"; hành vi đúng/sai do các test riêng lo. Ngoại lệ chỉ được khai trong EXCEPTIONS, kèm lý do, và phải còn đúng.
import { readdirSync, readFileSync, statSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { WORK_CHANNELS } from "../../src/core/agent-mode";
import { HEALTH_CHANNELS } from "../../src/core/health-diag";
import { PRIV_CHANNELS } from "../../src/core/m10-types";
import { PAIR_CHANNELS } from "../../src/core/m7-types";
import { RMD_CHANNELS } from "../../src/core/m8-types";
import { CHAT_CHANNELS } from "../../src/core/provider-types";
import { SMART_CHANNELS } from "../../src/core/smart-types";
import { TROUBLE_CHANNELS } from "../../src/core/trouble-model";
import { FEATURES } from "../../src/main/features";
import { DEFAULTS } from "../../src/main/settings";
import { loadFeatures } from "../../src/main/settings-fragments";
import { resolveRoute } from "../../src/renderer/settings-model";

/** Danh sách ngoại lệ DUY NHẤT. Khóa cài đặt không có nơi đọc → lý do. */
const EXCEPTIONS: { keys: Record<string, string>; channels: Record<string, string> } = {
  keys: {
    schemaVersion: "phiên bản lược đồ, chỉ mã chuyển đổi config dùng",
    "features.cu.rev": "cờ chuyển đổi một lần của mảnh cài đặt cu, chỉ mã đọc cài đặt dùng",
    hotkeysReset1: "cờ chuyển đổi một lần", fullscreenAvoidOff1: "cờ chuyển đổi một lần", pinnedTabsInit1: "cờ chuyển đổi một lần", workLimits1: "cờ chuyển đổi một lần", captureOptIn1: "cờ chuyển đổi một lần", assistantModel1: "cờ chuyển đổi một lần",
    "features.notifications.mirrorConsent": "bộ kiểm tra của mảnh ép mirrorWindows = false khi chưa đồng ý; nơi khác chỉ đọc mirrorWindows",
    "features.inbox.maskWhenSharing": "khóa cũ KHÔNG có nút; việc che khi chia sẻ do features.priv.maskOnShare quyết định",
    "features.ui.urgentSound": "khóa cũ KHÔNG có nút; âm báo theo settings.sound", "features.ui.haptics": "khóa cũ KHÔNG có nút, tính năng rung không có",
  },
  channels: {},
};

const stripComments = (s: string) => s.replace(/\/\*[\s\S]*?\*\//g, "").replace(/(^|[^:"'`\\])\/\/[^\n]*/g, "$1");
function walk(dir: string, out: Array<{ path: string; text: string }> = []) {
  for (const n of readdirSync(dir)) {
    const p = `${dir}/${n}`;
    if (statSync(p).isDirectory()) walk(p, out);
    else if (/\.tsx?$/.test(n)) out.push({ path: p, text: stripComments(readFileSync(p, "utf8")) });
  }
  return out;
}
const SRC = walk("src");
const file = (p: string) => { const f = SRC.find((x) => x.path === p); if (!f) throw new Error(`thiếu tệp ${p}`); return f.text; };

// ---------------------------------------------------------------- Kênh IPC

function registered(): Set<string> {
  const out = new Set<string>();
  const consts: Record<string, Record<string, string>> = { CHAT_CHANNELS, SMART_CHANNELS, TROUBLE_CHANNELS, WORK_CHANNELS };
  for (const { path, text } of SRC.filter((f) => f.path.startsWith("src/main/"))) {
    for (const m of text.matchAll(/\b(?:handle|h)\(\s*["'`]([a-z][a-z-]*(?::[a-zA-Z0-9:-]+)?)["'`]/g)) out.add(m[1]!);
    for (const m of text.matchAll(/\bhandle\(\s*([A-Z_]+_CHANNELS)\.(\w+)/g)) { const ch = consts[m[1]!]?.[m[2]!]; if (!ch) throw new Error(`${path}: không giải được ${m[0]}`); out.add(ch); }
  }
  // Đăng ký bằng vòng lặp/hàm bọc: kiểm vòng lặp còn đó rồi mới tin danh sách.
  const loop = (p: string, re: RegExp, names: readonly string[]) => { expect(file(p), p).toMatch(re); for (const n of names) out.add(n); };
  loop("src/main/features/pair.ts", /of PAIR_CHANNELS\) f\.handle\(`pair:/, PAIR_CHANNELS.map((n) => `pair:${n}`));
  loop("src/main/features/rmd.ts", /of RMD_CHANNELS\) f\.handle\(`rmd:/, RMD_CHANNELS.map((n) => `rmd:${n}`));
  loop("src/main/features/health.ts", /registerHealthChannels\(/, HEALTH_CHANNELS);
  loop("src/main/features/priv.ts", /registerPrivChannels\(/, PRIV_CHANNELS.map((n) => `priv:${n}`));
  loop("src/main/features/clip.ts", /f\.handle\(`clip:\$\{name\}`/, [...file("src/main/features/clip.ts").matchAll(/\bguarded(?:<[^\n]*?>)?\(\s*"(\w+)"/g)].map((m) => `clip:${m[1]}`));
  const note = /for \(const name of \[([^\]]+)\] as const\) \{\s*f\.handle\(`note:\$\{name\}`/.exec(file("src/main/features/note.ts"));
  expect(note, "vòng đăng ký note:").toBeTruthy();
  for (const m of note![1]!.matchAll(/"(\w+)"/g)) out.add(`note:${m[1]}`);
  return out;
}

/** Client gọi bằng tên ngắn: tệp → namespace. Tệp mới có `.invoke(` mà không nằm ở đây và không gọi kênh đầy đủ sẽ bị test bên dưới bắt. */
const CLIENT_NS: Record<string, string> = {
  "adapters/client.ts": "adapters", "agents/client.ts": "agentx", "calendar/client.ts": "calendar", "clip/api.ts": "clip", "cu/client.ts": "cu", "focus/api.ts": "focus", "health/api.ts": "health",
  "inbox/client.ts": "inbox", "launcher/LauncherSettings.tsx": "lnc", "notes/api.ts": "note", "orb/bridge.ts": "orb", "orb/smart.ts": "smart", "perm/api.ts": "perm", "phone/client.ts": "pair",
  "placement/api.ts": "place", "priv/api.ts": "priv", "quick/api.ts": "qt", "quick/ColorPicker.tsx": "input", "remind/api.ts": "rmd", "remote/client.ts": "remote", "settings-cfg.ts": "cfg",
  "startup/StartupCards.tsx": "startup", "tasks/api.ts": "task", "trouble/api.ts": "trouble", "launcher/bridge.ts": "lnc", "shelf/api.ts": "shf", "input/use-focus-mode.ts": "input",
};
const GEN = "(?:<[^\\n]*?>)?";

function called(): Map<string, string> {
  const out = new Map<string, string>();
  const add = (ch: string, where: string) => { if (!out.has(ch)) out.set(ch, where); };
  for (const { path, text } of SRC.filter((f) => f.path.startsWith("src/renderer/"))) {
    const rel = path.slice("src/renderer/".length);
    for (const m of text.matchAll(new RegExp(`\\b(?:invoke|inv|raw|legacy)(?:\\?\\.)?${GEN}\\(\\s*["'\`]([a-z]+:[a-zA-Z:-]+)["'\`]`, "g"))) add(m[1]!, rel);
    for (const m of text.matchAll(new RegExp(`\\bisland\\??\\.(\\w+)\\??\\.invoke(?:\\?\\.)?${GEN}\\(\\s*["'\`]([\\w-]+)["'\`]`, "g"))) add(`${m[1]}:${m[2]}`, rel);
    for (const m of text.matchAll(/\bt\.call\("(\w+)", "([\w-]+)"/g)) add(`${m[1]}:${m[2]}`, rel);
    for (const m of text.matchAll(/\bonb\("(\w+)"/g)) add(`onb:${m[1]}`, rel);
    const ns = CLIENT_NS[rel];
    if (ns) for (const m of text.matchAll(new RegExp(`\\b(?:call|invoke|inv|ns)(?:\\?\\.)?${GEN}\\(\\s*(?:b\\(\\),\\s*)?["'\`]([\\w-]+)["'\`]`, "g"))) add(`${ns}:${m[1]}`, rel);
  }
  // Client dạng Proxy: tên kênh = tên phương thức trong khai báo kiểu.
  const methods = (body: string) => [...body.matchAll(/^\s*(?:"([\w-]+)"|(\w+))\??\s*(?:<[^\n]*?>)?\(/gm)].map((m) => (m[1] ?? m[2])!);
  const block = (text: string, from: number) => { let i = text.indexOf("{", from), d = 0; const st = i; for (; i < text.length; i++) { if (text[i] === "{") d++; else if (text[i] === "}" && --d === 0) break; } return text.slice(st + 1, i); };
  for (const { path, text } of SRC.filter((f) => f.path.startsWith("src/renderer/types/"))) {
    const at = text.indexOf("interface IslandApi");
    if (at < 0) continue;
    const api = block(text, at);
    for (const m of api.matchAll(/^\s*(\w+): \{\s*methods: \{/gm)) for (const n of methods(block(api, m.index! + m[0].length - 1))) add(`${m[1]}:${n}`, path);
  }
  const iface = (p: string, name: string, ns: string) => { const t = file(p); const at = t.indexOf(`interface ${name}`); if (at < 0) throw new Error(`${p}: thiếu ${name}`); for (const n of methods(block(t, at))) add(`${ns}:${n}`, p); };
  iface("src/renderer/profiles/client.ts", "ProfileApi", "profile");
  iface("src/renderer/ent/client.ts", "MediaM5Api", "media");
  return out;
}

describe("kênh IPC giao diện gọi", () => {
  const reg = registered();
  const use = called();
  const preload = file("src/main/preload.ts");
  const list = (re: RegExp) => new Set([...(re.exec(preload)?.[1] ?? "").matchAll(/"([^"]+)"/g)].map((m) => m[1]!));
  const NS = list(/NAMESPACES = \[([^\]]*)\]/), RAW = list(/RAW_INVOKE[^=]*= new Set\(\[([^\]]*)\]/);

  const allowed = (ch: string) => RAW.has(ch) || NS.has(ch.split(":")[0]!);

  it("bộ quét còn đọc được mã (không rỗng vì đổi cách viết)", () => {
    expect(reg.size).toBeGreaterThan(200);
    expect(use.size).toBeGreaterThan(180);
    for (const ch of ["settings:set", "assistant:models", "cfg:resetSection", "calendar:update", "profile:save", "notif:test", "pair:setIface", "lnc:reindex", "media:lyrics-clear"]) expect(use.has(ch), ch).toBe(true);
  });
  it("đều được đăng ký ở main", () => {
    expect([...use].filter(([ch]) => !reg.has(ch) && !(ch in EXCEPTIONS.channels)).map(([ch, f]) => `${ch} (${f})`)).toEqual([]);
  });
  it("đều được preload cho qua (danh sách thô hoặc namespace) và namespace có feature đứng sau", () => {
    expect([...use].filter(([ch]) => !allowed(ch) && !(ch in EXCEPTIONS.channels)).map(([ch, f]) => `${ch} (${f})`)).toEqual([]);
    const prefixes = new Set(FEATURES.flatMap((f) => f.prefixes.map((p) => p.slice(0, -1))));
    expect([...NS].filter((n) => !prefixes.has(n))).toEqual([]);
    expect([...RAW].filter((ch) => !reg.has(ch))).toEqual([]);
  });
  it("tệp nào gọi cầu bằng tên biến phải được khai trong CLIENT_NS", () => {
    const known = new Set([...Object.keys(CLIENT_NS), "ipc-ns.ts", "global.d.ts", "profiles/client.ts", "ent/client.ts", "onboarding/onbApi.ts", "permq/actions.ts", "Notice.tsx"]);
    const dyn = SRC.filter((f) => f.path.startsWith("src/renderer/") && new RegExp(`\\.invoke\\??\\.?${GEN}\\(\\s*[a-z]\\w*\\s*[,)]`).test(f.text)).map((f) => f.path.slice("src/renderer/".length));
    expect(dyn.filter((f) => !known.has(f))).toEqual([]);
  });
  it("ngoại lệ còn đúng", () => { for (const ch of Object.keys(EXCEPTIONS.channels)) expect(use.has(ch) && !(reg.has(ch) && allowed(ch)), ch).toBe(true); });
});

describe("liên kết mở Cài đặt", () => {
  it("nút và lệnh nào mở một trang Cài đặt cũng tới trang có thật", () => {
    const hashes = new Set(SRC.flatMap((f) => [...f.text.matchAll(/settingsPage: "([^"]+)"|"app:settings", "#([^"]+)"/g)].map((m) => (m[1] ?? m[2])!)));
    expect(hashes.size).toBeGreaterThan(12);
    expect([...hashes].filter((h) => !resolveRoute(h))).toEqual([]);
  });
});

// ---------------------------------------------------------------- Khóa cài đặt

/** Mã cài đặt: khai báo, kiểm tra, sao lưu, giao diện chỉnh. Nhắc tới khóa ở đây KHÔNG tính là "có tác dụng". */
const SETTINGS_CODE = /^src\/(main\/(settings\.ts|settings-fragments\/|app\/settings-apply\.ts|app\/ipc-settings\.ts|features\/(cfg|onb)\.ts)|core\/(settings-export|onboarding-presets|presets|inbox-ipc)|renderer\/(design\/apply\.ts|Settings\.tsx|settings-|onboarding\/|i18n|types\/|profiles\/settings\/|[\w-]+\/i18n)|.*(-types|\.d)\.ts$)/;
const isObj = (v: unknown): v is Record<string, unknown> => !!v && typeof v === "object" && !Array.isArray(v);
function leaves(o: Record<string, unknown>, pre: string, out: string[] = []): string[] {
  for (const [k, v] of Object.entries(o)) { if (isObj(v) && Object.keys(v).length > 0) leaves(v, `${pre}${k}.`, out); else out.push(`${pre}${k}`); }
  return out;
}

describe("khóa cài đặt", () => {
  const { modules, ...top } = DEFAULTS as unknown as Record<string, unknown> & { modules: Record<string, boolean> };
  delete (top as Record<string, unknown>).features;
  const readers = SRC.filter((f) => !SETTINGS_CODE.test(f.path));
  /** Chỉ tính truy cập thuộc tính, tên trong ngoặc kép hoặc phá cấu trúc; `khóa: giá trị` là khai báo nên không tính. */
  const reads = (name: string, near?: string) => {
    const re = new RegExp(`\\.${name}\\b(?!\\s*=[^=])|["'\`]${name}["'\`]|[{,]\\s*${name}\\s*[,}=]`);
    return readers.some((f) => re.test(f.text) && (!near || new RegExp(near, "i").test(f.path + f.text)));
  };
  const noReader = [
    ...leaves(top, "").filter((k) => !reads(k.split(".").pop()!)),
    ...Object.keys(modules).filter((id) => !readers.some((f) => new RegExp(`["'\`]${id}["'\`]|modules\\??\\.${id}\\b`).test(f.text))).map((id) => `modules.${id}`),
    ...leaves(loadFeatures(undefined) as Record<string, unknown>, "features.").filter((k) => !reads(k.split(".").pop()!, k.split(".").at(-2))),
  ];
  it("khóa nào cũng có nơi đọc ngoài mã cài đặt, hoặc có lý do trong EXCEPTIONS", () => {
    expect(noReader.filter((k) => !(k in EXCEPTIONS.keys))).toEqual([]);
  });
  it("ngoại lệ còn đúng (đã có nơi đọc hoặc đã xóa khóa thì phải gỡ khỏi danh sách)", () => {
    expect(Object.keys(EXCEPTIONS.keys).filter((k) => !noReader.includes(k))).toEqual([]);
  });
});
