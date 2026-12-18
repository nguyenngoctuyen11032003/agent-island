// Quét trợ năng trên DOM THẬT qua CDP (M11, Prompt 15.1 "Truy cập") — thay axe-core (chưa được duyệt thêm phụ thuộc).
// Hai nửa:
//   1) `collectInPage` chạy TRONG trang (tiêm bằng `collectSource()`): thu dữ liệu thô của mọi phần tử nhìn thấy (vai trò, tên truy cập,
//      thuộc tính ARIA, màu chữ + màu nền đã dựng lại từ chuỗi tổ tiên, cỡ chữ, khả năng nhận Tab, vị trí).
//   2) `evaluate` chạy ở Node (THUẦN, có test): áp luật, tính tỉ lệ tương phản WCAG, trả danh sách phát hiện.
// Thứ tự Tab/bàn phím: `tabSequence` lái bằng Input.dispatchKeyEvent (xem scenarios/s7-a11y.mjs).
//
// Giới hạn đã biết (ghi ở NOTES/qa-e2e.md): không thay thế đầy đủ axe-core (không có luật bố cục/landmark nâng cao); nền có ảnh/gradient và chữ tô
// bằng gradient được đánh dấu "không đo được" thay vì đoán; lớp nền trong suốt cuối cùng được ghép lên nền đen (giao diện tối) hoặc trắng (giao diện sáng).

// ----------------------------------------------------------------------------------------------- màu + tương phản (thuần)
const NAMED = { white: [255, 255, 255], black: [0, 0, 0], transparent: [0, 0, 0, 0] };

/** Chuỗi màu computed của trình duyệt: `rgb(r, g, b)`, `rgba(r, g, b, a)`, `rgb(r g b / a)`, `color(srgb r g b / a)`. */
export function parseColor(s) {
  if (typeof s !== "string") return null;
  const t = s.trim().toLowerCase();
  if (NAMED[t]) { const [r, g, b, a = 1] = NAMED[t]; return { r, g, b, a }; }
  let m = /^rgba?\(\s*([\d.]+)[\s,]+([\d.]+)[\s,]+([\d.]+)(?:\s*[,/]\s*([\d.]+%?))?\s*\)$/.exec(t);
  if (m) return { r: +m[1], g: +m[2], b: +m[3], a: m[4] === undefined ? 1 : m[4].endsWith("%") ? parseFloat(m[4]) / 100 : +m[4] };
  m = /^color\(srgb\s+([\d.]+)\s+([\d.]+)\s+([\d.]+)(?:\s*\/\s*([\d.]+%?))?\s*\)$/.exec(t);
  if (m) return { r: +m[1] * 255, g: +m[2] * 255, b: +m[3] * 255, a: m[4] === undefined ? 1 : m[4].endsWith("%") ? parseFloat(m[4]) / 100 : +m[4] };
  return null;
}
/** Ghép `top` (có alpha) lên `bottom` đặc. */
export function over(top, bottom) {
  const a = top.a + bottom.a * (1 - top.a);
  if (a === 0) return { r: 0, g: 0, b: 0, a: 0 };
  const mix = (t, b) => (t * top.a + b * bottom.a * (1 - top.a)) / a;
  return { r: mix(top.r, bottom.r), g: mix(top.g, bottom.g), b: mix(top.b, bottom.b), a };
}
const lin = (c) => { const v = c / 255; return v <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4; };
export const luminance = (c) => 0.2126 * lin(c.r) + 0.7152 * lin(c.g) + 0.0722 * lin(c.b);
export function contrast(fg, bg) {
  const a = luminance(fg), b = luminance(bg);
  return (Math.max(a, b) + 0.05) / (Math.min(a, b) + 0.05);
}
/** Chữ lớn theo WCAG: ≥ 24 px, hoặc ≥ 18,66 px (14 pt) đậm (≥ 700). */
export const isLargeText = (fontPx, weight) => fontPx >= 24 || (fontPx >= 18.66 && weight >= 700);

/**
 * Tương phản của một phần tử chữ. `layers` = các lớp nền từ GẦN chữ nhất ra xa nhất (màu computed); `opacity` = tích độ mờ tổ tiên.
 * Nền còn trong suốt sau mọi lớp được ghép lên từng `backdrops` (mặc định đen và trắng) và lấy tỉ lệ THẤP NHẤT.
 */
