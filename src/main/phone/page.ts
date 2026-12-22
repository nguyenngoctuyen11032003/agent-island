/**
 * Trang web điện thoại cho duyệt quyền (Prompt 14.3). Một tài liệu HTML duy nhất: CSS/JS nội tuyến theo nonce CSP, KHÔNG CDN, KHÔNG tài nguyên ngoài.
 * Chỉ dùng textContent (không bao giờ innerHTML với dữ liệu của agent). Bí mật thiết bị nằm trong localStorage, không bao giờ trong URL.
 */

export type PageLang = "vi" | "en";

/** Chọn ngôn ngữ từ `Accept-Language`: "vi" nếu thứ tự ưu tiên cao nhất là tiếng Việt, ngược lại "en". */
export function pickLang(header: string | undefined): PageLang {
  const first = String(header ?? "").split(",")[0]?.trim().toLowerCase() ?? "";
  return first.startsWith("vi") ? "vi" : "en";
}

/** Thời gian phải giữ nút cho lệnh nguy hiểm; máy chủ ép lại bằng đồng hồ của nó (xem server.ts). */
export const HOLD_MS = 1500;

// ---------------------------------------------------------------- văn bản

const DANGER_LABELS = {
  vi: {
    "mass-delete": "Xóa hàng loạt", "force-push": "Ghi đè lịch sử git / bỏ thay đổi", "pipe-to-shell": "Tải rồi chạy thẳng (curl | sh)",
    "permission-change": "Đổi quyền / nâng quyền", "write-outside": "Ghi ngoài thư mục dự án", "read-secret": "Đọc khóa/bí mật",
    "network-out": "Gửi dữ liệu ra ngoài", "system-config": "Đổi cấu hình hệ thống", obfuscated: "Lệnh bị che giấu ý định", "too-long": "Quá dài để phân tích",
  },
  en: {
    "mass-delete": "Mass delete", "force-push": "Rewrites git history / discards changes", "pipe-to-shell": "Downloads and runs code (curl | sh)",
    "permission-change": "Changes permissions / elevates", "write-outside": "Writes outside the project", "read-secret": "Reads keys/secrets",
    "network-out": "Sends data out", "system-config": "Changes system settings", obfuscated: "Obfuscated command", "too-long": "Too long to analyze",
  },
};

