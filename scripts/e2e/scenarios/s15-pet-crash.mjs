// E2E 15: app chết đột ngột lúc đang dùng thú cưng làm con trỏ thì con trỏ gốc của Windows vẫn trở lại, không cần mở lại app.
import { arrowHash, restoreCursors } from "../lib/cursor.mjs";
import { startScenario, sleep } from "../lib/app.mjs";

const S = await startScenario("s15-pet-crash", { timeoutMs: 90_000 });
await S.run(async () => {
  if (process.platform !== "win32") return S.skip("chỉ Windows");
  const before = arrowHash();
  try {
    await S.start({ config: { motion: "full", features: { symbi: { pet: true, hideCursor: true, sound: "off" } } } });
    let now = before; for (let i = 0; i < 20 && now === before; i++) { await sleep(500); now = arrowHash(); }
    S.ok("đang dùng thú cưng làm con trỏ: mũi tên đã được thay", before !== "" && now !== before, `${before} → ${now}`);
    S.app.child.kill("SIGKILL"); // chỉ tiến trình chính, như khi app sập hoặc bị tắt trong Task Manager
    for (let i = 0; i < 16 && (now !== before || !S.app.exited()); i++) { await sleep(400); now = arrowHash(); }
    S.ok("app bị giết: con trỏ cũ tự trở lại", S.app.exited() && now === before, `${now}`);
  } finally { if (arrowHash() !== before) restoreCursors(); }
});
