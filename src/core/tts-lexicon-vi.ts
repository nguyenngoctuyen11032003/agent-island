/**
 * Từ điển phiên âm cho giọng đọc tiếng Việt (Piper vi_VN, espeak-ng "vi"): từ mượn / tên riêng / viết tắt tiếng Anh → cách
 * viết bằng ÂM TIẾT TIẾNG VIỆT để espeak đọc gần với cách người Việt vẫn nói (espeak "vi" đọc chữ Latinh không phải tiếng Việt theo
 * luật tiếng Anh sơ sài: "Notepad" → "nơu-tpát", "Chrome" → "tờ-zom-ê", "GitHub" → "zt hub").
 *
 * Thuần dữ liệu, mở rộng được: `extendTtsLexicon` (tts-normalize-vi.ts) nhận thêm mục lúc chạy.
 * Quy ước:
 *   - khóa viết THƯỜNG, khớp không phân biệt hoa/thường, nguyên từ (không khớp giữa từ);
 *   - khóa là các từ Việt trùng chữ không dấu (an, me, do, pin, ban…) KHÔNG được đưa vào;
 *   - giá trị gồm các âm tiết Việt hợp lệ, cách nhau bằng dấu cách (không dấu gạch nối: espeak sẽ ngắt hơi giữa hai từ); âm tiết kết thúc
 *     bằng p/t/c/ch chỉ mang thanh sắc hoặc nặng (đúng luật ngữ âm; có test kiểm).
 * `LEXICON_VI_CS` là bảng PHÂN BIỆT hoa/thường (ví dụ "AI" ≠ "ai" là đại từ nghi vấn tiếng Việt).
 */

const parse = (src: string): Record<string, string> => {
  const out: Record<string, string> = {};
  for (const line of src.split("\n")) {
    const i = line.indexOf(":");
    if (i > 0) out[line.slice(0, i).trim()] = line.slice(i + 1).trim();
  }
  return out;
};

