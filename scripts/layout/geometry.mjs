// Phân tích bố cục THUẦN (không DOM, không Node API): nhận cây hộp bao do collect.mjs thu trong trang, trả danh sách lỗi.
// Kiểm thử bằng số liệu giả: tests/island-css/layout-geometry.test.ts. Đơn vị: px CSS (không phụ thuộc DPR).
//
// Các luật (mỗi luật có mã `kind`):
//  - overlap   : hai mục nội dung (chữ / icon / hộp có nền-viền) KHÔNG phải tổ tiên của nhau mà hộp bao giao nhau. Bỏ qua khi một trong hai có
//                `data-overlap-ok="<lý do>"` (hoặc nằm trong phần tử có thuộc tính đó).
//  - tight     : hai mục anh em cùng hàng (flex/grid) cách nhau < MIN_GAP (dính sát). Bỏ qua với `data-gap-ok`.
//  - wide      : khoảng cách giữa hai mục liền kề của một hàng thuộc RULES vượt `max` (khoảng trống bất thường).
//  - outside   : mục nội dung tràn ra ngoài khung island.
//  - edge      : mục nội dung chạm mép trái/phải khung (< MIN_EDGE). Bỏ qua với `data-edge-ok`.
//  - clipped   : chữ bị cắt cứng (overflow ẩn, không có dấu …).
//  - misaligned: hai mục cùng hàng lệch tâm dọc > MAX_MISALIGN.
//  - edge-align: các khối rộng trong một tab lệch mép trái/phải so với nhau (> EDGE_ALIGN).
//  - squeezed  : chữ bị ép còn (gần) 0 px bề rộng nên biến mất hẳn (không kịp hiện một ký tự và dấu …). Mục cố ý thu gọn có `data-clip-ok`.
//  - unscaled  : chữ không lớn theo Cài đặt › Giao diện (--ai-text-scale): ở chữ 200% mà cỡ chữ quy về 100% còn dưới MIN_FS.
//  - offcenter : cụm nội dung của viên thuốc lệch giữa > MAX_OFFCENTER (khi không có huy hiệu neo bên ngoài).

export const MIN_GAP = 3;
export const MIN_EDGE = 6;
export const MAX_MISALIGN = 3;
export const MAX_OFFCENTER = 3;
/** Cỡ chữ nhỏ nhất (px ở chữ 100%) của mọi dòng chữ trong island. */
export const MIN_FS = 8;
/** Con số nằm trong hình có đường kính cố định (vòng đếm, huy hiệu dock) và chữ cái thay ảnh bìa nhạc (là hình, không phải chữ để đọc) có trần cỡ chữ để không tràn khỏi hình: không xét luật unscaled. */
export const CAPPED = ["ros-n", "badge-n", "rr-n", "inb-badge", "cover"];
/** Phần đệm bớt đi so với chữ (sp-3) khi một hình bo tròn đồng tâm nằm ở đầu viên. */
export const ROUND_END = { "ros-ring": 6, "inb-pill": 6, "ros-chip": 6, cover: 6, "app-icon": 6, "src-ic": 6, "pill-lead": 6, "pill-sender": 6 };
/** Luật khoảng cách theo lớp của hàng (bộ chọn đơn giản: tên lớp). `max` = khoảng cách tối đa giữa hai mục liền kề. */
export const RULES = [
  // Một icon: icon nơi agent chạy ở một đầu, vòng số ở đầu kia của viên 112 px (112 − 2×6 − 2×24 = 52; hình agent 16 px trong ô 24 thì 56). Phải đứng trước "pill".
  { cls: "has-lead", min: 4, max: 56 },
  // `pairMax`: hàng đúng HAI mục đứng ở hai đầu viên 112 px (vòng + trăng: 112 − 6 − 12 − 24 − 14 = 56). Ba mục trở lên thì phải dồn sát.
  { cls: "pill", min: 4, max: 20, pairMax: 58 },
  { cls: "ros-badge", min: 2, max: 10 },
  { cls: "pl", min: 3, max: 14 },
  { cls: "pr", min: 3, max: 14 },
  { cls: "pill-count", min: 2, max: 8 },
];

const right = (r) => r.x + r.w;
const bottom = (r) => r.y + r.h;
const inter = (a, b, s = 0.75) => {
  const w = Math.min(right(a), right(b)) - Math.max(a.x, b.x) - 2 * s;
  const h = Math.min(bottom(a), bottom(b)) - Math.max(a.y, b.y) - 2 * s;
  return w > 0 && h > 0 ? { w, h } : null;
};
const hasCls = (label, cls) => label.split(".").slice(1).includes(cls);

