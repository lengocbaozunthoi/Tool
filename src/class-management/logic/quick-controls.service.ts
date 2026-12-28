import { sqliteStorage } from '../../core/storage-sqlite/SqliteStorage';
import {
  CleanupConfirmMode,
  DEFAULT_LOCK_MESSAGE,
  MachineQuickControlState,
  QuickControlAction,
  QuickControlAuditRecord,
  QuickControlMachineOutcome,
  QuickLaunchEntry,
} from './contracts';
import { classManagementStore } from './state-store';

export interface QuickControlOptions {
  lockMessage?: string;
  launchType?: 'app' | 'url';
  appName?: string;
  launchTarget?: string;
  scopeOverride?: 'context_selected' | 'all_online' | 'all_context';
  cleanupMode?: CleanupConfirmMode;
}

const ACTION_LABELS: Record<QuickControlAction, string> = {
  lock_screen: 'Khóa / Mở khóa màn hình',
  black_screen: 'Che / Hiện màn hình',
  lock_input: 'Khóa / Mở khóa phím & chuột',
  toggle_internet: 'Chặn / Mở Internet (giữ LAN)',
  toggle_mute: 'Tắt / Mở tiếng máy con',
  quick_launch: 'Mở nhanh ứng dụng / Web',
  cleanup_apps: 'Dọn dẹp ứng dụng',
  refresh_state: 'Làm mới trạng thái',
};

