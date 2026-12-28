import { useEffect, useMemo, useState } from 'react';
import { eventBus } from './core/event-bus/EventBus';
import { backupManager } from './core/backup-rollback/BackupManager';
import { useModuleRegistryList } from './core/hooks/useCoreStore';
import { moduleRegistry } from './core/module-registry/ModuleRegistry';
import { registerDomainModules } from './domain-logic/registerDomainModules';
import { browserLanBridgeClient } from './network-connector/lan-bridge/browserLanBridgeClient';
import { LanDebugConsole } from './ui-layer/components/LanDebugConsole';
import { ModuleErrorBoundary } from './ui-layer/components/ModuleErrorBoundary';
import { ModuleShellBar } from './ui-layer/components/ModuleShellBar';
import { WorkspaceShell } from './ui-layer/layouts/WorkspaceShell';
import { UiThemeProvider, useUiTheme } from './ui-layer/themes/ThemeContext';
import { ClientAgentView } from './ui-layer/views/ClientAgentView';
import { CoreArchitectureView } from './ui-layer/views/CoreArchitectureView';
import { renderModuleViewByEntry } from './ui-layer/views/viewRegistry';
import { StandaloneRemoteViewer } from './class-management/ui/views/StandaloneRemoteViewer';

// Nạp toàn bộ 9 module nghiệp vụ vào ModuleRegistry ở tầng domain-logic (không phụ thuộc UI)
registerDomainModules();

function hasDebugQueryParam(): boolean {
  if (typeof window === 'undefined') return false;
  try {
    const params = new URLSearchParams(window.location.search);
    const val = params.get('debug') ?? params.get('debugConsole');
    return val === '1' || val === 'true';
  } catch {
    return false;
  }
}

function isStandaloneRemoteViewerRoute(): boolean {
  if (typeof window === 'undefined') return false;
  return window.location.pathname === '/remote-viewer' || window.location.pathname.startsWith('/remote-viewer/');
}

function DclabAppContent() {
  if (isStandaloneRemoteViewerRoute()) {
    return <StandaloneRemoteViewer />;
  }
  return <MainDclabShell />;
}

function MainDclabShell() {
  const modules = useModuleRegistryList();
  const { settings, updateSettings } = useUiTheme();
  const [agentMode, setAgentMode] = useState<'teacher' | 'student'>('teacher');
  const [activeNavId, setActiveNavId] = useState<string>('lab-monitor-control');
  const [isDeveloperMode, setIsDeveloperMode] = useState<boolean>(false);
  const [tempDebugOverride, setTempDebugOverride] = useState<boolean>(() =>
    hasDebugQueryParam()
  );

  const debugConsoleEnabled = Boolean(settings.debugConsoleEnabled) || tempDebugOverride;

  useEffect(() => {
    browserLanBridgeClient.start();
    return () => {
      browserLanBridgeClient.stop();
    };
  }, []);

  useEffect(() => {
    browserLanBridgeClient.setDebugEnabled(debugConsoleEnabled);
  }, [debugConsoleEnabled]);

  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (!(e.ctrlKey || e.metaKey) || !e.shiftKey) return;
      if (e.key.toLowerCase() !== 'd') return;
      const target = e.target as HTMLElement | null;
      if (
        target &&
        (target.tagName === 'INPUT' ||
          target.tagName === 'TEXTAREA' ||
          target.tagName === 'SELECT' ||
          target.isContentEditable)
      ) {
        return;
      }
      e.preventDefault();
      if (settings.debugConsoleEnabled) {
        updateSettings({ debugConsoleEnabled: false });
        setTempDebugOverride(false);
      } else {
        setTempDebugOverride((prev) => !prev);
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [settings.debugConsoleEnabled, updateSettings]);

  const activeModule = useMemo(
    () => modules.find((m) => m.manifest.id === activeNavId),
    [modules, activeNavId]
  );

  const handleSelectNav = (id: string) => {
    setActiveNavId(id);
    setAgentMode('teacher');
    if (id === 'lab-monitor-control') {
      eventBus.emit({
        fromModule: 'ui-shell',
        channel: 'command',
        eventOrCommand: 'CLASS_MONITOR_RESET_FILTER_ONLINE',
        payload: { reason: 'nav_select' },
      });
    }
  };

  return (
    <WorkspaceShell
      agentMode={agentMode}
      setAgentMode={setAgentMode}
      activeNavId={activeNavId}
      onSelectNav={handleSelectNav}
      isDeveloperMode={isDeveloperMode}
      onToggleDeveloperMode={() => setIsDeveloperMode((prev) => !prev)}
    >
      {agentMode === 'student' ? (
        <ClientAgentView />
      ) : activeNavId === 'core-architecture' ? (
        <CoreArchitectureView isDeveloperMode={isDeveloperMode} />
      ) : activeModule ? (
        <ModuleErrorBoundary
          moduleId={activeModule.manifest.id}
          moduleName={activeModule.manifest.name}
          onRecover={() =>
            moduleRegistry.setStatus(activeModule.manifest.id, 'ready')
          }
          onRollbackLatest={() => {
            const snaps = backupManager.getSnapshots(activeModule.manifest.id);
            if (snaps[0]) {
              moduleRegistry.rollbackModule(
                activeModule.manifest.id,
                snaps[0].snapshotId
              );
            } else {
              moduleRegistry.setStatus(activeModule.manifest.id, 'ready');
            }
          }}
        >
          <ModuleShellBar
            moduleId={activeModule.manifest.id}
            isDeveloperMode={isDeveloperMode}
          >
            {renderModuleViewByEntry(activeModule.manifest.entry)}
          </ModuleShellBar>
        </ModuleErrorBoundary>
      ) : null}

      {debugConsoleEnabled && (
        <LanDebugConsole
          onClose={() => {
            setTempDebugOverride(false);
            if (settings.debugConsoleEnabled) {
              updateSettings({ debugConsoleEnabled: false });
            }
          }}
        />
      )}
    </WorkspaceShell>
  );
}

export default function App() {
  return (
    <UiThemeProvider>
      <DclabAppContent />
    </UiThemeProvider>
  );
}
