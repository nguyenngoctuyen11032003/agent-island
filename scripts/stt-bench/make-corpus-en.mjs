// Sinh scripts/stt-bench/corpus.en.json (bộ câu thử tiếng Anh + song ngữ + tên ứng dụng). Chạy: node scripts/stt-bench/make-corpus-en.mjs
// Trường: id, cat, lang (en|vi|mix), voice (en = SAPI David/Zira | vi = Piper tiếng Việt), text (chữ chuẩn), say (chữ đưa cho TTS), terms (từ khoá), app (nhãn ứng dụng đúng trong danh sách giả apps.mock.json, nếu là lệnh mở app).
import { writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const S = [];
/** Cách người Việt đọc tên ứng dụng tiếng Anh (phiên âm cho Piper tiếng Việt). */
const VI_SAY = { "Notepad": "nốt pát", "Paint": "pên", "Chrome": "crôm", "Zalo": "da lô", "File Explorer": "phai ích xờ plo rờ", "Word": "guốt", "Spotify": "xờ pót ti phai", "Excel": "éc xeo", "Task Manager": "tát mê nơ giờ", "Visual Studio Code": "vi du ồ xờ tiu đi ô cốt", "Discord": "đít cót", "OBS Studio": "ô bi ét xờ tiu đi ô" };
const viSay = (t) => Object.entries(VI_SAY).reduce((a, [k, v]) => a.replace(k, v), t);
const add = (cat, lang, voice, items) => items.forEach(([text, app, say0, terms], i) => { const say = say0 ?? (voice === "vi" && (cat === "viapp" || cat === "mix") && viSay(text) !== text ? viSay(text) : null); S.push({ id: `${cat}${String(i + 1).padStart(2, "0")}`, cat, lang, voice, text, ...(say ? { say } : {}), terms: terms ?? (app ? [app.replace(/ \(.*\)/, "")] : []), ...(app ? { app } : {}) }); });

add("enapp", "en", "en", [
  ["Open Notepad", "Notepad"], ["Launch Chrome", "Google Chrome"], ["Open Calculator", "Calculator"], ["Open File Explorer", "File Explorer"],
  ["Open Paint", "Paint"], ["Switch to VS Code", "Visual Studio Code"], ["Start Excel", "Excel"], ["Open Word", "Word"],
  ["Launch Spotify", "Spotify"], ["Open Task Manager", "Task Manager"], ["Open Microsoft Edge", "Microsoft Edge"], ["Launch Discord", "Discord"],
  ["Open PowerPoint", "PowerPoint"], ["Start Zalo", "Zalo"], ["Open Snipping Tool", "Snipping Tool"], ["Launch OBS Studio", "OBS Studio"],
  ["Open Command Prompt", "Command Prompt"], ["Run Docker Desktop", "Docker Desktop"], ["Open Outlook", "Outlook (classic)"],
  ["Open the calculator please", "Calculator"], ["Could you open Notepad for me", "Notepad"], ["Launch Google Chrome", "Google Chrome"],
]);
add("viapp", "vi", "vi", [
  ["Mở Notepad", "Notepad"], ["Mở Paint", "Paint"], ["Mở máy tính", "Calculator", null, ["máy tính"]], ["Chạy Chrome", "Google Chrome"],
  ["Khởi động Zalo", "Zalo"], ["Mở File Explorer", "File Explorer"], ["Mở Word", "Word"], ["Bật Spotify", "Spotify"],
  ["Mở trình duyệt Chrome", "Google Chrome"], ["Mở Excel", "Excel"], ["Mở ứng dụng Notepad", "Notepad"], ["Mở Task Manager", "Task Manager"],
  ["Mở Visual Studio Code", "Visual Studio Code"], ["Mở Cốc Cốc", "Cốc Cốc"],
]);
add("mix", "mix", "vi", [
  ["Mở ứng dụng Notepad giúp tôi", "Notepad"], ["Mở File Explorer cho tôi", "File Explorer"], ["Chạy Notepad nhé", "Notepad"], ["Hãy mở Visual Studio Code", "Visual Studio Code"],
  ["Open Zalo giúp tôi", "Zalo", "ô pần da lô giúp tôi"], ["Launch Notepad nhé", "Notepad", "lân chờ nốt pát nhé"], ["Mở Discord đi", "Discord"], ["Khởi động OBS Studio", "OBS Studio"],
]);
add("encmd", "en", "en", [
  ["Start a timer for five minutes", null, null, ["timer", "five minutes"]], ["Remind me to call mom at three PM", null, null, ["remind", "mom"]],
  ["What is on my calendar today", null, null, ["calendar"]], ["Summarize my unread email", null, null, ["summarize", "email"]], ["Stop", null, null, ["stop"]],
  ["Turn on focus mode", null, null, ["focus"]], ["Take a note buy milk and eggs", null, null, ["note", "milk"]], ["Switch to the Claude Code session", null, null, ["Claude", "session"]],
  ["Ask Codex to fix the failing test", null, null, ["Codex", "test"]], ["What time is it", null, null, ["time"]], ["Thank you", null, null, ["thank"]], ["Cancel", null, null, ["cancel"]],
  ["Yes please", null, null, ["yes"]], ["Set a timer for ten minutes", null, null, ["timer"]], ["Open a new pull request on GitHub", null, null, ["pull request", "GitHub"]],
  ["How is the weather today", null, null, ["weather"]], ["Play some music", null, null, ["music"]], ["Go back to the previous session", null, null, ["session"]],
  ["No", null, null, ["no"]], ["Okay", null, null, ["okay"]],
]);
add("vnen", "en", "vi", [
  ["Open Notepad", "Notepad", "ô pần nốt pát"], ["Launch Chrome", "Google Chrome", "lân chờ crôm"], ["Open Calculator", "Calculator", "ô pần can quy lây tờ"],
  ["Open Paint", "Paint", "ô pần pên"], ["Open File Explorer", "File Explorer", "ô pần phai ích xờ plo rờ"], ["Start a timer for five minutes", null, "xờ tát ây tai mờ phô phai min nịt", ["timer", "five minutes"]],
  ["Open Zalo", "Zalo", "ô pần da lô"], ["Open Excel", "Excel", "ô pần éc xeo"], ["Launch Spotify", "Spotify", "lân chờ xờ pót ti phai"],
  ["Open Word", "Word", "ô pần guốt"], ["Launch Discord", "Discord", "lân chờ đít cót"], ["Switch to VS Code", "Visual Studio Code", "xúyt tu vi ét cốt"],
]);
const out = join(dirname(fileURLToPath(import.meta.url)), "corpus.en.json");
writeFileSync(out, JSON.stringify({ _doc: "Bộ câu thử tiếng Anh/song ngữ/tên ứng dụng cho stt-bench (sinh bởi make-corpus-en.mjs). voice=en: SAPI David/Zira (giọng Anh bản ngữ); voice=vi: Piper tiếng Việt (vnen = tiếng Anh nói giọng Việt: say là phiên âm). app = nhãn đúng trong apps.mock.json.", sentences: S }, null, 1) + "\n");
console.log(`${S.length} câu → ${out}`);
