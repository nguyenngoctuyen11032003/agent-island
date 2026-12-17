import { describe, expect, it, vi } from "vitest";
import {
  createGameLibrary, exeInLibraries, normalizePath, parseEpicManifest, parseRegDump, parseSteamLibraryFolders, parseVdf, scanGameLibraries,
  type LibraryFs, type RegistryQuery,
} from "../../src/main/profiles/game-library";

const VDF_NEW = `"libraryfolders"
{
	"0"
	{
		"path"		"C:\\\\Program Files (x86)\\\\Steam"
		"label"		""
		"apps"
		{
			"228980"		"123456"
		}
	}
	"1"
	{
		"path"		"D:\\\\SteamLibrary"
		"label"		"Games"
	}
}
`;
const VDF_OLD = `"LibraryFolders"
{
	"TimeNextStatsReport"		"1234"
	"1"		"E:\\\\Old Steam"
}`;
const EPIC_ITEM = JSON.stringify({ FormatVersion: 0, DisplayName: "Fortnite", InstallLocation: "D:\\Epic Games\\Fortnite", LaunchExecutable: "FortniteGame\\Binaries\\Win64\\FortniteClient-Win64-Shipping.exe" });

/** fs giả: map đường dẫn (chuẩn hóa) → nội dung; thư mục = khóa kết thúc bằng "/". */
function fakeFs(files: Record<string, string>, dirs: string[]): LibraryFs & { reads: string[] } {
  const k = (p: string) => normalizePath(p);
  const F = new Map(Object.entries(files).map(([p, c]) => [k(p), c]));
  const D = new Set(dirs.map(k));
  const reads: string[] = [];
  return {
    reads,
    async readText(p) { reads.push(k(p)); return F.get(k(p)); },
    async listDir(p) {
      const pre = k(p) + "/";
      const names = [...F.keys()].filter((x) => x.startsWith(pre) && !x.slice(pre.length).includes("/")).map((x) => x.slice(pre.length));
      return names.length || D.has(k(p)) ? names : undefined;
    },
    async isDir(p) { return D.has(k(p)); },
  };
}
const fakeReg = (m: Record<string, string>): RegistryQuery & { calls: string[] } => {
  const calls: string[] = [];
  return { calls, async dump(key) { calls.push(key); return m[key] ?? ""; } };
};

describe("normalizePath / exeInLibraries", () => {
  it("chuẩn hóa", () => {
    expect(normalizePath("C:\\Program Files (x86)\\Steam\\")).toBe("c:/program files (x86)/steam");
    expect(normalizePath('"D:\\Games\\\\X//Y/"')).toBe("d:/games/x/y");
    expect(normalizePath("\\\\?\\E:\\Lib")).toBe("e:/lib");
  });
  it("exeInLibraries: nằm trong thư viện, không khớp tiền tố tên thư mục", () => {
    const libs = ["d:/steamlibrary/steamapps/common", "d:/games"];
    expect(exeInLibraries("D:\\SteamLibrary\\steamapps\\common\\Hades\\Hades.exe", libs)).toBe(true);
    expect(exeInLibraries("d:/games/x/y.exe", libs)).toBe(true);
    expect(exeInLibraries("D:\\Games2\\x.exe", libs)).toBe(false);
    expect(exeInLibraries("D:\\Games", libs)).toBe(false); // chính thư mục gốc không phải exe bên trong
    expect(exeInLibraries("", libs)).toBe(false);
    expect(exeInLibraries("c:/x.exe", [])).toBe(false);
  });
});

