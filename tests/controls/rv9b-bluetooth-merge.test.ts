import { describe, expect, it } from "vitest";
import { parseBluetooth } from "../../src/main/modules/controls-win/bluetooth";

describe("rv9b: parseBluetooth gộp các bản ghi cùng ContainerId", () => {
  const dev = (connected: boolean, container = "{ABC-1}") => ({ name: "Tai nghe", connected, container, category: "Audio.Headphone" });
  it("bản đầu ngắt, bản sau kết nối (Classic + LE) → đang kết nối", () => {
    const r = parseBluetooth({ radio: "On", devices: [dev(false), dev(true)], batteries: [] });
    expect(r.devices).toHaveLength(1);
    expect(r.devices[0]).toMatchObject({ id: "abc-1", connected: true });
  });
  it("thứ tự ngược lại cũng vậy, và dạng ContainerId có/không ngoặc là một", () => {
    const r = parseBluetooth({ radio: "On", devices: [dev(true), dev(false, "abc-1")], batteries: [] });
    expect(r.devices).toHaveLength(1);
    expect(r.devices[0]!.connected).toBe(true);
  });
  it("giữ pin; cả hai ngắt thì vẫn ngắt; radio tắt thì không ai kết nối", () => {
    const bat = [{ container: "abc-1", battery: 55 }];
    expect(parseBluetooth({ radio: "On", devices: [dev(false), dev(false)], batteries: bat }).devices[0]).toMatchObject({ connected: false, battery: 55 });
    expect(parseBluetooth({ radio: "Off", devices: [dev(false), dev(true)], batteries: [] }).devices[0]!.connected).toBe(false);
  });
});
