import React, { useEffect, useState } from 'react';
import {
  AppWindow,
  Eraser,
  EyeOff,
  Globe,
  GlobeLock,
  Keyboard,
  Lock,
  MessageSquare,
  RefreshCw,
  Unlock,
  Volume2,
  VolumeX,
} from 'lucide-react';
import { useClassManagementBridge } from '../../logic/bridge';
import { classMonitorController } from '../../logic/class-monitor/class-monitor.service';
import { CleanupConfirmModal } from './CleanupConfirmModal';
import { LockMessageModal } from './LockMessageModal';
import { QuickLaunchModal } from './QuickLaunchModal';

/**
 * Thanh 8 thao tác điều khiển nhanh tích hợp sẵn trong module `class-management`.
 * Thuần giao diện (`ui/`), chỉ đọc trạng thái và phát hành động thông qua `useClassManagementBridge()`.
 */
export const QuickControlsBar: React.FC = () => {
  const {
    state,
    contextMachines,
    targetMachines,
    quickSummary,
    actions,
  } = useClassManagementBridge();

  const [lockMsgModalOpen, setLockMsgModalOpen] = useState(false);
  const [quickLaunchOpen, setQuickLaunchOpen] = useState(false);
  const [cleanupConfirmOpen, setCleanupConfirmOpen] = useState(false);
  const [, setLockTick] = useState(0);

  useEffect(() => {
    return classMonitorController.subscribeLockSync(() => {
      setLockTick((t) => t + 1);
    });
  }, []);

  const selectedCount = state.selectedMachineIds.length;
  const onlineTargetMachines = targetMachines.filter(
    (m) =>
      m.powerStatus === 'online' &&
      !state.machineStates[m.id]?.simulatedAgentError
  );
  const basis =
    onlineTargetMachines.length > 0 ? onlineTargetMachines : targetMachines;

  const targetIdsForLock = targetMachines.map((m) => m.id);
  const onlineIdsForLock = onlineTargetMachines.map((m) => m.id);
  const lockSummary = classMonitorController.getLockSyncSummary(
    targetIdsForLock,
    onlineIdsForLock
  );
  const isTargetScreenLocked = lockSummary.isLockedMode;
  const isTargetBlack =
    basis.length > 0 &&
    basis.every((m) => state.machineStates[m.id]?.blackScreen);
  const isTargetInputLocked =
    basis.length > 0 &&
    basis.every((m) => state.machineStates[m.id]?.inputLocked);
  const isTargetNetBlocked =
    basis.length > 0 &&
    basis.every((m) => state.machineStates[m.id]?.internetBlocked);
  const isTargetMuted =
    basis.length > 0 && basis.every((m) => state.machineStates[m.id]?.muted);

  const latestAudit = state.quickControlAuditLogs[0];

  const btnBase =
    'inline-flex items-center gap-1.5 rounded-md border px-2.5 py-1.5 text-xs font-medium transition-colors whitespace-nowrap shrink-0';

  return (
    <>
      <div className="rounded-lg border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-3 space-y-2.5">
        <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-100 dark:border-slate-800 pb-2 text-xs">
          <div className="flex flex-wrap items-center gap-2 text-slate-700 dark:text-slate-200">
            <span className="font-semibold">
              8 Thao tác điều khiển nhanh
            </span>
            <span aria-hidden="true" className="text-slate-300 dark:text-slate-700">
              ·
            </span>
            <span className="text-slate-500 dark:text-slate-400 tabular-nums">
              Phạm vi:{' '}
              {selectedCount > 0
                ? `${selectedCount} máy đang chọn`
                : `Toàn bộ đang hiển thị (${contextMachines.length} máy)`}
            </span>
          </div>

          <div className="flex flex-wrap items-center gap-3 text-[11px] font-mono tabular-nums text-slate-500 dark:text-slate-400">
            <span>Khóa: {lockSummary.confirmedLockedCount}</span>
            <span>Che: {quickSummary.blackScreenCount}</span>
            <span>Phím/Chuột: {quickSummary.inputLockedCount}</span>
            <span>Chặn Net: {quickSummary.internetBlockedCount}</span>
            <span>Tắt tiếng: {quickSummary.mutedCount}</span>
            {lockSummary.errorCount > 0 && (
              <span className="text-rose-600 dark:text-rose-400">
                Lỗi khóa/mở: {lockSummary.errorCount}
                {lockSummary.errorCodes.length > 0
                  ? ` (${lockSummary.errorCodes.join(', ')})`
                  : ''}
              </span>
            )}
            {quickSummary.errorMachineCount > 0 && (
              <span className="text-amber-700 dark:text-amber-400">
                Ngoại tuyến/Lỗi: {quickSummary.errorMachineCount}
              </span>
            )}
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          {/* 1. Khóa máy + nút sửa thông điệp khóa */}
          <div className="inline-flex items-center rounded-md border border-slate-200 dark:border-slate-700 overflow-hidden shrink-0">
            <button
              type="button"
              title={
                lockSummary.badgeNote
                  ? `${isTargetScreenLocked ? 'Mở máy' : 'Khóa máy'} — ${lockSummary.badgeNote}`
                  : isTargetScreenLocked
                  ? 'Gửi set_control: normal'
                  : 'Gửi set_control: locked'
              }
              onClick={() => {
                if (isTargetScreenLocked) {
                  const unlockTargets = Array.from(
                    new Set([...lockSummary.lockedClientIds, ...targetIdsForLock])
                  );
                  classMonitorController.dispatchMonitorCommand('unlock_machine', unlockTargets, {
                    action: 'set_control',
                    controlState: 'normal',
                  });
                } else {
                  classMonitorController.dispatchMonitorCommand('lock_machine', targetIdsForLock, {
                    action: 'set_control',
                    controlState: 'locked',
                  });
                }
              }}
              className={`inline-flex items-center gap-1.5 px-2.5 py-1.5 text-xs font-medium whitespace-nowrap shrink-0 transition-colors ${
                isTargetScreenLocked
                  ? 'bg-emerald-50 dark:bg-emerald-950/60 text-emerald-800 dark:text-emerald-300'
                  : 'bg-slate-50 dark:bg-slate-800 text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-700'
              }`}
            >
              {isTargetScreenLocked ? (
                <Unlock className="h-3.5 w-3.5 text-emerald-600" />
              ) : (
                <Lock className="h-3.5 w-3.5 text-amber-600" />
              )}
              <span>
                {isTargetScreenLocked ? '1. Mở máy' : '1. Khóa máy'}
              </span>
              {lockSummary.badgeNote && (
                <span className="text-[10px] opacity-80 font-normal">
                  ({lockSummary.badgeNote})
                </span>
              )}
            </button>
            <button
              type="button"
              onClick={() => setLockMsgModalOpen(true)}
              className="border-l border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 px-2 py-1.5 text-slate-500 hover:text-amber-700 dark:hover:text-amber-300 hover:bg-slate-50 dark:hover:bg-slate-800"
              title="Sửa thông điệp hiển thị khi khóa máy"
            >
              <MessageSquare className="h-3.5 w-3.5" />
            </button>
          </div>

          {/* 2. Che màn */}
          <button
            type="button"
            onClick={() => actions.runQuickControl('black_screen')}
            className={`${btnBase} ${
              isTargetBlack
                ? 'border-slate-900 dark:border-slate-200 bg-slate-900 dark:bg-slate-100 text-white dark:text-slate-900'
                : 'border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-700'
            }`}
          >
            <EyeOff className="h-3.5 w-3.5" />
            <span>{isTargetBlack ? '2. Hiện màn' : '2. Che màn'}</span>
          </button>

          {/* 3. Khóa / mở khóa phím và chuột */}
          <button
            type="button"
            onClick={() => actions.runQuickControl('lock_input')}
            className={`${btnBase} ${
              isTargetInputLocked
                ? 'border-amber-500 bg-amber-50 dark:bg-amber-950/50 text-amber-800 dark:text-amber-300'
                : 'border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-700'
            }`}
          >
            <Keyboard className="h-3.5 w-3.5 text-amber-600" />
            <span>
              {isTargetInputLocked
                ? '3. Mở phím chuột'
                : '3. Khóa phím chuột'}
            </span>
          </button>

          {/* 4. Chặn / Mở Internet (giữ LAN) */}
          <button
            type="button"
            onClick={() => actions.runQuickControl('toggle_internet')}
            className={`${btnBase} ${
              isTargetNetBlocked
                ? 'border-red-500 bg-red-50 dark:bg-red-950/50 text-red-700 dark:text-red-300'
                : 'border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-700'
            }`}
          >
            {isTargetNetBlocked ? (
              <Globe className="h-3.5 w-3.5 text-emerald-600" />
            ) : (
              <GlobeLock className="h-3.5 w-3.5 text-red-600" />
            )}
            <span>
              {isTargetNetBlocked
                ? '4. Mở Internet'
                : '4. Chặn Internet'}
            </span>
          </button>

          {/* 5. Tắt / mở tiếng */}
          <button
            type="button"
            onClick={() => actions.runQuickControl('toggle_mute')}
            className={`${btnBase} ${
              isTargetMuted
                ? 'border-indigo-500 bg-indigo-50 dark:bg-indigo-950/50 text-indigo-700 dark:text-indigo-300'
                : 'border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-700'
            }`}
          >
            {isTargetMuted ? (
              <Volume2 className="h-3.5 w-3.5 text-emerald-600" />
            ) : (
              <VolumeX className="h-3.5 w-3.5" />
            )}
            <span>{isTargetMuted ? '5. Mở tiếng' : '5. Tắt tiếng'}</span>
          </button>

          {/* 6. Mở nhanh Ứng dụng / Web */}
          <button
            type="button"
            onClick={() => setQuickLaunchOpen(true)}
            className={`${btnBase} border-blue-200 dark:border-blue-800 bg-blue-50/70 dark:bg-blue-950/40 text-blue-800 dark:text-blue-200 hover:bg-blue-100 dark:hover:bg-blue-900/50`}
          >
            <AppWindow className="h-3.5 w-3.5" />
            <span>6. Mở nhanh App / Web</span>
          </button>

          {/* 7. Dọn dẹp ứng dụng (có thể chuyển Hỏi / Dọn ngay) */}
          <div className="inline-flex items-center rounded-md border border-slate-200 dark:border-slate-700 overflow-hidden shrink-0">
            <button
              type="button"
              onClick={() => {
                if (state.cleanupConfirmMode === 'ask') {
                  setCleanupConfirmOpen(true);
                } else {
                  actions.runQuickControl('cleanup_apps', undefined, {
                    cleanupMode: 'immediate',
                  });
                }
              }}
              className="inline-flex items-center gap-1.5 bg-slate-50 dark:bg-slate-800 px-2.5 py-1.5 text-xs font-medium text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-700 whitespace-nowrap shrink-0"
            >
              <Eraser className="h-3.5 w-3.5" />
              <span>7. Dọn dẹp ứng dụng</span>
            </button>
            <button
              type="button"
              onClick={() => setCleanupConfirmOpen(true)}
              className="border-l border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 px-2 py-1.5 text-[11px] font-medium text-slate-500 hover:text-slate-900 dark:hover:text-slate-100 whitespace-nowrap shrink-0"
              title="Cấu hình hỏi xác nhận hoặc dọn ngay"
            >
              {state.cleanupConfirmMode === 'ask' ? 'Hỏi' : 'Ngay'}
            </button>
          </div>

          {/* 8. Làm mới trạng thái */}
          <button
            type="button"
            onClick={() => actions.runQuickControl('refresh_state')}
            className={`${btnBase} border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-700`}
          >
            <RefreshCw className="h-3.5 w-3.5 text-emerald-600" />
            <span>8. Làm mới</span>
          </button>
        </div>

        {/* Phản hồi tóm tắt lệnh gần nhất */}
        {latestAudit && (
          <div className="pt-1.5 border-t border-slate-100 dark:border-slate-800 flex flex-wrap items-center justify-between gap-2 text-[11px]">
            <span className="text-slate-700 dark:text-slate-200">
              <strong className="font-semibold">{latestAudit.actionLabel}:</strong>{' '}
              {latestAudit.paramsSummary}
            </span>
            <span className="font-mono text-slate-400 tabular-nums">
              {new Date(latestAudit.timestamp).toLocaleTimeString('vi-VN')}
            </span>
          </div>
        )}
      </div>

      <LockMessageModal
        open={lockMsgModalOpen}
        initialMessage={state.defaultLockMessage}
        targetCount={targetMachines.length}
        hasLockedTarget={basis.some(
          (m) => state.machineStates[m.id]?.screenLocked
        )}
        onClose={() => setLockMsgModalOpen(false)}
        onSaveOnly={(msg) => actions.updateLockMessage(msg, true)}
        onSaveAndLock={(msg) => {
          actions.updateLockMessage(msg, false);
          if (isTargetScreenLocked) {
            actions.updateLockMessage(msg, true);
          } else {
            classMonitorController.dispatchMonitorCommand('lock_machine', targetIdsForLock, {
              action: 'set_control',
              controlState: 'locked',
              lockMessage: msg,
            });
          }
        }}
      />

      <QuickLaunchModal
        open={quickLaunchOpen}
        selectedCount={selectedCount}
        contextCount={contextMachines.length}
        onlineCount={
          contextMachines.filter((m) => m.powerStatus === 'online').length
        }
        onClose={() => setQuickLaunchOpen(false)}
        onLaunch={(params) =>
          actions.runQuickControl('quick_launch', undefined, params)
        }
      />

      <CleanupConfirmModal
        open={cleanupConfirmOpen}
        targetMachines={targetMachines}
        machineStates={state.machineStates}
        cleanupMode={state.cleanupConfirmMode}
        onChangeMode={(mode) => actions.setCleanupConfirmMode(mode)}
        onClose={() => setCleanupConfirmOpen(false)}
        onConfirmCleanup={() =>
          actions.runQuickControl('cleanup_apps', undefined, {
            cleanupMode: state.cleanupConfirmMode,
          })
        }
      />
    </>
  );
};