describe("parse", () => {
  it("VDF Steam định dạng mới", () => {
    expect(parseSteamLibraryFolders(VDF_NEW)).toEqual(["C:\\Program Files (x86)\\Steam", "D:\\SteamLibrary"]);
  });
  it("VDF Steam định dạng cũ (khóa số → đường dẫn), bỏ khóa không phải số", () => {
    expect(parseSteamLibraryFolders(VDF_OLD)).toEqual(["E:\\Old Steam"]);
  });
  it("VDF hỏng/cụt không ném lỗi", () => {
    expect(parseSteamLibraryFolders("")).toEqual([]);
    expect(parseSteamLibraryFolders('"libraryfolders" { "0" { "path" "C:\\\\x" ')).toEqual(["C:\\x"]);
    expect(parseSteamLibraryFolders("}}}{{{ \"a\"")).toEqual([]);
    expect(parseVdf('// ghi chú\n"a" { "b" "c" }')).toEqual({ a: { b: "c" } });
  });
  it("manifest Epic", () => {
    expect(parseEpicManifest(EPIC_ITEM)).toBe("D:\\Epic Games\\Fortnite");
    expect(parseEpicManifest('{"InstallLocation":"  "}')).toBeUndefined();
    expect(parseEpicManifest("không phải json")).toBeUndefined();
    expect(parseEpicManifest('{"InstallLocation":5}')).toBeUndefined();
  });
  it("đầu ra reg.exe", () => {
    const out = `\nHKEY_LOCAL_MACHINE\\SOFTWARE\\WOW6432Node\\GOG.com\\Games\\1207658924\n    gameID    REG_SZ    1207658924\n    PATH    REG_SZ    C:\\GOG Games\\Cool Game\n    (Default)    REG_SZ    \n    ver    REG_DWORD    0x2\n`;
    const b = parseRegDump(out);
    expect(b).toHaveLength(1);
    expect(b[0]!.values["path"]).toEqual({ type: "REG_SZ", data: "C:\\GOG Games\\Cool Game" });
    expect(b[0]!.values["(default)"]!.data).toBe("");
    expect(parseRegDump("ERROR: không có khóa")).toEqual([]);
  });
});

