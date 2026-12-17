import { createServer, type IncomingMessage, type Server, type ServerResponse } from "node:http";
import { randomBytes, timingSafeEqual } from "node:crypto";
import { networkInterfaces } from "node:os";
import qrcode from "qrcode-generator";
import type { PermissionView } from "../core/types";
import { redact } from "../core/redact";

/** Thời gian sống của liên kết. */
export const PHONE_LIFETIME_MS = 8 * 60 * 60 * 1000;
/** Mã xác nhận bước hai cho lệnh nguy hiểm: một lần, gắn với id yêu cầu, hết hạn sau 20 giây. */
export const PHONE_CONFIRM_TTL_MS = 20_000;
const MAX_BODY = 1024;
const MAX_BAD_PER_MINUTE = 30;
const MAX_NONCES = 50;

/** Yêu cầu từ broker có thể mang `expiresAt` (hết hạn của hook). */
type Listed = PermissionView & { expiresAt?: number };

export interface PhoneBroker {
  list(): Listed[];
  /** `opts.by = "phone"` để nhật ký ghi đúng nguồn. */
  decide(id: number, decision: "allow" | "deny", opts?: { by: "phone" }): boolean;
}

const planOrQuestion = (p: PermissionView) => !!p.questions || p.tool === "ExitPlanMode" || p.tool === "AskUserQuestion";

/** Duyệt được bằng MỘT chạm từ điện thoại: không phải lệnh nguy hiểm, bị cắt (đuôi lệnh bị ẩn), câu hỏi hay kế hoạch (những thứ đó phải xem kỹ trên PC). */
export function phoneAnswerable(p: PermissionView): boolean {
  return !p.danger && !p.truncated && !planOrQuestion(p);
}

/** Lệnh nguy hiểm thấy đủ (không bị cắt, không phải câu hỏi/kế hoạch): cho phép được nhưng CHỈ qua xác nhận hai bước; từ chối thì một chạm. */
export function phoneConfirmable(p: PermissionView): boolean {
  return p.danger && !p.truncated && !planOrQuestion(p);
}

export interface PhoneItem {
  id: number;
  tool: string;
  /** Lệnh/mục tiêu đã che bí mật. */
  what: string;
  /** true = chỉ trả lời được trên máy tính (không có nút nào). */
  pc: boolean;
  danger?: true;
  /** Nhóm nguy hiểm (DangerCategory) để trang giải thích lý do. */
  reasons?: string[];
  /** Thời gian còn lại (ms) trước khi hook hết giờ; tính theo đồng hồ máy chủ để khỏi lệch giờ với điện thoại. */
  ttl?: number;
  /** Nhãn môi trường (WSL: Ubuntu, ssh: host…). */
  env?: string;
}

/** Dạng gọn gửi tới điện thoại. Lệnh luôn được che bí mật lần nữa ở đây (phòng thủ nhiều lớp). */
export function phoneView(list: Listed[], now = Date.now(), allowDanger = true): PhoneItem[] {
  return list.map((p) => {
    const what = redact(p.diff ? `${p.target}${p.added !== undefined ? ` (+${p.added}${p.removed ? ` −${p.removed}` : ""})` : ""}` : p.detail);
    return {
      id: p.id, tool: p.tool, what, pc: !phoneAnswerable(p) && !(allowDanger && phoneConfirmable(p)),
      ...(p.danger ? { danger: true as const, reasons: p.dangerInfo?.categories ?? [] } : {}),
      ...(p.expiresAt !== undefined ? { ttl: Math.max(0, p.expiresAt - now) } : {}),
      ...(p.envLabel ? { env: p.envLabel } : {}),
    };
  });
}

const isPrivate = (ip: string) =>
  /^(10\.|127\.|192\.168\.|169\.254\.|172\.(1[6-9]|2\d|3[01])\.)/.test(ip) || ip === "::1" || /^f[cd][0-9a-f]{2}:/i.test(ip) || /^fe80:/i.test(ip);

