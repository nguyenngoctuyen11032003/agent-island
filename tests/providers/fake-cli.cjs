// CLI giả cho test: phát lại một fixture (mỗi dòng cách FAKE_DELAY ms), ghi lại tham số + stdin, tuỳ chọn treo hoặc thoát mã lỗi.
const fs = require("fs");
const lines = process.env.FAKE_FIXTURE ? fs.readFileSync(process.env.FAKE_FIXTURE, "utf8").split(/\r?\n/).filter(Boolean) : [];
const delay = Number(process.env.FAKE_DELAY || 0);
let stdin = "";
process.stdin.setEncoding("utf8");
process.stdin.on("data", (d) => { stdin += d; });
process.stdin.on("end", () => {
  if (process.env.FAKE_RECORD) fs.writeFileSync(process.env.FAKE_RECORD, JSON.stringify({ args: process.argv.slice(2), stdin, internal: process.env.AGENT_ISLAND_INTERNAL }));
  let i = 0;
  const next = () => {
    if (i < lines.length) { process.stdout.write(lines[i++] + "\n"); return setTimeout(next, delay); }
    if (process.env.FAKE_HANG) return setInterval(() => {}, 1000);
    process.exit(Number(process.env.FAKE_EXIT || 0));
  };
  next();
});
