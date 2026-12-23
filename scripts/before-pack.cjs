// electron-builder gọi trước khi chép tệp vào asar: gộp tiến trình chính thành một tệp (scripts/bundle-main.mjs) để app đã cài mở nhanh hơn.
exports.default = async function beforePack() {
  const { bundleMain } = await import("./bundle-main.mjs");
  const r = await bundleMain();
  console.log(`  • gộp tiến trình chính  mô-đun=${r.modules} KB=${Math.round(r.bytes / 1024)}`);
};
