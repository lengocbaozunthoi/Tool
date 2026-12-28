import React, { useEffect, useRef, useState } from 'react';
import {
  ChevronDown,
  LayoutGrid,
  Monitor,
  Network,
  Palette,
  Shield,
  Sparkles,
} from 'lucide-react';
import { useAuthSession } from '../../core/hooks/useCoreStore';
import { permissionAuth } from '../../core/permission-auth/PermissionAuth';
import { useServerNodeState } from '../../network-connector/logic/bridge';
import { useUiTheme } from '../themes/ThemeContext';
import { uiBridge, useSharedUiBridge } from '../ui-bridge/UiBridgeProvider';

interface MenuItemDef {
  label: string;
  shortcut?: string;
  dividerAfter?: boolean;
  onClick: () => void;
}

interface MenuGroupDef {
  id: string;
  label: string;
  items: MenuItemDef[];
}

interface WindowTitleMenuBarProps {
  agentMode: 'teacher' | 'student';
  setAgentMode: (mode: 'teacher' | 'student') => void;
  onSelectNav: (id: string) => void;
  isDeveloperMode: boolean;
  onToggleDeveloperMode: () => void;
  onOpenThemeModal: () => void;
  onOpenRoomSettings: () => void;
  onOpenWorkbench: () => void;
  onOpenGuideModal: () => void;
  onOpenAboutModal: () => void;
  onOpenQuickLaunchModal: () => void;
}

