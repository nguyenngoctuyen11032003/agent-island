// CSS nạp kèm hậu tố truy vấn (vd "./styles/a11y.css?island") để mỗi cửa sổ có một bản riêng. TypeScript 7 kiểm cả import chỉ để lấy
// tác dụng phụ (noUncheckedSideEffectImports), mà khai báo "*.css" của vite/client không khớp hậu tố này.
declare module "*.css?island";
declare module "*.css?launcher";
declare module "*.css?settings";
declare module "*.css?cuoverlay";
