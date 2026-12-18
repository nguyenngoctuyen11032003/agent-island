// Kiểm "hợp đồng" của .github/workflows/ci.yml cho cổng chất lượng M11 (đọc văn bản, không cần máy chủ CI).
import { existsSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { jobText } from "../../supply/helpers";

const ROOT = join(__dirname, "..", "..", "..");
const read = (rel: string) => readFileSync(join(ROOT, rel), "utf8");
const ci = read(".github/workflows/ci.yml");
const pkg = JSON.parse(read("package.json")) as { scripts: Record<string, string> };

/** Các action đã dùng trước M11 (ghim SHA). Thêm action bên thứ ba mới phải là quyết định có chủ đích, không lọt qua đây. */
const ALLOWED_ACTIONS = ["actions/checkout", "actions/setup-node", "actions/upload-artifact"];

describe("ci.yml: cổng chất lượng M11", () => {
  const quality = jobText(ci, "quality");
  const gates = jobText(ci, "gates");

  it("quality: typecheck → test:win → build trên Windows, ma trận Node 22/24", () => {
    expect(quality).toMatch(/runs-on:\s*windows-latest/);
    const a = quality.indexOf("npm run typecheck"), b = quality.indexOf("npm run test:win"), c = quality.indexOf("npm run build");
    expect(a).toBeGreaterThan(0);
    expect(b).toBeGreaterThan(a);
    expect(c).toBeGreaterThan(b);
    expect(quality).toMatch(/node:\s*\["22",\s*"24"\]/);
  });

  it("gates: gate:core (bảng chốt, và --diff trên PR) + scan:secrets, chạy Linux, không cần npm ci", () => {
    expect(gates).toMatch(/runs-on:\s*ubuntu-latest/);
    expect(gates).toMatch(/npm run gate:core/);
    expect(gates).toMatch(/core-test-gate\.mjs --diff "origin\/\$BASE_REF"/);
    expect(gates).toMatch(/npm run scan:secrets/);
    expect(gates).not.toMatch(/npm ci/);
    expect(gates).toMatch(/fetch-depth:\s*0/); // cần lịch sử để so với nhánh gốc
  });

  it("mô tả PR (miễn trừ cổng core) đi qua biến môi trường, không nội suy vào lệnh shell", () => {
    expect(gates).toMatch(/CORE_GATE_WAIVER:\s*\$\{\{ github\.event\.pull_request\.body \}\}/);
    for (const line of gates.split("\n")) if (/^\s*run:/.test(line)) expect(line).not.toMatch(/\$\{\{\s*github\.event\./);
    // mọi `run:` nhiều dòng cũng không nội suy sự kiện
    expect(gates.replace(/^\s*CORE_GATE_WAIVER:.*$/m, "")).not.toMatch(/\$\{\{\s*github\.event\./);
  });

  it("ci-ok gom quality + gates + supply thành một check, chạy cả khi job khác đỏ", () => {
    const ok = jobText(ci, "ci-ok");
    expect(ok).toMatch(/needs:\s*\[quality,\s*gates,\s*supply\]/);
    expect(ok).toMatch(/if:\s*\$\{\{ always\(\) \}\}/);
    expect(ok).toMatch(/result!=="success"/);
  });

  it("chỉ dùng action đã có (ghim SHA), không thêm action bên thứ ba mới", () => {
    const used = [...ci.matchAll(/^\s*-?\s*uses:\s*([^@\s]+)@/gm)].map((m) => m[1]!);
    expect(used.length).toBeGreaterThan(0);
    for (const u of used) expect(ALLOWED_ACTIONS, `action lạ trong ci.yml: ${u}`).toContain(u);
  });

  it("SHA đã ghim giữ nguyên như release.yml (cùng phiên bản action ở mọi workflow)", () => {
    const release = read(".github/workflows/release.yml");
    for (const a of ALLOWED_ACTIONS.slice(0, 2)) {
      const re = new RegExp(`${a}@([0-9a-f]{40})`);
      expect(re.exec(ci)?.[1], a).toBe(re.exec(release)?.[1]);
    }
  });

  it("không có cổng 'đỏ giả': không có bước e2e/perf nào chạy trong CI khi chưa có runner ổn định (và có ghi lý do)", () => {
    expect(ci).not.toMatch(/^\s*(?:- )?run:.*npm run (?:e2e|perf:check|soak|perf)\b/m);
    expect(ci).toMatch(/Vì sao KHÔNG có job E2E\/perf/);
  });

  it("mỗi script CI gọi đều được khai báo trong package.json và có tệp tương ứng", () => {
    const need: Record<string, string> = { "test:win": "scripts/test-win.mjs", "gate:core": "scripts/core-test-gate.mjs", "scan:secrets": "scripts/secret-scan.mjs" };
    for (const [name, file] of Object.entries(need)) {
      expect(pkg.scripts[name], name).toContain(file.replace("scripts/", ""));
      expect(existsSync(join(ROOT, file)), file).toBe(true);
    }
    expect(pkg.scripts.qa).toMatch(/typecheck.*test:win.*gate:core.*scan:secrets/);
  });
});

describe("mẫu PR + CONTRIBUTING", () => {
  const tpl = read(".github/pull_request_template.md");
  const contrib = read("CONTRIBUTING.md");
  it("mẫu PR nhắc: test tái hiện lỗi, PR sửa core kèm test, dòng miễn trừ đúng cú pháp của cổng", () => {
    expect(tpl).toMatch(/tái hiện/i);
    expect(tpl).toMatch(/src\/core/);
    expect(tpl).toMatch(/Miễn test core:/);
    expect(tpl).toMatch(/npm run qa/);
  });
  it("CONTRIBUTING nêu quy tắc sửa lỗi + cách chạy test:win / qa / e2e", () => {
    for (const s of ["npm run test:win", "npm run qa", "npm run e2e", "npm run gate:core", "npm run scan:secrets"]) expect(contrib, s).toContain(s);
    expect(contrib).toMatch(/tái hiện lỗi TRƯỚC/);
    expect(contrib).toMatch(/\*\*đỏ\*\*/);
    expect(contrib).toMatch(/Miễn test core:/);
    expect(contrib).toMatch(/core-test-baseline\.json/);
  });
});