export function textContrast({ color, layers, opacity = 1 }, backdrops = [{ r: 0, g: 0, b: 0, a: 1 }, { r: 255, g: 255, b: 255, a: 1 }]) {
  const fg0 = parseColor(color);
  if (!fg0) return null;
  const parsed = layers.map(parseColor);
  if (parsed.some((p) => !p)) return null;
  let worst = Infinity, bgShown = null;
  for (const back of backdrops) {
    let bg = back;
    for (let i = parsed.length - 1; i >= 0; i--) bg = over(parsed[i], bg); // từ lớp xa nhất tới gần chữ nhất
    bg = { ...bg, a: 1 };
    const fg = over({ ...fg0, a: fg0.a * opacity }, bg);
    const r = contrast(fg, bg);
    if (r < worst) { worst = r; bgShown = bg; }
  }
  return { ratio: worst, bg: bgShown };
}

// ----------------------------------------------------------------------------------------------- thu thập trong trang
/** Hàm chạy TRONG trang. Phải tự chứa (không tham chiếu biến ngoài): được tiêm bằng toString(). */
export function collectInPage() {
  const SKIP_TAGS = new Set(["SCRIPT", "STYLE", "NOSCRIPT", "TEMPLATE", "HEAD", "META", "LINK", "TITLE", "BR", "WBR", "PATH", "CIRCLE", "RECT", "LINE", "POLYLINE", "POLYGON", "G", "DEFS", "USE", "STOP", "LINEARGRADIENT", "CLIPPATH", "MASK"]);
  const INTERACTIVE_ROLES = new Set(["button", "link", "tab", "menuitem", "menuitemcheckbox", "menuitemradio", "checkbox", "radio", "switch", "slider", "combobox", "textbox", "searchbox", "spinbox", "spinbutton", "option", "treeitem", "gridcell"]);
  const NAME_FROM_CONTENT = new Set(["button", "link", "tab", "menuitem", "menuitemcheckbox", "menuitemradio", "checkbox", "radio", "switch", "option", "treeitem", "heading", "cell", "gridcell", "listitem", "tooltip", "status", "alert"]);
  const cs = (e) => getComputedStyle(e);
  const attr = (e, n) => e.getAttribute(n);
  const hiddenByAria = (e) => { for (let p = e; p && p.nodeType === 1; p = p.parentElement) { if (attr(p, "aria-hidden") === "true" || p.hasAttribute("inert")) return true; } return false; };
  const rendered = (e) => {
    const s = cs(e);
    if (s.display === "none" || s.visibility === "hidden" || s.visibility === "collapse") return false;
    const r = e.getBoundingClientRect();
    return r.width > 0 && r.height > 0;
  };
  const roleOf = (e) => {
    const ex = attr(e, "role"); if (ex) return ex.trim().split(/\s+/)[0];
    const t = e.tagName.toLowerCase();
    if (t === "a") return e.hasAttribute("href") ? "link" : "";
    if (t === "button") return "button";
    if (t === "select") return e.multiple || e.size > 1 ? "listbox" : "combobox";
    if (t === "textarea") return "textbox";
    if (t === "input") { const ty = (e.type || "text").toLowerCase(); return { button: "button", submit: "button", reset: "button", image: "button", checkbox: "checkbox", radio: "radio", range: "slider", number: "spinbutton", search: "searchbox", hidden: "" }[ty] ?? "textbox"; }
    if (t === "img") return attr(e, "alt") === "" ? "presentation" : "img";
    if (/^h[1-6]$/.test(t)) return "heading";
    return { nav: "navigation", main: "main", aside: "complementary", ul: "list", ol: "list", li: "listitem", table: "table", dialog: "dialog", summary: "button", progress: "progressbar", meter: "meter", form: "form", header: "banner", footer: "contentinfo", output: "status" }[t] ?? "";
  };
  const textOf = (e, depth = 0) => {
    if (depth > 8) return "";
    let out = "";
    for (const n of e.childNodes) {
      if (n.nodeType === 3) out += n.nodeValue;
      else if (n.nodeType === 1) {
        if (hiddenByAria(n) || !rendered(n)) continue;
        const t = n.tagName.toLowerCase();
        if (t === "img") out += " " + (attr(n, "alt") || "") + " ";
        else if (t === "svg") out += " " + (attr(n, "aria-label") || n.querySelector("title")?.textContent || "") + " ";
        else out += " " + (attr(n, "aria-label") || textOf(n, depth + 1)) + " ";
      }
    }
    return out.replace(/\s+/g, " ").trim();
  };
  const nameOf = (e, role) => {
    const lb = attr(e, "aria-labelledby");
    if (lb) { const t = lb.split(/\s+/).map((id) => document.getElementById(id)).filter(Boolean).map((x) => x.textContent.replace(/\s+/g, " ").trim()).join(" ").trim(); if (t) return { name: t, src: "aria-labelledby" }; }
    const al = attr(e, "aria-label"); if (al && al.trim()) return { name: al.trim(), src: "aria-label" };
    const t = e.tagName.toLowerCase();
    if (t === "img" || (t === "input" && e.type === "image")) { const a = attr(e, "alt"); if (a) return { name: a, src: "alt" }; }
    if (["input", "select", "textarea", "meter", "progress", "output"].includes(t)) {
      if (e.labels && e.labels.length) { const l = [...e.labels].map((x) => x.textContent.replace(/\s+/g, " ").trim()).join(" ").trim(); if (l) return { name: l, src: "label" }; }
      if (t === "input" && ["button", "submit", "reset"].includes(e.type) && e.value) return { name: e.value, src: "value" };
    }
    if (t === "svg") { const tt = e.querySelector("title")?.textContent?.trim(); if (tt) return { name: tt, src: "svg-title" }; }
    if (NAME_FROM_CONTENT.has(role) || t === "a" || t === "button" || t === "summary") { const c = textOf(e); if (c) return { name: c, src: "content" }; }
    const ti = attr(e, "title"); if (ti && ti.trim()) return { name: ti.trim(), src: "title" };
    const ph = attr(e, "placeholder"); if (ph && ph.trim()) return { name: ph.trim(), src: "placeholder" };
    return { name: "", src: "" };
  };
  const nativeFocusable = (e) => {
    const t = e.tagName.toLowerCase();
    if (e.disabled) return false;
    if (t === "a" || t === "area") return e.hasAttribute("href");
    if (t === "input") return e.type !== "hidden";
    return ["button", "select", "textarea", "summary", "iframe"].includes(t) || e.isContentEditable === true;
  };
  const selectorOf = (e) => {
    const parts = [];
    for (let p = e, i = 0; p && p.nodeType === 1 && i < 4; p = p.parentElement, i++) {
      let s = p.tagName.toLowerCase();
      if (p.id) { s += "#" + p.id; parts.unshift(s); break; }
      const cls = [...p.classList].filter((c) => !/^\d|^css-|^_/.test(c)).slice(0, 2).join(".");
      if (cls) s += "." + cls;
      const did = p.dataset && (p.dataset.dockId || p.dataset.testid); if (did) s += `[data-id=${did}]`;
      parts.unshift(s);
    }
    return parts.join(" > ");
  };
  const layersOf = (e) => {
    // Lớp nền từ gần chữ nhất ra xa; dừng khi gặp lớp đặc (alpha = 1). Có ảnh nền/gradient/backdrop-filter ⇒ không đo được.
    const layers = []; let unknown = null; let opacity = 1;
    for (let p = e; p && p.nodeType === 1; p = p.parentElement) {
      const s = cs(p);
      opacity *= parseFloat(s.opacity || "1");
      const bi = s.backgroundImage;
      if (bi && bi !== "none") { unknown = unknown || "background-image"; }
      const bg = s.backgroundColor;
      layers.push(bg);
      const m = /rgba?\(\s*[\d.]+[\s,]+[\d.]+[\s,]+[\d.]+(?:\s*[,/]\s*([\d.]+%?))?\s*\)/.exec(bg);
      const a = m ? (m[1] === undefined ? 1 : m[1].endsWith("%") ? parseFloat(m[1]) / 100 : +m[1]) : 1;
      if (a >= 1 || unknown) break;
    }
    return { layers, unknown, opacity };
  };

  const els = [];
  const idCount = new Map();
  for (const e of document.querySelectorAll("*")) { if (e.id) idCount.set(e.id, (idCount.get(e.id) || 0) + 1); }
  for (const e of document.body.querySelectorAll("*")) {
    if (SKIP_TAGS.has(e.tagName.toUpperCase()) || e.namespaceURI === "http://www.w3.org/2000/svg" && e.tagName.toLowerCase() !== "svg") continue;
    if (!rendered(e)) continue;
    const ariaHidden = hiddenByAria(e);
    const role = roleOf(e);
    const t = e.tagName.toLowerCase();
    const tabindexAttr = attr(e, "tabindex");
    const ti = tabindexAttr === null ? null : parseInt(tabindexAttr, 10);
    const focusable = (nativeFocusable(e) && !(ti !== null && ti < 0)) || (ti !== null && ti >= 0 && !e.disabled);
    const s = cs(e);
    const own = [...e.childNodes].filter((n) => n.nodeType === 3).map((n) => n.nodeValue).join("").replace(/\s+/g, " ").trim();
    const r = e.getBoundingClientRect();
    const interactive = !!role && INTERACTIVE_ROLES.has(role) || nativeFocusable(e) || (ti !== null && ti >= 0);
    const rec = {
      sel: selectorOf(e), tag: t, role, ariaHidden, interactive, focusable, disabled: !!e.disabled || attr(e, "aria-disabled") === "true", tabindex: ti,
      rect: [Math.round(r.x), Math.round(r.y), Math.round(r.width), Math.round(r.height)],
      aria: {}, id: e.id || "", cursor: s.cursor,
    };
    for (const n of ["aria-expanded", "aria-selected", "aria-checked", "aria-pressed", "aria-controls", "aria-labelledby", "aria-describedby", "aria-haspopup", "aria-current", "aria-live", "aria-valuenow", "aria-valuemin", "aria-valuemax", "aria-modal", "aria-label", "aria-orientation", "aria-activedescendant", "aria-owns"]) { const v = attr(e, n); if (v !== null) rec.aria[n] = v; }
    if (!ariaHidden) { const nm = nameOf(e, role); rec.name = nm.name; rec.nameSrc = nm.src; }
    if (rec.aria["aria-controls"] || rec.aria["aria-labelledby"] || rec.aria["aria-describedby"] || rec.aria["aria-owns"] || rec.aria["aria-activedescendant"]) {
      rec.refs = {};
      for (const n of ["aria-controls", "aria-labelledby", "aria-describedby", "aria-owns", "aria-activedescendant"]) if (rec.aria[n]) rec.refs[n] = rec.aria[n].split(/\s+/).map((id) => !!document.getElementById(id));
    }
    // Con của phần tử tương tác thừa hưởng cursor:pointer nhưng không phải điểm bấm riêng.
    // cursor kế thừa: chỉ phần tử TẠO RA con trỏ bàn tay (cha không phải pointer) mới là điểm bấm.
    // Thành phần vô hiệu hóa được WCAG miễn tương phản (1.4.3 "inactive component").
    rec.inDisabled = !!e.closest(":disabled, [aria-disabled=true], .is-disabled, fieldset:disabled");
    rec.cursorInherited = !!e.parentElement && getComputedStyle(e.parentElement).cursor === "pointer";
    rec.inInteractive = !!e.parentElement?.closest("button, a[href], [role=button], [role=tab], [role=menuitem], [role=checkbox], [role=switch], [role=radio], [role=option], [role=link], label, summary, select, [tabindex]");
    if (own && !ariaHidden) {
      const { layers, unknown, opacity } = layersOf(e);
      // Chữ tô bằng gradient (background-clip:text, -webkit-text-fill-color:transparent): màu chữ thật không đọc được từ `color`.
      const fill = s.webkitTextFillColor;
      const fillTransparent = !!fill && /rgba?\(\s*0\s*,\s*0\s*,\s*0\s*,\s*0\s*\)|transparent/.test(fill);
      rec.text = own.slice(0, 40); rec.fg = fill && !fillTransparent ? fill : s.color; rec.layers = layers; rec.bgUnknown = unknown || (fillTransparent ? "text-fill-transparent" : null); rec.opacity = opacity;
      rec.fontPx = parseFloat(s.fontSize); rec.weight = parseInt(s.fontWeight, 10) || 400;
    }
    els.push(rec);
  }
  const dups = [...idCount.entries()].filter(([, n]) => n > 1).map(([id, n]) => ({ id, n }));
  return { url: location.href.split("/").slice(-2).join("/"), title: document.title, lang: document.documentElement.lang, scheme: document.documentElement.dataset.scheme ?? "", vw: innerWidth, vh: innerHeight, dups, els };
}
export const collectSource = () => `(${collectInPage.toString()})()`;