/** Chuẩn bị chỉ mục: con, tổ tiên, "có nội dung nhìn thấy". */
function index(nodes) {
  const kids = nodes.map(() => []);
  for (const n of nodes) if (n.parent >= 0) kids[n.parent].push(n.id);
  const anc = nodes.map((n) => { const a = new Set(); for (let p = n.parent; p >= 0; p = nodes[p].parent) a.add(p); return a; });
  const vis = new Array(nodes.length).fill(false);
  const mark = (id) => { const n = nodes[id]; let v = n.hasText || n.icon || n.paint; for (const k of kids[id]) if (mark(k)) v = true; vis[id] = v; return v; };
  if (nodes.length) mark(0);
  return { kids, anc, vis };
}

/** Mục nội dung dùng cho kiểm tra chồng lấn: chữ (hộp chữ sát), icon, hộp có nền/viền. */
function contentItems(nodes) {
  const items = [];
  for (const n of nodes) {
    if (n.id === 0 || n.opacity < 0.05) continue;
    if (n.hasText && n.tr) items.push({ id: n.id, kind: "text", rect: n.tr });
    if (n.icon) items.push({ id: n.id, kind: "icon", rect: n.rect });
    else if (n.paint && n.rect.w >= 3 && n.rect.h >= 3) items.push({ id: n.id, kind: "box", rect: n.rect });
  }
  return items;
}

export function findOverlaps(nodes, ix = index(nodes)) {
  const items = contentItems(nodes);
  const found = [];
  for (let i = 0; i < items.length; i++) {
    for (let j = i + 1; j < items.length; j++) {
      const a = items[i], b = items[j];
      if (a.id === b.id) continue; // chữ và hộp của cùng một phần tử
      if (ix.anc[a.id].has(b.id) || ix.anc[b.id].has(a.id)) continue;
      const A = nodes[a.id], B = nodes[b.id];
      // `data-overlap-ok="<lý do>"`: miễn mọi cặp. `data-overlap-ok="own:<lý do>"`: chỉ miễn với mục CÙNG phần tử cha (huy hiệu bám góc icon của chính nút).
      const ok = (X) => X.okOverlap && (!X.okOverlap.startsWith("own:") || A.parent === B.parent);
      if (ok(A) || ok(B)) continue;
      // Hộp chữ (Range) cao theo font chứ không theo line-height: hai dòng sát nhau có thể chạm vài phần mười px, nên chữ-với-chữ nới dung sai.
      const x = inter(a.rect, b.rect, a.kind === "text" && b.kind === "text" ? 2 : 0.75);
      if (x) {
        // Cùng một cặp phần tử có thể giao nhau ở nhiều dạng (hộp×hộp, chữ×hộp…): chỉ giữ dạng giao lớn nhất.
        const prev = found.find((q) => q.a === a.id && q.b === b.id);
        if (!prev) found.push({ a: a.id, b: b.id, w: +x.w.toFixed(1), h: +x.h.toFixed(1) });
        else if (x.w * x.h > prev.w * prev.h) { prev.w = +x.w.toFixed(1); prev.h = +x.h.toFixed(1); }
      }
    }
  }
  // Giữ cặp ngoài cùng: bỏ cặp (a,b) nếu có cặp khác (a',b') với a' là tổ tiên-hoặc-chính a và b' là tổ tiên-hoặc-chính b.
  const key = (p) => `${p.a}|${p.b}`;
  const set = new Set(found.map(key));
  const self = (id) => [id, ...ix.anc[id]];
  const out = found.filter((p) => !self(p.a).some((x) => self(p.b).some((y) => (x !== p.a || y !== p.b) && (set.has(`${x}|${y}`) || set.has(`${y}|${x}`)))));
  const near = (id) => { const q = nodes[nodes[id].parent]; return q ? q.label : ""; };
  return out.map((p) => ({ kind: "overlap", a: `${nodes[p.a].label}@${near(p.a)}`, b: `${nodes[p.b].label}@${near(p.b)}`, w: p.w, h: p.h, ids: [p.a, p.b], ra: nodes[p.a].rect, rb: nodes[p.b].rect }));
}