const TEXT = {
  vi: {
    title: "Agent Island",
    sub: "Duyệt quyền của agent từ điện thoại",
    pairTitle: "Ghép đôi với máy tính",
    pairHint: "Trên island, mở Cài đặt › Tính năng › Điện thoại, bấm Ghép đôi rồi nhập mã 6 chữ số (hết hạn sau 2 phút, dùng một lần).",
    code: "Mã ghép", name: "Tên điện thoại này", defaultName: "Điện thoại", pair: "Ghép đôi", pairing: "Đang ghép…",
    fpTitle: "Dấu vân tay chứng chỉ (SHA-256)",
    fpHint: "Lần đầu, trình duyệt cảnh báo chứng chỉ vì nó do chính máy tính của bạn tự tạo. Hãy mở thông tin chứng chỉ trong trình duyệt (biểu tượng khóa hoặc “Không bảo mật”) và so dấu vân tay SHA-256 với dấu vân tay hiện trên island. Chỉ khi hai dãy trùng nhau mới nhập mã. Dãy hiện ở đây do chính máy chủ gửi nên chỉ để tham khảo, không thay được bước so khớp đó.",
    threatTitle: "Cái này bảo vệ bạn khỏi điều gì",
    threat: "Mã hóa và xác thực làm khó người cùng mạng Wi-Fi đọc lén hay tự duyệt thay bạn (với điều kiện bạn đã so dấu vân tay ở trên). Nó KHÔNG bảo vệ khi điện thoại hoặc máy tính đã bị chiếm quyền, hoặc khi bạn chấp nhận một chứng chỉ không đúng. Mỗi lần cho phép là cho agent chạy lệnh trên máy tính của bạn, nên hãy đọc kỹ.",
    errExpired: "Mã đã hết hạn. Tạo mã mới trên island.", errBad: "Mã không đúng.", errLocked: "Nhập sai quá nhiều lần. Thử lại sau {t}.", errNoPairing: "Island chưa mở phiên ghép đôi. Bấm Ghép đôi trên island trước.",
    errNet: "Không kết nối được tới máy tính.", errStore: "Trình duyệt không cho lưu khóa thiết bị (chế độ riêng tư?). Tắt chế độ riêng tư rồi ghép lại; thu hồi thiết bị này trên island.", errInput: "Nhập mã 6 chữ số.",
    revoked: "Thiết bị này đã bị thu hồi hoặc khóa không còn hợp lệ. Hãy ghép đôi lại.",
    paired: "Đã ghép đôi", forget: "Quên thiết bị này", forgetAsk: "Xóa khóa đã lưu trên điện thoại này? (Thu hồi hẳn phải làm trên island.)",
    hint: "Giữ trang này mở. Làm mới mỗi 2 giây.", loading: "Đang tải…", empty: "Chưa có yêu cầu nào.", offline: "Mất kết nối, đang thử lại…", limited: "Quá nhiều yêu cầu, chờ một lát…", disabled: "Island đang tắt tính năng này.",
    allow: "Cho phép", deny: "Từ chối", pc: "Trả lời trên máy tính", denyOnly: "Cho phép lệnh nguy hiểm chỉ làm được trên máy tính.",
    danger: "Lệnh nguy hiểm", allowDanger: "Cho phép…", confirmAsk: "Đọc lại lệnh ở trên. Muốn cho phép, hãy GIỮ nút bên dưới 1,5 giây.", hold: "Giữ để cho phép", holding: "Đang giữ…", cancel: "Hủy",
    gone: "Đã hết hạn hoặc đã trả lời ở nơi khác.", retry: "Chưa thành công, hãy thử lại.", left: "còn {t}", unitMin: "phút", unitSec: "giây", newReq: "Có {n} yêu cầu đang chờ",
    holdShort: "Nhả quá sớm. Hãy giữ đủ 1,5 giây.", dangerOff: "Island đã tắt việc cho phép lệnh nguy hiểm từ điện thoại.",
  },
  en: {
    title: "Agent Island",
    sub: "Approve agent permissions from your phone",
    pairTitle: "Pair with your computer",
    pairHint: "On the island, open Settings > Features > Phone, press Pair and enter the 6-digit code (single use, expires in 2 minutes).",
    code: "Pairing code", name: "Name of this phone", defaultName: "Phone", pair: "Pair", pairing: "Pairing…",
    fpTitle: "Certificate fingerprint (SHA-256)",
    fpHint: "The first time, the browser warns about the certificate because your own computer created it. Open the certificate details in the browser (padlock or “Not secure” icon) and compare the SHA-256 fingerprint with the one shown on the island. Only enter the code if both match. The value below is sent by the server itself, so it is for reference only and cannot replace that comparison.",
    threatTitle: "What this protects you from",
    threat: "Encryption and authentication make it harder for other people on your Wi-Fi to eavesdrop or approve for you (provided you compared the fingerprint above). It does NOT protect you if the phone or the computer is already compromised, or if you accept a wrong certificate. Every approval lets an agent run commands on your computer, so read them carefully.",
    errExpired: "The code expired. Create a new one on the island.", errBad: "Wrong code.", errLocked: "Too many wrong attempts. Try again in {t}.", errNoPairing: "The island has no pairing session open. Press Pair on the island first.",
    errNet: "Could not reach the computer.", errStore: "The browser would not store the device key (private mode?). Turn private mode off and pair again; revoke this device on the island.", errInput: "Enter the 6-digit code.",
    revoked: "This device was revoked or its key is no longer valid. Pair again.",
    paired: "Paired", forget: "Forget this device", forgetAsk: "Delete the key stored on this phone? (Revoking for good is done on the island.)",
    hint: "Keep this page open. Refreshes every 2 seconds.", loading: "Loading…", empty: "Nothing waiting.", offline: "Connection lost, retrying…", limited: "Too many requests, wait a moment…", disabled: "The island has this feature turned off.",
    allow: "Allow", deny: "Deny", pc: "Answer on the PC", denyOnly: "Allowing a dangerous command can only be done on the PC.",
    danger: "Dangerous command", allowDanger: "Allow…", confirmAsk: "Read the command above again. To allow it, HOLD the button below for 1.5 seconds.", hold: "Hold to allow", holding: "Holding…", cancel: "Cancel",
    gone: "Expired or already answered elsewhere.", retry: "That did not go through, try again.", left: "{t} left", unitMin: "min", unitSec: "s", newReq: "{n} request(s) waiting",
    holdShort: "Released too early. Hold for the full 1.5 seconds.", dangerOff: "The island turned off allowing dangerous commands from the phone.",
  },
};

