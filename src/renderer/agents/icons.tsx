import { Svg } from "../icons";

// Biểu tượng riêng của M6-session (icons.tsx lõi là file chung, không thêm vào đó).
export const PencilIcon = ({ size = 14 }: { size?: number }) => (
  <Svg size={size}><path d="M4 20h4L19 9a2.8 2.8 0 0 0-4-4L4 16Z" /><path d="m13.5 6.5 4 4" /></Svg>
);
