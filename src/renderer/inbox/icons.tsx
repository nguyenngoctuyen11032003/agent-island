import { Icon } from "../icons";

// Tên gọi riêng của Hộp thư, hình lấy từ bộ icon chung (một phong bì duy nhất trong cả app).

export const SearchIcon = ({ size = 14 }: { size?: number }) => <Icon name="search" size={size} />;

/** Phong bì (thư điện tử). */
export const MailIcon = ({ size = 16 }: { size?: number }) => <Icon name="mail" size={size} />;
