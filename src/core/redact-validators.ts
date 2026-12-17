/**
 * Bộ kiểm tra số học cho redact(): Luhn + tiền tố mạng thẻ (số thẻ), mod-97 + độ dài theo quốc gia (IBAN).
 * Thuần, không regex bậc hai: chỉ chạy trên ứng viên ngắn do regex có chặn trên tìm ra.
 */

/** Luhn trên chuỗi chỉ gồm chữ số. */
export function luhnOk(digits: string): boolean {
  if (digits.length < 12 || digits.length > 19) return false;
  let sum = 0;
  for (let i = 0; i < digits.length; i++) {
    const c = digits.charCodeAt(digits.length - 1 - i) - 48;
    if (c < 0 || c > 9) return false;
    let d = c;
    if (i % 2 === 1) { d *= 2; if (d > 9) d -= 9; }
    sum += d;
  }
  return sum % 10 === 0;
}

/**
 * Tiền tố + độ dài hợp lý của một mạng thẻ (Visa 16/19, Mastercard 16, Amex 15, Discover 16–19, JCB 16–19, Diners 14–19,
 * UnionPay 16–19, Maestro một số dải 12–19, Mir 16–19, NAPAS 9704 16–19). Visa 13 số (đã ngừng phát hành) cố ý không nhận:
 * 13 chữ số trùng EAN-13/mốc thời gian quá nhiều. Không phải bằng chứng thẻ thật: luôn dùng kèm Luhn.
 */
export function cardNetworkOk(d: string): boolean {
  const n = d.length;
  if (/^4/.test(d)) return n === 16 || n === 19;
  if (/^(?:5[1-5]|2(?:2[2-9][1-9]|2[3-9]\d|[3-6]\d\d|7[01]\d|720))/.test(d)) return n === 16;
  if (/^3[47]/.test(d)) return n === 15;
  if (/^(?:6011|65|64[4-9])/.test(d)) return n >= 16 && n <= 19;
  if (/^35(?:2[89]|[3-8]\d)/.test(d)) return n >= 16 && n <= 19;
  if (/^(?:30[0-5]|3095|36|38|39)/.test(d)) return n >= 14 && n <= 19;
  if (/^62/.test(d)) return n >= 16 && n <= 19;
  if (/^(?:5018|5020|5038|5893|6304|6759|676[1-3])/.test(d)) return n >= 12 && n <= 19;
  if (/^220[0-4]/.test(d)) return n >= 16 && n <= 19;
  if (/^9704/.test(d)) return n >= 16 && n <= 19;
  return false;
}

/** Số thẻ hợp lệ (đã bỏ dấu cách/gạch): Luhn + mạng thẻ. */
export function isCardNumber(digits: string): boolean {
  return /^\d{14,19}$/.test(digits) && luhnOk(digits) && cardNetworkOk(digits);
}

/** Độ dài IBAN theo quốc gia (ISO 13616, các nước phổ biến). Nước không có trong bảng: chấp nhận 15–34 nếu mod-97 đúng. */
const IBAN_LEN: Record<string, number> = {
  AD: 24, AE: 23, AL: 28, AT: 20, AZ: 28, BA: 20, BE: 16, BG: 22, BH: 22, BR: 29, BY: 28, CH: 21, CR: 22, CY: 28, CZ: 24, DE: 22, DK: 18, DO: 28,
  EE: 20, EG: 29, ES: 24, FI: 18, FO: 18, FR: 27, GB: 22, GE: 22, GI: 23, GL: 18, GR: 27, GT: 28, HR: 21, HU: 28, IE: 22, IL: 23, IQ: 23, IS: 26,
  IT: 27, JO: 30, KW: 30, KZ: 20, LB: 28, LI: 21, LT: 20, LU: 20, LV: 21, MC: 27, MD: 24, ME: 22, MK: 19, MR: 27, MT: 31, MU: 30, NL: 18, NO: 15,
  PK: 24, PL: 28, PS: 29, PT: 25, QA: 29, RO: 24, RS: 22, SA: 24, SE: 24, SI: 19, SK: 24, SM: 27, TN: 24, TR: 26, UA: 29, VA: 22, VG: 24, XK: 20,
};

/** IBAN hợp lệ (chuỗi đã bỏ dấu cách, chữ hoa): độ dài theo nước + mod-97 = 1. */
export function isIban(s: string): boolean {
  if (!/^[A-Z]{2}\d{2}[A-Z0-9]{11,30}$/.test(s)) return false;
  const want = IBAN_LEN[s.slice(0, 2)];
  if (want !== undefined ? s.length !== want : s.length < 15 || s.length > 34) return false;
  const re = s.slice(4) + s.slice(0, 4);
  let rem = 0;
  for (let i = 0; i < re.length; i++) {
    const c = re.charCodeAt(i);
    const v = c >= 65 ? c - 55 : c - 48; // A=10 … Z=35
    rem = v > 9 ? (rem * 100 + v) % 97 : (rem * 10 + v) % 97;
  }
  return rem === 1;
}
