import React, { useState } from 'react';
import {
  AlertOctagon,
  GitBranch,
  History,
  Power,
  RotateCcw,
  ShieldAlert,
} from 'lucide-react';
import { useModuleRegistryList, useModuleSnapshots } from '../../core/hooks/useCoreStore';
import { moduleRegistry } from '../../core/module-registry/ModuleRegistry';
import { useUiTheme } from '../themes/ThemeContext';

interface ModuleShellBarProps {
  moduleId: string;
  isDeveloperMode?: boolean;
  children: React.ReactNode;
}

export const ModuleShellBar: React.FC<ModuleShellBarProps> = ({
  moduleId,
  isDeveloperMode = false,
  children,
}) => {
  const modules = useModuleRegistryList();
  const snapshots = useModuleSnapshots(moduleId);
  const { cardPadding, sectionGap } = useUiTheme();
  const mod = modules.find((m) => m.manifest.id === moduleId);
  const [showVersions, setShowVersions] = useState(false);

  if (!mod) return null;

  const { manifest, status, errorMessage, versions } = mod;

  const handleSimulateCrash = () => {
    if (!isDeveloperMode) return;
    moduleRegistry.setStatus(
      moduleId,
      'error',
      `Lỗi mô phỏng tại ${manifest.id} (${new Date().toLocaleTimeString('vi-VN')})`
    );
  };

  const handleTogglePower = () => {
    if (!isDeveloperMode) return;
    moduleRegistry.setStatus(moduleId, status === 'disabled' ? 'ready' : 'disabled');
  };

  const handleRollbackLatest = () => {
    const latestSnap = snapshots[0];
    if (latestSnap) {
      moduleRegistry.rollbackModule(moduleId, latestSnap.snapshotId);
    } else {
      moduleRegistry.setStatus(moduleId, 'ready');
    }
  };

  return (
    <div className={sectionGap}>
      {isDeveloperMode && (
        <div
          className={`border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 rounded-lg ${cardPadding}`}
        >
          <div className="flex flex-wrap items-start justify-between gap-4">
            <div className="min-w-0 flex-1">
              <div className="flex flex-wrap items-center gap-2 text-xs text-slate-500 dark:text-slate-400">
                <span className="font-mono text-slate-600 dark:text-slate-300">
                  {manifest.id}
                </span>
                <span aria-hidden="true">·</span>
                <span className="font-mono tabular-nums">v{manifest.version}</span>
                <span aria-hidden="true">·</span>
                <span>Entry: {manifest.entry}</span>
                <span aria-hidden="true">·</span>
                <span
                  className={
                    status === 'ready'
                      ? 'font-medium text-emerald-700 dark:text-emerald-400'
                      : status === 'error'
                      ? 'font-medium text-red-700 dark:text-red-400'
                      : 'font-medium text-amber-700 dark:text-amber-400'
                  }
                >
                  {status === 'ready'
                    ? 'Đang hoạt động'
                    : status === 'error'
                    ? 'Đang cô lập lỗi'
                    : 'Đã tạm tắt'}
                </span>
              </div>
              <h1 className="mt-1 text-xl font-semibold text-slate-900 dark:text-slate-100">
                {manifest.name}
              </h1>
              <p className="mt-0.5 text-sm text-slate-600 dark:text-slate-400">
                {manifest.description}
              </p>
            </div>

            <div className="flex flex-wrap items-center gap-2 shrink-0">
              <button
                type="button"
                onClick={() => setShowVersions((v) => !v)}
                className="inline-flex items-center gap-1.5 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 px-3 py-1.5 text-xs font-medium text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-700 whitespace-nowrap shrink-0"
              >
                <History className="h-3.5 w-3.5 text-slate-500 dark:text-slate-400" />
                Versions ({versions.length})
              </button>

              <button
                type="button"
                onClick={handleTogglePower}
                className={`inline-flex items-center gap-1.5 rounded-lg border px-3 py-1.5 text-xs font-medium whitespace-nowrap shrink-0 ${
                  status === 'disabled'
                    ? 'border-emerald-200 bg-emerald-50 text-emerald-800 hover:bg-emerald-100 dark:border-emerald-800 dark:bg-emerald-950/60 dark:text-emerald-300'
                    : 'border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-700'
                }`}
              >
                <Power className="h-3.5 w-3.5" />
                {status === 'disabled' ? 'Bật lại module' : 'Tắt module'}
              </button>

              <button
                type="button"
                onClick={handleSimulateCrash}
                className="inline-flex items-center gap-1.5 rounded-lg border border-red-200 dark:border-red-900 bg-white dark:bg-slate-800 px-3 py-1.5 text-xs font-medium text-red-700 dark:text-red-400 hover:bg-red-50 dark:hover:bg-red-950/50 whitespace-nowrap shrink-0"
              >
                <AlertOctagon className="h-3.5 w-3.5" />
                Mô phỏng lỗi
              </button>
            </div>
          </div>

          {showVersions && (
          <div className="mt-4 border-t border-slate-200 dark:border-slate-800 pt-4 grid grid-cols-1 lg:grid-cols-2 gap-6">
            <div>
              <h4 className="text-xs font-semibold text-slate-800 dark:text-slate-200 flex items-center gap-1.5">
                <GitBranch className="h-3.5 w-3.5 text-blue-600 dark:text-blue-400" />
                Lịch sử phiên bản & Bản chụp Rollback
              </h4>
              <div className="mt-2 divide-y divide-slate-100 dark:divide-slate-800 border border-slate-200 dark:border-slate-800 rounded-lg bg-slate-50/50 dark:bg-slate-950/40">
                {versions.map((ver, idx) => (
                  <div
                    key={`${ver.version}-${idx}`}
                    className="flex items-center justify-between gap-3 px-3 py-2 text-xs"
                  >
                    <div className="min-w-0">
                      <div className="font-medium text-slate-900 dark:text-slate-100 tabular-nums">
                        v{ver.version} · Nguồn: {ver.source}
                      </div>
                      <div className="text-slate-500 dark:text-slate-400 truncate">
                        {ver.changelog}
                      </div>
                    </div>
                    {ver.snapshotId && (
                      <button
                        type="button"
                        onClick={() =>
                          moduleRegistry.rollbackModule(moduleId, ver.snapshotId!)
                        }
                        className="inline-flex items-center gap-1 rounded border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 px-2.5 py-1 text-xs font-medium text-slate-700 dark:text-slate-200 hover:bg-slate-100 shrink-0"
                      >
                        <RotateCcw className="h-3 w-3" />
                        Rollback
                      </button>
                    )}
                  </div>
                ))}
                {snapshots.length > 0 && (
                  <div className="px-3 py-2 bg-white dark:bg-slate-900 text-xs text-slate-500 dark:text-slate-400 flex items-center justify-between">
                    <span>Tổng số bản chụp lưu trữ: {snapshots.length}</span>
                    <button
                      type="button"
                      onClick={handleRollbackLatest}
                      className="text-blue-700 dark:text-blue-400 font-medium hover:underline"
                    >
                      Khôi phục bản gần nhất
                    </button>
                  </div>
                )}
              </div>
            </div>

            <div>
              <h4 className="text-xs font-semibold text-slate-800 dark:text-slate-200">
                Cổng giao tiếp EventBus (manifest.json)
              </h4>
              <div className="mt-2 space-y-2 rounded-lg border border-slate-200 dark:border-slate-800 bg-slate-50/50 dark:bg-slate-950/40 p-3 text-xs">
                <div>
                  <span className="font-medium text-slate-700 dark:text-slate-300">
                    Sự kiện phát ra (Publishes):
                  </span>
                  <div className="mt-1 font-mono text-slate-600 dark:text-slate-400">
                    {manifest.channels.publishes.length > 0
                      ? manifest.channels.publishes.join(', ')
                      : 'Không phát sự kiện'}
                  </div>
                </div>
                <div className="border-t border-slate-200 dark:border-slate-800 pt-2">
                  <span className="font-medium text-slate-700 dark:text-slate-300">
                    Sự kiện lắng nghe (Subscribes):
                  </span>
                  <div className="mt-1 font-mono text-slate-600 dark:text-slate-400">
                    {manifest.channels.subscribes.length > 0
                      ? manifest.channels.subscribes.join(', ')
                      : 'Không đăng ký sự kiện'}
                  </div>
                </div>
                <div className="border-t border-slate-200 dark:border-slate-800 pt-2">
                  <span className="font-medium text-slate-700 dark:text-slate-300">
                    Phụ thuộc:
                  </span>{' '}
                  <span className="font-mono text-slate-600 dark:text-slate-400">
                    {manifest.dependencies.length > 0
                      ? manifest.dependencies.join(', ')
                      : 'Độc lập (Không phụ thuộc)'}
                  </span>
                </div>
              </div>
            </div>
          </div>
          )}
        </div>
      )}

      {status === 'disabled' ? (
        <div className="rounded-lg border border-amber-200 dark:border-amber-900 bg-amber-50/60 dark:bg-amber-950/40 p-6">
          <div className="flex items-start justify-between gap-4">
            <div>
              <h3 className="text-sm font-semibold text-amber-900 dark:text-amber-100">
                Module "{manifest.name}" đang tạm tắt
              </h3>
              <p className="mt-1 text-sm text-amber-800 dark:text-amber-300">
                Giao diện và tác vụ của module này được ngắt độc lập. Các module khác trong
                LapManager Modular vẫn hoạt động bình thường.
              </p>
            </div>
            <button
              type="button"
              onClick={() => moduleRegistry.setStatus(moduleId, 'ready')}
              className="rounded-lg bg-slate-900 dark:bg-slate-100 px-4 py-2 text-xs font-medium text-white dark:text-slate-900 hover:bg-slate-800 whitespace-nowrap shrink-0"
            >
              Kích hoạt lại
            </button>
          </div>
        </div>
      ) : status === 'error' ? (
        <div className="rounded-lg border border-red-200 dark:border-red-900 bg-red-50/70 dark:bg-red-950/40 p-6">
          <div className="flex items-start gap-3">
            <ShieldAlert className="mt-0.5 h-5 w-5 shrink-0 text-red-600 dark:text-red-400" />
            <div className="flex-1 space-y-3">
              <div>
                <h3 className="text-base font-semibold text-red-900 dark:text-red-100">
                  Đã cô lập lỗi tại module "{manifest.name}"
                </h3>
                <p className="mt-1 text-sm text-red-700 dark:text-red-300">
                  Hệ thống đã ngắt kết nối hiển thị của module gặp sự cố để bảo vệ toàn bộ phần
                  mềm quản lý phòng máy.
                </p>
              </div>
              <div className="rounded border border-red-200 dark:border-red-800 bg-white dark:bg-slate-900 px-3 py-2 font-mono text-xs text-red-800 dark:text-red-300">
                Chi tiết: {errorMessage ?? 'Lỗi thực thi nội bộ'}
              </div>
              <div className="flex flex-wrap items-center gap-3">
                <button
                  type="button"
                  onClick={() => moduleRegistry.setStatus(moduleId, 'ready')}
                  className="rounded-lg bg-slate-900 dark:bg-slate-100 px-4 py-2 text-xs font-medium text-white dark:text-slate-900 hover:bg-slate-800"
                >
                  Khởi động lại module
                </button>
                <button
                  type="button"
                  onClick={handleRollbackLatest}
                  className="inline-flex items-center gap-1.5 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 px-4 py-2 text-xs font-medium text-slate-700 dark:text-slate-200 hover:bg-slate-50"
                >
                  <RotateCcw className="h-3.5 w-3.5" />
                  Rollback về bản ổn định
                </button>
              </div>
            </div>
          </div>
        </div>
      ) : (
        children
      )}
    </div>
  );
};