/** Chỉ nhận kết nối từ mạng nội bộ (kể cả dạng ::ffff:192.168.x.x): nếu lỡ mở cổng ra Internet cũng không dùng được. */
export function isLocalPeer(addr: string | undefined): boolean {
  if (!addr) return false;
  return isPrivate(addr.replace(/^::ffff:/i, ""));
}

/** Địa chỉ IPv4 mạng nội bộ của máy (ưu tiên 192.168 → 10 → 172.16). */
export function lanAddress(ifaces: NodeJS.Dict<import("node:os").NetworkInterfaceInfo[]> = networkInterfaces()): string | null {
  const all: string[] = [];
  for (const list of Object.values(ifaces)) for (const i of list ?? []) if (i.family === "IPv4" && !i.internal && isPrivate(i.address) && !i.address.startsWith("169.254.")) all.push(i.address);
  const rank = (a: string) => (a.startsWith("192.168.") ? 0 : a.startsWith("10.") ? 1 : 2);
  return all.sort((a, b) => rank(a) - rank(b))[0] ?? null;
}

export function qrSvg(text: string): string {
  const qr = qrcode(0, "M");
  qr.addData(text);
  qr.make();
  const n = qr.getModuleCount();
  const quiet = 3;
  let path = "";
  for (let y = 0; y < n; y++) for (let x = 0; x < n; x++) if (qr.isDark(y, x)) path += `M${x + quiet},${y + quiet}h1v1h-1z`;
  const size = n + quiet * 2;
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${size} ${size}" shape-rendering="crispEdges"><rect width="${size}" height="${size}" fill="#fff"/><path d="${path}" fill="#000"/></svg>`;
}

const tokenOk = (got: string, want: string) => {
  const a = Buffer.from(got), b = Buffer.from(want);
  return a.length === b.length && timingSafeEqual(a, b);
};

export interface PhoneLinkInfo { url: string; qr: string; expiresAt: number }

/**
 * Logic thuần của trang điện thoại (JavaScript chạy trên điện thoại, nhúng nguyên văn vào trang; test chạy lại trong `vm`).
 * `reconcile(cards, items, now, keepMs)`: hợp danh sách máy chủ với thẻ đang hiện.
 *  - yêu cầu mới → `fresh`; yêu cầu biến mất (hook hết giờ / đã trả lời ở nơi khác) → thẻ "hết hạn" (vô hiệu nút), giữ `keepMs` rồi xóa;
 *  - `until` (mốc hết hạn theo đồng hồ điện thoại) chỉ được RÚT NGẮN, nên thẻ không "sống lại" vì lần làm mới chậm.
 */
export const PHONE_CLIENT_LOGIC = `
function fmtLeft(ms){if(!(ms>0))return "0:00";var s=Math.ceil(ms/1000);return Math.floor(s/60)+":"+("0"+(s%60)).slice(-2)}
function reconcile(cards,items,now,keepMs){
var prev={},i,live={},out=[],fresh=[];
for(i=0;i<cards.length;i++)prev[cards[i].id]=cards[i];
for(i=0;i<items.length;i++){var it=items[i],c=prev[it.id];live[it.id]=1;
if(!c){c={id:it.id,stage:"idle",gone:false};fresh.push(it.id)}
c.tool=it.tool;c.what=it.what;c.pc=!!it.pc;c.danger=!!it.danger;c.reasons=it.reasons||[];c.env=it.env||"";
if(typeof it.ttl==="number"){var u=now+it.ttl;c.until=c.until?Math.min(c.until,u):u}
if(c.until&&now>=c.until&&!c.gone){c.gone=true;c.goneAt=now}
out.push(c)}
for(i=0;i<cards.length;i++){var o=cards[i];if(live[o.id])continue;
if(!o.gone){o.gone=true;o.goneAt=now}
if(now-o.goneAt<keepMs)out.push(o)}
return{cards:out,fresh:fresh}}
`;