// ---------------------------------------------------------------- CSS

/** Biến màu được kiểm tương phản AA trong tests/pair-net/page.test.ts. Nút ≥ 44px; giảm chuyển động. */
export const PAGE_STYLE = `
:root{color-scheme:dark light;--bg:#111114;--card:#1d1d22;--fg:#f5f5f7;--muted:#b4b4bc;--accent:#ffb340;--danger:#ff7b73;--btn:#2e2e35;--prim:#f5f5f7;--prim-fg:#111114;--dbtn:#ff7b73;--dbtn-fg:#111114;--code:#2a2a30;--focus:#6cb4ff;--field:#26262c}
@media (prefers-color-scheme:light){:root{--bg:#f5f5f7;--card:#ffffff;--fg:#1b1b1f;--muted:#54545c;--accent:#8a4b00;--danger:#b3261e;--btn:#e3e3e8;--prim:#1b1b1f;--prim-fg:#ffffff;--dbtn:#b3261e;--dbtn-fg:#ffffff;--code:#ececf0;--focus:#0a5fd1;--field:#ffffff}}
*{box-sizing:border-box}
body{margin:0;background:var(--bg);color:var(--fg);font:16px/1.45 system-ui,-apple-system,"Segoe UI",Roboto,sans-serif}
main{max-width:520px;margin:0 auto;padding:24px 16px 48px}
h1{font-size:22px;margin:0 0 2px}h2{font-size:17px;margin:20px 0 6px}
p{margin:0 0 10px}.sub,.hint,.small{color:var(--muted);font-size:14px}.small{font-size:13px}
.sr{position:absolute;width:1px;height:1px;overflow:hidden;clip:rect(0 0 0 0);white-space:nowrap}
.panel,.card{padding:14px;margin:0 0 12px;border-radius:18px;background:var(--card)}
.card.gone{opacity:.75}.card.danger{outline:2px solid var(--danger);outline-offset:-2px}.card.busy{opacity:.65}
.head{display:flex;gap:8px;align-items:baseline;margin:0 0 8px;font-size:13px}
.tool{color:var(--accent);font-weight:700}.env{color:var(--muted)}.left{margin-left:auto;color:var(--muted);font-variant-numeric:tabular-nums}
.warn{margin:0 0 8px;color:var(--danger);font-size:13px}.warn strong{display:block}
.why{display:inline-block;margin:2px 6px 0 0;padding:1px 8px;border-radius:10px;border:1px solid var(--danger)}
.ask,.note{margin:0 0 10px;font-size:14px}.ask{color:var(--danger)}
.what,.fp{display:block;padding:8px 10px;border-radius:10px;background:var(--code);font:13px ui-monospace,Consolas,monospace;overflow-wrap:anywhere;margin:0 0 12px;max-height:160px;overflow:auto}
.fp{font-size:15px;letter-spacing:.04em;max-height:none;user-select:all}
.row{display:flex;gap:10px}
label{display:block;font-size:14px;margin:10px 0 4px}
input{width:100%;min-height:48px;padding:8px 12px;border-radius:12px;border:1px solid var(--muted);background:var(--field);color:var(--fg);font:inherit}
input.code{font-size:24px;letter-spacing:.25em;text-align:center;font-variant-numeric:tabular-nums}
button{flex:1;min-height:48px;padding:0 16px;border:0;border-radius:24px;font:600 15px system-ui,sans-serif;background:var(--btn);color:var(--fg);cursor:pointer;position:relative;overflow:hidden;-webkit-touch-callout:none;-webkit-user-select:none;user-select:none;touch-action:manipulation}
button.full{width:100%;flex:none;margin-top:14px}
button.yes{background:var(--prim);color:var(--prim-fg)}button.yes.danger{background:var(--dbtn);color:var(--dbtn-fg)}
button.link{background:none;color:var(--muted);text-decoration:underline;min-height:44px;flex:none;font-weight:500}
button:focus-visible,input:focus-visible{outline:3px solid var(--focus);outline-offset:2px}
button:disabled{opacity:.5;cursor:default}
.bar{position:absolute;left:0;top:0;bottom:0;width:100%;background:var(--prim-fg);opacity:.25;transform:scaleX(0);transform-origin:left}
.bar.run{transition:transform 1.6s linear}
.pc{text-align:center;color:var(--danger);font-size:13px;font-weight:600;margin:0}
.empty{color:var(--muted);text-align:center;margin:40px 0}
.err{color:var(--danger);font-size:14px;margin:10px 0 0}
.status{font-size:13px;color:var(--muted);min-height:20px;margin:0 0 8px}
@media (prefers-reduced-motion:reduce){*{transition:none!important;animation:none!important}}
`.replace(/\n/g, "");

