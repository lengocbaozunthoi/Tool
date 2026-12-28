import React, { useState } from 'react';
import { BookOpen, Cpu, Database, Layers, Radio } from 'lucide-react';
import { eventBus } from '../../core/event-bus/EventBus';
import {
  useEventHistory,
  useModuleRegistryList,
  useSqliteData,
} from '../../core/hooks/useCoreStore';
import { moduleRegistry } from '../../core/module-registry/ModuleRegistry';
import { sqliteStorage, SqliteTableName } from '../../core/storage-sqlite/SqliteStorage';
import { ActionButton } from '../components/ActionButton';
import { DataTable } from '../components/DataTable';
import { useUiTheme } from '../themes/ThemeContext';

interface CoreArchitectureViewProps {
  isDeveloperMode?: boolean;
}

export const CoreArchitectureView: React.FC<CoreArchitectureViewProps> = ({
  isDeveloperMode = false,
}) => {
  const db = useSqliteData();
  const events = useEventHistory();
  const modules = useModuleRegistryList();
  const { cardPadding, sectionGap } = useUiTheme();

  const handleToggleModulePower = (moduleId: string, currentStatus: string) => {
    if (!isDeveloperMode) return;
    moduleRegistry.setStatus(
      moduleId,
      currentStatus === 'disabled' ? 'ready' : 'disabled'
    );
  };

  const handleSimulateModuleError = (moduleId: string, currentStatus: string) => {
    if (!isDeveloperMode) return;
    moduleRegistry.setStatus(
      moduleId,
      currentStatus === 'error' ? 'ready' : 'error',
      'Kiểm thử cô lập từ Core Inspector'
    );
  };

  const [tab, setTab] = useState<'separation' | 'sqlite' | 'eventbus' | 'registry'>(
    'separation'
  );
  const [activeTable, setActiveTable] = useState<SqliteTableName>('machines');

  const tableNames: SqliteTableName[] = [
    'campuses',
    'machines',
    'classes',
    'students',
    'seat_assignments',
    'learning_results',
    'file_transfer_jobs',
    'help_requests',
    'module_audit_logs',
  ];

  return (
    <div className={sectionGap}>
      <div
        className={`rounded-lg border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 ${cardPadding}`}
      >
        <h1 className="text-xl font-semibold text-slate-900 dark:text-slate-100">
          Kiến trúc Tách lớp UI/Logic, Lược đồ SQLite & EventBus
        </h1>
        <p className="mt-1 text-sm text-slate-600 dark:text-slate-400">
          Lớp Giao diện (<span className="font-mono">ui-layer/</span>) tách biệt hoàn toàn
          khỏi Lớp Nghiệp vụ & Lưu trữ (<span className="font-mono">domain-logic/</span>),
          giao tiếp qua UI Adapter / View-Model và gói tin chuẩn{' '}
          <span className="font-mono">ModuleEnvelope</span>.
        </p>

        <div className="mt-4 flex flex-wrap gap-2">
          {(
            [
              ['separation', 'Kiến trúc tách lớp UI / Logic', BookOpen],
              ['sqlite', 'Lược đồ SQLite (9 bảng)', Database],
              ['eventbus', `EventBus (${events.length} gói tin)`, Radio],
              ['registry', `Module Registry (${modules.length})`, Layers],
            ] as const
          ).map(([key, label, Icon]) => (
            <button
              key={key}
              type="button"
              onClick={() => setTab(key)}
              className={`inline-flex items-center gap-1.5 rounded-lg px-3.5 py-2 text-xs font-medium ${
                tab === key
                  ? 'bg-slate-900 dark:bg-slate-100 text-white dark:text-slate-900'
                  : 'border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 text-slate-700 dark:text-slate-200'
              }`}
            >
              <Icon className="h-3.5 w-3.5" />
              {label}
            </button>
          ))}
        </div>
      </div>

      {tab === 'separation' && (
        <div className="grid grid-cols-1 lg:grid-cols-2 gap-6 text-xs">
          <div
            className={`rounded-lg border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 ${cardPadding} space-y-3`}
          >
            <div className="font-semibold text-sm text-slate-900 dark:text-slate-100 flex items-center gap-2">
              <Cpu className="h-4 w-4 text-blue-600 dark:text-blue-400" />
              1. Lớp Nghiệp vụ & Dữ liệu (src/domain-logic/)
            </div>
            <ul className="list-disc pl-5 space-y-1.5 text-slate-600 dark:text-slate-300 leading-relaxed">
              <li>
                Chứa <span className="font-mono">manifest.json</span>,{' '}
                <span className="font-mono">migrations/</span> và{' '}
                <span className="font-mono">logic/</span> cho từng module.
              </li>
              <li>
                Chứa toàn bộ trạng thái thật, quy tắc điều khiển LAN, tính điểm Thông tư 27,
                thu bài, ngân hàng đề, trò chơi (<span className="font-mono">BaseGameModule</span>).
              </li>
              <li>
                Tuyệt đối không import JSX, CSS, Tailwind hay component giao diện. Xuất dữ liệu
                và hành động qua hook <span className="font-mono">UiModuleAdapter</span>{' '}
                (<span className="font-mono">{`{ viewModel, actions }`}</span>).
              </li>
            </ul>
          </div>

          <div
            className={`rounded-lg border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 ${cardPadding} space-y-3`}
          >
            <div className="font-semibold text-sm text-slate-900 dark:text-slate-100 flex items-center gap-2">
              <Layers className="h-4 w-4 text-emerald-600 dark:text-emerald-400" />
              2. Lớp Giao diện Độc lập (src/ui-layer/)
            </div>
            <ul className="list-disc pl-5 space-y-1.5 text-slate-600 dark:text-slate-300 leading-relaxed">
              <li>
                <span className="font-mono">themes/</span>: Đổi bảng màu, phông chữ, chế độ
                sáng/tối và mật độ gọn/chi tiết ngay lập tức.
              </li>
              <li>
                <span className="font-mono">layouts/</span> &{' '}
                <span className="font-mono">components/</span>: Thành phần tái sử dụng (ô máy
                trạm, ghế ngồi, nút tác vụ, bảng, modal, ErrorBoundary).
              </li>
              <li>
                <span className="font-mono">views/</span>: Hiển thị riêng từng module, chỉ gọi{' '}
                <span className="font-mono">viewModel</span> và{' '}
                <span className="font-mono">actions</span> từ Adapter nên có thể viết lại hoặc
                đổi giao diện bất kỳ module nào mà không đụng tới logic xử lý.
              </li>
            </ul>
          </div>
        </div>
      )}

      {tab === 'sqlite' && (
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
          <div
            className={`lg:col-span-5 rounded-lg border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 ${cardPadding} space-y-3`}
          >
            <h2 className="text-sm font-semibold text-slate-900 dark:text-slate-100">
              9 Bảng dữ liệu chuẩn SQLite
            </h2>
            <div className="divide-y divide-slate-100 dark:divide-slate-800 border border-slate-200 dark:border-slate-800 rounded-lg">
              {tableNames.map((t) => (
                <button
                  key={t}
                  type="button"
                  onClick={() => setActiveTable(t)}
                  className={`w-full flex items-center justify-between px-3 py-2 text-xs text-left ${
                    activeTable === t
                      ? 'bg-blue-50 dark:bg-blue-950/50 text-blue-900 dark:text-blue-200 font-semibold'
                      : 'hover:bg-slate-50 dark:hover:bg-slate-800/60 text-slate-700 dark:text-slate-300'
                  }`}
                >
                  <span className="font-mono">{t}</span>
                  <span className="font-mono tabular-nums text-slate-500 dark:text-slate-400">
                    {db[t].length} dòng
                  </span>
                </button>
              ))}
            </div>
          </div>

          <div
            className={`lg:col-span-7 rounded-lg border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 ${cardPadding} space-y-3`}
          >
            <div className="flex items-center justify-between">
              <h2 className="text-sm font-semibold text-slate-900 dark:text-slate-100 font-mono">
                SELECT * FROM {activeTable};
              </h2>
              <span className="text-xs text-slate-500 dark:text-slate-400 tabular-nums">
                {db[activeTable].length} bản ghi
              </span>
            </div>
            <pre className="max-h-80 overflow-auto rounded-lg bg-slate-950 p-4 font-mono text-[11px] text-slate-200">
              {JSON.stringify(db[activeTable], null, 2)}
            </pre>
            <details className="text-xs">
              <summary className="cursor-pointer font-medium text-blue-700 dark:text-blue-400">
                Xem toàn bộ mã DDL SQLite (schema.sql)
              </summary>
              <pre className="mt-2 max-h-72 overflow-auto rounded-lg bg-slate-950 p-4 font-mono text-[11px] text-emerald-200">
                {sqliteStorage.getDdlSchema()}
              </pre>
            </details>
          </div>
        </div>
      )}

      {tab === 'eventbus' && (
        <div
          className={`rounded-lg border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 ${cardPadding} space-y-4`}
        >
          <div className="flex items-center justify-between">
            <h2 className="text-sm font-semibold text-slate-900 dark:text-slate-100">
              Luồng gói tin ModuleEnvelope theo thời gian thực
            </h2>
            <ActionButton size="sm" onClick={() => eventBus.clearHistory()}>
              Xóa nhật ký tạm
            </ActionButton>
          </div>

          <div className="space-y-2 max-h-[460px] overflow-y-auto">
            {events.length === 0 ? (
              <p className="text-xs text-slate-500 dark:text-slate-400 py-4">
                Chưa có gói tin nào được phát trong phiên này. Hãy thao tác ở các module để
                quan sát gói tin EventBus.
              </p>
            ) : (
              events.map((env) => (
                <div
                  key={env.envelopeId}
                  className="rounded-lg border border-slate-200 dark:border-slate-800 bg-slate-50/50 dark:bg-slate-950/30 p-3 text-xs space-y-1.5"
                >
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div className="font-mono font-semibold text-slate-900 dark:text-slate-100">
                      {env.eventOrCommand}
                    </div>
                    <div className="font-mono text-slate-500 dark:text-slate-400 tabular-nums">
                      {env.channel} · {env.fromModule} → {env.toModule}
                    </div>
                  </div>
                  <div className="font-mono text-[11px] text-slate-500 dark:text-slate-400">
                    envelopeId: {env.envelopeId} · correlationId: {env.correlationId} ·
                    schemaVersion: {env.schemaVersion}
                  </div>
                  <pre className="rounded bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 p-2 font-mono text-[11px] text-slate-700 dark:text-slate-300 overflow-x-auto">
                    {JSON.stringify(env.payload)}
                  </pre>
                </div>
              ))
            )}
          </div>
        </div>
      )}

      {tab === 'registry' && (
        <div
          className={`rounded-lg border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 ${cardPadding}`}
        >
          <h2 className="text-sm font-semibold text-slate-900 dark:text-slate-100 mb-3">
            Bảng trạng thái & Cô lập lỗi 9 Module nghiệp vụ
          </h2>
          <DataTable
            headers={[
              { label: 'Module ID' },
              { label: 'Entry View' },
              { label: 'Phiên bản' },
              { label: 'Trạng thái' },
              { label: 'Kiểm thử cô lập', align: 'right' },
            ]}
          >
            {modules.map((mod) => (
              <tr key={mod.manifest.id}>
                <td className="py-2.5 pr-3 font-mono text-slate-700 dark:text-slate-300">
                  {mod.manifest.id}
                </td>
                <td className="py-2.5 pr-3 font-mono text-slate-500 dark:text-slate-400">
                  {mod.manifest.entry}
                </td>
                <td className="py-2.5 pr-3 font-mono tabular-nums">
                  v{mod.manifest.version}
                </td>
                <td className="py-2.5 pr-3">
                  <span
                    className={
                      mod.status === 'ready'
                        ? 'text-emerald-700 dark:text-emerald-400 font-medium'
                        : mod.status === 'error'
                        ? 'text-red-700 dark:text-red-400 font-medium'
                        : 'text-amber-700 dark:text-amber-400 font-medium'
                    }
                  >
                    {mod.status === 'ready'
                      ? 'Sẵn sàng'
                      : mod.status === 'error'
                      ? 'Đang cô lập lỗi'
                      : 'Đã tắt'}
                  </span>
                </td>
                <td className="py-2.5 text-right space-x-2 whitespace-nowrap">
                  {isDeveloperMode ? (
                    <>
                      <ActionButton
                        size="sm"
                        onClick={() =>
                          handleToggleModulePower(mod.manifest.id, mod.status)
                        }
                      >
                        {mod.status === 'disabled' ? 'Bật lại' : 'Tắt'}
                      </ActionButton>
                      <ActionButton
                        size="sm"
                        variant="danger"
                        onClick={() =>
                          handleSimulateModuleError(mod.manifest.id, mod.status)
                        }
                      >
                        {mod.status === 'error' ? 'Phục hồi' : 'Mô phỏng lỗi'}
                      </ActionButton>
                    </>
                  ) : (
                    <span className="text-[11px] text-slate-400 dark:text-slate-500">
                      Khóa (Bật chế độ kỹ thuật ở menu Xem)
                    </span>
                  )}
                </td>
              </tr>
            ))}
          </DataTable>
        </div>
      )}
    </div>
  );
};
