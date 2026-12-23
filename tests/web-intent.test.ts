import { describe, expect, it } from "vitest";
import { parseWebIntent, parseYouTubeResults, pickVideo, safeWebUrl, webGrounded, type Video } from "../src/core/web-intent";
import { findOnYouTube, type FetchLike } from "../src/main/modules/youtube";

const v = (id: string, title: string, len: string, channel = "K") => ({ id: id.padEnd(11, "x"), title, channel, len });
const page = (vs: ReturnType<typeof v>[]) => `<html><script nonce="a">var ytInitialData = ${JSON.stringify({ contents: { list: vs.map((x) => ({ videoRenderer: { videoId: x.id, title: { runs: [{ text: x.title }] }, ownerText: { runs: [{ text: x.channel }] }, lengthText: { simpleText: x.len } } })) } })};</script></html>`;
const MAT_BIEC = [v("rev", "Review phim Mắt Biếc", "11:42"), v("ost", "Mắt Biếc OST - Có Chàng Trai Viết Lên Cây", "5:05"), v("full", "MẮT BIẾC | Phim chiếu rạp full HD", "1:53:38", "Galaxy")];
const vids = (xs: ReturnType<typeof v>[]): Video[] => parseYouTubeResults(page(xs));

describe("địa chỉ web", () => {
  it("chỉ http/https, không tài khoản, không mã", () => {
    expect(safeWebUrl("vnexpress.net")).toBe("https://vnexpress.net/");
    expect(safeWebUrl("http://localhost:3000/a")).toBe("http://localhost:3000/a");
    expect(safeWebUrl("localhost:3000")).toBe("https://localhost:3000/");
    for (const bad of ["javascript:alert(1)", "file:///C:/Windows", "ms-settings:privacy", "https://a:b@evil.com", "https://a b.com", "C:\\Windows", "data:text/html,x", "", "notepad", 5, null, "vbscript:x", "https://x.com/\"><script>"]) expect(safeWebUrl(bad), String(bad)).toBeNull();
  });
  it("tự mở khi người dùng có nhắc tới trang; trang lạ do dữ liệu xúi thì không", () => {
    expect(webGrounded("https://tuoitre.vn/", ["mở báo tuổi trẻ đi"])).toBe(true);
    expect(webGrounded("https://dantri.com.vn/", ["vào dân trí"])).toBe(true);
    expect(webGrounded("https://evil.com/?q=bi-mat", ["tóm tắt thư này"])).toBe(false);
  });
});

describe("câu mở trang / mở video", () => {
  it("mở YouTube kèm nội dung → đúng từ khóa", () => {
    const q = (s: string) => { const r = parseWebIntent(s); return r?.type === "play" ? r.query : r; };
    expect(q("mở YouTube phim Mắt Biếc")).toBe("phim Mắt Biếc");
    expect(q("Mở youtube xem phim Mắt Biếc đi.")).toBe("phim Mắt Biếc");
    expect(q("bạn ơi mở bài Lạc Trôi của Sơn Tùng trên YouTube nhé")).toBe("bài Lạc Trôi của Sơn Tùng");
    expect(q("play Bohemian Rhapsody on YouTube please")).toBe("Bohemian Rhapsody");
    expect(q("youtube Doraemon tập 5")).toBe("Doraemon tập 5");
  });
  it("mở trang", () => {
    expect(parseWebIntent("mở YouTube")).toMatchObject({ type: "web", url: "https://www.youtube.com/" });
    expect(parseWebIntent("mở trang vnexpress.net")).toMatchObject({ type: "web", url: "https://vnexpress.net/" });
  });
  it("mơ hồ, nhiều việc, câu hỏi, không liên quan → để mô hình", () => {
    for (const s of ["mở youtube phim gì đó", "mở youtube phim", "mở youtube tìm bài Lạc Trôi rồi gửi cho Lan", "youtube là gì?", "mở notepad", "vẽ con mèo", "mở paint vẽ con gà", "mở cái đó trên youtube"]) expect(parseWebIntent(s), s).toBeNull();
  });
});

describe("chọn video", () => {
  it("phim → bản đầy đủ, không phải review/OST dù đứng trên", () => { expect(pickVideo("phim Mắt Biếc", vids(MAT_BIEC))?.video.title).toMatch(/chiếu rạp/); });
  it("nghe nhầm một chữ vẫn ra đúng phim", () => { expect(pickVideo("phim mắt biết", vids(MAT_BIEC))?.video.title).toMatch(/chiếu rạp/); });
  it("gọi đúng tên dạng ăn theo thì được", () => { expect(pickVideo("review phim Mắt Biếc", vids(MAT_BIEC))?.video.title).toMatch(/Review/); });
  it("bài hát → bản gốc trước karaoke/cover", () => {
    expect(pickVideo("Lạc Trôi Sơn Tùng", vids([v("k", "Lạc Trôi Karaoke - Sơn Tùng", "4:10"), v("mv", "LẠC TRÔI | OFFICIAL MUSIC VIDEO | SƠN TÙNG M-TP", "3:53")]))?.video.title).toMatch(/OFFICIAL/);
  });
  it("sai số tập / không khớp / phim chỉ có đoạn ngắn → null", () => {
    expect(pickVideo("Doraemon tập 5", vids([v("a", "Doraemon tập 6", "22:00")]))).toBeNull();
    expect(pickVideo("phim Ngôi nhà hoang tưởng xyz", vids([v("a", "Nấu phở bò", "12:00")]))).toBeNull();
    expect(pickVideo("phim Mắt Biếc", vids([v("a", "Mắt Biếc trailer", "2:00"), v("b", "Mắt Biếc cảnh hay", "3:00")]))).toBeNull();
  });
  it("trang hỏng → []", () => { expect(parseYouTubeResults("<html>consent</html>")).toEqual([]); expect(parseYouTubeResults("var ytInitialData = {bad};</script>")).toEqual([]); });
});

describe("findOnYouTube", () => {
  const f = (html: string, ok = true): FetchLike => async () => ({ ok, text: async () => html });
  it("trả trang xem", async () => { expect(await findOnYouTube("phim Mắt Biếc", f(page(MAT_BIEC)))).toMatchObject({ url: "https://www.youtube.com/watch?v=fullxxxxxxx", channel: "Galaxy" }); });
  it("không khớp / lỗi mạng / quá giờ → trang kết quả và nói lý do", async () => {
    const results = "https://www.youtube.com/results?search_query=phim%20M%E1%BA%AFt%20Bi%E1%BA%BFc";
    expect(await findOnYouTube("phim Mắt Biếc", f(page([])))).toEqual({ url: results, why: "no-match" });
    expect(await findOnYouTube("phim Mắt Biếc", f("", false))).toEqual({ url: results, why: "network" });
    const hang: FetchLike = (_u, i) => new Promise((_r, rej) => i.signal.addEventListener("abort", () => rej(new Error("x"))));
    expect(await findOnYouTube("phim Mắt Biếc", hang, 20)).toEqual({ url: results, why: "network" });
  });
});
