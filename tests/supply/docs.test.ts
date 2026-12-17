import { describe, expect, it } from "vitest";
import { read } from "./helpers";

const codeSigning = read("CODE_SIGNING_POLICY.md");
const readme = read("README.md");
const attribution = /Free code signing provided by \[SignPath\.io\]\([^)]*\), certificate by \[SignPath Foundation\]\([^)]*\)\./;

/** Bỏ mọi khối <!-- … --> để biết dòng ghi công có đang HIỂN THỊ hay không. */
const visible = (md: string) => md.replace(/<!--[\s\S]*?-->/g, "");

describe("ghi công SignPath chỉ là khối chú thích cho tới khi được duyệt", () => {
  it("CODE_SIGNING_POLICY.md: dòng ghi công có trong chú thích nhưng KHÔNG hiển thị", () => {
    expect(codeSigning).toMatch(attribution);
    expect(visible(codeSigning)).not.toMatch(/Free code signing provided by/);
    expect(codeSigning).toMatch(/THÊM SAU KHI ĐƯỢC DUYỆT/);
  });
  it("README.md: tương tự, và không khẳng định đã ký", () => {
    expect(readme).toMatch(attribution);
    expect(visible(readme)).not.toMatch(/Free code signing provided by/);
    expect(readme).toMatch(/THÊM SAU KHI ĐƯỢC SIGNPATH FOUNDATION DUYỆT/);
    expect(visible(readme)).toMatch(/chưa ký số/);
  });
  it("tài liệu nói rõ trạng thái CHƯA ký / chưa nộp đơn", () => {
    expect(codeSigning).toMatch(/Trạng thái: CHƯA ký/);
    expect(read("docs/signpath-application.md")).toMatch(/Chưa nộp đơn/);
  });
});

describe("CODE_SIGNING_POLICY.md", () => {
  it("có vai trò Authors/Reviewers/Approvers với chỗ trống <tên> cho chủ dự án", () => {
    for (const r of ["Tác giả (Authors)", "Người duyệt (Reviewers)", "Người phê duyệt ký (Approvers)"]) expect(codeSigning).toContain(r);
    expect(codeSigning.match(/<tên>/g)?.length).toBeGreaterThanOrEqual(3);
  });
  it("có chính sách riêng tư, MFA, giấy phép OSI và phạm vi chỉ trình cài build bởi workflow", () => {
    expect(codeSigning).toMatch(/Chính sách riêng tư/);
    expect(codeSigning).toMatch(/không gửi telemetry/);
    expect(codeSigning).toMatch(/MFA/);
    expect(codeSigning).toMatch(/GPL-3\.0-or-later/);
    expect(codeSigning).toMatch(/release\.yml/);
  });
  it("không chứa tên/email thật nào ngoài chỗ trống (chủ dự án điền)", () => {
    expect(codeSigning).not.toMatch(/[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[a-z]{2,}/);
  });
});

describe("docs/signpath-application.md", () => {
  const app = read("docs/signpath-application.md");
  it("nêu các điều kiện chính của SignPath Foundation và nguồn", () => {
    for (const k of ["OSI", "MFA", "Authors", "Reviewers", "Approvers", "Code signing policy", "ghi công", "https://signpath.org/terms"]) expect(app.toLowerCase()).toContain(k.toLowerCase());
  });
  it("liệt kê đúng tên secret/variable mà release.yml dùng, không có giá trị thật", () => {
    const release = read(".github/workflows/release.yml");
    for (const n of ["SIGNPATH_API_TOKEN", "SIGNPATH_ORGANIZATION_ID", "SIGNPATH_PROJECT_SLUG", "SIGNPATH_SIGNING_POLICY_SLUG"]) {
      expect(app).toContain(n);
      expect(release).toContain(n);
    }
    expect(app).not.toMatch(/[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}/);
  });
  it("nói thật rằng bước ký chưa chạy thật và chỉ ký trình cài", () => {
    expect(app).toMatch(/chưa từng chạy thật/);
    expect(app).toMatch(/không\*\* được ký riêng/);
  });
});

describe("SECURITY.md", () => {
  const sec = read("SECURITY.md");
  it("có cách báo riêng tư, thời hạn phản hồi và phạm vi", () => {
    expect(sec).toMatch(/Private Vulnerability Reporting/);
    expect(sec).toMatch(/đừng mở issue công khai/i);
    expect(sec).toMatch(/\*\*7 ngày\*\*/);
    expect(sec).toMatch(/\*\*14 ngày\*\*/);
    expect(sec).toMatch(/Trong phạm vi/);
    expect(sec).toMatch(/Ngoài phạm vi/);
  });
  it("không hứa quá sức: nói rõ là cố gắng hết sức, không có bug bounty", () => {
    expect(sec).toMatch(/cố gắng hết sức/);
    expect(sec).toMatch(/không có chương trình thưởng/);
    expect(sec).not.toMatch(/24 giờ|24h|ngay lập tức|bảo mật tuyệt đối/i);
  });
});

describe("hướng dẫn người dùng cuối trong docs/releases/PROCESS.md", () => {
  const p = read("docs/releases/PROCESS.md");
  it("SmartScreen: Thông tin thêm → Vẫn chạy, chỉ sau khi so SHA-256", () => {
    expect(p).toMatch(/Thông tin thêm/);
    expect(p).toMatch(/Vẫn chạy/);
    expect(p).toMatch(/sau khi bạn đã so SHA-256/);
  });
  it("cách tự kiểm SHA-256 (Get-FileHash, SHA256SUMS) và chữ ký Ed25519 (release-check --manifest)", () => {
    expect(p).toMatch(/Get-FileHash/);
    expect(p).toMatch(/sha256sum -c SHA256SUMS/);
    expect(p).toMatch(/Ed25519/);
    expect(p).toMatch(/release-check\.mjs --manifest latest\.json/);
  });
});
