import React, { useState } from 'react';
import {
  Activity,
  Building2,
  Cast,
  Database,
  LayoutGrid,
  Monitor,
  PhoneCall,
} from 'lucide-react';
import { SubModuleId } from '../logic/contracts';
import {
  useClassManagementBridge,
  useClassMonitorBridge,
} from '../logic/bridge';
import { classMonitorController } from '../logic/class-monitor/class-monitor.service';
import { CampusClassView } from './views/CampusClassView';
import { ClassMonitorErrorBoundary } from './views/ClassMonitorErrorBoundary';
import { ClassMonitorView } from './views/ClassMonitorView';
import { PhoneCallView } from './views/PhoneCallView';
import { ScreenBroadcastView } from './views/ScreenBroadcastView';
import { SeatingMapModuleView } from '../../modules/seating-map/ui/SeatingMapModuleView';
import { StudentAgentPreviewPanel } from './views/StudentAgentPreviewPanel';

const SUB_MODULE_TABS: Array<{
  id: SubModuleId;
  label: string;
  icon: React.ComponentType<{ className?: string }>;
}> = [
  { id: 'campus-class', label: '1. Phân hiệu & Lớp', icon: Building2 },
  { id: 'seating-map', label: '2. Sơ đồ phòng máy', icon: LayoutGrid },
  { id: 'class-monitor', label: '3. Quản lý lớp', icon: Activity },
  { id: 'screen-broadcast', label: '4. Trình chiếu', icon: Cast },
  { id: 'phone-call', label: '5. Điện thoại', icon: PhoneCall },
];

/**
 * Khung vỏ giao diện chính của module `class-management`.
 * Tách biệt hoàn toàn khỏi tầng `logic/`: chỉ dùng `useClassManagementBridge()`.
 */
