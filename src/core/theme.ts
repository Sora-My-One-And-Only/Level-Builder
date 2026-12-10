import { ROLE_META } from './geometry-analysis';
import { BlockRole } from './types';

export interface UIThemeConfig {
  id: string;
  nameZh: string;
  nameEn: string;
  nameJa: string;
  bg0: string;
  bg1: string;
  bg2: string;
  bg3: string;
  border: string;
  borderLight: string;
  textMain: string;
  textMuted: string;
  accent: string;
  accentHover: string;
  vp3dBg: string;
  vp2dBg: string;
  roleColors?: Partial<Record<BlockRole, string>>;
}

export const THEME_PRESETS: Record<string, UIThemeConfig> = {
  unity_dark: {
    id: 'unity_dark',
    nameZh: '深灰',
    nameEn: 'Dark Gray',
    nameJa: 'ダークグレー',
    bg0: '#161616',
    bg1: '#222222',
    bg2: '#2d2d2d',
    bg3: '#3c3c3c',
    border: '#141414',
    borderLight: '#3a3a3a',
    textMain: '#e4e4e4',
    textMuted: '#9a9a9a',
    accent: '#4da6ff',
    accentHover: '#2b8ce6',
    vp3dBg: '#191919',
    vp2dBg: '#121212',
  },
  cyber_slate: {
    id: 'cyber_slate',
    nameZh: '深蓝',
    nameEn: 'Navy',
    nameJa: 'ネイビー',
    bg0: '#070b14',
    bg1: '#0f172a',
    bg2: '#1e293b',
    bg3: '#334155',
    border: '#1e293b',
    borderLight: '#334155',
    textMain: '#f8fafc',
    textMuted: '#94a3b8',
    accent: '#38bdf8',
    accentHover: '#0ea5e9',
    vp3dBg: '#0b111e',
    vp2dBg: '#080c15',
  },
  oled_black: {
    id: 'oled_black',
    nameZh: '纯黑',
    nameEn: 'Black',
    nameJa: 'ブラック',
    bg0: '#000000',
    bg1: '#0a0a0c',
    bg2: '#16161a',
    bg3: '#26262e',
    border: '#141418',
    borderLight: '#2e2e38',
    textMain: '#ffffff',
    textMuted: '#a1a1aa',
    accent: '#38bdf8',
    accentHover: '#0284c7',
    vp3dBg: '#050507',
    vp2dBg: '#000000',
  },
  swiss_studio: {
    id: 'swiss_studio',
    nameZh: '浅色',
    nameEn: 'Light',
    nameJa: 'ライト',
    bg0: '#dcdfe4',
    bg1: '#eceef1',
    bg2: '#f8f9fa',
    bg3: '#c8ccd4',
    border: '#cfd3da',
    borderLight: '#a0a7b4',
    textMain: '#18181b',
    textMuted: '#52525b',
    accent: '#4f46e5',
    accentHover: '#4338ca',
    vp3dBg: '#d4d8df',
    vp2dBg: '#e4e7ec',
  },
};

const STORAGE_KEY = 'levelforge_ui_theme_v1';

const DEFAULT_ROLE_COLORS: Record<BlockRole, string> = {
  walkable: '#475569',
  one_way_platform: '#14b8a6',
  wall: '#94a3b8',
  cover_low: '#0ea5e9',
  cover_full: '#2563eb',
  climbable: '#eab308',
  hazard: '#ef4444',
  trigger_combat: '#f97316',
  trigger_puzzle: '#a855f7',
  water: '#06b6d4',
  objective: '#10b981',
};

let currentTheme: UIThemeConfig = loadInitialTheme();

function loadInitialTheme(): UIThemeConfig {
  if (typeof localStorage !== 'undefined') {
    try {
      const raw = localStorage.getItem(STORAGE_KEY);
      if (raw) {
        const parsed = JSON.parse(raw) as UIThemeConfig;
        if (parsed && parsed.bg0 && parsed.accent) {
          return parsed;
        }
      }
    } catch {
      // ignore
    }
  }
  return structuredClone(THEME_PRESETS.unity_dark);
}

function getHexLuminance(hex: string): number {
  const clean = hex.replace('#', '');
  if (clean.length !== 6) return 0.1;
  const r = parseInt(clean.slice(0, 2), 16) / 255;
  const g = parseInt(clean.slice(2, 4), 16) / 255;
  const b = parseInt(clean.slice(4, 6), 16) / 255;
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
}

export function isLightTheme(theme: UIThemeConfig = currentTheme): boolean {
  return getHexLuminance(theme.bg1) > 0.55;
}

export function getTheme(): UIThemeConfig {
  return currentTheme;
}

export function applyThemeToDOM(theme: UIThemeConfig = currentTheme): void {
  currentTheme = theme;
  if (typeof localStorage !== 'undefined') {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(currentTheme));
  }

  // Apply role color overrides into ROLE_META
  (Object.keys(DEFAULT_ROLE_COLORS) as BlockRole[]).forEach((role) => {
    ROLE_META[role].color = theme.roleColors?.[role] || DEFAULT_ROLE_COLORS[role];
  });

  if (typeof document !== 'undefined') {
    const root = document.documentElement;
    const isLight = isLightTheme(theme);
    const accentLum = getHexLuminance(theme.accent);
    root.style.setProperty('color-scheme', isLight ? 'light' : 'dark');
    root.style.setProperty('--bg-0', theme.bg0);
    root.style.setProperty('--bg-1', theme.bg1);
    root.style.setProperty('--bg-2', theme.bg2);
    root.style.setProperty('--bg-3', theme.bg3);
    root.style.setProperty('--border', theme.border);
    root.style.setProperty('--border-light', theme.borderLight);
    root.style.setProperty('--text-main', theme.textMain);
    root.style.setProperty('--text-muted', theme.textMuted);
    root.style.setProperty('--accent', theme.accent);
    root.style.setProperty('--accent-hover', theme.accentHover);
    root.style.setProperty('--accent-contrast', accentLum > 0.45 ? '#090d16' : '#ffffff');
    root.style.setProperty('--vp3d-bg', theme.vp3dBg);
    root.style.setProperty('--vp2d-bg', theme.vp2dBg);
  }
}

export function selectPresetTheme(presetId: string): UIThemeConfig {
  const preset = THEME_PRESETS[presetId] || THEME_PRESETS.unity_dark;
  const next: UIThemeConfig = {
    ...structuredClone(preset),
    roleColors: structuredClone(currentTheme.roleColors || {}),
  };
  applyThemeToDOM(next);
  return next;
}

export function resetDefaultRoleColors(): void {
  currentTheme.roleColors = {};
  applyThemeToDOM(currentTheme);
}

export const QUICK_COLOR_SWATCHES = [
  '#475569',
  '#94a3b8',
  '#38bdf8',
  '#2563eb',
  '#10b981',
  '#eab308',
  '#f97316',
  '#ef4444',
  '#a855f7',
  '#ec4899',
  '#14b8a6',
  '#f8fafc',
];
