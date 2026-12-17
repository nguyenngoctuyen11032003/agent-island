import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { describe, expect, it } from "vitest";
import { NET_CALL_SITES, NET_HOST_REGISTRY } from "../../src/core/priv-connections";
import { hostsInCode, primitivesOf, stripComments, walk, type Primitive } from "./net-scan-lib";

const ROOT = resolve(__dirname, "..", "..");
const code = (f: string) => stripComments(readFileSync(resolve(ROOT, f), "utf8"));
const MAIN = walk(ROOT, "src/main");

describe("bộ quét: hiểu đúng các mẫu", () => {
  it("bỏ chú thích nhưng giữ URL trong chuỗi", () => {
    const c = stripComments(`// fetch("x")\nconst u = "https://a.example.net/x"; /* https://b.example.net */ const r = /^https?:\\/\\//i;`);
    expect(hostsInCode(c)).toEqual(["a.example.net"]);
    expect(primitivesOf(c)).toEqual([]);
  });
  it("nhận fetch, request, WebSocket, listen, bind mọi giao diện", () => {
    expect(primitivesOf(`const r = await fetch(u);`)).toContain("fetch");
    expect(primitivesOf(`const f = this.d.fetch ?? fetch;`)).toContain("fetch");
    expect(primitivesOf(`import { request as httpsRequest } from "node:https";`)).toContain("http-request");
    expect(primitivesOf(`const s = new WebSocket(url);`)).toContain("websocket");
    expect(primitivesOf(`server.listen(0, "0.0.0.0", cb)`)).toEqual(expect.arrayContaining(["listen", "wide-bind"]));
    expect(primitivesOf(`server.listen(0, "127.0.0.1", cb)`)).not.toContain("wide-bind");
    expect(primitivesOf(`const x = prefetch + fetchAll;`)).toEqual([]);
  });
});

describe("mọi lệnh gọi mạng và miền trong src/main đều đã khai báo (kết nối mới không được lọt qua âm thầm)", () => {
  const found = MAIN.map((f) => ({ f, c: code(f) })).map(({ f, c }) => ({ f, prims: primitivesOf(c), hosts: hostsInCode(c) }));

  it("tệp có lệnh gọi mạng/mở cổng phải nằm trong NET_CALL_SITES (src/core/priv-connections.ts) với đúng loại lệnh", () => {
    const undeclared = found.filter((x) => x.prims.length > 0 && !NET_CALL_SITES[x.f]).map((x) => `${x.f}: ${x.prims.join(",")}`);
    expect(undeclared, "Lệnh gọi mạng/mở cổng MỚI chưa khai báo. Thêm vào NET_CALL_SITES (kèm dòng trong bảng 'Island đang kết nối tới đâu') hoặc bỏ lệnh gọi:\n" + undeclared.join("\n")).toEqual([]);
    const widened = found.filter((x) => NET_CALL_SITES[x.f]).flatMap((x) => x.prims.filter((p) => !(NET_CALL_SITES[x.f]!.primitives as readonly Primitive[]).includes(p)).map((p) => `${x.f}: ${p}`));
    expect(widened, "Tệp đã khai báo nay dùng thêm loại lệnh mới:\n" + widened.join("\n")).toEqual([]);
  });

  it("mọi miền trong chuỗi mã nguồn phải nằm trong NET_HOST_REGISTRY", () => {
    const undeclared = found.flatMap((x) => x.hosts.filter((h) => !(h in NET_HOST_REGISTRY)).map((h) => `${x.f}: ${h}`));
    expect(undeclared, "Miền MỚI chưa khai báo trong NET_HOST_REGISTRY:\n" + undeclared.join("\n")).toEqual([]);
  });

  it("khai báo không lỗi thời: tệp còn tồn tại, miền 'connect' còn xuất hiện trong mã (src/main hoặc src/core)", () => {
    for (const f of Object.keys(NET_CALL_SITES)) expect(MAIN, `${f} đã khai báo nhưng không còn`).toContain(f);
    const all = new Set([...found.flatMap((x) => x.hosts), ...walk(ROOT, "src/core").flatMap((f) => hostsInCode(code(f)))]);
    const stale = Object.entries(NET_HOST_REGISTRY).filter(([h, e]) => e.kind === "connect" && !all.has(h)).map(([h]) => h);
    expect(stale, "Miền đã khai báo nhưng không còn trong mã").toEqual([]);
  });

  it("chỉ một nơi được bind mọi giao diện (LAN): chia sẻ Kệ, chỉ khi người dùng bấm (PhoneLink cũ đã đổi sang nghe giao diện được truyền vào, M10)", () => {
    expect(found.filter((x) => x.prims.includes("wide-bind")).map((x) => x.f)).toEqual(["src/main/shelf/share.ts"]);
  });

  it("mọi dòng tham chiếu trong khai báo là một dòng có thật của bảng", async () => {
    const { CONN_ROW_SLUGS } = await import("../../src/core/priv-connections");
    const slugs = new Set<string>(CONN_ROW_SLUGS);
    for (const [f, s] of Object.entries(NET_CALL_SITES)) for (const r of s.rows) expect(slugs.has(r), `${f}: ${r}`).toBe(true);
    for (const [h, e] of Object.entries(NET_HOST_REGISTRY)) for (const r of e.rows) expect(slugs.has(r), `${h}: ${r}`).toBe(true);
  });

  it("không có telemetry/phân tích: không có SDK hay miền thống kê trong src/main", () => {
    const bad = MAIN.filter((f) => /sentry|segment\.io|mixpanel|amplitude|google-analytics|posthog|datadog|bugsnag|appinsights/i.test(code(f)));
    expect(bad).toEqual([]);
  });
});