const DANGER_LABELS = {
  vi: {
    "mass-delete": "Xóa hàng loạt", "force-push": "Ghi đè lịch sử git / bỏ thay đổi", "pipe-to-shell": "Tải rồi chạy thẳng (curl | sh)",
    "permission-change": "Đổi quyền / nâng quyền", "write-outside": "Ghi ngoài thư mục dự án", "read-secret": "Đọc khóa/bí mật",
    "network-out": "Gửi dữ liệu ra ngoài", "system-config": "Đổi cấu hình hệ thống", "obfuscated": "Lệnh bị che giấu ý định", "too-long": "Quá dài để phân tích",
  },
  en: {
    "mass-delete": "Mass delete", "force-push": "Rewrites git history / discards changes", "pipe-to-shell": "Downloads and runs code (curl | sh)",
    "permission-change": "Changes permissions / elevates", "write-outside": "Writes outside the project", "read-secret": "Reads keys/secrets",
    "network-out": "Sends data out", "system-config": "Changes system settings", "obfuscated": "Obfuscated command", "too-long": "Too long to analyze",
  },
};

/** Trang điện thoại: chỉ dùng textContent (không bao giờ innerHTML với dữ liệu của agent). */
function page(vi: boolean, base: string): string {
  const T = vi
    ? {
      title: "Agent Island", hint: "Giữ trang này mở. Làm mới mỗi 2 giây.", empty: "Chưa có yêu cầu nào.", allow: "Cho phép", deny: "Từ chối", pc: "Trả lời trên máy tính",
      gone: "Đã hết hạn hoặc đã trả lời ở nơi khác.", expired: "Đã hết hạn hoặc đã trả lời ở nơi khác. Nút đã bị vô hiệu.",
      danger: "Lệnh nguy hiểm", allowDanger: "Cho phép…", confirmAsk: "Bạn chắc chắn muốn cho phép lệnh nguy hiểm này? Hãy đọc lại lệnh ở trên.",
      confirmAllow: "Xác nhận cho phép", cancel: "Hủy", confirmExpired: "Mã xác nhận đã hết hạn. Hãy thử lại.", left: "còn {t}", newReq: "Có {n} yêu cầu đang chờ",
      notif: "Bật thông báo", notifNote: "Trình duyệt có thể chặn thông báo trên liên kết HTTP; trang vẫn rung và đổi tiêu đề khi có yêu cầu mới.", notifTitle: "Agent Island cần bạn", notifBody: "Có yêu cầu quyền đang chờ.",
    }
    : {
      title: "Agent Island", hint: "Keep this page open. Refreshes every 2 seconds.", empty: "Nothing waiting.", allow: "Allow", deny: "Deny", pc: "Answer on the PC",
      gone: "Expired or already answered elsewhere.", expired: "Expired or already answered elsewhere. Buttons are disabled.",
      danger: "Dangerous command", allowDanger: "Allow…", confirmAsk: "Are you sure you want to allow this dangerous command? Read it again above.",
      confirmAllow: "Confirm allow", cancel: "Cancel", confirmExpired: "The confirmation code expired. Try again.", left: "{t} left", newReq: "{n} request(s) waiting",
      notif: "Turn on notifications", notifNote: "Browsers may block notifications on plain HTTP links; the page still vibrates and updates its title for new requests.", notifTitle: "Agent Island needs you", notifBody: "A permission request is waiting.",
    };
  const DL = vi ? DANGER_LABELS.vi : DANGER_LABELS.en;
  return `<!doctype html><html lang="${vi ? "vi" : "en"}"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><meta name="referrer" content="no-referrer"><title>${T.title}</title><style>${STYLE}</style></head><body><main><h1>${T.title}</h1><p class="hint">${T.hint}</p><div id="live" class="sr" role="status" aria-live="polite"></div><div id="notif"></div><div id="list"></div></main><script>
var T=${JSON.stringify(T)},DL=${JSON.stringify(DL)},BASE=${JSON.stringify(base)},KEEP=8000;
${PHONE_CLIENT_LOGIC}
var cards=[],items=[],lastSig="",first=true;
var list=document.getElementById("list"),live=document.getElementById("live"),notifBox=document.getElementById("notif");
function el(t,c,x){var e=document.createElement(t);if(c)e.className=c;if(x!==undefined)e.textContent=x;return e}
function post(route,body){return fetch(BASE+route,{method:"POST",headers:{"content-type":"application/json"},body:JSON.stringify(body)})}
function pending(){return cards.filter(function(c){return !c.gone}).length}
function leftOf(c){return c.until&&!c.gone?T.left.replace("{t}",fmtLeft(c.until-Date.now())):""}
function arm(c){c.armed=false;setTimeout(function(){c.armed=true;render()},1500)}
function gone(c){c.gone=true;c.goneAt=Date.now();c.busy=false;c.stage="idle";c.nonce=undefined}
function startConfirm(c){c.busy=true;render();post("/confirm",{id:c.id}).then(function(r){
if(r.status===409){gone(c);return null}return r.ok?r.json():null}).then(function(j){c.busy=false;
if(j&&j.nonce){c.stage="confirm";c.nonce=j.nonce;c.nonceUntil=Date.now()+j.ttl;c.note="";arm(c)}render()}).catch(function(){c.busy=false;render()})}
function decide(c,d){c.busy=true;render();var b={id:c.id,decision:d};if(d==="allow"&&c.nonce)b.nonce=c.nonce;
post("/decide",b).then(function(r){
if(r.ok){cards=cards.filter(function(x){return x!==c})}
else if(r.status===403){c.busy=false;c.stage="idle";c.nonce=undefined;c.note=T.confirmExpired}
else{gone(c)}
render();refresh()}).catch(function(){c.busy=false;render()})}
function card(c){var d=el("div","card"+(c.gone?" gone":"")+(c.danger?" danger":"")+(c.busy?" busy":""));
var head=el("div","head");head.append(el("span","tool",c.tool));if(c.env)head.append(el("span","env",c.env));
var lf=el("span","left");lf.setAttribute("data-left",String(c.id));head.append(lf);d.append(head);
if(c.danger){var w=el("div","warn");w.append(el("strong","",T.danger));(c.reasons||[]).forEach(function(r){w.append(el("span","why",DL[r]||r))});d.append(w)}
d.append(el("code","what",c.what));
if(c.gone){var g=el("div","pc",T.expired);g.setAttribute("role","status");d.append(g);return d}
if(c.pc){d.append(el("div","pc",T.pc));return d}
if(c.note)d.append(el("div","note",c.note));
var row=el("div","row");
if(c.stage==="confirm"){d.append(el("div","ask",T.confirmAsk));
var no=el("button","no",T.cancel),ok=el("button","yes danger",T.confirmAllow);ok.disabled=!c.armed||!!c.busy;no.disabled=!!c.busy;
no.onclick=function(){c.stage="idle";c.nonce=undefined;render()};ok.onclick=function(){decide(c,"allow")};row.append(no,ok)}
else{var dn=el("button","no",T.deny),al=el("button",c.danger?"yes danger":"yes",c.danger?T.allowDanger:T.allow);dn.disabled=al.disabled=!!c.busy;
dn.onclick=function(){decide(c,"deny")};al.onclick=function(){c.danger?startConfirm(c):decide(c,"allow")};row.append(dn,al)}
d.append(row);return d}
function updateLeft(){var n=list.querySelectorAll("[data-left]");for(var i=0;i<n.length;i++){var c=cards.filter(function(x){return String(x.id)===n[i].getAttribute("data-left")})[0];n[i].textContent=c?leftOf(c):""}
var p=pending();document.title=(p?"("+p+") ":"")+T.title}
function render(){var sig=cards.map(function(c){return [c.id,c.stage,c.gone?1:0,c.busy?1:0,c.armed?1:0,c.note||"",c.what,c.pc?1:0].join("|")}).join("\\n");
if(sig!==lastSig){lastSig=sig;list.replaceChildren();if(!cards.length)list.append(el("p","empty",T.empty));cards.forEach(function(c){list.append(card(c))})}
updateLeft()}
function announce(n){live.textContent=T.newReq.replace("{n}",String(pending()));
if(navigator.vibrate)try{navigator.vibrate(200)}catch(e){}
if(typeof Notification!=="undefined"&&Notification.permission==="granted")try{new Notification(T.notifTitle,{body:T.notifBody,tag:"agent-island-perm"})}catch(e){}}
function notifUi(){notifBox.replaceChildren();if(typeof Notification==="undefined"||Notification.permission!=="default")return;
var b=el("button","no notif",T.notif);b.onclick=function(){try{Notification.requestPermission().then(notifUi)}catch(e){}};notifBox.append(b,el("p","hint",T.notifNote))}
function apply(){var r=reconcile(cards,items,Date.now(),KEEP);cards=r.cards;
cards.forEach(function(c){if(c.stage==="confirm"&&c.nonceUntil&&Date.now()>c.nonceUntil){c.stage="idle";c.nonce=undefined;c.note=T.confirmExpired}});
if(r.fresh.length)announce(r.fresh.length);first=false;render()}
async function refresh(){var r;try{r=await fetch(BASE+"/list",{cache:"no-store"});if(!r.ok)throw 0;items=await r.json()}catch(e){return}apply()}
notifUi();refresh();setInterval(refresh,2000);setInterval(apply,1000);
</script></body></html>`;
}

