import { createHmac } from "node:crypto";
import { describe, expect, it } from "vitest";
import { githubSignature, safeEqual, verifyGithubSignature, verifyGitlabToken } from "../../src/main/la-int/ci/verify";

const SECRET = "s3cret-for-tests";
const BODY = '{"action":"completed"}';
const sig = (s: string, b: string) => "sha256=" + createHmac("sha256", s).update(b).digest("hex");

describe("HMAC GitHub", () => {
  it("khớp với tính độc lập bằng node:crypto", () => {
    expect(githubSignature(SECRET, BODY)).toBe(sig(SECRET, BODY));
    // Vectơ cố định (RFC 4231 không có sha256= nên tính sẵn bằng công cụ khác): thân rỗng, khóa "key".
    expect(githubSignature("key", "")).toBe("sha256=5d5d139563c95b5967b9bd9a8c9b233a9dedb45072794cd232dc1b74832607d0");
  });
  it("đúng → true; sai thân/sai khóa/viết hoa hex vẫn đúng", () => {
    expect(verifyGithubSignature(SECRET, BODY, sig(SECRET, BODY))).toBe(true);
    expect(verifyGithubSignature(SECRET, BODY, sig(SECRET, BODY).toUpperCase().replace("SHA256=", "sha256="))).toBe(true);
    expect(verifyGithubSignature(SECRET, BODY + " ", sig(SECRET, BODY))).toBe(false);
    expect(verifyGithubSignature("khac", BODY, sig(SECRET, BODY))).toBe(false);
  });
  it("thiếu/rỗng/khác độ dài/sai định dạng → false và KHÔNG ném", () => {
    const bads: Array<string | undefined> = [undefined, "", "sha256=", "sha256=abc", "sha1=" + "a".repeat(40), "a".repeat(71), "sha256=" + "0".repeat(64), "sha256=" + "z".repeat(5000), "\u0000\u0001", "sha256=" + "é".repeat(64)];
    for (const h of bads) expect(() => verifyGithubSignature(SECRET, BODY, h)).not.toThrow();
    for (const h of bads) expect(verifyGithubSignature(SECRET, BODY, h)).toBe(false);
    expect(verifyGithubSignature("", BODY, sig("", BODY))).toBe(false); // bí mật rỗng không bao giờ hợp lệ
    expect(verifyGithubSignature(SECRET, BODY, 123 as unknown as string)).toBe(false);
  });
});

describe("token GitLab và safeEqual", () => {
  it("so sánh token", () => {
    expect(verifyGitlabToken("tok-123", "tok-123")).toBe(true);
    expect(verifyGitlabToken("tok-123", "  tok-123 ")).toBe(true);
    expect(verifyGitlabToken("tok-123", "tok-124")).toBe(false);
    expect(verifyGitlabToken("tok-123", "tok-12")).toBe(false);
    expect(verifyGitlabToken("tok-123", undefined)).toBe(false);
    expect(verifyGitlabToken("", "")).toBe(false);
    expect(verifyGitlabToken("", undefined)).toBe(false);
  });
  it("safeEqual không ném với độ dài/ký tự bất kỳ", () => {
    for (const [a, b] of [["", ""], ["a", ""], ["", "a"], ["a".repeat(100000), "a"], ["\ud800", "x"], ["é", "e\u0301"]] as const) expect(() => safeEqual(a, b)).not.toThrow();
    expect(safeEqual("abc", "abc")).toBe(true);
    expect(safeEqual("abc", "abd")).toBe(false);
  });
});
