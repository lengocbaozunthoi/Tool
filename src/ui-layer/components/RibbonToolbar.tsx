import React, { useEffect, useState } from 'react';
import {
  AppWindow,
  Award,
  BookOpen,
  Bot,
  Building2,
  Cast,
  ClipboardList,
  DownloadCloud,
  Eraser,
  EyeOff,
  FileText,
  FolderInput,
  FolderOutput,
  Globe,
  GlobeLock,
  GraduationCap,
  HelpCircle,
  Info,
  LayoutGrid,
  Lock,
  MonitorPlay,
  Network,
  PhoneCall,
  Power,
  PowerOff,
  RefreshCw,
  RotateCw,
  Settings,
  Unlock,
  Users,
  Volume2,
  VolumeX,
  Wrench,
} from 'lucide-react';
import { eventBus } from '../../core/event-bus/EventBus';
import { classMonitorController } from '../../class-management/logic/class-monitor/class-monitor.service';
import {
  browserLanBridgeClient,
  LAN_SESSIONS_SYNCED_EVENT,
} from '../../network-connector/lan-bridge/browserLanBridgeClient';
import { resolveEffectiveSessionId } from '../../network-connector/lan-bridge/protocol';
import { useUiTheme } from '../themes/ThemeContext';
import { uiBridge, useSharedUiBridge } from '../ui-bridge/UiBridgeProvider';

interface RibbonToolbarProps {
  agentMode: 'teacher' | 'student';
  activeNavId: string;
  onSelectNav: (id: string) => void;
  onOpenRoomSettings: () => void;
  onOpenWorkbench: () => void;
  onOpenQuickLaunchModal: () => void;
  onOpenGuideModal: () => void;
  onOpenAboutModal: () => void;
}

type ButtonTone = 'default' | 'primary' | 'amber' | 'emerald' | 'danger' | 'indigo';

interface LargeBtnProps {
  icon: React.ComponentType<{ className?: string }>;
  label: string;
  compactLabel?: string;
  tooltip?: string;
  active?: boolean;
  tone?: ButtonTone;
  badgeCount?: number;
  onClick: () => void;
}

interface StackedBtnProps {
  icon: React.ComponentType<{ className?: string }>;
  label: string;
  compactLabel?: string;
  tooltip?: string;
  active?: boolean;
  tone?: ButtonTone;
  badgeCount?: number;
  onClick: () => void;
}

function getToneIconClass(tone: ButtonTone, primaryClass: string): string {
  switch (tone) {
    case 'primary':
      return primaryClass;
    case 'amber':
      return 'text-amber-600 dark:text-amber-400';
    case 'emerald':
      return 'text-emerald-600 dark:text-emerald-400';
    case 'danger':
      return 'text-red-600 dark:text-red-400';
    case 'indigo':
      return 'text-indigo-600 dark:text-indigo-400';
    default:
      return 'text-slate-700 dark:text-slate-200';
  }
}

const RibbonLargeButton: React.FC<LargeBtnProps> = ({
  icon: Icon,
  label,
  compactLabel,
  tooltip,
  active,
  tone = 'default',
  badgeCount,
  onClick,
}) => {
  const { accentStyle, settings } = useUiTheme();
  const iconToneClass = getToneIconClass(tone, accentStyle.ribbonIconColor);
  const labelMode = settings.ribbonLabelMode;
  const shownLabel =
    labelMode === 'compact' && compactLabel ? compactLabel : label;

  return (
    <button
      type="button"
      title={tooltip ?? label}
      onClick={onClick}
      className={`ribbon-large-btn group relative flex flex-col items-center justify-start rounded-md transition-colors shrink-0 border h-full ${
        active
          ? `${accentStyle.activeNavBg} ${accentStyle.activeNavText} border-blue-300 dark:border-blue-800`
          : 'border-transparent hover:bg-slate-100 dark:hover:bg-slate-800/80 hover:border-slate-200 dark:hover:border-slate-700 text-slate-700 dark:text-slate-200'
      }`}
    >
      <div className="relative flex items-center justify-center shrink-0">
        <Icon className={`ribbon-large-icon ${iconToneClass}`} />
        {typeof badgeCount === 'number' && badgeCount > 0 && (
          <span className="absolute -top-1 -right-2 text-[10px] font-bold font-mono text-red-600 dark:text-red-400 tabular-nums">
            {badgeCount}
          </span>
        )}
      </div>
      {labelMode !== 'icon_only' && (
        <span className="ribbon-large-label mt-1 w-full font-medium text-center tracking-[-0.01em]">
          {shownLabel}
        </span>
      )}
    </button>
  );
};