const STYLE = "body{margin:0;background:#111;color:#fff;font:16px/1.4 system-ui,-apple-system,'Segoe UI',sans-serif}main{max-width:520px;margin:0 auto;padding:24px 16px 40px}h1{font-size:22px;margin:0 0 4px}.hint{color:#a8a8b0;margin:0 0 18px;font-size:14px}.sr{position:absolute;width:1px;height:1px;overflow:hidden;clip:rect(0 0 0 0)}.card{padding:14px;margin-bottom:12px;border-radius:18px;background:#1d1d20}.card.busy{opacity:.6}.card.gone{opacity:.7}.card.danger{outline:2px solid #ff453a}.head{display:flex;gap:8px;align-items:baseline;margin:0 0 8px;font-size:13px}.tool{color:#ff9f0a;font-weight:600}.env{color:#a8a8b0}.left{margin-left:auto;color:#a8a8b0;font-variant-numeric:tabular-nums}.warn{margin:0 0 8px;color:#ff6961;font-size:13px}.warn strong{display:block}.why{display:inline-block;margin:2px 6px 0 0;padding:1px 8px;border-radius:10px;background:#3a1a1a}.ask{margin:0 0 10px;font-size:14px;color:#ffb3ad}.note{margin:0 0 8px;color:#ffd479;font-size:13px}.what{display:block;padding:8px 10px;border-radius:10px;background:#2a2a2e;font:13px ui-monospace,Consolas,monospace;overflow-wrap:anywhere;margin-bottom:12px;max-height:160px;overflow:auto}.row{display:flex;gap:10px}button{flex:1;min-height:44px;height:44px;border:0;border-radius:22px;font:600 15px system-ui,sans-serif}button:focus-visible{outline:3px solid #6cb4ff;outline-offset:2px}button:disabled{opacity:.45}.no{background:#2e2e33;color:#fff}.yes{background:#fff;color:#000}.yes.danger{background:#ff6961;color:#000}.notif{width:100%;flex:none;margin-bottom:6px}.pc{text-align:center;color:#ff6961;font-size:13px;font-weight:600}.empty{color:#a8a8b0;text-align:center;margin:40px 0}@media (prefers-reduced-motion:reduce){*{transition:none!important;animation:none!important}}";