export const WindowTitleMenuBar: React.FC<WindowTitleMenuBarProps> = ({
  agentMode,
  setAgentMode,
  onSelectNav,
  isDeveloperMode,
  onToggleDeveloperMode,
  onOpenThemeModal,
  onOpenRoomSettings,
  onOpenWorkbench,
  onOpenGuideModal,
  onOpenAboutModal,
  onOpenQuickLaunchModal,
}) => {
  const auth = useAuthSession();
  const serverNode = useServerNodeState();
  const { settings, setMode, setDensity, updateSettings, accentStyle } = useUiTheme();
  const {
    effectiveTargetIds,
    campusMachines,
    setTargetScope,
    setSelectedMachineIds,
    notifyAction,
  } = useSharedUiBridge();

  const [openMenuId, setOpenMenuId] = useState<string | null>(null);
  const menuContainerRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    const handlePointerDown = (e: MouseEvent) => {
      if (
        menuContainerRef.current &&
        !menuContainerRef.current.contains(e.target as Node)
      ) {
        setOpenMenuId(null);
      }
    };
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setOpenMenuId(null);
    };
    document.addEventListener('mousedown', handlePointerDown);
    document.addEventListener('keydown', handleKeyDown);
    return () => {
      document.removeEventListener('mousedown', handlePointerDown);
      document.removeEventListener('keydown', handleKeyDown);
    };
  }, []);

  const menus: MenuGroupDef[] = [
    {
      id: 'classroom',
      label: 'Phòng học',
      items: [
        {
          label: 'Sơ đồ phòng máy & Xếp chỗ',
          onClick: () => onSelectNav('classroom-seating'),
        },
        {
          label: 'Giám sát & Quản lí lớp học',
          dividerAfter: true,
          onClick: () => onSelectNav('lab-monitor-control'),
        },
        {
          label: 'Cài đặt phòng & Kết nối mạng (network-connector)',
          onClick: onOpenRoomSettings,
        },
        {
          label: 'Phòng kiểm thử mô phỏng trực quan (Máy chủ ↔ Máy con)',
          dividerAfter: true,
          onClick: onOpenWorkbench,
        },
        {
          label: 'Bật nguồn máy trạm (Wake-on-LAN)',
          onClick: () => {
            uiBridge.powerMachines(effectiveTargetIds, 'wol');
            notifyAction(`Đã gửi lệnh bật nguồn tới ${effectiveTargetIds.length} máy`);
          },
        },
        {
          label: 'Khởi động lại máy trạm',
          onClick: () => {
            uiBridge.powerMachines(effectiveTargetIds, 'restart');
            notifyAction(`Đã gửi lệnh khởi động lại tới ${effectiveTargetIds.length} máy`);
          },
        },
        {
          label: 'Tắt máy trạm',
          onClick: () => {
            uiBridge.powerMachines(effectiveTargetIds, 'shutdown');
            notifyAction(`Đã gửi lệnh tắt nguồn tới ${effectiveTargetIds.length} máy`);
          },
        },
      ],
    },
    {
      id: 'student',
      label: 'Học sinh',
      items: [
        {
          label: 'Danh sách học sinh & Sổ điểm TT27',
          onClick: () => onSelectNav('gradebook-tt27'),
        },
        {
          label: 'Xếp chỗ ngồi học sinh theo máy',
          dividerAfter: true,
          onClick: () => onSelectNav('classroom-seating'),
        },
        {
          label: 'Xem màn hình Máy con (Client Agent)',
          onClick: () => setAgentMode('student'),
        },
        {
          label: 'Xem yêu cầu trợ giúp từ học sinh',
          onClick: () => onSelectNav('lab-monitor-control'),
        },
      ],
    },
    {
      id: 'group',
      label: 'Nhóm',
      items: [
        {
          label: 'Áp dụng cho tất cả máy trong phân hiệu',
          onClick: () => {
            setTargetScope('all');
            notifyAction('Phạm vi điều khiển: Tất cả máy trong phân hiệu');
          },
        },
        {
          label: 'Áp dụng cho máy đang chọn',
          dividerAfter: true,
          onClick: () => {
            setTargetScope('selected');
            notifyAction('Phạm vi điều khiển: Chỉ máy đang chọn');
          },
        },
        {
          label: 'Chọn tất cả máy đang trực tuyến',
          onClick: () => {
            const onlineIds = campusMachines
              .filter((m) => m.powerState === 'online')
              .map((m) => m.id);
            setSelectedMachineIds(onlineIds);
            setTargetScope('selected');
            notifyAction(`Đã chọn ${onlineIds.length} máy trực tuyến`);
          },
        },
        {
          label: 'Bỏ chọn tất cả máy',
          onClick: () => {
            setSelectedMachineIds([]);
            setTargetScope('all');
          },
        },
      ],
    },
    {
      id: 'view',
      label: 'Xem',
      items: [
        {
          label: 'Làm mới lưới màn hình máy trạm',
          shortcut: 'F5',
          dividerAfter: true,
          onClick: () => {
            uiBridge.refreshLabGrid();
            notifyAction('Đã làm mới trạng thái & ảnh thu nhỏ máy trạm');
          },
        },
        {
          label: settings.mode === 'dark' ? 'Chuyển sang Giao diện Sáng' : 'Chuyển sang Giao diện Tối',
          onClick: () => setMode(settings.mode === 'dark' ? 'light' : 'dark'),
        },
        {
          label:
            settings.backdropStyle === 'dongson_map'
              ? 'Ẩn nền Trống đồng & Bản đồ VN'
              : 'Hiện nền Trống đồng & Bản đồ VN',
          dividerAfter: true,
          onClick: () =>
            updateSettings({
              backdropStyle:
                settings.backdropStyle === 'dongson_map' ? 'none' : 'dongson_map',
            }),
        },
        {
          label: 'Tùy chỉnh giao diện & Chủ đề (Theme)',
          dividerAfter: true,
          onClick: onOpenThemeModal,
        },
        {
          label: isDeveloperMode
            ? '✓ Chế độ kỹ thuật (Thông tin & Mô phỏng lỗi)'
            : 'Chế độ kỹ thuật (Thông tin & Mô phỏng lỗi)',
          shortcut: isDeveloperMode ? 'BẬT' : 'TẮT',
          onClick: () => {
            const next = !isDeveloperMode;
            onToggleDeveloperMode();
            notifyAction(
              next
                ? 'Đã bật chế độ kỹ thuật: hiển thị thẻ thông tin & nút Mô phỏng lỗi'
                : 'Đã tắt chế độ kỹ thuật: đã ẩn & khóa nút Mô phỏng lỗi'
            );
          },
        },
      ],
    },
    {
      id: 'monitor',
      label: 'Giám sát',
      items: [
        {
          label: 'Mở bảng Giám sát & Điều khiển',
          dividerAfter: true,
          onClick: () => onSelectNav('lab-monitor-control'),
        },
        {
          label: 'Khóa máy & Khóa phím chuột',
          onClick: () => {
            uiBridge.controlMachines(effectiveTargetIds, 'locked');
            notifyAction(`Đã khóa ${effectiveTargetIds.length} máy trạm`);
          },
        },
        {
          label: 'Che màn hình học sinh',
          onClick: () => {
            uiBridge.controlMachines(effectiveTargetIds, 'screen_blanked');
            notifyAction(`Đã che màn hình ${effectiveTargetIds.length} máy trạm`);
          },
        },
        {
          label: 'Mở khóa máy trạm',
          dividerAfter: true,
          onClick: () => {
            uiBridge.controlMachines(effectiveTargetIds, 'normal');
            notifyAction(`Đã mở khóa ${effectiveTargetIds.length} máy trạm`);
          },
        },
        {
          label: 'Chặn Internet',
          onClick: () => {
            uiBridge.toggleInternet(effectiveTargetIds, true);
            notifyAction(`Đã chặn Internet trên ${effectiveTargetIds.length} máy`);
          },
        },
        {
          label: 'Mở Internet',
          onClick: () => {
            uiBridge.toggleInternet(effectiveTargetIds, false);
            notifyAction(`Đã mở lại Internet trên ${effectiveTargetIds.length} máy`);
          },
        },
        {
          label: 'Tắt tiếng loa máy trạm',
          onClick: () => {
            uiBridge.toggleMute(effectiveTargetIds, true);
            notifyAction(`Đã tắt tiếng ${effectiveTargetIds.length} máy`);
          },
        },
      ],
    },
    {
      id: 'layout',
      label: 'Bố cục',
      items: [
        {
          label: 'Sơ đồ dãy bàn phòng máy',
          onClick: () => onSelectNav('classroom-seating'),
        },
        {
          label: 'Lưới màn hình máy trạm',
          dividerAfter: true,
          onClick: () => onSelectNav('lab-monitor-control'),
        },
        {
          label: settings.density === 'compact' ? 'Mật độ hiển thị Chi tiết' : 'Mật độ hiển thị Gọn',
          onClick: () =>
            setDensity(settings.density === 'compact' ? 'detailed' : 'compact'),
        },
        {
          label: settings.enlargeGridCards ? 'Thu nhỏ ô máy trạm về chuẩn' : 'Phóng to ô máy trạm',
          onClick: () =>
            updateSettings({ enlargeGridCards: !settings.enlargeGridCards }),
        },
      ],
    },
    {
      id: 'teaching',
      label: 'Giảng dạy',
      items: [
        {
          label: 'Trình chiếu màn hình giáo viên',
          onClick: () => onSelectNav('screen-broadcast'),
        },
        {
          label: 'Bài giảng tương tác',
          onClick: () => onSelectNav('interactive-lesson'),
        },
        {
          label: 'Công cụ học tập & Trò chơi',
          dividerAfter: true,
          onClick: () => onSelectNav('activities-hub'),
        },
        {
          label: 'Mở nhanh ứng dụng trên máy con',
          onClick: onOpenQuickLaunchModal,
        },
        {
          label: 'Truyền tệp & Thu bài học sinh',
          onClick: () => onSelectNav('file-exchange'),
        },
      ],
    },
    {
      id: 'quiz',
      label: 'Trắc nghiệm',
      items: [
        {
          label: 'Ngân hàng câu hỏi trắc nghiệm',
          onClick: () => {
            uiBridge.jumpToQuizStep(1);
            onSelectNav('quiz-exam');
          },
        },
        {
          label: 'Cấu hình đề thi & Phát đề LAN',
          onClick: () => {
            uiBridge.jumpToQuizStep(2);
            onSelectNav('quiz-exam');
          },
        },
        {
          label: 'Thi và chấm điểm tự động',
          onClick: () => {
            uiBridge.jumpToQuizStep(3);
            onSelectNav('quiz-exam');
          },
        },
        {
          label: 'Sổ điểm Thông tư 27',
          onClick: () => onSelectNav('gradebook-tt27'),
        },
      ],
    },
    {
      id: 'help',
      label: 'Trợ giúp',
      items: [
        {
          label: 'Kỹ thuật viên AI & Cập nhật / Rollback',
          onClick: () => onSelectNav('tech-ai-updater'),
        },
        {
          label: 'Kiến trúc tách lớp UI/Logic & SQLite',
          dividerAfter: true,
          onClick: () => onSelectNav('core-architecture'),
        },
        {
          label: 'Hướng dẫn vận hành phòng máy',
          onClick: onOpenGuideModal,
        },
        {
          label: 'Giới thiệu phần mềm',
          onClick: onOpenAboutModal,
        },
      ],
    },
  ];

  return (
    <header className="bg-white dark:bg-slate-900 border-b border-slate-200 dark:border-slate-800 select-none shrink-0 z-30">
      {/* Row 1: Window Title Bar */}
      <div className="h-9 px-3 sm:px-4 border-b border-slate-100 dark:border-slate-800/80 flex items-center justify-between gap-3 bg-slate-50/80 dark:bg-slate-950/60">
        <div className="flex items-center gap-2 min-w-0">
          <span
            className={`inline-flex h-5 w-5 items-center justify-center rounded ${accentStyle.primaryBg} text-white shrink-0`}
          >
            <Sparkles className="h-3 w-3" />
          </span>
          <span className="font-display text-xs sm:text-sm font-bold tracking-tight text-slate-900 dark:text-slate-100 truncate">
            {settings.appTitle}
          </span>
          <span className="hidden md:inline text-[11px] font-mono text-slate-400 dark:text-slate-500 whitespace-nowrap">
            · LapManager Modular
          </span>
        </div>

        <div className="flex items-center gap-2 sm:gap-3 shrink-0">
          <div
            className={`hidden sm:flex items-center gap-1.5 text-[11px] font-medium whitespace-nowrap ${
              serverNode.powerStatus === 'running'
                ? 'text-emerald-700 dark:text-emerald-400'
                : 'text-red-600 dark:text-red-400'
            }`}
          >
            <span
              className={`h-2 w-2 rounded-full inline-block ${
                serverNode.powerStatus === 'running'
                  ? 'bg-emerald-500'
                  : 'bg-red-500'
              }`}
            />
            <span>
              {serverNode.powerStatus === 'running'
                ? `Máy chủ (${serverNode.config.serverName}:${serverNode.config.port})`
                : 'Máy chủ đang tắt'}
            </span>
          </div>

          <button
            type="button"
            onClick={onOpenWorkbench}
            className="inline-flex items-center gap-1 rounded border border-indigo-200 dark:border-indigo-800 bg-indigo-50 dark:bg-indigo-950/60 px-2 py-0.5 text-[11px] font-semibold text-indigo-700 dark:text-indigo-300 hover:bg-indigo-100 dark:hover:bg-indigo-900/60 whitespace-nowrap shrink-0"
            title="Mở phòng kiểm thử mô phỏng trực quan Máy chủ ↔ Nhiều Máy con"
          >
            <Network className="h-3 w-3" />
            <span className="hidden md:inline">Kiểm thử Mô phỏng</span>
          </button>

          <span className="hidden md:inline text-slate-300 dark:text-slate-700">|</span>

          {/* Role quick switch */}
          <div className="hidden lg:flex items-center gap-1.5 text-[11px] text-slate-600 dark:text-slate-300">
            <Shield className="h-3.5 w-3.5 text-slate-400" />
            <span className="font-medium truncate max-w-[130px]">{auth.displayName}</span>
            <button
              type="button"
              onClick={() =>
                permissionAuth.switchRole(auth.role === 'admin' ? 'teacher' : 'admin')
              }
              className="rounded border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 px-1.5 py-0.5 text-[10px] font-medium hover:bg-slate-100 dark:hover:bg-slate-700 whitespace-nowrap"
              title="Chuyển nhanh vai trò Quản trị / Giáo viên"
            >
              {auth.role === 'admin' ? 'Quản trị' : 'Giáo viên'}
            </button>
          </div>

          {/* Server / Client Agent preview mode switcher */}
          <div className="flex items-center rounded border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 p-0.5">
            <button
              type="button"
              onClick={() => setAgentMode('teacher')}
              className={`inline-flex items-center gap-1 rounded-sm px-2 py-0.5 text-[11px] font-medium transition-colors whitespace-nowrap ${
                agentMode === 'teacher'
                  ? `${accentStyle.primaryBg} text-white`
                  : 'text-slate-600 dark:text-slate-300 hover:text-slate-900 dark:hover:text-white'
              }`}
            >
              <LayoutGrid className="h-3 w-3" />
              <span className="hidden sm:inline">Máy chủ (GV)</span>
            </button>
            <button
              type="button"
              onClick={() => setAgentMode('student')}
              className={`inline-flex items-center gap-1 rounded-sm px-2 py-0.5 text-[11px] font-medium transition-colors whitespace-nowrap ${
                agentMode === 'student'
                  ? `${accentStyle.primaryBg} text-white`
                  : 'text-slate-600 dark:text-slate-300 hover:text-slate-900 dark:hover:text-white'
              }`}
            >
              <Monitor className="h-3 w-3" />
              <span className="hidden sm:inline">Máy con (HS)</span>
            </button>
          </div>

          <button
            type="button"
            onClick={onOpenThemeModal}
            className="inline-flex items-center gap-1 rounded border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 px-2 py-0.5 text-[11px] font-medium text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-700 whitespace-nowrap"
            title="Tùy chỉnh giao diện, màu sắc & tiêu đề"
          >
            <Palette className="h-3 w-3" />
            <span className="hidden xl:inline">Giao diện</span>
          </button>
        </div>
      </div>

      {/* Row 2: Menu Bar */}
      <div
        ref={menuContainerRef}
        className="h-8 px-2 sm:px-3 flex items-center gap-0.5 overflow-x-auto sm:overflow-visible bg-white dark:bg-slate-900"
      >
        {menus.map((menu) => {
          const isOpen = openMenuId === menu.id;
          return (
            <div key={menu.id} className="relative shrink-0">
              <button
                type="button"
                onClick={() => setOpenMenuId(isOpen ? null : menu.id)}
                onMouseEnter={() => {
                  if (openMenuId !== null) setOpenMenuId(menu.id);
                }}
                className={`inline-flex items-center gap-1 rounded px-2 py-1 text-xs font-medium transition-colors whitespace-nowrap ${
                  isOpen
                    ? `${accentStyle.activeNavBg} ${accentStyle.activeNavText}`
                    : 'text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800'
                }`}
              >
                <span>{menu.label}</span>
                <ChevronDown className="h-3 w-3 opacity-60" />
              </button>

              {isOpen && (
                <div className="absolute left-0 top-full mt-0.5 w-64 rounded-md border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 shadow-lg py-1 z-50">
                  {menu.items.map((item, idx) => (
                    <React.Fragment key={`${menu.id}-${idx}`}>
                      <button
                        type="button"
                        onClick={() => {
                          setOpenMenuId(null);
                          item.onClick();
                        }}
                        className="w-full flex items-center justify-between gap-2 px-3 py-1.5 text-left text-xs text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800 transition-colors"
                      >
                        <span className="truncate">{item.label}</span>
                        {item.shortcut && (
                          <span className="font-mono text-[10px] text-slate-400 shrink-0">
                            {item.shortcut}
                          </span>
                        )}
                      </button>
                      {item.dividerAfter && (
                        <div className="my-1 border-t border-slate-100 dark:border-slate-800" />
                      )}
                    </React.Fragment>
                  ))}
                </div>
              )}
            </div>
          );
        })}
      </div>
    </header>
  );
};
