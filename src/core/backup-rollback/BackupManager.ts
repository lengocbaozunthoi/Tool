import { eventBus } from '../event-bus/EventBus';
import { sqliteStorage } from '../storage-sqlite/SqliteStorage';
import { ModuleManifest, ModuleSnapshot } from '../types';

const BACKUP_STORAGE_KEY = 'dclab_modular_snapshots_v1';

class CoreBackupManager {
  private snapshots: ModuleSnapshot[] = [];
  private listeners: Set<() => void> = new Set();

  constructor() {
    this.snapshots = this.load();
  }

  private load(): ModuleSnapshot[] {
    try {
      const raw = window.localStorage.getItem(BACKUP_STORAGE_KEY);
      if (raw) return JSON.parse(raw) as ModuleSnapshot[];
    } catch {
      // Bỏ qua lỗi đọc
    }
    return [];
  }

  private persist(next: ModuleSnapshot[]): void {
    this.snapshots = next;
    try {
      window.localStorage.setItem(BACKUP_STORAGE_KEY, JSON.stringify(next));
    } catch {
      // Bỏ qua lỗi ghi
    }
    for (const l of this.listeners) l();
  }

  subscribe(listener: () => void): () => void {
    this.listeners.add(listener);
    return () => this.listeners.delete(listener);
  }

  getSnapshots(moduleId?: string): ModuleSnapshot[] {
    if (!moduleId) return this.snapshots;
    return this.snapshots.filter((s) => s.moduleId === moduleId);
  }

  createSnapshot(params: {
    moduleId: string;
    manifest: ModuleManifest;
    reason: string;
    stateData?: unknown;
  }): ModuleSnapshot {
    const snapshot: ModuleSnapshot = {
      snapshotId: `snap_${params.moduleId}_${Date.now().toString(36)}`,
      moduleId: params.moduleId,
      version: params.manifest.version,
      reason: params.reason,
      createdAt: new Date().toISOString(),
      manifest: { ...params.manifest },
      stateJson: JSON.stringify(
        params.stateData ?? {
          note: 'Ảnh chụp tự động trước khi nâng cấp hoặc cập nhật từ File/GitHub/Prompt',
          dbCounts: {
            students: sqliteStorage.getAll('students').length,
            results: sqliteStorage.getAll('learning_results').length,
          },
        }
      ),
    };

    this.persist([snapshot, ...this.snapshots].slice(0, 80));

    sqliteStorage.insert('module_audit_logs', {
      id: `log_${Date.now().toString(36)}`,
      moduleId: params.moduleId,
      action: 'CREATE_SNAPSHOT',
      actor: 'Hệ thống Backup & Rollback',
      detail: `Tạo bản chụp v${params.manifest.version}: ${params.reason}`,
      snapshotId: snapshot.snapshotId,
      createdAt: new Date().toISOString(),
    });

    eventBus.emit({
      fromModule: 'backup-rollback',
      channel: 'audit',
      eventOrCommand: 'SNAPSHOT_CREATED',
      payload: {
        snapshotId: snapshot.snapshotId,
        moduleId: params.moduleId,
        version: params.manifest.version,
      },
    });

    return snapshot;
  }

  getSnapshotById(snapshotId: string): ModuleSnapshot | undefined {
    return this.snapshots.find((s) => s.snapshotId === snapshotId);
  }

  recordRollbackLog(snapshot: ModuleSnapshot): void {
    sqliteStorage.insert('module_audit_logs', {
      id: `log_${Date.now().toString(36)}`,
      moduleId: snapshot.moduleId,
      action: 'ROLLBACK_SNAPSHOT',
      actor: 'Giáo viên Quản trị',
      detail: `Khôi phục module "${snapshot.moduleId}" về bản ổn định v${snapshot.version} (${snapshot.snapshotId}).`,
      snapshotId: snapshot.snapshotId,
      createdAt: new Date().toISOString(),
    });

    eventBus.emit({
      fromModule: 'backup-rollback',
      toModule: snapshot.moduleId,
      channel: 'command',
      eventOrCommand: 'CORE_ROLLBACK_COMPLETED',
      payload: {
        snapshotId: snapshot.snapshotId,
        restoredVersion: snapshot.version,
      },
    });
  }
}

export const backupManager = new CoreBackupManager();
