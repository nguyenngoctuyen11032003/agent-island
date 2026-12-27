// Dáng vẽ sẵn của Umbra, viết như bản nháp của hoạ sĩ: nhìn từ bên cạnh, đầu quay phải. Đơn vị = px ở cỡ 100%.
// Hệ của thân: f = về trước, u = lên trên, z = sang bên (chỉ thấy khi đang xoay người). Góc tua tính bằng độ: 0 = trước, 90 = lên, 180 = sau, quá 180 = vòng xuống.
import type { V3 } from "./venom-pet";

export const KNOTS = 5;
type Keys = readonly [number, number, number, number, number];
export interface Lash {
  /** chỗ mọc so với ngực, độ ngả sang bên khi xoay người */ readonly f: number; readonly u: number; readonly z: number;
  readonly len: number; readonly thick: number;
  /** đốt ngắn dần về ngọn cho móc cuộn nhỏ và tròn; nhìn chính diện thì co lại chừng nào */ readonly fine: number; readonly shy: number; /** quay người thì lật nhanh hay chậm so với tua cả: tua đuôi lật trước làm đối trọng, tua trước lật sau cùng, nên lúc nào cũng có tua xoè ra ngoài */ readonly flip: number;
  /** lúc nhìn chính diện lệch khỏi phương thẳng đứng bao nhiêu tại năm mốc: luôn là chữ S có móc, nên lật sang bên kia mà không lúc nào duỗi thẳng */ readonly front: Keys;
  /** góc tại năm mốc từ gốc tới ngọn: lúc yên; dựng gai; nằm rạp; và khi tò mò */
  readonly calm: Keys; readonly bristle: Keys; readonly lie: Keys; readonly ask: Keys;
  /** lỗ bầu dục trên màng: vị trí dọc tua, dài, độ phồng (0 = không có) */ readonly eye: readonly [at: number, long: number, fat: number];
  /** nằm sau thân hay sau đầu */ readonly far: boolean;
}
const deg = (...k: number[]): Keys => k.map((v) => (v * Math.PI) / 180) as unknown as Keys;
export const LASHES: readonly Lash[] = [
  // tua cả: dựng từ lưng, ngả ra sau rồi vòng qua đầu, móc xuống
  { f: -13, u: 6, z: 2, len: 106, thick: 13.6, fine: 0.5, shy: 0.08, flip: 0.92, front: deg(0, 45, 45, -60, -100), calm: deg(150, 122, 76, 20, -62), bristle: deg(130, 126, 110, 82, 22), lie: deg(166, 194, 186, 178, 150), ask: deg(112, 116, 66, -20, -150), eye: [0.365, 0.085, 0.3], far: false },
  // tua đuôi: vồng qua mông, đổ xuống rồi hất ngọn lên
  { f: -19, u: 2, z: -4, len: 100, thick: 12.6, fine: 0.4, shy: 0.2, flip: 1.1, front: deg(70, 75, 40, -10, -70), calm: deg(136, 170, 246, 200, 50), bristle: deg(146, 166, 166, 134, 58), lie: deg(172, 200, 188, 180, 140), ask: deg(140, 172, 240, 200, 60), eye: [0.5, 0.11, 0.3], far: false },
  // tua trước: mọc sau má, uốn thành chữ C mở ở bên kia đầu
  { f: 22, u: 1, z: -13, len: 60, thick: 7, fine: 0.4, shy: 0.5, flip: 0.9, front: deg(-70, -50, -10, 20, 50), calm: deg(0, 14, 56, 104, 168), bristle: deg(20, 34, 54, 68, 92), lie: deg(-20, -28, -4, 14, 50), ask: deg(-4, 14, 60, 112, 178), eye: [0, 0, 0], far: true },
  // sừng gáy: ngắn, dày, cong ra trước, ngọn dừng sau đỉnh đầu
  { f: -4, u: 9, z: 5, len: 42, thick: 8.6, fine: 0.4, shy: 0.62, flip: 1.2, front: deg(15, 30, 5, -40, -50), calm: deg(120, 114, 92, 46, -14), bristle: deg(106, 100, 92, 84, 62), lie: deg(152, 180, 192, 182, 160), ask: deg(136, 118, 92, 40, -20), eye: [0, 0, 0], far: false },
  { f: -16, u: 6, z: -8, len: 36, thick: 6, fine: 0.4, shy: 0.62, flip: 1.2, front: deg(40, 45, 20, -20, -60), calm: deg(150, 164, 160, 132, 70), bristle: deg(140, 148, 140, 130, 110), lie: deg(166, 190, 196, 182, 150), ask: deg(152, 166, 156, 120, 50), eye: [0, 0, 0], far: true },
  { f: -19, u: 1, z: 9, len: 44, thick: 6, fine: 0.4, shy: 0.62, flip: 1.2, front: deg(80, 70, 30, -10, -50), calm: deg(172, 190, 184, 150, 70), bristle: deg(178, 184, 176, 160, 140), lie: deg(184, 194, 184, 178, 150), ask: deg(176, 190, 184, 150, 70), eye: [0, 0, 0], far: true },
];
/** đặt mấy tua lưng thì lấy những dáng nào, xếp từ sau ra trước */
export const LANES: readonly (readonly number[])[] = [[], [0], [1, 0], [1, 0, 2], [1, 0, 3, 2], [1, 4, 0, 3, 2], [5, 1, 4, 0, 3, 2]];

export interface Leg {
  /** vai, đầu gối (chỗ gập), bàn chân so với ngực; bàn chân lấy theo mặt đất, sâu = thấp hơn trên màn hình */
  readonly f: number; readonly u: number; readonly z: number; readonly kf: number; readonly ku: number; readonly foot: number; readonly deep: number; /** chỗ đứng sang bên khi nhìn chính diện */ readonly wide: number; readonly thick: number; readonly toe: number; readonly far: boolean; readonly beat: number;
}
/** sau gần, trước xa, trước gần, sau xa; mỗi chân lệch một phần tư nhịp nên lúc nào cũng có ba chân chống */
export const LEGS: readonly Leg[] = [
  { f: -15, u: 0, z: 12, kf: -35, ku: 10, foot: -48, deep: 3, wide: 22, thick: 9.6, toe: -9, far: false, beat: 0 },
  { f: 14, u: -10, z: -10, kf: 33, ku: -4, foot: 42, deep: -2.5, wide: -6, thick: 7.6, toe: 8, far: true, beat: 0.75 },
  { f: -1, u: -5, z: 10, kf: -8, ku: 2, foot: -1, deep: 4.5, wide: 8, thick: 8.8, toe: 5, far: false, beat: 0.25 },
  { f: -15, u: -7, z: -12, kf: -24, ku: -6, foot: -25, deep: -6.5, wide: -30, thick: 6, toe: -6, far: true, beat: 0.5 },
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