// ----------------------------------------------------------------------------------------------- luật (thuần)
/** Vai trò ARIA hợp lệ thường gặp (bản rút gọn của WAI-ARIA 1.2); vai trò ngoài danh sách bị báo là "không rõ". */
export const KNOWN_ROLES = new Set("alert alertdialog application article banner button cell checkbox columnheader combobox complementary contentinfo definition dialog directory document feed figure form generic grid gridcell group heading img link list listbox listitem log main marquee math menu menubar menuitem menuitemcheckbox menuitemradio meter navigation none note option presentation progressbar radio radiogroup region row rowgroup rowheader scrollbar search searchbox separator slider spinbutton status switch tab table tablist tabpanel term textbox timer toolbar tooltip tree treegrid treeitem".split(" "));
/** Thuộc tính ARIA bắt buộc theo vai trò. */
export const REQUIRED_ARIA = { tab: ["aria-selected"], checkbox: ["aria-checked"], switch: ["aria-checked"], radio: ["aria-checked"], combobox: ["aria-expanded"], slider: ["aria-valuenow"], progressbar: [], menuitemcheckbox: ["aria-checked"], menuitemradio: ["aria-checked"] };
/** Mức nghiêm trọng: critical = luôn làm hỏng ca kiểm; serious = so với đường cơ sở đã chốt; minor = chỉ báo. */
export const SEVERITY = { "no-name": "critical", "dup-id": "critical", "bad-role": "critical", "dangling-ref": "critical", "no-lang": "critical", "no-title": "minor", "required-aria": "serious", "contrast": "serious", "clickable-not-focusable": "serious", "tiny-target": "minor", "positive-tabindex": "serious", "placeholder-only": "serious", "focusable-hidden": "serious" };

