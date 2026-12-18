// E2E 12 (Gói I — YouTube): "vào YouTube thì island biến mất". Mặc định island LUÔN hiện khi toàn màn hình; "ẩn khi ứng dụng khác toàn màn hình"
// chỉ là tùy chọn ở Cài đặt › Island thông minh, MẶC ĐỊNH TẮT. Config CŨ lưu avoidFullscreen:true (mặc định cũ) phải được chuyển sang tắt một lần.
// Lưu ý: không mô phỏng được cửa sổ tiền cảnh toàn màn hình thật trong môi trường cô lập → phần quyết định kiểm bằng test thuần (tests/i-yt, tests/peeks-media).
import { startScenario, sleep } from "../lib/app.mjs";

const S = await startScenario("s12-i-yt-always-visible");
await S.run(async () => {
  // Config của bản 0.1.0 cũ: ghi tường minh giá trị mặc định cũ (true), chưa có cờ migration.
  await S.start({ config: { fullscreenAvoidOff1: undefined, features: { peeks: { avoidFullscreen: true, showMs: 3000 } } } });
  await sleep(1500);
  const snap = await S.snap();
  const peeks = snap.settings?.features?.peeks ?? {};
  S.ok("migration: config cũ (avoidFullscreen:true) → tắt", peeks.avoidFullscreen === false, JSON.stringify(peeks));
  S.ok("migration giữ các giá trị khác của người dùng (showMs 3000)", peeks.showMs === 3000);
  S.ok("fullscreenIncludeMedia mặc định tắt", peeks.fullscreenIncludeMedia === false);
  const visible = await S.ev(`return { vis: document.visibilityState, w: innerWidth, h: innerHeight, pill: !!document.querySelector('.island') }`);
  S.ok("island hiện (có viên thuốc trong DOM, trang visible)", visible.vis === "visible" && visible.pill, JSON.stringify(visible));

  const st = await S.openSettings();
  S.ok("cửa sổ Cài đặt mở ở trang Island thông minh", !!st);
  if (st) {
    await sleep(1200);
    await st.body(`const b=[...document.querySelectorAll('button.nav')].find((n)=>/Island thông minh|Smart island/.test(n.textContent)); b&&b.click(); return !!b`);
    await sleep(1200);
    const sw = () => st.body(`
      const rows = [...document.querySelectorAll('.smt-settings button[role=switch]')];
      const by = (re) => rows.find((b) => re.test(b.getAttribute('aria-label') || b.textContent));
      const a = by(/Ẩn island khi ứng dụng khác toàn màn hình|Hide the island when another app/), m = by(/Cả trình duyệt|Browsers and video/);
      const x = document.querySelector('.smt-settings input[aria-label*="không làm island ẩn"], .smt-settings input[aria-label*="do not hide the island"]');
      return { avoid: a ? { on: a.getAttribute('aria-checked') === 'true', disabled: a.disabled } : null, media: m ? { on: m.getAttribute('aria-checked') === 'true', disabled: m.disabled } : null, exc: x ? { disabled: x.disabled } : null, title: /Ẩn khi ứng dụng khác toàn màn hình|Hide when another app is full screen/.test(document.body.innerText) };`);
    let r = await sw();
    S.ok("trang có nhóm 'Ẩn khi ứng dụng khác toàn màn hình' với công tắc riêng", r.title && !!r.avoid, JSON.stringify(r));
    S.ok("công tắc chính TẮT mặc định; công tắc phụ + ngoại lệ bị vô hiệu", r.avoid && !r.avoid.on && r.media?.disabled && r.exc?.disabled, JSON.stringify(r));
    await st.body(`document.querySelector('.smt-settings h4.smt-h')?.scrollIntoView({block:"start",behavior:"instant"}); return true`); await sleep(900);
    await S.shot("s12-smart-fullscreen-off.png", st);

    // Bật bằng cách bấm thật.
    await st.body(`const b=[...document.querySelectorAll('.smt-settings button[role=switch]')].find((x)=>/Ẩn island khi ứng dụng khác toàn màn hình|Hide the island when another app/.test(x.getAttribute('aria-label')||x.textContent)); b&&b.click(); return !!b`);
    await sleep(1200);
    r = await sw();
    S.ok("bấm bật: công tắc chính bật, công tắc phụ dùng được", r.avoid?.on && r.media && !r.media.disabled, JSON.stringify(r));
    const p2 = (await S.snap()).settings?.features?.peeks ?? {};
    S.ok("giá trị người dùng tự bật được lưu (không bị migration ghi đè)", p2.avoidFullscreen === true, JSON.stringify(p2));
    await st.body(`document.querySelector('.smt-settings h4.smt-h')?.scrollIntoView({block:"start",behavior:"instant"}); return true`); await sleep(900);
    await S.shot("s12-smart-fullscreen-on.png", st);

    await st.body(`const b=[...document.querySelectorAll('.smt-settings button[role=switch]')].find((x)=>/Ẩn island khi ứng dụng khác toàn màn hình|Hide the island when another app/.test(x.getAttribute('aria-label')||x.textContent)); b&&b.click(); return !!b`);
    await sleep(1000);
    S.ok("tắt lại được", ((await S.snap()).settings?.features?.peeks ?? {}).avoidFullscreen === false);
  }
  S.ok("island không báo lỗi JS", S.exceptions().length === 0, JSON.stringify(S.exceptions()).slice(0, 300));
});
