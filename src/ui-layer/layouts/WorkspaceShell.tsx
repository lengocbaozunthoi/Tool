import React, { useState } from 'react';
import { AppWindow, BookOpen, Cpu, Layers, Play } from 'lucide-react';
import { LabSimulationWorkbench } from '../../network-connector/ui/LabSimulationWorkbench';
import { ActionButton } from '../components/ActionButton';
import { ContextControlBar } from '../components/ContextControlBar';
import { ModalDialog } from '../components/ModalDialog';
import { RibbonToolbar } from '../components/RibbonToolbar';
import { StatusFooterBar } from '../components/StatusFooterBar';
import {
  SystemSettingsModal,
  SystemSettingsTab,
} from '../components/SystemSettingsModal';
import { WindowTitleMenuBar } from '../components/WindowTitleMenuBar';
import { WorkspaceBackdrop } from '../components/WorkspaceBackdrop';
import { useUiTheme } from '../themes/ThemeContext';
import {
  UiBridgeProvider,
  uiBridge,
  useSharedUiBridge,
} from '../ui-bridge/UiBridgeProvider';

interface WorkspaceShellProps {
  agentMode: 'teacher' | 'student';
  setAgentMode: (mode: 'teacher' | 'student') => void;
  activeNavId: string;
  onSelectNav: (id: string) => void;
  isDeveloperMode: boolean;
  onToggleDeveloperMode: () => void;
  children: React.ReactNode;
}

const PRESET_APPS = [
  'Scratch 3.0',
  'Python IDLE',
  'Visual Studio Code',
  'GeoGebra Classic',
  'Microsoft Word',
  'Google Chrome',
];