/**
 * @param {object} raw  kết quả collectInPage
 * @param {object} [o]  { minTarget: 24 (px, WCAG 2.2 AA 2.5.8), backdrops }
 * @returns {{rule:string,severity:string,sel:string,detail:string}[]}
 */
/** Nền "canvas" phía sau lớp trong suốt cuối cùng: theo giao diện (tối ⇒ đen, sáng ⇒ trắng). Island kính được coi là tối. */
export const backdropsFor = (scheme) => (scheme === "light" ? [{ r: 255, g: 255, b: 255, a: 1 }] : [{ r: 0, g: 0, b: 0, a: 1 }]);

export function evaluate(raw, { minTarget = 24, backdrops, checkDocument = true } = {}) {
  backdrops = backdrops ?? backdropsFor(raw.scheme);
  const out = [];
  const add = (rule, sel, detail) => out.push({ rule, severity: SEVERITY[rule] ?? "minor", sel, detail });
  if (checkDocument) {
    if (!raw.lang) add("no-lang", "html", "thiếu thuộc tính lang trên <html>");
    if (!raw.title || !raw.title.trim()) add("no-title", "title", "tài liệu không có tiêu đề");
  }
  for (const d of raw.dups ?? []) add("dup-id", "#" + d.id, `id lặp ${d.n} lần`);
  for (const e of raw.els) {
    if (e.ariaHidden) { if (e.focusable && !e.disabled) add("focusable-hidden", e.sel, "phần tử nhận Tab nằm trong vùng aria-hidden/inert"); continue; }
    if (e.role && !KNOWN_ROLES.has(e.role)) add("bad-role", e.sel, `vai trò không hợp lệ: ${e.role}`);
    if (e.interactive && !e.disabled && !e.name) add("no-name", e.sel, `${e.role || e.tag} không có tên truy cập`);
    if (e.interactive && !e.name && e.disabled) { /* nút bị vô hiệu không tên: vẫn nên có tên nhưng không phải lỗi chặn */ }
    if (e.nameSrc === "placeholder" && !e.aria["aria-label"]) add("placeholder-only", e.sel, "ô nhập chỉ có placeholder làm tên (biến mất khi gõ)");
    // Phần tử HTML gốc (input/select/textarea) đã có trạng thái nội tại; chỉ đòi thuộc tính ARIA cho phần tử tự gán vai trò.
    if (!["input", "select", "textarea", "progress", "meter"].includes(e.tag)) for (const a of REQUIRED_ARIA[e.role] ?? []) if (!(a in e.aria)) add("required-aria", e.sel, `${e.role} thiếu ${a}`);
    // aria-controls trỏ vào vùng chưa dựng khi đang thu gọn (aria-expanded="false") là mẫu hợp lệ (axe cũng miễn).
    for (const [k, v] of Object.entries(e.refs ?? {})) v.forEach((ok, i) => { if (!ok && !(k === "aria-controls" && e.aria["aria-expanded"] === "false")) add("dangling-ref", e.sel, `${k} trỏ tới id không tồn tại (#${i + 1})`); });
    if (e.tabindex !== null && e.tabindex > 0) add("positive-tabindex", e.sel, `tabindex=${e.tabindex} làm rối thứ tự Tab`);
    if (e.interactive && e.focusable && !e.disabled && (e.rect[2] < minTarget || e.rect[3] < minTarget)) add("tiny-target", e.sel, `vùng bấm ${e.rect[2]}×${e.rect[3]} px < ${minTarget}`);
    if (e.cursor === "pointer" && !e.cursorInherited && !e.interactive && !e.focusable && !e.inInteractive && e.tag !== "label") add("clickable-not-focusable", e.sel, "trỏ chuột dạng bàn tay nhưng không thể nhận Tab/không có vai trò (nghi vấn: thao tác chỉ bằng chuột)");
    if (e.text && e.fg && !e.bgUnknown && !e.inDisabled) {
      const r = textContrast({ color: e.fg, layers: e.layers, opacity: e.opacity }, backdrops);
      if (r) {
        const need = isLargeText(e.fontPx, e.weight) ? 3 : 4.5;
        if (r.ratio < need) add("contrast", e.sel, `"${e.text}" ${r.ratio.toFixed(2)}:1 < ${need}:1 (chữ ${e.fontPx}px/${e.weight})`);
      }
    }
  }
  return out;
}
/** Thống kê: số phần tử nhìn thấy, tương tác, có tên; số đo tương phản đã tính và số bị bỏ qua (nền ảnh). */
export function stats(raw, { backdrops } = {}) {
  backdrops = backdrops ?? backdropsFor(raw.scheme);
  let visible = 0, interactive = 0, named = 0, text = 0, measured = 0, unmeasured = 0, minRatio = Infinity;
  for (const e of raw.els) {
    if (e.ariaHidden) continue;
    visible++;
    if (e.interactive) { interactive++; if (e.name) named++; }
    if (e.text && e.fg) { text++; if (e.inDisabled) { /* miễn */ } else if (e.bgUnknown) unmeasured++; else { const r = textContrast({ color: e.fg, layers: e.layers, opacity: e.opacity }, backdrops); if (r) { measured++; minRatio = Math.min(minRatio, r.ratio); } else unmeasured++; } }
  }
  return { visible, interactive, named, text, measured, unmeasured, minRatio: Number.isFinite(minRatio) ? minRatio : null };
}

