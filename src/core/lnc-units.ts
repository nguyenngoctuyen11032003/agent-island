/**
 * Launcher (M8, 12.1): đổi đơn vị. Thuần. Cú pháp: "10 km to mi", "5kg in lb", "100f sang c", "đổi 3 giờ ra phút".
 * Nhóm: độ dài, diện tích, khối lượng, nhiệt độ, thể tích, dung lượng dữ liệu, thời gian, tốc độ. Tên đơn vị vi + en (không phân biệt dấu/hoa thường).
 * Dung lượng: KB/MB/GB/TB tính theo 1024 (cách Windows hiển thị dung lượng tệp); KiB/MiB/... cũng 1024.
 */
import { fold } from "./launcher";

export type UnitCategory = "length" | "area" | "mass" | "temperature" | "volume" | "data" | "time" | "speed";

interface UnitDef {
  id: string;
  /** Nhãn hiển thị. */
  label: string;
  /** Hệ số về đơn vị gốc của nhóm (nhiệt độ dùng toBase/fromBase). */
  factor?: number;
  toBase?: (v: number) => number;
  fromBase?: (v: number) => number;
  aliases: string[];
}

const u = (id: string, label: string, factor: number, aliases: string[]): UnitDef => ({ id, label, factor, aliases: [id, label, ...aliases] });