export const ClassManagementShell: React.FC = () => {
  const { state, activeCampus, activeClass, actions } =
    useClassManagementBridge();
  const { counts: monitorCounts } = useClassMonitorBridge();
  const [showStudentPreview, setShowStudentPreview] = useState(false);
  const [showSchemaInspector, setShowSchemaInspector] = useState(false);

  const renderActiveSubModule = () => {
    switch (state.activeSubModule) {
      case 'campus-class':
        return <CampusClassView />;
      case 'seating-map':
        return <SeatingMapModuleView />;
      case 'class-monitor':
        return (
          <ClassMonitorErrorBoundary>
            <ClassMonitorView />
          </ClassMonitorErrorBoundary>
        );
      case 'screen-broadcast':
        return <ScreenBroadcastView />;
      case 'phone-call':
        return <PhoneCallView />;
    }
  };

  return (
    <div className="space-y-5">
      {/* Thanh ngữ cảnh & điều hướng 5 module con */}
      <div className="rounded-lg border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-4 space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <h2 className="text-base font-bold text-slate-900 dark:text-slate-100">
              Quản lý lớp học
            </h2>
            <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
              {activeCampus?.name} · Lớp {activeClass?.name}
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              onClick={() => setShowStudentPreview((v) => !v)}
              className={`inline-flex items-center gap-1.5 rounded-md border px-3 py-1.5 text-xs font-medium whitespace-nowrap shrink-0 transition-colors ${
                showStudentPreview
                  ? 'border-emerald-600 bg-emerald-50 dark:bg-emerald-950/50 text-emerald-800 dark:text-emerald-300'
                  : 'border-slate-200 dark:border-slate-700 text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800'
              }`}
            >
              <Monitor className="h-3.5 w-3.5" />
              <span>
                {showStudentPreview
                  ? 'Ẩn màn hình học sinh thử'
                  : 'Xem màn hình học sinh thử'}
              </span>
            </button>

            <button
              type="button"
              onClick={() => setShowSchemaInspector((v) => !v)}
              className={`inline-flex items-center gap-1.5 rounded-md border px-3 py-1.5 text-xs font-medium whitespace-nowrap shrink-0 transition-colors ${
                showSchemaInspector
                  ? 'border-blue-600 bg-blue-50 dark:bg-blue-950/50 text-blue-700 dark:text-blue-300'
                  : 'border-slate-200 dark:border-slate-700 text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800'
              }`}
            >
              <Database className="h-3.5 w-3.5" />
              <span>
                {showSchemaInspector
                  ? 'Ẩn nhật ký thao tác'
                  : `Nhật ký (${state.quickControlAuditLogs.length})`}
              </span>
            </button>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-1.5 pt-2 border-t border-slate-100 dark:border-slate-800">
          {SUB_MODULE_TABS.map((tab) => {
            const Icon = tab.icon;
            const isActive = state.activeSubModule === tab.id;
            const showHelpBadge =
              tab.id === 'class-monitor' && monitorCounts.helpPending > 0;
            return (
              <button
                key={tab.id}
                type="button"
                onClick={() => {
                  if (tab.id === 'class-monitor') {
                    classMonitorController.setFilterMode('online');
                  }
                  actions.setActiveSubModule(tab.id);
                }}
                className={`inline-flex items-center gap-1.5 rounded-md px-3 py-1.5 text-xs font-medium transition-colors whitespace-nowrap shrink-0 ${
                  isActive
                    ? 'bg-slate-900 dark:bg-slate-100 text-white dark:text-slate-900'
                    : showHelpBadge
                      ? 'border border-rose-400 bg-rose-50 dark:bg-rose-950/50 text-rose-700 dark:text-rose-300'
                      : 'bg-slate-100 dark:bg-slate-800 text-slate-700 dark:text-slate-300 hover:bg-slate-200 dark:hover:bg-slate-700'
                }`}
              >
                <Icon className="h-3.5 w-3.5" />
                <span>{tab.label}</span>
                {showHelpBadge && (
                  <span className="ml-0.5 font-mono tabular-nums text-[10px] font-bold text-rose-600 dark:text-rose-300 animate-pulse">
                    ({monitorCounts.helpPending} trợ giúp)
                  </span>
                )}
              </button>
            );
          })}
        </div>
      </div>

      {/* Khung phản hồi Máy con giả lập trực tiếp */}
      {showStudentPreview && <StudentAgentPreviewPanel />}

      {/* Vùng hiển thị module con đang chọn */}
      <div>{renderActiveSubModule()}</div>

      {/* Khung kiểm tra nhật ký lệnh điều khiển nhanh & bảng giao tiếp */}
      {showSchemaInspector && (
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-5">
          <div className="lg:col-span-7 rounded-lg border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-4 space-y-2.5 text-xs">
            <h3 className="text-sm font-semibold text-slate-900 dark:text-slate-100 border-b border-slate-100 dark:border-slate-800 pb-2">
              Nhật ký lệnh điều khiển nhanh
            </h3>
            {state.quickControlAuditLogs.length === 0 ? (
              <p className="py-4 text-slate-500 dark:text-slate-400">
                Chưa có lệnh điều khiển nhanh nào được thực thi. Hãy chọn máy và
                dùng thanh thao tác nhanh phía trên khi cần.
              </p>
            ) : (
              <div className="max-h-64 overflow-y-auto divide-y divide-slate-100 dark:divide-slate-800">
                {state.quickControlAuditLogs.map((log) => (
                  <div key={log.auditId} className="py-2.5 space-y-1">
                    <div className="flex items-center justify-between gap-2">
                      <span className="font-semibold text-slate-900 dark:text-slate-100">
                        {log.actionLabel}
                      </span>
                      <span className="font-mono text-[11px] text-slate-400 tabular-nums">
                        {new Date(log.timestamp).toLocaleTimeString('vi-VN')}
                      </span>
                    </div>
                    <div className="text-slate-700 dark:text-slate-300">
                      {log.paramsSummary}
                    </div>
                    <div className="font-mono text-[11px] text-slate-500 dark:text-slate-400">
                      Máy áp dụng: {log.targetMachineCodes.join(', ')} · Thành
                      công: {log.successCount} · Lỗi cô lập: {log.errorCount}
                    </div>
                    {log.outcomes.some((o) => o.status === 'isolated_error') && (
                      <div className="text-[11px] text-red-600 dark:text-red-400">
                        Chi tiết lỗi cô lập:{' '}
                        {log.outcomes
                          .filter((o) => o.status === 'isolated_error')
                          .map((o) => `${o.machineCode} (${o.detail})`)
                          .join('; ')}
                      </div>
                    )}
                  </div>
                ))}
              </div>
            )}
          </div>

          <div className="lg:col-span-5 rounded-lg border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-4 space-y-2.5 text-xs">
            <h3 className="text-sm font-semibold text-slate-900 dark:text-slate-100 border-b border-slate-100 dark:border-slate-800 pb-2">
              Nhật ký sự kiện phòng máy
            </h3>
            <div className="max-h-64 overflow-y-auto divide-y divide-slate-100 dark:divide-slate-800">
              {state.tables.module_events_log.map((evt) => (
                <div key={evt.eventId} className="py-2 space-y-0.5">
                  <div className="flex items-center justify-between gap-2 font-mono text-[11px]">
                    <span className="font-semibold text-blue-700 dark:text-blue-400">
                      {evt.eventName}
                    </span>
                    <span className="text-slate-400 tabular-nums">
                      {new Date(evt.timestamp).toLocaleTimeString('vi-VN')}
                    </span>
                  </div>
                  <div className="text-slate-700 dark:text-slate-200">
                    {evt.payloadSummary}
                  </div>
                </div>
              ))}
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
