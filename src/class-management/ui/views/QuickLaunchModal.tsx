import React, { useEffect, useState } from 'react';
import { AppWindow, Globe, Play, X } from 'lucide-react';
import { QuickControlAuditRecord } from '../../logic/contracts';
import { normalizeQuickLaunchUrl } from '../../logic/quick-controls.service';

interface QuickLaunchModalProps {
  open: boolean;
  selectedCount: number;
  contextCount: number;
  onlineCount: number;
  onClose: () => void;
  onLaunch: (params: {
    launchType: 'app' | 'url';
    appName: string;
    launchTarget: string;
    scopeOverride: 'context_selected' | 'all_online';
  }) => QuickControlAuditRecord;
}

const PRESET_APPS = [
  { label: 'Notepad', target: 'notepad.exe' },
  { label: 'Paint', target: 'mspaint.exe' },
  { label: 'Scratch 3.0', target: 'Scratch 3.exe' },
  { label: 'Microsoft Word', target: 'WINWORD.EXE' },
  { label: 'Microsoft Excel', target: 'EXCEL.EXE' },
  { label: 'Python IDLE', target: 'idle.pyw' },
];

const PRESET_URLS = [
  { label: 'OLM.vn (Học trực tuyến)', url: 'https://olm.vn' },
  { label: 'Scratch Web (MIT)', url: 'https://scratch.mit.edu' },
  { label: 'Code.org', url: 'https://code.org' },
  { label: 'Cổng Thông tin Giáo dục', url: 'https://moet.gov.vn' },
];

