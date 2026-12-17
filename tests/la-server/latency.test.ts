/** Đo độ trễ từ lúc client gửi HTTP POST tới lúc `onChange` của dịch vụ chạy (toàn bộ đường đi nằm trong tiến trình main). Ngưỡng RỘNG; số đo ghi vào NOTES. */
import http from "node:http";
import { performance } from "node:perf_hooks";
import { describe, expect, it } from "vitest";
import { LA_PUSH_TO_SHOW_BUDGET_MS } from "../../src/core/m9-types";
import { act, rig, sleep } from "./helpers";

const pct = (a: number[], p: number): number => { const s = [...a].sort((x, y) => x - y); return s[Math.min(s.length - 1, Math.floor(s.length * p))] as number; };

describe("độ trễ POST → onChange", () => {
  it("p95 rất nhỏ (ngưỡng rộng)", async () => {
    const R = await rig();
    const plugins = Array.from({ length: 30 }, (_, i) => R.plugin(`lat${i}`));
    const agent = new http.Agent({ keepAlive: true, maxSockets: 1 }); // một kết nối giữ sống, như CLI/plugin thường dùng
    let tChange = 0;
    R.service.onChange(() => { tChange = performance.now(); });
    const send = (token: string, id: string): Promise<number> => new Promise((resolve, reject) => {
      const body = Buffer.from(JSON.stringify(act({ id })));
      const t0 = performance.now();
      const req = http.request({ host: "127.0.0.1", port: R.port, method: "POST", path: "/v1/activities", agent, headers: { host: `127.0.0.1:${R.port}`, authorization: `Bearer ${token}`, "content-type": "application/json", "content-length": String(body.length) } }, (res) => {
        res.resume();
        res.on("end", () => (res.statusCode === 200 ? resolve(tChange - t0) : reject(new Error(`HTTP ${res.statusCode}`))));
      });
      req.on("error", reject); req.end(body);
    });
    await send(plugins[0]!.token, "warm"); // khởi động nguội (JIT, socket)
    const samples: number[] = [];
    for (let round = 0; round < 3; round++) {
      await sleep(1050);
      for (const id of ["a", "b"]) for (const p of plugins) samples.push(await send(p.token, id));
    }
    const internal = R.service.stats();
    agent.destroy();
    await R.close();
    const out = { n: samples.length, p50: +pct(samples, 0.5).toFixed(2), p95: +pct(samples, 0.95).toFixed(2), max: +Math.max(...samples).toFixed(2), serverInternalMaxMs: internal.maxLatencyMs === undefined ? null : +internal.maxLatencyMs.toFixed(3) };
    console.log(`[latency] POST→onChange (ms): ${JSON.stringify(out)}`);
    expect(samples.every((x) => x >= 0)).toBe(true);
    expect(out.p95).toBeLessThan(LA_PUSH_TO_SHOW_BUDGET_MS / 4);
    expect(out.max).toBeLessThan(LA_PUSH_TO_SHOW_BUDGET_MS);
  }, 30_000);
});
