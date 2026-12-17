import { createServer, type IncomingMessage, type Server, type ServerResponse } from "node:http";
import { randomBytes, timingSafeEqual } from "node:crypto";
import { networkInterfaces } from "node:os";
import qrcode from "qrcode-generator";
import type { PermissionView } from "../core/types";

/** Thời gian sống của liên kết. */
export const PHONE_LIFETIME_MS = 8 * 60 * 60 * 1000;
const MAX_BODY = 1024;
const MAX_BAD_PER_MINUTE = 30;

export interface PhoneBroker {
  list(): PermissionView[];
  decide(id: number, decision: "allow" | "deny"): boolean;
}

/** Yêu cầu nào được phép trả lời từ điện thoại: không phải lệnh nguy hiểm, bị cắt (đuôi lệnh bị ẩn), câu hỏi hay kế hoạch (những thứ đó phải xem kỹ trên PC). */
export function phoneAnswerable(p: PermissionView): boolean {
  return !p.danger && !p.truncated && !p.questions && p.tool !== "ExitPlanMode" && p.tool !== "AskUserQuestion";
}

/** Dạng gọn gửi tới điện thoại. */
export function phoneView(list: PermissionView[]) {
  return list.map((p) => ({ id: p.id, tool: p.tool, what: p.diff ? `${p.target}${p.added !== undefined ? ` (+${p.added}${p.removed ? ` −${p.removed}` : ""})` : ""}` : p.detail, pc: !phoneAnswerable(p) }));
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

/** Trang điện thoại: chỉ dùng textContent (không bao giờ innerHTML với dữ liệu của agent). */
function page(vi: boolean, base: string): string {
  const T = vi
    ? { title: "Agent Island", hint: "Giữ trang này mở. Làm mới mỗi 2 giây.", empty: "Chưa có yêu cầu nào.", allow: "Cho phép", deny: "Từ chối", pc: "Trả lời trên máy tính", gone: "Đã hết hạn hoặc đã trả lời." }
    : { title: "Agent Island", hint: "Keep this page open. Refreshes every 2 seconds.", empty: "Nothing waiting.", allow: "Allow", deny: "Deny", pc: "Answer on the PC", gone: "Expired or already answered." };
  return `<!doctype html><html lang="${vi ? "vi" : "en"}"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><meta name="referrer" content="no-referrer"><title>${T.title}</title><style>${STYLE}</style></head><body><main><h1>${T.title}</h1><p class="hint">${T.hint}</p><div id="list"></div></main><script>
const T=${JSON.stringify(T)},BASE=${JSON.stringify(base)};let seen=new Set();
const list=document.getElementById("list");
function el(t,c,x){const e=document.createElement(t);if(c)e.className=c;if(x!==undefined)e.textContent=x;return e}
async function decide(id,d,card){card.classList.add("busy");try{const r=await fetch(BASE+"/decide",{method:"POST",headers:{"content-type":"application/json"},body:JSON.stringify({id,decision:d})});if(!r.ok)alert(T.gone)}catch(e){}refresh()}
async function refresh(){let items;try{const r=await fetch(BASE+"/list",{cache:"no-store"});if(!r.ok)throw 0;items=await r.json()}catch(e){return}
let fresh=false;const next=new Set();list.replaceChildren();
if(!items.length)list.append(el("p","empty",T.empty));
for(const it of items){next.add(it.id);if(!seen.has(it.id))fresh=true;const c=el("div","card");c.append(el("div","tool",it.tool),el("code","what",it.what));
if(it.pc){c.append(el("div","pc",T.pc))}else{const row=el("div","row"),no=el("button","no",T.deny),yes=el("button","yes",T.allow);no.onclick=()=>decide(it.id,"deny",c);yes.onclick=()=>decide(it.id,"allow",c);row.append(no,yes);c.append(row)}list.append(c)}
if(fresh&&navigator.vibrate)navigator.vibrate(200);seen=next}
refresh();setInterval(refresh,2000);
</script></body></html>`;
}

const STYLE = "body{margin:0;background:#111;color:#fff;font:16px/1.4 system-ui,-apple-system,'Segoe UI',sans-serif}main{max-width:520px;margin:0 auto;padding:24px 16px 40px}h1{font-size:22px;margin:0 0 4px}.hint{color:#9a9aa1;margin:0 0 18px;font-size:14px}.card{padding:14px;margin-bottom:12px;border-radius:18px;background:#1d1d20}.card.busy{opacity:.5}.tool{color:#ff9f0a;font-size:13px;font-weight:600;margin:0 0 8px}.what{display:block;padding:8px 10px;border-radius:10px;background:#2a2a2e;font:13px ui-monospace,Consolas,monospace;overflow-wrap:anywhere;margin-bottom:12px;max-height:160px;overflow:auto}.row{display:flex;gap:10px}button{flex:1;height:44px;border:0;border-radius:22px;font:600 15px system-ui,sans-serif}.no{background:#2e2e33;color:#fff}.yes{background:#fff;color:#000}.pc{text-align:center;color:#ff453a;font-size:13px;font-weight:600}.empty{color:#6b6b73;text-align:center;margin:40px 0}";

export class PhoneLink {
  private server: Server | null = null;
  private token = "";
  private expiry: NodeJS.Timeout | undefined;
  private expiresAt = 0;
  private bad: number[] = [];
  onChange: () => void = () => {};

  constructor(private broker: PhoneBroker, private enabled: () => boolean, private address: () => string | null = lanAddress) {}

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
    await new Promise<void>((resolve, reject) => { server.once("error", reject); server.listen(0, "0.0.0.0", resolve); });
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
    if (s) { s.closeAllConnections?.(); s.close(); this.onChange(); }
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
    const m = /^\/p\/([A-Za-z0-9_-]{1,64})(\/list|\/decide)?$/.exec((req.url ?? "").split("?")[0]!);
    if (!m || !this.token || !tokenOk(m[1]!, this.token)) { this.bad.push(now); return send(404); }
    const route = m[2] ?? "";
    if (route === "" && req.method === "GET") return send(200, page(/^vi/i.test(String(req.headers["accept-language"] ?? "")), `/p/${this.token}`), "text/html; charset=utf-8");
    if (route === "/list" && req.method === "GET") return send(200, JSON.stringify(this.enabled() ? phoneView(this.broker.list()) : []), "application/json");
    if (route === "/decide" && req.method === "POST") {
      let body = "";
      req.setEncoding("utf8");
      req.on("data", (c: string) => { body += c; if (body.length > MAX_BODY) req.destroy(); });
      req.on("end", () => {
        let j: { id?: unknown; decision?: unknown };
        try { j = JSON.parse(body); } catch { return send(400); }
        // "null"/số/mảng là JSON hợp lệ: truy cập j.id sẽ ném lỗi trong listener và làm sập tiến trình chính.
        if (!j || typeof j !== "object" || Array.isArray(j)) return send(400);
        const id = Number(j.id);
        const pending = this.enabled() ? this.broker.list().find((p) => p.id === id) : undefined;
        if (!pending || !phoneAnswerable(pending) || (j.decision !== "allow" && j.decision !== "deny")) return send(409);
        return send(this.broker.decide(id, j.decision) ? 200 : 409, "{}", "application/json");
      });
      return;
    }
    send(405);
  }
}
