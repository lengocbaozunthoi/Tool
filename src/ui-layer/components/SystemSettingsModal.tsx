import React, { useEffect, useState } from 'react';
import {
  Maximize2,
  Monitor,
  Moon,
  Network,
  Palette,
  RotateCcw,
  SlidersHorizontal,
  Sun,
  Terminal,
} from 'lucide-react';
import { RoomNetworkSettingsPanel } from '../../network-connector/ui/RoomNetworkSettingsPanel';
import {
  ACCENT_PRESETS,
  AccentPalette,
  BackdropStyle,
  FONT_PRESETS,
  FontPreset,
  RESOLUTION_PRESETS,
  ResolutionPreset,
  RibbonLabelMode,
} from '../themes/presets';
import { useUiTheme } from '../themes/ThemeContext';
import { ModalDialog } from './ModalDialog';

export type SystemSettingsTab = 'room' | 'theme';

interface SystemSettingsModalProps {
  open: boolean;
  initialTab?: SystemSettingsTab;
  onClose: () => void;
  onOpenWorkbench?: () => void;
}

const RESOLUTION_OPTIONS: Array<{
  id: ResolutionPreset;
  title: string;
  desc: string;
}> = [
  {
    id: 'auto',
    title: 'Tự động (theo màn hình hiện tại)',
    desc: 'Tự chọn mật độ Ribbon phù hợp khi thay đổi kích thước cửa sổ',
  },
  {
    id: '1366x768',
    title: RESOLUTION_PRESETS['1366x768'].label,
    desc: RESOLUTION_PRESETS['1366x768'].description,
  },
  {
    id: '1600x900',
    title: RESOLUTION_PRESETS['1600x900'].label,
    desc: RESOLUTION_PRESETS['1600x900'].description,
  },
  {
    id: '1920x1080',
    title: RESOLUTION_PRESETS['1920x1080'].label,
    desc: RESOLUTION_PRESETS['1920x1080'].description,
  },
];

const LABEL_MODE_OPTIONS: Array<{ id: RibbonLabelMode; label: string }> = [
  { id: 'always', label: 'Luôn hiện' },
  { id: 'compact', label: 'Rút gọn' },
  { id: 'icon_only', label: 'Chỉ Icon' },
];

