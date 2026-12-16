// Thư viện kiểm tra quyền sở hữu file (Phase 0). Dữ liệu nằm trong OWNERSHIP.md (khối ```files```).
// Không phụ thuộc thư viện ngoài; dùng bởi scripts/check-ownership.mjs và tests/rails/ownership.test.ts.

/** Chuyển mẫu glob (**, *, ?, {a,b}) thành RegExp khớp TOÀN BỘ đường dẫn dạng "/". */
export function globToRegExp(glob) {
  let re = "";
  for (let i = 0; i < glob.length; i++) {
    const c = glob[i];
    if (c === "*") {
      if (glob[i + 1] === "*") {
        // "**/" = không hoặc nhiều thư mục; "**" ở cuối = mọi thứ còn lại.
        if (glob[i + 2] === "/") { re += "(?:.*/)?"; i += 2; } else { re += ".*"; i += 1; }
      } else re += "[^/]*";
    } else if (c === "?") re += "[^/]";
    else if (c === "{") {
      const end = glob.indexOf("}", i);
      if (end < 0) throw new Error(`Thiếu "}" trong mẫu: ${glob}`);
      re += "(?:" + glob.slice(i + 1, end).split(",").map((s) => s.replace(/[.+^$()|[\]\\]/g, "\\$&")).join("|") + ")";
      i = end;
    } else re += c.replace(/[.+^$()|[\]\\]/g, "\\$&");
  }
  return new RegExp("^" + re + "$");
}

/**
 * Đọc OWNERSHIP.md. Mỗi agent: tiêu đề "## <Chữ> · <slug>", dòng "- Nhánh: `feat/<slug>`", dòng "- IPC: `a:*`, `b:*`"
 * (hoặc "- IPC: không"), và một khối ```files``` (mỗi dòng một mẫu; hậu tố " (new)" = chỉ được thêm file mới).
 * Khối ```files``` dưới tiêu đề "## Chung" áp cho mọi agent, "{slug}" được thay bằng slug của agent.
 */
export function parseOwnership(md) {
  const agents = [];
  let common = [];
  const sections = md.split(/^## /m).slice(1);
  for (const sec of sections) {
    const title = sec.split("\n", 1)[0].trim();
    const block = sec.match(/```files\r?\n([\s\S]*?)```/);
    const patterns = (block ? block[1] : "").split(/\r?\n/).map((l) => l.trim()).filter((l) => l && !l.startsWith("#")).map((l) => {
      const newOnly = /\s\(new\)$/.test(l);
      return { glob: l.replace(/\s\(new\)$/, ""), newOnly };
    });
    if (/^Chung\b/.test(title)) { common = patterns; continue; }
    const h = title.match(/^([A-Z]) · ([a-z0-9-]+)/);
    if (!h) continue;
    const branch = (sec.match(/^- Nhánh: `([^`]+)`/m) || [])[1] || "";
    const ipcLine = (sec.match(/^- IPC: (.*)$/m) || [])[1] || "";
    const ipc = [...ipcLine.matchAll(/`([a-z-]+):\*`/g)].map((m) => m[1]);
    agents.push({ letter: h[1], slug: h[2], branch, ipc, patterns });
  }
  for (const a of agents) a.patterns.push(...common.map((p) => ({ ...p, glob: p.glob.replaceAll("{slug}", a.slug) })));
  return agents;
}

/** Chữ cái (D), slug (calendar), nhánh (feat/calendar) hoặc nhánh phụ (feat/calendar-v2, feat/calendar/x). */
export function findAgent(agents, name) {
  const n = String(name || "").trim();
  const exact = agents.find((a) => a.letter === n.toUpperCase() || a.slug === n || a.branch === n);
  if (exact) return exact;
  // Nhánh dài nhất khớp tiền tố (tránh "feat/calendar" ăn nhầm "feat/calendarx").
  return agents.filter((a) => a.branch && (n.startsWith(a.branch + "-") || n.startsWith(a.branch + "/"))).sort((x, y) => y.branch.length - x.branch.length)[0];
}

/** changes: [{ status: "A"|"M"|"D"|…, path }]. Trả về { ok, violations: [{status, path, reason}] }. */
export function checkChanges(agent, changes) {
  const pats = agent.patterns.map((p) => ({ ...p, re: globToRegExp(p.glob) }));
  const violations = [];
  for (const c of changes) {
    const path = c.path.replace(/\\/g, "/");
    const hits = pats.filter((p) => p.re.test(path));
    if (!hits.length) violations.push({ status: c.status, path, reason: "ngoài danh sách sở hữu" });
    else if (c.status !== "A" && hits.every((p) => p.newOnly)) violations.push({ status: c.status, path, reason: "chỉ được THÊM file mới ở đây, không sửa/xóa file có sẵn" });
  }
  return { ok: violations.length === 0, violations };
}
