import { describe, expect, it } from "vitest";
import { DEFAULTS } from "../../src/main/settings";
import { FRAGMENTS, mergeFeatures } from "../../src/main/settings-fragments";
import { SETTINGS_GROUPS } from "../../src/core/m7-types";
import {
  EXPORT_VERSION, FEATURE_EXPORT, MAX_IMPORT_BYTES, NEVER_NS, PROTECTED_FEATURE, PROTECTED_TOP, SECTION_I18N, SECTION_IDS, TOP_EXPORT, TOP_FORBIDDEN,
  exportConfig, importConfig, looksSensitive, resetAll, resetSection, sections, type ConfigEnv, type SettingsLike,
} from "../../src/core/settings-export";

const ENV: ConfigEnv = { defaults: DEFAULTS as never, fragments: FRAGMENTS as never };
const fresh = (): SettingsLike => structuredClone(DEFAULTS) as unknown as SettingsLike;
const NOW = Date.UTC(2026, 0, 2, 3, 4, 5);

/** Gộp bản vá như settings:set (ipc-settings.ts): modules gộp từng khóa, features qua mergeFeatures thật. */
function applyPatch(s: SettingsLike, patch: Record<string, unknown>): SettingsLike {
  const { modules, features, ...top } = patch as { modules?: object; features?: unknown } & Record<string, unknown>;
  return { ...s, ...top, ...(modules ? { modules: { ...(s.modules as object), ...modules } } : {}), features: features ? mergeFeatures(s.features as never, features) : s.features };
}

// ---- bộ chuỗi giống bí mật ---------------------------------------------------------------------------------------
const SECRETS = [
  "sk-ant-api03-AbCdEf0123456789abcdefGHIJKL", "sk-proj-1234567890abcdef", "Bearer eyJhbGciOiJIUzI1NiJ9.e30.abc123", "ghp_abcdefghijklmnopqrstuvwxyz0123456789",
  "xoxb-1234567890-abcdefghij", "AIzaSyA-1234567890abcdefghijklmnop", "ya29.a0AfH6SMBxxxxxxxxxxxx", "GOCSPX-abcdEFGH1234_xyz", "AKIAIOSFODNN7EXAMPLE",
  "1234567890-abcdefghijklmnopqrstuvwxyz012345.apps.googleusercontent.com", "https://calendar.google.com/calendar/ical/me%40gmail.com/private-0123456789abcdef0123456789abcdef/basic.ics",
  "https://example.com/hook?token=abcd1234", "https://user:pass@example.com/x", "password=hunter2hunter2", "api_key: abcdef123456", "0123456789abcdef0123456789abcdef0123",
  "QWxhZGRpbjpvcGVuIHNlc2FtZQQWxhZGRpbjpvcGVuIHNlc2FtZQ", "C:\\Users\\Tuyen\\.ssh\\id_rsa", "D:/Code/secret/keys.txt", "\\\\server\\share\\x", "/home/tuyen/.config/key", "me@example.com",
];

/** Đổi MỌI chuỗi trong cây thành `sample` (kể cả phần tử mảng và giá trị bản đồ); thêm chuỗi vào mảng rỗng. */
function stuff(v: unknown, pick: () => string): unknown {
  if (typeof v === "string") return pick();
  if (Array.isArray(v)) return v.length ? v.map((x) => stuff(x, pick)) : [pick(), pick()];
  if (v && typeof v === "object") return Object.fromEntries(Object.entries(v).map(([k, x]) => [k, stuff(x, pick)]));
  return v;
}

function rng(seed: number) { let a = seed >>> 0; return () => { a = (a + 0x6d2b79f5) >>> 0; let t = a; t = Math.imul(t ^ (t >>> 15), t | 1); t ^= t + Math.imul(t ^ (t >>> 7), t | 61); return ((t ^ (t >>> 14)) >>> 0) / 4294967296; }; }

