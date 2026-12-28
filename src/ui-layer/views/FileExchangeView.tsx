import React, { useState } from 'react';
import { Archive, Download, FileText, Folder, Send } from 'lucide-react';
import { useFileExchangeAdapter } from '../../domain-logic/modules/file-exchange/logic/fileExchangeLogic';
import { ActionButton } from '../components/ActionButton';
import { DataTable } from '../components/DataTable';
import { useUiTheme } from '../themes/ThemeContext';

export const FileExchangeView: React.FC = () => {
  const { viewModel, actions } = useFileExchangeAdapter();
  const { cardPadding, sectionGap } = useUiTheme();

  const [tab, setTab] = useState<'transfer' | 'archive'>('transfer');
  const [includeSubfolders, setIncludeSubfolders] = useState(true);
  const [openImmediately, setOpenImmediately] = useState(true);
  const [extractZip, setExtractZip] = useState(true);
  const [clearOldFiles, setClearOldFiles] = useState(false);
  const [turnName, setTurnName] = useState('Thu bài thực hành Tuần 14');

  const selectedMachine = viewModel.machines.find(
    (m) => m.id === viewModel.selectedMachineId
  );

  return (
    <div className={sectionGap}>
      <div className="flex items-center gap-2 border-b border-slate-200 dark:border-slate-800 pb-3">
        <button
          type="button"
          onClick={() => setTab('transfer')}
          className={`rounded-lg px-4 py-2 text-xs font-medium transition-colors ${
            tab === 'transfer'
              ? 'bg-slate-900 dark:bg-slate-100 text-white dark:text-slate-900'
              : 'bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 text-slate-700 dark:text-slate-300'
          }`}
        >
          Duyệt thư mục hai chiều & Gửi / Thu bài
        </button>
        <button
          type="button"
          onClick={() => setTab('archive')}
          className={`rounded-lg px-4 py-2 text-xs font-medium transition-colors ${
            tab === 'archive'
              ? 'bg-slate-900 dark:bg-slate-100 text-white dark:text-slate-900'
              : 'bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 text-slate-700 dark:text-slate-300'
          }`}
        >
          Kho lưu trữ bài đã nộp (Năm / Kỳ / Lớp / HS)
        </button>
      </div>

      {tab === 'transfer' ? (
        <>
          <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
            <div
              className={`rounded-lg border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 ${cardPadding} space-y-4`}
            >
              <div className="flex items-center justify-between border-b border-slate-100 dark:border-slate-800 pb-3">
                <div>
                  <h2 className="text-sm font-semibold text-slate-900 dark:text-slate-100">
                    Thư mục Máy chủ Giáo viên
                  </h2>
                  <div className="text-xs font-mono text-slate-500 dark:text-slate-400 mt-0.5">
                    D:/GiaoAn/Lop5/
                  </div>
                </div>
                <ActionButton
                  variant="primary"
                  onClick={() =>
                    actions.sendSelectedFile(includeSubfolders, openImmediately)
                  }
                >
                  <Send className="h-3.5 w-3.5" />
                  Gửi sang {viewModel.onlineMachineIds.length} máy
                </ActionButton>
              </div>

              <div className="divide-y divide-slate-100 dark:divide-slate-800 border border-slate-200 dark:border-slate-800 rounded-lg">
                {viewModel.teacherFiles.map((file) => {
                  const active = viewModel.selectedTeacherFile === file.path;
                  return (
                    <div
                      key={file.path}
                      onClick={() => actions.selectTeacherFile(file.path)}
                      className={`flex items-center justify-between px-3 py-2.5 text-xs cursor-pointer ${
                        active
                          ? 'bg-blue-50 dark:bg-blue-950/50 text-blue-900 dark:text-blue-200 font-medium'
                          : 'hover:bg-slate-50 dark:hover:bg-slate-800/60'
                      }`}
                    >
                      <div className="flex items-center gap-2 min-w-0">
                        {file.type === 'folder' ? (
                          <Folder className="h-4 w-4 text-amber-600 shrink-0" />
                        ) : (
                          <FileText className="h-4 w-4 text-slate-500 shrink-0" />
                        )}
                        <span className="truncate">{file.name}</span>
                      </div>
                      <span className="font-mono text-slate-400 tabular-nums shrink-0">
                        {file.sizeKb ? `${file.sizeKb} KB` : 'Thư mục'}
                      </span>
                    </div>
                  );
                })}
              </div>

              <div className="flex flex-wrap items-center gap-4 text-xs text-slate-700 dark:text-slate-300 pt-1">
                <label className="inline-flex items-center gap-2 cursor-pointer">
                  <input
                    type="checkbox"
                    checked={includeSubfolders}
                    onChange={(e) => setIncludeSubfolders(e.target.checked)}
                    className="h-4 w-4 rounded border-slate-300 text-blue-600"
                  />
                  Kèm thư mục con
                </label>
                <label className="inline-flex items-center gap-2 cursor-pointer">
                  <input
                    type="checkbox"
                    checked={openImmediately}
                    onChange={(e) => setOpenImmediately(e.target.checked)}
                    className="h-4 w-4 rounded border-slate-300 text-blue-600"
                  />
                  Mở tệp ngay trên máy con
                </label>
              </div>
            </div>

            <div
              className={`rounded-lg border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 ${cardPadding} space-y-4`}
            >
              <div className="flex items-center justify-between border-b border-slate-100 dark:border-slate-800 pb-3">
                <div>
                  <h2 className="text-sm font-semibold text-slate-900 dark:text-slate-100">
                    Thư mục Máy trạm Học sinh
                  </h2>
                  <div className="text-xs font-mono text-slate-500 dark:text-slate-400 mt-0.5">
                    {selectedMachine?.code ?? 'PC-01'} · C:/DCLab_NopBai/
                  </div>
                </div>
                <select
                  value={viewModel.selectedMachineId}
                  onChange={(e) => actions.selectMachineId(e.target.value)}
                  className="rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 px-2.5 py-1.5 text-xs font-mono"
                >
                  {viewModel.machines.map((m) => (
                    <option key={m.id} value={m.id}>
                      {m.code}
                    </option>
                  ))}
                </select>
              </div>

              <div className="divide-y divide-slate-100 dark:divide-slate-800 border border-slate-200 dark:border-slate-800 rounded-lg">
                {viewModel.studentFiles.map((file) => (
                  <div
                    key={file.path}
                    className="flex items-center justify-between px-3 py-2.5 text-xs"
                  >
                    <div className="flex items-center gap-2 min-w-0">
                      <FileText className="h-4 w-4 text-slate-500 shrink-0" />
                      <span className="truncate">{file.name}</span>
                    </div>
                    <span className="font-mono text-slate-400 tabular-nums shrink-0">
                      {file.sizeKb} KB
                    </span>
                  </div>
                ))}
              </div>

              <div className="rounded-lg bg-slate-50 dark:bg-slate-800/60 border border-slate-200 dark:border-slate-700 p-3.5 space-y-3">
                <div className="text-xs font-semibold text-slate-800 dark:text-slate-200">
                  Thu bài theo lượt (Đặt tên tự động: Tên máy - Tên học sinh)
                </div>
                <div className="flex gap-2">
                  <input
                    type="text"
                    value={turnName}
                    onChange={(e) => setTurnName(e.target.value)}
                    placeholder="Tên lượt thu bài..."
                    className="flex-1 rounded border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 px-3 py-1.5 text-xs"
                  />
                  <ActionButton
                    variant="primary"
                    onClick={() =>
                      actions.collectAssignments(turnName, extractZip, clearOldFiles)
                    }
                  >
                    <Download className="h-3.5 w-3.5" />
                    Thu bài ngay
                  </ActionButton>
                </div>
                <div className="flex flex-wrap items-center gap-4 text-xs text-slate-700 dark:text-slate-300">
                  <label className="inline-flex items-center gap-2 cursor-pointer">
                    <input
                      type="checkbox"
                      checked={extractZip}
                      onChange={(e) => setExtractZip(e.target.checked)}
                      className="h-4 w-4 rounded border-slate-300 text-blue-600"
                    />
                    Tự động giải nén .zip
                  </label>
                  <label className="inline-flex items-center gap-2 cursor-pointer">
                    <input
                      type="checkbox"
                      checked={clearOldFiles}
                      onChange={(e) => setClearOldFiles(e.target.checked)}
                      className="h-4 w-4 rounded border-slate-300 text-blue-600"
                    />
                    Xóa bài cũ trên máy con sau khi thu
                  </label>
                </div>
              </div>
            </div>
          </div>

          <div
            className={`rounded-lg border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 ${cardPadding}`}
          >
            <h3 className="text-sm font-semibold text-slate-900 dark:text-slate-100 mb-3">
              Nhật ký tác vụ gửi tệp & thu bài ({viewModel.jobs.length})
            </h3>
            <DataTable
              headers={[
                { label: 'Chiều' },
                { label: 'Tên tác vụ' },
                { label: 'Đường dẫn đích' },
                { label: 'Số máy', align: 'right' },
                { label: 'Trạng thái', align: 'right' },
              ]}
            >
              {viewModel.jobs.map((job) => (
                <tr key={job.id}>
                  <td className="py-2.5 pr-4 font-medium">
                    {job.direction === 'send' ? 'Gửi đi' : 'Thu bài'}
                  </td>
                  <td className="py-2.5 pr-4 text-slate-900 dark:text-slate-100">
                    {job.jobName}
                  </td>
                  <td className="py-2.5 pr-4 font-mono text-slate-500 dark:text-slate-400">
                    {job.targetPath}
                  </td>
                  <td className="py-2.5 pr-4 text-right font-mono tabular-nums">
                    {job.processedCount}
                  </td>
                  <td className="py-2.5 text-right text-emerald-700 dark:text-emerald-400 font-medium">
                    Hoàn tất
                  </td>
                </tr>
              ))}
            </DataTable>
          </div>
        </>
      ) : (
        <div
          className={`rounded-lg border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 ${cardPadding} space-y-4`}
        >
          <div className="flex flex-wrap items-center justify-between gap-4 border-b border-slate-100 dark:border-slate-800 pb-4">
            <h2 className="text-sm font-semibold text-slate-900 dark:text-slate-100 flex items-center gap-2">
              <Archive className="h-4 w-4 text-slate-600 dark:text-slate-400" />
              Lưu trữ bài đã nộp theo Năm học / Học kỳ / Lớp / Học sinh
            </h2>
            <div className="flex flex-wrap items-center gap-2 text-xs">
              <select
                value={viewModel.archiveYear}
                onChange={(e) => actions.setArchiveYear(e.target.value)}
                className="rounded border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 px-2.5 py-1.5"
              >
                <option value="2026-2027">Năm học 2026-2027</option>
                <option value="2025-2026">Năm học 2025-2026</option>
              </select>
              <select
                value={viewModel.archiveSemester}
                onChange={(e) => actions.setArchiveSemester(e.target.value)}
                className="rounded border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 px-2.5 py-1.5"
              >
                <option value="HK1">Học kỳ I</option>
                <option value="HK2">Học kỳ II</option>
              </select>
              <select
                value={viewModel.archiveClass}
                onChange={(e) => actions.setArchiveClass(e.target.value)}
                className="rounded border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 px-2.5 py-1.5"
              >
                <option value="ALL">Tất cả lớp</option>
                {viewModel.classes.map((cls) => (
                  <option key={cls.id} value={cls.name}>
                    Lớp {cls.name}
                  </option>
                ))}
              </select>
            </div>
          </div>

          <div className="space-y-4">
            {viewModel.archivedJobs.map((job) => (
              <div
                key={job.id}
                className="rounded-lg border border-slate-200 dark:border-slate-800 bg-slate-50/50 dark:bg-slate-950/30 p-4 space-y-2"
              >
                <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
                  <span className="font-semibold text-slate-900 dark:text-slate-100">
                    {job.jobName}
                  </span>
                  <span className="font-mono text-slate-500 dark:text-slate-400">
                    {job.targetPath}
                  </span>
                </div>
                <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-2 pt-1">
                  {viewModel.seats.slice(0, 6).map((seat) => {
                    const st = viewModel.students.find((s) => s.id === seat.studentId);
                    const m = viewModel.machines.find((mc) => mc.id === seat.machineId);
                    if (!st || !m) return null;
                    return (
                      <div
                        key={seat.id}
                        className="rounded border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 px-3 py-2 text-xs"
                      >
                        <div className="font-medium text-slate-900 dark:text-slate-100">
                          {m.code} - {st.fullName}
                        </div>
                        <div className="text-slate-500 dark:text-slate-400 font-mono mt-0.5 truncate">
                          /{viewModel.archiveYear}/{viewModel.archiveSemester}/{job.className}/
                          {st.studentCode}.sb3
                        </div>
                      </div>
                    );
                  })}
                </div>
              </div>
            ))}
          </div>
        </div>
      )}
    </div>
  );
};
