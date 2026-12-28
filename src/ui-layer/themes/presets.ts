export type ThemeMode = 'light' | 'dark';
export type DisplayDensity = 'compact' | 'detailed';
export type AccentPalette = 'cobalt' | 'emerald' | 'indigo' | 'graphite';
export type FontPreset = 'jakarta' | 'dmsans';
export type BackdropStyle = 'dongson_map' | 'subtle_grid' | 'none';
export type ResolutionPreset = 'auto' | '1366x768' | '1600x900' | '1920x1080';
export type RibbonLabelMode = 'always' | 'compact' | 'icon_only';

export interface ResolutionPresetSpec {
  id: ResolutionPreset;
  label: string;
  description: string;
  ribbonHeightPx: number;
  iconSizePx: number;
  fontSizePx: number;
  stackedHeightPx: number;
  defaultBtnWidthPx: number;
  secondaryIconOnly: boolean;
}

export const RESOLUTION_PRESETS: Record<
  Exclude<ResolutionPreset, 'auto'>,
  ResolutionPresetSpec
> = {
  '1366x768': {
    id: '1366x768',
    label: 'Nhỏ gọn (1366 x 768)',
    description: 'Ribbon cao 80px, nút phụ chỉ hiện icon kèm tooltip',
    ribbonHeightPx: 80,
    iconSizePx: 18,
    fontSizePx: 10,
    stackedHeightPx: 26,
    defaultBtnWidthPx: 60,
    secondaryIconOnly: true,
  },
  '1600x900': {
    id: '1600x900',
    label: 'Chuẩn phòng máy (1600 x 900)',
    description: 'Ribbon cao 92px, đủ chữ 2 dòng và vừa khít 1 hàng ngang',
    ribbonHeightPx: 92,
    iconSizePx: 20,
    fontSizePx: 11,
    stackedHeightPx: 28,
    defaultBtnWidthPx: 68,
    secondaryIconOnly: false,
  },
  '1920x1080': {
    id: '1920x1080',
    label: 'Rộng rãi (1920 x 1080)',
    description: 'Ribbon cao 106px, icon 24px, chữ 12px thoáng rộng',
    ribbonHeightPx: 106,
    iconSizePx: 24,
    fontSizePx: 12,
    stackedHeightPx: 32,
    defaultBtnWidthPx: 80,
    secondaryIconOnly: false,
  },
};

export interface UiThemeSettings {
  mode: ThemeMode;
  density: DisplayDensity;
  accent: AccentPalette;
  font: FontPreset;
  backdropStyle: BackdropStyle;
  appTitle: string;
  authorUnit: string;
  activationLabel: string;
  zoomPercent: number;
  autoRefreshThumbnails: boolean;
  showAppLabel: boolean;
  showStudentName: boolean;
  enlargeGridCards: boolean;
  resolutionPreset: ResolutionPreset;
  uiScale: number; // 80..120 (%)
  ribbonBtnWidth: number; // 54..90 (px)
  ribbonLabelMode: RibbonLabelMode;
  debugConsoleEnabled?: boolean;
}

export const ACCENT_PRESETS: Record<
  AccentPalette,
  {
    label: string;
    primaryBg: string;
    primaryHover: string;
    activeNavBg: string;
    activeNavText: string;
    ring: string;
    ribbonIconColor: string;
  }
> = {
  cobalt: {
    label: 'Xanh Cobalt (Mặc định)',
    primaryBg: 'bg-blue-700',
    primaryHover: 'hover:bg-blue-800',
    activeNavBg: 'bg-blue-50 dark:bg-blue-950/60',
    activeNavText: 'text-blue-800 dark:text-blue-200',
    ring: 'border-blue-600 ring-1 ring-blue-600',
    ribbonIconColor: 'text-blue-700 dark:text-blue-400',
  },
  emerald: {
    label: 'Xanh Ngọc lục',
    primaryBg: 'bg-emerald-700',
    primaryHover: 'hover:bg-emerald-800',
    activeNavBg: 'bg-emerald-50 dark:bg-emerald-950/60',
    activeNavText: 'text-emerald-800 dark:text-emerald-200',
    ring: 'border-emerald-600 ring-1 ring-emerald-600',
    ribbonIconColor: 'text-emerald-700 dark:text-emerald-400',
  },
  indigo: {
    label: 'Chàm Học thuật',
    primaryBg: 'bg-indigo-700',
    primaryHover: 'hover:bg-indigo-800',
    activeNavBg: 'bg-indigo-50 dark:bg-indigo-950/60',
    activeNavText: 'text-indigo-800 dark:text-indigo-200',
    ring: 'border-indigo-600 ring-1 ring-indigo-600',
    ribbonIconColor: 'text-indigo-700 dark:text-indigo-400',
  },
  graphite: {
    label: 'Than Chì Tối giản',
    primaryBg: 'bg-slate-800 dark:bg-slate-200 dark:text-slate-900',
    primaryHover: 'hover:bg-slate-900 dark:hover:bg-white',
    activeNavBg: 'bg-slate-100 dark:bg-slate-800',
    activeNavText: 'text-slate-900 dark:text-slate-100',
    ring: 'border-slate-700 ring-1 ring-slate-700',
    ribbonIconColor: 'text-slate-700 dark:text-slate-300',
  },
};

export const FONT_PRESETS: Record<FontPreset, { label: string; family: string }> = {
  jakarta: {
    label: 'Plus Jakarta Sans + DM Sans',
    family: '"DM Sans", system-ui, sans-serif',
  },
  dmsans: {
    label: 'Plus Jakarta Sans (Toàn cục)',
    family: '"Plus Jakarta Sans", system-ui, sans-serif',
  },
};
