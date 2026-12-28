import React, { useState } from 'react';
import {
  Activity,
  CloudUpload,
  Download,
  FileCode2,
  GitBranch,
  HardDrive,
  RotateCcw,
  Sparkles,
  Upload,
  Wrench,
} from 'lucide-react';
import { useTechAiUpdaterAdapter } from '../../domain-logic/modules/tech-ai-updater/logic/updaterLogic';
import { ActionButton } from '../components/ActionButton';
import { DataTable } from '../components/DataTable';
import { useUiTheme } from '../themes/ThemeContext';

export const TechAiUpdaterView: React.FC = () => {
  const { viewModel, actions } = useTechAiUpdaterAdapter();
  const { cardPadding, sectionGap } = useUiTheme();

  const [tab, setTab] = useState<'updater' | 'diagnostics' | 'repairs'>('updater');
  const [targetModuleId, setTargetModuleId] = useState<string>('activities-hub');
  const [updateSource, setUpdateSource] = useState<'file' | 'github' | 'prompt'>('prompt');
  const [nextVersion, setNextVersion] = useState<string>('1.1.0');
  const [updateInput, setUpdateInput] = useState<string>(
    'Bổ sung chế độ đếm ngược 60 giây và bảng xếp hạng cho Trò chơi ghép hình.'
  );

  const [repMachine, setRepMachine] = useState('PC-06');
  const [repIssue, setRepIssue] = useState('');
  const [repResolution, setRepResolution] = useState('');
  const [driveFolder, setDriveFolder] = useState('NamHoc_2026_2027_HK1');
  const [importText, setImportText] = useState('');

  const handleUpgradeSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    if (!nextVersion.trim() || !updateInput.trim()) return;
    actions.upgradeModule({
      moduleId: targetModuleId,
      newVersion: nextVersion.trim(),
      source: updateSource,
      changelog: updateInput.trim(),
    });
  };

  const handleAddRepair = (e: React.FormEvent) => {
    e.preventDefault();
    if (!repIssue.trim() || !repResolution.trim()) return;
    actions.addRepairLog(repMachine, repIssue.trim(), repResolution.trim());
    setRepIssue('');
    setRepResolution('');
  };

  return (
    <div className={sectionGap}>
      <div className="flex flex-wrap items-center gap-2 border-b border-slate-200 dark:border-slate-800 pb-3">
        <button
          type="button"
          onClick={() => setTab('updater')}
          className={`rounded-lg px-4 py-2 text-xs font-medium transition-colors ${
            tab === 'updater'
              ? 'bg-slate-900 dark:bg-slate-100 text-white dark:text-slate-900'
              : 'bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 text-slate-700 dark:text-slate-300'
          }`}
        >
          Cập nhật Module (File / GitHub / Prompt) & Rollback
        </button>
        <button
          type="button"
          onClick={() => setTab('diagnostics')}
          className={`rounded-lg px-4 py-2 text-xs font-medium transition-colors ${
            tab === 'diagnostics'
              ? 'bg-slate-900 dark:bg-slate-100 text-white dark:text-slate-900'
              : 'bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 text-slate-700 dark:text-slate-300'
          }`}
        >
          Kiểm tra Phần cứng / LAN & Cài đặt ứng dụng
        </button>
        <button
          type="button"
          onClick={() => setTab('repairs')}
          className={`rounded-lg px-4 py-2 text-xs font-medium transition-colors ${
            tab === 'repairs'
              ? 'bg-slate-900 dark:bg-slate-100 text-white dark:text-slate-900'
              : 'bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 text-slate-700 dark:text-slate-300'
          }`}
        >
          Sổ sửa chữa & Sao lưu SQLite / JSON / Google Drive
        </button>
      </div>

      {tab === 'updater' && (
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
          <form
            onSubmit={handleUpgradeSubmit}
            className={`lg:col-span-6 rounded-lg border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 ${cardPadding} space-y-4`}
          >
            <h2 className="text-sm font-semibold text-slate-900 dark:text-slate-100">
              Cập nhật từng module độc lập (Tự động sao lưu trước khi ghi)
            </h2>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 text-xs">
              <div>
                <label className="block text-slate-500 dark:text-slate-400 mb-1">
                  Chọn module cần sửa/cập nhật
                </label>
                <select
                  value={targetModuleId}
                  onChange={(e) => setTargetModuleId(e.target.value)}
                  className="w-full rounded border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 px-2.5 py-2 font-mono"
                >
                  {viewModel.modules.map((m) => (
                    <option key={m.manifest.id} value={m.manifest.id}>
                      {m.manifest.id} (v{m.manifest.version})
                    </option>
                  ))}
                </select>
              </div>
              <div>
                <label className="block text-slate-500 dark:text-slate-400 mb-1">
                  Phiên bản mới
                </label>
                <input
                  type="text"
                  value={nextVersion}
                  onChange={(e) => setNextVersion(e.target.value)}
                  className="w-full rounded border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 px-2.5 py-2 font-mono"
                />
              </div>
            </div>

            <div className="space-y-1.5 text-xs">
              <label className="block text-slate-500 dark:text-slate-400">
                Nguồn cập nhật
              </label>
              <div className="grid grid-cols-3 gap-2">
                {(
                  [
                    ['prompt', 'Từ Prompt AI', Sparkles],
                    ['github', 'Từ GitHub Repo', GitBranch],
                    ['file', 'Từ File gói (.zip)', Upload],
                  ] as const
                ).map(([src, label, Icon]) => (
                  <button
                    key={src}
                    type="button"
                    onClick={() => setUpdateSource(src)}
                    className={`inline-flex items-center justify-center gap-1.5 rounded-lg border px-3 py-2 font-medium ${
                      updateSource === src
                        ? 'border-blue-600 bg-blue-50 dark:bg-blue-950/50 text-blue-800 dark:text-blue-200'
                        : 'border-slate-200 dark:border-slate-700 text-slate-700 dark:text-slate-300'
                    }`}
                  >
                    <Icon className="h-3.5 w-3.5" />
                    {label}
                  </button>
                ))}
              </div>
            </div>

            <div className="text-xs">
              <label className="block text-slate-500 dark:text-slate-400 mb-1">
                {updateSource === 'prompt'
                  ? 'Mô tả yêu cầu chỉnh sửa / nâng cấp module'
                  : updateSource === 'github'
                  ? 'URL GitHub Branch / Release Tag'
                  : 'Đường dẫn gói cập nhật module'}
              </label>
              <textarea
                rows={3}
                value={updateInput}
                onChange={(e) => setUpdateInput(e.target.value)}
                className="w-full rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 p-2.5 text-xs"
              />
            </div>

            {viewModel.upgradeNotice && (
              <div className="rounded border border-emerald-200 dark:border-emerald-900 bg-emerald-50 dark:bg-emerald-950/50 px-3 py-2 text-xs text-emerald-800 dark:text-emerald-200">
                {viewModel.upgradeNotice}
              </div>
            )}

            <ActionButton type="submit" variant="primary" className="w-full py-2">
              Chụp Snapshot sao lưu & Áp dụng bản cập nhật
            </ActionButton>
          </form>

          <div
            className={`lg:col-span-6 rounded-lg border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 ${cardPadding} space-y-4`}
          >
            <h2 className="text-sm font-semibold text-slate-900 dark:text-slate-100">
              Kho ảnh chụp (Snapshots) & Khôi phục Rollback ({viewModel.snapshots.length})
            </h2>
            <div className="divide-y divide-slate-100 dark:divide-slate-800 border border-slate-200 dark:border-slate-800 rounded-lg max-h-80 overflow-y-auto">
              {viewModel.snapshots.map((snap) => (
                <div
                  key={snap.snapshotId}
                  className="p-3 flex items-center justify-between gap-3 text-xs"
                >
                  <div className="min-w-0">
                    <div className="font-medium text-slate-900 dark:text-slate-100">
                      <span className="font-mono">{snap.moduleId}</span> · v{snap.version}
                    </div>
                    <div className="text-slate-500 dark:text-slate-400 truncate">
                      {snap.reason}
                    </div>
                    <div className="font-mono text-[11px] text-slate-400">
                      {snap.snapshotId}
                    </div>
                  </div>
                  <ActionButton
                    size="sm"
                    onClick={() =>
                      actions.rollbackModule(snap.moduleId, snap.snapshotId, snap.version)
                    }
                  >
                    <RotateCcw className="h-3 w-3" />
                    Rollback
                  </ActionButton>
                </div>
              ))}
            </div>
          </div>
        </div>
      )}

      {tab === 'diagnostics' && (
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
          <div
            className={`lg:col-span-7 rounded-lg border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 ${cardPadding} space-y-4`}
          >
            <div className="flex items-center justify-between border-b border-slate-100 dark:border-slate-800 pb-3">
              <h2 className="text-sm font-semibold text-slate-900 dark:text-slate-100 flex items-center gap-2">
                <Activity className="h-4 w-4 text-blue-600 dark:text-blue-400" />
                Kiểm tra Phần cứng / LAN / Internet từng máy
              </h2>
              <ActionButton variant="primary" onClick={actions.runDiagnostics}>
                Quét chẩn đoán toàn phòng
              </ActionButton>
            </div>

            {viewModel.diagSummary && (
              <div className="rounded border border-blue-200 dark:border-blue-900 bg-blue-50 dark:bg-blue-950/50 px-3 py-2 text-xs text-blue-900 dark:text-blue-200">
                {viewModel.diagSummary}
              </div>
            )}

            <DataTable
              headers={[
                { label: 'Máy' },
                { label: 'IP LAN' },
                { label: 'CPU / RAM', align: 'right' },
                { label: 'Tình trạng', align: 'right' },
              ]}
            >
              {viewModel.machines.map((m) => (
                <tr key={m.id}>
                  <td className="py-2 pr-3 font-mono font-semibold text-slate-900 dark:text-slate-100">
                    {m.code}
                  </td>
                  <td className="py-2 pr-3 font-mono text-slate-600 dark:text-slate-400">
                    {m.ipAddress}
                  </td>
                  <td className="py-2 pr-3 text-right font-mono tabular-nums">
                    {m.cpuUsage}% / {m.ramUsage}%
                  </td>
                  <td
                    className={`py-2 text-right font-medium ${
                      m.networkOk && m.powerState === 'online'
                        ? 'text-emerald-700 dark:text-emerald-400'
                        : 'text-red-700 dark:text-red-400'
                    }`}
                  >
                    {m.networkOk && m.powerState === 'online'
                      ? 'Đạt chuẩn LAN/Net'
                      : 'Cảnh báo mất kết nối'}
                  </td>
                </tr>
              ))}
            </DataTable>
          </div>

          <div
            className={`lg:col-span-5 rounded-lg border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 ${cardPadding} space-y-4`}
          >
            <h2 className="text-sm font-semibold text-slate-900 dark:text-slate-100 flex items-center gap-2">
              <HardDrive className="h-4 w-4 text-slate-600 dark:text-slate-400" />
              Cài đặt / Gỡ bỏ ứng dụng hàng loạt
            </h2>
            <div className="divide-y divide-slate-100 dark:divide-slate-800 border border-slate-200 dark:border-slate-800 rounded-lg">
              {viewModel.softwarePackages.map((pkg) => (
                <div
                  key={pkg.id}
                  className="p-3 flex items-center justify-between gap-3 text-xs"
                >
                  <div>
                    <div className="font-medium text-slate-900 dark:text-slate-100">
                      {pkg.name}{' '}
                      <span className="font-mono text-slate-500 dark:text-slate-400">
                        v{pkg.version}
                      </span>
                    </div>
                    <div className="text-slate-500 dark:text-slate-400 tabular-nums">
                      Đã cài trên {pkg.installedCount}/{viewModel.machines.length} máy
                    </div>
                  </div>
                  <div className="flex items-center gap-1.5">
                    <ActionButton
                      size="sm"
                      onClick={() => actions.deploySoftware(pkg.name, 'install')}
                    >
                      Cài đặt
                    </ActionButton>
                    <ActionButton
                      size="sm"
                      onClick={() => actions.deploySoftware(pkg.name, 'uninstall')}
                    >
                      Gỡ bỏ
                    </ActionButton>
                  </div>
                </div>
              ))}
            </div>
          </div>
        </div>
      )}

      {tab === 'repairs' && (
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
          <div
            className={`lg:col-span-6 rounded-lg border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 ${cardPadding} space-y-4`}
          >
            <h2 className="text-sm font-semibold text-slate-900 dark:text-slate-100 flex items-center gap-2">
              <Wrench className="h-4 w-4 text-slate-600 dark:text-slate-400" />
              Sổ lịch sử sửa chữa & Quản lý thiết bị phòng máy
            </h2>

            <form
              onSubmit={handleAddRepair}
              className="grid grid-cols-1 sm:grid-cols-4 gap-2 text-xs"
            >
              <select
                value={repMachine}
                onChange={(e) => setRepMachine(e.target.value)}
                className="rounded border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 px-2.5 py-1.5 font-mono"
              >
                {viewModel.machines.map((m) => (
                  <option key={m.id} value={m.code}>
                    {m.code}
                  </option>
                ))}
              </select>
              <input
                type="text"
                placeholder="Mô tả lỗi phần cứng/phần mềm..."
                value={repIssue}
                onChange={(e) => setRepIssue(e.target.value)}
                className="sm:col-span-3 rounded border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 px-2.5 py-1.5"
              />
              <input
                type="text"
                placeholder="Biện pháp khắc phục..."
                value={repResolution}
                onChange={(e) => setRepResolution(e.target.value)}
                className="sm:col-span-3 rounded border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 px-2.5 py-1.5"
              />
              <ActionButton type="submit" variant="primary">
                Ghi vào sổ
              </ActionButton>
            </form>

            <div className="divide-y divide-slate-100 dark:divide-slate-800 border border-slate-200 dark:border-slate-800 rounded-lg">
              {viewModel.repairLogs.map((log) => (
                <div key={log.id} className="p-3 text-xs space-y-1">
                  <div className="flex items-center justify-between text-slate-500 dark:text-slate-400">
                    <span className="font-mono font-semibold text-slate-900 dark:text-slate-100">
                      {log.machineCode}
                    </span>
                    <span className="tabular-nums">{log.date}</span>
                  </div>
                  <div className="text-slate-800 dark:text-slate-200 font-medium">
                    {log.issue}
                  </div>
                  <div className="text-slate-600 dark:text-slate-400">
                    Xử lý: {log.resolution}
                  </div>
                </div>
              ))}
            </div>
          </div>

          <div
            className={`lg:col-span-6 rounded-lg border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 ${cardPadding} space-y-4`}
          >
            <h2 className="text-sm font-semibold text-slate-900 dark:text-slate-100 flex items-center gap-2">
              <FileCode2 className="h-4 w-4 text-blue-600 dark:text-blue-400" />
              Sao lưu JSON / SQLite & Đồng bộ Google Drive (Mô phỏng)
            </h2>

            <div className="flex flex-wrap gap-2 text-xs">
              <ActionButton variant="primary" onClick={actions.exportJsonBackup}>
                <Download className="h-3.5 w-3.5" />
                Xuất JSON sao lưu
              </ActionButton>
              <ActionButton onClick={actions.exportSqlDump}>
                Xuất lược đồ SQLite (.sql)
              </ActionButton>
              <ActionButton variant="danger" onClick={actions.resetMockData}>
                Khôi phục dữ liệu mẫu
              </ActionButton>
            </div>

            <div className="rounded-lg border border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-800/50 p-3.5 space-y-2.5 text-xs">
              <div className="font-semibold text-slate-800 dark:text-slate-200">
                Đồng bộ lên thư mục Google Drive
              </div>
              <div className="flex gap-2">
                <input
                  type="text"
                  value={driveFolder}
                  onChange={(e) => setDriveFolder(e.target.value)}
                  className="flex-1 rounded border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 px-2.5 py-1.5 font-mono"
                />
                <ActionButton
                  variant="primary"
                  onClick={() => actions.syncGoogleDrive(driveFolder)}
                >
                  <CloudUpload className="h-3.5 w-3.5" />
                  Đồng bộ Drive
                </ActionButton>
              </div>
              {viewModel.driveHistory.length > 0 && (
                <div className="text-[11px] text-slate-500 dark:text-slate-400">
                  Lần gần nhất: {viewModel.driveHistory[0].folderPath} (
                  {viewModel.driveHistory[0].itemCount} bản ghi)
                </div>
              )}
            </div>

            <div className="space-y-2 text-xs">
              <div className="font-medium text-slate-700 dark:text-slate-300">
                Nhập phục hồi từ JSON
              </div>
              <div className="flex gap-2">
                <input
                  type="text"
                  value={importText}
                  onChange={(e) => setImportText(e.target.value)}
                  placeholder="Dán chuỗi JSON xuất từ LapManager..."
                  className="flex-1 rounded border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 px-2.5 py-1.5 font-mono"
                />
                <ActionButton onClick={() => actions.importJsonBackup(importText)}>
                  Nhập JSON
                </ActionButton>
              </div>
            </div>

            {viewModel.exportPreview && (
              <textarea
                readOnly
                rows={8}
                value={viewModel.exportPreview}
                className="w-full rounded-lg border border-slate-200 dark:border-slate-800 bg-slate-950 p-3 font-mono text-[11px] text-slate-200"
              />
            )}
          </div>
        </div>
      )}
    </div>
  );
};