describe("exportConfig: danh sách cho phép", () => {
  it("cấu trúc: version, exportedAt ISO, data; mặc định không rỗng", () => {
    const e = exportConfig(fresh(), ENV, NOW);
    expect(e.version).toBe(EXPORT_VERSION);
    expect(e.exportedAt).toBe("2026-01-02T03:04:05.000Z");
    expect(Object.keys(e.data).length).toBeGreaterThan(10);
    expect(Object.keys(e)).toEqual(["version", "exportedAt", "data"]);
  });
  it("không bao giờ có khóa/ID/đường dẫn/đồng ý/dữ liệu cá nhân (kể cả khi settings đã điền)", () => {
    const s = fresh();
    Object.assign(s, { notesDir: "D:\\ghi-chu", hiddenProjects: ["D:\\a"], projectNames: { "D:\\a": "A" }, port: 50000, approveFromIsland: true, voiceMic: "Mic của tôi", dndUntil: 999 });
    const f = s.features as Record<string, Record<string, unknown>>;
    Object.assign(f.calendar!, { googleClientId: "id-123", googleClientSecret: "GOCSPX-xyz", msClientId: "ms-1" });
    Object.assign(f.assistant!, { claudePath: "C:\\bin\\claude.exe", codexPath: "C:\\bin\\codex.exe" });
    Object.assign(f.notifications!, { mirrorConsent: true, mirrorWindows: true, vipList: ["Sếp"], mutedApps: ["x"] });
    Object.assign(f.media!, { lyricsConsent: true });
    (f.agents as { safeList: object }).safeList = { enabled: true, commands: ["rm -rf /"] };
    const text = JSON.stringify(exportConfig(s, ENV, NOW));
    for (const bad of ["googleClient", "msClientId", "claudePath", "codexPath", "mirrorConsent", "mirrorWindows", "vipList", "mutedApps", "lyricsConsent", "safeList", "notesDir", "hiddenProjects", "projectNames", "approveFromIsland", "voiceMic", "dndUntil", "\"port\"", "pairing", "id-123", "GOCSPX", "ghi-chu", "Sếp", "rm -rf"]) {
      expect(text, bad).not.toContain(bad);
    }
  });
  it("mọi đường dẫn trong FEATURE_EXPORT có thật trong mặc định của mảnh, là giá trị lá, và tên không giống bí mật", () => {
    const secretName = /secret|token|password|passwd|credential|api_?key|client_?id|cookie|bearer|consent|path$|dir$|url|account|email/i;
    for (const [ns, paths] of Object.entries(FEATURE_EXPORT)) {
      const frag = FRAGMENTS.find((f) => f.ns === ns);
      if (!frag) { expect(ns).toBe("ui"); continue; } // `ui` do người tích hợp thêm sau
      for (const p of paths) {
        const v = p.split(".").reduce<unknown>((o, k) => (o && typeof o === "object" ? (o as Record<string, unknown>)[k] : undefined), frag.defaults);
        expect(v, `${ns}.${p}`).not.toBeUndefined();
        expect(v !== null && typeof v === "object" && !Array.isArray(v), `${ns}.${p} phải là lá`).toBe(false);
        expect(p.split(".").some((seg) => secretName.test(seg)), `${ns}.${p}`).toBe(false);
      }
    }
    for (const k of Object.keys(TOP_EXPORT)) { if (k !== "assistantDailyTokens") expect(secretName.test(k), k).toBe(false); // số token dùng mỗi ngày, không phải token
      expect(TOP_FORBIDDEN).not.toContain(k); expect(Object.keys(DEFAULTS)).toContain(k); }
    for (const ns of NEVER_NS) expect(Object.keys(FEATURE_EXPORT)).not.toContain(ns);
  });
  it("PROTECTED_* không bao giờ trùng danh sách xuất", () => {
    for (const k of PROTECTED_TOP) expect(Object.keys(TOP_EXPORT)).not.toContain(k);
    for (const [ns, ps] of Object.entries(PROTECTED_FEATURE)) for (const p of ps) expect(FEATURE_EXPORT[ns] ?? []).not.toContain(p);
  });
  it("thuộc tính: nhồi chuỗi giống khóa vào MỌI trường chuỗi (cả trường không được xuất) thì không lọt ra file", () => {
    for (let i = 0; i < SECRETS.length * 3; i++) {
      const sample = SECRETS[i % SECRETS.length]!;
      const s = stuff(fresh(), () => sample) as SettingsLike;
      (s as Record<string, unknown>).apiKey = sample; (s as Record<string, unknown>).token = sample;
      (s.features as Record<string, unknown>).secretNs = { token: sample };
      const text = JSON.stringify(exportConfig(s, ENV, NOW));
      expect(text, sample).not.toContain(sample);
      // cũng không lọt phần nhận dạng được của mẫu
      for (const frag of ["sk-ant", "sk-proj", "Bearer", "ghp_", "xoxb", "AIza", "ya29", "GOCSPX", "AKIA", "private-", ".ics", "token=", "hunter2", "id_rsa", "@example.com", "googleusercontent"]) {
        if (sample.includes(frag)) expect(text, `${sample} → ${frag}`).not.toContain(frag);
      }
    }
  });
  it("thuộc tính ngẫu nhiên: chuỗi sinh ngẫu nhiên có tiền tố khóa không lọt (200 vòng, hạt giống cố định)", () => {
    const r = rng(20260217);
    const prefixes = ["sk-", "sk-ant-", "Bearer ", "ghp_", "xoxb-", "AIza", "eyJ", "ya29.", "token=", "secret:", "C:\\Users\\", "/home/"];
    const alpha = "abcdefghijklmnopqrstuvwxyzABCDEFGHIJKLMNOPQRSTUVWXYZ0123456789_-";
    for (let i = 0; i < 200; i++) {
      const body = Array.from({ length: 10 + Math.floor(r() * 40) }, () => alpha[Math.floor(r() * alpha.length)]).join("");
      const sample = `${prefixes[Math.floor(r() * prefixes.length)]}${body}`;
      const wrapped = r() < 0.5 ? sample : `ghi chú ${sample} cuối`;
      const s = stuff(fresh(), () => wrapped) as SettingsLike;
      const text = JSON.stringify(exportConfig(s, ENV, NOW));
      expect(text, wrapped).not.toContain(body);
    }
  });
  it("chuỗi vô hại (không phải bí mật) vẫn xuất được; mảng chỉ bỏ phần tử nhạy cảm", () => {
    const s = fresh();
    (s.features as Record<string, Record<string, unknown>>).profiles!.meetingApps = ["teams", "sk-ant-api03-aaaaaaaaaaaa", "zoom"];
    const e = exportConfig(s, ENV, NOW);
    expect((e.data.features as Record<string, Record<string, unknown>>).profiles!.meetingApps).toEqual(["teams", "zoom"]);
    expect(e.data.theme).toBe("classic");
    expect(e.data.accent).toBe("#4aa3ff");
  });
  it("giá trị sai kiểu/ngoài khoảng ở cấp gốc bị bỏ, không xuất bừa", () => {
    const s = { ...fresh(), collapseSec: 9999, accent: "đỏ", display: 3, hotkey: "A", tabOrder: ["ok", "home", 5] };
    const d = exportConfig(s, ENV, NOW).data;
    for (const k of ["collapseSec", "accent", "display", "hotkey", "tabOrder"]) expect(d).not.toHaveProperty(k);
  });
  it("looksSensitive: bắt khóa/đường dẫn/email/URL, cho qua chữ thường", () => {
    for (const s of SECRETS) expect(looksSensitive(s), s).toBe(true);
    for (const s of ["classic", "#4aa3ff", "CommandOrControl+Alt+K", "claude-opus-4-1", "teams", "movies & tv", "mã xác thực", "verification code", "1h", "command"]) expect(looksSensitive(s), s).toBe(false);
  });
});

