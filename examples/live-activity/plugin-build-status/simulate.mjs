// Gửi tiến độ build giả (Node >= 22). Token từ ISLAND_TOKEN, cổng từ ISLAND_PORT (mặc định 47841), host cố định 127.0.0.1.
const token = process.env.ISLAND_TOKEN;
if (!token) {
  console.error("Hãy đặt ISLAND_TOKEN (token plugin, KHÔNG ghi vào repo)");
  process.exit(1);
}
const port = process.env.ISLAND_PORT ?? "47841";
const steps = Math.max(1, Number(process.env.ISLAND_STEPS ?? "10"));
const stepMs = Math.max(0, Number(process.env.ISLAND_STEP_MS ?? "1000"));
const url = `http://127.0.0.1:${port}/v1/activities`;
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

async function push(activity) {
  for (let attempt = 0; attempt < 3; attempt++) {
    const res = await fetch(url, {
      method: "POST",
      headers: { Authorization: `Bearer ${token}`, "Content-Type": "application/json; charset=utf-8" },
      body: JSON.stringify(activity),
      signal: AbortSignal.timeout(5000),
    });
    if (res.status === 429) {
      await sleep(Number(res.headers.get("retry-after") ?? "1") * 1000);
      continue;
    }
    if (!res.ok) throw new Error(`HTTP ${res.status}`);
    return;
  }
  throw new Error("bị giới hạn tần suất (429) nhiều lần");
}

try {
  for (let i = 1; i <= steps; i++) {
    await push({
      id: "build-status-demo",
      kind: "progress",
      title: "Build mẫu",
      subtitle: `bước ${i}/${steps}`,
      progress: i / steps,
      expiresIn: 60,
    });
    console.log(`bước ${i}/${steps}`);
    if (i < steps) await sleep(stepMs);
  }
  await push({ id: "build-status-demo", kind: "status", title: "Build xong", tone: "done", expiresIn: 20 });
  console.log("xong");
} catch (e) {
  console.error("Lỗi:", e instanceof Error ? e.message : "không rõ");
  process.exit(1);
}
