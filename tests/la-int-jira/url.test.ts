import { describe, expect, it } from "vitest";
import { parseJiraBaseUrl } from "../../src/core/lai-jira-url";

describe("parseJiraBaseUrl", () => {
  it("chấp nhận https và chuẩn hóa", () => {
    expect(parseJiraBaseUrl("https://team.atlassian.net")).toEqual({ ok: true, base: "https://team.atlassian.net", host: "team.atlassian.net" });
    expect(parseJiraBaseUrl("  https://team.atlassian.net/  ")).toMatchObject({ ok: true, base: "https://team.atlassian.net" });
    expect(parseJiraBaseUrl("https://host.example:8443/jira///?x=1#h")).toMatchObject({ ok: true, base: "https://host.example:8443/jira" });
  });
  it.each([
    ["http://team.atlassian.net", "not_https"],
    ["file:///C:/Windows/win.ini", "not_https"],
    ["ftp://x.com", "not_https"],
    ["javascript:alert(1)", "not_https"],
    ["https://user:pass@team.atlassian.net", "credentials"],
    ["https://user@team.atlassian.net", "credentials"],
    ["https://team.atlassian.net@evil.example", "credentials"],
    ["https://evil.example\\@team.atlassian.net", "bad_chars"],
    ["https://team.atlassian.net/\nHost: evil", "bad_chars"],
    ["https://a b.example", "bad_chars"],
    ["", "empty"],
    ["   ", "empty"],
    ["not a url", "bad_chars"],
    ["team.atlassian.net", "invalid"],
    ["https://", "invalid"],
  ])("từ chối %j", (raw, reason) => {
    const r = parseJiraBaseUrl(raw);
    expect(r.ok).toBe(false);
    if (!r.ok) expect(r.reason).toBe(reason);
  });
  it("kiểu lạ / quá dài bị từ chối", () => {
    for (const v of [null, undefined, 5, {}, []]) expect(parseJiraBaseUrl(v).ok).toBe(false);
    expect(parseJiraBaseUrl("https://a.example/" + "x".repeat(400)).ok).toBe(false);
  });
});