describe("importConfig", () => {
  const exported = () => JSON.stringify(exportConfig(fresh(), ENV, NOW));
  it("vòng xuất rồi nhập trên mặc định: nhận hết, không bỏ gì", () => {
    const r = importConfig(exported(), fresh(), ENV);
    expect(r.skipped).toEqual([]);
    expect(r.accepted.length).toBeGreaterThan(20);
    expect(r.patch.modules).toBeTruthy();
  });
  it("vòng xuất/nhập giữa hai máy: bản vá đưa cài đặt máy B về đúng giá trị máy A (qua settings:set thật)", () => {
    const a = fresh();
    Object.assign(a, { sound: false, collapseSec: 12, accent: "#ff8a5b", theme: "sunset", glassBlur: 5, tabOrder: ["notes", "agents"], hiddenTabs: ["clip"] });
    (a.modules as Record<string, boolean>).calendar = true;
    const f = a.features as Record<string, Record<string, unknown>>;
    f.peeks!.showMs = 4000; (f.calendar!.reminders as { offsets: number[] }).offsets = [30, 5];
    (f.ent!.game as { breaks: { water: { enabled: boolean } } }).breaks.water.enabled = true;
    f.profiles!.meetingApps = ["teams", "zoom"];
    const b = applyPatch(fresh(), importConfig(JSON.stringify(exportConfig(a, ENV, NOW)), fresh(), ENV).patch);
    expect(b).toMatchObject({ sound: false, collapseSec: 12, accent: "#ff8a5b", theme: "sunset", glassBlur: 5, tabOrder: ["notes", "agents"], hiddenTabs: ["clip"] });
    expect((b.modules as Record<string, boolean>).calendar).toBe(true);
    const bf = b.features as Record<string, Record<string, unknown>>;
    expect(bf.peeks!.showMs).toBe(4000);
    expect((bf.calendar!.reminders as { offsets: number[]; escalate: boolean }).offsets).toEqual([30, 5]);
    expect((bf.calendar!.reminders as { escalate: boolean }).escalate).toBe(true); // phần khác của reminders giữ nguyên
    expect(bf.profiles!.meetingApps).toEqual(["teams", "zoom"]);
  });
  it("JSON hỏng, không phải đối tượng, thiếu data, version lạ, quá lớn → từ chối gọn, không ném", () => {
    const bad = (x: unknown) => importConfig(x, fresh(), ENV);
    expect(bad("{khong phai json").skipped[0]!.reason).toBe("bad-format");
    expect(bad("[1,2]").skipped[0]!.reason).toBe("bad-format");
    expect(bad("null").skipped[0]!.reason).toBe("bad-format");
    expect(bad({ version: 1 }).skipped[0]!.reason).toBe("bad-format");
    expect(bad({ version: "1", data: {} }).skipped[0]!.reason).toBe("bad-format");
    expect(bad({ version: EXPORT_VERSION + 1, data: {} }).skipped[0]!.reason).toBe("unsupported-version");
    expect(bad("x".repeat(MAX_IMPORT_BYTES + 1)).skipped[0]!.reason).toBe("too-large");
    expect(bad(JSON.stringify({ version: 1, data: { note: "é".repeat(MAX_IMPORT_BYTES / 2 + 10) } })).skipped[0]!.reason).toBe("too-large");
    for (const x of [undefined, 5, true, () => 1]) expect(bad(x).accepted).toEqual([]);
    const cyc: Record<string, unknown> = {}; cyc.self = cyc;
    expect(bad(cyc).accepted).toEqual([]);
    for (const x of [bad("{}"), bad({ version: 1, data: {} })]) expect(x.patch).toEqual({});
  });
  it("chấp nhận BOM", () => {
    expect(importConfig("\uFEFF" + exported(), fresh(), ENV).accepted.length).toBeGreaterThan(0);
  });
  it("khóa lạ bị bỏ; khóa bí mật/đường dẫn/đồng ý/an toàn bị báo forbidden và KHÔNG vào bản vá", () => {
    const doc = { version: 1, data: {
      sound: false, ghostKey: 1, port: 9, notesDir: "C:\\x", approveFromIsland: true, apiKey: "sk-ant-api03-zzzzzzzzzz", onboarded: true, token: "t",
      features: {
        calendar: { remindMin: 7, googleClientSecret: "GOCSPX-abc", googleClientId: "id", msClientId: "m" },
        assistant: { claudePath: "C:\\claude.exe", provider: "codex" },
        notifications: { mirrorConsent: true, showBody: false },
        media: { lyricsConsent: true },
        agents: { safeList: { enabled: true, commands: ["rm -rf /"] }, remote: { enabled: true }, phone: { allowDanger: true }, decisionLog: { keepDays: 10 } },
        pairing: { enabled: true, iface: "0.0.0.0" },
        nonexistent: { a: 1 },
      },
    } };
    const r = importConfig(doc, fresh(), ENV);
    const text = JSON.stringify(r.patch);
    for (const bad of ["ghostKey", "port", "notesDir", "approveFromIsland", "apiKey", "onboarded", "token", "googleClient", "msClientId", "claudePath", "mirrorConsent", "lyricsConsent", "safeList", "remote", "phone", "pairing", "nonexistent", "rm -rf", "GOCSPX"]) expect(text, bad).not.toContain(bad);
    expect(r.patch.sound).toBe(false);
    expect(r.accepted).toEqual(expect.arrayContaining(["sound", "features.calendar.remindMin", "features.assistant.provider", "features.notifications.showBody", "features.agents.decisionLog.keepDays"]));
    const sk = Object.fromEntries(r.skipped.map((s) => [s.key, s.reason]));
    expect(sk.ghostKey).toBe("unknown");
    expect(sk.port).toBe("forbidden"); expect(sk.notesDir).toBe("forbidden"); expect(sk.approveFromIsland).toBe("forbidden");
    expect(sk.apiKey).toBe("forbidden"); expect(sk.token).toBe("forbidden");
    expect(sk["features.calendar.googleClientSecret"]).toBe("forbidden");
    expect(sk["features.notifications.mirrorConsent"]).toBe("forbidden");
    expect(sk["features.pairing"]).toBe("forbidden");
    expect(sk["features.nonexistent"]).toBe("unknown");
  });
  it("sai kiểu hoặc ngoài khoảng: bỏ, không kẹp 'gần đúng'", () => {
    const doc = { version: 1, data: {
      collapseSec: 9999, glassBlur: "5", accent: "red", hotkey: "Ctrl", language: "fr", sound: "yes", tabOrder: "notes", display: 2, powerSaver: "max", modules: { calendar: "yes", ghost: true, notes: false },
      features: { peeks: { showMs: 99_999_999, power: "yes", audio: false }, calendar: { reminders: { offsets: "x" }, workHours: { days: [1, 2] } }, agents: { insight: { anomaly: { enabled: 5 } } } },
    } };
    const r = importConfig(doc, fresh(), ENV);
    expect(r.patch).toEqual({ modules: { notes: false }, features: { peeks: { audio: false }, calendar: { workHours: { days: [1, 2], startMin: 540, endMin: 1080 } } } });
    for (const k of ["collapseSec", "glassBlur", "accent", "hotkey", "language", "sound", "tabOrder", "display", "powerSaver", "modules.calendar", "modules.ghost", "features.peeks.showMs", "features.peeks.power", "features.calendar.reminders.offsets", "features.agents.insight.anomaly.enabled"]) {
      expect(r.skipped.map((s) => s.key), k).toContain(k);
    }
  });
  it("chuỗi giống bí mật trong trường được phép bị chặn, không vào bản vá", () => {
    for (const sample of SECRETS) {
      const r = importConfig({ version: 1, data: { assistantModel: sample, features: { assistant: { effort: sample, models: { claude: sample } }, profiles: { meetingApps: [sample, "teams"] } } } }, fresh(), ENV);
      expect(JSON.stringify(r.patch), sample).not.toContain(sample);
      expect(r.accepted, sample).not.toContain("assistantModel");
      expect(r.accepted, sample).not.toContain("features.assistant.models.claude");
    }
  });
  it("không ô nhiễm prototype; chỉ đọc khóa sở hữu", () => {
    const raw = '{"version":1,"data":{"__proto__":{"polluted":true},"constructor":{"x":1},"sound":false,"features":{"__proto__":{"y":1},"peeks":{"__proto__":{"z":1},"audio":false}}}}';
    const r = importConfig(raw, fresh(), ENV);
    expect(({} as Record<string, unknown>).polluted).toBeUndefined();
    expect(({} as Record<string, unknown>).y).toBeUndefined();
    expect(({} as Record<string, unknown>).z).toBeUndefined();
    expect(r.patch.sound).toBe(false);
    expect((r.patch.features as { peeks: { audio: boolean } }).peeks.audio).toBe(false);
    expect(JSON.stringify(r.patch)).not.toMatch(/polluted|constructor/);
  });
  it("features đi qua validate của mảnh: bản vá khi áp dụng thật vẫn hợp lệ và không đổi trường ngoài danh sách", () => {
    const cur = fresh();
    (cur.features as Record<string, Record<string, unknown>>).calendar!.googleClientSecret = "GOCSPX-giu-nguyen";
    const r = importConfig({ version: 1, data: { features: { calendar: { remindMin: 9, googleClientSecret: "ke-tan-cong" } } } }, cur, ENV);
    const after = applyPatch(cur, r.patch);
    const c = (after.features as Record<string, Record<string, unknown>>).calendar!;
    expect(c.remindMin).toBe(9);
    expect(c.googleClientSecret).toBe("GOCSPX-giu-nguyen");
  });
  it("giới hạn: bỏ qua danh sách skipped quá dài (không phình bộ nhớ)", () => {
    const data = Object.fromEntries(Array.from({ length: 5000 }, (_, i) => [`k${i}`, i]));
    expect(importConfig({ version: 1, data }, fresh(), ENV).skipped.length).toBeLessThanOrEqual(100);
  });
  it("mảng quá dài hoặc phần tử không phải số/chuỗi bị từ chối", () => {
    const r = importConfig({ version: 1, data: { features: { profiles: { meetingApps: Array.from({ length: 501 }, () => "a") , gameApps: [{ a: 1 }] } } } }, fresh(), ENV);
    expect(r.accepted).toEqual([]);
  });
});