// ----------------------------------------------------------------------------------------------- đường cơ sở
/** Khóa ổn định của một phát hiện (bỏ chỉ số nth để không vỡ khi thứ tự thay đổi). */
export const findingKey = (ctx, f) => `${ctx}|${f.rule}|${f.sel}`;
/** Chia phát hiện thành mới (không có trong đường cơ sở) và đã biết. `baseline` = mảng khóa. */
export function diffBaseline(ctx, findings, baseline) {
  const known = new Set(baseline ?? []);
  const fresh = [], old = [];
  for (const f of findings) (known.has(findingKey(ctx, f)) ? old : fresh).push(f);
  return { fresh, old };
}

// ----------------------------------------------------------------------------------------------- bàn phím (lái qua CDP)
/** Biểu thức trong trang: mô tả phần tử đang giữ focus (+ có dấu hiệu focus nhìn thấy không). */
export const DESCRIBE_FOCUS = `(() => {
  const e = document.activeElement;
  if (!e || e === document.body || e === document.documentElement) return { body: true };
  const cs = (x) => getComputedStyle(x);
  const sig = (x) => { const s = cs(x); return [s.outlineStyle, s.outlineWidth, s.outlineColor, s.boxShadow, s.borderColor, s.backgroundColor, s.color, s.transform, s.opacity, s.filter].join("|"); };
  const chain = (x) => { const a = [x]; for (let p = x.parentElement, i = 0; p && i < 3; p = p.parentElement, i++) a.push(p); return a; };
  const sigAll = (x) => chain(x).map(sig).join("||");
  const withFocus = sigAll(e);
  const s = cs(e);
  const outline = s.outlineStyle !== "none" && parseFloat(s.outlineWidth) > 0 && !/rgba?\\([^)]*,\\s*0\\)/.test(s.outlineColor);
  const shadow = s.boxShadow && s.boxShadow !== "none";
  // So với trạng thái không focus (blur rồi focus lại): thay đổi bất kỳ ở viền/bóng/nền/màu = có dấu hiệu.
  e.blur(); const without = sigAll(e); e.focus({ focusVisible: true });
  const r = e.getBoundingClientRect();
  const roleAttr = e.getAttribute("role");
  const label = e.getAttribute("aria-label") || (e.innerText || e.value || e.getAttribute("title") || "").trim().replace(/\\s+/g, " ").slice(0, 40);
  return { body: false, tag: e.tagName.toLowerCase(), role: roleAttr || "", name: label, id: e.id || "", cls: (e.className && e.className.baseVal === undefined ? String(e.className) : "").slice(0, 40), dock: e.dataset ? (e.dataset.dockId || "") : "", rect: [Math.round(r.x), Math.round(r.y), Math.round(r.width), Math.round(r.height)], ring: outline || shadow || withFocus !== without, outline, shadow: !!shadow, inView: r.bottom > 0 && r.right > 0 && r.top < innerHeight && r.left < innerWidth };
})()`;

