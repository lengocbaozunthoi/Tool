import React from 'react';
import { useUiTheme } from '../themes/ThemeContext';

/**
 * Nền hình ảnh đặc trưng (Trống đồng Đông Sơn & Bản đồ Việt Nam mờ, hoặc lưới kỹ thuật)
 * đặt tách biệt trong `ui-layer/components/` để có thể bật/tắt tùy ý mà không chạm tới logic.
 */
export const WorkspaceBackdrop: React.FC = () => {
  const { settings } = useUiTheme();

  if (settings.backdropStyle === 'none') {
    return null;
  }

  if (settings.backdropStyle === 'subtle_grid') {
    return (
      <div
        aria-hidden="true"
        className="pointer-events-none select-none fixed inset-0 z-0 overflow-hidden opacity-[0.35] dark:opacity-[0.18]"
      >
        <svg className="h-full w-full" xmlns="http://www.w3.org/2000/svg">
          <defs>
            <pattern
              id="dclab-subtle-grid"
              width="28"
              height="28"
              patternUnits="userSpaceOnUse"
            >
              <path
                d="M 28 0 L 0 0 0 28"
                fill="none"
                stroke="currentColor"
                strokeWidth="0.6"
                className="text-slate-300 dark:text-slate-700"
              />
            </pattern>
          </defs>
          <rect width="100%" height="100%" fill="url(#dclab-subtle-grid)" />
        </svg>
      </div>
    );
  }

  // Chế độ mặc định: 'dongson_map' (Trống đồng Đông Sơn + Bản đồ Việt Nam)
  const rays = Array.from({ length: 14 }, (_, i) => i * (360 / 14));
  const outerMarks = Array.from({ length: 36 }, (_, i) => i * 10);

  return (
    <div
      aria-hidden="true"
      className="pointer-events-none select-none fixed inset-0 z-0 overflow-hidden flex items-center justify-center"
    >
      <svg
        viewBox="0 0 1200 720"
        className="w-full h-full max-w-[1360px] text-amber-800/15 dark:text-amber-400/10"
        fill="none"
        xmlns="http://www.w3.org/2000/svg"
      >
        {/* Mặt Trống đồng Đông Sơn đồng tâm bên trái-giữa */}
        <g transform="translate(460 365)">
          <circle r="290" stroke="currentColor" strokeWidth="2" />
          <circle r="272" stroke="currentColor" strokeWidth="1" strokeDasharray="6 6" />
          <circle r="236" stroke="currentColor" strokeWidth="1.5" />
          <circle r="196" stroke="currentColor" strokeWidth="1" strokeDasharray="3 5" />
          <circle r="154" stroke="currentColor" strokeWidth="1.5" />
          <circle r="108" stroke="currentColor" strokeWidth="1.2" />
          <circle r="66" stroke="currentColor" strokeWidth="1.5" />

          {/* Họa tiết vạch răng cưa và chim lạc cách điệu */}
          {outerMarks.map((deg) => (
            <line
              key={deg}
              x1="0"
              y1="-256"
              x2="0"
              y2="-242"
              stroke="currentColor"
              strokeWidth="1.4"
              transform={`rotate(${deg})`}
            />
          ))}

          {Array.from({ length: 8 }, (_, idx) => idx * 45).map((deg) => (
            <g key={`bird-${deg}`} transform={`rotate(${deg})`}>
              <path
                d="M -18 -216 Q 0 -226 18 -216 Q 4 -212 0 -206 Q -4 -212 -18 -216 Z"
                fill="currentColor"
              />
              <circle cx="0" cy="-175" r="4" stroke="currentColor" strokeWidth="1.2" />
            </g>
          ))}

          {/* Ngôi sao 14 cánh trung tâm */}
          {rays.map((deg) => (
            <polygon
              key={`ray-${deg}`}
              points="0,-62 7,-18 -7,-18"
              fill="currentColor"
              transform={`rotate(${deg})`}
            />
          ))}
          <circle r="20" fill="currentColor" opacity="0.45" />
          <circle r="10" stroke="currentColor" strokeWidth="2" />
        </g>

        {/* Đường nét Bản đồ Việt Nam cách điệu + Quần đảo Hoàng Sa, Trường Sa */}
        <g
          transform="translate(760 75)"
          className="text-blue-800/15 dark:text-sky-400/10"
        >
          {/* Dải đất liền hình chữ S */}
          <path
            d="M 115 24 C 145 20, 178 36, 188 64 C 194 82, 166 102, 168 122 C 170 144, 148 164, 142 186 C 136 210, 162 246, 184 282 C 206 318, 224 358, 222 402 C 220 448, 198 486, 162 514 C 136 534, 114 560, 96 576 C 84 564, 92 536, 108 514 C 122 494, 134 468, 142 442 C 154 404, 152 362, 134 326 C 118 294, 92 260, 88 220 C 84 182, 102 152, 86 122 C 72 96, 54 78, 64 52 C 72 32, 94 26, 115 24 Z"
            fill="currentColor"
            stroke="currentColor"
            strokeWidth="2.5"
          />

          {/* Quần đảo Hoàng Sa */}
          <g transform="translate(262 238)">
            <circle cx="0" cy="0" r="3" fill="currentColor" />
            <circle cx="14" cy="-6" r="2.5" fill="currentColor" />
            <circle cx="18" cy="10" r="2.5" fill="currentColor" />
            <circle cx="-10" cy="12" r="2" fill="currentColor" />
            <text
              x="26"
              y="5"
              fill="currentColor"
              fontSize="11"
              fontWeight="600"
              letterSpacing="0.5"
            >
              Hoàng Sa
            </text>
          </g>

          {/* Quần đảo Trường Sa */}
          <g transform="translate(282 430)">
            <circle cx="0" cy="0" r="3" fill="currentColor" />
            <circle cx="16" cy="8" r="2.5" fill="currentColor" />
            <circle cx="-12" cy="14" r="2.5" fill="currentColor" />
            <circle cx="8" cy="-14" r="2" fill="currentColor" />
            <text
              x="24"
              y="6"
              fill="currentColor"
              fontSize="11"
              fontWeight="600"
              letterSpacing="0.5"
            >
              Trường Sa
            </text>
          </g>
        </g>
      </svg>
    </div>
  );
};