describe("đặt lại", () => {
  const dirty = (): SettingsLike => {
    const s = fresh();
    Object.assign(s, { sound: false, accent: "#000000", theme: "rose", collapseSec: 30, cpuThreshold: 60, hotkey: "", approveFromIsland: true, tabOrder: ["notes"], hiddenTabs: ["clip"], language: "en",
      // dữ liệu/bí mật phải sống sót
      port: 50001, notesDir: "D:\\ghi-chu", hiddenProjects: ["p1"], projectNames: { p1: "Một" }, onboarded: true, dndUntil: 123 });
    Object.assign(s.modules as object, { calendar: true, clipboard: true, pomodoro: false });
    const f = s.features as Record<string, Record<string, unknown>>;
    Object.assign(f.calendar!, { remindMin: 30, googleClientId: "gid", googleClientSecret: "gsecret", msClientId: "mid", prepareCard: false });
    Object.assign(f.assistant!, { claudePath: "C:\\claude.exe", codexPath: "C:\\codex.exe", customModels: [{ id: "m1", provider: "claude" }], timeoutSec: 60, effort: "high" });
    Object.assign(f.profiles!, { custom: [], enabled: false, gameApps: ["x"] });
    (f.ent as { study: { subjects: unknown[]; deadlinesFromCalendar: boolean }; chips: { downloadsDir: string; downloads: boolean }; game: { hud: boolean } }).study.subjects = [{ id: "s1", name: "Toán" }];
    (f.ent as { study: { deadlinesFromCalendar: boolean } }).study.deadlinesFromCalendar = false;
    (f.ent as { chips: { downloadsDir: string; downloads: boolean } }).chips.downloadsDir = "D:\\Tai";
    (f.ent as { chips: { downloadsDir: string; downloads: boolean } }).chips.downloads = true;
    (f.ent as { game: { hud: boolean } }).game.hud = true;
    (f.agents as { sessions: { pinned: string[]; aliases: Record<string, string>; onlyNeedsMe: boolean } }).sessions = { pinned: ["s"], aliases: { s: "Tên" }, groupByProject: false, hideOlderHours: 5, onlyNeedsMe: true } as never;
    return s;
  };

  it("sections(): id duy nhất, nhóm hợp lệ, khóa i18n, từ khóa vi + en, có tên mặc định cho từng mục", () => {
    const list = sections();
    expect(new Set(list.map((s) => s.id)).size).toBe(list.length);
    expect(list.map((s) => s.id)).toEqual([...SECTION_IDS]);
    for (const s of list) {
      expect(SETTINGS_GROUPS).toContain(s.group);
      expect(s.label).toBe(`cfg.sec.${s.id}`);
      expect(s.keywords.length).toBeGreaterThanOrEqual(4);
      expect(SECTION_I18N[s.id], s.id).toBeTruthy();
    }
    // từ khóa có cả tiếng Việt (có dấu) lẫn tiếng Anh
    const all = list.flatMap((s) => s.keywords).join(" ");
    expect(all).toMatch(/[àáạảãâăđêôơưú]/i);
    expect(all).toMatch(/\b(notification|calendar|hotkey|privacy)\b/);
    expect(list.filter((s) => s.advanced).map((s) => s.id)).toEqual(expect.arrayContaining(["advanced", "modules"]));
    const groups = new Set(list.map((s) => s.group));
    for (const g of ["general", "appearance", "notifications", "calendar", "profiles", "media", "agent", "hotkeys", "privacy", "advanced"]) expect(groups.has(g as never), g).toBe(true);
  });
  it("khóa gốc, module, ns trong từng mục đều có thật trong mặc định", () => {
    // đi qua resetSection trên bản đã chỉnh mọi thứ: không ném lỗi và chỉ chứa khóa có thật
    for (const id of SECTION_IDS) {
      const r = resetSection(id, dirty(), ENV);
      for (const k of Object.keys(r.patch)) expect(["modules", "features", ...Object.keys(DEFAULTS)]).toContain(k);
      for (const k of Object.keys((r.patch.modules ?? {}) as object)) expect(Object.keys(DEFAULTS.modules)).toContain(k);
      for (const k of Object.keys((r.patch.features ?? {}) as object)) expect(FRAGMENTS.map((f) => f.ns)).toContain(k);
    }
  });
  it("resetSection(appearance) chỉ đổi mục đó về mặc định, các mục khác giữ nguyên", () => {
    const s = dirty();
    const r = resetSection("appearance", s, ENV);
    const after = applyPatch(s, r.patch);
    expect(after).toMatchObject({ accent: DEFAULTS.accent, theme: DEFAULTS.theme, sound: false, collapseSec: 30, cpuThreshold: 60 });
    expect(r.changed).toEqual(expect.arrayContaining(["accent", "theme"]));
    expect(r.changed).not.toContain("sound");
  });
  it("resetSection(calendar) giữ khóa/ID/bí mật tài khoản, đặt phần còn lại về mặc định, tắt module", () => {
    const s = dirty();
    const after = applyPatch(s, resetSection("calendar", s, ENV).patch);
    const c = (after.features as Record<string, Record<string, unknown>>).calendar!;
    expect(c).toMatchObject({ googleClientId: "gid", googleClientSecret: "gsecret", msClientId: "mid", remindMin: 5, prepareCard: true });
    expect((after.modules as Record<string, boolean>).calendar).toBe(false);
  });
  it("resetSection(assistant) giữ đường dẫn claude/codex và model tự thêm", () => {
    const s = dirty();
    const after = applyPatch(s, resetSection("assistant", s, ENV).patch);
    const a = (after.features as Record<string, Record<string, unknown>>).assistant!;
    expect(a).toMatchObject({ claudePath: "C:\\claude.exe", codexPath: "C:\\codex.exe", timeoutSec: 300, effort: "" });
    expect(a.customModels).toEqual([{ id: "m1", provider: "claude" }]);
  });
  it("mục có khóa lồng (ent, agents) chỉ đặt lại phần không được bảo vệ", () => {
    const s = dirty();
    const m = applyPatch(s, resetSection("media", s, ENV).patch);
    const ent = (m.features as Record<string, { study: { subjects: unknown[]; deadlinesFromCalendar: boolean }; chips: { downloadsDir: string; downloads: boolean }; game: { hud: boolean } }>).ent!;
    expect(ent.study.subjects).toMatchObject([{ id: "s1", name: "Toán" }]);
    expect(ent.study.deadlinesFromCalendar).toBe(true);
    expect(ent.chips.downloadsDir).toBe("D:\\Tai");
    expect(ent.chips.downloads).toBe(false);
    expect(ent.game.hud).toBe(false);
    const a = applyPatch(s, resetSection("agent", s, ENV).patch);
    const ag = (a.features as Record<string, { sessions: { pinned: string[]; aliases: Record<string, string>; onlyNeedsMe: boolean; groupByProject: boolean } }>).agents!;
    expect(ag.sessions).toMatchObject({ pinned: ["s"], aliases: { s: "Tên" }, onlyNeedsMe: false, groupByProject: true });
    expect(a.approveFromIsland).toBe(false);
  });
  it("resetAll: mọi thứ về mặc định TRỪ bí mật/tài khoản/đường dẫn/dữ liệu người dùng", () => {
    const s = dirty();
    const r = resetAll(s, ENV);
    const after = applyPatch(s, r.patch);
    for (const [k, v] of Object.entries(DEFAULTS)) {
      if (k === "features" || PROTECTED_TOP.includes(k)) continue;
      expect(after[k], k).toEqual(v);
    }
    expect(after.modules).toEqual(DEFAULTS.modules);
    // còn nguyên
    expect(after).toMatchObject({ port: 50001, notesDir: "D:\\ghi-chu", hiddenProjects: ["p1"], projectNames: { p1: "Một" }, onboarded: true, dndUntil: 123 });
    const f = after.features as Record<string, Record<string, unknown>>;
    expect(f.calendar).toMatchObject({ googleClientId: "gid", googleClientSecret: "gsecret", msClientId: "mid" });
    expect(f.assistant).toMatchObject({ claudePath: "C:\\claude.exe", codexPath: "C:\\codex.exe", customModels: [{ id: "m1", provider: "claude" }] });
    expect((f.ent as { study: { subjects: unknown[] }; chips: { downloadsDir: string } }).study.subjects).toHaveLength(1);
    expect((f.ent as { chips: { downloadsDir: string } }).chips.downloadsDir).toBe("D:\\Tai");
    // phần còn lại của features về mặc định
    for (const frag of FRAGMENTS) {
      const got = structuredClone(f[frag.ns]) as Record<string, unknown>;
      const def = structuredClone(frag.defaults) as Record<string, unknown>;
      for (const p of PROTECTED_FEATURE[frag.ns] ?? []) { const path = p.split("."); const strip = (o: Record<string, unknown>) => { let c: Record<string, unknown> = o; for (const k of path.slice(0, -1)) c = c[k] as Record<string, unknown>; delete c[path.at(-1)!]; }; strip(got); strip(def); }
      expect(got, frag.ns).toEqual(def);
    }
  });
  it("đặt lại bản đã là mặc định → bản vá rỗng (idempotent); id lạ → rỗng", () => {
    expect(resetAll(fresh(), ENV).patch).toEqual({});
    for (const id of SECTION_IDS) expect(resetSection(id, fresh(), ENV).patch, id).toEqual({});
    expect(resetSection("khong-co", dirty(), ENV)).toEqual({ patch: {}, changed: [] });
    expect(resetSection("__proto__", dirty(), ENV)).toEqual({ patch: {}, changed: [] });
  });
  it("không bao giờ đặt lại hoặc nhắc khóa của ns ghép đôi/khóa ngoài danh sách", () => {
    const s = dirty();
    (s.features as Record<string, unknown>).pairing = { enabled: true, iface: "192.168.1.5", allowDanger: true, logKeepDays: 3 };
    const r = resetAll(s, ENV);
    expect(JSON.stringify(r.patch)).not.toContain("pairing");
  });
});
