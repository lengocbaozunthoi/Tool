import React, { useState } from 'react';
import { Cast, Info, MonitorPlay, Square } from 'lucide-react';
import {
  CleanupMode,
  useScreenBroadcastAdapter,
} from '../../domain-logic/modules/screen-broadcast/logic/broadcastLogic';
import { ActionButton } from '../components/ActionButton';
import { useUiTheme } from '../themes/ThemeContext';

export const ScreenBroadcastView: React.FC = () => {
  const { viewModel, actions } = useScreenBroadcastAdapter();
  const { cardPadding, sectionGap } = useUiTheme();

  const { liveConfig, machines, onlineMachines } = viewModel;
  const [sourceMachineId, setSourceMachineId] = useState(liveConfig.sourceMachineId);
  const [targetMode, setTargetMode] = useState<'all' | 'selected'>(liveConfig.targetMode);
  const [selectedIds, setSelectedIds] = useState<string[]>(
    machines.slice(0, 4).map((m) => m.id)
  );
  const [cleanupMode, setCleanupMode] = useState<CleanupMode>(liveConfig.cleanupMode);
  const [fps, setFps] = useState<15 | 30 | 60>(liveConfig.fps);
  const [quality, setQuality] = useState<'standard' | 'hd'>(liveConfig.quality);
  const [fullscreenLock, setFullscreenLock] = useState(liveConfig.fullscreenLock);

  const handleToggleStart = () => {
    if (liveConfig.active) {
      actions.stopBroadcast();
      return;
    }
    actions.startBroadcast({
      sourceMachineId,
      targetMode,
      targetMachineIds: targetMode === 'all' ? ['*'] : selectedIds,
      cleanupMode,
      fps,
      quality,
      fullscreenLock,
    });
  };

  const toggleTarget = (id: string) => {
    setSelectedIds((prev) =>
      prev.includes(id) ? prev.filter((item) => item !== id) : [...prev, id]
    );
  };

  return (
    <div className={sectionGap}>
      <div className="rounded-lg border border-blue-200 dark:border-blue-900 bg-blue-50/50 dark:bg-blue-950/40 px-4 py-3 text-xs text-blue-900 dark:text-blue-200 flex items-start gap-2.5">
        <Info className="h-4 w-4 shrink-0 mt-0.5 text-blue-700 dark:text-blue-400" />
        <div>
          <span className="font-semibold">Phân biệt phạm vi nghiệp vụ:</span> Module{' '}
          <span className="font-mono">screen-broadcast</span> phát luồng màn hình trực tiếp
          (thao tác chuột, hướng dẫn phần mềm) từ máy chủ hoặc máy mẫu sang máy con. Chiếu
          slide kèm câu hỏi tương tác thuộc module{' '}
          <span className="font-mono">interactive-lesson</span>.
        </div>
      </div>

      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
        <div
          className={`lg:col-span-7 rounded-lg border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 ${cardPadding} space-y-5`}
        >
          <div className="flex items-center justify-between border-b border-slate-100 dark:border-slate-800 pb-3">
            <h2 className="text-sm font-semibold text-slate-900 dark:text-slate-100 flex items-center gap-2">
              <Cast className="h-4 w-4 text-blue-600 dark:text-blue-400" />
              Cấu hình phát luồng màn hình
            </h2>
            <span
              className={`text-xs font-medium ${
                liveConfig.active
                  ? 'text-emerald-700 dark:text-emerald-400'
                  : 'text-slate-500 dark:text-slate-400'
              }`}
            >
              {liveConfig.active ? 'Đang phát luồng trực tiếp' : 'Đang chờ phát'}
            </span>
          </div>

          <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
            <div>
              <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1">
                Nguồn màn hình phát
              </label>
              <select
                value={sourceMachineId}
                onChange={(e) => setSourceMachineId(e.target.value)}
                className="w-full rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 px-3 py-2 text-xs"
              >
                <option value="TEACHER_SERVER">Máy chủ Giáo viên (Màn hình chính)</option>
                {onlineMachines.map((m) => (
                  <option key={m.id} value={m.id}>
                    Máy học sinh {m.code} — {m.activeApp}
                  </option>
                ))}
              </select>
            </div>

            <div>
              <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1">
                Chế độ dọn ứng dụng trên máy con
              </label>
              <select
                value={cleanupMode}
                onChange={(e) => setCleanupMode(e.target.value as CleanupMode)}
                className="w-full rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 px-3 py-2 text-xs"
              >
                <option value="ask">Hỏi trước khi thu gọn cửa sổ đang mở</option>
                <option value="always">Luôn dọn / Thu gọn toàn bộ ứng dụng</option>
                <option value="never">Không dọn (Giữ nguyên cửa sổ nền)</option>
              </select>
            </div>
          </div>

          <div className="rounded-lg bg-slate-50 dark:bg-slate-800/60 border border-slate-200 dark:border-slate-700 p-4 space-y-3">
            <div className="text-xs font-semibold text-slate-800 dark:text-slate-200">
              Tùy chọn luồng nâng cao
            </div>
            <div className="grid grid-cols-1 sm:grid-cols-3 gap-3 text-xs">
              <div>
                <label className="block text-slate-500 dark:text-slate-400 mb-1">
                  Tốc độ khung hình
                </label>
                <select
                  value={fps}
                  onChange={(e) => setFps(Number(e.target.value) as 15 | 30 | 60)}
                  className="w-full rounded border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 px-2.5 py-1.5 font-mono"
                >
                  <option value={15}>15 FPS (Tiết kiệm LAN)</option>
                  <option value={30}>30 FPS (Tiêu chuẩn)</option>
                  <option value={60}>60 FPS (Mượt cao)</option>
                </select>
              </div>
              <div>
                <label className="block text-slate-500 dark:text-slate-400 mb-1">
                  Chất lượng hình ảnh
                </label>
                <select
                  value={quality}
                  onChange={(e) => setQuality(e.target.value as 'standard' | 'hd')}
                  className="w-full rounded border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 px-2.5 py-1.5"
                >
                  <option value="standard">Tiêu chuẩn (720p)</option>
                  <option value="hd">Sắc nét (1080p HD)</option>
                </select>
              </div>
              <div className="flex items-end pb-1">
                <label className="inline-flex items-center gap-2 text-slate-700 dark:text-slate-300 cursor-pointer">
                  <input
                    type="checkbox"
                    checked={fullscreenLock}
                    onChange={(e) => setFullscreenLock(e.target.checked)}
                    className="h-4 w-4 rounded border-slate-300 text-blue-600"
                  />
                  Chiếm toàn màn hình máy con
                </label>
              </div>
            </div>
          </div>

          <div className="flex items-center justify-between pt-2 gap-4">
            <div className="text-xs text-slate-500 dark:text-slate-400">
              Khi bật phát màn hình, chuyển sang{' '}
              <span className="font-medium text-slate-800 dark:text-slate-200">
                Máy con (Học sinh)
              </span>{' '}
              để kiểm tra luồng nhận trực tiếp.
            </div>
            <ActionButton
              variant={liveConfig.active ? 'danger' : 'primary'}
              onClick={handleToggleStart}
            >
              {liveConfig.active ? (
                <>
                  <Square className="h-3.5 w-3.5" />
                  Dừng phát màn hình
                </>
              ) : (
                <>
                  <MonitorPlay className="h-3.5 w-3.5" />
                  Bắt đầu phát màn hình
                </>
              )}
            </ActionButton>
          </div>
        </div>

        <div
          className={`lg:col-span-5 rounded-lg border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 ${cardPadding} space-y-4`}
        >
          <div className="border-b border-slate-100 dark:border-slate-800 pb-3">
            <h2 className="text-sm font-semibold text-slate-900 dark:text-slate-100">
              Phạm vi máy trạm nhận luồng
            </h2>
          </div>

          <div className="flex gap-2">
            <button
              type="button"
              onClick={() => setTargetMode('all')}
              className={`flex-1 rounded-lg border px-3 py-2 text-xs font-medium ${
                targetMode === 'all'
                  ? 'border-blue-600 bg-blue-50 dark:bg-blue-950/50 text-blue-800 dark:text-blue-200'
                  : 'border-slate-200 dark:border-slate-700 text-slate-600 dark:text-slate-300'
              }`}
            >
              Toàn phòng ({onlineMachines.length} đang bật)
            </button>
            <button
              type="button"
              onClick={() => setTargetMode('selected')}
              className={`flex-1 rounded-lg border px-3 py-2 text-xs font-medium ${
                targetMode === 'selected'
                  ? 'border-blue-600 bg-blue-50 dark:bg-blue-950/50 text-blue-800 dark:text-blue-200'
                  : 'border-slate-200 dark:border-slate-700 text-slate-600 dark:text-slate-300'
              }`}
            >
              Chọn máy ({selectedIds.length})
            </button>
          </div>

          <div className="grid grid-cols-2 gap-2 max-h-60 overflow-y-auto pt-1">
            {machines.map((m) => {
              const checked = targetMode === 'all' || selectedIds.includes(m.id);
              return (
                <label
                  key={m.id}
                  className={`flex items-center justify-between rounded border border-slate-200 dark:border-slate-700 px-3 py-2 text-xs ${
                    targetMode === 'all'
                      ? 'opacity-75 bg-slate-50 dark:bg-slate-800/50'
                      : 'cursor-pointer'
                  }`}
                >
                  <span className="font-mono font-medium text-slate-800 dark:text-slate-200">
                    {m.code}
                  </span>
                  <input
                    type="checkbox"
                    disabled={targetMode === 'all'}
                    checked={checked}
                    onChange={() => toggleTarget(m.id)}
                    className="h-3.5 w-3.5 rounded border-slate-300 text-blue-600"
                  />
                </label>
              );
            })}
          </div>
        </div>
      </div>
    </div>
  );
};
