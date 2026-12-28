import React from 'react';
import { Eraser, X } from 'lucide-react';
import {
  CleanupConfirmMode,
  MachineQuickControlState,
  MachineRecord,
} from '../../logic/contracts';

interface CleanupConfirmModalProps {
  open: boolean;
  targetMachines: MachineRecord[];
  machineStates: Record<string, MachineQuickControlState>;
  cleanupMode: CleanupConfirmMode;
  onChangeMode: (mode: CleanupConfirmMode) => void;
  onClose: () => void;
  onConfirmCleanup: () => void;
}

export const CleanupConfirmModal: React.FC<CleanupConfirmModalProps> = ({
  open,
  targetMachines,
  machineStates,
  cleanupMode,
  onChangeMode,
  onClose,
  onConfirmCleanup,
}) => {
  if (!open) return null;

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/50 p-4">
      <div className="w-full max-w-lg rounded-lg border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 shadow-lg overflow-hidden">
        <div className="flex items-center justify-between border-b border-slate-200 dark:border-slate-800 px-5 py-3.5">
          <h3 className="text-sm font-semibold text-slate-900 dark:text-slate-100 flex items-center gap-2">
            <Eraser className="h-4 w-4 text-slate-700 dark:text-slate-200" />
            <span>Xác nhận dọn dẹp ứng dụng trên máy con</span>
          </h3>
          <button
            type="button"
            onClick={onClose}
            className="rounded p-1 text-slate-400 hover:bg-slate-100 dark:hover:bg-slate-800"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        <div className="p-5 space-y-4 text-xs">
          <div className="max-h-40 overflow-y-auto rounded-md border border-slate-200 dark:border-slate-800 divide-y divide-slate-100 dark:divide-slate-800">
            {targetMachines.map((m) => {
              const ms = machineStates[m.id];
              const apps = ms?.openApps ?? [];
              return (
                <div
                  key={m.id}
                  className="px-3 py-2 flex items-center justify-between gap-2"
                >
                  <span className="font-mono font-semibold text-slate-800 dark:text-slate-200">
                    {m.code}
                  </span>
                  <span className="text-slate-500 dark:text-slate-400 truncate">
                    {m.powerStatus === 'offline'
                      ? 'Ngoại tuyến (bỏ qua)'
                      : apps.length > 0
                      ? `${apps.length} ứng dụng: ${apps.join(', ')}`
                      : 'Desktop đã trống'}
                  </span>
                </div>
              );
            })}
          </div>

          <div className="flex items-center justify-between gap-2 rounded-md border border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-800/60 px-3 py-2">
            <span className="text-slate-700 dark:text-slate-300 font-medium">
              Chế độ khi bấm &ldquo;Dọn dẹp ứng dụng&rdquo;:
            </span>
            <select
              value={cleanupMode}
              onChange={(e) =>
                onChangeMode(e.target.value as CleanupConfirmMode)
              }
              className="rounded border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 px-2 py-1 text-xs"
            >
              <option value="ask">Hỏi xác nhận trước khi dọn</option>
              <option value="immediate">Dọn ngay không cần hỏi</option>
            </select>
          </div>

          <div className="flex items-center justify-end gap-2 pt-2 border-t border-slate-100 dark:border-slate-800">
            <button
              type="button"
              onClick={onClose}
              className="rounded-md border border-slate-200 dark:border-slate-700 px-3 py-1.5 font-medium text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800 whitespace-nowrap shrink-0"
            >
              Hủy
            </button>
            <button
              type="button"
              onClick={() => {
                onConfirmCleanup();
                onClose();
              }}
              className="inline-flex items-center gap-1.5 rounded-md bg-slate-900 dark:bg-slate-100 px-3.5 py-1.5 font-medium text-white dark:text-slate-900 hover:opacity-90 whitespace-nowrap shrink-0"
            >
              <Eraser className="h-3.5 w-3.5" />
              <span>Xác nhận dọn ngay</span>
            </button>
          </div>
        </div>
      </div>
    </div>
  );
};
