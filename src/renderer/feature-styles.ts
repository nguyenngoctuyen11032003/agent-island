// CSS riêng của từng tính năng (src/renderer/styles/<ns>.css).
//
// Để ở file riêng có chủ đích: Vite đưa import.meta.glob({ eager: true }) lên đầu module chứa nó,
// nên nếu gọi thẳng trong main.tsx thì CSS tính năng lại nạp TRƯỚC island.css / settings.css và
// thua mọi quy tắc cùng độ ưu tiên. Import file này SAU CSS nền thì thứ tự mới đúng.
import.meta.glob("./styles/*.css", { eager: true });
