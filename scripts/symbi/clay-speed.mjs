// Giá của bộ nặn khối: một thân chừng 26 viên thuốc trong 6 nhóm, cỡ 100%, 1,5 điểm mỗi px.
import { load } from "./lib.mjs";
const m = await load(`export * from "@pet/core/symbi/clay"`), c = m.createClay(), T = { a: [46, 56, 86], b: [90, 90, 90], y: 0.5 };
const L = { dark: [0.3, 0.3, 0.3], rim: [170, 200, 255], rimAmt: 0.8, rimUnder: 0.3, rimPow: 3, gloss: [255, 255, 255], glossAmt: 0.4, glossPow: 24, cast: 0.5 };
const body = (what) => { c.begin(-55, -60, 55, 35, 1.5); c.group(L); if (what > 0) { for (let i = 0; i < 6; i++) c.ball(-18 + i * 7, -10, 0, 10, T, 4); for (let k = 0; k < 4; k++) { c.group(L); for (let i = 0; i < 3; i++) c.cap(-18 + k * 9, -6 + i * 7, 6, 4, -17 + k * 9, 1 + i * 7, 6, 3.4, T, 2); } c.group(L); for (let i = 0; i < 5; i++) c.ball(22 + i, -30 + i * 2, 6, 12 - i * 2, T, 3); c.group(L); for (let i = 0; i < 8; i++) c.cap(-26 - i * 2, -14 - i * 4, 0, 3, -28 - i * 2, -18 - i * 4, 0, 2.8, T, 1.5); } c.end(); };
for (const [n, w] of [["rỗng", 0], ["thân", 1]]) { for (let i = 0; i < 400; i++) body(w); const t = performance.now(); for (let i = 0; i < 400; i++) body(w); console.log(n, ((performance.now() - t) / 400).toFixed(2), "ms"); }
