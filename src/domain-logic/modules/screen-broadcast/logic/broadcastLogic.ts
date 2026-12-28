import { useEffect, useState } from 'react';
import { eventBus } from '../../../../core/event-bus/EventBus';
import { useSqliteData } from '../../../../core/hooks/useCoreStore';
import { sqliteStorage } from '../../../../core/storage-sqlite/SqliteStorage';
import { ModuleManifest } from '../../../../core/types';
import { UiModuleAdapter } from '../../../adapters/types';
import manifestJson from '../manifest.json';

export const screenBroadcastManifest = manifestJson as ModuleManifest;

export type CleanupMode = 'ask' | 'always' | 'never';

export interface BroadcastSessionConfig {
  active: boolean;
  sourceMachineId: string;
  sourceLabel: string;
  targetMode: 'all' | 'selected';
  targetMachineIds: string[];
  cleanupMode: CleanupMode;
  fps: 15 | 30 | 60;
  quality: 'standard' | 'hd';
  fullscreenLock: boolean;
}

const BROADCAST_STORAGE_KEY = 'dclab_broadcast_session_v1';

class BroadcastDomainService {
  private listeners: Set<() => void> = new Set();
  private config: BroadcastSessionConfig = {
    active: false,
    sourceMachineId: 'TEACHER_SERVER',
    sourceLabel: 'Máy chủ Giáo viên (Màn hình chính)',
    targetMode: 'all',
    targetMachineIds: ['*'],
    cleanupMode: 'ask',
    fps: 30,
    quality: 'hd',
    fullscreenLock: true,
  };

  constructor() {
    try {
      const raw = window.localStorage.getItem(BROADCAST_STORAGE_KEY);
      if (raw) this.config = JSON.parse(raw) as BroadcastSessionConfig;
    } catch {
      // Dùng mặc định
    }
  }

  getConfig(): BroadcastSessionConfig {
    return this.config;
  }

  subscribe(listener: () => void): () => void {
    this.listeners.add(listener);
    return () => this.listeners.delete(listener);
  }

  private saveAndNotify(next: BroadcastSessionConfig): void {
    this.config = next;
    try {
      window.localStorage.setItem(BROADCAST_STORAGE_KEY, JSON.stringify(next));
    } catch {
      // Bỏ qua lỗi ghi
    }
    for (const l of this.listeners) l();
  }

  startBroadcast(next: Omit<BroadcastSessionConfig, 'active'>): void {
    const activeConfig: BroadcastSessionConfig = { ...next, active: true };
    this.saveAndNotify(activeConfig);
    sqliteStorage.insert('module_audit_logs', {
      id: `log_${Date.now().toString(36)}`,
      moduleId: 'screen-broadcast',
      action: 'START_BROADCAST',
      actor: 'Giáo viên',
      detail: `Phát màn hình từ "${activeConfig.sourceLabel}" (${activeConfig.fps} FPS, dọn ứng dụng: ${activeConfig.cleanupMode}).`,
      createdAt: new Date().toISOString(),
    });
    eventBus.emit({
      fromModule: 'screen-broadcast',
      channel: 'command',
      eventOrCommand: 'SCREEN_BROADCAST_STARTED',
      targetMachineIds:
        activeConfig.targetMode === 'all' ? ['*'] : activeConfig.targetMachineIds,
      payload: activeConfig,
    });
  }

  stopBroadcast(): void {
    const stopped: BroadcastSessionConfig = { ...this.config, active: false };
    this.saveAndNotify(stopped);
    eventBus.emit({
      fromModule: 'screen-broadcast',
      channel: 'command',
      eventOrCommand: 'SCREEN_BROADCAST_STOPPED',
      targetMachineIds: ['*'],
      payload: { cleanupMode: stopped.cleanupMode },
    });
  }
}

export const broadcastDomainService = new BroadcastDomainService();

export function useScreenBroadcastAdapter() {
  const db = useSqliteData();
  const [liveConfig, setLiveConfig] = useState<BroadcastSessionConfig>(() =>
    broadcastDomainService.getConfig()
  );

  useEffect(() => {
    return broadcastDomainService.subscribe(() => {
      setLiveConfig({ ...broadcastDomainService.getConfig() });
    });
  }, []);

  const onlineMachines = db.machines.filter((m) => m.powerState === 'online');

  const viewModel = {
    machines: db.machines,
    onlineMachines,
    liveConfig,
  };

  const actions = {
    startBroadcast: (params: Omit<BroadcastSessionConfig, 'active' | 'sourceLabel'>) => {
      const sourceLabel =
        params.sourceMachineId === 'TEACHER_SERVER'
          ? 'Máy chủ Giáo viên (Màn hình chính)'
          : (() => {
              const found = db.machines.find((m) => m.id === params.sourceMachineId);
              return found ? `Máy học sinh ${found.code} (${found.activeApp})` : params.sourceMachineId;
            })();
      broadcastDomainService.startBroadcast({ ...params, sourceLabel });
    },
    stopBroadcast: () => broadcastDomainService.stopBroadcast(),
  };

  return { viewModel, actions } satisfies UiModuleAdapter<typeof viewModel, typeof actions>;
}
