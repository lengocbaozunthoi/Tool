import { useEffect, useState } from 'react';
import { backupManager } from '../backup-rollback/BackupManager';
import { eventBus } from '../event-bus/EventBus';
import { moduleRegistry } from '../module-registry/ModuleRegistry';
import { permissionAuth } from '../permission-auth/PermissionAuth';
import { SqliteDatabaseState, sqliteStorage } from '../storage-sqlite/SqliteStorage';
import { AuthSession, ModuleEnvelope, ModuleSnapshot } from '../types';

export function useSqliteData(): SqliteDatabaseState {
  const [data, setData] = useState<SqliteDatabaseState>(() =>
    sqliteStorage.getSnapshotState()
  );

  useEffect(() => {
    return sqliteStorage.subscribe(() => {
      setData({ ...sqliteStorage.getSnapshotState() });
    });
  }, []);

  return data;
}

export function useEventHistory(): ModuleEnvelope[] {
  const [history, setHistory] = useState<ModuleEnvelope[]>(() => eventBus.getHistory());

  useEffect(() => {
    return eventBus.subscribeHistory(() => {
      setHistory([...eventBus.getHistory()]);
    });
  }, []);

  return history;
}

export function useAuthSession(): AuthSession {
  const [session, setSession] = useState<AuthSession>(() => permissionAuth.getSession());

  useEffect(() => {
    return permissionAuth.subscribe(() => {
      setSession({ ...permissionAuth.getSession() });
    });
  }, []);

  return session;
}

export function useModuleRegistryList() {
  const [modules, setModules] = useState(() => moduleRegistry.getAll());

  useEffect(() => {
    return moduleRegistry.subscribe(() => {
      setModules([...moduleRegistry.getAll()]);
    });
  }, []);

  return modules;
}

export function useModuleSnapshots(moduleId?: string): ModuleSnapshot[] {
  const [snaps, setSnaps] = useState<ModuleSnapshot[]>(() =>
    backupManager.getSnapshots(moduleId)
  );

  useEffect(() => {
    setSnaps([...backupManager.getSnapshots(moduleId)]);
    return backupManager.subscribe(() => {
      setSnaps([...backupManager.getSnapshots(moduleId)]);
    });
  }, [moduleId]);

  return snaps;
}
