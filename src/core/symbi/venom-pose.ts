// Dáng vẽ sẵn của Umbra, viết như bản nháp của hoạ sĩ: nhìn từ bên cạnh, đầu quay phải. Đơn vị = px ở cỡ 100%.
// Hệ của thân: f = về trước, u = lên trên, z = sang bên (chỉ thấy khi đang xoay người). Góc tua tính bằng độ: 0 = trước, 90 = lên, 180 = sau, quá 180 = vòng xuống.
import type { V3 } from "./venom-pet";

export const KNOTS = 5;
type Keys = readonly [number, number, number, number, number];
export interface Lash {
  /** chỗ mọc so với ngực, độ ngả sang bên khi xoay người */ readonly f: number; readonly u: number; readonly z: number;
  readonly len: number; readonly thick: number;
  /** góc tại năm mốc từ gốc tới ngọn: lúc yên; dựng gai; nằm rạp; và khi tò mò */
  readonly calm: Keys; readonly bristle: Keys; readonly lie: Keys; readonly ask: Keys;
  /** lỗ bầu dục trên màng: vị trí dọc tua, dài, độ phồng (0 = không có) */ readonly eye: readonly [at: number, long: number, fat: number];
  /** nằm sau thân hay sau đầu */ readonly far: boolean;
}
const deg = (...k: number[]): Keys => k.map((v) => (v * Math.PI) / 180) as unknown as Keys;
export const LASHES: readonly Lash[] = [
  // tua cả: dựng từ lưng, ngả ra sau rồi vòng qua đầu, móc xuống
  { f: -7, u: 6, z: 2, len: 106, thick: 9.2, calm: deg(112, 135, 90, 22, -88), bristle: deg(112, 120, 104, 92, 58), lie: deg(158, 196, 196, 176, 120), ask: deg(104, 118, 74, -50, -215), eye: [0.33, 0.13, 0.5], far: false },
  // tua đuôi: vồng qua mông, đổ xuống rồi hất ngọn lên
  { f: -17, u: 3, z: -4, len: 92, thick: 8.2, calm: deg(148, 178, 246, 188, 42), bristle: deg(136, 152, 144, 118, 76), lie: deg(168, 200, 190, 178, 110), ask: deg(150, 180, 240, 190, 60), eye: [0.5, 0.11, 0.42], far: false },
  // tua trước: mọc sau má, uốn lên bên kia đầu
  { f: 20, u: 0, z: -13, len: 66, thick: 5.8, calm: deg(-4, 26, 74, 112, 215), bristle: deg(14, 28, 50, 66, 92), lie: deg(-20, -28, -4, 14, 70), ask: deg(8, 40, 86, 120, 240), eye: [0.42, 0.15, 0.5], far: true },
  // sừng gáy: ngắn, dày, cong ra trước
  { f: 0, u: 9, z: 5, len: 44, thick: 7.8, calm: deg(116, 118, 94, 48, -30), bristle: deg(84, 82, 72, 66, 54), lie: deg(142, 176, 196, 184, 160), ask: deg(120, 118, 92, 40, -40), eye: [0, 0, 0], far: false },
  { f: -14, u: 7, z: -8, len: 54, thick: 6.2, calm: deg(126, 136, 168, 222, 318), bristle: deg(136, 144, 138, 146, 122), lie: deg(162, 190, 200, 182, 140), ask: deg(150, 160, 120, 60, -80), eye: [0, 0, 0], far: true },
  { f: -19, u: 4, z: 9, len: 66, thick: 6, calm: deg(166, 164, 150, 106, -30), bristle: deg(184, 190, 182, 192, 170), lie: deg(186, 196, 184, 176, 130), ask: deg(186, 200, 176, 130, 10), eye: [0, 0, 0], far: true },
];
/** đặt mấy tua lưng thì lấy những dáng nào, xếp từ sau ra trước */
export const LANES: readonly (readonly number[])[] = [[], [0], [1, 0], [1, 0, 2], [1, 0, 3, 2], [1, 4, 0, 3, 2], [5, 1, 4, 0, 3, 2]];

export interface Leg {
  /** vai, đầu gối (chỗ gập), bàn chân so với ngực; bàn chân lấy theo mặt đất, sâu = thấp hơn trên màn hình */
  readonly f: number; readonly u: number; readonly z: number; readonly kf: number; readonly ku: number; readonly foot: number; readonly deep: number; readonly thick: number; readonly toe: number; readonly far: boolean; readonly beat: number;
}
/** sau gần, trước xa, trước gần, sau xa */
export const LEGS: readonly Leg[] = [
  { f: -14, u: 0, z: 12, kf: -34, ku: 9, foot: -46, deep: 1.5, thick: 9.4, toe: -9, far: false, beat: 0 },
  { f: 14, u: -11, z: -10, kf: 32, ku: -5, foot: 38, deep: -1, thick: 7.6, toe: 8, far: true, beat: 0.08 },
  { f: -2, u: -5, z: 10, kf: -15, ku: 2, foot: -10, deep: 3, thick: 8.6, toe: 5, far: false, beat: 0.52 },
  { f: -15, u: -8, z: -12, kf: -22, ku: -8, foot: -25, deep: -5, thick: 6, toe: -6, far: true, beat: 0.6 },
];

/** hệ số trộn năm mốc góc cho từng đốt (Catmull-Rom): góc đi mượt qua mọi mốc */
export function basis(joints: number): Float32Array {
  const B = new Float32Array(joints * KNOTS);
  for (let k = 0; k < joints; k++) {
    const x = (k / (joints - 1)) * (KNOTS - 1), i = Math.min(KNOTS - 2, Math.floor(x)), t = x - i, w = [(-t + 2 * t * t - t ** 3) / 2, (2 - 5 * t * t + 3 * t ** 3) / 2, (t + 4 * t * t - 3 * t ** 3) / 2, (t ** 3 - t * t) / 2];
    for (let m = 0; m < 4; m++) { const q = k * KNOTS + Math.min(KNOTS - 1, Math.max(0, i - 1 + m)); B[q] = B[q]! + w[m]!; }
  }
  return B;
}
/** hệ của thân → màn hình: side 1 = quay phải, -1 = quay trái; đang xoay thì phần sang bên mới lộ ra (luôn về cùng một phía màn hình nên không chi nào phải đổi lớp) */
export function place(f: number, u: number, z: number, side: number, out: V3): V3 { out.x = f * side - z * (1 - side * side); out.y = -u; out.z = z; return out; }
