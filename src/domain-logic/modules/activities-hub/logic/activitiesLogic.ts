import { useEffect, useState } from 'react';
import { ActivityPluginManifest } from '../../../../core/base-modules/BaseLearningModule';
import { eventBus } from '../../../../core/event-bus/EventBus';
import { useSqliteData } from '../../../../core/hooks/useCoreStore';
import { ModuleManifest } from '../../../../core/types';
import { UiModuleAdapter } from '../../../adapters/types';
import manifestJson from '../manifest.json';
import { jigsawPuzzlePlugin, typingCoachPlugin } from '../submodules/JigsawPuzzleGame';

export const activitiesHubManifest = manifestJson as ModuleManifest;

export interface ExternalResourceItem {
  id: string;
  title: string;
  provider: 'Canva' | 'Quizizz' | 'HTML cục bộ';
  url: string;
}

export interface ActivitiesHubState {
  activePluginId: string | null;
  emergencyStopped: boolean;
  externalResources: ExternalResourceItem[];
}

const HUB_KEY = 'dclab_activities_hub_v1';

const DEFAULT_HUB: ActivitiesHubState = {
  activePluginId: null,
  emergencyStopped: false,
  externalResources: [
    {
      id: 'ext_01',
      title: 'Bài giảng tương tác Canva — An toàn Internet',
      provider: 'Canva',
      url: 'https://www.canva.com/design/demo-dclab-safety',
    },
    {
      id: 'ext_02',
      title: 'Trò chơi trắc nghiệm Quizizz — Khối 5 Tuần 14',
      provider: 'Quizizz',
      url: 'https://quizizz.com/join?gc=504912',
    },
    {
      id: 'ext_03',
      title: 'Mô phỏng Cổng Logic (Tệp HTML5 nội bộ)',
      provider: 'HTML cục bộ',
      url: 'local://assets/html/logic-gates.html',
    },
  ],
};

class ActivitiesDomainService {
  private state: ActivitiesHubState = DEFAULT_HUB;
  private listeners: Set<() => void> = new Set();

  constructor() {
    try {
      const raw = window.localStorage.getItem(HUB_KEY);
      if (raw) this.state = JSON.parse(raw) as ActivitiesHubState;
    } catch {
      // Dùng mặc định
    }
  }

  getPlugins(): ActivityPluginManifest[] {
    return [jigsawPuzzlePlugin.manifest, typingCoachPlugin.manifest];
  }

  getState(): ActivitiesHubState {
    return this.state;
  }

  subscribe(listener: () => void): () => void {
    this.listeners.add(listener);
    return () => this.listeners.delete(listener);
  }

  private save(next: ActivitiesHubState): void {
    this.state = next;
    try {
      window.localStorage.setItem(HUB_KEY, JSON.stringify(next));
    } catch {
      // Bỏ qua lỗi ghi
    }
    for (const l of this.listeners) l();
  }

  launchActivity(pluginId: string): void {
    this.save({
      ...this.state,
      activePluginId: pluginId,
      emergencyStopped: false,
    });
    eventBus.emit({
      fromModule: 'activities-hub',
      channel: 'command',
      eventOrCommand: 'ACTIVITY_LAUNCHED',
      targetMachineIds: ['*'],
      payload: { pluginId },
    });
  }

  emergencyStopAll(reason = 'Giáo viên bấm Dừng khẩn cấp toàn bộ trò chơi/học liệu.'): void {
    this.save({
      ...this.state,
      activePluginId: null,
      emergencyStopped: true,
    });
    eventBus.emit({
      fromModule: 'activities-hub',
      channel: 'command',
      eventOrCommand: 'EMERGENCY_STOP_ACTIVITY',
      targetMachineIds: ['*'],
      payload: { reason },
    });
  }

  addExternalResource(
    title: string,
    provider: ExternalResourceItem['provider'],
    url: string
  ): void {
    const item: ExternalResourceItem = {
      id: `ext_${Date.now().toString(36)}`,
      title,
      provider,
      url,
    };
    this.save({
      ...this.state,
      externalResources: [item, ...this.state.externalResources],
    });
  }
}

export const activitiesDomainService = new ActivitiesDomainService();

export function useActivitiesHubAdapter() {
  const db = useSqliteData();
  const [hub, setHub] = useState<ActivitiesHubState>(() =>
    activitiesDomainService.getState()
  );

  useEffect(() => {
    return activitiesDomainService.subscribe(() => {
      setHub({ ...activitiesDomainService.getState() });
    });
  }, []);

  const viewModel = {
    hub,
    plugins: activitiesDomainService.getPlugins(),
    recentResults: db.learning_results.filter((r) =>
      r.sourceModule.startsWith('activities-hub')
    ),
    students: db.students,
  };

  const actions = {
    launchActivity: (pluginId: string) => activitiesDomainService.launchActivity(pluginId),
    emergencyStopAll: () => activitiesDomainService.emergencyStopAll(),
    addExternalResource: (
      title: string,
      provider: ExternalResourceItem['provider'],
      url: string
    ) => activitiesDomainService.addExternalResource(title, provider, url),
  };

  return { viewModel, actions } satisfies UiModuleAdapter<typeof viewModel, typeof actions>;
}