/** Nhóm các phần con thành hàng (theo tâm dọc) rồi sắp theo x. */
function rowsOf(kidNodes) {
  const sorted = [...kidNodes].sort((p, q) => p.rect.y + p.rect.h / 2 - (q.rect.y + q.rect.h / 2));
  const rows = [];
  for (const k of sorted) {
    const cy = k.rect.y + k.rect.h / 2;
    const row = rows.find((r) => Math.abs(r.cy - cy) <= Math.max(k.rect.h, r.h) * 0.5);
    if (row) { row.items.push(k); row.cy = (row.cy * (row.items.length - 1) + cy) / row.items.length; row.h = Math.max(row.h, k.rect.h); }
    else rows.push({ cy, h: k.rect.h, items: [k] });
  }
  return rows.map((r) => r.items.sort((p, q) => p.rect.x - q.rect.x));
}

export function findGaps(nodes, ix = index(nodes)) {
  const out = [];
  for (const n of nodes) {
    if (!/flex|grid/.test(n.display)) continue;
    if (n.dir === "column" || n.dir === "column-reverse") continue;
    const kids = ix.kids[n.id].map((k) => nodes[k]).filter((k) => k.position !== "absolute" && k.position !== "fixed" && ix.vis[k.id] && k.vb && k.vb.w > 0.5 && k.vb.h > 0.5).map((k) => ({ ...k, rect: k.vb }));
    if (kids.length < 2) continue;
    const rule = RULES.find((r) => hasCls(n.label, r.cls));
    for (const row of rowsOf(kids)) {
      for (let i = 0; i + 1 < row.length; i++) {
        const p = row[i], q = row[i + 1];
        const gap = Math.round((q.rect.x - right(p.rect)) * 10) / 10; // tọa độ thu được đã làm tròn 0,01 px: đúng 3 px có thể ra 2,99
        const where = `${n.label} › ${p.label} ↔ ${q.label}`;
        // Vạch/chấm trang trí dày đặc (sóng âm, vòng xoay) có khoảng cách nhỏ theo thiết kế: không xét.
        const bare = (k) => !k.hasText && !k.icon && ix.kids[k.id].length === 0 && k.rect.w <= 8;
        if (bare(p) && bare(q)) continue;
        const min = rule?.min ?? MIN_GAP;
        if (gap < min && gap >= -0.5 && !n.okGap && !p.okGap && !q.okGap) out.push({ kind: "tight", where, gap: +gap.toFixed(1), min, ids: [p.id, q.id] });
        const max = rule && row.length === 2 && rule.pairMax ? rule.pairMax : rule?.max;
        if (rule && gap > max && !n.okGap) out.push({ kind: "wide", where, gap: +gap.toFixed(1), max, ids: [p.id, q.id] });
      }
    }
  }
  return out;
}

export function findBounds(nodes, frame, ix = index(nodes)) {
  const out = [];
  for (const it of contentItems(nodes)) {
    const n = nodes[it.id];
    if (it.kind === "box" && n.rect.w * n.rect.h > frame.w * frame.h * 0.5) continue;
    const r = it.rect;
    if (r.x < frame.x - 0.5 || right(r) > right(frame) + 0.5 || r.y < frame.y - 0.5 || bottom(r) > bottom(frame) + 0.5) {
      if (!n.okEdge) out.push({ kind: "outside", where: n.label, rect: r, frame });
    } else if (it.kind !== "box" && !n.okEdge && (r.x - frame.x < MIN_EDGE || right(frame) - right(r) < MIN_EDGE)) {
      out.push({ kind: "edge", where: n.label, left: +(r.x - frame.x).toFixed(1), right: +(right(frame) - right(r)).toFixed(1) });
    }
  }
  return out;
}

export function findClipped(nodes) {
  const out = [];
  for (const n of nodes) {
    if (!n.hasText || n.okClip) continue;
    const clips = n.ox === "hidden" || n.ox === "clip";
    // text-overflow không có tác dụng với chữ nằm trực tiếp trong khung flex/grid: chữ bị cắt cứng dù CSS có ghi "ellipsis".
    const dots = n.tov === "ellipsis" && !/flex|grid/.test(n.display);
    if (clips && n.sw > n.cw + 1 && !dots && n.cw > 0) out.push({ kind: "clipped", where: n.label, scroll: n.sw, client: n.cw });
    if ((n.oy === "hidden" || n.oy === "clip") && !n.clamp && n.sh > n.ch + 2 && n.ch > 0) out.push({ kind: "clipped", where: `${n.label} (dọc)`, scroll: n.sh, client: n.ch });
  }
  return out;
}