const RibbonStackedButton: React.FC<StackedBtnProps> = ({
  icon: Icon,
  label,
  compactLabel,
  tooltip,
  active,
  tone = 'default',
  badgeCount,
  onClick,
}) => {
  const { accentStyle, settings, effectiveResolution } = useUiTheme();
  const iconToneClass = getToneIconClass(tone, accentStyle.ribbonIconColor);
  const hideText =
    settings.ribbonLabelMode === 'icon_only' ||
    effectiveResolution.secondaryIconOnly;
  const shownLabel =
    settings.ribbonLabelMode === 'compact' && compactLabel
      ? compactLabel
      : label;

  return (
    <button
      type="button"
      title={tooltip ?? label}
      onClick={onClick}
      className={`ribbon-stacked-btn relative flex items-center gap-1 rounded px-1.5 text-[11px] leading-[1.2] font-medium transition-colors whitespace-nowrap shrink-0 border ${
        active
          ? `${accentStyle.activeNavBg} ${accentStyle.activeNavText} border-blue-300 dark:border-blue-800`
          : 'border-transparent hover:bg-slate-100 dark:hover:bg-slate-800/80 hover:border-slate-200 dark:hover:border-slate-700 text-slate-700 dark:text-slate-200'
      }`}
    >
      <Icon className={`h-[14px] w-[14px] shrink-0 ${iconToneClass}`} />
      {!hideText && <span>{shownLabel}</span>}
      {typeof badgeCount === 'number' && badgeCount > 0 && (
        <span className="ml-0.5 font-mono text-[10px] font-bold text-red-600 dark:text-red-400 tabular-nums">
          {badgeCount}
        </span>
      )}
    </button>
  );
};

const StackedPair: React.FC<{ children: React.ReactNode }> = ({ children }) => (
  <div className="flex flex-col justify-center gap-[3px] shrink-0">
    {children}
  </div>
);

