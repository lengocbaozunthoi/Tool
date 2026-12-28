import React, { useState } from 'react';
import { ExternalLink, Gamepad2, OctagonAlert, Play, Plus, Wrench } from 'lucide-react';
import {
  ExternalResourceItem,
  useActivitiesHubAdapter,
} from '../../domain-logic/modules/activities-hub/logic/activitiesLogic';
import { ActionButton } from '../components/ActionButton';
import { useUiTheme } from '../themes/ThemeContext';

export const ActivitiesHubView: React.FC = () => {
  const { viewModel, actions } = useActivitiesHubAdapter();
  const { cardPadding, sectionGap } = useUiTheme();

  const [extTitle, setExtTitle] = useState('');
  const [extProvider, setExtProvider] =
    useState<ExternalResourceItem['provider']>('Canva');
  const [extUrl, setExtUrl] = useState('');

  const handleAddExternal = (e: React.FormEvent) => {
    e.preventDefault();
    if (!extTitle.trim() || !extUrl.trim()) return;
    actions.addExternalResource(extTitle.trim(), extProvider, extUrl.trim());
    setExtTitle('');
    setExtUrl('');
  };

  return (
    <div className={sectionGap}>
      <div
        className={`rounded-lg border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 ${cardPadding} flex flex-wrap items-center justify-between gap-4`}
      >
        <div>
          <h2 className="text-sm font-semibold text-slate-900 dark:text-slate-100">
            Trung tâm điều phối Game & Công cụ học tập
          </h2>
          <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
            {viewModel.hub.activePluginId
              ? `Đang phát tới máy con: ${viewModel.hub.activePluginId}`
              : viewModel.hub.emergencyStopped
              ? 'Đã kích hoạt DỪNG KHẨN CẤP toàn bộ hoạt động.'
              : 'Chưa phát hoạt động nào tới phòng máy.'}
          </p>
        </div>

        <ActionButton variant="danger" onClick={actions.emergencyStopAll}>
          <OctagonAlert className="h-4 w-4" />
          Dừng khẩn cấp toàn phòng
        </ActionButton>
      </div>

      <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
        {viewModel.plugins.map((plugin) => {
          const isRunning = viewModel.hub.activePluginId === plugin.id;
          return (
            <div
              key={plugin.id}
              className={`rounded-lg border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 ${cardPadding} flex flex-col justify-between gap-4`}
            >
              <div className="space-y-2">
                <div className="flex items-center justify-between text-xs text-slate-500 dark:text-slate-400">
                  <span className="inline-flex items-center gap-1.5 font-medium text-slate-700 dark:text-slate-300">
                    {plugin.type === 'game' ? (
                      <Gamepad2 className="h-3.5 w-3.5 text-blue-600 dark:text-blue-400" />
                    ) : (
                      <Wrench className="h-3.5 w-3.5 text-slate-600 dark:text-slate-400" />
                    )}
                    {plugin.type === 'game'
                      ? 'Kế thừa BaseGameModule'
                      : 'Kế thừa BaseLearningTool'}
                  </span>
                  <span className="font-mono">
                    v{plugin.version} · Tối đa {plugin.maxScore}đ
                  </span>
                </div>
                <h3 className="text-base font-semibold text-slate-900 dark:text-slate-100">
                  {plugin.title}
                </h3>
                <p className="text-xs text-slate-600 dark:text-slate-400 leading-relaxed">
                  {plugin.description}
                </p>
              </div>

              <div className="flex items-center justify-between border-t border-slate-100 dark:border-slate-800 pt-3">
                <span className="text-xs text-slate-500 dark:text-slate-400">
                  {plugin.gradeRange}
                </span>
                <ActionButton
                  variant={isRunning ? 'success' : 'primary'}
                  onClick={() => actions.launchActivity(plugin.id)}
                >
                  <Play className="h-3.5 w-3.5" />
                  {isRunning ? 'Đang phát tới máy con' : 'Phát tới máy con'}
                </ActionButton>
              </div>
            </div>
          );
        })}
      </div>

      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
        <div
          className={`lg:col-span-7 rounded-lg border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 ${cardPadding} space-y-4`}
        >
          <h3 className="text-sm font-semibold text-slate-900 dark:text-slate-100">
            Kho học liệu nhúng ngoài (Canva, Quizizz, HTML nội bộ)
          </h3>

          <form
            onSubmit={handleAddExternal}
            className="grid grid-cols-1 sm:grid-cols-4 gap-2 text-xs"
          >
            <input
              type="text"
              placeholder="Tên học liệu..."
              value={extTitle}
              onChange={(e) => setExtTitle(e.target.value)}
              className="sm:col-span-2 rounded border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 px-2.5 py-1.5"
            />
            <select
              value={extProvider}
              onChange={(e) =>
                setExtProvider(e.target.value as ExternalResourceItem['provider'])
              }
              className="rounded border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 px-2 py-1.5"
            >
              <option value="Canva">Canva</option>
              <option value="Quizizz">Quizizz</option>
              <option value="HTML cục bộ">HTML cục bộ</option>
            </select>
            <ActionButton type="submit" variant="primary">
              <Plus className="h-3.5 w-3.5" />
              Nhúng
            </ActionButton>
            <input
              type="text"
              placeholder="Đường dẫn URL hoặc local://..."
              value={extUrl}
              onChange={(e) => setExtUrl(e.target.value)}
              className="sm:col-span-4 rounded border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 px-2.5 py-1.5 font-mono"
            />
          </form>

          <div className="divide-y divide-slate-100 dark:divide-slate-800 border border-slate-200 dark:border-slate-800 rounded-lg">
            {viewModel.hub.externalResources.map((res) => (
              <div
                key={res.id}
                className="flex items-center justify-between gap-3 px-3.5 py-2.5 text-xs"
              >
                <div className="min-w-0">
                  <div className="font-medium text-slate-900 dark:text-slate-100 truncate">
                    {res.title}
                  </div>
                  <div className="text-slate-500 dark:text-slate-400 font-mono truncate">
                    {res.provider} · {res.url}
                  </div>
                </div>
                <ActionButton size="sm" onClick={() => actions.launchActivity(res.id)}>
                  <ExternalLink className="h-3 w-3" />
                  Mở trên máy con
                </ActionButton>
              </div>
            ))}
          </div>
        </div>

        <div
          className={`lg:col-span-5 rounded-lg border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 ${cardPadding} space-y-3`}
        >
          <h3 className="text-sm font-semibold text-slate-900 dark:text-slate-100">
            Điểm trò chơi gửi tự động về Sổ điểm ({viewModel.recentResults.length})
          </h3>
          <div className="divide-y divide-slate-100 dark:divide-slate-800 text-xs">
            {viewModel.recentResults.map((res) => {
              const st = viewModel.students.find((s) => s.id === res.studentId);
              return (
                <div key={res.id} className="py-2.5 flex items-center justify-between gap-2">
                  <div className="min-w-0">
                    <div className="font-medium text-slate-900 dark:text-slate-100 truncate">
                      {st?.fullName ?? res.studentId}
                    </div>
                    <div className="text-slate-500 dark:text-slate-400 truncate">
                      {res.activityTitle}
                    </div>
                  </div>
                  <div className="text-right font-mono tabular-nums shrink-0">
                    <div className="font-semibold text-blue-700 dark:text-blue-400">
                      {res.score}/{res.maxScore}
                    </div>
                    <div className="text-slate-400">TT27: {res.tt27Suggested}</div>
                  </div>
                </div>
              );
            })}
          </div>
        </div>
      </div>
    </div>
  );
};