const TABLE: Record<UnitCategory, UnitDef[]> = {
  length: [
    u("mm", "mm", 0.001, ["milimet", "milimét", "millimeter", "millimeters", "millimetre", "millimetres"]),
    u("cm", "cm", 0.01, ["centimet", "centimét", "xentimet", "xăng ti mét", "centimeter", "centimeters", "centimetre", "centimetres"]),
    u("m", "m", 1, ["met", "mét", "meter", "meters", "metre", "metres"]),
    u("km", "km", 1000, ["kilomet", "kilomét", "ki lô mét", "kilometer", "kilometers", "kilometre", "kilometres", "cây số", "cay so"]),
    u("in", "in", 0.0254, ["inch", "inches", "insơ", "inh", "\""]),
    u("ft", "ft", 0.3048, ["foot", "feet", "phít", "phut anh"]),
    u("yd", "yd", 0.9144, ["yard", "yards", "yát"]),
    u("mi", "mi", 1609.344, ["mile", "miles", "dặm", "dam anh"]),
    u("nmi", "nmi", 1852, ["hải lý", "hai ly", "nautical mile", "nautical miles"]),
  ],
  area: [
    u("cm2", "cm²", 1e-4, ["cm^2", "cm²", "xăng ti mét vuông", "square centimeter", "square centimeters"]),
    u("m2", "m²", 1, ["m^2", "m²", "mét vuông", "met vuong", "sqm", "square meter", "square meters", "square metre", "square metres"]),
    u("ha", "ha", 1e4, ["hecta", "héc ta", "hec ta", "hectare", "hectares"]),
    u("km2", "km²", 1e6, ["km^2", "km²", "ki lô mét vuông", "square kilometer", "square kilometers"]),
    u("sqft", "ft²", 0.09290304, ["ft2", "ft^2", "ft²", "sq ft", "square foot", "square feet"]),
    u("acre", "acre", 4046.8564224, ["acres", "mẫu anh"]),
  ],
  mass: [
    u("mg", "mg", 1e-6, ["miligam", "milligram", "milligrams"]),
    u("g", "g", 0.001, ["gam", "gram", "grams", "gờ ram"]),
    u("kg", "kg", 1, ["kilogam", "kilogram", "kilograms", "ký", "ki", "kí", "kilo", "kilos", "cân", "can"]),
    u("yen", "yến", 10, ["yến"]),
    u("ta", "tạ", 100, ["tạ"]),
    u("t", "t", 1000, ["tấn", "tan", "tonne", "tonnes", "metric ton", "metric tons"]),
    u("lang", "lạng", 0.1, ["lạng", "lang"]),
    u("oz", "oz", 0.028349523125, ["ounce", "ounces", "ao xơ"]),
    u("lb", "lb", 0.45359237, ["lbs", "pound", "pounds", "bảng anh", "bang anh"]),
    u("st", "st", 6.35029318, ["stone", "stones"]),
  ],
  temperature: [
    { id: "c", label: "°C", toBase: (v) => v, fromBase: (v) => v, aliases: ["c", "°c", "celsius", "độ c", "do c", "độ xê", "do xe", "centigrade"] },
    { id: "f", label: "°F", toBase: (v) => (v - 32) * (5 / 9), fromBase: (v) => v * (9 / 5) + 32, aliases: ["f", "°f", "fahrenheit", "độ f", "do f", "độ ép", "do ep"] },
    { id: "k", label: "K", toBase: (v) => v - 273.15, fromBase: (v) => v + 273.15, aliases: ["k", "kelvin", "độ k", "do k"] },
  ],
  volume: [
    u("ml", "ml", 0.001, ["mililit", "mililít", "milliliter", "milliliters", "millilitre", "millilitres", "cc"]),
    u("l", "L", 1, ["lít", "lit", "liter", "liters", "litre", "litres"]),
    u("m3", "m³", 1000, ["m^3", "m³", "mét khối", "met khoi", "cubic meter", "cubic meters"]),
    u("tsp", "tsp", 0.00492892159375, ["teaspoon", "teaspoons", "thìa cà phê", "thia ca phe"]),
    u("tbsp", "tbsp", 0.01478676478125, ["tablespoon", "tablespoons", "thìa canh", "thia canh"]),
    u("floz", "fl oz", 0.0295735295625, ["fl oz", "fluid ounce", "fluid ounces", "floz"]),
    u("cup", "cup", 0.2365882365, ["cups", "cốc", "coc", "chén", "chen"]),
    u("pt", "pt", 0.473176473, ["pint", "pints"]),
    u("qt", "qt", 0.946352946, ["quart", "quarts"]),
    u("gal", "gal", 3.785411784, ["gallon", "gallons", "ga lông", "ga long"]),
  ],
  data: [
    u("bit", "bit", 1 / 8, ["bits"]),
    u("b", "B", 1, ["byte", "bytes"]),
    u("kb", "KB", 1024, ["kib", "kilobyte", "kilobytes"]),
    u("mb", "MB", 1024 ** 2, ["mib", "megabyte", "megabytes"]),
    u("gb", "GB", 1024 ** 3, ["gib", "gigabyte", "gigabytes"]),
    u("tb", "TB", 1024 ** 4, ["tib", "terabyte", "terabytes"]),
    u("pb", "PB", 1024 ** 5, ["pib", "petabyte", "petabytes"]),
  ],
  time: [
    u("ms", "ms", 0.001, ["mili giây", "mili giay", "millisecond", "milliseconds", "msec"]),
    u("s", "s", 1, ["sec", "secs", "second", "seconds", "giây", "giay"]),
    u("min", "min", 60, ["mins", "minute", "minutes", "phút", "phut"]),
    u("h", "h", 3600, ["hr", "hrs", "hour", "hours", "giờ", "gio", "tiếng", "tieng"]),
    u("d", "d", 86400, ["day", "days", "ngày", "ngay"]),
    u("wk", "wk", 604800, ["week", "weeks", "w", "tuần", "tuan"]),
    u("yr", "yr", 31536000, ["year", "years", "y", "năm", "nam"]),
  ],
  speed: [
    u("m/s", "m/s", 1, ["mps", "met/giay", "mét/giây", "m/giây", "m/giay"]),
    u("km/h", "km/h", 1000 / 3600, ["kmh", "kph", "kmph", "km/giờ", "km/gio", "km/hr", "km/hour"]),
    u("mph", "mph", 1609.344 / 3600, ["mi/h", "miles per hour", "mile/h", "dặm/giờ", "dam/gio"]),
    u("kn", "kn", 1852 / 3600, ["knot", "knots", "kt", "hải lý/giờ", "hai ly/gio"]),
    u("ft/s", "ft/s", 0.3048, ["fps", "feet per second"]),
  ],
};

