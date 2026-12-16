import { describe, expect, it } from "vitest";
import { redact } from "../../src/core/redact";

// Các giá trị dưới đây là chuỗi giả, đúng hình dạng, không phải khóa thật.
const SECRETS: Array<[string, string, string]> = [
  ["Anthropic", "key sk-ant-api03-AbCdEfGhIjKlMnOpQrSt_uv", "AbCdEfGhIjKlMnOp"],
  ["OpenAI project", "sk-proj-AbCdEfGhIjKlMnOpQrSt", "AbCdEfGhIjKlMnOp"],
  ["Stripe live", "stripe sk_live_51HxAbCdEfGhIjKlMnOp", "51HxAbCdEfGhIjKlMnOp"],
  ["Stripe restricted", "rk_test_51HxAbCdEfGhIjKlMnOp", "51HxAbCdEfGhIjKlMnOp"],
  ["GitHub classic", "ghp_AbCdEfGhIjKlMnOpQrStUvWxYz0123456789", "AbCdEfGhIjKlMnOpQrSt"],
  ["GitHub fine-grained", "github_pat_11ABCDEFG0123456789_abcdefghijklmnop", "abcdefghijklmnop"],
  ["GitLab", "glpat-AbCdEfGhIjKlMnOpQrSt", "AbCdEfGhIjKlMnOpQrSt"],
  ["Slack", "xoxb-1234567890-abcdefghij", "abcdefghij"],
  ["AWS access key", "AKIAIOSFODNN7EXAMPLE", "IOSFODNN7EXAMPLE"],
  ["AWS STS key", "ASIAIOSFODNN7EXAMPLE", "IOSFODNN7EXAMPLE"],
  ["AWS secret env", "AWS_SECRET_ACCESS_KEY=wJalrXUtnFEMI/K7MDENG/bPxRfiCYEXAMPLEKEY", "wJalrXUtnFEMI"],
  ["Google API", "AIzaSyA1b2C3d4E5f6G7h8I9j0KlMnOpQrStUvW", "SyA1b2C3d4E5f6G7h8I9"],
  ["npm", "npm_AbCdEfGhIjKlMnOpQrStUvWxYz0123456789", "AbCdEfGhIjKlMnOpQrSt"],
  ["Hugging Face", "hf_AbCdEfGhIjKlMnOpQrStUvWxYz012345", "AbCdEfGhIjKlMnOpQrSt"],
  ["JWT", "eyJhbGciOiJIUzI1NiJ9.eyJzdWIiOiIxMjM0NTY3ODkwIn0.dozjgNryP4J3jVmNHl0w5N_XgL0n3I9PlFUP0THsR8U", "dozjgNryP4J3jVmNHl0w5N"],
  ["Bearer", "Authorization: Bearer abcdef0123456789", "abcdef0123456789"],
  ["Basic", "Authorization: Basic dXNlcjpwYXNzd29yZA==", "dXNlcjpwYXNzd29yZA"],
  ["JSON apiKey", '{"apiKey":"abc123secretvalue"}', "abc123secretvalue"],
  ["JSON password nháy đơn", "{'password': 'hunter2hunter2'}", "hunter2hunter2"],
  ["--token", "gh auth login --token abc123secretvalue", "abc123secretvalue"],
  ["postgres", "postgres://admin:S3cr3t@db.local:5432/app", "S3cr3t"],
  ["mật khẩu có /", "postgresql://u:pa/ss@db/app", "pa/ss"],
  ["mongodb+srv", "mongodb+srv://u:Pw0rd@cluster0.x.net/db", "Pw0rd"],
  ["ADO.NET", "Server=x;Database=y;User Id=sa;Password=Pw0rd!;", "Pw0rd!"],
  ["Azure AccountKey", "DefaultEndpointsProtocol=https;AccountName=a;AccountKey=QUJDREVGR0hJSktMTU5PUA==;", "QUJDREVGR0hJSktMTU5PUA"],
  ["khóa riêng PEM", "-----BEGIN RSA PRIVATE KEY-----\nMIIEowIBAAKCAQEA7\n-----END RSA PRIVATE KEY-----", "MIIEowIBAAKCAQEA7"],
];

describe("redact: che mọi dạng bí mật", () => {
  it.each(SECRETS)("%s", (_name, input, secret) => {
    expect(redact(input)).not.toContain(secret);
  });
});

describe("redact: không phá văn bản thường", () => {
  it.each([
    "npm test",
    "git push origin main",
    "https://example.com/path?q=1",
    "C:\\Users\\me\\project\\src\\auth.ts",
    "Sửa lỗi đăng nhập trong auth.ts",
  ])("%s", (s) => {
    expect(redact(s)).toBe(s);
  });
});
