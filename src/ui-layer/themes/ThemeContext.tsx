import React, { createContext, useContext, useEffect, useMemo, useState } from 'react';
import { eventBus } from '../../core/event-bus/EventBus';
import {
  ACCENT_PRESETS,
  AccentPalette,
  BackdropStyle,
  DisplayDensity,
  FONT_PRESETS,
  FontPreset,
  RESOLUTION_PRESETS,
  ResolutionPreset,
  ResolutionPresetSpec,
  RibbonLabelMode,
  ThemeMode,
  UiThemeSettings,
} from './presets';

const THEME_STORAGE_KEY = 'dclab_ui_theme_v2';

const DEFAULT_THEME: UiThemeSettings = {
  mode: 'light',
  density: 'compact',
  accent: 'cobalt',
  font: 'jakarta',
  backdropStyle: 'dongson_map',
  appTitle: 'Quản lí phòng máy AI',
  authorUnit: 'LapManager Modular · Bộ phận Tin học Trường học',
  activationLabel: 'Đã kích hoạt · Phiên bản Lõi v1.0.0',
  zoomPercent: 100,
  autoRefreshThumbnails: true,
  showAppLabel: true,
  showStudentName: true,
  enlargeGridCards: false,
  resolutionPreset: '1600x900',
  uiScale: 100,
  ribbonBtnWidth: 68,
  ribbonLabelMode: 'always',
  debugConsoleEnabled: false,
};

function detectViewportPreset(width: number): Exclude<ResolutionPreset, 'auto'> {
  if (width < 1440) return '1366x768';
  if (width >= 1840) return '1920x1080';
  return '1600x900';
}

interface ThemeContextValue {
  settings: UiThemeSettings;
  effectiveResolution: ResolutionPresetSpec;
  accentStyle: (typeof ACCENT_PRESETS)[AccentPalette];
  cardPadding: string;
  sectionGap: string;
  setMode: (mode: ThemeMode) => void;
  setDensity: (density: DisplayDensity) => void;
  setAccent: (accent: AccentPalette) => void;
  setFont: (font: FontPreset) => void;
  setBackdropStyle: (style: BackdropStyle) => void;
  setResolutionPreset: (preset: ResolutionPreset) => void;
  setRibbonLabelMode: (mode: RibbonLabelMode) => void;
  updateSettings: (patch: Partial<UiThemeSettings>) => void;
  resetTheme: () => void;
}

const UiThemeContext = createContext<ThemeContextValue | null>(null);