/** Khớp không phân biệt hoa/thường (khóa viết thường). */
export const LEXICON_VI: Record<string, string> = parse(`
notepad: nốt pát
chrome: cờ rôm
firefox: phai phốc
edge: éch
safari: xa pha ri
windows: uyn đâu
linux: li nức
ubuntu: u bun tu
macos: mác ô ét
ios: ai âu ét
android: an đờ roi
iphone: ai phôn
ipad: ai pát
macbook: mác búc
apple: áp pồ
microsoft: mai cờ rô xóp
google: gu gồ
youtube: du túp
youtuber: du túp bơ
facebook: phây búc
instagram: in xờ ta gờ ram
tiktok: tích tóc
twitter: tuých tờ
telegram: te lê gờ ram
whatsapp: quát sáp
zalo: da lô
messenger: mét xần giờ
discord: đít cót
slack: xờ lách
zoom: dum
skype: xờ cai
spotify: xờ pót ti phai
netflix: nét phờ lích
github: gít hấp
gitlab: gít láp
git: gít
bitbucket: bít bắc két
docker: đóc cơ
kubernetes: cu bơ nét
npm: en pi em
node: nốt
nodejs: nốt giây ét
javascript: gia va xờ cờ ríp
typescript: tai pờ xờ cờ ríp
python: pai thon
java: gia va
rust: rát
golang: gô lang
react: ri ách
vue: viu
angular: ang giu la
electron: i léc tron
vscode: vi ét cốt
terminal: tơ mi nồ
powershell: pao xeo
cmd: xi em đi
bash: bát
openai: âu pần ây ai
anthropic: an thờ rốp pích
claude: cờ lót
codex: cô đéc
gemini: giem mi nai
copilot: cô pai lớt
cursor: cơ xơ
chatgpt: chát di pi ti
gpt: di pi ti
llm: eo eo em
llama: la ma
ollama: ô la ma
whisper: quít xờ pơ
piper: pai pơ
huggingface: hấc ghinh phây
tensorflow: ten xơ phờ lâu
pytorch: pai tóc
numpy: nam pai
pandas: pan đa
linkedin: lình cờ đin
amazon: a ma dôn
nvidia: en vi đi a
intel: in teo
nasa: na xa
wifi: quai phai
bluetooth: bờ lu tút
ethernet: i thơ nét
usb: diu ét bi
pdf: pi đi ép
url: diu a eo
uri: diu a ai
http: ếch ti ti pi
https: ếch ti ti pi ét
html: ếch ti em eo
css: xi ét ét
json: giây sần
xml: éc em eo
yaml: gia mồ
sql: ét kiu eo
csv: xi ét vi
api: ây pi ai
cpu: xi pi diu
gpu: di pi diu
npu: en pi diu
ssd: ét ét đi
hdd: ếch đi đi
os: âu ét
ui: diu ai
ux: diu éc
ide: ai đi i
sdk: ét đi kê
cli: xi eo ai
gui: di diu ai
vpn: vi pi en
dns: đi en ét
tcp: ti xi pi
udp: diu đi pi
ssh: ét ét ếch
ssl: ét ét eo
tls: ti eo ét
ftp: ép ti pi
gps: di pi ét
ocr: âu xi a
tts: ti ti ét
stt: ét ti ti
asr: ây ét a
nlp: en eo pi
iot: ai âu ti
qr: kiu a
faq: ép ây kiu
rss: a ét ét
cdn: xi đi en
sso: ét ét âu
jwt: giây đắp bồ liu ti
cuda: cu đa
id: ai đi
ok: ô kê
okay: ô kê
vs: so với
etc: vân vân
repo: ri pô
commit: cô mít
branch: bờ ran
merge: mơ giờ
push: pút
pull: pun
issue: ít xiu
bug: bấc
debug: đi bấc
log: lốc
logs: lốc
build: bin
deploy: đi bờ lôi
server: xơ vơ
client: cờ lai ân
cloud: cờ lao
database: đa ta bết
backend: béc ần
frontend: phờ rần
token: tô kần
tokens: tô kần
prompt: pờ rôm
model: mô đồ
agent: ây giần
chat: chát
bot: bót
voice: voi
live: lai
mic: mích
microphone: mai cờ rô phôn
speaker: xờ pi cơ
camera: ca me ra
video: vi đê ô
audio: âu đi ô
email: i meo
mail: meo
inbox: in bóc
spam: xờ pam
file: phai
files: phai
folder: phôn đơ
download: đao lốt
upload: áp lốt
online: on lai
offline: óp lai
app: áp
apps: áp
website: quép xai
web: quép
link: lình
click: cờ lích
button: bất tần
menu: mê nu
settings: xét tinh
setting: xét tinh
update: áp đết
install: in xờ tôn
login: lóc in
logout: lóc ao
password: pát quớt
username: diu dơ nêm
account: ờ cao
user: diu dơ
admin: át min
dashboard: đát bo
widget: quít gét
plugin: pờ lắc in
popup: póp áp
screenshot: xờ cờ rin sót
clipboard: cờ líp bo
copy: cóp pi
paste: pết
save: xếp
cancel: can xồ
reset: ri xét
restart: ri xờ tát
reboot: ri bút
desktop: đét tóp
laptop: láp tóp
smartphone: xờ mát phôn
tablet: tá bờ lịt
keyboard: ki bo
mouse: mao
monitor: mo ni tơ
screen: xờ cờ rin
pixel: píc xồ
emoji: i mô di
meme: mim
like: lai
share: xe
follow: phô lâu
livestream: lai xờ trim
streaming: xờ tri minh
podcast: pót cát
blog: bờ lóc
hashtag: hát tách
selfie: xen phi
game: ghêm
gamer: ghêm mơ
combo: côm bô
format: phoóc mát
code: cốt
coding: cô đinh
developer: đi ve lớp pơ
startup: xờ tát áp
ceo: xi i âu
vip: vi ai pi
pro: pờ rô
plus: pờ lát
max: mác
mini: mi ni
ultra: an tờ ra
beta: bê ta
alpha: an pha
demo: đê mô
test: tét
feedback: phít béc
workflow: quớc phờ lâu
template: tem pờ lết
preview: pờ ri viu
timeline: tai lai
wireless: quai lét
battery: bát tơ ri
router: rau tơ
modem: mô đem
firewall: phai quao
antivirus: an ti vai rớt
malware: man quê
hacker: hách cơ
crypto: cờ ríp tô
blockchain: bờ lóc chên
bitcoin: bít coin
ethereum: i thia ri ầm
nft: en ép ti
fanpage: phan pết
shop: xóp
marketing: ma két tinh
voucher: vao chơ
deadline: đét lai
meeting: mi tinh
team: tim
leader: li đơ
manager: ma na giơ
project: pờ rô gét
task: tát
todo: tu đu
checklist: chếch lít
note: nốt
notes: nốt
calendar: ca len đơ
reminder: ri mai đơ
alarm: a lam
timer: tai mơ
weather: quét đơ
playlist: pờ lây lít
remix: ri mích
music: miu dích
gigabyte: di ga bai
megabyte: mê ga bai
kilobyte: ki lô bai
terabyte: tê ra bai
sonnet: xo nét
opus: ô pớt
haiku: hai cu
ryzen: rai den
store: xờ to
version: vơ sần
ctrl: cơn trôn
alt: ôn
shift: xíp
enter: en tơ
esc: ét
tab: táp
error: e rơ
`);