/** Chữ bị ép mất hẳn: `squeezed` do collect.mjs thu riêng (hộp rộng ~0 không có mặt trong `nodes`). */
export const findSqueezed = (list = []) => list.map((q) => ({ kind: "squeezed", where: `${q.label}@${q.near}`, client: q.cw, scroll: q.sw }));

/** Chữ không theo cỡ chữ người dùng đặt. `scale` = 1 thì không xét được. */
export function findUnscaled(nodes, scale = 1) {
  if (!(scale > 1)) return [];
  return nodes.filter((n) => n.hasText && n.fs > 0 && n.fs / scale < MIN_FS && !CAPPED.some((c) => hasCls(n.label, c))).map((n) => ({ kind: "unscaled", where: n.label, fs: n.fs }));
}

/** Mục truncated (có dấu …): thông tin, không phải lỗi. */
export function listTruncated(nodes) {
  return nodes.filter((n) => n.hasText && n.tov === "ellipsis" && (n.ox === "hidden" || n.ox === "clip") && n.sw > n.cw + 1).map((n) => n.label);
}

export function findMisaligned(nodes, ix = index(nodes)) {
  const out = [];
  for (const n of nodes) {
    if (!/flex|grid/.test(n.display) || n.dir === "column" || n.okAlign) continue;
    const kids = ix.kids[n.id].map((k) => nodes[k]).filter((k) => k.position !== "absolute" && k.position !== "fixed" && ix.vis[k.id] && k.vb && k.vb.h <= 44 && k.vb.w > 0.5 && !k.okAlign).map((k) => ({ ...k, orect: k.rect, rect: k.vb }));
    for (const row of rowsOf(kids)) {
      if (row.length < 2) continue;
      // Mục bị khung cuộn cắt (cảnh có chiều cao giới hạn) thì tâm đo được không phải tâm thật: bỏ qua, cảnh expfull-* đo bản không cắt.
      if (row.some((k) => k.full && k.full.h - k.orect.h > 1)) continue;
      const cs = row.map((k) => k.rect.y + k.rect.h / 2);
      const spread = Math.max(...cs) - Math.min(...cs);
      // Chữ trần đo bằng hộp chữ sát nét nên tâm lệch tới ~1px so với hộp viền của ô chọn/nút cạnh nó.
      const tol = row.some((k) => !k.paint && !k.icon) ? MAX_MISALIGN + 1 : MAX_MISALIGN;
      if (spread > tol) out.push({ kind: "misaligned", where: `${n.label} › ${row.map((k) => k.label).join(" | ")}`, spread: +spread.toFixed(1), ids: row.map((k) => k.id) });
    }
  }
  return out;
}

/** Cụm nội dung của viên thuốc phải nằm giữa vùng nội dung (đệm hai bên bằng nhau) trừ khi `data-center-ok`. */
export function findOffCenter(nodes, ix = index(nodes)) {
  const out = [];
  for (const n of nodes) {
    if (!hasCls(n.label, "pill") || n.tag !== "button") continue;
    const kids = ix.kids[n.id].map((k) => nodes[k]).filter((k) => k.position !== "absolute" && k.position !== "fixed" && ix.vis[k.id] && k.vb).map((k) => ({ ...k, rect: k.vb }));
    if (!kids.length) continue;
    // Huy hiệu/chấm neo tuyệt đối nằm trong viên thuốc (ngoài luồng) chiếm một vùng đệm: căn giữa trong phần còn lại.
    const decos = nodes.filter((k) => k.id !== n.id && !ix.anc[k.id].has(n.id) && !ix.anc[n.id].has(k.id) && k.position === "absolute" && ix.vis[k.id] && inter(k.rect, n.rect, 0));
    let lo = n.rect.x, hi = right(n.rect);
    const mid = n.rect.x + n.rect.w / 2;
    for (const d of decos) { if (d.rect.x + d.rect.w / 2 > mid) hi = Math.min(hi, d.rect.x); else lo = Math.max(lo, right(d.rect)); }
    // Vòng đếm / huy hiệu hộp thư ở đầu viên đồng tâm với đầu tròn nên cố ý sát mép hơn chữ: cộng phần chênh trước khi so hai bên.
    const round = nodes.flatMap((k) => { const c = ix.vis[k.id] && ix.anc[k.id].has(n.id) && Object.keys(ROUND_END).find((x) => hasCls(k.label, x)); return c ? [{ rect: k.rect, inset: ROUND_END[c] }] : []; });
    const first = kids.reduce((a, k) => (k.rect.x < a.rect.x ? k : a)), last = kids.reduce((a, k) => (right(k.rect) > right(a.rect) ? k : a));
    const l = first.rect.x - lo + (round.find((k) => Math.abs(k.rect.x - first.rect.x) < 2)?.inset ?? 0);
    const r = hi - right(last.rect) + (round.find((k) => Math.abs(right(k.rect) - right(last.rect)) < 2)?.inset ?? 0);
    if (Math.abs(l - r) > MAX_OFFCENTER && !n.okGap) out.push({ kind: "offcenter", where: n.label, left: +l.toFixed(1), right: +r.toFixed(1) });
  }
  return out;
}