export const QuickLaunchModal: React.FC<QuickLaunchModalProps> = ({
  open,
  selectedCount,
  contextCount,
  onlineCount,
  onClose,
  onLaunch,
}) => {
  const [tab, setTab] = useState<'app' | 'url'>('app');
  const [customApp, setCustomApp] = useState('');
  const [customUrl, setCustomUrl] = useState('');
  const [scopeOverride, setScopeOverride] = useState<
    'context_selected' | 'all_online'
  >('context_selected');
  const [lastResult, setLastResult] = useState<QuickControlAuditRecord | null>(
    null
  );

  useEffect(() => {
    if (open) {
      setLastResult(null);
    }
  }, [open]);

  if (!open) return null;

  const triggerLaunch = (label: string, target: string, type: 'app' | 'url') => {
    const res = onLaunch({
      launchType: type,
      appName: label,
      launchTarget: target,
      scopeOverride,
    });
    setLastResult(res);
  };

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/50 p-4">
      <div className="w-full max-w-2xl rounded-lg border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 shadow-lg overflow-hidden">
        <div className="flex items-center justify-between border-b border-slate-200 dark:border-slate-800 px-5 py-3.5">
          <h3 className="text-sm font-semibold text-slate-900 dark:text-slate-100 flex items-center gap-2">
            <AppWindow className="h-4 w-4 text-blue-600 dark:text-blue-400" />
            <span>Mở nhanh Ứng dụng hoặc Trang web trên máy con</span>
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
          {/* Phạm vi & Chuyển tab Ứng dụng / Trang web */}
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div className="flex items-center gap-1 rounded-md bg-slate-100 dark:bg-slate-800 p-1">
              <button
                type="button"
                onClick={() => setTab('app')}
                className={`inline-flex items-center gap-1.5 rounded px-3 py-1.5 font-medium whitespace-nowrap shrink-0 ${
                  tab === 'app'
                    ? 'bg-white dark:bg-slate-900 text-slate-900 dark:text-slate-100 shadow-sm'
                    : 'text-slate-600 dark:text-slate-300'
                }`}
              >
                <AppWindow className="h-3.5 w-3.5" />
                <span>Ứng dụng máy trạm</span>
              </button>
              <button
                type="button"
                onClick={() => setTab('url')}
                className={`inline-flex items-center gap-1.5 rounded px-3 py-1.5 font-medium whitespace-nowrap shrink-0 ${
                  tab === 'url'
                    ? 'bg-white dark:bg-slate-900 text-slate-900 dark:text-slate-100 shadow-sm'
                    : 'text-slate-600 dark:text-slate-300'
                }`}
              >
                <Globe className="h-3.5 w-3.5" />
                <span>Trang web (URL)</span>
              </button>
            </div>

            <label className="inline-flex items-center gap-1.5 text-slate-600 dark:text-slate-300">
              <span className="whitespace-nowrap">Phạm vi gửi:</span>
              <select
                value={scopeOverride}
                onChange={(e) =>
                  setScopeOverride(
                    e.target.value as 'context_selected' | 'all_online'
                  )
                }
                className="rounded border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 px-2 py-1 text-xs"
              >
                <option value="context_selected">
                  {selectedCount > 0
                    ? `Các máy đang chọn (${selectedCount})`
                    : `Toàn bộ đang hiển thị (${contextCount})`}
                </option>
                <option value="all_online">
                  Chỉ các máy trực tuyến ({onlineCount})
                </option>
              </select>
            </label>
          </div>

          {tab === 'app' ? (
            <div className="space-y-3">
              <div className="grid grid-cols-2 sm:grid-cols-3 gap-2">
                {PRESET_APPS.map((item) => (
                  <button
                    key={item.label}
                    type="button"
                    onClick={() => triggerLaunch(item.label, item.target, 'app')}
                    className="flex items-center justify-between gap-2 rounded-md border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800/70 px-3 py-2 text-left hover:border-blue-500 transition-colors"
                  >
                    <div className="min-w-0">
                      <div className="font-semibold text-slate-900 dark:text-slate-100 truncate">
                        {item.label}
                      </div>
                    </div>
                    <Play className="h-3.5 w-3.5 text-blue-600 shrink-0" />
                  </button>
                ))}
              </div>

              <form
                onSubmit={(e) => {
                  e.preventDefault();
                  if (!customApp.trim()) return;
                  triggerLaunch(customApp.trim(), customApp.trim(), 'app');
                  setCustomApp('');
                }}
                className="flex gap-2"
              >
                <input
                  type="text"
                  value={customApp}
                  onChange={(e) => setCustomApp(e.target.value)}
                  placeholder="Nhập đường dẫn ứng dụng hoặc lệnh (VD: C:\Apps\GeoGebra.exe)"
                  className="flex-1 rounded-md border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 px-3 py-1.5 text-xs"
                />
                <button
                  type="submit"
                  className="rounded-md bg-blue-700 hover:bg-blue-800 px-3.5 py-1.5 font-medium text-white whitespace-nowrap shrink-0"
                >
                  Mở ứng dụng
                </button>
              </form>
            </div>
          ) : (
            <div className="space-y-3">
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                {PRESET_URLS.map((item) => (
                  <button
                    key={item.url}
                    type="button"
                    onClick={() => triggerLaunch(item.label, item.url, 'url')}
                    className="flex items-center justify-between gap-2 rounded-md border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800/70 px-3 py-2 text-left hover:border-blue-500 transition-colors"
                  >
                    <div className="min-w-0">
                      <div className="font-semibold text-slate-900 dark:text-slate-100 truncate">
                        {item.label}
                      </div>
                    </div>
                    <Play className="h-3.5 w-3.5 text-blue-600 shrink-0" />
                  </button>
                ))}
              </div>

              <form
                onSubmit={(e) => {
                  e.preventDefault();
                  if (!customUrl.trim()) return;
                  const normalized = normalizeQuickLaunchUrl(customUrl);
                  triggerLaunch(
                    normalized.replace(/^https?:\/\//i, ''),
                    normalized,
                    'url'
                  );
                  setCustomUrl('');
                }}
                className="space-y-1.5"
              >
                <div className="flex gap-2">
                  <input
                    type="text"
                    value={customUrl}
                    onChange={(e) => setCustomUrl(e.target.value)}
                    placeholder="Nhập địa chỉ web (VD: olm.vn hoặc https://vi.wikipedia.org)"
                    className="flex-1 rounded-md border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 px-3 py-1.5 text-xs"
                  />
                  <button
                    type="submit"
                    className="rounded-md bg-blue-700 hover:bg-blue-800 px-3.5 py-1.5 font-medium text-white whitespace-nowrap shrink-0"
                  >
                    Mở trang web
                  </button>
                </div>
                {customUrl.trim() && (
                  <div className="text-[11px] text-slate-500 dark:text-slate-400 font-mono">
                    URL sau chuẩn hóa: {normalizeQuickLaunchUrl(customUrl)}
                  </div>
                )}
              </form>
            </div>
          )}

          {/* Kết quả phản hồi từng máy sau khi gửi lệnh */}
          {lastResult && (
            <div className="rounded-md border border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-800/50 p-3 space-y-2">
              <div className="flex items-center justify-between font-medium">
                <span className="text-slate-900 dark:text-slate-100">
                  {lastResult.paramsSummary}
                </span>
                <span className="font-mono text-[11px] text-slate-500 tabular-nums">
                  {lastResult.successCount} thành công / {lastResult.errorCount}{' '}
                  lỗi cô lập
                </span>
              </div>
              <div className="max-h-36 overflow-y-auto divide-y divide-slate-200/70 dark:divide-slate-700/70">
                {lastResult.outcomes.map((out) => (
                  <div
                    key={out.machineId}
                    className="py-1.5 flex items-center justify-between gap-2 text-[11px]"
                  >
                    <span className="font-mono font-semibold text-slate-800 dark:text-slate-200">
                      {out.machineCode}
                    </span>
                    <span
                      className={
                        out.status === 'success'
                          ? 'text-emerald-700 dark:text-emerald-400 truncate'
                          : 'text-red-600 dark:text-red-400 truncate'
                      }
                    >
                      {out.detail}
                    </span>
                  </div>
                ))}
              </div>
            </div>
          )}
        </div>
      </div>
    </div>
  );
};