export const RibbonToolbar: React.FC<RibbonToolbarProps> = ({
  agentMode,
  activeNavId,
  onSelectNav,
  onOpenRoomSettings,
  onOpenWorkbench,
  onOpenQuickLaunchModal,
  onOpenGuideModal,
  onOpenAboutModal,
}) => {
  const {
    campuses,
    selectedCampusId,
    setSelectedCampusId,
    campusClasses,
    activeClassStudentCount,
    campusMachines,
    effectiveTargetIds,
    activeCampus,
    activeClass,
    pendingHelpCount,
    notifyAction,
  } = useSharedUiBridge();

  const [, setSyncTick] = useState(0);

  // Lắng nghe EventBus, trạng thái ACK khóa/mở và phiên LAN để cập nhật nút ngay lập tức
  useEffect(() => {
    const unsubDisplay = eventBus.on('ribbon-toolbar', 'UI_DISPLAY_CONFIG_UPDATED', () => {
      setSyncTick((t) => t + 1);
    });
    const unsubSessions = eventBus.on('ribbon-toolbar', LAN_SESSIONS_SYNCED_EVENT, () => {
      setSyncTick((t) => t + 1);
    });
    const unsubLock = classMonitorController.subscribeLockSync(() => {
      setSyncTick((t) => t + 1);
    });
    return () => {
      unsubDisplay();
      unsubSessions();
      unsubLock();
    };
  }, []);

  const targetMachines = campusMachines.filter((m) =>
    effectiveTargetIds.includes(m.id)
  );
  const lanSessions = browserLanBridgeClient.getSessions();
  const resolvedTargets = targetMachines.map((m) => {
    const idLower = m.id.trim().toLowerCase();
    const codeLower = m.code.trim().toLowerCase();
    const session =
      lanSessions.find((s) => s.clientId === m.id) ??
      lanSessions.find((s) => s.clientId.toLowerCase() === idLower) ??
      lanSessions.find(
        (s) =>
          (codeLower && s.clientId.toLowerCase() === codeLower) ||
          (codeLower && s.machineName.toLowerCase() === codeLower) ||
          s.machineName.toLowerCase() === idLower
      );
    const clientId = session?.clientId?.trim() || m.id.trim();
    const isOnline = session ? session.status === 'online' : m.powerState === 'online';
    return { machineId: m.id, clientId, isOnline, session };
  });
  const targetClientIds = resolvedTargets.map((t) => t.clientId);
  const onlineTargetClientIds = resolvedTargets
    .filter((t) => t.isOnline)
    .map((t) => t.clientId);
  const lockSummary = classMonitorController.getLockSyncSummary(
    targetClientIds,
    onlineTargetClientIds
  );

  const allBlanked =
    targetMachines.length > 0 &&
    targetMachines.every((m) => m.controlState === 'screen_blanked');
  const allNetBlocked =
    targetMachines.length > 0 &&
    targetMachines.every((m) => m.internetBlocked);
  const allMuted =
    targetMachines.length > 0 && targetMachines.every((m) => m.muted);

  const isTeacher = agentMode === 'teacher';

  return (
    <section
      aria-label="Thanh công cụ Ribbon"
      className="ribbon-bar-adaptive bg-slate-50/95 dark:bg-slate-900/95 border-b border-slate-200 dark:border-slate-800 px-2 overflow-x-auto overflow-y-visible shrink-0"
    >
      <div className="flex items-stretch min-w-max divide-x divide-slate-200 dark:divide-slate-800">
        {/* Nhóm 1: Quản lý & Lớp học */}
        <div className="ribbon-group-box flex flex-col justify-between">
          <div className="flex items-stretch gap-[3px] flex-1 min-h-0">
            {/* Cụm chọn ngữ cảnh 2 dòng: Phân hiệu (trên) & Lớp đang học (dưới) */}
            <div className="flex flex-col justify-center gap-[3px] shrink-0 w-[148px] min-[1367px]:w-[172px] pr-1 mr-0.5 border-r border-slate-200/80 dark:border-slate-800/80">
              <div className="ribbon-stacked-btn flex items-center gap-1 rounded border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 px-1.5 min-h-[var(--ribbon-stacked-h,28px)]">
                <Building2 className="h-[13px] w-[13px] text-blue-600 dark:text-blue-400 shrink-0" />
                <select
                  aria-label="Chọn phân hiệu trên Ribbon"
                  title={activeCampus ? `Phân hiệu: ${activeCampus.name}` : 'Chọn phân hiệu'}
                  value={selectedCampusId || activeCampus?.id || ''}
                  onChange={(e) => {
                    const nextId = e.target.value;
                    const nextCampus = campuses.find((c) => c.id === nextId);
                    setSelectedCampusId(nextId);
                    notifyAction(`Đã chuyển sang phân hiệu: ${nextCampus?.name ?? nextId}`);
                  }}
                  className="w-full min-w-0 bg-transparent text-[11px] font-medium text-slate-800 dark:text-slate-100 outline-none truncate cursor-pointer"
                >
                  {campuses.map((c) => (
                    <option
                      key={c.id}
                      value={c.id}
                      className="bg-white dark:bg-slate-800 text-slate-800 dark:text-slate-100"
                    >
                      {c.name}
                    </option>
                  ))}
                </select>
              </div>

              <div className="ribbon-stacked-btn flex items-center gap-1 rounded border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 px-1.5 min-h-[var(--ribbon-stacked-h,28px)]">
                <GraduationCap className="h-[13px] w-[13px] text-emerald-600 dark:text-emerald-400 shrink-0" />
                <select
                  aria-label="Chọn lớp đang học trên Ribbon"
                  title={
                    activeClass
                      ? `Lớp ${activeClass.name} (${activeClassStudentCount} HS)`
                      : 'Chưa có lớp trong phân hiệu'
                  }
                  value={activeClass?.id ?? ''}
                  onChange={(e) => {
                    const nextClassId = e.target.value;
                    if (!nextClassId) return;
                    const nextCls = campusClasses.find((cl) => cl.id === nextClassId);
                    uiBridge.setActiveClass(nextClassId);
                    notifyAction(`Đã chọn Lớp ${nextCls?.name ?? nextClassId}`);
                  }}
                  disabled={campusClasses.length === 0}
                  className="w-full min-w-0 bg-transparent text-[11px] font-semibold text-slate-900 dark:text-slate-100 outline-none truncate cursor-pointer disabled:opacity-60"
                >
                  {campusClasses.length === 0 ? (
                    <option
                      value=""
                      className="bg-white dark:bg-slate-800 text-slate-500"
                    >
                      -- Chưa có lớp --
                    </option>
                  ) : (
                    campusClasses.map((cl) => (
                      <option
                        key={cl.id}
                        value={cl.id}
                        className="bg-white dark:bg-slate-800 text-slate-800 dark:text-slate-100"
                      >
                        Lớp {cl.name}
                      </option>
                    ))
                  )}
                </select>
              </div>
            </div>

            <RibbonLargeButton
              icon={LayoutGrid}
              label="Sơ đồ phòng máy"
              compactLabel="Sơ đồ máy"
              tone="primary"
              active={isTeacher && activeNavId === 'classroom-seating'}
              onClick={() => onSelectNav('classroom-seating')}
            />
            <RibbonLargeButton
              icon={Users}
              label="Quản lí lớp"
              compactLabel="Quản lí lớp"
              tone="primary"
              active={isTeacher && activeNavId === 'lab-monitor-control'}
              onClick={() => onSelectNav('lab-monitor-control')}
            />
            <RibbonLargeButton
              icon={Cast}
              label="Trình chiếu"
              tone="indigo"
              active={isTeacher && activeNavId === 'screen-broadcast'}
              onClick={() => onSelectNav('screen-broadcast')}
            />

            {/* Các nút phụ xếp chồng 2 hàng nhỏ (26px/nút) */}
            <StackedPair>
              <RibbonStackedButton
                icon={EyeOff}
                label={allBlanked ? 'Hiện màn' : 'Che màn'}
                tooltip="Che / Hiện màn hình máy con"
                tone={allBlanked ? 'emerald' : 'default'}
                active={allBlanked}
                onClick={() => {
                  if (effectiveTargetIds.length === 0) {
                    notifyAction('Chưa có máy con kết nối LAN để thực hiện lệnh Che màn.');
                    return;
                  }
                  const next = allBlanked ? 'normal' : 'screen_blanked';
                  uiBridge.controlMachines(effectiveTargetIds, next);
                  notifyAction(
                    next === 'screen_blanked'
                      ? `Đã che màn hình ${effectiveTargetIds.length} máy`
                      : `Đã bỏ che màn hình ${effectiveTargetIds.length} máy`
                  );
                }}
              />
              <RibbonStackedButton
                icon={lockSummary.isLockedMode ? Unlock : Lock}
                label={
                  lockSummary.isLockedMode
                    ? lockSummary.confirmedLockedCount > 0 || lockSummary.errorCount > 0
                      ? `Mở máy (${lockSummary.confirmedLockedCount}${
                          lockSummary.errorCount > 0 ? `/${lockSummary.errorCount}!` : ''
                        })`
                      : 'Mở máy'
                    : lockSummary.errorCount > 0
                    ? `Khóa máy (${lockSummary.errorCount}!)`
                    : 'Khóa máy'
                }
                compactLabel={lockSummary.isLockedMode ? 'Mở máy' : 'Khóa máy'}
                tooltip={lockSummary.isLockedMode ? 'Mở máy' : 'Khóa máy'}
                tone={lockSummary.isLockedMode ? 'emerald' : 'amber'}
                active={lockSummary.isLockedMode}
                onClick={() => {
                  const monitorCtx = classMonitorController.getState().context;
                  const activeLanCtx = browserLanBridgeClient.getActiveContext();
                  const firstSession = resolvedTargets.find((t) => t.session)?.session;
                  const requestId = `cmd_${Date.now().toString(36)}_${Math.random()
                    .toString(36)
                    .slice(2, 6)}`;
                  const sessionMeta = {
                    requestId,
                    correlationId: requestId,
                    campusId:
                      activeCampus?.id ||
                      activeLanCtx.campusId ||
                      firstSession?.campusId ||
                      monitorCtx.campusId,
                    classId:
                      activeClass?.id ||
                      activeLanCtx.classId ||
                      firstSession?.classId ||
                      monitorCtx.classId,
                    sessionId:
                      resolveEffectiveSessionId(
                        firstSession?.sessionId,
                        activeLanCtx.sessionId,
                        monitorCtx.sessionId
                      ) || 'default',
                  };
                  if (lockSummary.isLockedMode) {
                    const unlockTargets = Array.from(
                      new Set([...lockSummary.lockedClientIds, ...targetClientIds])
                    );
                    if (unlockTargets.length === 0) {
                      notifyAction('Chưa có máy con kết nối LAN để mở khóa.');
                      return;
                    }
                    classMonitorController.dispatchMonitorCommand(
                      'unlock_machine',
                      unlockTargets,
                      {
                        ...sessionMeta,
                        action: 'set_control',
                        controlState: 'normal',
                      }
                    );
                    notifyAction(
                      `Đã gửi lệnh Mở máy (set_control: normal) tới ${unlockTargets.length} máy — đang chờ ACK`
                    );
                  } else {
                    if (targetClientIds.length === 0) {
                      notifyAction('Chưa có máy con kết nối LAN để khóa máy (máy mẫu ngoại tuyến đã được tách riêng).');
                      return;
                    }
                    classMonitorController.dispatchMonitorCommand(
                      'lock_machine',
                      targetClientIds,
                      {
                        ...sessionMeta,
                        action: 'set_control',
                        controlState: 'locked',
                      }
                    );
                    notifyAction(
                      `Đã gửi lệnh Khóa máy (set_control: locked) tới ${targetClientIds.length} máy — đang chờ ACK`
                    );
                  }
                }}
              />
            </StackedPair>

            <StackedPair>
              <RibbonStackedButton
                icon={allNetBlocked ? Globe : GlobeLock}
                label={allNetBlocked ? 'Mở Net' : 'Chặn Net'}
                tooltip={allNetBlocked ? 'Mở Internet' : 'Chặn Internet'}
                tone={allNetBlocked ? 'emerald' : 'danger'}
                active={allNetBlocked}
                onClick={() => {
                  if (effectiveTargetIds.length === 0) {
                    notifyAction('Chưa có máy con kết nối LAN để cấu hình Internet.');
                    return;
                  }
                  const next = !allNetBlocked;
                  uiBridge.toggleInternet(effectiveTargetIds, next);
                  notifyAction(
                    next
                      ? `Đã chặn Internet trên ${effectiveTargetIds.length} máy`
                      : `Đã mở lại Internet trên ${effectiveTargetIds.length} máy`
                  );
                }}
              />
              <RibbonStackedButton
                icon={allMuted ? Volume2 : VolumeX}
                label={allMuted ? 'Bật tiếng' : 'Tắt tiếng'}
                tooltip={allMuted ? 'Bật tiếng máy con' : 'Tắt tiếng máy con'}
                tone={allMuted ? 'emerald' : 'default'}
                active={allMuted}
                onClick={() => {
                  if (effectiveTargetIds.length === 0) {
                    notifyAction('Chưa có máy con kết nối LAN để điều chỉnh âm thanh.');
                    return;
                  }
                  const next = !allMuted;
                  uiBridge.toggleMute(effectiveTargetIds, next);
                  notifyAction(
                    next
                      ? `Đã tắt tiếng ${effectiveTargetIds.length} máy`
                      : `Đã bật tiếng ${effectiveTargetIds.length} máy`
                  );
                }}
              />
            </StackedPair>

            <StackedPair>
              <RibbonStackedButton
                icon={AppWindow}
                label="Mở nhanh"
                tooltip="Mở nhanh ứng dụng trên máy con"
                tone="primary"
                onClick={onOpenQuickLaunchModal}
              />
              <RibbonStackedButton
                icon={Eraser}
                label="Dọn app"
                tooltip="Dọn dẹp ứng dụng học sinh đang mở"
                tone="default"
                onClick={() => {
                  if (effectiveTargetIds.length === 0) {
                    notifyAction('Chưa có máy con kết nối LAN để dọn ứng dụng.');
                    return;
                  }
                  uiBridge.cleanupStudentApps(effectiveTargetIds);
                  notifyAction(
                    `Đã gửi lệnh dọn dẹp cửa sổ học sinh trên ${effectiveTargetIds.length} máy`
                  );
                }}
              />
            </StackedPair>

            <StackedPair>
              <RibbonStackedButton
                icon={RefreshCw}
                label="Làm mới"
                tooltip="Làm mới trạng thái toàn bộ máy trạm"
                tone="emerald"
                onClick={() => {
                  uiBridge.refreshLabGrid();
                  notifyAction('Đã làm mới toàn bộ trạng thái máy trạm');
                }}
              />
              <RibbonStackedButton
                icon={PhoneCall}
                label="Hỗ trợ"
                tooltip="Điện thoại / Hỗ trợ trực tiếp"
                tone="indigo"
                badgeCount={pendingHelpCount}
                onClick={() => onSelectNav('lab-monitor-control')}
              />
            </StackedPair>
          </div>
          <div className="ribbon-group-title text-center font-medium text-slate-400 dark:text-slate-500">
            Quản lý &amp; Lớp học
          </div>
        </div>

        {/* Nhóm 2: Học tập */}
        <div className="ribbon-group-box flex flex-col justify-between">
          <div className="flex items-stretch gap-[3px] flex-1 min-h-0">
            <RibbonLargeButton
              icon={FileText}
              label="Danh sách & Sổ điểm"
              compactLabel="Sổ điểm"
              tone="primary"
              active={isTeacher && activeNavId === 'gradebook-tt27'}
              onClick={() => onSelectNav('gradebook-tt27')}
            />
            <RibbonLargeButton
              icon={ClipboardList}
              label="Ngân hàng trắc nghiệm"
              compactLabel="Trắc nghiệm"
              tone="indigo"
              active={isTeacher && activeNavId === 'quiz-exam'}
              onClick={() => {
                uiBridge.jumpToQuizStep(1);
                onSelectNav('quiz-exam');
              }}
            />
            <RibbonLargeButton
              icon={MonitorPlay}
              label="Bài giảng tương tác"
              compactLabel="Bài giảng"
              tone="emerald"
              active={isTeacher && activeNavId === 'interactive-lesson'}
              onClick={() => onSelectNav('interactive-lesson')}
            />
            <StackedPair>
              <RibbonStackedButton
                icon={Wrench}
                label="Công cụ học"
                tooltip="Công cụ học tập & Trò chơi"
                tone="amber"
                active={isTeacher && activeNavId === 'activities-hub'}
                onClick={() => onSelectNav('activities-hub')}
              />
              <RibbonStackedButton
                icon={Award}
                label="Thi & chấm"
                tooltip="Thi và chấm điểm tự động"
                tone="primary"
                onClick={() => {
                  uiBridge.jumpToQuizStep(3);
                  onSelectNav('quiz-exam');
                }}
              />
            </StackedPair>
          </div>
          <div className="ribbon-group-title text-center font-medium text-slate-400 dark:text-slate-500">
            Học tập
          </div>
        </div>

        {/* Nhóm 3: Tập tin & Tương tác */}
        <div className="ribbon-group-box flex flex-col justify-between">
          <div className="flex items-stretch gap-[3px] flex-1 min-h-0">
            <RibbonLargeButton
              icon={FolderOutput}
              label="Truyền tệp"
              tone="primary"
              active={isTeacher && activeNavId === 'file-exchange'}
              onClick={() => onSelectNav('file-exchange')}
            />
            <RibbonLargeButton
              icon={FolderInput}
              label="Thu bài"
              tone="emerald"
              onClick={() => onSelectNav('file-exchange')}
            />
            <StackedPair>
              <RibbonStackedButton
                icon={Globe}
                label="Web & App"
                tooltip="Quản lý Web & Ứng dụng"
                tone="indigo"
                onClick={() => onSelectNav('lab-monitor-control')}
              />
              <RibbonStackedButton
                icon={HelpCircle}
                label="Trợ giúp"
                tooltip="Yêu cầu trợ giúp từ học sinh"
                tone="amber"
                badgeCount={pendingHelpCount}
                onClick={() => onSelectNav('lab-monitor-control')}
              />
            </StackedPair>
          </div>
          <div className="ribbon-group-title text-center font-medium text-slate-400 dark:text-slate-500">
            Tập tin &amp; Tương tác
          </div>
        </div>

        {/* Nhóm 4: Hệ thống */}
        <div className="ribbon-group-box flex flex-col justify-between">
          <div className="flex items-stretch gap-[3px] flex-1 min-h-0">
            <StackedPair>
              <RibbonStackedButton
                icon={Power}
                label="Bật máy"
                tooltip="Bật máy hàng loạt (Wake-on-LAN)"
                tone="emerald"
                onClick={() => {
                  if (effectiveTargetIds.length === 0) {
                    notifyAction('Chưa có máy trạm mục tiêu để gửi Wake-on-LAN.');
                    return;
                  }
                  uiBridge.powerMachines(effectiveTargetIds, 'wol');
                  notifyAction(
                    `Đã gửi gói Wake-on-LAN tới ${effectiveTargetIds.length} máy`
                  );
                }}
              />
              <RibbonStackedButton
                icon={PowerOff}
                label="Tắt máy"
                tooltip="Tắt máy trạm từ xa"
                tone="danger"
                onClick={() => {
                  if (effectiveTargetIds.length === 0) {
                    notifyAction('Chưa có máy con kết nối LAN để tắt máy.');
                    return;
                  }
                  uiBridge.powerMachines(effectiveTargetIds, 'shutdown');
                  notifyAction(`Đã tắt ${effectiveTargetIds.length} máy trạm`);
                }}
              />
            </StackedPair>

            <StackedPair>
              <RibbonStackedButton
                icon={RotateCw}
                label="Khởi động"
                tooltip="Khởi động lại máy trạm"
                tone="amber"
                onClick={() => {
                  if (effectiveTargetIds.length === 0) {
                    notifyAction('Chưa có máy con kết nối LAN để khởi động lại.');
                    return;
                  }
                  uiBridge.powerMachines(effectiveTargetIds, 'restart');
                  notifyAction(
                    `Đã khởi động lại ${effectiveTargetIds.length} máy trạm`
                  );
                }}
              />
              <RibbonStackedButton
                icon={DownloadCloud}
                label="Cập nhật"
                tooltip="Kiểm tra và cập nhật phiên bản"
                tone="primary"
                onClick={() => onSelectNav('tech-ai-updater')}
              />
            </StackedPair>

            <RibbonLargeButton
              icon={Bot}
              label="Kỹ thuật viên AI"
              compactLabel="KTV AI"
              tone="indigo"
              active={isTeacher && activeNavId === 'tech-ai-updater'}
              onClick={() => onSelectNav('tech-ai-updater')}
            />
            <RibbonLargeButton
              icon={Settings}
              label="Cài đặt"
              tone="default"
              onClick={onOpenRoomSettings}
            />
            <RibbonLargeButton
              icon={Network}
              label="Phòng mô phỏng"
              compactLabel="Mô phỏng"
              tone="indigo"
              onClick={onOpenWorkbench}
            />

            <StackedPair>
              <RibbonStackedButton
                icon={BookOpen}
                label="Hướng dẫn"
                tooltip="Hướng dẫn sử dụng phần mềm"
                tone="default"
                onClick={onOpenGuideModal}
              />
              <RibbonStackedButton
                icon={Info}
                label="Giới thiệu"
                tooltip="Thông tin phần mềm"
                tone="default"
                onClick={onOpenAboutModal}
              />
            </StackedPair>
          </div>
          <div className="ribbon-group-title text-center font-medium text-slate-400 dark:text-slate-500">
            Hệ thống
          </div>
        </div>
      </div>
    </section>
  );
};
