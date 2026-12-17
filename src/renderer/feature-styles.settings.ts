// CSS riêng của từng tính năng (src/renderer/styles/<ns>.css), nạp SAU settings.css của cửa sổ này.
//
// Hai điều phải giữ, nếu không thứ tự nạp CSS sẽ sai mà không báo lỗi gì:
// 1. Để ở file riêng: Vite đưa import.meta.glob({ eager: true }) lên đầu module chứa nó, nên gọi thẳng
//    trong settings-main.tsx thì CSS tính năng lại nạp TRƯỚC CSS nền.
// 2. Có query riêng cho từng cửa sổ (?settings): nếu island và Cài đặt cùng import một module CSS, Vite gom nó
//    vào chunk dùng chung và bản build luôn nạp chunk đó TRƯỚC CSS của entry. Query khác nhau làm mỗi
//    cửa sổ có bản riêng, nằm trong CSS của entry theo đúng thứ tự import.
// a11y.css bị loại khỏi glob: nó phải nạp CUỐI CÙNG (import tường minh ở entry) để forced-colors/giảm chuyển động thắng.
import.meta.glob(["./styles/*.css", "!./styles/a11y.css"], { eager: true, query: "?settings" });