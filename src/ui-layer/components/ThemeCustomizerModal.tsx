import React from 'react';
import { Monitor, Moon, RotateCcw, Sun } from 'lucide-react';
import {
  ACCENT_PRESETS,
  AccentPalette,
  BackdropStyle,
  FONT_PRESETS,
  FontPreset,
} from '../themes/presets';
import { useUiTheme } from '../themes/ThemeContext';
import { ModalDialog } from './ModalDialog';

interface ThemeCustomizerModalProps {
  open: boolean;
  onClose: () => void;
}

export const ThemeCustomizerModal: React.FC<ThemeCustomizerModalProps> = ({
  open,
  onClose,
}) => {
  const {
    settings,
    setMode,
    setDensity,
    setAccent,
    setFont,
    setBackdropStyle,
    updateSettings,
    resetTheme,
  } = useUiTheme();

  return (
    <ModalDialog
      open={open}
      onClose={onClose}
      title="Tùy biến Giao diện & Thông tin App Shell (ui-layer)"
    >
      <div className="space-y-4 text-xs max-h-[75vh] overflow-y-auto pr-1">
        <p className="text-slate-600 dark:text-slate-400">
          Mọi thay đổi về màu sắc, hình nền Trống đồng, tên ứng dụng và mật độ chỉ tác
          động lên <span className="font-mono">ui-layer/</span>, không làm thay đổi{' '}
          <span className="font-mono">domain-logic/</span>.
        </p>

        {/* Tên phần mềm & Đơn vị */}
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
          <div>
            <label className="block font-semibold text-slate-800 dark:text-slate-200 mb-1">
              Tiêu đề cửa sổ phần mềm
            </label>
            <input
              type="text"
              value={settings.appTitle}
              onChange={(e) => updateSettings({ appTitle: e.target.value })}
              className="w-full rounded border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 px-2.5 py-1.5"
            />
          </div>
          <div>
            <label className="block font-semibold text-slate-800 dark:text-slate-200 mb-1">
              Tác giả / Đơn vị ở chân trang
            </label>
            <input
              type="text"
              value={settings.authorUnit}
              onChange={(e) => updateSettings({ authorUnit: e.target.value })}
              className="w-full rounded border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 px-2.5 py-1.5"
            />
          </div>
        </div>

        {/* Hình nền vùng làm việc */}
        <div>
          <div className="font-semibold text-slate-800 dark:text-slate-200 mb-1.5">
            Hình nền vùng làm việc (Workspace)
          </div>
          <div className="grid grid-cols-3 gap-2">
            {(
              [
                ['dongson_map', 'Trống đồng & Bản đồ VN'],
                ['subtle_grid', 'Lưới kỹ thuật mờ'],
                ['none', 'Nền trơn tối giản'],
              ] as Array<[BackdropStyle, string]>
            ).map(([key, label]) => (
              <button
                key={key}
                type="button"
                onClick={() => setBackdropStyle(key)}
                className={`rounded-lg border px-2.5 py-2 text-center font-medium ${
                  settings.backdropStyle === key
                    ? 'border-blue-600 bg-blue-50 text-blue-900 dark:bg-blue-950/60 dark:text-blue-200'
                    : 'border-slate-200 dark:border-slate-700 text-slate-700 dark:text-slate-300'
                }`}
              >
                {label}
              </button>
            ))}
          </div>
        </div>

        {/* Chế độ Sáng / Tối */}
        <div>
          <div className="font-semibold text-slate-800 dark:text-slate-200 mb-1.5">
            Chế độ hiển thị
          </div>
          <div className="grid grid-cols-2 gap-2">
            <button
              type="button"
              onClick={() => setMode('light')}
              className={`inline-flex items-center justify-center gap-2 rounded-lg border px-3 py-2 font-medium ${
                settings.mode === 'light'
                  ? 'border-blue-600 bg-blue-50 text-blue-900 dark:bg-blue-950/60 dark:text-blue-200'
                  : 'border-slate-200 dark:border-slate-700 text-slate-700 dark:text-slate-300'
              }`}
            >
              <Sun className="h-3.5 w-3.5" />
              Giao diện Sáng
            </button>
            <button
              type="button"
              onClick={() => setMode('dark')}
              className={`inline-flex items-center justify-center gap-2 rounded-lg border px-3 py-2 font-medium ${
                settings.mode === 'dark'
                  ? 'border-blue-600 bg-blue-50 text-blue-900 dark:bg-blue-950/60 dark:text-blue-200'
                  : 'border-slate-200 dark:border-slate-700 text-slate-700 dark:text-slate-300'
              }`}
            >
              <Moon className="h-3.5 w-3.5" />
              Giao diện Tối
            </button>
          </div>
        </div>

        {/* Mật độ */}
        <div>
          <div className="font-semibold text-slate-800 dark:text-slate-200 mb-1.5">
            Mật độ bố cục
          </div>
          <div className="grid grid-cols-2 gap-2">
            <button
              type="button"
              onClick={() => setDensity('detailed')}
              className={`inline-flex items-center justify-center gap-2 rounded-lg border px-3 py-2 font-medium ${
                settings.density === 'detailed'
                  ? 'border-blue-600 bg-blue-50 text-blue-900 dark:bg-blue-950/60 dark:text-blue-200'
                  : 'border-slate-200 dark:border-slate-700 text-slate-700 dark:text-slate-300'
              }`}
            >
              <Monitor className="h-3.5 w-3.5" />
              Chi tiết (Thoáng)
            </button>
            <button
              type="button"
              onClick={() => setDensity('compact')}
              className={`inline-flex items-center justify-center gap-2 rounded-lg border px-3 py-2 font-medium ${
                settings.density === 'compact'
                  ? 'border-blue-600 bg-blue-50 text-blue-900 dark:bg-blue-950/60 dark:text-blue-200'
                  : 'border-slate-200 dark:border-slate-700 text-slate-700 dark:text-slate-300'
              }`}
            >
              Gọn gàng (Mật độ cao)
            </button>
          </div>
        </div>

        {/* Bảng màu */}
        <div>
          <div className="font-semibold text-slate-800 dark:text-slate-200 mb-1.5">
            Bảng màu chủ đạo
          </div>
          <div className="grid grid-cols-2 gap-2">
            {(Object.keys(ACCENT_PRESETS) as AccentPalette[]).map((key) => (
              <button
                key={key}
                type="button"
                onClick={() => setAccent(key)}
                className={`rounded-lg border px-3 py-2 text-left font-medium ${
                  settings.accent === key
                    ? 'border-blue-600 bg-blue-50 text-blue-900 dark:bg-blue-950/60 dark:text-blue-200'
                    : 'border-slate-200 dark:border-slate-700 text-slate-700 dark:text-slate-300'
                }`}
              >
                {ACCENT_PRESETS[key].label}
              </button>
            ))}
          </div>
        </div>

        {/* Phông chữ */}
        <div>
          <div className="font-semibold text-slate-800 dark:text-slate-200 mb-1.5">
            Phông chữ hiển thị
          </div>
          <select
            value={settings.font}
            onChange={(e) => setFont(e.target.value as FontPreset)}
            className="w-full rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 px-3 py-2 text-slate-800 dark:text-slate-200"
          >
            {(Object.keys(FONT_PRESETS) as FontPreset[]).map((k) => (
              <option key={k} value={k}>
                {FONT_PRESETS[k].label}
              </option>
            ))}
          </select>
        </div>

        <div className="flex items-center justify-between pt-2 border-t border-slate-200 dark:border-slate-800">
          <button
            type="button"
            onClick={resetTheme}
            className="inline-flex items-center gap-1.5 text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-100"
          >
            <RotateCcw className="h-3.5 w-3.5" />
            Khôi phục mặc định
          </button>
          <button
            type="button"
            onClick={onClose}
            className="rounded-lg bg-slate-900 dark:bg-slate-100 px-4 py-2 font-medium text-white dark:text-slate-900"
          >
            Đóng
          </button>
        </div>
      </div>
    </ModalDialog>
  );
};