describe("scanGameLibraries", () => {
  const regSteam = "HKEY_CURRENT_USER\\Software\\Valve\\Steam\n    SteamPath    REG_SZ    c:/program files (x86)/steam\n";
  const regGog = "\nHKEY_LOCAL_MACHINE\\SOFTWARE\\WOW6432Node\\GOG.com\\Games\\1\n    path    REG_SZ    C:\\GOG Games\\Cool Game\n\nHKEY_LOCAL_MACHINE\\SOFTWARE\\WOW6432Node\\GOG.com\\Games\\2\n    path    REG_SZ    Z:\\Gone\n";
  const regGs = "\nHKEY_LOCAL_MACHINE\\SOFTWARE\\Microsoft\\GamingServices\\PackageRepository\\Root\\abc\n    (Default)    REG_SZ    F:\\Xbox Custom\n    Flags    REG_DWORD    0x1\n";

  it("gộp Steam + Epic + Xbox + GOG, chuẩn hóa, bỏ thư mục không tồn tại", async () => {
    const fs = fakeFs(
      {
        "c:/program files (x86)/steam/steamapps/libraryfolders.vdf": VDF_NEW,
        "C:\\ProgramData\\Epic\\EpicGamesLauncher\\Data\\Manifests\\A1.item": EPIC_ITEM,
        "C:\\ProgramData\\Epic\\EpicGamesLauncher\\Data\\Manifests\\readme.txt": "bỏ",
        "C:\\ProgramData\\Epic\\EpicGamesLauncher\\Data\\Manifests\\B2.item": JSON.stringify({ InstallLocation: "Q:\\Missing" }),
      },
      [
        "C:\\Program Files (x86)\\Steam\\steamapps\\common", "D:\\SteamLibrary\\steamapps\\common",
        "D:\\Epic Games\\Fortnite", "E:\\XboxGames", "C:\\GOG Games\\Cool Game", "F:\\Xbox Custom",
      ],
    );
    const reg = fakeReg({
      "HKCU\\Software\\Valve\\Steam": regSteam,
      "HKLM\\SOFTWARE\\WOW6432Node\\GOG.com\\Games": regGog,
      "HKLM\\SOFTWARE\\Microsoft\\GamingServices\\PackageRepository\\Root": regGs,
    });
    const libs = await scanGameLibraries({ fs, reg, env: {}, drives: ["c:", "d:", "e:"] });
    expect(libs).toEqual([
      "c:/gog games/cool game",
      "c:/program files (x86)/steam/steamapps/common",
      "d:/epic games/fortnite",
      "d:/steamlibrary/steamapps/common",
      "e:/xboxgames",
      "f:/xbox custom",
    ]);
    expect(exeInLibraries("D:\\SteamLibrary\\steamapps\\common\\Hades\\Hades.exe", libs)).toBe(true);
    expect(exeInLibraries("C:\\Windows\\notepad.exe", libs)).toBe(false);
  });

  it("không cài launcher nào / mọi thứ lỗi → rỗng, không ném", async () => {
    const boom: LibraryFs = { readText: async () => { throw new Error("x"); }, listDir: async () => { throw new Error("x"); }, isDir: async () => { throw new Error("x"); } };
    const reg: RegistryQuery = { dump: async () => { throw new Error("x"); } };
    await expect(scanGameLibraries({ fs: boom, reg, env: {}, drives: ["c:"] })).resolves.toEqual([]);
    await expect(scanGameLibraries({ fs: fakeFs({}, []), reg: fakeReg({}), env: {}, drives: [] })).resolves.toEqual([]);
  });

  it("không nhận gốc ổ đĩa (sẽ khớp mọi thứ)", async () => {
    const fs = fakeFs({}, ["D:\\", "d:"]);
    const reg = fakeReg({ "HKLM\\SOFTWARE\\WOW6432Node\\GOG.com\\Games": "\nHKEY_LOCAL_MACHINE\\X\\1\n    path    REG_SZ    D:\\\n" });
    expect(await scanGameLibraries({ fs, reg, env: {}, drives: [] })).toEqual([]);
  });

  it("ổ mạng treo không chặn quét (quá hạn thì bỏ)", async () => {
    vi.useFakeTimers();
    try {
      const fs: LibraryFs = { readText: async () => undefined, listDir: async () => undefined, isDir: () => new Promise<boolean>(() => {}) };
      const p = scanGameLibraries({ fs, reg: fakeReg({}), env: {}, drives: ["z:"], probeTimeoutMs: 100 });
      await vi.advanceTimersByTimeAsync(500);
      await expect(p).resolves.toEqual([]);
    } finally { vi.useRealTimers(); }
  });
});

describe("createGameLibrary (cache)", () => {
  const mk = () => {
    const fs = fakeFs({ "C:\\ProgramData\\Epic\\EpicGamesLauncher\\Data\\Manifests\\A.item": EPIC_ITEM }, ["D:\\Epic Games\\Fortnite"]);
    let t = 1_000_000;
    const lib = createGameLibrary({ fs, reg: fakeReg({}), env: {}, drives: [], now: () => t });
    return { fs, lib, advance: (ms: number) => { t += ms; } };
  };
  it("cache 10 phút; quá hạn hoặc refresh() thì quét lại", async () => {
    const { fs, lib, advance } = mk();
    expect(lib.cached()).toEqual([]);
    expect(await lib.get()).toEqual(["d:/epic games/fortnite"]);
    expect(lib.cached()).toEqual(["d:/epic games/fortnite"]);
    const n = fs.reads.length;
    await lib.get(); advance(9 * 60_000); await lib.get();
    expect(fs.reads.length).toBe(n); // chưa quét lại
    advance(2 * 60_000); await lib.get();
    expect(fs.reads.length).toBeGreaterThan(n);
    const m = fs.reads.length;
    await lib.refresh();
    expect(fs.reads.length).toBeGreaterThan(m);
  });
  it("gọi đồng thời dùng chung một lần quét", async () => {
    const { fs, lib } = mk();
    const [a, b] = await Promise.all([lib.get(), lib.get()]);
    expect(a).toBe(b);
    expect(fs.reads.filter((r) => r.endsWith("a.item"))).toHaveLength(1);
  });
});
