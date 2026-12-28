import React from 'react';
import {
  AlertTriangle,
  AppWindow,
  Eraser,
  EyeOff,
  Globe,
  GlobeLock,
  Keyboard,
  Lock,
  Monitor,
  Volume2,
  VolumeX,
  Wifi,
} from 'lucide-react';
import { useClassManagementBridge } from '../../logic/bridge';

/**
 * Khung giả lập Máy con trực tiếp (`Student Agent Preview`) nằm bên trong `class-management/ui/`.
 * Phản ánh tức thời toàn bộ 8 thao tác điều khiển nhanh theo trạng thái `machineStates[machineId]`.
 */
export const StudentAgentPreviewPanel: React.FC = () => {
  const {
    contextMachines,
    contextSeats,
    contextStudents,
    previewMachine,
    previewMachineState,
    actions,
  } = useClassManagementBridge();

  if (!previewMachine || !previewMachineState) {
    return null;
  }

  const occupantNames = contextSeats
    .filter((s) => s.machineId === previewMachine.id)
    .map(
      (s) => contextStudents.find((st) => st.id === s.studentId)?.fullName
    )
    .filter(Boolean);

  const isOffline = previewMachine.powerStatus === 'offline';
  const hasError = Boolean(previewMachineState.simulatedAgentError);

  return (
    <aside className="rounded-lg border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-4 space-y-3">
      {/* Header chọn máy con đang xem trước */}
      <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-100 dark:border-slate-800 pb-2.5">
        <div className="flex items-center gap-2 text-xs">
          <Monitor className="h-4 w-4 text-blue-600 dark:text-blue-400 shrink-0" />
          <span className="font-semibold text-slate-900 dark:text-slate-100">
            Máy con giả lập (Student Agent Preview)
          </span>
        </div>

        <select
          value={previewMachine.id}
          onChange={(e) => actions.setPreviewMachineId(e.target.value)}
          aria-label="Chọn máy trạm xem trước"
          className="rounded border border-slate-300 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 px-2.5 py-1 font-mono text-xs font-medium text-slate-900 dark:text-slate-100"
        >
          {contextMachines.map((m) => (
            <option key={m.id} value={m.id}>
              {m.code} ({m.powerStatus === 'online' ? 'Trực tuyến' : 'Ngoại tuyến'})
            </option>
          ))}
        </select>
      </div>

      {/* Thanh trạng thái phần cứng / mạng / âm thanh của máy con */}
      <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-[11px] text-slate-600 dark:text-slate-300">
        <span className="font-mono font-semibold text-slate-900 dark:text-slate-100">
          {previewMachine.code}
        </span>
        <span aria-hidden="true">·</span>
        <span>
          HS:{' '}
          <strong>
            {occupantNames.length > 0
              ? occupantNames.join(', ')
              : 'Chưa có HS ngồi'}
          </strong>
        </span>
        <span aria-hidden="true">·</span>
        <span
          className={`inline-flex items-center gap-1 font-medium ${
            isOffline
              ? 'text-slate-500'
              : previewMachineState.internetBlocked
              ? 'text-amber-700 dark:text-amber-400'
              : 'text-emerald-700 dark:text-emerald-400'
          }`}
        >
          {previewMachineState.internetBlocked ? (
            <>
              <GlobeLock className="h-3 w-3" />
              <span>Chặn Internet (LAN vẫn thông)</span>
            </>
          ) : (
            <>
              <Globe className="h-3 w-3" />
              <span>Internet &amp; LAN mở</span>
            </>
          )}
        </span>
        <span aria-hidden="true">·</span>
        <span className="inline-flex items-center gap-1 font-mono tabular-nums">
          {previewMachineState.muted ? (
            <>
              <VolumeX className="h-3 w-3 text-red-600 dark:text-red-400" />
              <span className="text-red-600 dark:text-red-400">
                Tắt tiếng (0%)
              </span>
            </>
          ) : (
            <>
              <Volume2 className="h-3 w-3 text-emerald-600" />
              <span>Âm lượng: {previewMachineState.volumeLevel}%</span>
            </>
          )}
        </span>
        <span aria-hidden="true">·</span>
        <span className="inline-flex items-center gap-1 font-mono tabular-nums text-slate-400">
          <Wifi className="h-3 w-3" />
          <span>
            Đồng bộ:{' '}
            {new Date(previewMachineState.lastSyncedAt).toLocaleTimeString(
              'vi-VN'
            )}
          </span>
        </span>
      </div>

      {/* Màn hình giả lập của máy con */}
      <div className="rounded-lg border border-slate-300 dark:border-slate-700 overflow-hidden">
        {isOffline ? (
          <div className="bg-slate-900 text-slate-300 p-8 text-center space-y-2 min-h-[220px] flex flex-col items-center justify-center">
            <Monitor className="h-8 w-8 text-slate-500" />
            <div className="text-sm font-semibold">
              Máy trạm {previewMachine.code} đang tắt nguồn / Ngoại tuyến
            </div>
            <p className="text-xs text-slate-400 max-w-md">
              Mọi lệnh điều khiển nhanh gửi tới máy này được cô lập an toàn và
              ghi nhận lỗi riêng trong nhật ký mà không ảnh hưởng tới các máy khác.
            </p>
          </div>
        ) : hasError ? (
          <div className="bg-red-950 text-red-100 p-8 text-center space-y-2 min-h-[220px] flex flex-col items-center justify-center">
            <AlertTriangle className="h-8 w-8 text-red-400" />
            <div className="text-sm font-semibold">
              Lỗi kết nối Agent trên {previewMachine.code}
            </div>
            <p className="text-xs text-red-200 max-w-md">
              {previewMachineState.simulatedAgentError}
            </p>
          </div>
        ) : previewMachineState.blackScreen ? (
          <div className="bg-black text-white p-8 text-center space-y-2 min-h-[220px] flex flex-col items-center justify-center">
            <EyeOff className="h-8 w-8 text-slate-400" />
            <div className="text-sm font-semibold">
              Màn hình đen — Đang che màn hình từ Giáo viên
            </div>
            <p className="text-xs text-slate-400 max-w-md">
              Toàn bộ nội dung hiển thị trên máy học sinh đang được phủ đen hoàn toàn.
            </p>
          </div>
        ) : previewMachineState.screenLocked ? (
          <div className="bg-slate-950 text-white p-8 text-center space-y-3 min-h-[220px] flex flex-col items-center justify-center">
            <div className="h-12 w-12 rounded-full bg-amber-500/20 border border-amber-400/50 flex items-center justify-center">
              <Lock className="h-6 w-6 text-amber-400" />
            </div>
            <div className="text-sm font-semibold text-amber-200">
              Máy trạm {previewMachine.code} đang bị khóa
            </div>
            <p className="text-xs text-slate-100 bg-slate-900 border border-slate-700 rounded-md px-4 py-2.5 max-w-md leading-relaxed">
              &ldquo;{previewMachineState.lockMessage}&rdquo;
            </p>
            {previewMachineState.inputLocked && (
              <div className="text-[11px] text-amber-300 flex items-center gap-1.5">
                <Keyboard className="h-3.5 w-3.5" />
                <span>Bàn phím và chuột cũng đang bị khóa</span>
              </div>
            )}
          </div>
        ) : (
          <div className="bg-slate-50 dark:bg-slate-950/70 p-4 space-y-3 min-h-[220px]">
            {previewMachineState.inputLocked && (
              <div className="rounded-md border border-amber-300 dark:border-amber-800 bg-amber-50 dark:bg-amber-950/60 px-3 py-2 text-xs text-amber-900 dark:text-amber-200 flex items-center gap-2">
                <Keyboard className="h-4 w-4 shrink-0" />
                <span>
                  Bàn phím và chuột đang bị giáo viên khóa — học sinh chỉ có thể
                  quan sát màn hình.
                </span>
              </div>
            )}

            <div className="grid grid-cols-1 md:grid-cols-2 gap-3 text-xs">
              {/* Danh sách ứng dụng/web đang mở trên máy con */}
              <div className="rounded-md border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-3 space-y-2">
                <div className="font-semibold text-slate-800 dark:text-slate-100 flex items-center justify-between">
                  <span className="flex items-center gap-1.5">
                    <AppWindow className="h-3.5 w-3.5 text-blue-600 dark:text-blue-400" />
                    <span>Ứng dụng / Web đang mở</span>
                  </span>
                  <span className="font-mono text-[11px] text-slate-400 tabular-nums">
                    {previewMachineState.openApps.length}
                  </span>
                </div>

                {previewMachineState.openApps.length === 0 ? (
                  <div className="text-slate-500 dark:text-slate-400 py-2">
                    Desktop đang trống (không có cửa sổ nào mở).
                  </div>
                ) : (
                  <ul className="space-y-1">
                    {previewMachineState.openApps.map((app) => (
                      <li
                        key={app}
                        className="flex items-center justify-between rounded bg-slate-50 dark:bg-slate-800 px-2.5 py-1.5 text-slate-800 dark:text-slate-200"
                      >
                        <span className="truncate font-medium">{app}</span>
                        <button
                          type="button"
                          disabled={previewMachineState.inputLocked}
                          className="text-[11px] text-blue-700 dark:text-blue-400 disabled:text-slate-400 disabled:cursor-not-allowed"
                        >
                          {previewMachineState.inputLocked
                            ? 'Đã khóa'
                            : 'Đang chạy'}
                        </button>
                      </li>
                    ))}
                  </ul>
                )}

                {previewMachineState.lastCleanupResult && (
                  <div className="pt-1.5 border-t border-slate-100 dark:border-slate-800 text-[11px] text-emerald-700 dark:text-emerald-400 flex items-center gap-1.5">
                    <Eraser className="h-3 w-3 shrink-0" />
                    <span>
                      Đã dọn {previewMachineState.lastCleanupResult.closedCount}{' '}
                      ứng dụng lúc{' '}
                      {new Date(
                        previewMachineState.lastCleanupResult.cleanedAt
                      ).toLocaleTimeString('vi-VN')}
                    </span>
                  </div>
                )}
              </div>

              {/* Lịch sử lệnh Mở nhanh App / Web vừa nhận */}
              <div className="rounded-md border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-3 space-y-2">
                <div className="font-semibold text-slate-800 dark:text-slate-100">
                  Lệnh Mở nhanh vừa nhận từ Giáo viên
                </div>

                {previewMachineState.launchedItems.length === 0 ? (
                  <div className="text-slate-500 dark:text-slate-400 py-2">
                    Chưa có lệnh mở nhanh nào được gửi tới máy này.
                  </div>
                ) : (
                  <ul className="space-y-1.5 max-h-36 overflow-y-auto">
                    {previewMachineState.launchedItems.map((item) => (
                      <li
                        key={item.id}
                        className="rounded border border-slate-100 dark:border-slate-800 px-2.5 py-1.5 text-[11px]"
                      >
                        <div className="flex items-center justify-between gap-2">
                          <span className="font-semibold text-slate-800 dark:text-slate-200 truncate">
                            {item.type === 'url' ? 'Trang web' : 'Ứng dụng'}:{' '}
                            {item.label}
                          </span>
                          <span
                            className={
                              item.status === 'success'
                                ? 'text-emerald-700 dark:text-emerald-400'
                                : 'text-red-600 dark:text-red-400'
                            }
                          >
                            {item.status === 'success' ? 'Đã mở' : 'Lỗi'}
                          </span>
                        </div>
                        <div className="font-mono text-[10px] text-slate-400 truncate">
                          {item.target}
                        </div>
                      </li>
                    ))}
                  </ul>
                )}
              </div>
            </div>
          </div>
        )}
      </div>
    </aside>
  );
};
