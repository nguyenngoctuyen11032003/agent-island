/** Phân tích nội dung tệp `.git/HEAD` → tên nhánh ("main"), hoặc "@abc1234" khi detached; không hiểu được thì undefined. Thuần. */
const BRANCH = /^ref:\s*refs\/heads\/([^\s]{1,200})$/;
const SHA = /^([0-9a-f]{40}|[0-9a-f]{64})$/i;
export function parseGitHead(text: string): string | undefined {
  const line = (text.split(/\r?\n/, 1)[0] ?? "").trim();
  const m = BRANCH.exec(line);
  if (m) return /[\u0000-\u001f<>"|?*]/.test(m[1]!) ? undefined : m[1];
  return SHA.test(line) ? `@${line.slice(0, 7)}` : undefined;
}