export const SystemSettingsModal: React.FC<SystemSettingsModalProps> = ({
  open,
  initialTab = 'room',
  onClose,
  onOpenWorkbench,
}) => {
  const [activeTab, setActiveTab] = useState<SystemSettingsTab>(initialTab);
  const {
    settings,
    effectiveResolution,
    setMode,
    setDensity,
    setAccent,
    setFont,
    setBackdropStyle,
    setResolutionPreset,
    setRibbonLabelMode,
    updateSettings,
    resetTheme,
  } = useUiTheme();

  useEffect(() => {
    if (open) {
      setActiveTab(initialTab);
    }
  }, [open, initialTab]);

  return (
    <ModalDialog
      open={open}
      onClose={onClose}
      title="Cài đặt hệ thống 4.5 — Phòng máy & Giao diện"
      maxWidthClass="max-w-3xl"
    >
      <div className="space-y-4">
        {/* Thanh tab phân tách Cài đặt phòng (network-connector) & Giao diện (ui-layer) */}
        <div className="flex items-center gap-1 border-b border-slate-200 dark:border-slate-800 pb-2 overflow-x-auto">
          <button
            type="button"
            onClick={() => setActiveTab('room')}
            className={`inline-flex items-center gap-1.5 rounded-md px-3 py-1.5 text-xs font-semibold whitespace-nowrap shrink-0 transition-colors ${
              activeTab === 'room'
                ? 'bg-blue-600 text-white'
                : 'text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800'
            }`}
          >
            <Network className="h-3.5 w-3.5" />
            Cài đặt phòng (Kết nối mạng)
          </button>
          <button
            type="button"
            onClick={() => setActiveTab('theme')}
            className={`inline-flex items-center gap-1.5 rounded-md px-3 py-1.5 text-xs font-semibold whitespace-nowrap shrink-0 transition-colors ${
              activeTab === 'theme'
                ? 'bg-blue-600 text-white'
                : 'text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800'
            }`}
          >
            <Palette className="h-3.5 w-3.5" />
            Giao diện &amp; Hiển thị
          </button>
        </div>

        <div className="max-h-[72vh] overflow-y-auto pr-1">
          {activeTab === 'room' ? (
            <div className="space-y-4">
              <RoomNetworkSettingsPanel
                onOpenWorkbench={
                  onOpenWorkbench
                    ? () => {
                        onClose();
                        onOpenWorkbench();
                      }
                    : undefined
                }
              />

              {/* Công tắc bật/tắt Cửa sổ lệnh / Debug Console (TX/RX) — mặc định tắt cho bản chính thức */}
              <div className="rounded-lg border border-slate-200 dark:border-slate-800 bg-slate-50/70 dark:bg-slate-900/60 p-3 flex items-center justify-between gap-3 text-xs">
                <div className="min-w-0 space-y-0.5">
                  <div className="flex items-center gap-1.5 font-semibold text-slate-900 dark:text-slate-100">
                    <Terminal className="h-3.5 w-3.5 text-slate-600 dark:text-slate-300 shrink-0" />
                    <span>Hiển thị Cửa sổ lệnh (Debug)</span>
                  </div>
                  <p className="text-[11px] text-slate-500 dark:text-slate-400">
                    Mặc định tắt ở bản chính thức để tiết kiệm bộ nhớ. Bật nhanh bằng phím tắt{' '}
                    <span className="font-mono">Ctrl+Shift+D</span> hoặc tham số{' '}
                    <span className="font-mono">?debug=1</span>.
                  </p>
                </div>
                <button
                  type="button"
                  role="switch"
                  aria-checked={Boolean(settings.debugConsoleEnabled)}
                  onClick={() =>
                    updateSettings({
                      debugConsoleEnabled: !settings.debugConsoleEnabled,
                    })
                  }
                  className={`relative inline-flex h-6 w-11 shrink-0 cursor-pointer items-center rounded-full border transition-colors ${
                    settings.debugConsoleEnabled
                      ? 'border-blue-600 bg-blue-600'
                      : 'border-slate-300 dark:border-slate-700 bg-slate-200 dark:bg-slate-800'
                  }`}
                >
                  <span
                    className={`inline-block h-4 w-4 transform rounded-full bg-white shadow transition-transform ${
                      settings.debugConsoleEnabled ? 'translate-x-5' : 'translate-x-1'
                    }`}
                  />
                </button>
              </div>
            </div>
          ) : (
            <div className="space-y-5 text-xs">
              <p className="text-slate-600 dark:text-slate-400">
                Tùy chỉnh độ phân giải, tỷ lệ giao diện, kích thước thanh Ribbon và
                chủ đề. Mọi thay đổi được lưu tự động và cập nhật tức thì qua{' '}
                <span className="font-mono">EventBus</span> cùng biến CSS ở{' '}
                <span className="font-mono">:root</span>.
              </p>

              {/* PHẦN MỚI: Độ phân giải & Mật độ thanh Ribbon */}
              <div className="rounded-lg border border-blue-200 dark:border-blue-900 bg-blue-50/40 dark:bg-blue-950/20 p-3.5 space-y-4">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div className="flex items-center gap-1.5 font-bold text-slate-900 dark:text-slate-100">
                    <Maximize2 className="h-4 w-4 text-blue-600 dark:text-blue-400" />
                    <span>Độ phân giải &amp; Mật độ thanh Ribbon</span>
                  </div>
                  <div className="font-mono text-[11px] text-blue-800 dark:text-blue-300 tabular-nums">
                    Ribbon: {effectiveResolution.ribbonHeightPx}px · Nút:{' '}
                    {settings.ribbonBtnWidth}px · Tỷ lệ: {settings.uiScale}%
                  </div>
                </div>

                {/* Preset độ phân giải */}
                <div className="space-y-1.5">
                  <div className="font-semibold text-slate-800 dark:text-slate-200">
                    Preset độ phân giải
                  </div>
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                    {RESOLUTION_OPTIONS.map((opt) => {
                      const active = settings.resolutionPreset === opt.id;
                      return (
                        <button
                          key={opt.id}
                          type="button"
                          onClick={() => setResolutionPreset(opt.id)}
                          className={`rounded-lg border p-2.5 text-left transition-colors ${
                            active
                              ? 'border-blue-600 bg-white dark:bg-slate-900 ring-1 ring-blue-600'
                              : 'border-slate-200 dark:border-slate-700 bg-white/70 dark:bg-slate-900/60 hover:bg-white dark:hover:bg-slate-800'
                          }`}
                        >
                          <div className="font-semibold text-slate-900 dark:text-slate-100">
                            {opt.title}
                          </div>
                          <div className="mt-0.5 text-[11px] text-slate-500 dark:text-slate-400">
                            {opt.desc}
                          </div>
                        </button>
                      );
                    })}
                  </div>
                </div>

                {/* Thanh trượt tùy chỉnh */}
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-4 pt-1">
                  <div className="space-y-1.5">
                    <div className="flex items-center justify-between font-semibold text-slate-800 dark:text-slate-200">
                      <span className="inline-flex items-center gap-1">
                        <SlidersHorizontal className="h-3.5 w-3.5 text-slate-500" />
                        Tỷ lệ hiển thị giao diện
                      </span>
                      <span className="font-mono tabular-nums text-blue-700 dark:text-blue-300">
                        {settings.uiScale}%
                      </span>
                    </div>
                    <input
                      type="range"
                      min={80}
                      max={120}
                      step={5}
                      value={settings.uiScale}
                      onChange={(e) =>
                        updateSettings({ uiScale: Number(e.target.value) })
                      }
                      className="w-full accent-blue-600 cursor-pointer"
                    />
                    <div className="flex justify-between font-mono text-[10px] text-slate-400">
                      <span>80%</span>
                      <span>100%</span>
                      <span>120%</span>
                    </div>
                  </div>

                  <div className="space-y-1.5">
                    <div className="flex items-center justify-between font-semibold text-slate-800 dark:text-slate-200">
                      <span>Độ rộng tối đa nút Ribbon</span>
                      <span className="font-mono tabular-nums text-blue-700 dark:text-blue-300">
                        {settings.ribbonBtnWidth}px
                      </span>
                    </div>
                    <input
                      type="range"
                      min={54}
                      max={90}
                      step={2}
                      value={settings.ribbonBtnWidth}
                      onChange={(e) =>
                        updateSettings({ ribbonBtnWidth: Number(e.target.value) })
                      }
                      className="w-full accent-blue-600 cursor-pointer"
                    />
                    <div className="flex justify-between font-mono text-[10px] text-slate-400">
                      <span>54px</span>
                      <span>68px (1600x900)</span>
                      <span>90px</span>
                    </div>
                  </div>
                </div>

                {/* Chế độ nhãn nút */}
                <div className="space-y-1.5">
                  <div className="font-semibold text-slate-800 dark:text-slate-200">
                    Chế độ nhãn nút Ribbon
                  </div>
                  <div className="grid grid-cols-3 gap-2">
                    {LABEL_MODE_OPTIONS.map((m) => (
                      <button
                        key={m.id}
                        type="button"
                        onClick={() => setRibbonLabelMode(m.id)}
                        className={`rounded-md border px-3 py-1.5 text-center font-medium transition-colors whitespace-nowrap shrink-0 ${
                          settings.ribbonLabelMode === m.id
                            ? 'border-blue-600 bg-blue-600 text-white'
                            : 'border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 text-slate-700 dark:text-slate-200 hover:bg-slate-50'
                        }`}
                      >
                        {m.label}
                      </button>
                    ))}
                  </div>
                </div>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label className="block font-semibold text-slate-800 dark:text-slate-200 mb-1">
                    Tiêu đề cửa sổ phần mềm
                  </label>
                  <input
                    type="text"
                    value={settings.appTitle}
                    onChange={(e) =>
                      updateSettings({ appTitle: e.target.value })
                    }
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
                    onChange={(e) =>
                      updateSettings({ authorUnit: e.target.value })
                    }
                    className="w-full rounded border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 px-2.5 py-1.5"
                  />
                </div>
              </div>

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

              <div>
                <div className="font-semibold text-slate-800 dark:text-slate-200 mb-1.5">
                  Mật độ bố cục vùng làm việc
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

              <div>
                <div className="font-semibold text-slate-800 dark:text-slate-200 mb-1.5">
                  Bảng màu chủ đạo
                </div>
                <div className="grid grid-cols-2 gap-2">
                  {(Object.keys(ACCENT_PRESETS) as AccentPalette[]).map(
                    (key) => (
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
                    )
                  )}
                </div>
              </div>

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
                  className="inline-flex items-center gap-1.5 text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-100 whitespace-nowrap shrink-0"
                >
                  <RotateCcw className="h-3.5 w-3.5" />
                  Khôi phục mặc định
                </button>
                <button
                  type="button"
                  onClick={onClose}
                  className="rounded-lg bg-slate-900 dark:bg-slate-100 px-4 py-2 font-medium text-white dark:text-slate-900 whitespace-nowrap shrink-0"
                >
                  Đóng
                </button>
              </div>
            </div>
          )}
        </div>
      </div>
    </ModalDialog>
  );
};