// ---------------------------------------------------------------- logic thuần nhúng nguyên văn vào trang (test chạy lại trong vm)

/**
 * `reconcile(cards, items, now, keepMs)`: hợp danh sách máy chủ với thẻ đang hiện.
 *  - yêu cầu mới → `fresh`; yêu cầu biến mất (hook hết giờ / đã trả lời ở nơi khác) → thẻ "hết hạn" (vô hiệu nút), giữ `keepMs` rồi xóa;
 *  - `until` (mốc hết hạn theo đồng hồ điện thoại) chỉ được RÚT NGẮN, nên thẻ không "sống lại" vì lần làm mới chậm.
 */
export const PAGE_CLIENT_LOGIC = `
function fmtLeft(ms){if(!(ms>0))return "0:00";var s=Math.ceil(ms/1000);return Math.floor(s/60)+":"+("0"+(s%60)).slice(-2)}
function fmtWait(ms,m,sec){var s=Math.max(1,Math.ceil(ms/1000));return s>=60?Math.ceil(s/60)+" "+(m||"min"):s+" "+(sec||"s")}
function layoutShifted(prev,next){for(var i=0;i<prev.length;i++)if(prev[i]!==next[i])return true;return false}
function reconcile(cards,items,now,keepMs){
var prev={},i,live={},out=[],fresh=[];
for(i=0;i<cards.length;i++)prev[cards[i].id]=cards[i];
for(i=0;i<items.length;i++){var it=items[i],c=prev[it.id];live[it.id]=1;
if(!c){c={id:it.id,stage:"idle",gone:false};fresh.push(it.id)}
c.tool=it.tool;c.what=it.what;c.mode=it.mode||"pc";c.danger=!!it.danger;c.reasons=it.reasons||[];c.env=it.env||"";
if(typeof it.ttl==="number"){var u=now+it.ttl;c.until=c.until?Math.min(c.until,u):u}
if(c.until&&now>=c.until&&!c.gone){c.gone=true;c.goneAt=now}
out.push(c)}
for(i=0;i<cards.length;i++){var o=cards[i];if(live[o.id])continue;
if(!o.gone){o.gone=true;o.goneAt=now}
if(now-o.goneAt<keepMs)out.push(o)}
return{cards:out,fresh:fresh}}
`;

