import { useEffect, useState } from 'react';
import { useAuthSession, useSqliteData } from '../../../../core/hooks/useCoreStore';
import { ModuleManifest } from '../../../../core/types';
import manifestJson from '../manifest.json';
import { gradebookStore } from '../state/gradebookStore';
import { GradebookDatabaseState } from '../state/types';

export const gradebookManifest = manifestJson as ModuleManifest;

/**
 * Hook phản ứng trạng thái chuẩn cho UI của module gradebook-tt27.
 */
export function useGradebookStore() {
  const [state, setState] = useState<GradebookDatabaseState>(() => gradebookStore.getState());
  const coreDb = useSqliteData();
  const auth = useAuthSession();

  useEffect(() => {
    const unsubscribe = gradebookStore.subscribe(() => {
      setState(gradebookStore.getState());
    });
    return unsubscribe;
  }, []);

  return {
    state,
    campuses: coreDb.campuses,
    auditLogs: coreDb.module_audit_logs.filter((l) => l.moduleId === 'gradebook-tt27'),
    auth,
    actions: gradebookStore,
  };
}
