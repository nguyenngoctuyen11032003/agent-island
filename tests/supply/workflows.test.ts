import { readdirSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { ROOT, jobText, read } from "./helpers";

const ci = read(".github/workflows/ci.yml");
const release = read(".github/workflows/release.yml");
const workflows: Record<string, string> = Object.fromEntries(readdirSync(join(ROOT, ".github", "workflows")).filter((f) => /\.ya?ml$/.test(f)).map((f) => [f, read(`.github/workflows/${f}`)]));

// Tên đầu vào theo action.yml của signpath/github-action-submit-signing-request ở commit f6fab669… (v3.3), đọc ngày 2026-12-18.
const SIGNPATH_INPUTS = ["connector-url", "api-token", "organization-id", "project-slug", "signing-policy-slug", "artifact-configuration-slug", "github-artifact-id", "github-token", "parameters", "wait-for-completion-timeout-in-seconds", "service-unavailable-timeout-in-seconds", "download-signed-artifact-timeout-in-seconds", "wait-for-completion", "output-artifact-directory", "skip-decompress"];

describe("mọi workflow", () => {
  it("mọi `uses:` bên ngoài đều ghim theo SHA 40 ký tự (kèm tag ở comment)", () => {
    for (const [name, text] of Object.entries(workflows)) {
      for (const m of text.matchAll(/^\s*-?\s*uses:\s*(\S+)(.*)$/gm)) {
        const ref = m[1]!;
        if (ref.startsWith("./")) continue;
        expect(ref, `${name}: ${ref}`).toMatch(/@[0-9a-f]{40}$/);
        expect(m[2], `${name}: thiếu comment tag cho ${ref}`).toMatch(/#\s*v\d+/);
      }
    }
  });
  it("khai báo permissions ở cấp workflow, không có `write-all`", () => {
    for (const [name, text] of Object.entries(workflows)) {
      expect(text, name).toMatch(/^permissions:/m);
      expect(text, name).not.toMatch(/write-all/);
    }
  });
  it("không dùng pull_request_target (chạy mã PR với secret)", () => {
    for (const [name, text] of Object.entries(workflows)) expect(text, name).not.toMatch(/pull_request_target/);
  });
  it("không có chuỗi giống bí mật", () => {
    const patterns: [string, RegExp][] = [
      ["PEM", /-----BEGIN [A-Z ]*PRIVATE KEY-----/],
      ["GitHub token", /\bgh[pousr]_[A-Za-z0-9]{30,}/],
      ["AWS key", /\bAKIA[0-9A-Z]{16}\b/],
      ["khóa sk-", /\bsk-[A-Za-z0-9_-]{20,}/],
      ["Slack", /\bxox[abprs]-[A-Za-z0-9-]{10,}/],
      ["JWT", /\beyJ[A-Za-z0-9_-]{10,}\.[A-Za-z0-9_-]{10,}\./],
      ["Authorization cứng", /Authorization:\s*(Bearer|token)\s+[A-Za-z0-9]/i],
      ["UUID cứng của SignPath", /organization-id:\s*["']?[0-9a-f]{8}-[0-9a-f]{4}-/i],
    ];
    for (const [name, text] of Object.entries(workflows)) for (const [label, re] of patterns) expect(text, `${name}: ${label}`).not.toMatch(re);
  });
  it("mọi secrets.* / vars.* tham chiếu bằng biểu thức, không có giá trị thật", () => {
    for (const [name, text] of Object.entries(workflows)) {
      for (const m of text.matchAll(/^\s*(api-token|organization-id|project-slug|signing-policy-slug|CSC_LINK|CSC_KEY_PASSWORD|UPDATE_SIGNING_KEY):\s*(.+)$/gm)) {
        expect(m[2], `${name}: ${m[1]}`).toMatch(/^\$\{\{ (secrets|vars)\.[A-Z_]+/);
      }
    }
  });
  it("actions/checkout không giữ thông tin xác thực trong .git", () => {
    for (const [name, text] of Object.entries(workflows)) {
      const uses = [...text.matchAll(/actions\/checkout@/g)].length;
      const off = [...text.matchAll(/persist-credentials:\s*false/g)].length;
      expect(off, name).toBe(uses);
    }
  });
});

describe("ci.yml", () => {
  const supply = jobText(ci, "supply");
  it("còn job quality cũ (typecheck, test, build); test chạy qua test:win (chữ ổ đĩa viết hoa)", () => {
    const q = jobText(ci, "quality");
    for (const s of ["npm run typecheck", "npm run test:win", "npm run build"]) expect(q).toContain(s);
    expect(q).not.toMatch(/^\s*- run: npm test\s*$/m);
  });
  it("job supply có npm audit, kiểm giấy phép và SBOM CycloneDX lưu artifact", () => {
    expect(supply).toMatch(/audit-gate\.mjs --omit dev --level high/);
    expect(supply).toMatch(/check-licenses\.mjs/);
    expect(supply).toMatch(/sbom\.mjs --out/);
    expect(supply).toMatch(/actions\/upload-artifact@/);
    expect(supply).toMatch(/\.cdx\.json/);
  });
  it("audit làm đỏ khi có lỗ hổng nhưng lỗi hạ tầng không làm đỏ: Electron có bước audit riêng là cổng chặn (đã nâng 45)", () => {
    expect(supply).toMatch(/--only electron --level high(?! --report)/);
    expect(supply).not.toMatch(/continue-on-error:\s*true[\s\S]{0,40}audit-gate\.mjs --omit/);
  });
  it("quyền tối thiểu: chỉ contents: read", () => {
    const top = ci.slice(0, ci.indexOf("\njobs:"));
    expect(top).toMatch(/permissions:\s*\n\s+contents:\s*read\s*\n/);
    expect(ci).not.toMatch(/contents:\s*write/);
  });
});

describe("release.yml", () => {
  it("có SBOM, SHA256SUMS và đính kèm vào Release", () => {
    expect(release).toMatch(/scripts\/sbom\.mjs/);
    expect(release).toMatch(/sha256sum[\s\S]*SHA256SUMS/);
    const create = release.slice(release.indexOf("gh release create"));
    expect(create).toMatch(/release\/SHA256SUMS/);
    expect(create).toMatch(/sbom\.cdx\.json/);
    expect(create).toMatch(/latest\.json/);
  });
  it("chạy audit và kiểm giấy phép trước khi build", () => {
    const a = release.indexOf("audit-gate.mjs");
    const l = release.indexOf("check-licenses.mjs");
    const b = release.indexOf("electron-builder --win nsis");
    expect(a).toBeGreaterThan(0);
    expect(l).toBeGreaterThan(0);
    expect(Math.max(a, l)).toBeLessThan(b);
  });
  it("quyền: workflow mặc định không có quyền; job xin đúng contents: write + actions: read", () => {
    expect(release).toMatch(/^permissions: \{\}/m);
    const job = jobText(release, "windows");
    expect(job).toMatch(/permissions:\s*\n\s+contents:\s*write\s*\n\s+actions:\s*read/);
  });

  describe("bước SignPath có điều kiện", () => {
    const upload = /- name: Tải trình cài chưa ký[\s\S]*?(?=\n      - name:)/.exec(release)?.[0] ?? "";
    const sign = /- name: Ký trình cài qua SignPath[\s\S]*?(?=\n      - name:)/.exec(release)?.[0] ?? "";
    const swap = /- name: Thay trình cài bằng bản đã ký[\s\S]*?(?=\n      # ---|\n      - name:)/.exec(release)?.[0] ?? "";
    it("dùng action chính thức, ghim SHA, đúng tên đầu vào", () => {
      expect(sign).toMatch(/uses:\s*signpath\/github-action-submit-signing-request@[0-9a-f]{40}\s+# v3/);
      const used = [...(/with:\n([\s\S]*)$/.exec(sign)?.[1] ?? "").matchAll(/^\s{10}([a-z-]+):/gm)].map((m) => m[1]!);
      expect(used.length).toBeGreaterThanOrEqual(6);
      for (const k of used) expect(SIGNPATH_INPUTS, `đầu vào lạ: ${k}`).toContain(k);
      for (const need of ["api-token", "organization-id", "project-slug", "signing-policy-slug", "github-artifact-id"]) expect(used).toContain(need);
    });
    it("cả ba bước (tải lên, ký, thay tệp) đều chỉ chạy khi SIGNPATH_ENABLED == 'true'", () => {
      for (const s of [upload, sign, swap]) {
        expect(s).not.toBe("");
        expect(s).toMatch(/if:\s*\$\{\{ env\.SIGNPATH_ENABLED == 'true' \}\}/);
      }
    });
    it("SIGNPATH_ENABLED chỉ bật khi đủ cả bốn thông tin (3 variables + 1 secret), mặc định tắt", () => {
      const line = /SIGNPATH_ENABLED:\s*(.+)/.exec(release)?.[1] ?? "";
      for (const v of ["vars.SIGNPATH_ORGANIZATION_ID", "vars.SIGNPATH_PROJECT_SLUG", "vars.SIGNPATH_SIGNING_POLICY_SLUG", "secrets.SIGNPATH_API_TOKEN"]) expect(line).toContain(v);
      expect(line.match(/&&/g)?.length).toBe(3);
      expect(release).not.toMatch(/SIGNPATH_ENABLED:\s*["']?true/);
    });
    it("không có giá trị thật nào của SignPath trong repo (chỉ tham chiếu vars/secrets)", () => {
      for (const key of ["organization-id", "project-slug", "signing-policy-slug", "api-token"]) {
        const vals = [...release.matchAll(new RegExp(`^\\s+${key}:\\s*(.+)$`, "gm"))].map((m) => m[1]!);
        expect(vals.length, key).toBeGreaterThan(0);
        for (const v of vals) expect(v, key).toMatch(/^\$\{\{ (vars|secrets)\./);
      }
    });
    it("SHA-256 và latest.json được tính SAU khi ký; ghi chú nói 'CHƯA ký' khi không ký", () => {
      expect(release.indexOf("Ký trình cài qua SignPath")).toBeLessThan(release.indexOf("make-update-manifest.mjs"));
      expect(release.indexOf("Thay trình cài bằng bản đã ký")).toBeLessThan(release.indexOf("make-update-manifest.mjs"));
      expect(release).toMatch(/CHƯA ký số/);
      expect(release).toMatch(/steps\.signpath\.outcome == 'success'/);
    });
    it("ký lỗi thì job thất bại (không continue-on-error)", () => {
      expect(sign).not.toMatch(/continue-on-error/);
    });
  });
});

describe("refresh-manifest.yml (đề xuất của sec-update)", () => {
  const w = workflows["refresh-manifest.yml"] ?? "";
  it("chạy theo lịch hằng tháng + chạy tay, quyền tối thiểu", () => {
    expect(w).toMatch(/cron:\s*"0 3 5 \* \*"/);
    expect(w).toMatch(/workflow_dispatch/);
    expect(w).toMatch(/^permissions: \{\}/m);
    expect(w).toMatch(/permissions:\s*\n\s+contents:\s*write/);
  });
  it("bỏ qua khi không có khóa ký; kiểm manifest trước khi tải lên", () => {
    expect(w).toMatch(/-z "\$UPDATE_SIGNING_KEY"[\s\S]*exit 0/);
    expect(w.indexOf("release-check.mjs --manifest")).toBeLessThan(w.indexOf("gh release upload"));
  });
  it("SHA256SUMS không chứa latest.json (bị ký lại hằng tháng)", () => {
    const line = /sha256sum "Agent-Island-Setup[^\n]*\n[^\n]*SHA256SUMS\)/.exec(release)?.[0] ?? "";
    expect(line).not.toBe("");
    expect(line).not.toMatch(/latest\.json/);
  });
});
