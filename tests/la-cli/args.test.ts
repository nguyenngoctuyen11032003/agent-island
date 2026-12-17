import { describe, expect, it } from "vitest";
import { CliError, EXIT, buildPushInput, parseArgv, parseEndsAt, parsePort } from "../../src/cli/island-args";

const build = (argv: string[], stdin = "") => buildPushInput(parseArgv(argv), { readStdin: async () => stdin });
const usage = async (fn: () => unknown, re?: RegExp) => {
  let e: unknown;
  try {
    await fn();
  } catch (x) {
    e = x;
  }
  expect(e).toBeInstanceOf(CliError);
  expect((e as CliError).exit).toBe(EXIT.usage);
  if (re) expect((e as CliError).message).toMatch(re);
};

describe("island: phân tích cờ", () => {
  it("push tối thiểu: mặc định id=cli, kind=status, expiresIn=600", async () => {
    expect(await build(["push", "--title", "Build"])).toEqual({ id: "cli", kind: "status", title: "Build", expiresIn: 600 });
  });

  it("suy ra kind: progress > timer > list > status", async () => {
    expect((await build(["push", "--title", "x", "--progress", "0.4"])).kind).toBe("progress");
    expect((await build(["push", "--title", "x", "--ends-at", "2030-01-01T00:00:00Z"])).kind).toBe("timer");
    expect((await build(["push", "--title", "x", "--item", "a=1"])).kind).toBe("list");
    expect((await build(["push", "--title", "x", "--progress", "0.1", "--ends-at", "2030-01-01T00:00:00Z", "--item", "a"])).kind).toBe("progress");
    expect((await build(["push", "--title", "x", "--progress", "0.1", "--kind", "alert"])).kind).toBe("alert");
  });

  it("đủ trường", async () => {
    const o = await build([
      "push", "--id", "ci:main", "--title", "Build", "--subtitle", "bước 2", "--progress", "0.4", "--expires", "90", "--icon", "bolt",
      "--priority", "high", "--tone", "warn", "--privacy", "private", "--action", "open:Mở", "--action", "stop:Dừng: ngay", "--item", "Nhánh=main", "--item", "Trống",
    ]);
    expect(o).toEqual({
      id: "ci:main", kind: "progress", title: "Build", subtitle: "bước 2", progress: 0.4, expiresIn: 90, icon: "bolt", priority: "high", tone: "warn", privacy: "private",
      actions: [{ id: "open", label: "Mở" }, { id: "stop", label: "Dừng: ngay" }],
      items: [{ label: "Nhánh", value: "main" }, { label: "Trống" }],
    });
  });

  it("hỗ trợ --cờ=giá trị, giá trị bắt đầu bằng '-', và '--' kết thúc cờ", async () => {
    const o = await build(["push", "--title=A=B", "--progress=0.5"]);
    expect(o.title).toBe("A=B");
    expect(o.progress).toBe(0.5);
    expect((await build(["push", "--title", "-lẻ"])).title).toBe("-lẻ");
    const p = parseArgv(["remove", "--", "--weird-id"]);
    expect(p.positionals).toEqual(["--weird-id"]);
  });

  it("thiếu --title → lỗi cú pháp", async () => {
    await usage(() => build(["push", "--progress", "0.2"]), /--title/);
    await usage(() => build(["push", "--title", "   "]), /--title/);
  });

  it("progress ngoài khoảng hoặc không phải số", async () => {
    await usage(() => build(["push", "--title", "x", "--progress", "1.5"]), /0\.\.1/);
    await usage(() => build(["push", "--title", "x", "--progress", "-0.1"]), /0\.\.1/);
    await usage(() => build(["push", "--title", "x", "--progress", "abc"]), /số/);
    await usage(() => build(["push", "--title", "x", "--progress", ""]), /số/);
    expect((await build(["push", "--title", "x", "--progress", "0"])).progress).toBe(0);
    expect((await build(["push", "--title", "x", "--progress", "1"])).progress).toBe(1);
  });

  it("expires phải dương", async () => {
    await usage(() => build(["push", "--title", "x", "--expires", "0"]));
    await usage(() => build(["push", "--title", "x", "--expires", "-5"]));
    await usage(() => build(["push", "--title", "x", "--expires", "mười"]));
  });

  it("action sai dạng / quá 3", async () => {
    await usage(() => build(["push", "--title", "x", "--action", "khongcohaicham"]), /id:Nhãn/);
    await usage(() => build(["push", "--title", "x", "--action", ":Nhãn"]), /id:Nhãn/);
    await usage(() => build(["push", "--title", "x", "--action", "id:"]), /id:Nhãn/);
    await usage(() => build(["push", "--title", "x", "--action", "bad id:Nhãn"]), /id:Nhãn/);
    const four = ["a", "b", "c", "d"].flatMap((i) => ["--action", `${i}:L${i}`]);
    await usage(() => build(["push", "--title", "x", ...four]), /Tối đa 3/);
    const three = ["a", "b", "c"].flatMap((i) => ["--action", `${i}:L${i}`]);
    expect(((await build(["push", "--title", "x", ...three])).actions as unknown[]).length).toBe(3);
  });

  it("item: quá 8 hoặc nhãn rỗng", async () => {
    const nine = Array.from({ length: 9 }, (_, i) => ["--item", `n${i}=v`]).flat();
    await usage(() => build(["push", "--title", "x", ...nine]), /Tối đa 8/);
    const eight = Array.from({ length: 8 }, (_, i) => ["--item", `n${i}=v`]).flat();
    expect(((await build(["push", "--title", "x", ...eight])).items as unknown[]).length).toBe(8);
    await usage(() => build(["push", "--title", "x", "--item", "=v"]), /nhãn/);
  });

  it("enum sai", async () => {
    await usage(() => build(["push", "--title", "x", "--kind", "huge"]), /--kind/);
    await usage(() => build(["push", "--title", "x", "--priority", "urgent"]), /--priority/);
    await usage(() => build(["push", "--title", "x", "--tone", "pink"]), /--tone/);
    await usage(() => build(["push", "--title", "x", "--privacy", "secret"]), /--privacy/);
  });

  it("id sai", async () => {
    await usage(() => build(["push", "--title", "x", "--id", "có khoảng trắng"]), /--id/);
  });

  it("--token / --password bị từ chối, giải thích, KHÔNG nhắc lại giá trị", () => {
    for (const argv of [["push", "--title", "x", "--token", "ail_SECRETVALUE123456"], ["push", "--token=ail_SECRETVALUE123456", "--title", "x"], ["ping", "--password", "ail_SECRETVALUE123456"]]) {
      let e: unknown;
      try {
        parseArgv(argv);
      } catch (x) {
        e = x;
      }
      expect(e).toBeInstanceOf(CliError);
      expect((e as CliError).exit).toBe(EXIT.usage);
      expect((e as CliError).message).toMatch(/island login/);
      expect((e as CliError).message).toMatch(/ISLAND_TOKEN/);
      expect((e as CliError).message).not.toContain("SECRETVALUE");
    }
  });

  it("cờ lạ, thiếu giá trị, trùng lặp, sai lệnh", () => {
    expect(() => parseArgv(["push", "--bogus"])).toThrow(/không biết/);
    expect(() => parseArgv(["push", "--title"])).toThrow(/cần một giá trị/);
    expect(() => parseArgv(["push", "--title", "--progress", "1"])).toThrow(/cần một giá trị/);
    expect(() => parseArgv(["push", "--title", "a", "--title", "b"])).toThrow(/một lần/);
    expect(() => parseArgv(["dance"])).toThrow(/Lệnh không biết/);
    expect(() => parseArgv(["remove"])).toThrow(/island remove <id>/);
    expect(() => parseArgv(["remove", "a", "b"])).toThrow(/island remove <id>/);
    expect(() => parseArgv(["list", "extra"])).toThrow(/thừa/);
    expect(() => parseArgv(["remove", "a", "--title", "x"])).toThrow(/không dùng với lệnh remove/);
    expect(() => parseArgv(["ping", "--quiet=1"])).toThrow(/không nhận giá trị/);
    expect(() => parseArgv(["ping", "--host", "10.0.0.1"])).toThrow(/không biết/); // KHÔNG có cờ đổi host
    expect(() => parseArgv(["ping", "-z"])).toThrow(/không biết/);
  });

  it("help / version / không tham số", () => {
    expect(parseArgv([]).command).toBe("help");
    expect(parseArgv(["--help"]).command).toBe("help");
    expect(parseArgv(["push", "--help"]).command).toBe("help");
    expect(parseArgv(["-h"]).command).toBe("help");
    expect(parseArgv(["--version"]).command).toBe("version");
    expect(parseArgv(["version"]).command).toBe("version");
    expect(parseArgv(["--port", "9", "ping"]).command).toBe("ping");
  });

  it("--json: object, '-' đọc stdin, JSON hỏng/không phải object, không dùng chung cờ trường", async () => {
    expect(await build(["push", "--json", '{"id":"a","kind":"status","title":"T","expiresIn":5}'])).toEqual({ id: "a", kind: "status", title: "T", expiresIn: 5 });
    expect(await build(["push", "--json", "-"], '{"id":"s","title":"từ stdin"}')).toEqual({ id: "s", title: "từ stdin" });
    await usage(() => build(["push", "--json", "{khong"]), /JSON hợp lệ/);
    await usage(() => build(["push", "--json", "[1]"]), /đối tượng/);
    await usage(() => build(["push", "--json", "42"]), /đối tượng/);
    await usage(() => build(["push", "--json", "{}", "--title", "x"]), /không dùng chung/);
    // thông điệp lỗi JSON không được trích lại đầu vào (có thể chứa bí mật)
    let e: unknown;
    try {
      await build(["push", "--json", "ail_SECRETVALUE123456"]);
    } catch (x) {
      e = x;
    }
    expect((e as CliError).message).not.toContain("SECRETVALUE");
  });

  it("ends-at: epoch ms, ISO, epoch giây bị chặn, rác", async () => {
    expect(parseEndsAt("1893456000000")).toBe(1893456000000);
    expect(parseEndsAt("2030-01-01T00:00:00Z")).toBe(Date.UTC(2030, 0, 1));
    expect(() => parseEndsAt("1893456000")).toThrow(/MILI GIÂY/);
    expect(() => parseEndsAt("mai")).toThrow(/ISO/);
    expect((await build(["push", "--title", "x", "--ends-at", "2030-01-01T00:00:00Z"])).endsAt).toBe(Date.UTC(2030, 0, 1));
  });

  it("parsePort", () => {
    expect(parsePort("47841", "t")).toBe(47841);
    for (const bad of ["0", "65536", "-1", "abc", "1.5", "", "99999"]) expect(() => parsePort(bad, "t")).toThrow(/Cổng/);
  });

  it("không đọc stdin khi không có --json -", async () => {
    let called = false;
    await buildPushInput(parseArgv(["push", "--title", "x"]), { readStdin: async () => ((called = true), "") });
    expect(called).toBe(false);
  });
});