const CLIENT = `
var LS="ai.device",KEEP=8000,POLL=2000,HOLDWAIT=${HOLD_MS + 100};
var app=document.getElementById("app"),live=document.getElementById("live");
var LOCK=600,shape=[],shiftedAt=0;
function settled(){return Date.now()-shiftedAt>=LOCK}
var cards=[],items=[],lastSig="",timers=[],view="",listEl=null,statusEl=null,dirty=false;
function el(t,c,x){var e=document.createElement(t);if(c)e.className=c;if(x!==undefined)e.textContent=x;return e}
function clearTimers(){timers.forEach(clearInterval);timers=[]}
function creds(){try{var j=JSON.parse(localStorage.getItem(LS)||"null");return j&&j.id&&j.secret?j:null}catch(e){return null}}
function saveCreds(c){try{localStorage.setItem(LS,JSON.stringify(c));return !!creds()}catch(e){return false}}
function clearCreds(){try{localStorage.removeItem(LS)}catch(e){}}
function api(method,route,body,auth){var h={"content-type":"application/json"},c=creds();
if(auth&&c){h["x-device-id"]=c.id;h["authorization"]="Bearer "+c.secret}
return fetch(route,{method:method,headers:h,body:body?JSON.stringify(body):undefined,cache:"no-store",credentials:"omit",referrerPolicy:"no-referrer"}).then(function(r){
return r.json().catch(function(){return {}}).then(function(j){return{status:r.status,ok:r.ok,j:j||{}}})})}
function announce(){var n=cards.filter(function(c){return !c.gone}).length;live.textContent=T.newReq.replace("{n}",String(n));
if(navigator.vibrate)try{navigator.vibrate(200)}catch(e){}}

/* ---------- ghép đôi ---------- */
function showPair(msg){clearTimers();view="pair";cards=[];items=[];lastSig="";app.replaceChildren();
var h=el("h1","",T.title);app.append(h,el("p","sub",T.sub));
var p=el("div","panel");p.append(el("h2","",T.pairTitle),el("p","hint",T.pairHint));
var f=el("form");f.noValidate=true;
var l1=el("label","",T.code);l1.htmlFor="code";
var code=el("input","code");code.id="code";code.inputMode="numeric";code.autocomplete="one-time-code";code.maxLength=6;code.pattern="[0-9]*";code.setAttribute("aria-describedby","err");
var l2=el("label","",T.name);l2.htmlFor="dname";
var nm=el("input");nm.id="dname";nm.maxLength=40;nm.autocomplete="off";nm.value=T.defaultName;
var go=el("button","yes full",T.pair);go.type="submit";
var err=el("p","err",msg||"");err.id="err";err.setAttribute("role","alert");
f.append(l1,code,l2,nm,go,err);p.append(f);app.append(p);
var m=/[#&]c=(\\d{6})/.exec(location.hash||"");if(m){code.value=m[1];try{history.replaceState(null,"",location.pathname)}catch(e){}}
var fp=el("div","panel");fp.append(el("h2","",T.fpTitle),el("code","fp",FP),el("p","small",T.fpHint));app.append(fp);
var th=el("div","panel");th.append(el("h2","",T.threatTitle),el("p","small",T.threat));app.append(th);
f.onsubmit=function(ev){ev.preventDefault();var v=code.value.replace(/\\D/g,"");if(v.length!==6){err.textContent=T.errInput;code.focus();return}
go.disabled=true;go.textContent=T.pairing;err.textContent="";
api("POST","/pair",{code:v,name:nm.value.trim().slice(0,40)||T.defaultName},false).then(function(r){
if(r.ok&&r.j.deviceId&&r.j.secret){if(!saveCreds({id:r.j.deviceId,secret:r.j.secret,name:r.j.name||nm.value})){err.textContent=T.errStore;go.disabled=false;go.textContent=T.pair;return}showMain();return}
go.disabled=false;go.textContent=T.pair;
var e=r.j.error;err.textContent=e==="expired"?T.errExpired:e==="bad-code"?T.errBad:e==="locked"?T.errLocked.replace("{t}",fmtWait((r.j.lockedUntil||Date.now())-Date.now(),T.unitMin,T.unitSec)):e==="no-pairing"?T.errNoPairing:T.errNet;
}).catch(function(){go.disabled=false;go.textContent=T.pair;err.textContent=T.errNet})};
code.focus()}

/* ---------- danh sách yêu cầu ---------- */
function showMain(){clearTimers();view="main";app.replaceChildren();var c=creds();
var h=el("h1","",T.title);app.append(h);
var sub=el("p","sub",T.paired+(c&&c.name?": "+c.name:""));app.append(sub);
statusEl=el("p","status",T.loading);statusEl.setAttribute("role","status");
listEl=el("div");
var fg=el("button","link",T.forget);fg.onclick=function(){if(confirm(T.forgetAsk)){clearCreds();showPair("")}};
app.append(el("p","hint",T.hint),statusEl,listEl,fg);
refresh();timers.push(setInterval(refresh,POLL),setInterval(tick,1000))}
function pending(){return cards.filter(function(c){return !c.gone}).length}
function holding(){return cards.some(function(c){return c.holdOn})}
function leftOf(c){return c.until&&!c.gone?T.left.replace("{t}",fmtLeft(c.until-Date.now())):""}
function revoked(){clearCreds();showPair(T.revoked)}
function setStatus(t){if(statusEl)statusEl.textContent=t||""}
function gone(c){c.gone=true;c.goneAt=Date.now();c.busy=false;c.stage="idle"}
function fail(c,r){c.busy=false;c.holdOn=false;
if(r&&r.status===401)return revoked();
if(r&&r.status===409){if(r.j&&r.j.error==="pc"){c.mode="pc"}else gone(c)}
else if(r&&r.status===403){c.stage="idle";c.note=r.j&&r.j.error==="danger-disabled"?T.dangerOff:r.j&&r.j.error==="hold-short"?T.holdShort:T.retry}
else if(r&&r.status===429){setStatus(T.limited);c.note=T.retry}
else c.note=T.retry;
render();refresh()}
function done(c,r){if(r.ok){cards=cards.filter(function(x){return x!==c});render();refresh()}else fail(c,r)}
function nonceFor(c){return api("POST","/nonce",{permId:c.id},true).then(function(r){if(!r.ok||!r.j.nonce)throw r;return r.j.nonce})}
function decide(c,d){c.busy=true;c.note="";render();
nonceFor(c).then(function(n){return api("POST","/decide",{permId:c.id,decision:d,nonce:n},true)}).then(function(r){done(c,r)}).catch(function(r){fail(c,r&&r.status?r:null)})}
/* Lệnh nguy hiểm: nonce thứ nhất → /hold → nonce thứ hai, rồi giữ đủ HOLD_MS tính từ lúc nhận nonce thứ hai. */
function holdStart(c,bar,btn){if(c.holdOn||c.busy)return;c.holdOn=true;c.note="";btn.textContent=T.holding;
nonceFor(c).then(function(n1){return api("POST","/hold",{permId:c.id,nonce:n1},true)}).then(function(r){
if(!r.ok||!r.j.nonce)throw r;if(!c.holdOn)return;var n2=r.j.nonce;
bar.classList.add("run");bar.style.transform="scaleX(1)";
c.holdTimer=setTimeout(function(){c.holdTimer=0;if(!c.holdOn)return;c.busy=true;c.holdOn=false;
api("POST","/decide",{permId:c.id,decision:"allow",nonce:n2,hold:true},true).then(function(r2){done(c,r2)}).catch(function(){fail(c,null)})},HOLDWAIT)}).catch(function(r){fail(c,r&&r.status?r:null)})}
function holdStop(c,bar,btn){if(!c.holdOn)return;c.holdOn=false;if(c.holdTimer){clearTimeout(c.holdTimer);c.holdTimer=0}
bar.classList.remove("run");bar.style.transform="scaleX(0)";btn.textContent=T.hold;if(dirty)render()}
function holdButton(c){var b=el("button","yes danger",T.hold),bar=el("span","bar");bar.setAttribute("aria-hidden","true");b.prepend(bar);
b.addEventListener("pointerdown",function(e){if(e.button>0)return;try{b.setPointerCapture(e.pointerId)}catch(x){}holdStart(c,bar,b)});
["pointerup","pointercancel","lostpointercapture"].forEach(function(n){b.addEventListener(n,function(){holdStop(c,bar,b)})});
b.addEventListener("keydown",function(e){if((e.key===" "||e.key==="Enter")&&!e.repeat){e.preventDefault();holdStart(c,bar,b)}});
b.addEventListener("keyup",function(e){if(e.key===" "||e.key==="Enter")holdStop(c,bar,b)});
b.addEventListener("blur",function(){holdStop(c,bar,b)});
b.addEventListener("contextmenu",function(e){e.preventDefault()});return b}
function card(c){var d=el("div","card"+(c.gone?" gone":"")+(c.danger?" danger":"")+(c.busy?" busy":""));
var head=el("div","head");head.append(el("span","tool",c.tool));if(c.env)head.append(el("span","env",c.env));
var lf=el("span","left");lf.setAttribute("data-left",String(c.id));head.append(lf);d.append(head);
if(c.danger){var w=el("div","warn");w.append(el("strong","",T.danger));(c.reasons||[]).forEach(function(r){w.append(el("span","why",DL[r]||r))});d.append(w)}
d.append(el("code","what",c.what));
if(c.gone){var g=el("p","pc",T.gone);g.setAttribute("role","status");d.append(g);return d}
if(c.mode==="pc"){d.append(el("p","pc",T.pc));return d}
if(c.note)d.append(el("p","note",c.note));
var row=el("div","row");
if(c.mode==="deny"){d.append(el("p","pc",T.denyOnly));var dn0=el("button","",T.deny);dn0.disabled=!!c.busy;dn0.onclick=function(){if(!settled())return;decide(c,"deny")};row.append(dn0)}
else if(c.stage==="hold"){d.append(el("p","ask",T.confirmAsk));var no=el("button","",T.cancel);no.disabled=!!c.busy;no.onclick=function(){c.stage="idle";render()};row.append(no,holdButton(c))}
else{var dn=el("button","",T.deny),al=el("button",c.danger?"yes danger":"yes",c.danger?T.allowDanger:T.allow);dn.disabled=al.disabled=!!c.busy;
dn.onclick=function(){if(!settled())return;decide(c,"deny")};al.onclick=function(){if(!settled())return;if(c.danger){c.stage="hold";c.note="";render()}else decide(c,"allow")};row.append(dn,al)}
d.append(row);return d}
function updateLeft(){var n=listEl?listEl.querySelectorAll("[data-left]"):[];for(var i=0;i<n.length;i++){var c=cards.filter(function(x){return String(x.id)===n[i].getAttribute("data-left")})[0];n[i].textContent=c?leftOf(c):""}
var p=pending();document.title=(p?"("+p+") ":"")+T.title;if(!p&&live.textContent)live.textContent=""}
function render(){if(view!=="main"||!listEl)return;
if(holding()){dirty=true;updateLeft();return}dirty=false;
var sig=cards.map(function(c){return [c.id,c.stage,c.gone?1:0,c.busy?1:0,c.note||"",c.what,c.mode,c.danger?1:0].join("|")}).join("\\n");
if(sig!==lastSig){lastSig=sig;
var next=cards.map(function(c){return c.id+":"+(c.gone?1:0)});if(layoutShifted(shape,next))shiftedAt=Date.now();shape=next;listEl.replaceChildren();if(!cards.length)listEl.append(el("p","empty",T.empty));cards.forEach(function(c){listEl.append(card(c))})}
updateLeft()}
function apply(){if(view!=="main")return;var r=reconcile(cards,items,Date.now(),KEEP);cards=r.cards;
if(r.fresh.length)announce();render()}
function tick(){apply()}
function refresh(){if(view!=="main")return;
api("GET","/perms",null,true).then(function(r){
if(r.status===401)return revoked();
if(r.status===403){setStatus(T.disabled);items=[];apply();return}
if(r.status===429){setStatus(T.limited);return}
if(!r.ok||!Array.isArray(r.j.items)){setStatus(T.offline);return}
setStatus("");items=r.j.items;apply()}).catch(function(){setStatus(T.offline)})}
if(creds())showMain();else showPair("");
`;