/**
 * Lề của các khối rộng gần hết bề ngang trong một tab: mọi con trực tiếp của vùng cuộn (.scroll) rộng ≥ 80% bề ngang vùng cuộn phải có
 * cùng mép trái và mép phải (sai số ≤ EDGE_ALIGN). Khối cố ý thụt vào có `data-edge-ok`.
 */
export const EDGE_ALIGN = 1.5;
export function findEdgeAlign(nodes, ix = index(nodes)) {
  const out = [];
  for (const sc of nodes) {
    if (!hasCls(sc.label, "scroll") || sc.rect.w < 100) continue;
    let kids = ix.kids[sc.id].map((k) => nodes[k]).filter((k) => k.position !== "absolute" && k.rect.w > 0.5 && k.rect.h > 0.5);
    // Một lớp bọc không nền (vd .home, .agents) thì xét con của nó.
    while (kids.length === 1 && !kids[0].paint && ix.kids[kids[0].id].length > 1) kids = ix.kids[kids[0].id].map((k) => nodes[k]).filter((k) => k.position !== "absolute" && k.rect.w > 0.5 && k.rect.h > 0.5);
    const wide = kids.filter((k) => k.rect.w >= sc.rect.w * 0.8 && !k.okEdge);
    if (wide.length < 2) continue;
    const L = wide.map((k) => k.rect.x), Rr = wide.map((k) => right(k.rect));
    const spreadL = Math.max(...L) - Math.min(...L), spreadR = Math.max(...Rr) - Math.min(...Rr);
    if (spreadL > EDGE_ALIGN || spreadR > EDGE_ALIGN) {
      out.push({ kind: "edge-align", where: wide.map((k) => `${k.label}[${k.rect.x - sc.rect.x}..${+(right(k.rect) - right(sc.rect)).toFixed(1)}]`).join(" "), left: +spreadL.toFixed(1), right: +spreadR.toFixed(1) });
    }
  }
  return out;
}

/** Chạy mọi luật. `data` = kết quả của collect(). */
export function analyze(data) {
  const { nodes, frame } = data;
  const ix = index(nodes);
  const issues = [
    ...findOverlaps(nodes, ix),
    ...findGaps(nodes, ix),
    ...findBounds(nodes, frame, ix),
    ...findClipped(nodes),
    ...findSqueezed(data.squeezed),
    ...findUnscaled(nodes, data.scale),
    ...findMisaligned(nodes, ix),
    ...findOffCenter(nodes, ix),
    ...findEdgeAlign(nodes, ix),
  ];
  return { issues, truncated: listTruncated(nodes) };
}

/** Khoảng cách giữa các mục liền kề của hàng chính (để ghi số đo trước/sau vào NOTES). */
export function rowGaps(data, cls) {
  const { nodes } = data;
  const ix = index(nodes);
  const out = [];
  for (const n of nodes) {
    if (!hasCls(n.label, cls) || !/flex|grid/.test(n.display)) continue;
    const kids = ix.kids[n.id].map((k) => nodes[k]).filter((k) => k.position !== "absolute" && ix.vis[k.id] && k.vb && k.vb.w > 0.5).map((k) => ({ ...k, rect: k.vb }));
    for (const row of rowsOf(kids)) for (let i = 0; i + 1 < row.length; i++) out.push({ from: row[i].label, to: row[i + 1].label, gap: +(row[i + 1].rect.x - right(row[i].rect)).toFixed(1) });
  }
  return out;
}