/**
 * @deprecated KHÔNG còn được nối vào ứng dụng (kênh điện thoại hiện hành: `src/main/phone/server.ts`, HTTPS + ghép đôi + nonce).
 * Giữ lại chỉ vì vài test cũ còn tham chiếu (tests/permq/**, tests/hardening/**); người tích hợp nên xóa cùng các test đó
 * (xem NOTES/sec-pair.md). Đây là HTTP TRẦN với token trong URL: tuyệt đối không dùng cho tính năng mới.
 * Sau rà soát M10 nó chỉ gắn vào đúng địa chỉ được truyền vào (trước đây 0.0.0.0). Test `tests/pair-net/sec-static.test.ts` khóa việc
 * không mã nguồn nào ngoài tệp này tạo `PhoneLink`.
 */
export class PhoneLink {
  private server: Server | null = null;
  private token = "";
  private expiry: NodeJS.Timeout | undefined;
  private expiresAt = 0;
  private bad: number[] = [];
  /** Mã xác nhận bước hai đang hiệu lực: nonce → { id yêu cầu, hạn }. */
  private nonces = new Map<string, { id: number; exp: number }>();
  private now: () => number;
  private confirmTtl: number;
  private allowDanger: () => boolean;
  onChange: () => void = () => {};

  constructor(private broker: PhoneBroker, private enabled: () => boolean, private address: () => string | null = lanAddress, opts: { now?: () => number; confirmTtlMs?: number; allowDanger?: () => boolean } = {}) {
    this.now = opts.now ?? Date.now;
    // Mặc định cho phép lệnh nguy hiểm qua xác nhận hai bước; trả false thì điện thoại chỉ được TỪ CHỐI lệnh nguy hiểm (như trước M6).
    this.allowDanger = opts.allowDanger ?? (() => true);
    this.confirmTtl = opts.confirmTtlMs ?? PHONE_CONFIRM_TTL_MS;
  }