/** Phân biệt hoa/thường: viết tắt chỉ khớp ĐÚNG dạng này (ví dụ "AI" ≠ "ai"). */
export const LEXICON_VI_CS: Record<string, string> = parse(`
AI: ây ai
AR: ây a
VR: vi a
PC: pi xi
TV: ti vi
IT: ai ti
IP: ai pi
ID: ai đi
OK: ô kê
CI: xi ai
CD: xi đi
DB: đi bi
QA: kiu ây
PR: pi a
UI: diu ai
UX: diu éc
LAN: lan
WAN: quan
SMS: ét em ét
FAQ: ép ây kiu
RAM: ram
ROM: rom
BIOS: bai ốt
JSON: giây sần
SQL: ét kiu eo
HTTP: ếch ti ti pi
UTF: diu ti ép
ASCII: át ki
HDMI: ếch đi em ai
WIFI: quai phai
USB: diu ét bi
PDF: pi đi ép
YOLO: io lô
`);

/** Viết tắt TIẾNG VIỆT: đọc theo tên chữ cái tiếng Việt hoặc khai triển. Khớp phân biệt hoa/thường, nguyên từ. */
export const ABBR_VI: Record<string, string> = parse(`
TPHCM: Thành phố Hồ Chí Minh
HCM: hát xê em
HN: Hà Nội
VN: Việt Nam
UBND: u bê en đê
THPT: tê hát pê tê
THCS: tê hát xê ét
CMND: xê em en đê
CCCD: xê xê xê đê
BHXH: bê hát xê hát
BHYT: bê hát i tê
TNHH: tê en hát hát
CTCP: xê tê xê pê
NXB: nhà xuất bản
SĐT: số điện thoại
ĐT: điện thoại
ĐH: đại học
CĐ: cao đẳng
GĐ: giám đốc
TT: tê tê
`);

/** Tên chữ cái tiếng Việt (dùng cho chữ đơn lẻ: "phương án A", "vitamin C"). */
export const LETTER_VI: Record<string, string> = {
  A: "a", B: "bê", C: "xê", D: "đê", E: "e", F: "ép", G: "giê", H: "hát", I: "i", J: "di", K: "ca", L: "eo lờ", M: "em mờ",
  N: "en nờ", O: "o", P: "pê", Q: "quy", R: "e rờ", S: "ét xì", T: "tê", U: "u", V: "vê", W: "vê kép", X: "ích xì", Y: "i dài", Z: "dét",
};

/** Tên chữ cái kiểu TIẾNG ANH (viết tắt kỹ thuật: CPU, GPU, HTTP… người Việt đọc theo tên chữ cái tiếng Anh). */
export const LETTER_EN: Record<string, string> = {
  A: "ây", B: "bi", C: "xi", D: "đi", E: "i", F: "ép", G: "di", H: "ếch", I: "ai", J: "giây", K: "kê", L: "eo", M: "em",
  N: "en", O: "âu", P: "pi", Q: "kiu", R: "a", S: "ét", T: "ti", U: "diu", V: "vi", W: "đắp bồ liu", X: "éc", Y: "quai", Z: "di",
};

/** Đuôi tệp thông dụng → cách đọc (đọc "chấm" + tên đuôi). Đuôi lạ: đánh vần theo chữ cái tiếng Anh. */
export const EXT_VI: Record<string, string> = parse(`
txt: ti éc ti
md: em đi
json: giây sần
ts: ti ét
tsx: ti ét éc
js: giây ét
jsx: giây ét éc
mjs: em giây ét
cjs: xi giây ét
py: pai
pdf: pi đi ép
png: pi en di
jpg: giây pếch
jpeg: giây pếch
gif: ghíp
svg: ét vi di
mp3: em pi ba
mp4: em pi bốn
wav: quây
zip: díp
exe: e xe
msi: em ét ai
dll: đi eo eo
docx: đóc éc
doc: đóc
xlsx: éc xeo
xls: éc eo ét
pptx: pi pi ti éc
csv: xi ét vi
html: ếch ti em eo
htm: ếch ti em
css: xi ét ét
yml: gia mồ
yaml: gia mồ
toml: tôm
xml: éc em eo
log: lốc
ini: ai en ai
bat: bát
ps1: pi ét một
sh: ét ếch
sql: ét kiu eo
db: đi bi
sqlite: ét kiu lai
onnx: ô nếch
bin: bin
dmg: đi em di
iso: ai ét âu
rar: ra
7z: bảy dét
`);
