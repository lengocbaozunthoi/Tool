import { backupManager } from '../backup-rollback/BackupManager';
import { eventBus } from '../event-bus/EventBus';
import { sqliteStorage } from '../storage-sqlite/SqliteStorage';
import {
  CORE_VERSION,
  ModuleManifest,
  ModuleStatus,
  ModuleVersionEntry,
} from '../types';

export interface RegisteredModule {
  manifest: ModuleManifest;
  status: ModuleStatus;
  errorMessage?: string;
  versions: ModuleVersionEntry[];
}

/**
 * ModuleRegistry thuần túy trong tầng lõi (không phụ thuộc React hay thành phần giao diện).
 * Giao diện sẽ ánh xạ `manifest.entry` sang View tương ứng trong `ui-layer/views/`.
 */
class CoreModuleRegistry {
  private modules: Map<string, RegisteredModule> = new Map();
  private listeners: Set<() => void> = new Set();

  register(entry: Omit<RegisteredModule, 'status' | 'versions'> & {
    status?: ModuleStatus;
    versions?: ModuleVersionEntry[];
  }): void {
    const existing = this.modules.get(entry.manifest.id);
    if (existing) return;

    const versions: ModuleVersionEntry[] = entry.versions ?? [
      {
        version: entry.manifest.version,
        releasedAt: '2026-12-01T08:00:00.000Z',
        changelog: 'Phát hành khung module chuẩn tách lớp UI/Logic LapManager Modular v1.0.',
        source: 'builtin',
      },
    ];

    this.modules.set(entry.manifest.id, {
      ...entry,
      status: entry.status ?? 'ready',
      versions,
    });

    if (backupManager.getSnapshots(entry.manifest.id).length === 0) {
      backupManager.createSnapshot({
        moduleId: entry.manifest.id,
        manifest: entry.manifest,
        reason: 'Bản chụp ổn định ban đầu khi nạp module',
      });
    }

    this.notify();
  }

  getAll(): RegisteredModule[] {
    return Array.from(this.modules.values());
  }

  getById(moduleId: string): RegisteredModule | undefined {
    return this.modules.get(moduleId);
  }

  subscribe(listener: () => void): () => void {
    this.listeners.add(listener);
    return () => this.listeners.delete(listener);
  }

  private notify(): void {
    for (const listener of this.listeners) listener();
  }

  setStatus(moduleId: string, status: ModuleStatus, errorMessage?: string): void {
    const mod = this.modules.get(moduleId);
    if (!mod) return;

    this.modules.set(moduleId, {
      ...mod,
      status,
      errorMessage,
    });

    sqliteStorage.insert('module_audit_logs', {
      id: `log_${Date.now().toString(36)}`,
      moduleId,
      action: `MODULE_STATUS_${status.toUpperCase()}`,
      actor: 'ModuleRegistry',
      detail:
        status === 'error'
          ? `Module chuyển sang trạng thái lỗi cô lập: ${errorMessage ?? 'Lỗi mô phỏng'}`
          : status === 'disabled'
          ? 'Đã tạm tắt module độc lập.'
          : 'Đã kích hoạt lại module ở trạng thái sẵn sàng.',
      createdAt: new Date().toISOString(),
    });

    eventBus.emit({
      fromModule: 'module-registry',
      channel: 'audit',
      eventOrCommand: 'MODULE_STATUS_CHANGED',
      payload: { moduleId, status, errorMessage },
    });

    this.notify();
  }

  upgradeModule(params: {
    moduleId: string;
    newVersion: string;
    changelog: string;
    source: 'file' | 'github' | 'prompt';
  }): { ok: boolean; snapshotId: string } {
    const mod = this.modules.get(params.moduleId);
    if (!mod) return { ok: false, snapshotId: '' };

    const snap = backupManager.createSnapshot({
      moduleId: params.moduleId,
      manifest: mod.manifest,
      reason: `Sao lưu tự động trước khi cập nhật lên v${params.newVersion} (${params.source})`,
    });

    const updatedManifest: ModuleManifest = {
      ...mod.manifest,
      version: params.newVersion,
    };

    const newVersionEntry: ModuleVersionEntry = {
      version: params.newVersion,
      releasedAt: new Date().toISOString(),
      changelog: params.changelog,
      source: params.source,
      snapshotId: snap.snapshotId,
    };

    this.modules.set(params.moduleId, {
      ...mod,
      manifest: updatedManifest,
      status: 'ready',
      errorMessage: undefined,
      versions: [newVersionEntry, ...mod.versions],
    });

    sqliteStorage.insert('module_audit_logs', {
      id: `log_${Date.now().toString(36)}`,
      moduleId: params.moduleId,
      action: 'UPGRADE_MODULE',
      actor: 'TechAI Updater',
      detail: `Nâng cấp ${params.moduleId} từ v${mod.manifest.version} lên v${params.newVersion} qua ${params.source}.`,
      snapshotId: snap.snapshotId,
      createdAt: new Date().toISOString(),
    });

    eventBus.emit({
      fromModule: 'tech-ai-updater',
      toModule: params.moduleId,
      channel: 'command',
      eventOrCommand: 'MODULE_UPGRADED',
      payload: {
        previousVersion: mod.manifest.version,
        newVersion: params.newVersion,
        snapshotId: snap.snapshotId,
      },
    });

    this.notify();
    return { ok: true, snapshotId: snap.snapshotId };
  }

  rollbackModule(moduleId: string, snapshotId: string): boolean {
    const mod = this.modules.get(moduleId);
    const snap = backupManager.getSnapshotById(snapshotId);
    if (!mod || !snap) return false;

    this.modules.set(moduleId, {
      ...mod,
      manifest: { ...snap.manifest },
      status: 'ready',
      errorMessage: undefined,
    });

    backupManager.recordRollbackLog(snap);
    this.notify();
    return true;
  }

  isCompatibleWithCore(manifest: ModuleManifest): boolean {
    return manifest.minCoreVersion <= CORE_VERSION;
  }
}

export const moduleRegistry = new CoreModuleRegistry();