  get active() { return !!this.server; }
  get info(): { active: boolean; expiresAt: number } { return { active: this.active, expiresAt: this.expiresAt }; }

  /** Mở cổng (ngẫu nhiên, trên mạng nội bộ) và trả liên kết kèm mã QR. */
  async start(vi = true): Promise<PhoneLinkInfo> {
    if (!this.enabled()) throw new Error(vi ? "Hãy bật “Allow / Deny trên island” trước." : "Turn on “Allow / Deny from the island” first.");
    const ip = this.address();
    if (!ip) throw new Error(vi ? "Không thấy mạng Wi-Fi/LAN nội bộ." : "No local Wi-Fi/LAN network found.");
    this.stop();
    const token = randomBytes(16).toString("base64url");
    this.token = token;
    const server = createServer((req, res) => this.handle(req, res));
    await new Promise<void>((resolve, reject) => { server.once("error", reject); server.listen(0, ip, resolve); });
    // Trong lúc chờ mở cổng, có start()/stop() khác chen vào: bản này đã bị thay thế, đóng ngay để không rò cổng mở.
    if (this.token !== token) {
      server.closeAllConnections?.();
      server.close();
      throw new Error(vi ? "Liên kết điện thoại đã bị thay thế." : "The phone link was replaced.");
    }
    this.server = server;
    this.expiresAt = Date.now() + PHONE_LIFETIME_MS;
    this.expiry = setTimeout(() => this.stop(), PHONE_LIFETIME_MS);
    this.expiry.unref();
    const port = (server.address() as { port: number }).port;
    const url = `http://${ip}:${port}/p/${token}`;
    this.onChange();
    return { url, qr: qrSvg(url), expiresAt: this.expiresAt };
  }

  stop() {
    clearTimeout(this.expiry);
    const s = this.server;
    this.server = null; this.token = ""; this.expiresAt = 0;
    this.nonces.clear();
    if (s) { s.closeAllConnections?.(); s.close(); this.onChange(); }
  }

  /** Yêu cầu còn sống (chưa quá hạn của hook) mà điện thoại được thấy. */
  private live(): Listed[] {
    if (!this.enabled()) return [];
    const t = this.now();
    return this.broker.list().filter((p) => p.expiresAt === undefined || p.expiresAt > t);
  }

  private issueNonce(id: number): string {
    const t = this.now();
    for (const [n, v] of this.nonces) if (v.exp <= t || v.id === id) this.nonces.delete(n); // dọn hết hạn; nonce cũ của cùng yêu cầu vô hiệu
    while (this.nonces.size >= MAX_NONCES) this.nonces.delete(this.nonces.keys().next().value as string);
    const nonce = randomBytes(18).toString("base64url");
    this.nonces.set(nonce, { id, exp: t + this.confirmTtl });
    return nonce;
  }

