/** Sóng âm nhỏ kiểu Dynamic Island: các thanh dao động lệch pha. `active` false thì đứng yên, thấp. */
export function Wave({ active = true, bars = 5, color, size = 18 }: { active?: boolean; bars?: number; color?: string; size?: number }) {
  return (
    <span className={`wave ${active ? "on" : ""}`} style={{ height: size, color }} aria-hidden="true">
      {Array.from({ length: bars }, (_, i) => <i key={i} style={{ animationDelay: `${(i * 0.17) % 0.8}s`, animationDuration: `${0.7 + ((i * 37) % 5) * 0.12}s` }} />)}
    </span>
  );
}