export const UiThemeProvider: React.FC<{ children: React.ReactNode }> = ({
  children,
}) => {
  const [settings, setSettings] = useState<UiThemeSettings>(() => {
    let base: UiThemeSettings = DEFAULT_THEME;
    try {
      const raw = window.localStorage.getItem(THEME_STORAGE_KEY);
      if (raw) {
        base = { ...DEFAULT_THEME, ...(JSON.parse(raw) as Partial<UiThemeSettings>) };
        if (base.authorUnit === 'DCLab Modular · Bộ phận Tin học Trường học') {
          base.authorUnit = DEFAULT_THEME.authorUnit;
        }
      }
    } catch {
      // Dùng mặc định
    }
    return {
      ...base,
      debugConsoleEnabled: Boolean(base.debugConsoleEnabled),
    };
  });

  const [viewportWidth, setViewportWidth] = useState<number>(() =>
    typeof window !== 'undefined' ? window.innerWidth : 1600
  );

  useEffect(() => {
    const onResize = () => setViewportWidth(window.innerWidth);
    window.addEventListener('resize', onResize);
    return () => window.removeEventListener('resize', onResize);
  }, []);

  const effectiveResolution = useMemo<ResolutionPresetSpec>(() => {
    const resolvedKey =
      settings.resolutionPreset === 'auto'
        ? detectViewportPreset(viewportWidth)
        : settings.resolutionPreset;
    return RESOLUTION_PRESETS[resolvedKey];
  }, [settings.resolutionPreset, viewportWidth]);

  useEffect(() => {
    const root = document.documentElement;
    if (settings.mode === 'dark') {
      root.classList.add('dark');
    } else {
      root.classList.remove('dark');
    }
    document.body.style.fontFamily = FONT_PRESETS[settings.font].family;

    // Cập nhật tức thì CSS Variables ở :root
    const clampedBtnW = Math.max(54, Math.min(90, settings.ribbonBtnWidth));
    const clampedScale = Math.max(80, Math.min(120, settings.uiScale)) / 100;

    root.style.setProperty('--ribbon-height', `${effectiveResolution.ribbonHeightPx}px`);
    root.style.setProperty('--ribbon-btn-max-w', `${clampedBtnW}px`);
    root.style.setProperty('--ribbon-icon-size', `${effectiveResolution.iconSizePx}px`);
    root.style.setProperty('--ribbon-btn-font-size', `${effectiveResolution.fontSizePx}px`);
    root.style.setProperty(
      '--ribbon-stacked-h',
      `${effectiveResolution.stackedHeightPx}px`
    );
    root.style.setProperty('--ui-scale', `${clampedScale}`);

    try {
      window.localStorage.setItem(THEME_STORAGE_KEY, JSON.stringify(settings));
    } catch {
      // Bỏ qua lỗi ghi
    }

    eventBus.emit({
      fromModule: 'settings-4.5',
      channel: 'event',
      eventOrCommand: 'UI_DISPLAY_CONFIG_UPDATED',
      payload: {
        resolutionPreset: settings.resolutionPreset,
        effectiveResolutionId: effectiveResolution.id,
        ribbonHeightPx: effectiveResolution.ribbonHeightPx,
        ribbonBtnWidth: clampedBtnW,
        uiScale: settings.uiScale,
        ribbonLabelMode: settings.ribbonLabelMode,
      },
    });
  }, [settings, effectiveResolution]);

  const setResolutionPreset = (preset: ResolutionPreset) => {
    if (preset === 'auto') {
      const detected = RESOLUTION_PRESETS[detectViewportPreset(viewportWidth)];
      setSettings((s) => ({
        ...s,
        resolutionPreset: 'auto',
        ribbonBtnWidth: detected.defaultBtnWidthPx,
      }));
      return;
    }
    const spec = RESOLUTION_PRESETS[preset];
    setSettings((s) => ({
      ...s,
      resolutionPreset: preset,
      ribbonBtnWidth: spec.defaultBtnWidthPx,
      ribbonLabelMode:
        preset === '1366x768' && s.ribbonLabelMode === 'always'
          ? 'compact'
          : s.ribbonLabelMode,
    }));
  };

  const value: ThemeContextValue = {
    settings,
    effectiveResolution,
    accentStyle: ACCENT_PRESETS[settings.accent],
    cardPadding: settings.density === 'compact' ? 'p-3.5' : 'p-5',
    sectionGap: settings.density === 'compact' ? 'space-y-4' : 'space-y-5',
    setMode: (mode) => setSettings((s) => ({ ...s, mode })),
    setDensity: (density) => setSettings((s) => ({ ...s, density })),
    setAccent: (accent) => setSettings((s) => ({ ...s, accent })),
    setFont: (font) => setSettings((s) => ({ ...s, font })),
    setBackdropStyle: (backdropStyle) => setSettings((s) => ({ ...s, backdropStyle })),
    setResolutionPreset,
    setRibbonLabelMode: (ribbonLabelMode) =>
      setSettings((s) => ({ ...s, ribbonLabelMode })),
    updateSettings: (patch) => setSettings((s) => ({ ...s, ...patch })),
    resetTheme: () => setSettings(DEFAULT_THEME),
  };

  return <UiThemeContext.Provider value={value}>{children}</UiThemeContext.Provider>;
};

export function useUiTheme(): ThemeContextValue {
  const ctx = useContext(UiThemeContext);
  if (!ctx) {
    throw new Error('useUiTheme phải được sử dụng bên trong UiThemeProvider');
  }
  return ctx;
}