/** Chuẩn hóa URL mở nhanh: tự động bổ sung https:// nếu thiếu giao thức */
export function normalizeQuickLaunchUrl(raw: string): string {
  const trimmed = raw.trim();
  if (!trimmed) return 'https://olm.vn';
  if (/^https?:\/\//i.test(trimmed)) return trimmed;
  return `https://${trimmed}`;
}

/**
 * Đồng bộ ngược sang bảng `machines` của `SqliteStorage` (khớp theo `machine.code`)
 * để tab "Máy con (HS)" toàn cục phản ánh cùng trạng thái với bộ điều khiển nhanh.
 */
function syncMachineToCoreSqlite(
  machineCode: string,
  patch: Partial<{
    controlState: 'normal' | 'locked' | 'screen_blanked';
    internetBlocked: boolean;
    muted: boolean;
    activeApp: string;
    lastHeartbeat: string;
  }>
): void {
  const coreMachines = sqliteStorage.getAll('machines');
  const matched = coreMachines.find((cm) => cm.code === machineCode);
  if (matched) {
    sqliteStorage.update('machines', matched.id, patch);
  }
}

/**
 * Dịch vụ xử lý hoàn chỉnh 8 thao tác điều khiển nhanh trong module `class-management`.
 * - Lưu trạng thái bật/tắt chi tiết theo từng máy (`machineStates[machineId]`).
 * - Cô lập lỗi từng máy ngoại tuyến / lỗi kết nối mà không làm gián đoạn các máy còn lại.
 * - Ghi nhật ký chi tiết vào `quickControlAuditLogs`, `module_events_log` và `sqliteStorage.module_audit_logs`.
 */
export const quickControlsService = {
  /**
   * Cập nhật thông điệp khóa màn hình (dùng trước khi khóa hoặc cập nhật nóng khi đang khóa).
   */
  updateLockMessage(message: string, applyToLockedTargets = true): void {
    const cleanMsg = message.trim() || DEFAULT_LOCK_MESSAGE;
    const state = classManagementStore.getState();
    const targetIds = classManagementStore.resolveTargetMachineIds();
    const targetSet = new Set(targetIds);

    classManagementStore.setState((prev) => {
      const nextMachineStates: Record<string, MachineQuickControlState> = {
        ...prev.machineStates,
      };
      if (applyToLockedTargets) {
        for (const id of targetIds) {
          const cur = nextMachineStates[id];
          if (cur && cur.screenLocked) {
            nextMachineStates[id] = {
              ...cur,
              lockMessage: cleanMsg,
            };
          }
        }
      }
      return {
        ...prev,
        defaultLockMessage: cleanMsg,
        machineStates: nextMachineStates,
      };
    });

    if (applyToLockedTargets) {
      const lockedTargets = state.tables.machines.filter(
        (m) => targetSet.has(m.id) && m.screenLocked
      );
      if (lockedTargets.length > 0) {
        classManagementStore.emitModuleEvent({
          sourceSubModule: 'quick-controls',
          eventName: 'CLASS_MGMT_QUICK_CONTROL_EXECUTED',
          targetMachineIds: lockedTargets.map((m) => m.id),
          payloadSummary: `Cập nhật thông điệp khóa màn hình: "${cleanMsg}"`,
          payload: { action: 'lock_screen', lockMessage: cleanMsg },
        });
      }
    }
  },

  execute(
    action: QuickControlAction,
    explicitTargetIds?: string[],
    options?: QuickControlOptions
  ): QuickControlAuditRecord {
    const targetIds = classManagementStore.resolveTargetMachineIds(
      explicitTargetIds,
      options?.scopeOverride
    );
    const targetSet = new Set(targetIds);
    const now = new Date().toISOString();

    const state = classManagementStore.getState();
    const targetMachines = state.tables.machines.filter((m) =>
      targetSet.has(m.id)
    );
    const onlineHealthyTargets = targetMachines.filter(
      (m) =>
        m.powerStatus === 'online' &&
        !state.machineStates[m.id]?.simulatedAgentError
    );

    const outcomes: QuickControlMachineOutcome[] = [];
    let toggledTo: boolean | undefined;
    let paramsSummary = '';

    // Xác định hướng bật/tắt thống nhất dựa trên các máy trực tuyến khỏe mạnh
    const basis =
      onlineHealthyTargets.length > 0 ? onlineHealthyTargets : targetMachines;

    const shouldLockScreen =
      action === 'lock_screen'
        ? !basis.every((m) => state.machineStates[m.id]?.screenLocked)
        : undefined;
    const shouldBlackScreen =
      action === 'black_screen'
        ? !basis.every((m) => state.machineStates[m.id]?.blackScreen)
        : undefined;
    const shouldLockInput =
      action === 'lock_input'
        ? !basis.every((m) => state.machineStates[m.id]?.inputLocked)
        : undefined;
    const shouldBlockInternet =
      action === 'toggle_internet'
        ? !basis.every((m) => state.machineStates[m.id]?.internetBlocked)
        : undefined;
    const shouldMute =
      action === 'toggle_mute'
        ? !basis.every((m) => state.machineStates[m.id]?.muted)
        : undefined;

    const effectiveLockMessage =
      options?.lockMessage?.trim() || state.defaultLockMessage;
    const launchType = options?.launchType ?? 'app';
    const rawTarget =
      options?.launchTarget?.trim() || options?.appName?.trim() || 'Scratch 3.0';
    const normalizedTarget =
      launchType === 'url' ? normalizeQuickLaunchUrl(rawTarget) : rawTarget;
    const launchLabel =
      options?.appName?.trim() ||
      (launchType === 'url'
        ? normalizedTarget.replace(/^https?:\/\//i, '')
        : normalizedTarget);
    const cleanupMode = options?.cleanupMode ?? state.cleanupConfirmMode;

    classManagementStore.setState((prev) => {
      const nextMachineStates: Record<string, MachineQuickControlState> = {
        ...prev.machineStates,
      };
      const nextMachines = prev.tables.machines.map((m) => {
        if (!targetSet.has(m.id)) return m;

        const prevMs = nextMachineStates[m.id] ?? {
          machineId: m.id,
          screenLocked: m.screenLocked,
          lockMessage: prev.defaultLockMessage,
          blackScreen: m.blackScreen,
          inputLocked: m.inputLocked,
          internetBlocked: m.internetBlocked,
          lanConnected: m.powerStatus === 'online',
          muted: m.muted,
          volumeLevel: m.muted ? 0 : 75,
          previousVolume: 75,
          openApps: [],
          launchedItems: [],
          lastSyncedAt: now,
        };

        // Cô lập lỗi: máy ngoại tuyến hoặc đang lỗi agent thì ghi nhận lỗi riêng, không sập lệnh chung
        if (m.powerStatus === 'offline' || prevMs.simulatedAgentError) {
          const reason =
            prevMs.simulatedAgentError ??
            'Máy đang ngoại tuyến — cô lập khỏi lượt thực thi';
          if (action === 'quick_launch') {
            const errEntry: QuickLaunchEntry = {
              id: `ql_${Date.now()}_${m.id}`,
              type: launchType,
              label: launchLabel,
              target: normalizedTarget,
              status: 'error',
              message: reason,
              launchedAt: now,
            };
            nextMachineStates[m.id] = {
              ...prevMs,
              lanConnected: false,
              launchedItems: [errEntry, ...prevMs.launchedItems].slice(0, 8),
            };
          } else if (action === 'refresh_state') {
            nextMachineStates[m.id] = {
              ...prevMs,
              lanConnected: false,
              lastSyncedAt: now,
            };
          }
          outcomes.push({
            machineId: m.id,
            machineCode: m.code,
            status: 'isolated_error',
            detail: reason,
          });
          return m;
        }

        // Máy online & khỏe mạnh -> áp dụng thao tác
        let updatedMachine = { ...m };
        let updatedMs: MachineQuickControlState = {
          ...prevMs,
          lanConnected: true,
          lastSyncedAt: now,
        };

        switch (action) {
          case 'lock_screen': {
            const nextVal = Boolean(shouldLockScreen);
            toggledTo = nextVal;
            updatedMachine.screenLocked = nextVal;
            updatedMs.screenLocked = nextVal;
            updatedMs.lockMessage = effectiveLockMessage;
            syncMachineToCoreSqlite(m.code, {
              controlState: nextVal
                ? 'locked'
                : updatedMs.blackScreen
                ? 'screen_blanked'
                : 'normal',
            });
            outcomes.push({
              machineId: m.id,
              machineCode: m.code,
              status: 'success',
              detail: nextVal
                ? `Đã khóa màn hình ("${effectiveLockMessage}")`
                : 'Đã mở khóa màn hình',
            });
            break;
          }

          case 'black_screen': {
            const nextVal = Boolean(shouldBlackScreen);
            toggledTo = nextVal;
            updatedMachine.blackScreen = nextVal;
            updatedMs.blackScreen = nextVal;
            syncMachineToCoreSqlite(m.code, {
              controlState: nextVal
                ? 'screen_blanked'
                : updatedMs.screenLocked
                ? 'locked'
                : 'normal',
            });
            outcomes.push({
              machineId: m.id,
              machineCode: m.code,
              status: 'success',
              detail: nextVal
                ? 'Đã phủ màn hình đen hoàn toàn'
                : 'Đã gỡ màn hình đen',
            });
            break;
          }

          case 'lock_input': {
            const nextVal = Boolean(shouldLockInput);
            toggledTo = nextVal;
            updatedMachine.inputLocked = nextVal;
            updatedMs.inputLocked = nextVal;
            outcomes.push({
              machineId: m.id,
              machineCode: m.code,
              status: 'success',
              detail: nextVal
                ? 'Đã vô hiệu hóa bàn phím & chuột'
                : 'Đã mở khóa bàn phím & chuột',
            });
            break;
          }

          case 'toggle_internet': {
            const nextVal = Boolean(shouldBlockInternet);
            toggledTo = nextVal;
            updatedMachine.internetBlocked = nextVal;
            updatedMs.internetBlocked = nextVal;
            updatedMs.lanConnected = true; // Luôn duy trì kết nối LAN nội bộ với máy chủ
            syncMachineToCoreSqlite(m.code, { internetBlocked: nextVal });
            outcomes.push({
              machineId: m.id,
              machineCode: m.code,
              status: 'success',
              detail: nextVal
                ? 'Đã chặn Internet (giữ kết nối LAN nội bộ)'
                : 'Đã mở lại truy cập Internet',
            });
            break;
          }

          case 'toggle_mute': {
            const nextVal = Boolean(shouldMute);
            toggledTo = nextVal;
            const prevVol =
              prevMs.volumeLevel > 0 ? prevMs.volumeLevel : prevMs.previousVolume || 75;
            updatedMachine.muted = nextVal;
            updatedMs.muted = nextVal;
            updatedMs.previousVolume = prevVol;
            updatedMs.volumeLevel = nextVal ? 0 : prevVol;
            syncMachineToCoreSqlite(m.code, { muted: nextVal });
            outcomes.push({
              machineId: m.id,
              machineCode: m.code,
              status: 'success',
              detail: nextVal
                ? 'Đã tắt tiếng (0%)'
                : `Đã bật tiếng (khôi phục ${prevVol}%)`,
            });
            break;
          }

          case 'quick_launch': {
            const displayLabel =
              launchType === 'url' ? `Web: ${launchLabel}` : launchLabel;
            const entry: QuickLaunchEntry = {
              id: `ql_${Date.now()}_${m.id}`,
              type: launchType,
              label: launchLabel,
              target: normalizedTarget,
              status: 'success',
              message:
                launchType === 'url'
                  ? `Đã mở URL ${normalizedTarget}`
                  : `Đã khởi chạy ${launchLabel}`,
              launchedAt: now,
            };
            const nextOpenApps = [
              displayLabel,
              ...prevMs.openApps.filter((x) => x !== displayLabel),
            ].slice(0, 8);
            updatedMachine.activeApp = displayLabel;
            updatedMachine.thumbnailUpdatedAt = now;
            updatedMs.openApps = nextOpenApps;
            updatedMs.launchedItems = [entry, ...prevMs.launchedItems].slice(0, 8);
            syncMachineToCoreSqlite(m.code, {
              activeApp: displayLabel,
              lastHeartbeat: now,
            });
            outcomes.push({
              machineId: m.id,
              machineCode: m.code,
              status: 'success',
              detail: entry.message,
            });
            break;
          }

          case 'cleanup_apps': {
            const closedList = [...prevMs.openApps];
            const closedCount = closedList.length;
            updatedMachine.activeApp = 'Màn hình nền (Đã dọn sạch)';
            updatedMachine.thumbnailUpdatedAt = now;
            updatedMs.openApps = [];
            updatedMs.lastCleanupResult = {
              closedCount,
              cleanedApps: closedList,
              cleanedAt: now,
              mode: cleanupMode,
            };
            syncMachineToCoreSqlite(m.code, {
              activeApp: 'Màn hình nền',
              lastHeartbeat: now,
            });
            outcomes.push({
              machineId: m.id,
              machineCode: m.code,
              status: 'success',
              detail: `Đã đóng ${closedCount} ứng dụng đang mở`,
            });
            break;
          }

          case 'refresh_state': {
            updatedMachine.thumbnailUpdatedAt = now;
            updatedMs.lastSyncedAt = now;
            syncMachineToCoreSqlite(m.code, { lastHeartbeat: now });
            outcomes.push({
              machineId: m.id,
              machineCode: m.code,
              status: 'success',
              detail: 'Đã đồng bộ kết nối LAN, trạng thái khóa & ảnh xem trước',
            });
            break;
          }
        }

        nextMachineStates[m.id] = updatedMs;
        return updatedMachine;
      });

      return {
        ...prev,
        defaultLockMessage:
          action === 'lock_screen' ? effectiveLockMessage : prev.defaultLockMessage,
        machineStates: nextMachineStates,
        tables: {
          ...prev.tables,
          machines: nextMachines,
        },
      };
    });

    const successCount = outcomes.filter((o) => o.status === 'success').length;
    const errorCount = outcomes.filter((o) => o.status === 'isolated_error').length;

    switch (action) {
      case 'lock_screen':
        paramsSummary = toggledTo
          ? `Khóa máy (${successCount} thành công, ${errorCount} lỗi) · Thông điệp: "${effectiveLockMessage}"`
          : `Mở khóa máy (${successCount} thành công, ${errorCount} lỗi)`;
        break;
      case 'black_screen':
        paramsSummary = toggledTo
          ? `Che màn hình đen (${successCount} thành công, ${errorCount} lỗi)`
          : `Gỡ che màn hình (${successCount} thành công, ${errorCount} lỗi)`;
        break;
      case 'lock_input':
        paramsSummary = toggledTo
          ? `Khóa phím & chuột (${successCount} thành công, ${errorCount} lỗi)`
          : `Mở khóa phím & chuột (${successCount} thành công, ${errorCount} lỗi)`;
        break;
      case 'toggle_internet':
        paramsSummary = toggledTo
          ? `Chặn Internet, giữ LAN (${successCount} thành công, ${errorCount} lỗi)`
          : `Mở lại Internet (${successCount} thành công, ${errorCount} lỗi)`;
        break;
      case 'toggle_mute':
        paramsSummary = toggledTo
          ? `Tắt tiếng về 0% (${successCount} thành công, ${errorCount} lỗi)`
          : `Bật lại âm lượng trước đó (${successCount} thành công, ${errorCount} lỗi)`;
        break;
      case 'quick_launch':
        paramsSummary = `Mở nhanh ${
          launchType === 'url' ? 'Web' : 'Ứng dụng'
        }: ${normalizedTarget} (${successCount} thành công, ${errorCount} lỗi)`;
        break;
      case 'cleanup_apps':
        paramsSummary = `Dọn dẹp ứng dụng (${
          cleanupMode === 'ask' ? 'Có xác nhận' : 'Dọn ngay'
        }) · ${successCount} máy hoàn tất, ${errorCount} máy lỗi`;
        break;
      case 'refresh_state':
        paramsSummary = `Làm mới & kiểm tra đồng bộ (${successCount} máy trực tuyến, ${errorCount} máy lỗi/ngoại tuyến)`;
        break;
    }

    const auditRecord: QuickControlAuditRecord = {
      auditId: `qca_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
      action,
      actionLabel: ACTION_LABELS[action],
      toggledTo,
      paramsSummary,
      targetMachineIds: targetIds,
      targetMachineCodes: targetMachines.map((m) => m.code),
      successCount,
      errorCount,
      outcomes,
      timestamp: now,
    };

    classManagementStore.appendQuickControlAudit(auditRecord);

    // Giữ nguyên tên sự kiện CLASS_MGMT_QUICK_CONTROL_EXECUTED
    classManagementStore.emitModuleEvent({
      sourceSubModule: 'quick-controls',
      eventName: 'CLASS_MGMT_QUICK_CONTROL_EXECUTED',
      targetMachineIds: targetIds,
      payloadSummary: paramsSummary,
      payload: {
        action,
        toggledTo,
        successCount,
        errorCount,
        lockMessage: action === 'lock_screen' ? effectiveLockMessage : undefined,
        launchTarget: action === 'quick_launch' ? normalizedTarget : undefined,
        auditRecord,
      },
    });

    // Ghi đồng thời vào bảng `module_audit_logs` chuẩn SQLite của hệ thống
    sqliteStorage.insert('module_audit_logs', {
      id: auditRecord.auditId,
      moduleId: 'class-management',
      action: `quick_control:${action}`,
      actor: 'Giáo viên phòng máy',
      detail: `${paramsSummary} · Máy: ${targetMachines.map((m) => m.code).join(', ')}`,
      createdAt: now,
    });

    return auditRecord;
  },
};