/**
 * Đi Tab từ đầu tài liệu, ghi lại từng điểm dừng. `press(name,{shift})` và `describe()` do kịch bản cung cấp.
 * Dừng khi: quay lại điểm đã gặp (vòng), rơi ra thân trang, kẹt (cùng phần tử liên tiếp) hoặc hết `max`.
 * @returns {{stops: object[], end: "cycle"|"body"|"trap"|"max", trap?: object}}
 */
export async function tabSequence({ press, describe, max = 80, settle = async () => {} }) {
  const stops = [];
  const seen = new Set();
  let prevKey = null;
  for (let i = 0; i < max; i++) {
    await press("Tab"); await settle();
    const d = await describe();
    if (d.body) return { stops, end: "body" };
    const key = [d.tag, d.id, d.dock, d.name, d.rect.join(",")].join("|");
    if (key === prevKey) return { stops, end: "trap", trap: d };
    if (seen.has(key)) return { stops, end: "cycle" };
    seen.add(key); prevKey = key;
    stops.push(d);
  }
  return { stops, end: "max" };
}

/** Phát hiện về chuỗi Tab (thuần): kẹt bàn phím, điểm dừng không tên, không có dấu hiệu focus, nằm ngoài khung nhìn. */
export function evaluateTabs(seq, { minStops = 1 } = {}) {
  const out = [];
  const add = (rule, sel, detail, severity) => out.push({ rule, severity, sel, detail });
  if (seq.end === "trap") add("keyboard-trap", seq.trap?.name || seq.trap?.tag || "?", "Tab không rời khỏi phần tử này (kẹt bàn phím)", "critical");
  if (seq.stops.length < minStops) add("no-tab-stops", "document", `chỉ ${seq.stops.length} điểm dừng Tab (cần ≥ ${minStops})`, "critical");
  for (const s of seq.stops) {
    const sel = `${s.tag}${s.dock ? "[data-id=" + s.dock + "]" : s.id ? "#" + s.id : s.cls ? "." + s.cls.split(" ")[0] : ""}`;
    if (!s.name) add("tab-stop-no-name", sel, "điểm dừng Tab không có tên", "critical");
    if (!s.ring) add("no-focus-indicator", sel, "không thấy dấu hiệu focus (viền/bóng/đổi màu) khi nhận Tab", "serious");
    if (!s.inView) add("tab-stop-offscreen", sel, "phần tử nhận focus nằm ngoài khung nhìn", "serious");
  }
  return out;
}