// ---------------------------------------------------------------- dựng trang

const esc = (s: string) => s.replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]!);
/** JSON an toàn để nhúng trong <script>: không thể đóng thẻ hoặc mở chú thích HTML. */
const jsonForScript = (v: unknown) => JSON.stringify(v).replace(/</g, "\\u003c").replace(/>/g, "\\u003e").replace(/&/g, "\\u0026").replace(/\u2028/g, "\\u2028").replace(/\u2029/g, "\\u2029");

export interface PageInput { lang: PageLang; nonce: string; fingerprint: string }

/** CSP của trang: không tải gì từ ngoài; chỉ script/style có nonce; chỉ gọi lại chính máy chủ này. */
export const pageCsp = (nonce: string) =>
  `default-src 'none'; script-src 'nonce-${nonce}'; style-src 'nonce-${nonce}'; connect-src 'self'; base-uri 'none'; form-action 'none'; frame-ancestors 'none'`;

export function renderPage(i: PageInput): string {
  const T = TEXT[i.lang];
  const DL = DANGER_LABELS[i.lang];
  return `<!doctype html><html lang="${i.lang}"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><meta name="color-scheme" content="dark light"><meta name="referrer" content="no-referrer"><title>${esc(T.title)}</title><style nonce="${esc(i.nonce)}">${PAGE_STYLE}</style></head><body><main><div id="app"></div><div id="live" class="sr" role="status" aria-live="polite"></div><noscript><p class="err">JavaScript is required / Cần bật JavaScript.</p></noscript></main><script nonce="${esc(i.nonce)}">
"use strict";
var T=${jsonForScript(T)},DL=${jsonForScript(DL)},FP=${jsonForScript(i.fingerprint)};
${PAGE_CLIENT_LOGIC}
${CLIENT}
</script></body></html>`;
}
