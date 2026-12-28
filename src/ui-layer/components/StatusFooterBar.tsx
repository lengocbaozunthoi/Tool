import React from 'react';
import {
  AppWindow,
  Maximize2,
  Palette,
  RefreshCw,
  UserCheck,
  ZoomIn,
} from 'lucide-react';
import { useUiTheme } from '../themes/ThemeContext';
import { useSharedUiBridge } from '../ui-bridge/UiBridgeProvider';

interface StatusFooterBarProps {
  onOpenThemeModal: () => void;
}

export const StatusFooterBar: React.FC<StatusFooterBarProps> = ({
  onOpenThemeModal,
}) => {
  const { settings, updateSettings, accentStyle } = useUiTheme();
  const { onlineCount, campusMachines } = useSharedUiBridge();

  const toggleBtnClass = (active: boolean) =>
    `inline-flex items-center gap-1 rounded px-2 py-0.5 text-[11px] font-medium transition-colors whitespace-nowrap border ${
      active
        ? `${accentStyle.activeNavBg} ${accentStyle.activeNavText} border-blue-300 dark:border-blue-800`
        : 'border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-700'
    }`;

  return (
    <footer className="bg-slate-100 dark:bg-slate-900 border-t border-slate-200 dark:border-slate-800 px-3 sm:px-4 py-1.5 flex flex-wrap items-center justify-between gap-2 text-[11px] text-slate-600 dark:text-slate-300 shrink-0 z-20">
      {/* Left: Zoom slider, quick toggles, online counter */}
      <div className="flex flex-wrap items-center gap-2 sm:gap-3">
        <div className="flex items-center gap-1.5">
          <ZoomIn className="h-3.5 w-3.5 text-slate-400 shrink-0" />
          <input
            type="range"
            min={70}
            max={130}
            step={5}
            value={settings.zoomPercent}
            onChange={(e) =>
              updateSettings({ zoomPercent: Number(e.target.value) })
            }
            aria-label="Thu phóng tỷ lệ hiển thị"
            className="w-20 sm:w-24 accent-blue-700 cursor-pointer"
          />
          <span className="font-mono tabular-nums w-9 text-slate-700 dark:text-slate-200">
            {settings.zoomPercent}%
          </span>
        </div>

        <span className="hidden sm:inline text-slate-300 dark:text-slate-700">
          |
        </span>

        <div className="flex flex-wrap items-center gap-1">
          <button
            type="button"
            onClick={() =>
              updateSettings({
                autoRefreshThumbnails: !settings.autoRefreshThumbnails,
              })
            }
            className={toggleBtnClass(settings.autoRefreshThumbnails)}
            title="Tự động cập nhật ảnh thu nhỏ máy con"
          >
            <RefreshCw className="h-3 w-3" />
            <span>Tự động</span>
          </button>

          <button
            type="button"
            onClick={() =>
              updateSettings({ showAppLabel: !settings.showAppLabel })
            }
            className={toggleBtnClass(settings.showAppLabel)}
            title="Hiển thị tên ứng dụng đang chạy trên ô máy trạm"
          >
            <AppWindow className="h-3 w-3" />
            <span>Ứng dụng</span>
          </button>

          <button
            type="button"
            onClick={() =>
              updateSettings({ showStudentName: !settings.showStudentName })
            }
            className={toggleBtnClass(settings.showStudentName)}
            title="Hiển thị tên học sinh ngồi máy"
          >
            <UserCheck className="h-3 w-3" />
            <span>Tên học sinh</span>
          </button>

          <button
            type="button"
            onClick={() =>
              updateSettings({ enlargeGridCards: !settings.enlargeGridCards })
            }
            className={toggleBtnClass(settings.enlargeGridCards)}
            title="Phóng to kích thước ô máy trạm"
          >
            <Maximize2 className="h-3 w-3" />
            <span>Phóng to</span>
          </button>

          <button
            type="button"
            onClick={onOpenThemeModal}
            className={toggleBtnClass(false)}
            title="Tùy chỉnh giao diện, nền Trống đồng và thông tin bản quyền"
          >
            <Palette className="h-3 w-3" />
            <span>Tùy chỉnh</span>
          </button>
        </div>

        <span className="hidden md:inline text-slate-300 dark:text-slate-700">
          |
        </span>

        <span className="font-mono font-semibold text-slate-800 dark:text-slate-100 tabular-nums whitespace-nowrap">
          {onlineCount}/{campusMachines.length} máy trực tuyến
        </span>
      </div>

      {/* Right: Activation status, App name, Author/Unit */}
      <div className="flex flex-wrap items-center gap-x-2 gap-y-0.5 text-[11px] text-slate-500 dark:text-slate-400">
        <span className="text-emerald-700 dark:text-emerald-400 font-medium whitespace-nowrap">
          {settings.activationLabel}
        </span>
        <span aria-hidden="true">·</span>
        <span className="font-medium text-slate-700 dark:text-slate-200 whitespace-nowrap">
          {settings.appTitle}
        </span>
        <span aria-hidden="true">·</span>
        <span className="whitespace-nowrap">{settings.authorUnit}</span>
      </div>
    </footer>
  );
};