  /** Dùng một lần: nonce đúng id, còn hạn → true và bị đốt NGAY (kể cả khi lát nữa broker từ chối). */
  private consumeNonce(nonce: unknown, id: number): boolean {
    if (typeof nonce !== "string") return false;
    const v = this.nonces.get(nonce);
    if (!v) return false;
    this.nonces.delete(nonce);
    return v.id === id && v.exp > this.now();
  }

  private handle(req: IncomingMessage, res: ServerResponse) {
    const send = (code: number, body = "", type = "text/plain; charset=utf-8") => {
      res.writeHead(code, { "content-type": type, "cache-control": "no-store", "x-content-type-options": "nosniff", "referrer-policy": "no-referrer", "content-security-policy": "default-src 'none'; script-src 'unsafe-inline'; style-src 'unsafe-inline'; connect-src 'self'" });
      res.end(body);
    };
    if (!isLocalPeer(req.socket.remoteAddress)) return send(403);
    const now = Date.now();
    this.bad = this.bad.filter((t) => now - t < 60_000);
    if (this.bad.length >= MAX_BAD_PER_MINUTE) return send(429);
    const m = /^\/p\/([A-Za-z0-9_-]{1,64})(\/list|\/decide|\/confirm)?$/.exec((req.url ?? "").split("?")[0]!);
    if (!m || !this.token || !tokenOk(m[1]!, this.token)) { this.bad.push(now); return send(404); }
    const route = m[2] ?? "";
    if (route === "" && req.method === "GET") return send(200, page(/^vi/i.test(String(req.headers["accept-language"] ?? "")), `/p/${this.token}`), "text/html; charset=utf-8");
    if (route === "/list" && req.method === "GET") return send(200, JSON.stringify(phoneView(this.live(), this.now(), this.allowDanger())), "application/json");
    if ((route === "/decide" || route === "/confirm") && req.method === "POST") {
      let body = "";
      req.setEncoding("utf8");
      req.on("data", (c: string) => { body += c; if (body.length > MAX_BODY) req.destroy(); });
      req.on("end", () => {
        let j: { id?: unknown; decision?: unknown; nonce?: unknown };
        try { j = JSON.parse(body); } catch { return send(400); }
        // "null"/số/mảng là JSON hợp lệ: truy cập j.id sẽ ném lỗi trong listener và làm sập tiến trình chính.
        if (!j || typeof j !== "object" || Array.isArray(j)) return send(400);
        const id = Number(j.id);
        const pending = this.live().find((p) => p.id === id);
        if (route === "/confirm") {
          // Bước 1 của lệnh nguy hiểm: chỉ cấp mã cho yêu cầu nguy hiểm, thấy đủ, còn sống.
          if (!pending || !this.allowDanger() || !phoneConfirmable(pending)) return send(409);
          return send(200, JSON.stringify({ nonce: this.issueNonce(id), ttl: this.confirmTtl }), "application/json");
        }
        if (!pending || (j.decision !== "allow" && j.decision !== "deny")) return send(409);
        // Điện thoại chỉ trả lời thứ nhìn thấy đủ: lệnh thường (một chạm) hoặc lệnh nguy hiểm (allow cần xác nhận hai bước, deny một chạm).
        const answerable = phoneAnswerable(pending) || (phoneConfirmable(pending) && (this.allowDanger() || j.decision === "deny"));
        if (!answerable) return send(409);
        // Cho phép lệnh nguy hiểm: bắt buộc có mã xác nhận bước hai hợp lệ (từ chối thì một chạm).
        if (j.decision === "allow" && pending.danger && !this.consumeNonce(j.nonce, id)) return send(403, "{}", "application/json");
        return send(this.broker.decide(id, j.decision, { by: "phone" }) ? 200 : 409, "{}", "application/json");
      });
      return;
    }
    send(405);
  }
}