const norm = (s: string) => fold(s).replace(/\./g, "").replace(/\s+/g, " ").trim();

interface Found { cat: UnitCategory; def: UnitDef }
const LOOKUP = new Map<string, Found[]>();
for (const cat of Object.keys(TABLE) as UnitCategory[]) {
  for (const def of TABLE[cat]) {
    for (const a of def.aliases) {
      const k = norm(a);
      const list = LOOKUP.get(k) ?? [];
      if (!list.some((x) => x.def === def)) list.push({ cat, def });
      LOOKUP.set(k, list);
    }
  }
}

export function findUnit(name: string): Found[] {
  return LOOKUP.get(norm(name)) ?? [];
}

function parseNumber(s: string): number | null {
  let t = s.trim().replace(/\s+/g, "");
  if (!t) return null;
  if (/^-?\d{1,3}(,\d{3})+(\.\d+)?$/.test(t)) t = t.replace(/,/g, "");
  else if (/^-?\d{1,3}(\.\d{3})+(,\d+)?$/.test(t)) t = t.replace(/\./g, "").replace(",", ".");
  else t = t.replace(",", ".");
  if (!/^-?(\d+\.?\d*|\.\d+)(e[+-]?\d+)?$/i.test(t)) return null;
  const v = Number(t);
  return Number.isFinite(v) ? v : null;
}

/** 6 chữ số có nghĩa, bỏ số 0 thừa, không dùng ký hiệu mũ cho số vừa phải. */
export function formatUnitNumber(v: number): string {
  if (v === 0) return "0";
  const abs = Math.abs(v);
  if (abs >= 1e12 || abs < 1e-6) return v.toExponential(4).replace(/\.?0+e/, "e");
  const s = String(Number(v.toPrecision(6)));
  if (/e/i.test(s)) return v.toFixed(8).replace(/\.?0+$/, "");
  return s;
}

export interface UnitConversion {
  category: UnitCategory;
  value: number;
  from: string;
  to: string;
  result: number;
  /** "6.21371 mi". */
  text: string;
  /** "10 km = 6.21371 mi". */
  line: string;
}

const SEP = "(?:to|in|into|as|sang|ra|thành|thanh|(?:bằng|bang|=|là|la)\\s+(?:bao nhiêu|bao nhieu|mấy|may)|->|→|=)";
/** Dưới độ không tuyệt đối không có nhiệt độ nào để đổi. */
const ABS_ZERO_C = -273.15;

/** Trả null nếu không phải câu đổi đơn vị hợp lệ (đơn vị lạ, khác nhóm, thiếu đích). */
export function convertUnits(input: string): UnitConversion | null {
  const q = input.trim().replace(/^(?:đổi|doi|convert)\s+/i, "");
  const m = new RegExp(`^(-?[\\d.,]+(?:e[+-]?\\d+)?)\\s*(.+?)\\s+${SEP}\\s+(.+?)$`, "iu").exec(q) ?? new RegExp(`^(-?[\\d.,]+(?:e[+-]?\\d+)?)\\s*(.+?)\\s*(?:->|→)\\s*(.+?)$`, "iu").exec(q);
  if (!m) return null;
  const value = parseNumber(m[1]!);
  if (value === null) return null;
  const fromName = m[2]!.trim(), toName = m[3]!.trim();
  if (!fromName || !toName) return null;
  const froms = findUnit(fromName), tos = findUnit(toName);
  for (const a of froms) {
    const b = tos.find((x) => x.cat === a.cat);
    if (!b) continue;
    const base = a.def.toBase ? a.def.toBase(value) : value * a.def.factor!;
    if (a.cat === "temperature" && base < ABS_ZERO_C - 1e-9) return null;
    const result = b.def.fromBase ? b.def.fromBase(base) : base / b.def.factor!;
    if (!Number.isFinite(result)) return null;
    const text = `${formatUnitNumber(result)} ${b.def.label}`;
    return { category: a.cat, value, from: a.def.label, to: b.def.label, result, text, line: `${formatUnitNumber(value)} ${a.def.label} = ${text}` };
  }
  return null;
}