const WorkspaceShellInner: React.FC<WorkspaceShellProps> = ({
  agentMode,
  setAgentMode,
  activeNavId,
  onSelectNav,
  isDeveloperMode,
  onToggleDeveloperMode,
  children,
}) => {
  const { settings } = useUiTheme();
  const { effectiveTargetIds, notifyAction } = useSharedUiBridge();

  const [settingsOpen, setSettingsOpen] = useState(false);
  const [settingsTab, setSettingsTab] = useState<SystemSettingsTab>('room');
  const [workbenchOpen, setWorkbenchOpen] = useState(false);
  const [quickLaunchOpen, setQuickLaunchOpen] = useState(false);
  const [guideOpen, setGuideOpen] = useState(false);
  const [aboutOpen, setAboutOpen] = useState(false);
  const [customAppName, setCustomAppName] = useState('');

  const openSettings = (tab: SystemSettingsTab) => {
    setSettingsTab(tab);
    setSettingsOpen(true);
  };

  const handleLaunchApp = (appName: string) => {
    const trimmed = appName.trim();
    if (!trimmed) return;
    uiBridge.quickLaunchApp(effectiveTargetIds, trimmed);
    notifyAction(
      `Đã gửi lệnh mở "${trimmed}" tới ${effectiveTargetIds.length} máy trạm`
    );
    setCustomAppName('');
    setQuickLaunchOpen(false);
  };

  const scaleTextClass =
    settings.zoomPercent <= 85
      ? 'text-[13px]'
      : settings.zoomPercent >= 115
      ? 'text-[15px]'
      : 'text-sm';

  return (
    <div className="min-h-screen h-screen flex flex-col bg-slate-50 dark:bg-slate-950 text-slate-900 dark:text-slate-100 overflow-hidden transition-colors">
      {/* 1. Thanh tiêu đề & Menu bar */}
      <WindowTitleMenuBar
        agentMode={agentMode}
        setAgentMode={setAgentMode}
        onSelectNav={onSelectNav}
        isDeveloperMode={isDeveloperMode}
        onToggleDeveloperMode={onToggleDeveloperMode}
        onOpenThemeModal={() => openSettings('theme')}
        onOpenRoomSettings={() => openSettings('room')}
        onOpenWorkbench={() => setWorkbenchOpen(true)}
        onOpenGuideModal={() => setGuideOpen(true)}
        onOpenAboutModal={() => setAboutOpen(true)}
        onOpenQuickLaunchModal={() => setQuickLaunchOpen(true)}
      />

      {/* 2. Thanh công cụ Ribbon 4 nhóm */}
      <RibbonToolbar
        agentMode={agentMode}
        activeNavId={activeNavId}
        onSelectNav={onSelectNav}
        onOpenRoomSettings={() => openSettings('room')}
        onOpenWorkbench={() => setWorkbenchOpen(true)}
        onOpenQuickLaunchModal={() => setQuickLaunchOpen(true)}
        onOpenGuideModal={() => setGuideOpen(true)}
        onOpenAboutModal={() => setAboutOpen(true)}
      />

      {/* 3. Thanh bộ chọn ngữ cảnh & điều khiển nhanh */}
      <ContextControlBar activeNavId={activeNavId} onSelectNav={onSelectNav} />

      {/* 4. Vùng nội dung chính kèm nền Trống đồng & Bản đồ Việt Nam mờ */}
      <div className="relative flex-1 overflow-y-auto overflow-x-hidden">
        <WorkspaceBackdrop />
        <main
          className={`workspace-ui-scaled relative z-10 max-w-[1540px] w-full mx-auto p-3 sm:p-4 ${scaleTextClass}`}
        >
          {children}
        </main>
      </div>

      {/* 5. Thanh trạng thái dưới cùng */}
      <StatusFooterBar onOpenThemeModal={() => openSettings('theme')} />

      {/* Phòng kiểm thử mô phỏng trực quan (Máy chủ <-> Nhiều Máy con) */}
      <LabSimulationWorkbench
        open={workbenchOpen}
        onClose={() => setWorkbenchOpen(false)}
        onOpenRoomSettings={() => openSettings('room')}
      />

      {/* Modals hệ thống (Cài đặt phòng + Giao diện & Chủ đề) */}
      <SystemSettingsModal
        open={settingsOpen}
        initialTab={settingsTab}
        onClose={() => setSettingsOpen(false)}
        onOpenWorkbench={() => setWorkbenchOpen(true)}
      />

      <ModalDialog
        open={quickLaunchOpen}
        title="Mở nhanh ứng dụng trên máy trạm"
        onClose={() => setQuickLaunchOpen(false)}
      >
        <div className="space-y-4 text-xs">
          <div className="grid grid-cols-2 gap-2">
            {PRESET_APPS.map((app) => (
              <button
                key={app}
                type="button"
                onClick={() => handleLaunchApp(app)}
                className="flex items-center justify-between rounded-md border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 px-3 py-2 text-left font-medium text-slate-800 dark:text-slate-100 hover:border-blue-500 transition-colors"
              >
                <span className="flex items-center gap-2 truncate">
                  <AppWindow className="h-3.5 w-3.5 text-blue-600 dark:text-blue-400 shrink-0" />
                  <span className="truncate">{app}</span>
                </span>
                <Play className="h-3 w-3 text-slate-400 shrink-0" />
              </button>
            ))}
          </div>
          <form
            onSubmit={(e) => {
              e.preventDefault();
              handleLaunchApp(customAppName);
            }}
            className="flex gap-2 pt-2 border-t border-slate-100 dark:border-slate-800"
          >
            <input
              type="text"
              value={customAppName}
              onChange={(e) => setCustomAppName(e.target.value)}
              placeholder="Hoặc nhập tên tệp .exe / ứng dụng khác..."
              className="flex-1 rounded-md border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 px-3 py-1.5 text-xs"
            />
            <ActionButton type="submit" variant="primary">
              Khởi chạy
            </ActionButton>
          </form>
        </div>
      </ModalDialog>

      <ModalDialog
        open={guideOpen}
        title="Hướng dẫn vận hành phòng máy LapManager Modular"
        onClose={() => setGuideOpen(false)}
      >
        <div className="space-y-3 text-xs text-slate-600 dark:text-slate-300 leading-relaxed">
          <div className="flex items-start gap-2.5">
            <BookOpen className="h-4 w-4 text-blue-600 dark:text-blue-400 shrink-0 mt-0.5" />
            <div>
              <p className="font-semibold text-slate-900 dark:text-slate-100">
                1. Chọn Phân hiệu &amp; Lớp đang học
              </p>
              <p>
                Sử dụng thanh ngữ cảnh phía trên để chuyển Phân hiệu (hỗ trợ cô
                lập phòng máy) và chọn Lớp học đang diễn ra.
              </p>
            </div>
          </div>
          <div className="flex items-start gap-2.5">
            <Layers className="h-4 w-4 text-emerald-600 dark:text-emerald-400 shrink-0 mt-0.5" />
            <div>
              <p className="font-semibold text-slate-900 dark:text-slate-100">
                2. Điều khiển qua Ribbon 4 nhóm
              </p>
              <p>
                Chọn từng ô máy trạm hoặc chọn &ldquo;Tất cả máy&rdquo; ở mục Áp
                dụng cho, sau đó bấm Khóa máy, Che màn, Chặn Internet hoặc
                Trình chiếu ngay trên thanh Ribbon.
              </p>
            </div>
          </div>
          <div className="flex items-start gap-2.5">
            <Cpu className="h-4 w-4 text-indigo-600 dark:text-indigo-400 shrink-0 mt-0.5" />
            <div>
              <p className="font-semibold text-slate-900 dark:text-slate-100">
                3. Kiểm thử Máy chủ ↔ Máy con &amp; Rollback
              </p>
              <p>
                Chuyển nhanh sang &ldquo;Máy con (HS)&rdquo; ở thanh tiêu đề để
                xem phản hồi theo thời gian thực, hoặc vào Kỹ thuật viên AI để
                chụp snapshot và khôi phục phiên bản module.
              </p>
            </div>
          </div>
        </div>
      </ModalDialog>

      <ModalDialog
        open={aboutOpen}
        title={`Giới thiệu · ${settings.appTitle}`}
        onClose={() => setAboutOpen(false)}
      >
        <div className="space-y-3 text-xs text-slate-600 dark:text-slate-300">
          <div className="rounded-md border border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-800/60 p-3 space-y-1">
            <div className="text-sm font-bold text-slate-900 dark:text-slate-100">
              {settings.appTitle}
            </div>
            <div className="text-emerald-700 dark:text-emerald-400 font-medium">
              {settings.activationLabel}
            </div>
            <div>{settings.authorUnit}</div>
          </div>
          <p className="leading-relaxed">
            Hệ thống xây dựng theo kiến trúc Modular Plugin tách lớp rõ ràng:
            tầng <span className="font-mono">core/</span> (EventBus,
            ModuleRegistry, SQLite 9 bảng, Backup &amp; Rollback), tầng{' '}
            <span className="font-mono">domain-logic/</span> cho 9 module nghiệp
            vụ và tầng <span className="font-mono">ui-layer/</span> giao diện
            Ribbon độc lập.
          </p>
        </div>
      </ModalDialog>
    </div>
  );
};

export const WorkspaceShell: React.FC<WorkspaceShellProps> = (props) => {
  return (
    <UiBridgeProvider>
      <WorkspaceShellInner {...props} />
    </UiBridgeProvider>
  );
};
