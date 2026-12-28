import React, { useState } from 'react';
import { Cast, SlidersHorizontal, Square } from 'lucide-react';
import { useClassManagementBridge } from '../../logic/bridge';

/**
 * Khung giao diện vỏ cho module con: Trình chiếu (`screen-broadcast`).
 */
export const ScreenBroadcastView: React.FC = () => {
  const { state, contextMachines, actions } = useClassManagementBridge();
  const [sourceType, setSourceType] = useState<'teacher' | 'student'>('teacher');
  const [sourceMachineId, setSourceMachineId] = useState<string>(
    contextMachines[0]?.id ?? 'pc_01'
  );

  const isStreaming = state.broadcast.status === 'streaming';
  const onlineMachines = contextMachines.filter(
    (m) => m.powerStatus === 'online'
  );

  return (
    <div className="grid grid-cols-1 lg:grid-cols-12 gap-5">
      <div className="lg:col-span-6 rounded-lg border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-4 space-y-4 text-xs">
        <div className="flex items-center justify-between border-b border-slate-100 dark:border-slate-800 pb-2.5">
          <h3 className="text-sm font-semibold text-slate-900 dark:text-slate-100 flex items-center gap-2">
            <Cast className="h-4 w-4 text-indigo-600 dark:text-indigo-400" />
            Nguồn phát &amp; Phạm vi trình chiếu
          </h3>
          <span
            className={`font-medium ${
              isStreaming
                ? 'text-emerald-700 dark:text-emerald-400'
                : 'text-slate-500 dark:text-slate-400'
            }`}
          >
            {isStreaming ? 'Đang trình chiếu' : 'Đang chờ'}
          </span>
        </div>

        <div className="space-y-2">
          <div className="font-medium text-slate-700 dark:text-slate-300">
            Chọn nguồn phát:
          </div>
          <div className="grid grid-cols-2 gap-2">
            <button
              type="button"
              onClick={() => setSourceType('teacher')}
              className={`rounded-md border px-3 py-2 font-medium text-left ${
                sourceType === 'teacher'
                  ? 'border-blue-600 bg-blue-50 dark:bg-blue-950/50 text-blue-800 dark:text-blue-200'
                  : 'border-slate-200 dark:border-slate-700 text-slate-700 dark:text-slate-300'
              }`}
            >
              Màn hình Giáo viên
            </button>
            <button
              type="button"
              onClick={() => setSourceType('student')}
              className={`rounded-md border px-3 py-2 font-medium text-left ${
                sourceType === 'student'
                  ? 'border-blue-600 bg-blue-50 dark:bg-blue-950/50 text-blue-800 dark:text-blue-200'
                  : 'border-slate-200 dark:border-slate-700 text-slate-700 dark:text-slate-300'
              }`}
            >
              1 Máy Học sinh làm mẫu
            </button>
          </div>

          {sourceType === 'student' && (
            <select
              value={sourceMachineId}
              onChange={(e) => setSourceMachineId(e.target.value)}
              className="w-full rounded-md border border-slate-300 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 px-3 py-2 text-xs"
            >
              {onlineMachines.map((m) => (
                <option key={m.id} value={m.id}>
                  {m.code} ({m.activeApp})
                </option>
              ))}
            </select>
          )}
        </div>

        <div className="space-y-2 pt-2 border-t border-slate-100 dark:border-slate-800">
          <div className="font-medium text-slate-700 dark:text-slate-300">
            Chế độ dọn ứng dụng học sinh trước khi chiếu:
          </div>
          <div className="flex flex-wrap gap-2">
            {(
              [
                ['ask', 'Hỏi trước khi dọn'],
                ['always', 'Luôn dọn'],
                ['never', 'Không dọn'],
              ] as const
            ).map(([mode, label]) => (
              <button
                key={mode}
                type="button"
                onClick={() => actions.screenBroadcast.setCleanupMode(mode)}
                className={`rounded-md border px-3 py-1.5 font-medium whitespace-nowrap shrink-0 ${
                  state.broadcast.cleanupMode === mode
                    ? 'border-slate-900 dark:border-slate-100 bg-slate-900 dark:bg-slate-100 text-white dark:text-slate-900'
                    : 'border-slate-200 dark:border-slate-700 text-slate-700 dark:text-slate-300'
                }`}
              >
                {label}
              </button>
            ))}
          </div>
        </div>

        <div className="flex items-center gap-3 pt-2">
          {!isStreaming ? (
            <button
              type="button"
              onClick={() =>
                actions.screenBroadcast.startBroadcast({
                  sourceType,
                  sourceMachineId,
                })
              }
              className="inline-flex items-center gap-1.5 rounded-md bg-blue-700 hover:bg-blue-800 px-4 py-2 font-medium text-white whitespace-nowrap shrink-0"
            >
              <Cast className="h-3.5 w-3.5" />
              <span>Bắt đầu trình chiếu</span>
            </button>
          ) : (
            <button
              type="button"
              onClick={() => actions.screenBroadcast.stopBroadcast()}
              className="inline-flex items-center gap-1.5 rounded-md bg-red-600 hover:bg-red-700 px-4 py-2 font-medium text-white whitespace-nowrap shrink-0"
            >
              <Square className="h-3.5 w-3.5" />
              <span>Dừng trình chiếu</span>
            </button>
          )}
        </div>
      </div>

      {/* Cột phải: Tùy chọn nâng cao & trạng thái phiên */}
      <div className="lg:col-span-6 rounded-lg border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-4 space-y-4 text-xs">
        <div className="border-b border-slate-100 dark:border-slate-800 pb-2.5">
          <h3 className="text-sm font-semibold text-slate-900 dark:text-slate-100 flex items-center gap-2">
            <SlidersHorizontal className="h-4 w-4 text-slate-500" />
            Tùy chọn trình chiếu nâng cao
          </h3>
        </div>

        <div className="space-y-3">
          <label className="flex items-center justify-between gap-3 py-1">
            <span className="text-slate-700 dark:text-slate-300">
              Khóa toàn màn hình trên máy học sinh khi đang chiếu
            </span>
            <input
              type="checkbox"
              checked={state.broadcast.fullscreenLock}
              onChange={(e) =>
                actions.screenBroadcast.setAdvancedOptions({
                  fullscreenLock: e.target.checked,
                })
              }
            />
          </label>

          <label className="flex items-center justify-between gap-3 py-1">
            <span className="text-slate-700 dark:text-slate-300">
              Tốc độ khung hình truyền LAN (FPS)
            </span>
            <select
              value={state.broadcast.fps}
              onChange={(e) =>
                actions.screenBroadcast.setAdvancedOptions({
                  fps: Number(e.target.value),
                })
              }
              className="rounded border border-slate-300 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 px-2.5 py-1 font-mono"
            >
              <option value={15}>15 FPS (Tiết kiệm)</option>
              <option value={24}>24 FPS (Chuẩn)</option>
              <option value={30}>30 FPS (Mượt)</option>
            </select>
          </label>
        </div>

        <div className="rounded-md border border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-800/50 p-3 space-y-1 font-mono text-[11px] text-slate-600 dark:text-slate-300">
          <div>Trạng thái: {state.broadcast.status}</div>
          <div>
            Nguồn:{' '}
            {state.broadcast.sourceType === 'teacher'
              ? 'Giáo viên'
              : `Máy HS (${state.broadcast.sourceMachineId ?? '—'})`}
          </div>
          <div>Chế độ dọn ứng dụng: {state.broadcast.cleanupMode}</div>
          <div>
            Số máy nhận:{' '}
            {state.broadcast.status === 'streaming'
              ? state.broadcast.targetMachineIds.length
              : 0}
          </div>
        </div>
      </div>
    </div>
  );
};
