import './style.css';
import {
  auditLevel,
  computeEnemyPathAStar,
  computePlayerCameraRig,
  DESIGN_TAG_PRESETS,
  evaluateEnemyDetection,
  evaluateJumpLink,
  evaluatePlayerVisionTargets,
  POI_META,
  raycastLevel3D,
  resolveSightlineEndpoints,
  resolveTriggerLinks,
  ROLE_META,
} from './core/geometry-analysis';
import { tx, txShort, presetTagLabel, presetTagNote } from './core/analysis-text';
import { cleanLabel, getLang, L, LangCode, poiLabel, roleLabel, setLang, t, ti } from './core/i18n';
import { createEmptyLevel, createStarterLevel, METRICS_PRESETS } from './core/presets';
import { LevelStore } from './core/store';
import { glyphIcon } from './ui/icons';
import {
  applyThemeToDOM,
  getTheme,
  QUICK_COLOR_SWATCHES,
  resetDefaultRoleColors,
  selectPresetTheme,
  THEME_PRESETS,
} from './core/theme';
import {
  ActiveTool,
  AICommandAction,
  BlockRole,
  BlockType,
  EnemyAIConfig,
  GameDimensionMode,
  PlayerCameraMode,
  POICategory,
  Vec3,
  ViewportLayout,
} from './core/types';
import {
  exportBlueprintSVG,
  exportDesignDocMarkdown,
  exportLevelGLB,
  exportLevelJSON,
  exportLevelOBJ,
  exportUnityCS,
} from './exporters/exporters';
import { Viewport3D } from './viewports/Viewport3D';
import { ViewportSection2D } from './viewports/ViewportSection2D';
import { ViewportTop2D } from './viewports/ViewportTop2D';
import {
  animateCollapse,
  animateOut,
  installRippleEffect,
  runEveryFrameFor,
  staggerIn,
  withThemeTransition,
} from './ui/motion';
import { patchTarget } from './ui/morph';
import { finiteInRange, loadPanelState, PANEL_DEFAULTS, savePanelState } from './ui/panelState';
import { showToast } from './ui/toast';

const store = new LevelStore();
applyThemeToDOM();
const savedPanels = loadPanelState();
// 属性 = 当前选中对象；大纲 = 场景导航；分析 = 审计 + 断面/视线工具设置；角色 = 度量衡与相机
type SidebarTab = 'inspector' | 'outliner' | 'audit' | 'metrics';
const SIDEBAR_TABS: SidebarTab[] = ['inspector', 'outliner', 'audit', 'metrics'];
let activeSidebarTab: SidebarTab = SIDEBAR_TABS.includes(savedPanels.activeTab as SidebarTab)
  ? (savedPanels.activeTab as SidebarTab)
  : 'inspector';
let isThemeStudioOpen = false;
let isNoteCardExpanded = false; // 编辑表单
let isNoteCardOpen = false; // 设计备注摘要（默认只显示一枚紧凑徽标）
let isAnalysisLayersOpen = false; // 搭建模式下是否展开分析图层开关
let isLeftDockCollapsed = savedPanels.leftCollapsed === true;
let isRightSidebarCollapsed = savedPanels.rightCollapsed === true;
const collapsedDockSections = new Set<string>(savedPanels.collapsedDockSections || []);
const collapsedCards = new Set<string>(savedPanels.collapsedCards || []);

// ---- 工作区模式预设（搭建 / 分析）：无损切换面板展开重心，不隐藏任何页签或叠加层 ----
type WorkspaceMode = 'build' | 'analyze';
const VIEW_LAYOUTS: ViewportLayout[] = ['split_3d_2d', 'only_3d', 'only_top', 'only_section'];
const CREATE_TOOLS: ActiveTool[] = ['draw_box', 'draw_ramp', 'draw_stairs', 'draw_arch', 'draw_cylinder'];
const ANALYSIS_TOOLS: ActiveTool[] = [
  'edit_section',
  'measure_jump',
  'measure_ruler',
  'add_enemy_waypoint',
  'place_poi',
  'draw_path',
];
let workspaceMode: WorkspaceMode = savedPanels.workspaceMode === 'analyze' ? 'analyze' : 'build';
const modeLayouts: Partial<Record<WorkspaceMode, ViewportLayout>> = {};
for (const m of ['build', 'analyze'] as WorkspaceMode[]) {
  const saved = savedPanels.modeLayouts?.[m] as ViewportLayout | undefined;
  if (saved && VIEW_LAYOUTS.includes(saved)) modeLayouts[m] = saved;
}
let isFocusMode = false;

/** 默认采用三视口联动布局（2D横版/俯视专项模式除外），同时尊重用户在各工作区手动选择的布局 */
function defaultLayoutFor(_mode: WorkspaceMode): ViewportLayout {
  const dim = store.getDimensionMode();
  if (dim === '2d_side') return 'only_section';
  if (dim === '2d_topdown') return 'only_top';
  return 'split_3d_2d';
}

/** 把当前模式落实到 store / 页签状态上（不负责重绘） */
function applyWorkspaceState(isManualSwitch = false): void {
  store.layout = modeLayouts[workspaceMode] ?? defaultLayoutFor(workspaceMode);
  if (isManualSwitch) {
    if (workspaceMode === 'build') {
      collapsedDockSections.delete('sec1');
      collapsedDockSections.delete('sec2');
      collapsedDockSections.delete('sec_role');
      collapsedDockSections.add('sec3');
      if (activeSidebarTab === 'audit') activeSidebarTab = 'inspector';
    } else {
      collapsedDockSections.delete('sec1');
      collapsedDockSections.add('sec2');
      collapsedDockSections.add('sec_role');
      collapsedDockSections.delete('sec3');
      store.overlays.showVisionCones = true;
      store.overlays.showFlowPaths = true;
      store.overlays.showJumpArcs = true;
      if (activeSidebarTab === 'inspector') {
        activeSidebarTab = 'audit';
      }
    }
  }
}
applyWorkspaceState(false);

/** 把当前面板折叠 / 页签状态写入本地存储，刷新后恢复 */
function persistPanelToggles(): void {
  savePanelState({
    leftCollapsed: isLeftDockCollapsed,
    rightCollapsed: isRightSidebarCollapsed,
    activeTab: activeSidebarTab,
    collapsedCards: Array.from(collapsedCards),
    collapsedDockSections: Array.from(collapsedDockSections),
    workspaceMode,
    modeLayouts: { ...modeLayouts },
  });
}

/** 把 "🎨 主题配色" 形式的文案拆成 图标 + 文字，窄屏时可只保留图标 */
function iconLabel(text: string): string {
  const i = text.indexOf(' ');
  if (i <= 0 || i > 4) return `<span class="lbl">${cleanLabel(text)}</span>`;
  const svg = glyphIcon(text.slice(0, i));
  const label = cleanLabel(text.slice(i + 1));
  if (!svg) return `<span class="lbl">${label}</span>`;
  return `<span class="ico">${svg}</span><span class="lbl">${label}</span>`;
}
let isScrubbingNumber = false;
let aiConsoleInput = JSON.stringify(
  {
    action: 'add_block',
    block: {
      name: L('AI_狙击掩体高台', 'AI_Sniper_Platform', 'AI_狙撃台'),
      type: 'box',
      role: 'walkable',
      position: [6, 1.5, -2],
      size: [5, 3, 4],
      floor: 1,
    },
  },
  null,
  2
);

const app = document.getElementById('app')!;
app.innerHTML = `
  <div class="workbench" id="workbench">
    <!-- Top Header -->
    <header class="topbar" id="topbar"></header>

    <!-- Main Body -->
    <div class="workspace-body" id="workspace-body">
      <!-- Left Pro Level Design Toolbar -->
      <aside class="left-dock" id="left-dock"></aside>
      <div class="dock-resizer-v" id="resizer-left-dock" title="${L('拖拽调整宽度 · 双击恢复默认', 'Drag to resize · double-click to reset', 'ドラッグで幅を調整・ダブルクリックで既定に戻す')}"></div>

      <!-- Center Viewports -->
      <main class="viewport-stage">
        <div class="overlay-bar" id="overlay-bar"></div>
        <div class="viewports-grid layout-${store.layout}" id="viewports-grid">
          <!-- 3D Viewport -->
          <div class="viewport-pane vp-3d">
            <div class="vp-header">
              <span id="vp3d-title"></span>
              <div style="display:flex;gap:6px;align-items:center;">
                <button class="chip-toggle" id="btn-pip3d"></button>
                <button class="chip-toggle" id="btn-clip3d"></button>
                <button class="chip-toggle" id="btn-reset-3d"></button>
              </div>
            </div>
            <div class="vp-body" id="vp-3d-body"></div>
          </div>

          <!-- Resizer between 3D and 2D column -->
          <div class="vp-resizer-v" id="resizer-vp-x" title="${L('拖拽调整视口比例 · 双击恢复默认', 'Drag to resize viewports · double-click to reset', 'ドラッグでビュー比率を調整・ダブルクリックで既定に戻す')}"></div>

          <!-- 2D Top-Down Blueprint Viewport -->
          <div class="viewport-pane vp-top">
            <div class="vp-header">
              <span id="vptop-title"></span>
              <button class="chip-toggle" id="btn-reset-top"></button>
            </div>
            <div class="vp-body" id="vp-top-body"></div>
          </div>

          <!-- Resizer between Top-Down 2D and Cross-Section 2D -->
          <div class="vp-resizer-h" id="resizer-vp-y" title="${L('拖拽调整视口比例 · 双击恢复默认', 'Drag to resize viewports · double-click to reset', 'ドラッグでビュー比率を調整・ダブルクリックで既定に戻す')}"></div>

          <!-- 2D Cross-Section Viewport -->
          <div class="viewport-pane vp-sec">
            <div class="vp-header">
              <span id="vpsec-title"></span>
              <div style="display:flex;gap:6px;align-items:center;">
                <button class="chip-toggle" id="btn-flip-sec"></button>
                <button class="chip-toggle" id="btn-reset-sec"></button>
              </div>
            </div>
            <div class="vp-body" id="vp-sec-body"></div>
          </div>
        </div>

        <!-- Floating Object Identity & Design Rationale HUD Card (Click-to-Inspect) -->
        <div class="floating-note-card" id="floating-note-card"></div>

        <!-- 专注模式下唯一保留的极简工具条 -->
        <div class="focus-strip" id="focus-strip"></div>
      </main>

      <div class="dock-resizer-v" id="resizer-right-sidebar" title="${L('拖拽调整宽度 · 双击恢复默认', 'Drag to resize · double-click to reset', 'ドラッグで幅を調整・ダブルクリックで既定に戻す')}"></div>
      <!-- Right Inspector & Analytics Sidebar -->
      <aside class="right-sidebar" id="right-sidebar">
        <div class="sidebar-tabs" id="sidebar-tabs"></div>
        <div class="sidebar-toolbar" id="sidebar-toolbar">

          <div style="display:flex;gap:4px;">
            <button class="chip-toggle" id="btn-expand-all-cards" style="padding:1px 5px;font-size:11px;">▾ ${L('全部展开', 'Expand all', 'すべて展開')}</button>
            <button class="chip-toggle" id="btn-collapse-all-cards" style="padding:1px 5px;font-size:11px;">▸ ${L('全部折叠', 'Collapse all', 'すべて折りたたむ')}</button>
          </div>
        </div>
        <div class="sidebar-content" id="sidebar-content"></div>
      </aside>
    </div>

    <!-- Bottom Status Bar -->
    <footer class="statusbar">
      <div id="status-left">Ready</div>
      <div id="status-right"></div>
      <button class="statusbar-btn" id="btn-shortcuts" type="button" title="${L('快捷键一览', 'Keyboard shortcuts', 'ショートカット一覧')} (?)">${L('快捷键', 'Shortcuts', 'ショートカット')}</button>
    </footer>
    <input id="file-import-input" type="file" accept=".json" style="display:none" />

    <!-- Floating Theme & Custom Color Studio Modal -->
    <div class="theme-studio-backdrop" id="theme-studio-backdrop">
      <div class="theme-studio-panel" id="theme-studio-panel"></div>
    </div>

    <!-- 顶栏"菜单"弹出层：低频操作（新建 / 模板 / 导入导出 / 主题 / 语言）都收在这里 -->
    <div class="app-menu" id="app-menu" role="menu"></div>

    <!-- 视口 / 物件右键上下文菜单 -->
    <div class="app-menu ctx-menu" id="ctx-menu" role="menu"></div>

    <!-- 命令面板 (Ctrl+K)：按名称搜索任何操作 -->
    <div class="cmd-backdrop" id="cmd-backdrop">
      <div class="cmd-palette" role="dialog" aria-label="${L('命令面板', 'Command palette', 'コマンドパレット')}">
        <input id="cmd-input" class="cmd-input" type="text" autocomplete="off" spellcheck="false" placeholder="${L('搜索操作、工具…', 'Search actions, tools…', '操作やツールを検索…')}" />
        <div class="cmd-list" id="cmd-list"></div>
      </div>
    </div>

    <!-- 模板库弹窗：模板与程序化生成的唯一入口（菜单 / 命令面板打开） -->
    <div class="shortcut-backdrop" id="tpl-backdrop">
      <div class="shortcut-panel tpl-panel" id="tpl-panel" role="dialog"></div>
    </div>

    <!-- Keyboard Shortcut Cheat Sheet (press ?) -->
    <div class="shortcut-backdrop" id="shortcut-backdrop">
      <div class="shortcut-panel" id="shortcut-panel" role="dialog" aria-label="${L('快捷键一览', 'Keyboard shortcuts', 'ショートカット一覧')}"></div>
    </div>
  </div>
`;

const vp3D = new Viewport3D(document.getElementById('vp-3d-body')!, store);
const vpTop = new ViewportTop2D(document.getElementById('vp-top-body')!, store);
const vpSec = new ViewportSection2D(document.getElementById('vp-sec-body')!, store);

function resizeAllViewports(): void {
  vp3D.resize();
  vpTop.resize();
  vpSec.resize();
}

/** 视口布局立刻生效（不等下一帧重绘），并让刚显示出来的视口按新尺寸重排 */
function applyViewportLayout(): void {
  document.getElementById('viewports-grid')!.className = `viewports-grid layout-${store.layout}`;
  resizeAllViewports();
  window.setTimeout(resizeAllViewports, 30);
}

function setWorkspaceMode(mode: WorkspaceMode): void {
  if (mode === workspaceMode) return;
  modeLayouts[workspaceMode] = store.layout;
  workspaceMode = mode;
  applyWorkspaceState(true);
  persistPanelToggles();
  applyViewportLayout();
  store.notify(false);
  const content = document.getElementById('sidebar-content');
  if (content) staggerIn(content);
}

/** 专注模式：收起所有面板，只留视口和一条极简工具条 */
function setFocusMode(on: boolean): void {
  if (on === isFocusMode) return;
  isFocusMode = on;
  document.getElementById('workbench')!.classList.toggle('focus-mode', on);
  renderFocusStrip();
  runEveryFrameFor(200, resizeAllViewports);
  if (on) showToast(L('已进入专注模式 · 按 \\ 退出', 'Focus mode on · press \\ to exit', '集中モード · \\ で終了'), { duration: 2200 });
}

function renderFocusStrip(): void {
  const strip = document.getElementById('focus-strip')!;
  if (!isFocusMode) {
    if (strip.childElementCount) strip.innerHTML = '';
    return;
  }
  const tool = store.activeTool;
  const tf = store.transformMode;
  const selOn = (mode: string) => (tool === 'select' && tf === mode ? 'active' : '');
  patchTarget(strip).html = `
    <button class="focus-btn ${selOn('translate')}" data-focus-act="translate" title="${t('toolTranslate')}">✥</button>
    <button class="focus-btn ${selOn('rotate')}" data-focus-act="rotate" title="${t('toolRotate')}">⟳</button>
    <button class="focus-btn ${selOn('scale')}" data-focus-act="scale" title="${t('toolScale')}">⤢</button>
    <button class="focus-btn ${tool === 'draw_box' ? 'active' : ''}" data-focus-act="draw_box" title="${t('toolBox')}">▣</button>
    <span class="focus-sep"></span>
    <button class="focus-btn" data-focus-act="undo" title="${t('undo')} (Ctrl+Z)">↶</button>
    <button class="focus-btn" data-focus-act="redo" title="${t('redo')} (Ctrl+Y)">↷</button>
    <span class="focus-sep"></span>
    <button class="focus-btn focus-exit" data-focus-act="exit" title="${t('focusModeTip')}">${t('exitFocusBtn')} <kbd>\\</kbd></button>
  `;
}

document.getElementById('focus-strip')!.addEventListener('click', (e) => {
  const act = (e.target as HTMLElement).closest<HTMLElement>('[data-focus-act]')?.dataset.focusAct;
  if (!act) return;
  if (act === 'exit') setFocusMode(false);
  else if (act === 'undo') store.undo();
  else if (act === 'redo') store.redo();
  else if (act === 'draw_box') {
    store.activeTool = 'draw_box';
    store.notify(false);
  } else {
    store.transformMode = act as typeof store.transformMode;
    store.activeTool = 'select';
    store.notify(false);
  }
});

store.onFrameSelected(() => {
  vp3D.frameSelected();
  vpTop.frameSelected();
  vpSec.frameSelected();
});

function setupResizablePanes(): void {
  const root = document.documentElement;
  const grid = document.getElementById('viewports-grid')!;

  const resizeViewports = () => {
    vp3D.resize();
    vpTop.resize();
    vpSec.resize();
  };

  // 恢复上次保存的面板尺寸与折叠状态
  const layout = {
    leftDockW: finiteInRange(savedPanels.leftDockW, 175, 400) ?? PANEL_DEFAULTS.leftDockW,
    rightSidebarW: finiteInRange(savedPanels.rightSidebarW, 260, 560) ?? PANEL_DEFAULTS.rightSidebarW,
    vpSplitX: finiteInRange(savedPanels.vpSplitX, 22, 78) ?? PANEL_DEFAULTS.vpSplitX,
    vpSplitY: finiteInRange(savedPanels.vpSplitY, 22, 78) ?? PANEL_DEFAULTS.vpSplitY,
  };
  type LayoutKey = keyof typeof layout;
  const applyLayout = () => {
    root.style.setProperty('--left-dock-w', `${layout.leftDockW}px`);
    root.style.setProperty('--right-sidebar-w', `${layout.rightSidebarW}px`);
    root.style.setProperty('--vp-split-x', `${layout.vpSplitX}%`);
    root.style.setProperty('--vp-split-y', `${layout.vpSplitY}%`);
  };
  applyLayout();
  document.getElementById('left-dock')!.classList.toggle('collapsed', isLeftDockCollapsed);
  document.getElementById('resizer-left-dock')!.style.display = isLeftDockCollapsed ? 'none' : '';
  document.getElementById('right-sidebar')!.classList.toggle('collapsed', isRightSidebarCollapsed);
  document.getElementById('resizer-right-sidebar')!.style.display = isRightSidebarCollapsed ? 'none' : '';
  resizeViewports();

  const bindDrag = (handleId: string, key: LayoutKey, compute: (e: MouseEvent) => number) => {
    const handle = document.getElementById(handleId)!;
    handle.addEventListener('mousedown', (e) => {
      e.preventDefault();
      handle.classList.add('dragging');
      document.body.classList.add('is-resizing');
      const moveHandler = (ev: MouseEvent) => {
        layout[key] = Number(compute(ev).toFixed(1));
        applyLayout();
        resizeViewports();
      };
      const upHandler = () => {
        handle.classList.remove('dragging');
        document.body.classList.remove('is-resizing');
        window.removeEventListener('mousemove', moveHandler);
        window.removeEventListener('mouseup', upHandler);
        resizeViewports();
        savePanelState({ ...layout });
      };
      window.addEventListener('mousemove', moveHandler);
      window.addEventListener('mouseup', upHandler);
    });
    // 双击分隔条恢复默认尺寸
    handle.addEventListener('dblclick', () => {
      layout[key] = PANEL_DEFAULTS[key];
      applyLayout();
      savePanelState({ ...layout });
      runEveryFrameFor(340, resizeViewports);
    });
  };

  bindDrag('resizer-left-dock', 'leftDockW', (e) => Math.max(175, Math.min(400, e.clientX)));
  bindDrag('resizer-right-sidebar', 'rightSidebarW', (e) =>
    Math.max(260, Math.min(560, window.innerWidth - e.clientX))
  );
  bindDrag('resizer-vp-x', 'vpSplitX', (e) => {
    const rect = grid.getBoundingClientRect();
    return Math.max(22, Math.min(78, ((e.clientX - rect.left) / rect.width) * 100));
  });
  bindDrag('resizer-vp-y', 'vpSplitY', (e) => {
    const rect = grid.getBoundingClientRect();
    return Math.max(22, Math.min(78, ((e.clientY - rect.top) / rect.height) * 100));
  });
}

setupResizablePanes();
installRippleEffect();

/**
 * Enhances all <input type="number"> inside a container with:
 * 1. Left/Right drag-to-scrub (both on the ↔ handle, on the input itself when not typing, and on its row label)
 * 2. Custom sleek theme-aware ▴ / ▾ stepper buttons (replacing ugly browser spin boxes)
 */
function buildNumberInputStructure(root: HTMLElement): void {
  const numInputs = Array.from(root.querySelectorAll<HTMLInputElement>('input[type="number"]'));
  for (const inp of numInputs) {
    if (inp.parentElement?.classList.contains('num-scrub-wrap')) continue;

    const wrap = document.createElement('div');
    wrap.className = 'num-scrub-wrap';
    inp.parentNode?.insertBefore(wrap, inp);

    const handle = document.createElement('span');
    handle.className = 'num-scrub-handle';
    handle.title = L('左右拖拽调节数值（Shift 微调 / Alt 快调）', 'Drag left/right to adjust (Shift: fine, Alt: fast)', '左右ドラッグで値を調整（Shift: 微調整 / Alt: 高速）');
    handle.textContent = '↔';
    const vecGroup = inp.closest('.vec3-inputs');
    if (vecGroup) {
      const axisIdx = Array.from(vecGroup.querySelectorAll('input[type="number"]')).indexOf(inp);
      const axis = ['x', 'y', 'z'][axisIdx];
      if (axis) {
        handle.textContent = axis.toUpperCase();
        handle.classList.add('axis', `axis-${axis}`);
      }
    }
    wrap.appendChild(handle);
    wrap.appendChild(inp);

    const stepBox = document.createElement('div');
    stepBox.className = 'num-step-btns';
    stepBox.innerHTML =
      '<button type="button" class="num-step-btn" data-dir="1" tabindex="-1" title="' + L('增加', 'Increase', '増やす') + '">▴</button>' +
      '<button type="button" class="num-step-btn" data-dir="-1" tabindex="-1" title="' + L('减少', 'Decrease', '減らす') + '">▾</button>';
    wrap.appendChild(stepBox);

    // The row's <label> doubles as a scrub handle
    const lbl = inp.closest('.form-row')?.querySelector('label');
    if (lbl && !lbl.classList.contains('scrub-label')) {
      lbl.classList.add('scrub-label');
      lbl.title = L('左右拖拽调节数值', 'Drag left/right to adjust', '左右ドラッグで値を調整');
    }
  }
}

function numberInputStep(inp: HTMLInputElement): number {
  const s = parseFloat(inp.step);
  return !isNaN(s) && s > 0 ? s : 1;
}

function clampAndFormatNumber(inp: HTMLInputElement, val: number, stepVal: number): string {
  const min = inp.min !== '' ? parseFloat(inp.min) : -Infinity;
  const max = inp.max !== '' ? parseFloat(inp.max) : Infinity;
  const clamped = Math.max(min, Math.min(max, val));
  const decimals = (stepVal.toString().split('.')[1] || '').length;
  return Number(clamped.toFixed(Math.max(2, decimals))).toString();
}

function commitNumberInput(inp: HTMLInputElement, value: string): void {
  if (inp.value === value) return;
  inp.value = value;
  inp.dispatchEvent(new Event('input', { bubbles: true }));
  inp.dispatchEvent(new Event('change', { bubbles: true }));
}

function startNumberScrub(inp: HTMLInputElement, e: MouseEvent, allowClickFocus: boolean): void {
  if (e.button !== 0) return;
  if (allowClickFocus && document.activeElement === inp) return;
  const wrap = inp.closest('.num-scrub-wrap');

  const startX = e.clientX;
  const startVal = parseFloat(inp.value) || 0;
  const baseStep = numberInputStep(inp);
  let moved = false;

  const onMove = (ev: MouseEvent) => {
    const dx = ev.clientX - startX;
    if (!moved && Math.abs(dx) > 3) {
      moved = true;
      isScrubbingNumber = true;
      store.pushUndoSnapshot();
      wrap?.classList.add('scrubbing');
      document.body.style.cursor = 'ew-resize';
      inp.blur();
    }
    if (moved) {
      ev.preventDefault();
      const mult = ev.shiftKey ? 0.1 : ev.altKey || ev.ctrlKey ? 5 : 1;
      const steps = Math.round(dx / 4);
      commitNumberInput(inp, clampAndFormatNumber(inp, startVal + steps * baseStep * mult, baseStep * mult));
    }
  };

  const onUp = () => {
    window.removeEventListener('mousemove', onMove);
    window.removeEventListener('mouseup', onUp);
    if (moved) {
      wrap?.classList.remove('scrubbing');
      document.body.style.cursor = '';
      isScrubbingNumber = false;
      renderLeftDock();
      renderSidebar();
    } else if (allowClickFocus) {
      inp.focus();
      inp.select();
    }
  };

  if (!allowClickFocus) e.preventDefault();
  window.addEventListener('mousemove', onMove);
  window.addEventListener('mouseup', onUp);
}

/**
 * One delegated listener per panel drives every number input in it (steppers, ↔ / XYZ handle,
 * drag on the field itself, drag on the row label). Nothing is bound per input, so inputs that
 * are patched, moved or replaced by a re-render keep working without re-wiring.
 */
const scrubDelegatedRoots = new WeakSet<HTMLElement>();
function bindNumberInputs(root: HTMLElement): void {
  if (scrubDelegatedRoots.has(root)) return;
  scrubDelegatedRoots.add(root);
  root.addEventListener('mousedown', (e) => {
    const target = e.target as HTMLElement;

    const stepBtn = target.closest<HTMLElement>('.num-step-btn');
    if (stepBtn) {
      const inp = stepBtn.closest('.num-scrub-wrap')?.querySelector<HTMLInputElement>('input[type="number"]');
      if (!inp) return;
      e.preventDefault();
      e.stopPropagation();
      const baseStep = numberInputStep(inp);
      const mult = e.shiftKey ? 0.1 : e.altKey || e.ctrlKey ? 5 : 1;
      const dir = Number(stepBtn.dataset.dir) || 1;
      store.pushUndoSnapshot();
      commitNumberInput(inp, clampAndFormatNumber(inp, (parseFloat(inp.value) || 0) + dir * baseStep * mult, baseStep * mult));
      return;
    }

    const handle = target.closest('.num-scrub-handle');
    if (handle) {
      const inp = handle.closest('.num-scrub-wrap')?.querySelector<HTMLInputElement>('input[type="number"]');
      if (inp) startNumberScrub(inp, e, false);
      return;
    }

    if (target instanceof HTMLInputElement && target.type === 'number' && target.closest('.num-scrub-wrap')) {
      startNumberScrub(target, e, true);
      return;
    }

    const label = target.closest('label.scrub-label');
    if (label) {
      const inp = label.closest('.form-row')?.querySelector<HTMLInputElement>('input[type="number"]');
      if (inp) startNumberScrub(inp, e, false);
    }
  });
}

/**
 * Paints the filled part of every themed <input type="range"> track (CSS reads --fill)
 */
const rangeDelegatedRoots = new WeakSet<HTMLElement>();
function paintRangeFill(rng: HTMLInputElement): void {
  const min = parseFloat(rng.min) || 0;
  const max = rng.max !== '' ? parseFloat(rng.max) : 100;
  const pct = max > min ? ((parseFloat(rng.value) - min) / (max - min)) * 100 : 0;
  rng.style.setProperty('--fill', `${Math.max(0, Math.min(100, pct)).toFixed(1)}%`);
}

function enhanceRangeInputs(root: HTMLElement): void {
  root.querySelectorAll<HTMLInputElement>('input[type="range"]').forEach(paintRangeFill);
  if (rangeDelegatedRoots.has(root)) return;
  rangeDelegatedRoots.add(root);
  root.addEventListener('input', (e) => {
    const target = e.target;
    if (target instanceof HTMLInputElement && target.type === 'range') paintRangeFill(target);
  });
}

function prepareDockMarkup(root: HTMLElement): void {
  buildNumberInputStructure(root);
  // 窄栏下按钮文字可能被截断，补上完整文案的悬停提示
  root.querySelectorAll<HTMLElement>('.tool-btn, .role-chip').forEach((btn) => {
    if (!btn.title) btn.title = (btn.textContent || '').trim();
  });
}

/** Structural enhancement applied to freshly rendered sidebar markup before it is patched into the page */
function prepareSidebarMarkup(root: HTMLElement): void {
  enhanceCollapsibleCards(root);
  buildNumberInputStructure(root);
  root.querySelectorAll<HTMLInputElement>('input[type="range"]').forEach(paintRangeFill);
}

/**
 * Makes every .panel-card inside a sidebar container collapsible by clicking its .card-title
 */
function enhanceCollapsibleCards(container: HTMLElement): void {
  const cards = Array.from(container.querySelectorAll<HTMLElement>('.panel-card'));
  cards.forEach((card, idx) => {
    const titleEl = card.querySelector<HTMLElement>('.card-title');
    if (!titleEl) return;

    // Use a stable language-independent key so switching languages preserves DOM morphing & collapse state
    const cardKey = card.dataset.cardKey || `${activeSidebarTab}:card_${idx}`;
    card.dataset.cardKey = cardKey;

    // Wrap all siblings after .card-title into .card-body if not already wrapped
    if (!card.querySelector('.card-body')) {
      const body = document.createElement('div');
      body.className = 'card-body';
      const children = Array.from(card.children);
      for (const ch of children) {
        if (ch !== titleEl) {
          body.appendChild(ch);
        }
      }
      card.appendChild(body);
    }

    // Add chevron indicator to title
    if (!titleEl.querySelector('.collapse-chevron')) {
      const firstSpan = titleEl.querySelector('span');
      const chev = document.createElement('span');
      chev.className = 'collapse-chevron';
      chev.textContent = '▾';
      chev.style.marginRight = '5px';
      if (firstSpan) {
        firstSpan.prepend(chev);
      } else {
        titleEl.prepend(chev);
      }
    }

    if (collapsedCards.has(cardKey)) {
      card.classList.add('collapsed');
    }

    titleEl.onclick = (e) => {
      const target = e.target as HTMLElement;
      if (target.closest('button') || target.closest('select') || target.closest('input')) {
        return;
      }
      if (collapsedCards.has(cardKey)) {
        collapsedCards.delete(cardKey);
        animateCollapse(card, ':scope > .card-body', false);
      } else {
        collapsedCards.add(cardKey);
        animateCollapse(card, ':scope > .card-body', true);
      }
      persistPanelToggles();
    };
  });
}

/**
 * 重绘会整体替换容器里的 DOM。若焦点正落在容器内带 id 的控件上（例如在输入框里按回车提交），
 * 重绘后把焦点和光标位置还给同 id 的新控件，避免焦点掉到 <body> 上——那样下一次退格 / Delete
 * 会被当成"删除选中体块"的全局快捷键。
 */
function withFocusPreserved(container: HTMLElement, render: () => void): void {
  const active = document.activeElement as HTMLElement | null;
  const id = active && active.id && container.contains(active) ? active.id : '';
  let selStart: number | null = null;
  let selEnd: number | null = null;
  if (id && (active instanceof HTMLInputElement || active instanceof HTMLTextAreaElement)) {
    try {
      selStart = active.selectionStart;
      selEnd = active.selectionEnd;
    } catch {
      // number 等类型不支持选区
    }
  }
  render();
  if (!id) return;
  const next = document.getElementById(id);
  if (!next || next === active || !container.contains(next)) return;
  next.focus({ preventScroll: true });
  if (selStart !== null && selEnd !== null && (next instanceof HTMLInputElement || next instanceof HTMLTextAreaElement)) {
    try {
      next.setSelectionRange(selStart, selEnd);
    } catch {
      // ignore
    }
  }
}

// ---- 命令表：顶栏菜单和命令面板共用同一份 ----
interface AppCommand {
  id: string;
  label: string;
  group: string;
  /** 右侧显示的快捷键提示 */
  hint?: string;
  /** 是否出现在顶栏"菜单"里（其余只能在命令面板里搜到） */
  menu?: boolean;
  run: () => void;
}

function openThemeStudio(): void {
  if (isThemeStudioOpen) return;
  isThemeStudioOpen = true;
  renderThemeStudio();
  const backdropEl = document.getElementById('theme-studio-backdrop')!;
  backdropEl.classList.add('intro');
  window.setTimeout(() => backdropEl.classList.remove('intro'), 520);
}

/** 楼层编号 → 显示名：-1 → B1，0 → 1F，1 → 2F */
function floorLabel(f: number): string {
  return f < 0 ? `B${-f}` : `${f + 1}F`;
}

function dimShortLabel(dim: GameDimensionMode): string {
  return dim === '2d_side' ? t('dim2DSide') : dim === '2d_topdown' ? t('dim2DTop') : t('dim3D');
}

/** 切换关卡类型（3D / 横版 / 俯视）；搭建模式的主视口跟着关卡维度走 */
function setGameDimension(nextDim: GameDimensionMode): void {
  store.setDimensionMode(nextDim);
  if (workspaceMode === 'build') {
    store.layout = defaultLayoutFor('build');
    modeLayouts.build = store.layout;
    persistPanelToggles();
  }
  applyViewportLayout();
}

function setViewportLayout(layout: ViewportLayout): void {
  store.layout = layout;
  modeLayouts[workspaceMode] = layout;
  persistPanelToggles();
  applyViewportLayout();
  store.notify(false);
}

function getCommands(): AppCommand[] {
  const setTool = (tool: ActiveTool) => () => {
    setWorkspaceMode(ANALYSIS_TOOLS.includes(tool) ? 'analyze' : tool === 'select' ? workspaceMode : 'build');
    store.activeTool = tool;
    store.notify(false);
  };
  const setLayout = (layout: ViewportLayout) => () => setViewportLayout(layout);
  const curDim = store.getDimensionMode();
  const lang = (code: LangCode) => () => {
    setLang(code);
    window.location.reload();
  };
  const curLang = getLang();
  const cmds: AppCommand[] = [
    { id: 'new-starter', group: t('grpNew'), menu: true, label: `${t('newSceneEmpty')}`, run: () => store.setDocument(createStarterLevel(), true, true) },
    { id: 'new-zero', group: t('grpNew'), menu: true, label: `${t('newSceneZero')}`, run: () => store.setDocument(createEmptyLevel(), true, true) },

    {
      id: 'quick-gen',
      group: t('grpNew'),
      menu: true,
      label: t('roomTplLibCmd'),
      run: () => setTemplateLibraryOpen(true),
    },

    { id: 'dim-3d', group: t('grpDimension'), menu: true, label: t('dim3D'), hint: curDim === '3d' ? '✓' : undefined, run: () => setGameDimension('3d') },
    { id: 'dim-side', group: t('grpDimension'), menu: true, label: t('dim2DSide'), hint: curDim === '2d_side' ? '✓' : undefined, run: () => setGameDimension('2d_side') },
    { id: 'dim-top', group: t('grpDimension'), menu: true, label: t('dim2DTop'), hint: curDim === '2d_topdown' ? '✓' : undefined, run: () => setGameDimension('2d_topdown') },

    { id: 'import-json', group: t('grpImportExport'), menu: true, label: t('importJSON'), run: () => fileInput.click() },
    { id: 'export-json', group: t('grpImportExport'), menu: true, label: t('exportJSON'), run: () => exportLevelJSON(store.doc) },
    { id: 'export-md', group: t('grpImportExport'), menu: true, label: t('exportMD'), run: () => exportDesignDocMarkdown(store.doc) },
    { id: 'export-svg', group: t('grpImportExport'), menu: true, label: t('exportSVG'), run: () => exportBlueprintSVG(store.doc) },
    { id: 'export-glb', group: t('grpImportExport'), menu: true, label: t('exportGLB'), run: () => exportLevelGLB(vp3D.scene, store.doc) },
    { id: 'export-obj', group: t('grpImportExport'), menu: true, label: t('exportOBJ'), run: () => exportLevelOBJ(store.doc) },
    { id: 'export-unity', group: t('grpImportExport'), menu: true, label: t('exportUnity'), run: () => exportUnityCS(store.doc) },

    { id: 'theme', group: t('grpUI'), menu: true, label: t('themeCmd'), run: openThemeStudio },
    { id: 'shortcuts', group: t('grpUI'), menu: true, label: t('shortcutsCmd'), hint: '?', run: () => setShortcutPanelOpen(true) },
    { id: 'focus', group: t('grpUI'), menu: true, label: t('focusCmd'), hint: '\\', run: () => setFocusMode(!isFocusMode) },
    { id: 'lang-zh', group: t('grpLang'), menu: true, label: '中文', hint: curLang === 'zh' ? '✓' : undefined, run: lang('zh') },
    { id: 'lang-en', group: t('grpLang'), menu: true, label: 'English', hint: curLang === 'en' ? '✓' : undefined, run: lang('en') },
    { id: 'lang-ja', group: t('grpLang'), menu: true, label: '日本語', hint: curLang === 'ja' ? '✓' : undefined, run: lang('ja') },

    { id: 'ws-build', group: t('grpWorkspace'), label: t('wsBuild'), hint: '1', run: () => setWorkspaceMode('build') },
    { id: 'ws-analyze', group: t('grpWorkspace'), label: t('wsAnalyze'), hint: '2', run: () => setWorkspaceMode('analyze') },
    { id: 'playtest', group: t('grpWorkspace'), label: store.isPlaytesting ? t('playtestStop') : t('playtestStart'), hint: 'Tab', run: () => (store.isPlaytesting ? vp3D.stopPlaytest() : vp3D.startPlaytest()) },
    {
      id: 'sim-patrol',
      group: t('grpWorkspace'),
      label: store.isSimulatingEnemies ? t('simPatrolStop') : t('simPatrolStart'),
      run: () => {
        store.isSimulatingEnemies = !store.isSimulatingEnemies;
        store.notify(false);
      },
    },

    { id: 'layout-split', group: t('grpLayout'), label: t('layoutSplit'), run: setLayout('split_3d_2d') },
    { id: 'layout-3d', group: t('grpLayout'), label: t('layout3D'), run: setLayout('only_3d') },
    { id: 'layout-top', group: t('grpLayout'), label: t('layoutTop'), run: setLayout('only_top') },
    { id: 'layout-sec', group: t('grpLayout'), label: t('layoutSec'), run: setLayout('only_section') },

    { id: 'undo', group: t('grpEdit'), label: t('undo'), hint: 'Ctrl Z', run: () => store.undo() },
    { id: 'redo', group: t('grpEdit'), label: t('redo'), hint: 'Ctrl Y', run: () => store.redo() },
    { id: 'frame', group: t('grpEdit'), label: t('btnFrameSel'), hint: 'F', run: () => store.requestFrameSelected() },

    { id: 'tool-select', group: t('grpTools'), label: t('toolSelect'), hint: 'Q', run: setTool('select') },
    { id: 'tool-box', group: t('grpTools'), label: t('toolBox'), hint: 'B', run: setTool('draw_box') },
    { id: 'tool-ramp', group: t('grpTools'), label: t('toolRamp'), run: setTool('draw_ramp') },
    { id: 'tool-stairs', group: t('grpTools'), label: t('toolStairs'), run: setTool('draw_stairs') },
    { id: 'tool-arch', group: t('grpTools'), label: t('toolArch'), run: setTool('draw_arch') },
    { id: 'tool-cylinder', group: t('grpTools'), label: t('toolCylinder'), run: setTool('draw_cylinder') },
    { id: 'tool-section', group: t('grpTools'), label: t('toolSection'), run: setTool('edit_section') },
    { id: 'tool-jump', group: t('grpTools'), label: t('toolJump'), run: setTool('measure_jump') },
    { id: 'tool-ruler', group: t('grpTools'), label: t('toolRuler'), run: setTool('measure_ruler') },
    { id: 'tool-poi', group: t('grpTools'), label: t('toolPOI'), run: setTool('place_poi') },
    { id: 'tool-path', group: t('grpTools'), label: t('toolPath'), run: setTool('draw_path') },
  ];
  return cmds;
}

function escapeHTML(text: string): string {
  return text.replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c]!);
}

function commandRowHTML(c: AppCommand, extraClass = ''): string {
  return `<button type="button" class="menu-item ${extraClass}" data-cmd="${c.id}" role="menuitem"><span class="menu-label">${escapeHTML(c.label)}</span>${c.hint ? `<kbd>${escapeHTML(c.hint)}</kbd>` : ''}</button>`;
}

function groupCommands(cmds: AppCommand[]): [string, AppCommand[]][] {
  const groups = new Map<string, AppCommand[]>();
  for (const c of cmds) {
    if (!groups.has(c.group)) groups.set(c.group, []);
    groups.get(c.group)!.push(c);
  }
  return Array.from(groups.entries());
}

function runCommand(id: string | undefined): void {
  const cmd = getCommands().find((c) => c.id === id);
  if (cmd) cmd.run();
}

// ---- 顶栏菜单 ----
let isAppMenuOpen = false;

function setAppMenuOpen(open: boolean): void {
  if (open === isAppMenuOpen) return;
  isAppMenuOpen = open;
  const menu = document.getElementById('app-menu')!;
  const btn = document.getElementById('btn-app-menu');
  btn?.classList.toggle('active', open);
  if (!open) {
    menu.classList.remove('open');
    return;
  }
  menu.innerHTML = groupCommands(getCommands().filter((c) => c.menu))
    .map(([group, items]) => `<div class="menu-group"><div class="menu-group-title">${group}</div>${items.map((c) => commandRowHTML(c)).join('')}</div>`)
    .join('');
  const rect = btn?.getBoundingClientRect();
  menu.style.left = `${Math.max(6, rect?.left ?? 6)}px`;
  menu.style.top = `${(rect?.bottom ?? 34) + 4}px`;
  menu.classList.add('open');
}

document.getElementById('app-menu')!.addEventListener('click', (e) => {
  const id = (e.target as HTMLElement).closest<HTMLElement>('[data-cmd]')?.dataset.cmd;
  if (!id) return;
  setAppMenuOpen(false);
  runCommand(id);
});
window.addEventListener('mousedown', (e) => {
  if (!isAppMenuOpen) return;
  const target = e.target as HTMLElement;
  if (target.closest('#app-menu') || target.closest('#btn-app-menu')) return;
  setAppMenuOpen(false);
});

// ---- 命令面板 (Ctrl+K) ----
let cmdResults: AppCommand[] = [];
let cmdActiveIndex = 0;

function isCommandPaletteOpen(): boolean {
  return document.getElementById('cmd-backdrop')!.classList.contains('open');
}

function renderCommandResults(): void {
  const input = document.getElementById('cmd-input') as HTMLInputElement;
  const list = document.getElementById('cmd-list')!;
  const tokens = input.value.toLowerCase().split(/\s+/).filter(Boolean);
  cmdResults = getCommands().filter((c) => {
    const hay = `${c.label} ${c.group} ${c.id}`.toLowerCase();
    return tokens.every((tok) => hay.includes(tok));
  });
  cmdActiveIndex = Math.min(cmdActiveIndex, Math.max(0, cmdResults.length - 1));
  if (!cmdResults.length) {
    list.innerHTML = `<div class="cmd-empty">${t('cmdEmpty')}</div>`;
    return;
  }
  let idx = 0;
  list.innerHTML = groupCommands(cmdResults)
    .map(
      ([group, items]) =>
        `<div class="menu-group"><div class="menu-group-title">${group}</div>${items
          .map((c) => commandRowHTML(c, idx++ === cmdActiveIndex ? 'active' : ''))
          .join('')}</div>`
    )
    .join('');
  // groupCommands 保持了原有顺序，面板里的键盘序号按分组后的显示顺序重排
  cmdResults = groupCommands(cmdResults).flatMap(([, items]) => items);
  list.querySelector('.menu-item.active')?.scrollIntoView({ block: 'nearest' });
}

function setCommandPaletteOpen(open: boolean): void {
  const backdrop = document.getElementById('cmd-backdrop')!;
  if (open === isCommandPaletteOpen()) return;
  backdrop.classList.toggle('open', open);
  const input = document.getElementById('cmd-input') as HTMLInputElement;
  if (open) {
    setAppMenuOpen(false);
    input.value = '';
    cmdActiveIndex = 0;
    renderCommandResults();
    input.focus();
  } else {
    input.blur();
  }
}

document.getElementById('cmd-input')!.addEventListener('input', () => {
  cmdActiveIndex = 0;
  renderCommandResults();
});
document.getElementById('cmd-input')!.addEventListener('keydown', (e) => {
  if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
    e.preventDefault();
    if (!cmdResults.length) return;
    cmdActiveIndex = (cmdActiveIndex + (e.key === 'ArrowDown' ? 1 : -1) + cmdResults.length) % cmdResults.length;
    renderCommandResults();
  } else if (e.key === 'Enter') {
    e.preventDefault();
    const cmd = cmdResults[cmdActiveIndex];
    setCommandPaletteOpen(false);
    cmd?.run();
  }
});
document.getElementById('cmd-list')!.addEventListener('click', (e) => {
  const id = (e.target as HTMLElement).closest<HTMLElement>('[data-cmd]')?.dataset.cmd;
  if (!id) return;
  setCommandPaletteOpen(false);
  runCommand(id);
});
document.getElementById('cmd-backdrop')!.addEventListener('mousedown', (e) => {
  if (e.target === e.currentTarget) setCommandPaletteOpen(false);
});
window.addEventListener('keydown', (e) => {
  if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'k' && !store.isPlaytesting) {
    e.preventDefault();
    setCommandPaletteOpen(!isCommandPaletteOpen());
  } else if (e.key === 'Escape') {
    if (isCommandPaletteOpen()) setCommandPaletteOpen(false);
    else if (isAppMenuOpen) setAppMenuOpen(false);
    else if (isCtxMenuOpen) closeContextMenu();
  }
});

// ---- 视口与物件右键上下文菜单 ----
let isCtxMenuOpen = false;
let ctxMenuActionMap = new Map<string, () => void>();

function closeContextMenu(): void {
  if (!isCtxMenuOpen) return;
  isCtxMenuOpen = false;
  ctxMenuActionMap.clear();
  document.getElementById('ctx-menu')?.classList.remove('open');
}

function openContextMenu(ev: {
  clientX: number;
  clientY: number;
  target: { kind: 'block' | 'poi'; id: string } | null;
  worldPt?: Vec3;
}): void {
  setAppMenuOpen(false);
  const menu = document.getElementById('ctx-menu')!;
  ctxMenuActionMap.clear();

  const registerAct = (key: string, fn: () => void): string => {
    ctxMenuActionMap.set(key, fn);
    return key;
  };

  const itemBtn = (key: string, label: string, hint: string | undefined, fn: () => void, danger = false): string => {
    registerAct(key, fn);
    return `<button type="button" class="menu-item" data-ctx-act="${key}" role="menuitem" ${danger ? 'style="color:#fca5a5;"' : ''}><span class="menu-label">${label}</span>${hint ? `<kbd>${hint}</kbd>` : ''}</button>`;
  };

  const blk = ev.target?.kind === 'block' ? store.doc.blocks.find((b) => b.id === ev.target!.id) : null;
  const poi = ev.target?.kind === 'poi' ? store.doc.pois.find((p) => p.id === ev.target!.id) : null;
  const wp: Vec3 = ev.worldPt ?? [0, store.creationDefaults.baseY, 0];

  if (blk) {
    const roleMeta = ROLE_META[blk.role] || ROLE_META.walkable;
    const badgeCol = blk.color || roleMeta.color;
    const quickRoles: BlockRole[] = ['walkable', 'wall', 'cover_low', 'cover_full', 'one_way_platform', 'climbable', 'hazard', 'objective'];

    menu.innerHTML = `
      <div class="ctx-menu-header">
        <span class="color-swatch" style="background:${badgeCol};width:10px;height:10px;border-radius:3px;flex-shrink:0;"></span>
        <span style="font-weight:700;color:var(--text-main);overflow:hidden;text-overflow:ellipsis;white-space:nowrap;">${escapeHTML(blk.name)}</span>
        <span style="margin-left:auto;font-size:11px;color:var(--text-muted);font-family:'JetBrains Mono',monospace;">${blk.size.join('×')}m · ${blk.floor}F</span>
      </div>
      <div class="menu-group">
        ${itemBtn('frame', t('btnFrameSel'), 'F', () => store.requestFrameSelected())}
        ${itemBtn('edit-note', t('ctxEditNote'), undefined, () => {
          store.showFloatingNoteCard = true;
          isNoteCardExpanded = true;
          renderFloatingNoteCard();
          setTimeout(() => document.getElementById('fnc-note-in')?.focus(), 30);
        })}
        ${itemBtn('dup', t('ctxDuplicate'), 'Ctrl D', () => store.duplicateSelectedBlock())}
      </div>
      <div class="menu-group">
        <div class="ctx-inline-row">
          ${(['translate', 'rotate', 'scale'] as const)
            .map((tfMode) => {
              const lbl = tfMode === 'translate' ? t('tfTranslate') : tfMode === 'rotate' ? t('tfRotate') : t('tfScale');
              const k = registerAct(`tf-${tfMode}`, () => {
                store.activeTool = 'select';
                store.transformMode = tfMode;
                store.notify(false);
              });
              return `<button type="button" class="ctx-pill ${store.transformMode === tfMode ? 'active' : ''}" data-ctx-act="${k}">${lbl}</button>`;
            })
            .join('')}
        </div>
      </div>
      <div class="menu-group">
        <div class="menu-group-title">${t('ctxQuickRole')}</div>
        <div class="ctx-role-grid">
          ${quickRoles
            .map((rKey) => {
              const rm = ROLE_META[rKey];
              const k = registerAct(`role-${rKey}`, () => {
                store.pushUndoSnapshot();
                store.updateBlockLive(blk.id, { role: rKey }, true);
              });
              return `<button type="button" class="ctx-pill ${blk.role === rKey ? 'active' : ''}" data-ctx-act="${k}" title="${roleLabel(rKey, false)}">
                <span class="color-swatch" style="background:${rm.color};width:7px;height:7px;border-radius:2px;"></span>
                <span>${roleLabel(rKey, true)}</span>
              </button>`;
            })
            .join('')}
        </div>
      </div>
      <div class="menu-group">
        <div class="menu-group-title">${t('ctxQuickFloor')}</div>
        <div class="ctx-inline-row">
          ${[-1, 0, 1, 2]
            .map((fl) => {
              const flLbl = fl === -1 ? 'B1' : `${fl + 1}F`;
              const k = registerAct(`fl-${fl}`, () => {
                store.pushUndoSnapshot();
                const dy = (fl - blk.floor) * 3.0;
                store.updateBlockLive(
                  blk.id,
                  {
                    floor: fl,
                    position: [blk.position[0], Number((blk.position[1] + dy).toFixed(2)), blk.position[2]],
                  },
                  true
                );
              });
              return `<button type="button" class="ctx-pill ${blk.floor === fl ? 'active' : ''}" data-ctx-act="${k}">${flLbl}</button>`;
            })
            .join('')}
        </div>
      </div>
      <div class="menu-group">
        ${itemBtn('mirror-x', t('macroMirrorX'), undefined, () =>
          store.dispatchAICommand({ action: 'mirror_blocks', axis: 'x', blockIds: [blk.id] })
        )}
        ${itemBtn('mirror-z', t('macroMirrorZ'), undefined, () =>
          store.dispatchAICommand({ action: 'mirror_blocks', axis: 'z', blockIds: [blk.id] })
        )}
        ${itemBtn('del', `${t('delBtn')}`, 'Del', () => store.deleteSelected(), true)}
      </div>
    `;
  } else if (poi) {
    const pm = POI_META[poi.category] || POI_META.objective;
    const isEnemy = poi.category === 'spawn_enemy' || poi.category === 'sniper_nest' || poi.category === 'boss';

    menu.innerHTML = `
      <div class="ctx-menu-header">
        <span class="color-swatch" style="background:${pm.color};width:10px;height:10px;border-radius:50%;flex-shrink:0;"></span>
        <span style="font-weight:700;color:var(--text-main);overflow:hidden;text-overflow:ellipsis;white-space:nowrap;">${escapeHTML(poi.name)}</span>
        <span style="margin-left:auto;font-size:11px;color:var(--text-muted);">${poiLabel(poi.category)}</span>
      </div>
      <div class="menu-group">
        ${itemBtn('frame', t('btnFrameSel'), 'F', () => store.requestFrameSelected())}
        ${itemBtn('edit-note', t('ctxEditNote'), undefined, () => {
          store.showFloatingNoteCard = true;
          isNoteCardExpanded = true;
          renderFloatingNoteCard();
          setTimeout(() => document.getElementById('fnc-note-in')?.focus(), 30);
        })}
        ${
          isEnemy
            ? itemBtn('add-wp', t('addWPToolBtn'), undefined, () => {
                store.activeTool = 'add_enemy_waypoint';
                store.notify(false);
              })
            : ''
        }
        ${itemBtn('toggle-vis', `${t('ctxToggleVision')} (${poi.showVision ? 'ON' : 'OFF'})`, undefined, () => {
          store.pushUndoSnapshot();
          store.updatePOILive(poi.id, { showVision: !poi.showVision }, true);
        })}
      </div>
      <div class="menu-group">
        ${itemBtn('del', `${t('delBtn')}`, 'Del', () => store.deleteSelected(), true)}
      </div>
    `;
  } else {
    menu.innerHTML = `
      <div class="ctx-menu-header">
        <span style="font-weight:700;color:var(--accent);">${t('ctxViewportTitle')}</span>
        <span style="margin-left:auto;font-size:11px;color:var(--text-muted);font-family:'JetBrains Mono',monospace;">(${wp[0]}, ${wp[1]}, ${wp[2]})</span>
      </div>
      <div class="menu-group">
        ${itemBtn('spawn-blk', t('ctxSpawnBlockHere'), 'B', () => {
          const { role, floor, height, customColor } = store.creationDefaults;
          const h =
            role === 'walkable'
              ? 0.5
              : role === 'cover_low'
              ? store.doc.metricsProfile.lowCoverHeight
              : role === 'cover_full'
              ? store.doc.metricsProfile.fullCoverHeight
              : height;
          const cy = role === 'walkable' ? Number((wp[1] - h / 2).toFixed(2)) : Number((wp[1] + h / 2).toFixed(2));
          store.dispatchAICommand({
            action: 'add_block',
            block: {
              name: `${roleLabel(role, true)}_${store.doc.blocks.length + 1}`,
              type: 'box',
              role,
              position: [wp[0], cy, wp[2]],
              size: [3, h, 3],
              rotation: [0, 0, 0],
              floor,
              color: customColor,
            },
          });
        })}
        ${itemBtn('spawn-poi', t('ctxSpawnPOIHere'), undefined, () => {
          const cat = store.creationDefaults.poiCategory || 'spawn_enemy';
          store.dispatchAICommand({
            action: 'add_poi',
            poi: {
              name: `${poiLabel(cat)}_${store.doc.pois.length + 1}`,
              category: cat,
              position: [wp[0], wp[1], wp[2]],
              yaw: 0,
              showVision: cat === 'sniper_nest' || cat === 'spawn_enemy' || cat === 'boss',
              fov: 85,
              visionRange: 20,
              eyeHeight: store.doc.metricsProfile.eyeHeight,
            },
          });
        })}
      </div>
      <div class="menu-group">
        ${itemBtn('reset-cam', t('ctxResetCamera'), undefined, () => {
          vp3D.resetCamera();
          vpTop.resetCamera();
          vpSec.resetCamera();
        })}
        ${itemBtn('playtest', store.isPlaytesting ? t('playtestStop') : t('playtestStart'), 'Tab', () =>
          store.isPlaytesting ? vp3D.stopPlaytest() : vp3D.startPlaytest()
        )}
      </div>
    `;
  }

  menu.style.left = '0px';
  menu.style.top = '0px';
  menu.classList.add('open');
  isCtxMenuOpen = true;

  const rect = menu.getBoundingClientRect();
  const maxX = Math.max(8, window.innerWidth - rect.width - 8);
  const maxY = Math.max(8, window.innerHeight - rect.height - 8);
  menu.style.left = `${Math.min(Math.max(8, ev.clientX), maxX)}px`;
  menu.style.top = `${Math.min(Math.max(8, ev.clientY), maxY)}px`;
}

document.getElementById('ctx-menu')!.addEventListener('click', (e) => {
  const btn = (e.target as HTMLElement).closest<HTMLElement>('[data-ctx-act]');
  if (!btn) return;
  const act = ctxMenuActionMap.get(btn.dataset.ctxAct!);
  closeContextMenu();
  act?.();
});

window.addEventListener('mousedown', (e) => {
  if (!isCtxMenuOpen) return;
  const target = e.target as HTMLElement;
  if (target.closest('#ctx-menu')) return;
  closeContextMenu();
});

vp3D.onContextMenu = openContextMenu;
vpTop.onContextMenu = openContextMenu;
vpSec.onContextMenu = openContextMenu;

function renderTopBar(): void {
  withFocusPreserved(document.getElementById('topbar')!, renderTopBarNow);
}

function renderTopBarNow(): void {
  const topbar = document.getElementById('topbar')!;
  const lang = getLang();
  const dim = store.getDimensionMode();

  patchTarget(topbar).html = `
    <div class="brand-group">
      <button id="btn-toggle-left-dock" class="btn btn-icon" title="${t('dockToggleTip')}">
        ${isLeftDockCollapsed ? t('dockExpandBtn') : '◀'}
      </button>
      <button id="btn-app-menu" class="btn" title="${t('menuTip')}">${iconLabel(ti('menuBtn'))}</button>
      <input id="level-name-input" class="level-title-input" type="text" value="${store.doc.metadata.name}" title="${t('lblName')}" />
      <span class="dim-badge" title="${t('grpDimension')}">${dimShortLabel(dim)}</span>
    </div>

    <div class="topbar-center">
      <div class="dim-mode-bar workspace-switch" title="${t('grpWorkspace')}">
        <button class="dim-mode-btn ${workspaceMode === 'build' ? 'active' : ''}" data-ws="build" title="${t('wsBuildTip')}">${iconLabel(ti('wsBuild'))}</button>
        <button class="dim-mode-btn ${workspaceMode === 'analyze' ? 'active' : ''}" data-ws="analyze" title="${t('wsAnalyzeTip')}">${iconLabel(ti('wsAnalyze'))}</button>
      </div>
    </div>

    <div class="topbar-right">
      <button id="btn-undo" class="btn btn-icon" title="${t('undo')} (Ctrl+Z)">${glyphIcon('↶')}</button>
      <button id="btn-redo" class="btn btn-icon" title="${t('redo')} (Ctrl+Y)">${glyphIcon('↷')}</button>
      <span class="topbar-sep"></span>
      <button id="btn-sim-patrol" class="btn btn-sim-patrol ${store.isSimulatingEnemies ? 'active' : ''}" title="${store.isSimulatingEnemies ? t('simPatrolStop') : t('simPatrolStart')}">
        ${iconLabel(store.isSimulatingEnemies ? ti('simPatrolStop') : ti('simPatrolStart'))}
      </button>
      <button id="btn-playtest" class="btn btn-playtest ${store.isPlaytesting ? 'playing' : ''}" title="${store.isPlaytesting ? t('playtestStop') : t('playtestStart')}">
        ${iconLabel(store.isPlaytesting ? ti('playtestStop') : ti('playtestStart'))}
      </button>
      <span class="topbar-sep"></span>
      <button id="btn-cmd-palette" class="btn btn-icon" title="${t('searchTip')}">${glyphIcon('🔍')}</button>
      <div id="bridge-status" class="bridge-pill dot-only ${store.bridgeConnected || store.isOnlineStaticHost() ? '' : 'offline'}" title="${store.bridgeConnected ? t('bridgeOnline') : store.isOnlineStaticHost() ? t('onlineMode') : t('bridgeOffline')}">
        <span class="dot"></span>
      </div>
      <button id="btn-focus-mode" class="btn btn-icon" title="${t('focusModeTip')}">${glyphIcon('⛶')}</button>

      <button id="btn-toggle-right-sidebar" class="btn btn-icon" title="${t('sidebarToggleTip')}">
        ${isRightSidebarCollapsed ? t('sidebarExpandBtn') : '▶'}
      </button>
    </div>
  `;

  document.getElementById('btn-toggle-left-dock')!.onclick = () => {
    isLeftDockCollapsed = !isLeftDockCollapsed;
    persistPanelToggles();
    document.getElementById('left-dock')!.classList.toggle('collapsed', isLeftDockCollapsed);
    document.getElementById('resizer-left-dock')!.style.display = isLeftDockCollapsed ? 'none' : '';
    renderTopBar();
    runEveryFrameFor(340, () => {
      vp3D.resize();
      vpTop.resize();
      vpSec.resize();
    });
  };

  document.getElementById('btn-toggle-right-sidebar')!.onclick = () => {
    isRightSidebarCollapsed = !isRightSidebarCollapsed;
    persistPanelToggles();
    document.getElementById('right-sidebar')!.classList.toggle('collapsed', isRightSidebarCollapsed);
    document.getElementById('resizer-right-sidebar')!.style.display = isRightSidebarCollapsed ? 'none' : '';
    renderTopBar();
    runEveryFrameFor(340, () => {
      vp3D.resize();
      vpTop.resize();
      vpSec.resize();
    });
  };

  topbar.querySelectorAll<HTMLButtonElement>('[data-ws]').forEach((btn) => {
    btn.onclick = () => setWorkspaceMode(btn.dataset.ws as WorkspaceMode);
  });
  document.getElementById('btn-focus-mode')!.onclick = () => setFocusMode(true);

  document.getElementById('level-name-input')!.onchange = (e) => {
    store.doc.metadata.name = (e.target as HTMLInputElement).value;
    store.notify(true);
  };

  document.getElementById('btn-app-menu')!.onclick = (e) => {
    e.stopPropagation();
    setAppMenuOpen(!isAppMenuOpen);
  };
  document.getElementById('btn-cmd-palette')!.onclick = () => setCommandPaletteOpen(true);

  document.getElementById('btn-undo')!.onclick = () => store.undo();
  document.getElementById('btn-redo')!.onclick = () => store.redo();

  const simBtn = document.getElementById('btn-sim-patrol');
  if (simBtn) {
    simBtn.onclick = () => {
      store.isSimulatingEnemies = !store.isSimulatingEnemies;
      store.notify(false);
    };
  }

  document.getElementById('btn-playtest')!.onclick = () => {
    if (store.isPlaytesting) vp3D.stopPlaytest();
    else vp3D.startPlaytest();
  };

  // Update viewport headers
  document.getElementById('vp3d-title')!.textContent = t('vp3DHeader');
  document.getElementById('btn-pip3d')!.innerHTML = iconLabel(ti('vp3DPiP'));
  document.getElementById('btn-pip3d')!.classList.toggle('on', vp3D.showPlayerPiP);
  document.getElementById('btn-clip3d')!.innerHTML = iconLabel(ti('vp3DClip'));
  document.getElementById('btn-clip3d')!.classList.toggle('on', Boolean(store.doc.sectionPlane.clip3D));
  document.getElementById('btn-reset-3d')!.textContent = t('vpResetCam');
  document.getElementById('vptop-title')!.textContent = t('vpTopHeader');
  document.getElementById('btn-reset-top')!.textContent = t('vpResetCam');
  document.getElementById('vpsec-title')!.textContent = t('vpSecHeader');
  document.getElementById('btn-flip-sec')!.innerHTML = iconLabel(ti('vpSecFlip'));
  document.getElementById('btn-reset-sec')!.textContent = t('vpResetCam');
  const shortcutsBtn = document.getElementById('btn-shortcuts');
  if (shortcutsBtn) {
    shortcutsBtn.textContent = t('shortcutsBtn');
    // 常用快捷键说明收进悬停提示，状态栏不再常驻整行文字
    shortcutsBtn.title = `${t('statusShortcuts')}\n${t('shortcutsCmd')} (?)`;
  }
  const sbToolbar = document.getElementById('sidebar-toolbar');
  if (sbToolbar) sbToolbar.title = t('cardCollapseHint');
  const btnExpandAll = document.getElementById('btn-expand-all-cards');
  if (btnExpandAll) btnExpandAll.textContent = t('expandAllBtn');
  const btnCollapseAll = document.getElementById('btn-collapse-all-cards');
  if (btnCollapseAll) btnCollapseAll.textContent = t('collapseAllBtn');
  const cmdInput = document.getElementById('cmd-input') as HTMLInputElement | null;
  if (cmdInput) cmdInput.placeholder = t('cmdPlaceholder');
  fitTopBar(true);
}

const TOPBAR_MAX_COMPACT = 4;
let topBarFitKey = '';
let topBarFitTier = 0;

/**
 * 顶栏自适应：内容放不下时逐级收紧（隐藏文字只留图标 → 下拉框缩成图标），
 * 直到单行放得下为止。按实际内容宽度判断，因此对中/英/日文案长度都成立。
 */
function fitTopBar(force = false): void {
  const topbar = document.getElementById('topbar')!;
  const applyTier = (tier: number) => {
    for (let i = 1; i <= TOPBAR_MAX_COMPACT; i++) topbar.classList.toggle(`c${i}`, i <= tier);
  };
  // 文案与宽度都没变时直接复用上次结果，避免每次重绘都强制回流
  const key = `${topbar.clientWidth}|${topbar.textContent}`;
  if (!force && key === topBarFitKey) {
    applyTier(topBarFitTier);
    return;
  }
  let tier = 0;
  for (; tier <= TOPBAR_MAX_COMPACT; tier++) {
    applyTier(tier);
    if (topbar.scrollWidth <= topbar.clientWidth + 1) break;
  }
  topBarFitKey = key;
  topBarFitTier = Math.min(tier, TOPBAR_MAX_COMPACT);
}

new ResizeObserver(() => fitTopBar()).observe(document.getElementById('topbar')!);
document.fonts?.ready.then(() => fitTopBar(true));

function renderSidebarTabs(): void {
  const tabsEl = document.getElementById('sidebar-tabs')!;
  const tabLabels: Record<SidebarTab, string> = {
    inspector: t('tabInspector'),
    outliner: t('tabOutliner'),
    audit: t('tabAudit'),
    metrics: t('tabMetrics'),
  };
  const allTabs = SIDEBAR_TABS;
  patchTarget(tabsEl).html = allTabs
    .map(
      (tab) =>
        `<button class="tab-btn ${activeSidebarTab === tab ? 'active' : ''}" data-tab="${tab}" data-key="tab-${tab}">${tabLabels[tab]}</button>`
    )
    .join('');
  tabsEl.querySelectorAll<HTMLButtonElement>('.tab-btn').forEach((btn) => {
    btn.onclick = () => {
      if (activeSidebarTab === btn.dataset.tab) return;
      activeSidebarTab = btn.dataset.tab as typeof activeSidebarTab;
      persistPanelToggles();
      renderSidebarTabs();
      renderSidebar();
      const content = document.getElementById('sidebar-content');
      if (content) staggerIn(content);
    };
  });
}

function renderLeftDock(): void {
  withFocusPreserved(document.getElementById('left-dock')!, renderLeftDockNow);
}

function renderLeftDockNow(): void {
  const dock = document.getElementById('left-dock')!;
  const tool = store.activeTool;
  const tf = store.transformMode;
  const cd = store.creationDefaults;
  // 创建参数只在使用体块绘制工具时出现；语义色板在绘制或选中体块时出现（可直接改选中体块的语义）
  const isCreating = CREATE_TOOLS.includes(tool);
  const showRoles = isCreating || Boolean(store.getSelectedBlock());

  patchTarget(dock, prepareDockMarkup).html = `
    <div class="dock-section ${collapsedDockSections.has('sec1') ? 'collapsed' : ''}" data-dock-sec="sec1" data-key="dock-sec1">
      <div class="dock-section-header">
        <span>${t('sec1Title')}</span>
        <span class="collapse-chevron">▾</span>
      </div>
      <div class="dock-section-body">
        <div class="tool-grid">
          <button class="tool-btn full ${tool === 'select' ? 'active' : ''}" data-tool="select">
            ${iconLabel(ti('toolSelect'))}
          </button>
          <button class="tool-btn ${tf === 'translate' ? 'active' : ''}" data-tf="translate">
            ${iconLabel(ti('tfTranslate'))}
          </button>
          <button class="tool-btn ${tf === 'rotate' ? 'active' : ''}" data-tf="rotate">
            ${iconLabel(ti('tfRotate'))}
          </button>
          <button class="tool-btn ${tf === 'scale' ? 'active' : ''}" data-tf="scale">
            ${iconLabel(ti('tfScale'))}
          </button>
        </div>
      </div>
    </div>

    <div class="dock-section ${collapsedDockSections.has('sec2') ? 'collapsed' : ''}" data-dock-sec="sec2" data-key="dock-sec2">
      <div class="dock-section-header">
        <span>${t('sec2Title')}</span>
        <span class="collapse-chevron">▾</span>
      </div>
      <div class="dock-section-body">
        <div class="tool-grid">
          <button class="tool-btn ${tool === 'draw_box' ? 'active' : ''}" data-tool="draw_box">
            ${iconLabel(ti('toolBox'))}
          </button>
          <button class="tool-btn ${tool === 'draw_ramp' ? 'active' : ''}" data-tool="draw_ramp">
            ${iconLabel(ti('toolRamp'))}
          </button>
          <button class="tool-btn ${tool === 'draw_stairs' ? 'active' : ''}" data-tool="draw_stairs">
            ${iconLabel(ti('toolStairs'))}
          </button>
          <button class="tool-btn ${tool === 'draw_arch' ? 'active' : ''}" data-tool="draw_arch">
            ${iconLabel(ti('toolArch'))}
          </button>
          <button class="tool-btn full ${tool === 'draw_cylinder' ? 'active' : ''}" data-tool="draw_cylinder">
            ${iconLabel(ti('toolCylinder'))}
          </button>
        </div>

        ${
          isCreating
            ? `
        <button class="btn btn-primary" id="btn-quick-spawn-3d" style="width:100%;justify-content:center;margin-top:2px;">
          ${iconLabel(ti('quickSpawn3D'))}
        </button>

        <div class="form-row" style="margin-top:2px;">
          <label>${t('floorPreset')}</label>
          <select id="dock-floor-preset">
            <option value="-1" ${cd.floor === -1 ? 'selected' : ''}>B1 (-3.0m)</option>
            <option value="0" ${cd.floor === 0 ? 'selected' : ''}>1F (±0.0m)</option>
            <option value="1" ${cd.floor === 1 ? 'selected' : ''}>2F (+3.0m)</option>
            <option value="2" ${cd.floor === 2 ? 'selected' : ''}>3F (+6.0m)</option>
          </select>
        </div>
        <div class="form-row">
          <label>${t('baseAndHeight')}</label>
          <div style="display:grid;grid-template-columns:1fr 1fr;gap:4px;">
            <input id="dock-base-y" type="number" step="0.5" value="${cd.baseY}" title="Base Y (m)" />
            <input id="dock-height" type="number" step="0.25" min="0.2" value="${cd.height}" title="Height (m)" />
          </div>
        </div>
        `
            : ''
        }
      </div>
    </div>

    ${
      showRoles
        ? `

    <div class="dock-section ${collapsedDockSections.has('sec_role') ? 'collapsed' : ''}" data-dock-sec="sec_role" data-key="dock-sec_role">
      <div class="dock-section-header">
        <span>${t('roleTitle')}</span>
        <span class="collapse-chevron">▾</span>
      </div>
      <div class="dock-section-body">
        <div class="role-chip-list">
          ${(Object.keys(ROLE_META) as BlockRole[])
            .map((roleKey) => {
              const m = ROLE_META[roleKey];
              return `
                <button class="role-chip ${cd.role === roleKey ? 'active' : ''}" data-role="${roleKey}" title="${roleLabel(roleKey, false)}">
                  <span class="color-swatch" style="background:${m.color}"></span>
                  <span>${roleLabel(roleKey, true)}</span>
                </button>
              `;
            })
            .join('')}
        </div>

        ${
          isCreating
            ? `
        <div class="dock-title" style="margin-top:4px;display:flex;justify-content:space-between;align-items:center;">
          <span>${t('customColorTitle')}</span>
          ${
            cd.customColor
              ? `<button class="chip-toggle" id="dock-clear-color" style="padding:1px 5px;font-size:11px;">${t('resetRoleColor')}</button>`
              : `<span style="font-size:11px;color:var(--text-muted);">${t('followRoleColor')}</span>`
          }
        </div>
        <div class="swatch-row">
          <input type="color" id="dock-custom-color" class="color-picker-input" value="${cd.customColor || ROLE_META[cd.role].color}" title="${L('自定义颜色', 'Custom color', 'カスタムカラー')}" />
          ${QUICK_COLOR_SWATCHES.map(
            (hex) =>
              `<span class="swatch-dot ${cd.customColor === hex ? 'active' : ''}" data-dock-swatch="${hex}" style="background:${hex}" title="${hex}"></span>`
          ).join('')}
        </div>
        `
            : ''
        }
      </div>
    </div>
    `
        : ''
    }

    <div class="dock-section ${collapsedDockSections.has('sec3') ? 'collapsed' : ''}" data-dock-sec="sec3" data-key="dock-sec3">
      <div class="dock-section-header">
        <span>${t('sec3Title')}</span>
        <span class="collapse-chevron">▾</span>
      </div>
      <div class="dock-section-body">
        <div class="tool-grid">
          <button class="tool-btn full ${tool === 'edit_section' ? 'active' : ''}" data-tool="edit_section">
            ${iconLabel(ti('toolSection'))}
          </button>
          <button class="tool-btn full ${tool === 'measure_jump' ? 'active' : ''}" data-tool="measure_jump">
            ${iconLabel(ti('toolJump'))}
          </button>
          <button class="tool-btn full ${tool === 'measure_ruler' ? 'active' : ''}" data-tool="measure_ruler">
            ${iconLabel(ti('toolRuler'))}
          </button>
          <button class="tool-btn full ${tool === 'add_enemy_waypoint' ? 'active' : ''}" data-tool="add_enemy_waypoint">
            ${iconLabel(ti('toolEnemyWP'))}
          </button>
          <button class="tool-btn ${tool === 'place_poi' ? 'active' : ''}" data-tool="place_poi">
            ${iconLabel(ti('toolPOI'))}
          </button>
          <button class="tool-btn ${tool === 'draw_path' ? 'active' : ''}" data-tool="draw_path">
            ${iconLabel(ti('toolPath'))}
          </button>
        </div>

        ${
          tool === 'place_poi'
            ? `
          <div class="form-row" style="margin-top:4px;">
            <label>POI</label>
            <select id="dock-poi-cat">
              ${(Object.keys(POI_META) as POICategory[])
                .map(
                  (k) =>
                    `<option value="${k}" ${vpTop.activePOICategory === k ? 'selected' : ''}>${POI_META[k].icon} ${poiLabel(k)}</option>`
                )
                .join('')}
            </select>
          </div>`
            : ''
        }

        ${
          tool === 'draw_path'
            ? `
          <div class="form-row" style="margin-top:4px;">
            <label>Path</label>
            <select id="dock-path-type">
              <option value="main" ${vpTop.activePathType === 'main' ? 'selected' : ''}>Golden Path</option>
              <option value="flank" ${vpTop.activePathType === 'flank' ? 'selected' : ''}>Flank Route</option>
              <option value="secret" ${vpTop.activePathType === 'secret' ? 'selected' : ''}>Secret</option>
              <option value="patrol" ${vpTop.activePathType === 'patrol' ? 'selected' : ''}>Patrol</option>
            </select>
          </div>`
            : ''
        }
      </div>
    </div>
  `;

  dock.querySelectorAll<HTMLElement>('.dock-section').forEach((secEl) => {
    const secKey = secEl.dataset.dockSec!;
    const hdr = secEl.querySelector<HTMLElement>('.dock-section-header');
    if (hdr) {
      hdr.onclick = () => {
        if (collapsedDockSections.has(secKey)) {
          collapsedDockSections.delete(secKey);
          animateCollapse(secEl, ':scope > .dock-section-body', false);
        } else {
          collapsedDockSections.add(secKey);
          animateCollapse(secEl, ':scope > .dock-section-body', true);
        }
        persistPanelToggles();
      };
    }
  });

  dock.querySelectorAll<HTMLButtonElement>('[data-tool]').forEach((btn) => {
    btn.onclick = () => {
      const nextTool = btn.dataset.tool as ActiveTool;
      if (nextTool === 'add_enemy_waypoint' && !store.getSelectedPOI()) {
        const firstEnemy = store.doc.pois.find(
          (p) => p.category === 'spawn_enemy' || p.category === 'sniper_nest' || p.category === 'boss'
        );
        if (firstEnemy) store.selection = { kind: 'poi', id: firstEnemy.id };
      }
      store.activeTool = nextTool;
      store.notify(false);
    };
  });

  dock.querySelectorAll<HTMLButtonElement>('[data-tf]').forEach((btn) => {
    btn.onclick = () => {
      store.transformMode = btn.dataset.tf as 'translate' | 'rotate' | 'scale';
      store.activeTool = 'select';
      store.notify(false);
    };
  });

  const quickSpawnBtn = document.getElementById('btn-quick-spawn-3d');
  if (quickSpawnBtn) quickSpawnBtn.onclick = () => {
    const mapType: Record<string, BlockType> = {
      draw_box: 'box',
      draw_ramp: 'ramp',
      draw_stairs: 'stairs',
      draw_arch: 'arch',
      draw_cylinder: 'cylinder',
    };
    const bType = mapType[store.activeTool] || 'box';
    const { role, floor, baseY, height } = store.creationDefaults;
    const h =
      role === 'walkable'
        ? 0.5
        : role === 'cover_low'
        ? store.doc.metricsProfile.lowCoverHeight
        : role === 'cover_full'
        ? store.doc.metricsProfile.fullCoverHeight
        : height;
    const cy = role === 'walkable' ? Number((baseY - h / 2).toFixed(2)) : Number((baseY + h / 2).toFixed(2));
    const offset = (store.doc.blocks.length % 5) * 0.5;
    store.dispatchAICommand({
      action: 'add_block',
      block: {
        name: `${ROLE_META[role].label.split(' ')[0]}_${store.doc.blocks.length + 1}`,
        type: bType,
        role,
        position: [offset, cy, offset],
        size: [4, h, 4],
        rotation: [0, 0, 0],
        floor,
        color: store.creationDefaults.customColor,
      },
    });
    store.activeTool = 'select';
    store.notify(true);
  };

  dock.querySelectorAll<HTMLButtonElement>('[data-role]').forEach((btn) => {
    btn.onclick = () => {
      const r = btn.dataset.role as BlockRole;
      store.creationDefaults.role = r;
      if (r === 'cover_low') store.creationDefaults.height = store.doc.metricsProfile.lowCoverHeight;
      if (r === 'cover_full') store.creationDefaults.height = store.doc.metricsProfile.fullCoverHeight;
      if (r === 'walkable') store.creationDefaults.height = 0.5;
      if (r === 'wall') store.creationDefaults.height = 3.0;
      const selBlk = store.getSelectedBlock();
      if (selBlk && store.activeTool === 'select') {
        store.pushUndoSnapshot();
        store.updateBlockLive(selBlk.id, { role: r }, true);
      } else {
        store.notify(false);
      }
    };
  });

  const floorPreset = document.getElementById('dock-floor-preset') as HTMLSelectElement | null;
  if (floorPreset) {
    floorPreset.onchange = () => {
      const f = Number(floorPreset.value);
      store.creationDefaults.floor = f;
      store.creationDefaults.baseY = f * 3.0;
      store.notify(false);
    };
  }

  const baseYIn = document.getElementById('dock-base-y') as HTMLInputElement | null;
  if (baseYIn) {
    baseYIn.onchange = () => {
      store.creationDefaults.baseY = Number(baseYIn.value) || 0;
    };
  }

    const heightIn = document.getElementById('dock-height') as HTMLInputElement | null;
  if (heightIn) {
    heightIn.onchange = () => {
      store.creationDefaults.height = Math.max(0.2, Number(heightIn.value) || 3);
    };
  }

  const dockColorIn = document.getElementById('dock-custom-color') as HTMLInputElement | null;
  if (dockColorIn) {
    dockColorIn.oninput = () => {
      store.creationDefaults.customColor = dockColorIn.value;
      const selBlk = store.getSelectedBlock();
      if (selBlk && store.activeTool === 'select') {
        store.updateBlockLive(selBlk.id, { color: dockColorIn.value }, true);
      } else {
        renderLeftDock();
      }
    };
  }

  const dockClearBtn = document.getElementById('dock-clear-color');
  if (dockClearBtn) {
    dockClearBtn.onclick = () => {
      store.creationDefaults.customColor = undefined;
      const selBlk = store.getSelectedBlock();
      if (selBlk && store.activeTool === 'select') {
        store.updateBlockLive(selBlk.id, { color: undefined }, true);
      }
      renderLeftDock();
    };
  }

  dock.querySelectorAll<HTMLElement>('[data-dock-swatch]').forEach((sw) => {
    sw.onclick = () => {
      const hex = sw.dataset.dockSwatch!;
      store.creationDefaults.customColor = hex;
      const selBlk = store.getSelectedBlock();
      if (selBlk && store.activeTool === 'select') {
        store.pushUndoSnapshot();
        store.updateBlockLive(selBlk.id, { color: hex }, true);
      } else {
        renderLeftDock();
      }
    };
  });

  const poiCatSel = document.getElementById('dock-poi-cat') as HTMLSelectElement | null;
  if (poiCatSel) {
    poiCatSel.onchange = () => {
      vpTop.activePOICategory = poiCatSel.value as POICategory;
    };
  }

  const pathTypeSel = document.getElementById('dock-path-type') as HTMLSelectElement | null;
  if (pathTypeSel) {
    pathTypeSel.onchange = () => {
      vpTop.activePathType = pathTypeSel.value as 'main' | 'flank' | 'secret' | 'patrol';
    };
  }

  bindNumberInputs(dock);
}

function renderOverlayBar(): void {
  const bar = document.getElementById('overlay-bar')!;
  const ov = store.overlays;

  // 渐进披露：搭建模式只露出搭建相关图层；视野/动线/跳跃/热力属于分析图层，
  // 在分析模式下直接显示，搭建模式下收进「分析图层」开关里（已开启的数量会标在上面）
  const chip = (key: keyof typeof ov, label: string) =>
    `<button class="chip-toggle ${ov[key] ? 'on' : ''}" data-ov="${key}" data-key="ov-${key}">${t(label)}</button>`;
  const analysisKeys: [keyof typeof ov, string][] = [
    ['showVisionCones', 'ovVision'],
    ['showFlowPaths', 'ovFlow'],
    ['showJumpArcs', 'ovJump'],
    ['elevationHeatmap', 'ovHeat'],
  ];
  const analysisOnCount = analysisKeys.filter(([k]) => ov[k]).length;
  const showAnalysisChips = workspaceMode === 'analyze' || isAnalysisLayersOpen;

  patchTarget(bar).html = `
    <div class="overlay-group">
      <span style="color:var(--text-muted);font-weight:600;font-size:11px;">${t('ovLabel')}</span>
      ${chip('showGrid', 'ovGrid')}
      ${chip('showDesignNotes', 'ovNotes')}
      ${chip('showScaleHuman', 'ovHuman')}
      ${
        workspaceMode === 'analyze'
          ? ''
          : `<button class="chip-toggle ghost ${isAnalysisLayersOpen ? 'open' : ''}" id="btn-analysis-layers" data-key="ov-more">${t('ovMoreAnalysis')}${analysisOnCount ? ` · ${analysisOnCount}` : ''} ${isAnalysisLayersOpen ? '‹' : '›'}</button>`
      }
      ${showAnalysisChips ? analysisKeys.map(([k, label]) => chip(k, label)).join('') : ''}
    </div>

    <div class="overlay-group">
      <span style="color:var(--text-muted);font-size:11px;">${t('snapLabel')}</span>
      <select id="snap-grid-select" class="select-pill" style="padding:2px 6px;font-size:11px;">
        <option value="0.25" ${store.doc.metadata.gridSize === 0.25 ? 'selected' : ''}>0.25m</option>
        <option value="0.5" ${store.doc.metadata.gridSize === 0.5 ? 'selected' : ''}>0.5m</option>
        <option value="1" ${store.doc.metadata.gridSize === 1 ? 'selected' : ''}>1.0m</option>
        <option value="2" ${store.doc.metadata.gridSize === 2 ? 'selected' : ''}>2.0m</option>
      </select>

      <span style="color:var(--text-muted);font-size:11px;margin-left:6px;">${t('floorFilterLabel')}</span>
      <select id="floor-filter-select" class="select-pill" style="padding:2px 6px;font-size:11px;">
        <option value="all" ${ov.floorFilter === 'all' ? 'selected' : ''}>${t('floorAll')}</option>
        <option value="-1" ${ov.floorFilter === -1 ? 'selected' : ''}>B1 (-1)</option>
        <option value="0" ${ov.floorFilter === 0 ? 'selected' : ''}>1F (0)</option>
        <option value="1" ${ov.floorFilter === 1 ? 'selected' : ''}>2F (+1)</option>
        <option value="2" ${ov.floorFilter === 2 ? 'selected' : ''}>3F (+2)</option>
      </select>

      <div class="layout-seg" role="group" aria-label="${t('grpLayout')}">
        ${(
          [
            ['split_3d_2d', '🪟', 'layoutSplit'],
            ['only_3d', '🧊', 'layout3D'],
            ['only_top', '🗺', 'layoutTop'],
            ['only_section', '✂', 'layoutSec'],
          ] as [ViewportLayout, string, string][]
        )
          .map(
            ([layout, glyph, key]) =>
              `<button class="layout-seg-btn ${store.layout === layout ? 'active' : ''}" data-layout="${layout}" data-key="layout-${layout}" title="${t(key)}">${glyphIcon(glyph)}</button>`
          )
          .join('')}
      </div>
    </div>
  `;

  const moreBtn = document.getElementById('btn-analysis-layers');
  if (moreBtn) {
    moreBtn.onclick = () => {
      isAnalysisLayersOpen = !isAnalysisLayersOpen;
      renderOverlayBar();
    };
  }

  bar.querySelectorAll<HTMLButtonElement>('[data-layout]').forEach((btn) => {
    btn.onclick = () => setViewportLayout(btn.dataset.layout as ViewportLayout);
  });

  bar.querySelectorAll<HTMLButtonElement>('[data-ov]').forEach((btn) => {
    btn.onclick = () => {
      const k = btn.dataset.ov as keyof typeof ov;
      (ov[k] as boolean) = !ov[k];
      store.notify(false);
    };
  });

  const snapSel = document.getElementById('snap-grid-select') as HTMLSelectElement;
  snapSel.onchange = () => {
    store.doc.metadata.gridSize = Number(snapSel.value);
    store.notify(true);
  };

  const floorSel = document.getElementById('floor-filter-select') as HTMLSelectElement;
  floorSel.onchange = () => {
    ov.floorFilter = floorSel.value === 'all' ? 'all' : Number(floorSel.value);
    store.notify(false);
  };
}

function renderFloatingNoteCard(): void {
  const card = document.getElementById('floating-note-card')!;
  const blk = store.getSelectedBlock();
  const poi = store.getSelectedPOI();

  if (store.isPlaytesting || (!blk && !poi) || !store.showFloatingNoteCard) {
    if (card.classList.contains('visible') && !card.classList.contains('leaving')) {
      card.classList.add('leaving');
      window.setTimeout(() => {
        if (card.classList.contains('leaving')) {
          card.classList.remove('visible', 'leaving');
        }
      }, 170);
    }
    return;
  }

  card.classList.remove('leaving');
  card.classList.add('visible');

  // 备注卡的输入框是边输入边写回 store 的；如果每次按键都重绘卡片，输入框会被替换、
  // 焦点丢失（中文输入法的候选也会被打断）。同一对象、展开状态下正在输入时保持现有 DOM。
  const cardOpen = isNoteCardOpen || isNoteCardExpanded;
  card.classList.toggle('compact', !cardOpen);
  const cardStateKey = `${blk ? 'block' : 'poi'}:${(blk || poi)!.id}:${isNoteCardExpanded ? 1 : 0}:${cardOpen ? 1 : 0}`;
  const focusedEl = document.activeElement;
  if (
    isNoteCardExpanded &&
    card.dataset.stateKey === cardStateKey &&
    focusedEl instanceof HTMLElement &&
    card.contains(focusedEl) &&
    (focusedEl.tagName === 'INPUT' || focusedEl.tagName === 'TEXTAREA')
  ) {
    return;
  }
  card.dataset.stateKey = cardStateKey;

  const allTargets = [
    ...store.doc.blocks.map((b) => ({ id: b.id, label: b.name })),
    ...store.doc.pois.map((p) => ({ id: p.id, label: p.name })),
  ];

  const obj = blk || poi!;
  const isBlk = Boolean(blk);
  const badgeColor = blk
    ? blk.color || (ROLE_META[blk.role] || ROLE_META.walkable).color
    : (POI_META[poi!.category] || POI_META.objective).color;
  const badgeText = blk
    ? roleLabel(blk.role, true)
    : poiLabel(poi!.category);
  const linkedTarget = obj.linkedId ? allTargets.find((tItem) => tItem.id === obj.linkedId) : null;

  patchTarget(card).html = `
    <div class="fnc-header">
      <div class="fnc-title">
        <span class="fnc-role-badge" style="background:${badgeColor};">${badgeText}</span>
        <span class="fnc-name">${obj.name}</span>
        ${
          obj.designTag
            ? `<span style="font-size:11px;padding:1px 6px;border-radius:99px;background:rgba(56,189,248,0.2);border:1px solid var(--accent);color:#e0f2fe;">${presetTagLabel(obj.designTag)}</span>`
            : ''
        }
      </div>
      <div style="display:flex;gap:4px;align-items:center;flex-shrink:0;">
        ${
          isNoteCardExpanded
            ? `<button class="chip-toggle on" id="fnc-toggle-edit-btn">${t('fncDone')}</button>`
            : cardOpen
            ? `<button class="chip-toggle" id="fnc-toggle-edit-btn">${t('fncEdit')}</button>
               <button class="chip-toggle" id="fnc-open-btn" title="${t('fncCollapse')}">▾</button>`
            : `<button class="chip-toggle ${obj.notes ? '' : 'muted'}" id="fnc-open-btn">${obj.notes ? t('fncNotes') : t('fncAddNote')}</button>`
        }
        <button class="chip-toggle" id="fnc-close-btn" title="${L('取消选中', 'Deselect', '選択解除')}">✕</button>
      </div>
    </div>

    ${
      !cardOpen
        ? ''
        : !isNoteCardExpanded
        ? `
      <div class="fnc-summary-line">
        ${
          obj.notes
            ? `<div><b>${L('设计思路', 'Design intent', '設計意図')}：</b>${obj.notes}</div>`
            : `<div style="color:var(--text-muted);">${t('fncEmpty')}</div>`
        }
        ${
          obj.mechanicsTip || linkedTarget
            ? `<div style="margin-top:2px;font-size:11px;color:#93c5fd;display:flex;gap:10px;flex-wrap:wrap;">
                ${obj.mechanicsTip ? `<span><b>${L('机制', 'Mechanic', 'ギミック')}：</b>${obj.mechanicsTip}</span>` : ''}
                ${linkedTarget ? `<span style="color:#d8b4fe;"><b>${L('联动', 'Linked', '連動')}：</b>➔ ${linkedTarget.label}</span>` : ''}
              </div>`
            : ''
        }
      </div>
    `
        : `
      <div style="font-size:11px;color:#38bdf8;font-weight:600;margin-top:2px;">${L('设计定位', 'Design role', '設計上の役割')}</div>
      <div class="design-tag-chips">
        ${DESIGN_TAG_PRESETS.map(
          (p) => `
          <button class="design-tag-chip ${obj.designTag === presetTagLabel(p.tag) ? 'active' : ''}" data-fnc-tag="${presetTagLabel(p.tag)}" data-fnc-note="${presetTagNote(p.tag, p.defaultNote)}">
            ${presetTagLabel(p.tag)}
          </button>
        `
        ).join('')}
      </div>

      <div class="form-row" style="grid-template-columns: 68px 1fr;">
        <label>${L('定位标签', 'Tag', 'タグ')}</label>
        <input type="text" id="fnc-tag-in" placeholder="${L('例如：视觉引导地标', 'e.g. Landmark', '例：ランドマーク')}" value="${obj.designTag || ''}" />
      </div>
      <div class="form-row" style="grid-template-columns: 68px 1fr;align-items:flex-start;">
        <label style="padding-top:4px;">${L('设计思路', 'Intent', '設計意図')}</label>
        <textarea id="fnc-note-in" rows="2" placeholder="${L('这是什么？为什么放在这里？', 'What is this and why is it here?', 'これは何か、なぜここにあるのか')}" style="min-height:42px;">${obj.notes || ''}</textarea>
      </div>
      <div class="form-row" style="grid-template-columns: 68px 1fr;">
        <label>${L('玩法提示', 'Mechanic', 'ギミック')}</label>
        <input type="text" id="fnc-tip-in" placeholder="${L('例如：可翻越', 'e.g. Vaultable', '例：乗り越え可能')}" value="${obj.mechanicsTip || ''}" />
      </div>
      <div class="form-row" style="grid-template-columns: 68px 1fr;">
        <label>${L('机关联动', 'Link', '連動')}</label>
        <select id="fnc-link-in">
          <option value="">${L('无', 'None', 'なし')}</option>
          ${allTargets
            .filter((tItem) => tItem.id !== obj.id)
            .map((tItem) => `<option value="${tItem.id}" ${obj.linkedId === tItem.id ? 'selected' : ''}>➔ ${tItem.label}</option>`)
            .join('')}
        </select>
      </div>
    `
    }
  `;

  const fncEditBtn = document.getElementById('fnc-toggle-edit-btn');
  if (fncEditBtn) {
    fncEditBtn.onclick = () => {
      isNoteCardExpanded = !isNoteCardExpanded;
      if (isNoteCardExpanded) isNoteCardOpen = true;
      renderFloatingNoteCard();
    };
  }
  const fncOpenBtn = document.getElementById('fnc-open-btn');
  if (fncOpenBtn) {
    fncOpenBtn.onclick = () => {
      if (!cardOpen && !obj.notes) {
        // 还没有备注：直接进入编辑
        isNoteCardOpen = true;
        isNoteCardExpanded = true;
      } else {
        isNoteCardOpen = !cardOpen;
      }
      renderFloatingNoteCard();
    };
  }

  document.getElementById('fnc-close-btn')!.onclick = () => {
    store.setSelection(null);
  };

  if (isNoteCardExpanded) {
    const updateObj = (patch: Record<string, unknown>) => {
      if (blk) store.updateBlockLive(blk.id, patch, true);
      else if (poi) store.updatePOILive(poi.id, patch, true);
    };

    card.querySelectorAll<HTMLButtonElement>('[data-fnc-tag]').forEach((btn) => {
      btn.onclick = () => {
        store.pushUndoSnapshot();
        const tag = btn.dataset.fncTag!;
        const defNote = btn.dataset.fncNote!;
        updateObj({
          designTag: tag,
          // 读取最新的备注（卡片在输入期间不重绘，闭包里的 obj 可能是旧快照）
          notes: (() => {
            const cur = blk ? store.getSelectedBlock() : store.getSelectedPOI();
            const curNotes = cur?.notes ?? obj.notes;
            return curNotes && curNotes.trim().length > 0 ? curNotes : defNote;
          })(),
        });
        renderFloatingNoteCard();
        renderSidebar();
      };
    });

    const tagIn = document.getElementById('fnc-tag-in') as HTMLInputElement;
    const noteIn = document.getElementById('fnc-note-in') as HTMLTextAreaElement;
    const tipIn = document.getElementById('fnc-tip-in') as HTMLInputElement;
    const linkIn = document.getElementById('fnc-link-in') as HTMLSelectElement;

    tagIn.oninput = () => updateObj({ designTag: tagIn.value });
    noteIn.oninput = () => updateObj({ notes: noteIn.value });
    tipIn.oninput = () => updateObj({ mechanicsTip: tipIn.value });
    linkIn.onchange = () => {
      store.pushUndoSnapshot();
      updateObj({ linkedId: linkIn.value || undefined });
      renderFloatingNoteCard();
      renderSidebar();
    };
  }
}

function renderSidebar(): void {
  withFocusPreserved(document.getElementById('sidebar-content')!, renderSidebarNow);
}

function renderSidebarNow(): void {
  const container = document.getElementById('sidebar-content')!;
  if (activeSidebarTab === 'inspector') {
    renderInspectorTab(container);
  } else if (activeSidebarTab === 'outliner') {
    renderOutlinerTab(container);
  } else if (activeSidebarTab === 'metrics') {
    renderMetricsTab(container);
  } else {
    renderAuditTab(container);
    bindAnalysisToolCards(container);
  }
  enhanceCollapsibleCards(container);
  bindNumberInputs(container);
  enhanceRangeInputs(container);

  const btnExpandAll = document.getElementById('btn-expand-all-cards');
  const btnCollapseAll = document.getElementById('btn-collapse-all-cards');
  if (btnExpandAll) {
    btnExpandAll.onclick = () => {
      container.querySelectorAll<HTMLElement>('.panel-card').forEach((c) => {
        if (c.dataset.cardKey) collapsedCards.delete(c.dataset.cardKey);
        if (c.classList.contains('collapsed')) animateCollapse(c, ':scope > .card-body', false);
      });
      persistPanelToggles();
    };
  }
  if (btnCollapseAll) {
    btnCollapseAll.onclick = () => {
      container.querySelectorAll<HTMLElement>('.panel-card').forEach((c) => {
        if (c.dataset.cardKey) collapsedCards.add(c.dataset.cardKey);
        if (!c.classList.contains('collapsed')) animateCollapse(c, ':scope > .card-body', true);
      });
      persistPanelToggles();
    };
  }
}

function renderInspectorTab(container: HTMLElement): void {
  const blk = store.getSelectedBlock();
  const poi = store.getSelectedPOI();
  // 未选中时显示关卡概览，而不是一段操作说明
  const floors = Array.from(new Set(store.doc.blocks.map((b) => b.floor))).sort((a, b) => a - b);
  let selectionCardHTML = `
    <div class="panel-card">
      <div class="card-title"><span>${t('levelOverviewTitle')}</span></div>
      <div class="overview-grid">
        <span>${t('lblName')}</span><b>${escapeHTML(store.doc.metadata.name)}</b>
        <span>${t('grpDimension')}</span><b>${dimShortLabel(store.getDimensionMode())}</b>
        <span>${t('ovBlocks')}</span><b>${store.doc.blocks.length}</b>
        <span>${t('ovPois')}</span><b>${store.doc.pois.length}</b>
        <span>${t('ovFloors')}</span><b>${floors.length ? floors.map(floorLabel).join(' / ') : '—'}</b>
      </div>
      <div class="empty-hint">${t('noSelectionShort')}</div>
    </div>
  `;

  if (blk) {
    const slopeDeg =
      blk.type === 'ramp' || blk.type === 'stairs'
        ? ((Math.atan2(blk.size[1], blk.size[2]) * 180) / Math.PI).toFixed(1)
        : null;
    selectionCardHTML = `
      <div class="panel-card">
        <div class="card-title">
          <span>${t('blockProps')} (${blk.id})</span>
          <div style="display:flex;gap:4px;">
            <button class="btn" id="ins-frame-blk" title="${t('frameShort')} (F)">${glyphIcon('🎯')}</button>
            <button class="btn" id="ins-dup-blk">${t('dupBtn')}</button>
            <button class="btn" id="ins-del-blk" style="color:#fca5a5;">${t('delBtn')}</button>
          </div>
        </div>
        <div class="form-row">
          <label>${t('lblName')}</label>
          <input type="text" id="ins-blk-name" value="${blk.name}" />
        </div>
        <div class="form-row">
          <label>${t('lblType')}</label>
          <select id="ins-blk-type">
            ${(
              [
                ['box', 'toolBox'],
                ['ramp', 'toolRamp'],
                ['stairs', 'toolStairs'],
                ['arch', 'toolArch'],
                ['cylinder', 'toolCylinder'],
              ] as [BlockType, string][]
            )
              .map(
                ([v, key]) =>
                  `<option value="${v}" ${blk.type === v ? 'selected' : ''}>${t(key).replace(/\s*\([A-Z]\)$/, '')}</option>`
              )
              .join('')}
          </select>
        </div>
        <div class="form-row">
          <label>${t('lblRole')}</label>
          <select id="ins-blk-role">
            ${(Object.keys(ROLE_META) as BlockRole[])
              .map(
                (r) =>
                  `<option value="${r}" ${blk.role === r ? 'selected' : ''}>${roleLabel(r, false)}</option>`
              )
              .join('')}
          </select>
        </div>
        <div class="form-row">
          <label>${t('lblFloor')}</label>
          <input type="number" id="ins-blk-floor" step="1" value="${blk.floor}" />
        </div>
        <div class="form-row">
          <label>${t('lblPos')}</label>
          <div class="vec3-inputs">
            <input type="number" step="0.25" id="ins-pos-x" value="${blk.position[0]}" title="X" />
            <input type="number" step="0.25" id="ins-pos-y" value="${blk.position[1]}" title="Y" />
            <input type="number" step="0.25" id="ins-pos-z" value="${blk.position[2]}" title="Z" />
          </div>
        </div>
        <div class="form-row">
          <label>${t('lblSize')}</label>
          <div class="vec3-inputs">
            <input type="number" step="0.25" min="0.2" id="ins-size-x" value="${blk.size[0]}" title="W" />
            <input type="number" step="0.25" min="0.2" id="ins-size-y" value="${blk.size[1]}" title="H" />
            <input type="number" step="0.25" min="0.2" id="ins-size-z" value="${blk.size[2]}" title="D" />
          </div>
        </div>
        <div class="form-row">
          <label>${t('lblRot')}</label>
          <div class="vec3-inputs">
            <input type="number" step="5" id="ins-rot-x" value="${blk.rotation[0]}" />
            <input type="number" step="15" id="ins-rot-y" value="${blk.rotation[1]}" />
            <input type="number" step="5" id="ins-rot-z" value="${blk.rotation[2]}" />
          </div>
        </div>
        ${
          slopeDeg
            ? `<div style="font-size:12px;color:${
                Number(slopeDeg) > store.doc.metricsProfile.maxSlopeAngle ? '#ef4444' : '#38bdf8'
              };">${t('slopeLbl')} <b>${slopeDeg}°</b> / ${t('slopeMax')} ${store.doc.metricsProfile.maxSlopeAngle}°</div>`
            : ''
        }
        <div class="form-row">
          <label>${t('lblColor')}</label>
          <div style="display:flex;flex-direction:column;gap:5px;">
            <div style="display:flex;align-items:center;gap:6px;">
              <input type="color" id="ins-blk-color" class="color-picker-input" value="${blk.color || ROLE_META[blk.role].color}" />
              <span style="font-family:'JetBrains Mono',monospace;font-size:11px;color:var(--text-muted);">${blk.color || t('defaultRoleColor')}</span>
              ${
                blk.color
                  ? `<button class="chip-toggle" id="ins-blk-color-reset" style="margin-left:auto;">${t('resetDefaultBtn')}</button>`
                  : ''
              }
            </div>
            <div class="swatch-row">
              ${QUICK_COLOR_SWATCHES.map(
                (hex) =>
                  `<span class="swatch-dot ${blk.color === hex ? 'active' : ''}" data-ins-swatch="${hex}" style="background:${hex}" title="${hex}"></span>`
              ).join('')}
            </div>
          </div>
        </div>
        <div class="form-row">
          <label>${t('lblNotes')}</label>
          <input type="text" id="ins-blk-notes" value="${blk.notes || ''}" />
        </div>
      </div>
    `;
  } else if (poi) {
    const isPlayerSpawn = poi.category === 'spawn_player';
    const mp = store.doc.metricsProfile;
    const ec: EnemyAIConfig = poi.enemyConfig || {
      patrolMode: 'loop',
      waypoints: [],
      autoPathfind: true,
      patrolSpeed: 2.6,
      chaseSpeed: 5.5,
      hearingRange: 7.0,
      targetId: 'poi_spawn_player',
    };

    const targetPOI =
      store.doc.pois.find((p) => p.id === ec.targetId) ||
      store.doc.pois.find((p) => p.category === 'spawn_player');
    const det = !isPlayerSpawn && targetPOI ? evaluateEnemyDetection(poi, targetPOI.position, store.doc) : null;

    let patrolTotalDist = 0;
    if (!isPlayerSpawn && ec.waypoints.length >= 2) {
      for (let i = 0; i < ec.waypoints.length - 1; i++) {
        const seg = ec.autoPathfind
          ? computeEnemyPathAStar(ec.waypoints[i], ec.waypoints[i + 1], store.doc)
          : [ec.waypoints[i], ec.waypoints[i + 1]];
        for (let k = 0; k < seg.length - 1; k++) {
          patrolTotalDist += Math.hypot(seg[k + 1][0] - seg[k][0], seg[k + 1][2] - seg[k][2]);
        }
      }
    }

    const playerRig = isPlayerSpawn ? computePlayerCameraRig(poi.position, poi.yaw, mp, store.doc.blocks) : null;
    const playerTargets = isPlayerSpawn ? evaluatePlayerVisionTargets(poi, store.doc) : [];

    selectionCardHTML = `
      <div class="panel-card">
        <div class="card-title">
          <span>POI (${poi.id})</span>
          <div style="display:flex;gap:4px;">
            <button class="btn" id="ins-frame-poi" title="${t('frameShort')} (F)">${glyphIcon('🎯')}</button>
            <button class="btn" id="ins-del-poi" style="color:#fca5a5;">${t('delBtn')}</button>
          </div>
        </div>
        <div class="form-row">
          <label>${t('lblName')}</label>
          <input type="text" id="ins-poi-name" value="${poi.name}" />
        </div>
        <div class="form-row">
          <label>${t('lblType')}</label>
          <select id="ins-poi-cat">
            ${(Object.keys(POI_META) as POICategory[])
              .map(
                (k) =>
                  `<option value="${k}" ${poi.category === k ? 'selected' : ''}>${POI_META[k].icon} ${poiLabel(k)}</option>`
              )
              .join('')}
          </select>
        </div>
        <div class="form-row">
          <label>${t('lblPos')}</label>
          <div class="vec3-inputs">
            <input type="number" step="0.5" id="ins-poi-x" value="${poi.position[0]}" />
            <input type="number" step="0.25" id="ins-poi-y" value="${poi.position[1]}" />
            <input type="number" step="0.5" id="ins-poi-z" value="${poi.position[2]}" />
          </div>
        </div>
        <div class="form-row">
          <label>Yaw (°)</label>
          <input type="number" step="5" id="ins-poi-yaw" value="${poi.yaw}" />
        </div>
        <div class="form-row">
          <label>LOS Vision</label>
          <input type="checkbox" id="ins-poi-vision" ${poi.showVision ? 'checked' : ''} style="width:16px;height:16px;" />
        </div>
        <div class="form-row">
          <label>FOV / Range</label>
          <div style="display:grid;grid-template-columns:1fr 1fr;gap:4px;">
            <input type="number" step="5" id="ins-poi-fov" value="${poi.fov}" />
            <input type="number" step="1" id="ins-poi-range" value="${poi.visionRange}" />
          </div>
        </div>
      </div>

      ${
        isPlayerSpawn && playerRig
          ? `
        <!-- Player Camera Settings & Player Vision Settings Panel -->
        <div class="panel-card" style="border-color:rgba(56,189,248,0.5);">
          <div class="card-title">
            <span style="color:#38bdf8;">${t('playerCamVisionTitle')}</span>
          </div>
          <div class="form-row">
            <label>${t('camModeLbl')}</label>
            <select id="ins-pcam-mode">
              <option value="fps" ${(mp.cameraMode ?? 'tps') === 'fps' ? 'selected' : ''}>${L('FPS 第一人称', 'FPS (first person)', 'FPS（一人称）')}</option>
              <option value="tps" ${(mp.cameraMode ?? 'tps') === 'tps' ? 'selected' : ''}>${L('TPS 第三人称', 'TPS (third person)', 'TPS（三人称）')}</option>
              <option value="topdown" ${(mp.cameraMode ?? 'tps') === 'topdown' ? 'selected' : ''}>${L('俯视', 'Top-down', '見下ろし')}</option>
              <option value="side_2d" ${(mp.cameraMode ?? 'tps') === 'side_2d' ? 'selected' : ''}>${L('2D 横版', '2D side-scroller', '2D 横スクロール')}</option>
            </select>
          </div>
          <div class="form-row">
            <label>${t('camFovLbl')}</label>
            <input type="number" step="2" min="35" max="120" id="ins-pcam-fov" value="${mp.cameraFov ?? 68}" />
          </div>
          <div class="form-row">
            <label>${t('camDistLbl')}</label>
            <input type="number" step="0.2" min="0" max="20" id="ins-pcam-dist" value="${mp.cameraDistance ?? 3.2}" />
          </div>
          <div class="form-row">
            <label>${t('camOffsetYLbl')}</label>
            <div style="display:grid;grid-template-columns:1fr 1fr;gap:4px;">
              <input type="number" step="0.05" id="ins-pcam-offy" value="${mp.cameraOffsetY ?? mp.eyeHeight}" title="Pivot Y (m)" />
              <input type="number" step="0.05" id="ins-pcam-shoulder" value="${mp.cameraShoulderOffset ?? 0.45}" title="Shoulder Offset X (m)" />
            </div>
          </div>
          <div class="form-row">
            <label>${t('camPitchLbl')}</label>
            <input type="number" step="2" min="-80" max="45" id="ins-pcam-pitch" value="${mp.cameraPitch ?? -10}" />
          </div>
          <div class="form-row">
            <label>${t('camCollLbl')}</label>
            <input type="checkbox" id="ins-pcam-coll" ${(mp.cameraCollision ?? true) ? 'checked' : ''} />
          </div>
          <div class="form-row">
            <label>${t('showCamFrustumLbl')}</label>
            <input type="checkbox" id="ins-pcam-frustum" ${(mp.showPlayerCameraFrustum ?? true) ? 'checked' : ''} />
          </div>
          <div class="form-row">
            <label>${t('showPlayerVisLbl')}</label>
            <input type="checkbox" id="ins-pvis-show" ${(mp.showPlayerVision ?? true) ? 'checked' : ''} />
          </div>
          <div class="form-row">
            <label>${t('playerVisFovLbl')}</label>
            <div style="display:grid;grid-template-columns:1fr 1fr;gap:4px;">
              <input type="number" step="5" min="30" max="170" id="ins-pvis-fov" value="${mp.playerVisionFov ?? 95}" title="Player Vision FOV (°)" />
              <input type="number" step="1" min="5" max="80" id="ins-pvis-range" value="${mp.playerVisionRange ?? 26}" title="Player Vision Range (m)" />
            </div>
          </div>
          <div class="form-row">
            <label>${t('playerPeriphLbl')}</label>
            <input type="number" step="0.5" min="0" max="25" id="ins-pvis-periph" value="${mp.playerPeripheralRange ?? 5.0}" />
          </div>

          <div style="font-size:11px;color:#cbd5e1;background:var(--bg-1);padding:6px;border-radius:4px;line-height:1.45;">
            <div><b>${L('相机机位', 'Camera position', 'カメラ位置')}</b>: (${playerRig.actualCamPos.join(', ')}) · ${L('臂长', 'Arm', 'アーム長')} <b>${playerRig.effectiveDistance}m</b> / ${playerRig.idealDistance}m</div>
            ${
              playerRig.springArmClipped
                ? `<div style="color:#f59e0b;">⚠ ${L('弹簧臂被', 'Spring arm blocked by', 'スプリングアームが')}「<b>${playerRig.clippedByBlockName}</b>」${L('遮挡，已自动前移', '; moved forward', 'に遮られたため前進')}</div>`
                : `<div style="color:#86efac;">✓ ${L('弹簧臂无遮挡', 'Spring arm clear', 'スプリングアームに遮蔽なし')}</div>`
            }
            <div style="margin-top:4px;padding-top:4px;border-top:1px solid var(--border);">
              <b>${L('出生点视野目标', 'Targets visible from spawn', 'スポーン地点からの視認対象')} (${playerTargets.length})</b>:
              ${playerTargets
                .map(
                  (pt) =>
                    `<div style="color:${
                      pt.status === 'visible'
                        ? '#22c55e'
                        : pt.status === 'peripheral'
                        ? '#38bdf8'
                        : pt.status === 'occluded'
                        ? '#f59e0b'
                        : '#94a3b8'
                    };">• ${pt.name}: ${tx(pt.statusLabel)}</div>`
                )
                .join('')}
            </div>
          </div>
        </div>
      `
          : `
        <!-- Enemy Patrol Waypoints, A* Pathfinding & Target Detection Panel -->
        <div class="panel-card" style="border-color:rgba(244,63,94,0.45);">
          <div class="card-title">
            <span style="color:#fda4af;">${t('enemyAITitle')}</span>
          </div>
          <div class="form-row">
            <label>${t('patrolModeLbl')}</label>
            <select id="ins-ec-mode">
              <option value="stationary" ${ec.patrolMode === 'stationary' ? 'selected' : ''}>${L('定点防守', 'Stationary', '定点防衛')}</option>
              <option value="loop" ${ec.patrolMode === 'loop' ? 'selected' : ''}>${L('循环巡逻', 'Loop', 'ループ巡回')}</option>
              <option value="pingpong" ${ec.patrolMode === 'pingpong' ? 'selected' : ''}>${L('往返巡逻', 'Ping-pong', '往復巡回')}</option>
            </select>
          </div>
          <div class="form-row">
            <label>${t('autoPathLbl')}</label>
            <input type="checkbox" id="ins-ec-astar" ${ec.autoPathfind ? 'checked' : ''} style="width:16px;height:16px;" />
          </div>
          <div class="form-row">
            <label>${t('patrolSpeedLbl')}</label>
            <div style="display:grid;grid-template-columns:1fr 1fr;gap:4px;">
              <input type="number" step="0.2" id="ins-ec-pspd" value="${ec.patrolSpeed}" title="Patrol m/s" />
              <input type="number" step="0.2" id="ins-ec-cspd" value="${ec.chaseSpeed}" title="Chase m/s" />
            </div>
          </div>
          <div class="form-row">
            <label>${t('hearingRangeLbl')}</label>
            <input type="number" step="0.5" min="0" id="ins-ec-hear" value="${ec.hearingRange}" />
          </div>
          <div class="form-row">
            <label>${t('targetIdLbl')}</label>
            <select id="ins-ec-target">
              ${store.doc.pois
                .filter((p) => p.id !== poi.id)
                .map(
                  (p) =>
                    `<option value="${p.id}" ${ec.targetId === p.id ? 'selected' : ''}>${p.name} (${p.id})</option>`
                )
                .join('')}
            </select>
          </div>

          <div style="display:flex;gap:5px;margin-top:2px;">
            <button class="btn ${store.activeTool === 'add_enemy_waypoint' ? 'active' : 'btn-primary'}" id="btn-ins-add-wp" style="flex:1;justify-content:center;">
              ${t('addWPToolBtn')}
            </button>
            <button class="btn" id="btn-ins-clear-wp" style="color:#fca5a5;">${t('clearWPBtn')}</button>
          </div>

          <div style="font-size:11px;color:#cbd5e1;background:var(--bg-1);padding:6px;border-radius:4px;line-height:1.45;">
            <div><b>${L('巡逻点', 'Waypoints', '巡回ポイント')} (${ec.waypoints.length})</b> · ${L('巡逻总程', 'Total route', '巡回距離')}: <b>${patrolTotalDist.toFixed(1)}m</b> (${(patrolTotalDist / Math.max(0.5, ec.patrolSpeed)).toFixed(1)}s)</div>
            <div style="display:flex;flex-wrap:wrap;gap:4px;margin-top:4px;">
              ${ec.waypoints
                .map(
                  (wp, idx) => `
                  <span class="chip-toggle" style="display:inline-flex;align-items:center;gap:4px;">
                    W${idx + 1}(${wp[0]},${wp[1]},${wp[2]})
                    <b data-del-wp="${idx}" style="color:#f87171;cursor:pointer;">×</b>
                  </span>
                `
                )
                .join('')}
            </div>
            ${
              det
                ? `<div style="margin-top:6px;padding-top:5px;border-top:1px solid var(--border);color:${
                    det.status === 'detected_visual' ? '#ef4444' : det.status === 'detected_hearing' ? '#f59e0b' : '#22c55e'
                  };">
                    <b>${L('索敌判定', 'Detection', '索敵判定')} (${targetPOI?.name})</b>: ${tx(det.statusLabel)} (${det.distance}m)<br/>
                    <b>${L('追击距离', 'Chase distance', '追跡距離')}</b>: <b>${det.chaseDistance}m</b> (<b>${det.chaseTimeSec}s</b>)
                  </div>`
                : ''
            }
          </div>
        </div>
      `
      }
    `;
  }

  patchTarget(container, prepareSidebarMarkup).html = selectionCardHTML;

  if (blk) {
    const bindBlkPatch = (id: string, fn: (val: string) => Partial<typeof blk & object>) => {
      const el = document.getElementById(id) as HTMLInputElement | HTMLSelectElement | null;
      if (!el) return;
      el.onchange = () => {
        store.pushUndoSnapshot();
        store.updateBlockLive(blk.id, fn(el.value), true);
      };
    };
    bindBlkPatch('ins-blk-name', (v) => ({ name: v }));
    bindBlkPatch('ins-blk-type', (v) => ({ type: v as BlockType }));
    bindBlkPatch('ins-blk-role', (v) => ({ role: v as BlockRole }));
    bindBlkPatch('ins-blk-floor', (v) => ({ floor: Number(v) || 0 }));
    bindBlkPatch('ins-blk-notes', (v) => ({ notes: v }));

    const updateVec = () => {
      const px = Number((document.getElementById('ins-pos-x') as HTMLInputElement).value) || 0;
      const py = Number((document.getElementById('ins-pos-y') as HTMLInputElement).value) || 0;
      const pz = Number((document.getElementById('ins-pos-z') as HTMLInputElement).value) || 0;
      const sx = Math.max(0.2, Number((document.getElementById('ins-size-x') as HTMLInputElement).value) || 1);
      const sy = Math.max(0.2, Number((document.getElementById('ins-size-y') as HTMLInputElement).value) || 1);
      const sz = Math.max(0.2, Number((document.getElementById('ins-size-z') as HTMLInputElement).value) || 1);
      const rx = Number((document.getElementById('ins-rot-x') as HTMLInputElement).value) || 0;
      const ry = Number((document.getElementById('ins-rot-y') as HTMLInputElement).value) || 0;
      const rz = Number((document.getElementById('ins-rot-z') as HTMLInputElement).value) || 0;
      store.updateBlockLive(blk.id, { position: [px, py, pz], size: [sx, sy, sz], rotation: [rx, ry, rz] }, true);
    };
    ['ins-pos-x', 'ins-pos-y', 'ins-pos-z', 'ins-size-x', 'ins-size-y', 'ins-size-z', 'ins-rot-x', 'ins-rot-y', 'ins-rot-z'].forEach(
      (id) => {
        const el = document.getElementById(id);
        if (el) el.oninput = updateVec;
      }
    );

    document.getElementById('ins-frame-blk')!.onclick = () => store.requestFrameSelected();
    document.getElementById('ins-dup-blk')!.onclick = () => store.duplicateSelectedBlock();
    document.getElementById('ins-del-blk')!.onclick = () => store.deleteSelected();

    const blkColIn = document.getElementById('ins-blk-color') as HTMLInputElement | null;
    if (blkColIn) {
      blkColIn.oninput = () => {
        store.updateBlockLive(blk.id, { color: blkColIn.value }, true);
      };
    }

    const blkColReset = document.getElementById('ins-blk-color-reset');
    if (blkColReset) {
      blkColReset.onclick = () => {
        store.pushUndoSnapshot();
        store.updateBlockLive(blk.id, { color: undefined }, true);
      };
    }

    container.querySelectorAll<HTMLElement>('[data-ins-swatch]').forEach((sw) => {
      sw.onclick = () => {
        store.pushUndoSnapshot();
        store.updateBlockLive(blk.id, { color: sw.dataset.insSwatch }, true);
      };
    });
  }

  if (poi) {
    const isPlayerSpawn = poi.category === 'spawn_player';
    const updatePOI = () => {
      const name = (document.getElementById('ins-poi-name') as HTMLInputElement).value;
      const category = (document.getElementById('ins-poi-cat') as HTMLSelectElement).value as POICategory;
      const px = Number((document.getElementById('ins-poi-x') as HTMLInputElement).value) || 0;
      const py = Number((document.getElementById('ins-poi-y') as HTMLInputElement).value) || 0;
      const pz = Number((document.getElementById('ins-poi-z') as HTMLInputElement).value) || 0;
      const yaw = Number((document.getElementById('ins-poi-yaw') as HTMLInputElement).value) || 0;
      const showVision = (document.getElementById('ins-poi-vision') as HTMLInputElement).checked;
      const fov = Number((document.getElementById('ins-poi-fov') as HTMLInputElement).value) || 90;
      const visionRange = Number((document.getElementById('ins-poi-range') as HTMLInputElement).value) || 20;

      if (isPlayerSpawn) {
        const mp = store.doc.metricsProfile;
        mp.cameraMode = (document.getElementById('ins-pcam-mode') as HTMLSelectElement).value as PlayerCameraMode;
        mp.cameraFov = Number((document.getElementById('ins-pcam-fov') as HTMLInputElement).value) || 68;
        mp.cameraDistance = Number((document.getElementById('ins-pcam-dist') as HTMLInputElement).value) || 0;
        mp.cameraOffsetY = Number((document.getElementById('ins-pcam-offy') as HTMLInputElement).value) || 1.65;
        mp.cameraShoulderOffset = Number((document.getElementById('ins-pcam-shoulder') as HTMLInputElement).value) || 0;
        mp.cameraPitch = Number((document.getElementById('ins-pcam-pitch') as HTMLInputElement).value) || 0;
        mp.cameraCollision = (document.getElementById('ins-pcam-coll') as HTMLInputElement).checked;
        mp.showPlayerCameraFrustum = (document.getElementById('ins-pcam-frustum') as HTMLInputElement).checked;
        mp.showPlayerVision = (document.getElementById('ins-pvis-show') as HTMLInputElement).checked;
        mp.playerVisionFov = Number((document.getElementById('ins-pvis-fov') as HTMLInputElement).value) || 95;
        mp.playerVisionRange = Number((document.getElementById('ins-pvis-range') as HTMLInputElement).value) || 26;
        mp.playerPeripheralRange = Number((document.getElementById('ins-pvis-periph') as HTMLInputElement).value) || 0;

        store.updatePOILive(
          poi.id,
          {
            name,
            category,
            position: [px, py, pz],
            yaw,
            showVision: mp.showPlayerVision,
            fov: mp.playerVisionFov,
            visionRange: mp.playerVisionRange,
          },
          true
        );
        if (!isScrubbingNumber) renderSidebar();
        return;
      }

      const existingEC: EnemyAIConfig = poi.enemyConfig || {
        patrolMode: 'loop',
        waypoints: [structuredClone(poi.position)],
        autoPathfind: true,
        patrolSpeed: 2.6,
        chaseSpeed: 5.5,
        hearingRange: 7.0,
        targetId: 'poi_spawn_player',
      };

      const patrolMode = (document.getElementById('ins-ec-mode') as HTMLSelectElement).value as EnemyAIConfig['patrolMode'];
      const autoPathfind = (document.getElementById('ins-ec-astar') as HTMLInputElement).checked;
      const patrolSpeed = Number((document.getElementById('ins-ec-pspd') as HTMLInputElement).value) || 2.5;
      const chaseSpeed = Number((document.getElementById('ins-ec-cspd') as HTMLInputElement).value) || 5.5;
      const hearingRange = Number((document.getElementById('ins-ec-hear') as HTMLInputElement).value) || 0;
      const targetId = (document.getElementById('ins-ec-target') as HTMLSelectElement).value;

      store.updatePOILive(
        poi.id,
        {
          name,
          category,
          position: [px, py, pz],
          yaw,
          showVision,
          fov,
          visionRange,
          enemyConfig: {
            ...existingEC,
            patrolMode,
            autoPathfind,
            patrolSpeed,
            chaseSpeed,
            hearingRange,
            targetId,
          },
        },
        true
      );
      if (!isScrubbingNumber) renderSidebar();
    };

    [
      'ins-poi-name',
      'ins-poi-cat',
      'ins-poi-x',
      'ins-poi-y',
      'ins-poi-z',
      'ins-poi-yaw',
      'ins-poi-vision',
      'ins-poi-fov',
      'ins-poi-range',
      'ins-ec-mode',
      'ins-ec-astar',
      'ins-ec-pspd',
      'ins-ec-cspd',
      'ins-ec-hear',
      'ins-ec-target',
      'ins-pcam-mode',
      'ins-pcam-fov',
      'ins-pcam-dist',
      'ins-pcam-offy',
      'ins-pcam-shoulder',
      'ins-pcam-pitch',
      'ins-pcam-coll',
      'ins-pcam-frustum',
      'ins-pvis-show',
      'ins-pvis-fov',
      'ins-pvis-range',
      'ins-pvis-periph',
    ].forEach((id) => {
      const el = document.getElementById(id) as HTMLInputElement | null;
      if (el) {
        el.onchange = updatePOI;
        if (el.type === 'number') el.oninput = updatePOI;
      }
    });

    document.getElementById('ins-frame-poi')!.onclick = () => store.requestFrameSelected();
    document.getElementById('ins-del-poi')!.onclick = () => store.deleteSelected();

    const addWpBtn = document.getElementById('btn-ins-add-wp');
    if (addWpBtn) {
      addWpBtn.onclick = () => {
        store.activeTool = store.activeTool === 'add_enemy_waypoint' ? 'select' : 'add_enemy_waypoint';
        store.notify(false);
      };
    }

    const clearWpBtn = document.getElementById('btn-ins-clear-wp');
    if (clearWpBtn) {
      clearWpBtn.onclick = () => {
        if (!poi.enemyConfig) return;
        store.pushUndoSnapshot();
        poi.enemyConfig.waypoints = [structuredClone(poi.position)];
        store.notify(true);
      };
    }

    container.querySelectorAll<HTMLElement>('[data-del-wp]').forEach((btn) => {
      btn.onclick = () => {
        const idx = Number(btn.dataset.delWp);
        if (!poi.enemyConfig) return;
        store.pushUndoSnapshot();
        poi.enemyConfig.waypoints.splice(idx, 1);
        store.notify(true);
      };
    });
  }

}


/** 分析页顶部：视线标尺列表 + 断面 A—A' 参数（原先挤在属性页里） */
function analysisToolCardsHTML(): string {
  const sightlines = store.doc.sightlines || [];
  const sec = store.doc.sectionPlane;
  return `
    <div class="panel-card">
      <div class="card-title">
        <span>${t('sightlineListTitle')} (${sightlines.length})</span>
        <button class="btn" id="btn-start-ruler-tool" style="padding:2px 7px;font-size:11px;">${t('addSightlineBtn')}</button>
      </div>
      ${
        sightlines.length === 0
          ? `<div style="font-size:11px;color:var(--text-muted);">${t('sightlineEmptyHint')}</div>`
          : sightlines
              .map((s) => {
                const { from, to, fromLabel, toLabel } = resolveSightlineEndpoints(s, store.doc);
                const res = raycastLevel3D(from, to, store.doc.blocks);
                return `
                  <div class="issue-item ${!res.blocked ? 'info' : 'error'}" style="padding:5px 7px;">
                    <div style="display:flex;justify-content:space-between;align-items:center;">
                      <span style="font-weight:600;">${fromLabel} → ${toLabel} (${res.distance}m)</span>
                      <button class="chip-toggle" data-del-sightline="${s.id}" style="color:#fca5a5;">×</button>
                    </div>
                    <div style="font-size:11px;color:${!res.blocked ? '#86efac' : '#fca5a5'};">
                      ${!res.blocked ? t('losClear') : `✖ ${L('被', 'Blocked by', '')}「${res.hitBlockName}」${L('遮挡', '', 'に遮られている')} (${res.hitDistance}m)`}
                    </div>
                  </div>
                `;
              })
              .join('')
      }
    </div>

    <div class="panel-card">
      <div class="card-title">
        <span>${t('secCardTitle')}</span>
      </div>
      <div class="form-row">
        <label>${t('secStart')}</label>
        <div style="display:grid;grid-template-columns:1fr 1fr;gap:4px;">
          <input type="number" step="0.5" id="sec-start-x" value="${sec.start[0]}" />
          <input type="number" step="0.5" id="sec-start-z" value="${sec.start[1]}" />
        </div>
      </div>
      <div class="form-row">
        <label>${t('secEnd')}</label>
        <div style="display:grid;grid-template-columns:1fr 1fr;gap:4px;">
          <input type="number" step="0.5" id="sec-end-x" value="${sec.end[0]}" />
          <input type="number" step="0.5" id="sec-end-z" value="${sec.end[1]}" />
        </div>
      </div>
      <div class="form-row">
        <label>${t('secDepth')}</label>
        <input type="number" step="1" min="1" max="50" id="sec-slab" value="${sec.slabDepth}" />
      </div>
      <div style="display:flex;gap:5px;">
        <button class="btn" id="sec-align-x" style="flex:1;justify-content:center;">${t('secAlignX')}</button>
        <button class="btn" id="sec-align-z" style="flex:1;justify-content:center;">${t('secAlignZ')}</button>
      </div>
    </div>

  `;
}

function bindAnalysisToolCards(container: HTMLElement): void {
  document.getElementById('btn-start-ruler-tool')!.onclick = () => {
    store.activeTool = 'measure_ruler';
    store.notify(false);
  };

  container.querySelectorAll<HTMLButtonElement>('[data-del-sightline]').forEach((btn) => {
    btn.onclick = () => {
      store.dispatchAICommand({ action: 'delete_sightline', id: btn.dataset.delSightline! });
    };
  });

  const updateSec = () => {
    const sx = Number((document.getElementById('sec-start-x') as HTMLInputElement).value) || 0;
    const sz = Number((document.getElementById('sec-start-z') as HTMLInputElement).value) || 0;
    const ex = Number((document.getElementById('sec-end-x') as HTMLInputElement).value) || 0;
    const ez = Number((document.getElementById('sec-end-z') as HTMLInputElement).value) || 0;
    const slab = Number((document.getElementById('sec-slab') as HTMLInputElement).value) || 8;
    store.doc.sectionPlane.start = [sx, sz];
    store.doc.sectionPlane.end = [ex, ez];
    store.doc.sectionPlane.slabDepth = slab;
    store.notifyViewportsOnly(true);
  };
  ['sec-start-x', 'sec-start-z', 'sec-end-x', 'sec-end-z', 'sec-slab'].forEach((id) => {
    const el = document.getElementById(id);
    if (el) el.oninput = updateSec;
  });

  document.getElementById('sec-align-x')!.onclick = () => {
    store.dispatchAICommand({ action: 'set_section', section: { start: [-15, 0], end: [15, 0] } });
  };
  document.getElementById('sec-align-z')!.onclick = () => {
    store.dispatchAICommand({ action: 'set_section', section: { start: [0, 15], end: [0, -15] } });
  };

}

/** 大纲页：场景中全部体块与标记点 */
function renderOutlinerTab(container: HTMLElement): void {
  patchTarget(container, prepareSidebarMarkup).html = `
    <div class="panel-card">
      <div class="card-title">
        <span>${t('outlinerTitle')} (${store.doc.blocks.length})</span>
        <button class="btn" id="btn-clear-all" style="color:#fca5a5;padding:2px 6px;font-size:11px;">${t('clearSceneBtn')}</button>
      </div>
      <div class="outliner-list" id="outliner-list">
        ${store.doc.blocks
          .map((b) => {
            const m = ROLE_META[b.role] || ROLE_META.walkable;
            const isSel = store.selection?.kind === 'block' && store.selection.id === b.id;
            return `
              <div class="outliner-item ${isSel ? 'selected' : ''}" data-sel-kind="block" data-sel-id="${b.id}">
                <div style="display:flex;align-items:center;gap:6px;">
                  <span class="color-swatch" style="background:${b.color || m.color}"></span>
                  <span>${b.name}</span>
                </div>
                <span style="color:var(--text-muted);font-family:'JetBrains Mono',monospace;font-size:11px;">
                  ${floorLabel(b.floor)} · ${b.size[0]}×${b.size[1]}×${b.size[2]}
                </span>
              </div>
            `;
          })
          .join('')}
        ${store.doc.pois
          .map((p) => {
            const m = POI_META[p.category] || POI_META.objective;
            const isSel = store.selection?.kind === 'poi' && store.selection.id === p.id;
            return `
              <div class="outliner-item ${isSel ? 'selected' : ''}" data-sel-kind="poi" data-sel-id="${p.id}">
                <div style="display:flex;align-items:center;gap:6px;">
                  <span class="color-swatch" style="background:${m.color}"></span>
                  <span class="poi-mark">${glyphIcon('📍')}</span><span>${p.name}</span>
                </div>
                <span style="color:var(--text-muted);font-size:11px;">${p.enemyConfig ? 'A*' : ''} ${p.showVision ? 'LOS' : ''}</span>
              </div>
            `;
          })
          .join('')}
      </div>
    </div>
  `;

  document.getElementById('btn-clear-all')!.onclick = () => {
    store.dispatchAICommand({ action: 'clear_all' });
  };

  container.querySelectorAll<HTMLElement>('[data-sel-id]').forEach((item) => {
    item.onclick = () => {
      const kind = item.dataset.selKind as 'block' | 'poi';
      const id = item.dataset.selId!;
      store.setSelection({ kind, id });
    };
    item.ondblclick = () => {
      const kind = item.dataset.selKind as 'block' | 'poi';
      const id = item.dataset.selId!;
      store.setSelection({ kind, id });
      store.requestFrameSelected();
    };
    item.oncontextmenu = (e) => {
      e.preventDefault();
      const kind = item.dataset.selKind as 'block' | 'poi';
      const id = item.dataset.selId!;
      store.setSelection({ kind, id });
      openContextMenu({ clientX: e.clientX, clientY: e.clientY, target: { kind, id } });
    };
  });
}

function renderMetricsTab(container: HTMLElement): void {
  const m = store.doc.metricsProfile;

  const sliderRow = (
    labelKey: string,
    id: string,
    val: number,
    min: number,
    max: number,
    step: number
  ) => `
    <div class="form-row" style="grid-template-columns: 90px 1fr 68px;">
      <label>${t(labelKey)}</label>
      <input type="range" id="${id}-rng" min="${min}" max="${max}" step="${step}" value="${val}" style="accent-color:var(--accent);cursor:pointer;" />
      <input type="number" id="${id}-num" min="${min}" max="${max}" step="${step}" value="${val}" />
    </div>
  `;

  patchTarget(container, prepareSidebarMarkup).html = `
    <div class="panel-card">
      <div class="card-title" title="${t('metricsPresetHint')}"><span>${t('metricsPresetTitle')}</span></div>
      <div class="card-body-plain">
      <select id="metrics-preset-select" title="${t('metricsPresetHint')}">
        <option value="">${L('选择预设', 'Choose a preset', 'プリセットを選択')}</option>
        ${Object.entries(METRICS_PRESETS)
          .map(
            ([key, val]) =>
              `<option value="${key}" ${m.presetName === val.presetName ? 'selected' : ''}>${tx(val.presetName)}</option>`
          )
          .join('')}
      </select>
      <div class="form-row">
        <label>${t('camModeLbl')}</label>
        <select id="m-cam-mode">
          ${(
            [
              ['fps', 'FPS', L('第一人称', 'First person', '一人称')],
              ['tps', 'TPS', L('第三人称', 'Third person', '三人称')],
              ['topdown', 'Top-Down', L('俯视', 'Top-down', '見下ろし')],
              ['side_2d', 'Side-Scroller', L('横版', 'Side-scroller', '横スクロール')],
            ] as [string, string, string][]
          )
            .map(
              ([v, en, zh]) =>
                `<option value="${v}" ${(m.cameraMode ?? 'tps') === v ? 'selected' : ''}>${getLang() === 'en' ? en : zh}</option>`
            )
            .join('')}
        </select>
      </div>
      ${sliderRow('camFovLbl', 'm-cam-fov', m.cameraFov ?? 68, 35, 120, 1)}
      ${sliderRow('camDistLbl', 'm-cam-dist', m.cameraDistance ?? 3.2, 0, 18, 0.2)}
      ${sliderRow('mRun', 'm-run', m.runSpeed, 2, 22, 0.2)}
      ${sliderRow('mJumpH', 'm-jmp-h', m.jumpHeight, 0.4, 8.0, 0.1)}
      ${sliderRow('mJumpD', 'm-jmp-d', m.jumpDistance, 1.0, 16.0, 0.2)}
      <div id="live-jump-feedback" class="live-feedback"></div>
      </div>
    </div>

    <details class="dev-section">
      <summary>${t('metricsAdvanced')}</summary>
    <div class="panel-card">
      <div class="card-title"><span>${t('playerCamVisionTitle')}</span></div>
      ${sliderRow('camOffsetYLbl', 'm-cam-offy', m.cameraOffsetY ?? m.eyeHeight, 0.5, 3.0, 0.05)}
      ${sliderRow('camShoulderLbl', 'm-cam-shld', m.cameraShoulderOffset ?? 0.45, -1.5, 1.5, 0.05)}
      ${sliderRow('camPitchLbl', 'm-cam-pitch', m.cameraPitch ?? -10, -75, 45, 1)}
      <div class="form-row">
        <label>${t('camCollLbl')}</label>
        <input type="checkbox" id="m-cam-coll" ${(m.cameraCollision ?? true) ? 'checked' : ''} />
      </div>
      <div class="form-row">
        <label>${t('showCamFrustumLbl')}</label>
        <input type="checkbox" id="m-cam-frust" ${(m.showPlayerCameraFrustum ?? true) ? 'checked' : ''} />
      </div>
      <div class="form-row">
        <label>${t('showPlayerVisLbl')}</label>
        <input type="checkbox" id="m-pvis-show" ${(m.showPlayerVision ?? true) ? 'checked' : ''} />
      </div>
      ${sliderRow('playerVisFovLbl', 'm-pvis-fov', m.playerVisionFov ?? 95, 30, 160, 2)}
      ${sliderRow('playerVisRangeLbl', 'm-pvis-rng', m.playerVisionRange ?? 26, 5, 60, 1)}
      ${sliderRow('playerPeriphLbl', 'm-pvis-periph', m.playerPeripheralRange ?? 5.0, 0, 20, 0.5)}
    </div>

    <div class="panel-card">
      <div class="card-title"><span>${t('movJumpTitle')}</span></div>
      ${sliderRow('mWalk', 'm-walk', m.walkSpeed, 1, 15, 0.2)}
      ${sliderRow('mDoubleH', 'm-djmp-h', m.doubleJumpHeight, 0.8, 14.0, 0.2)}
      ${sliderRow('mDoubleD', 'm-djmp-d', m.doubleJumpDistance, 2.0, 24.0, 0.2)}
      ${sliderRow('mGravity', 'm-grav', m.gravity, 4.0, 35.0, 0.5)}
      ${sliderRow('mSlope', 'm-slope', m.maxSlopeAngle, 15, 75, 1)}
    </div>

    <div class="panel-card">
      <div class="card-title"><span>${t('charCoverTitle')}</span></div>
      ${sliderRow('mHeight', 'm-height', m.playerHeight, 0.8, 3.5, 0.05)}
      ${sliderRow('mRadius', 'm-radius', m.playerRadius, 0.2, 1.2, 0.05)}
      ${sliderRow('mCrouch', 'm-crouch', m.crouchHeight, 0.4, 2.0, 0.05)}
      ${sliderRow('mEye', 'm-eye', m.eyeHeight, 0.6, 3.2, 0.05)}
      ${sliderRow('mLowCov', 'm-low-cov', m.lowCoverHeight, 0.5, 2.0, 0.05)}
      ${sliderRow('mFullCov', 'm-full-cov', m.fullCoverHeight, 1.2, 3.5, 0.05)}
    </div>
    </details>
  `;

  const updateLiveJumpFeedback = () => {
    const fb = document.getElementById('live-jump-feedback');
    if (!fb) return;
    const mp = store.doc.metricsProfile;
    const dynFlatSpan =
      mp.jumpDistance *
      Math.max(0.15, mp.runSpeed / 7.0) *
      Math.sqrt(18.0 / Math.max(2.0, mp.gravity)) *
      Math.sqrt(Math.max(0.15, mp.jumpHeight / 1.6));
    const lines = [
      `<div style="color:var(--text-main);">${L('平地单跳极限跨距', 'Max flat jump span', '平地ジャンプ最大距離')} <b style="color:#22c55e;">${dynFlatSpan.toFixed(2)}m</b></div>`,
    ];
    for (const j of store.doc.jumps) {
      const ev = evaluateJumpLink(j.from, j.to, mp, store.doc.blocks);
      const c =
        ev.status === 'safe'
          ? '#22c55e'
          : ev.status === 'stretch'
          ? '#f59e0b'
          : ev.status === 'double_jump'
          ? '#38bdf8'
          : '#ef4444';
      lines.push(
        `<div style="color:${c};">• ${j.name}: ${L('目标', 'Target', '目標')} ${ev.horizontalDist}m / ${L('可达', 'Reach', '到達')} ${ev.effectiveMaxDistSingle}m → <b>${tx(ev.statusLabel)}</b></div>`
      );
    }
    fb.innerHTML = lines.join('');
  };

  updateLiveJumpFeedback();

  const presetSel = document.getElementById('metrics-preset-select') as HTMLSelectElement;
  presetSel.onchange = () => {
    const p = METRICS_PRESETS[presetSel.value];
    if (p) {
      store.dispatchAICommand({ action: 'update_metrics', metrics: structuredClone(p) });
    }
  };

  const bindLiveMetric = (id: string, key: keyof typeof m) => {
    const rng = document.getElementById(`${id}-rng`) as HTMLInputElement | null;
    const num = document.getElementById(`${id}-num`) as HTMLInputElement | null;
    if (!rng || !num) return;

    const applyVal = (v: number) => {
      if (isNaN(v)) return;
      (store.doc.metricsProfile[key] as number) = v;
      store.notifyViewportsOnly(true);
      updateLiveJumpFeedback();
    };

    rng.oninput = () => {
      num.value = rng.value;
      applyVal(Number(rng.value));
    };
    num.oninput = () => {
      rng.value = num.value;
      applyVal(Number(num.value));
    };
  };

  bindLiveMetric('m-walk', 'walkSpeed');
  bindLiveMetric('m-run', 'runSpeed');
  bindLiveMetric('m-jmp-h', 'jumpHeight');
  bindLiveMetric('m-jmp-d', 'jumpDistance');
  bindLiveMetric('m-djmp-h', 'doubleJumpHeight');
  bindLiveMetric('m-djmp-d', 'doubleJumpDistance');
  bindLiveMetric('m-grav', 'gravity');
  bindLiveMetric('m-slope', 'maxSlopeAngle');
  bindLiveMetric('m-height', 'playerHeight');
  bindLiveMetric('m-radius', 'playerRadius');
  bindLiveMetric('m-crouch', 'crouchHeight');
  bindLiveMetric('m-eye', 'eyeHeight');
  bindLiveMetric('m-low-cov', 'lowCoverHeight');
  bindLiveMetric('m-full-cov', 'fullCoverHeight');
  bindLiveMetric('m-cam-fov', 'cameraFov');
  bindLiveMetric('m-cam-dist', 'cameraDistance');
  bindLiveMetric('m-cam-offy', 'cameraOffsetY');
  bindLiveMetric('m-cam-shld', 'cameraShoulderOffset');
  bindLiveMetric('m-cam-pitch', 'cameraPitch');
  bindLiveMetric('m-pvis-fov', 'playerVisionFov');
  bindLiveMetric('m-pvis-rng', 'playerVisionRange');
  bindLiveMetric('m-pvis-periph', 'playerPeripheralRange');

  const camModeSel = document.getElementById('m-cam-mode') as HTMLSelectElement | null;
  if (camModeSel) {
    camModeSel.onchange = () => {
      const mode = camModeSel.value as PlayerCameraMode;
      store.doc.metricsProfile.cameraMode = mode;
      if (mode === 'fps') {
        store.doc.metricsProfile.cameraDistance = 0;
        store.doc.metricsProfile.cameraShoulderOffset = 0;
        store.doc.metricsProfile.cameraPitch = 0;
      } else if (mode === 'tps' && (store.doc.metricsProfile.cameraDistance ?? 0) < 0.5) {
        store.doc.metricsProfile.cameraDistance = 3.2;
        store.doc.metricsProfile.cameraShoulderOffset = 0.45;
        store.doc.metricsProfile.cameraPitch = -10;
      } else if (mode === 'topdown') {
        store.doc.metricsProfile.cameraDistance = 11.0;
        store.doc.metricsProfile.cameraShoulderOffset = 0;
        store.doc.metricsProfile.cameraPitch = -48;
      }
      store.notify(true);
    };
  }

  const bindBoolMetric = (id: string, key: 'cameraCollision' | 'showPlayerCameraFrustum' | 'showPlayerVision') => {
    const el = document.getElementById(id) as HTMLInputElement | null;
    if (!el) return;
    el.onchange = () => {
      store.doc.metricsProfile[key] = el.checked;
      store.notifyViewportsOnly(true);
    };
  };
  bindBoolMetric('m-cam-coll', 'cameraCollision');
  bindBoolMetric('m-cam-frust', 'showPlayerCameraFrustum');
  bindBoolMetric('m-pvis-show', 'showPlayerVision');
}

function renderAuditTab(container: HTMLElement): void {
  const audit = auditLevel(store.doc);
  const beats = audit.pacingBeats || [];
  const tLinks = resolveTriggerLinks(store.doc);

  // Build SVG Pacing & Tension Curve
  const svgW = 300;
  const svgH = 115;
  const padL = 24;
  const padR = 10;
  const padT = 12;
  const padB = 20;
  const plotW = svgW - padL - padR;
  const plotH = svgH - padT - padB;

  const tensionPts = beats
    .map((b, idx) => {
      const x = padL + (idx / Math.max(1, beats.length - 1)) * plotW;
      const y = padT + (1 - b.tension / 100) * plotH;
      return `${x.toFixed(1)},${y.toFixed(1)}`;
    })
    .join(' ');

  const safetyPts = beats
    .map((b, idx) => {
      const x = padL + (idx / Math.max(1, beats.length - 1)) * plotW;
      const y = padT + (1 - b.safety / 100) * plotH;
      return `${x.toFixed(1)},${y.toFixed(1)}`;
    })
    .join(' ');

  const annotatedBlocks = store.doc.blocks.filter((b) => b.designTag || b.notes || b.mechanicsTip || b.linkedId);
  const annotatedPOIs = store.doc.pois.filter((p) => p.designTag || p.notes || p.mechanicsTip || p.linkedId);

  patchTarget(container, prepareSidebarMarkup).html = `
    ${analysisToolCardsHTML()}
    <div class="panel-card">
      <div class="card-title"><span>${t('auditStatsTitle')}</span></div>
      <div class="stat-grid">
        <div class="stat-box">
          <div class="stat-label">${t('statWalkArea')}</div>
          <div class="stat-val">${audit.totalWalkableArea} ㎡</div>
        </div>
        <div class="stat-box">
          <div class="stat-label">${t('statCoverRatio')}</div>
          <div class="stat-val">${audit.totalCoverLength}m (${audit.coverToAreaRatio}%)</div>
        </div>
        <div class="stat-box">
          <div class="stat-label">${t('statMainPath')}</div>
          <div class="stat-val">${audit.mainPathDistance} m</div>
        </div>
        <div class="stat-box">
          <div class="stat-label">${t('statRunWalkTime')}</div>
          <div class="stat-val">${audit.estimatedRunTimeSec}s / ${audit.estimatedWalkTimeSec}s</div>
        </div>
      </div>
      <div style="font-size:12px;color:var(--text-muted);margin-top:4px;">
        ${L('高差范围', 'Elevation span', '高低差')}: <b>${audit.elevationSpan[0]}m ~ +${audit.elevationSpan[1]}m</b> · ${L('机关联动', 'Links', '連動数')}: <b>${tLinks.length}</b>
      </div>
    </div>

    <!-- Pacing & Intensity Curve Card -->
    <div class="panel-card" style="border-color:rgba(244,63,94,0.45);">
      <div class="card-title">
        <span>${t('pacingCurveTitle')}</span>
      </div>
      <svg viewBox="0 0 ${svgW} ${svgH}" style="width:100%;height:auto;background:#070b14;border:1px solid var(--border);border-radius:6px;">
        <line x1="${padL}" y1="${padT + plotH * 0.25}" x2="${svgW - padR}" y2="${padT + plotH * 0.25}" stroke="#1e293b" stroke-dasharray="2,2" />
        <line x1="${padL}" y1="${padT + plotH * 0.5}" x2="${svgW - padR}" y2="${padT + plotH * 0.5}" stroke="#1e293b" stroke-dasharray="2,2" />
        <line x1="${padL}" y1="${padT + plotH * 0.75}" x2="${svgW - padR}" y2="${padT + plotH * 0.75}" stroke="#1e293b" stroke-dasharray="2,2" />
        <text x="4" y="${padT + 6}" fill="#94a3b8" font-size="8">100</text>
        <text x="8" y="${padT + plotH / 2 + 3}" fill="#94a3b8" font-size="8">50</text>
        <text x="12" y="${padT + plotH}" fill="#94a3b8" font-size="8">0</text>
        <polyline fill="none" stroke="#22c55e" stroke-width="1.8" stroke-dasharray="3,2" points="${safetyPts}" />
        <polyline fill="none" stroke="#f43f5e" stroke-width="2.4" points="${tensionPts}" />
        ${beats
          .map((b, idx) => {
            const x = padL + (idx / Math.max(1, beats.length - 1)) * plotW;
            const y = padT + (1 - b.tension / 100) * plotH;
            return `<circle cx="${x.toFixed(1)}" cy="${y.toFixed(1)}" r="2.6" fill="#f43f5e"><title>${b.progressPct}%: ${tx(b.beatLabel)} (${L('烈度', 'Tension', '緊張度')} ${b.tension} / ${L('安全', 'Safety', '安全度')} ${b.safety})</title></circle>`;
          })
          .join('')}
        <text x="${padL}" y="${svgH - 5}" fill="#f43f5e" font-size="8.5" font-weight="bold">━ ${L('战斗烈度', 'Tension', '緊張度')}</text>
        <text x="${padL + 132}" y="${svgH - 5}" fill="#22c55e" font-size="8.5" font-weight="bold">┅ ${L('安全度', 'Safety', '安全度')}</text>
      </svg>
      <div style="font-size:11px;color:#cbd5e1;line-height:1.45;">
        ${tx(audit.pacingVerdict)}
      </div>
    </div>

    <!-- Annotated Objects & Design Rationale Summary Table -->
    <div class="panel-card" style="border-color:rgba(250,204,21,0.4);">
      <div class="card-title">
        <span>${t('notesSummaryTitle')} (${annotatedBlocks.length + annotatedPOIs.length})</span>
        <button class="btn" id="btn-export-md-doc" style="padding:2px 7px;font-size:11px;color:#fde047;">${t('exportMdShortBtn')}</button>
      </div>
      ${
        annotatedBlocks.length + annotatedPOIs.length === 0
          ? `<div style="font-size:11px;color:var(--text-muted);">${L('选中体块或标记点后，可在左下角备注卡中添加设计备注。', 'Select a block or marker to add design notes in the note card.', 'ブロックやマーカーを選択すると、左下のメモカードで設計メモを追加できます。')}</div>`
          : `<div style="display:flex;flex-direction:column;gap:4px;max-height:210px;overflow-y:auto;">
              ${annotatedBlocks
                .map(
                  (b) => `
                <div class="issue-item info" data-focus-kind="block" data-focus-id="${b.id}" style="padding:5px 7px;">
                  <div style="display:flex;justify-content:space-between;align-items:center;">
                    <span style="font-weight:700;color:#f8fafc;">${b.name}</span>
                    ${b.designTag ? `<span style="font-size:11px;background:rgba(250,204,21,0.2);color:#fde047;padding:1px 5px;border-radius:4px;">${presetTagLabel(b.designTag)}</span>` : ''}
                  </div>
                  ${b.notes ? `<div style="font-size:11px;color:#cbd5e1;">${b.notes}</div>` : ''}
                  ${b.mechanicsTip ? `<div style="font-size:11px;color:#38bdf8;">${b.mechanicsTip}</div>` : ''}
                </div>
              `
                )
                .join('')}
              ${annotatedPOIs
                .map(
                  (p) => `
                <div class="issue-item info" data-focus-kind="poi" data-focus-id="${p.id}" style="padding:5px 7px;border-left-color:#a855f7;">
                  <div style="display:flex;justify-content:space-between;align-items:center;">
                    <span style="font-weight:700;color:#f8fafc;">${p.name}</span>
                    ${p.designTag ? `<span style="font-size:11px;background:rgba(168,85,247,0.25);color:#e9d5ff;padding:1px 5px;border-radius:4px;">${presetTagLabel(p.designTag)}</span>` : ''}
                  </div>
                  ${p.notes ? `<div style="font-size:11px;color:#cbd5e1;">${p.notes}</div>` : ''}
                  ${p.mechanicsTip ? `<div style="font-size:11px;color:#38bdf8;">${p.mechanicsTip}</div>` : ''}
                </div>
              `
                )
                .join('')}
            </div>`
      }
    </div>

    <div class="panel-card">
      <div class="card-title">
        <span>${t('jumpListTitle')} (${store.doc.jumps.length})</span>
      </div>
      ${
        store.doc.jumps.length === 0
          ? `<div style="color:var(--text-muted);font-size:12px;">${L('用左侧「跳跃标尺」在两个平台之间拖拽即可添加。', 'Use the Jump Ruler tool on the left to drag between two platforms.', '左の「ジャンプ定規」で 2 つの足場の間をドラッグして追加します。')}</div>`
          : store.doc.jumps
              .map((j) => {
                const ev = evaluateJumpLink(j.from, j.to, store.doc.metricsProfile, store.doc.blocks);
                return `
                  <div class="issue-item ${ev.status === 'safe' ? 'info' : ev.status === 'stretch' ? '' : 'error'}">
                    <div style="display:flex;justify-content:space-between;font-weight:600;">
                      <span>${j.name}</span>
                      <button class="chip-toggle" data-del-jump="${j.id}">${t('delBtn')}</button>
                    </div>
                    <div style="font-size:11px;color:var(--text-muted);">${tx(ev.statusLabel)} — ${tx(ev.reason)}</div>
                  </div>
                `;
              })
              .join('')
      }
    </div>

    <div class="panel-card">
      <div class="card-title">
        <span>${t('auditIssuesTitle')} (${audit.issues.length})</span>
      </div>
      ${
        audit.issues.length === 0
          ? `<div style="color:#86efac;font-size:12px;">✓ ${L('坡度、掩体高度和跳跃全部符合当前角色参数', 'All slopes, cover heights and jumps pass the character metrics', '勾配・カバー高さ・ジャンプはすべてキャラ設定を満たしています')}</div>`
          : audit.issues
              .map(
                (iss) => `
              <div class="issue-item ${iss.severity}" data-focus-id="${iss.relatedIds[0] || ''}">
                <div style="font-weight:600;color:#f8fafc;">${tx(iss.title)}</div>
                <div style="font-size:11px;color:var(--text-muted);">${tx(iss.detail)}</div>
              </div>
            `
              )
              .join('')
      }
    </div>
  `;

  const expMdBtn = document.getElementById('btn-export-md-doc');
  if (expMdBtn) {
    expMdBtn.onclick = () => exportDesignDocMarkdown(store.doc);
  }

  container.querySelectorAll<HTMLButtonElement>('[data-del-jump]').forEach((btn) => {
    btn.onclick = (e) => {
      e.stopPropagation();
      store.dispatchAICommand({ action: 'delete_jump', id: btn.dataset.delJump! });
    };
  });

  container.querySelectorAll<HTMLElement>('[data-focus-id]').forEach((el) => {
    el.onclick = () => {
      const id = el.dataset.focusId;
      if (!id) return;
      if (store.doc.blocks.some((b) => b.id === id)) {
        store.setSelection({ kind: 'block', id });
        store.requestFrameSelected();
      } else if (store.doc.pois.some((p) => p.id === id)) {
        store.setSelection({ kind: 'poi', id });
        store.requestFrameSelected();
      }
    };
  });
}

function renderAITab(container: HTMLElement): void {
  const curLang = getLang();
  patchTarget(container, prepareSidebarMarkup).html = `
    <!-- Expanded Procedural Macros -->
    <div class="panel-card">
      <div class="card-title"><span>${t('aiMacrosTitle')}</span></div>
      <div style="display:grid;grid-template-columns:1fr 1fr;gap:5px;">
        <button class="btn" id="macro-room">${t('macroRoom')}</button>
        <button class="btn" id="macro-cover">${t('macroCover')}</button>
        <button class="btn" id="macro-mirror-x">${t('macroMirrorX')}</button>
        <button class="btn" id="macro-mirror-z">${t('macroMirrorZ')}</button>
        <button class="btn" id="macro-sniper">${t('macroSniper')}</button>
        <button class="btn" id="macro-stairs">${t('macroStairs')}</button>
      </div>
    </div>

    <details class="dev-section">
      <summary>${t('devSectionTitle')}</summary>
    <div class="panel-card">
      <div class="card-title">
        <span>AI / JSON Action Console</span>
        <button class="btn btn-primary" id="btn-run-ai-cmd">▶ ${L('执行', 'Run', '実行')}</button>
      </div>
      <textarea id="ai-cmd-textarea" rows="6" spellcheck="false">${aiConsoleInput}</textarea>
      <div style="font-size:11px;color:#86efac;">Last: ${store.lastAILog}</div>
    </div>

    <div class="panel-card">
      <div class="card-title"><span>Claude Code & Codex CLI / MCP</span></div>
      <div class="code-snippet">npm run ai -- status
npm run ai -- add-block --name "二层连桥" --type box --role walkable --pos 0,3,-4 --size 8,0.5,3 --floor 1
npm run ai -- check-jump --from -8,3,-2 --to -4.5,3,-2
claude mcp add levelforge -- npx tsx server/mcp-server.ts</div>
    </div>
    </details>
  `;

  const ta = document.getElementById('ai-cmd-textarea') as HTMLTextAreaElement;
  ta.oninput = () => {
    aiConsoleInput = ta.value;
  };

  document.getElementById('btn-run-ai-cmd')!.onclick = () => {
    try {
      const parsed = JSON.parse(ta.value) as AICommandAction | AICommandAction[];
      (window as unknown as { LevelForgeAI: { execute: (c: unknown) => void } }).LevelForgeAI.execute(parsed);
    } catch (e) {
      showToast(`${L('JSON 格式错误', 'Invalid JSON', 'JSON の形式が不正です')}: ${(e as Error).message}`, { kind: 'error' });
    }
  };

  document.getElementById('macro-room')!.onclick = () => {
    store.dispatchAICommand({
      action: 'generate_room',
      name: L('北侧扩展厅', 'North Hall', '北側ホール'),
      center: [0, 3, -18],
      size: [14, 4, 10],
      floor: 1,
      doorways: ['south'],
    });
  };

  document.getElementById('macro-cover')!.onclick = () => {
    store.dispatchAICommand({
      action: 'scatter_cover',
      boundsMin: [-8, 0, -4],
      boundsMax: [8, 0, 8],
      count: 4,
      floor: 0,
    });
  };

  document.getElementById('macro-mirror-x')!.onclick = () => {
    store.dispatchAICommand({
      action: 'mirror_blocks',
      axis: 'x',
      blockIds: store.selection?.kind === 'block' ? [store.selection.id] : undefined,
    });
  };

  document.getElementById('macro-mirror-z')!.onclick = () => {
    store.dispatchAICommand({
      action: 'mirror_blocks',
      axis: 'z',
      blockIds: store.selection?.kind === 'block' ? [store.selection.id] : undefined,
    });
  };

  document.getElementById('macro-sniper')!.onclick = () => {
    store.dispatchAICommand({
      action: 'add_poi',
      poi: {
        name: L('高台狙击哨', 'Sniper Post', '高台の狙撃手'),
        category: 'sniper_nest',
        position: [-6, 3.0, -8],
        yaw: 165,
        showVision: true,
        fov: 80,
        visionRange: 22,
        designTag: L('制高点压制位', 'High-Ground Overwatch', '高所制圧ポイント'),
        notes: L('提供高低差视界统治力，迫使玩家利用掩体或侧翼迂回推进。', 'Commands the area from height, forcing players to use cover or flank.', '高所から一帯を見下ろし、プレイヤーにカバーや迂回での前進を強いる。'),
        enemyConfig: {
          patrolMode: 'pingpong',
          waypoints: [
            [-6, 3.0, -8],
            [6, 3.0, -8],
          ],
          autoPathfind: true,
          patrolSpeed: 2.5,
          chaseSpeed: 5.0,
          hearingRange: 7.0,
          targetId: 'poi_spawn_player',
        },
      },
    });
  };

  document.getElementById('macro-stairs')!.onclick = () => {
    store.dispatchAICommand({
      action: 'add_block',
      block: {
        name: L('二层阶梯', 'Stairs to 2F', '2F への階段'),
        type: 'stairs',
        role: 'walkable',
        position: [0, 1.5, 0],
        size: [3, 3.0, 6],
        rotation: [0, 0, 0],
        floor: 1,
        steps: 12,
        designTag: L('高程引导阶梯', 'Elevation Guide', '高低差誘導階段'),
        notes: L('连接 1F 与 2F (+3.0m) 的 26.5° 阶梯。', '26.5° stairs linking 1F and 2F (+3.0m).', '1F と 2F（+3.0m）をつなぐ 26.5° の階段。'),
      },
    });
  };
}

// ---- 模板库弹窗 ----
function renderTemplateLibrary(): void {
  const panel = document.getElementById('tpl-panel')!;
  panel.innerHTML = `
    <div class="shortcut-header">
      <span>${t('quickGenTitle')}</span>
      <button class="btn" id="btn-close-tpl" type="button">${t('closeBtn')}</button>
    </div>
    <div class="tpl-body" id="tpl-body"></div>
  `;
  const body = document.getElementById('tpl-body')!;
  renderAITab(body);
  enhanceCollapsibleCards(body);
  document.getElementById('btn-close-tpl')!.onclick = () => setTemplateLibraryOpen(false);
  // 执行生成宏后关闭弹窗，让用户直接看到结果
  body.querySelectorAll<HTMLButtonElement>('[id^="macro-"]').forEach((btn) => {
    btn.addEventListener('click', () => setTemplateLibraryOpen(false));
  });
}

function setTemplateLibraryOpen(open: boolean): void {
  const backdrop = document.getElementById('tpl-backdrop')!;
  if (open === backdrop.classList.contains('open')) return;
  if (!open) {
    animateOut(backdrop, [{ opacity: 1 }, { opacity: 0 }], 150, () => backdrop.classList.remove('open'));
    return;
  }
  renderTemplateLibrary();
  backdrop.classList.add('open');
}

document.getElementById('tpl-backdrop')!.onclick = (e) => {
  if (e.target === e.currentTarget) setTemplateLibraryOpen(false);
};
window.addEventListener('keydown', (e) => {
  if (e.key === 'Escape' && document.getElementById('tpl-backdrop')!.classList.contains('open')) setTemplateLibraryOpen(false);
});

function closeThemeStudio(): void {
  if (!isThemeStudioOpen) return;
  const backdrop = document.getElementById('theme-studio-backdrop')!;
  const panel = document.getElementById('theme-studio-panel')!;
  isThemeStudioOpen = false;
  renderTopBar();
  animateOut(
    panel,
    [
      { opacity: 1, transform: 'translateY(0) scale(1)' },
      { opacity: 0, transform: 'translateY(-8px) scale(0.97)' },
    ],
    170,
    () => {}
  );
  animateOut(backdrop, [{ opacity: 1 }, { opacity: 0 }], 190, () => renderThemeStudio());
}

function renderThemeStudio(): void {
  const backdrop = document.getElementById('theme-studio-backdrop')!;
  const panel = document.getElementById('theme-studio-panel')!;
  backdrop.classList.toggle('open', isThemeStudioOpen);
  if (!isThemeStudioOpen) return;

  const th = getTheme();
  const lang = getLang();

  patchTarget(panel).html = `
    <div class="card-title" style="font-size:13px;cursor:default;">
      <span>${t('themeStudioTitle')}</span>
      <button class="btn" id="btn-close-theme-studio">${t('closeBtn')}</button>
    </div>

    <div class="theme-preset-grid">
      ${Object.values(THEME_PRESETS)
        .map((p) => {
          const title = lang === 'en' ? p.nameEn : lang === 'ja' ? p.nameJa : p.nameZh;
          return `
            <div class="theme-preset-card ${th.id === p.id ? 'active' : ''}" data-preset-theme="${p.id}">
              <div class="theme-swatch" style="background:${p.bg1};border-color:${p.borderLight};">
                <span style="background:${p.bg2}"></span>
                <span style="background:${p.accent}"></span>
              </div>
              <div class="theme-preset-name">${title}</div>
            </div>
          `;
        })
        .join('')}
    </div>

    <details class="dev-section">
      <summary>${t('thCustom')}</summary>
      <div class="color-grid-2col">
        <div class="color-item-row">
          <span>${t('thBg0')}</span>
          <input type="color" class="color-picker-input" data-ui-col="bg0" value="${th.bg0}" />
        </div>
        <div class="color-item-row">
          <span>${t('thBg1')}</span>
          <input type="color" class="color-picker-input" data-ui-col="bg1" value="${th.bg1}" />
        </div>
        <div class="color-item-row">
          <span>${t('thBg2')}</span>
          <input type="color" class="color-picker-input" data-ui-col="bg2" value="${th.bg2}" />
        </div>
        <div class="color-item-row">
          <span>${t('thAccent')}</span>
          <input type="color" class="color-picker-input" data-ui-col="accent" value="${th.accent}" />
        </div>
        <div class="color-item-row">
          <span>${t('thText')}</span>
          <input type="color" class="color-picker-input" data-ui-col="textMain" value="${th.textMain}" />
        </div>
        <div class="color-item-row">
          <span>${t('thBorder')}</span>
          <input type="color" class="color-picker-input" data-ui-col="borderLight" value="${th.borderLight}" />
        </div>
        <div class="color-item-row">
          <span>${t('thVp3d')}</span>
          <input type="color" class="color-picker-input" data-ui-col="vp3dBg" value="${th.vp3dBg}" />
        </div>
        <div class="color-item-row">
          <span>${t('thVp2d')}</span>
          <input type="color" class="color-picker-input" data-ui-col="vp2dBg" value="${th.vp2dBg}" />
        </div>
      </div>
    </details>

    <details class="dev-section">
      <summary>${t('thRoleColors')}</summary>
      <div style="display:flex;justify-content:flex-end;margin-bottom:6px;">
        <button class="chip-toggle" id="btn-reset-role-colors">${t('thResetRole')}</button>
      </div>
      <div class="color-grid-2col">
        ${(Object.keys(ROLE_META) as BlockRole[])
          .map((roleKey) => {
            const meta = ROLE_META[roleKey];
            return `
              <div class="color-item-row">
                <span>${roleLabel(roleKey, true)}</span>
                <input type="color" class="color-picker-input" data-role-col="${roleKey}" value="${meta.color}" />
              </div>
            `;
          })
          .join('')}
      </div>
    </details>
  `;

  document.getElementById('btn-close-theme-studio')!.onclick = () => closeThemeStudio();

  backdrop.onclick = (e) => {
    if (e.target === backdrop) closeThemeStudio();
  };

  panel.querySelectorAll<HTMLElement>('[data-preset-theme]').forEach((card) => {
    card.onclick = () => {
      withThemeTransition(() => {
        selectPresetTheme(card.dataset.presetTheme!);
        renderAllUI();
        renderThemeStudio();
      });
    };
  });

  panel.querySelectorAll<HTMLInputElement>('[data-ui-col]').forEach((inp) => {
    inp.oninput = () => {
      const key = inp.dataset.uiCol as keyof typeof th;
      (th[key] as string) = inp.value;
      th.id = 'custom';
      applyThemeToDOM(th);
      vp3D.rebuildSceneFromStore();
      vpTop.render();
      vpSec.render();
    };
  });

  panel.querySelectorAll<HTMLInputElement>('[data-role-col]').forEach((inp) => {
    inp.oninput = () => {
      const roleKey = inp.dataset.roleCol as BlockRole;
      if (!th.roleColors) th.roleColors = {};
      th.roleColors[roleKey] = inp.value;
      applyThemeToDOM(th);
      renderLeftDock();
      renderSidebar();
      vp3D.rebuildSceneFromStore();
      vpTop.render();
      vpSec.render();
    };
  });

  document.getElementById('btn-reset-role-colors')!.onclick = () => {
    resetDefaultRoleColors();
    renderAllUI();
    renderThemeStudio();
  };
}

function updateStatusBar(): void {
  const gridEl = document.getElementById('viewports-grid')!;
  if (gridEl.className !== `viewports-grid layout-${store.layout}`) applyViewportLayout();

  // 试玩时自动收起两侧面板和叠加条，把画面让给视口
  const workbench = document.getElementById('workbench')!;
  if (workbench.classList.contains('playtesting') !== store.isPlaytesting) {
    workbench.classList.toggle('playtesting', store.isPlaytesting);
    runEveryFrameFor(200, resizeAllViewports);
  }

  const statusLeft = document.getElementById('status-left')!;
  // 左侧：最近一条操作反馈（完整内容悬停可见）；右侧：场景计数
  statusLeft.textContent = cleanLabel(store.lastAILog);
  statusLeft.title = store.lastAILog;
  const statusRight = document.getElementById('status-right')!;
  const en = getLang() === 'en';
  statusRight.textContent = en
    ? `${store.doc.blocks.length} blocks · ${(store.doc.sightlines || []).length} sightlines`
    : `${t('stBlocks')} ${store.doc.blocks.length} · ${t('stSightlines')} ${(store.doc.sightlines || []).length}`;
}

function renderAllUI(): void {
  renderTopBar();
  renderLeftDock();
  renderOverlayBar();
  renderFloatingNoteCard();
  renderSidebarTabs();
  renderSidebar();
  renderThemeStudio();
  updateStatusBar();
  vp3D.rebuildSceneFromStore();
  vpTop.render();
  vpSec.render();
}

const fileInput = document.getElementById('file-import-input') as HTMLInputElement;
fileInput.onchange = () => {
  const file = fileInput.files?.[0];
  if (!file) return;
  const reader = new FileReader();
  reader.onload = () => {
    try {
      const parsed = JSON.parse(String(reader.result));
      if (parsed && Array.isArray(parsed.blocks)) {
        store.setDocument(parsed, true, true);
      } else {
        showToast(L('导入失败：不是有效的关卡文件', 'Import failed: not a valid level file', '読み込み失敗：有効なレベルファイルではありません'), { kind: 'error' });
      }
    } catch (err) {
      showToast(`${L('导入失败，JSON 无法解析', 'Import failed: cannot parse JSON', '読み込み失敗：JSON を解析できません')}: ${(err as Error).message}`, { kind: 'error' });
    } finally {
      // 允许再次选择同一个文件
      fileInput.value = '';
    }
  };
  reader.readAsText(file);
};

document.getElementById('btn-pip3d')!.onclick = () => {
  vp3D.showPlayerPiP = !vp3D.showPlayerPiP;
  renderTopBar();
};

document.getElementById('btn-clip3d')!.onclick = () => {
  store.doc.sectionPlane.clip3D = !store.doc.sectionPlane.clip3D;
  store.notify(true);
};

document.getElementById('btn-flip-sec')!.onclick = () => {
  store.doc.sectionPlane.flipNormal = !store.doc.sectionPlane.flipNormal;
  store.notify(true);
};

document.getElementById('btn-reset-3d')!.onclick = () => vp3D.resetCamera();
document.getElementById('btn-reset-top')!.onclick = () => vpTop.resetCamera();
document.getElementById('btn-reset-sec')!.onclick = () => vpSec.resetCamera();

window.addEventListener('keydown', (e) => {
  const tag = document.activeElement?.tagName;
  if (tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT') return;

  if (e.key === 'Tab') {
    e.preventDefault();
    if (store.isPlaytesting) vp3D.stopPlaytest();
    else vp3D.startPlaytest();
    return;
  }

  // Do not trigger Q/W/E/R tool switches while RMB Flythrough or Playtest is active!
  if (store.isPlaytesting || vp3D.isRMBFlying) return;

  if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'z') {
    e.preventDefault();
    store.undo();
  } else if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'y') {
    e.preventDefault();
    store.redo();
  } else if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'd') {
    e.preventDefault();
    store.duplicateSelectedBlock();
  } else if (e.key === 'Delete' || e.key === 'Backspace') {
    store.deleteSelected();
  } else if (e.key.toLowerCase() === 'f') {
    e.preventDefault();
    store.requestFrameSelected();
  } else if (e.key.toLowerCase() === 'q' || e.key.toLowerCase() === 'v') {
    store.activeTool = 'select';
    store.notify(false);
  } else if (e.key === '\\') {
    e.preventDefault();
    setFocusMode(!isFocusMode);
  } else if (e.key === '1' && !e.ctrlKey && !e.metaKey && !e.altKey) {
    setWorkspaceMode('build');
  } else if (e.key === '2' && !e.ctrlKey && !e.metaKey && !e.altKey) {
    setWorkspaceMode('analyze');
  } else if (e.key.toLowerCase() === 'b') {
    setWorkspaceMode('build');
    store.activeTool = 'draw_box';
    store.notify(false);
  } else if (e.key.toLowerCase() === 'w') {
    store.transformMode = 'translate';
    store.activeTool = 'select';
    store.notify(false);
  } else if (e.key.toLowerCase() === 'e') {
    store.transformMode = 'rotate';
    store.activeTool = 'select';
    store.notify(false);
  } else if (e.key.toLowerCase() === 'r') {
    store.transformMode = 'scale';
    store.activeTool = 'select';
    store.notify(false);
  }
});

/**
 * store 通知 → 界面重绘。拖拽 Gizmo / 数值时一帧内会连续通知很多次，这里合并成每帧最多重绘一次
 * （页面在后台时 rAF 不触发，用定时器兜底）。
 */
let uiRenderQueued = false;
let uiRenderFallbackTimer: number | undefined;

function flushUIRender(): void {
  if (!uiRenderQueued) return;
  uiRenderQueued = false;
  window.clearTimeout(uiRenderFallbackTimer);
  renderTopBar();
  if (!isScrubbingNumber) {
    renderLeftDock();
    renderSidebar();
  }
  renderOverlayBar();
  renderFloatingNoteCard();
  renderSidebarTabs();
  renderFocusStrip();
  updateStatusBar();
  toastForLatestLog();
  revealSelectionInOutliner();
}

/**
 * 把值得打断注意力的操作结果用提示条报出来：破坏性操作附带"撤销"，外部 AI / CLI 的修改和
 * 指令失败也在这里提示。普通编辑（移动、改属性）不弹，避免刷屏。
 */
const DELETED_KIND_LABEL: Record<string, string> = {
  block: L('体块', 'block', 'ブロック'),
  POI: L('标记点', 'marker', 'マーカー'),
  FlowPath: L('动线', 'flow path', '動線'),
  JumpLink: L('跳跃标尺', 'jump ruler', 'ジャンプ定規'),
  'Sightline Ruler': L('视线标尺', 'sightline ruler', '射線定規'),
};
let lastToastedLog = store.lastAILog;

function toastForLatestLog(): void {
  const log = store.lastAILog;
  if (log === lastToastedLog) return;
  lastToastedLog = log;
  const undo = { actionLabel: t('undo'), onAction: () => store.undo() };

  const deleted = log.match(/^Deleted (block|POI|FlowPath|JumpLink|Sightline Ruler) (.+)$/);
  if (deleted) {
    // 体块 / 标记点的消息形如：Deleted block "名称" (id)，提示里只显示名称
    const named = deleted[2].match(/^"(.*)" \(.+\)$/);
    showToast(`${L('已删除', 'Deleted ', '削除しました：')}${DELETED_KIND_LABEL[deleted[1]]}${named ? `「${named[1]}」` : ` ${deleted[2]}`}`, undo);
  } else if (log.startsWith('Cleared all')) {
    showToast(L('已清空场景中的全部对象', 'Cleared all objects', 'すべてのオブジェクトを削除しました'), { kind: 'warning', ...undo });
  } else if (log.startsWith(L('已切换场景', 'Switched scene', 'シーンを切り替えました'))) {
    showToast(log, undo);
  } else if (log.startsWith('[AI/Server]')) {
    // 其他标签页 / 自己的视口同步不提示，只提示 AI、CLI、MCP 或手改文件带来的更新
    if (!log.includes('Web 视口编辑同步')) showToast(log.replace('[AI/Server] ', '🤖 '), { duration: 4500 });
  } else if (/^(Unknown action|Invalid command|Command ".+" failed)/.test(log) || / not found$/.test(log)) {
    showToast(log, { kind: 'error' });
  }
}

/** 在视口里选中对象后，让大纲列表滚动到对应条目（条目高亮的过渡由 CSS 完成） */
let lastRevealedSelection = '';
function revealSelectionInOutliner(): void {
  const sel = store.selection;
  const key = sel ? `${sel.kind}:${sel.id}` : '';
  if (key === lastRevealedSelection) return;
  lastRevealedSelection = key;
  if (!sel) return;
  const list = document.getElementById('outliner-list');
  const item = list?.querySelector<HTMLElement>('.outliner-item.selected');
  if (!list || !item) return;
  const top = item.offsetTop - list.offsetTop;
  if (top < list.scrollTop || top + item.offsetHeight > list.scrollTop + list.clientHeight) {
    list.scrollTo({ top: Math.max(0, top - list.clientHeight / 2 + item.offsetHeight / 2), behavior: 'smooth' });
  }
}

// ---- 快捷键一览 ----
const SHORTCUT_GROUPS: { title: string; items: [string, string][] }[] = [
  {
    title: L('工具与变换', 'Tools & transform', 'ツールと変形'),
    items: [
      ['Q / V', L('选择 / 拖拽编辑', 'Select / drag to edit', '選択・ドラッグ編集')],
      ['W', L('平移', 'Move', '移動')],
      ['E', L('旋转', 'Rotate', '回転')],
      ['R', L('缩放', 'Scale', '拡縮')],
      ['B', L('绘制矩形体块', 'Draw box', 'ボックスを描画')],
      ['F', L('镜头聚焦选中对象', 'Frame selection', '選択対象にフォーカス')],
    ],
  },
  {
    title: L('编辑', 'Edit', '編集'),
    items: [
      ['Ctrl + Z', L('撤销', 'Undo', '元に戻す')],
      ['Ctrl + Y', L('重做', 'Redo', 'やり直し')],
      ['Ctrl + D', L('复制选中体块', 'Duplicate block', 'ブロックを複製')],
      ['Delete / Backspace', L('删除选中对象', 'Delete selection', '選択を削除')],
    ],
  },
  {
    title: L('3D 视口', '3D viewport', '3D ビュー'),
    items: [
      ['Alt + 左键拖拽', L('环绕', 'Orbit', 'オービット')],
      [L('中键拖拽', 'Middle drag', '中ボタンドラッグ'), L('平移', 'Move', '移動')],
      [L('滚轮', 'Wheel', 'ホイール'), L('缩放', 'Scale', '拡縮')],
      ['右键 + W A S D / Q E', L('漫游飞行', 'Fly', 'フライ移動')],
      ['Tab', L('进入 / 退出实机试玩', 'Start / stop playtest', '試遊の開始・終了')],
    ],
  },
  {
    title: L('面板与数值', 'Panels & values', 'パネルと数値'),
    items: [
      [L('拖拽数值框 / 标签', 'Drag a number field / label', '数値欄・ラベルをドラッグ'), L('连续调节数值', 'Adjust value', '値を調整')],
      [L('拖拽时按 Shift / Alt', 'Shift / Alt while dragging', 'ドラッグ中に Shift / Alt'), L('微调 ×0.1 / 快调 ×5', 'Fine ×0.1 / fast ×5', '微調整 ×0.1 / 高速 ×5')],
      [L('双击分隔条', 'Double-click a divider', '区切り線をダブルクリック'), L('恢复默认面板尺寸', 'Reset panel size', 'パネルサイズを既定に戻す')],
      ['Ctrl + K', L('命令面板：搜索任何操作', 'Command palette', 'コマンドパレット')],
      ['1 / 2', L('切换 搭建 / 分析 工作区', 'Switch build / analyze', '構築・分析の切り替え')],
      ['\\', L('专注模式（隐藏全部面板）', 'Focus mode', '集中モード')],
      ['?', L('打开 / 关闭本面板', 'Toggle this panel', 'このパネルを開閉')],
      ['Esc', L('关闭弹窗', 'Close dialog', 'ダイアログを閉じる')],
    ],
  },
];

function setShortcutPanelOpen(open: boolean): void {
  const backdrop = document.getElementById('shortcut-backdrop')!;
  if (open === backdrop.classList.contains('open')) return;
  if (!open) {
    animateOut(backdrop, [{ opacity: 1 }, { opacity: 0 }], 150, () => backdrop.classList.remove('open'));
    return;
  }
  const panel = document.getElementById('shortcut-panel')!;
  panel.innerHTML = `
    <div class="shortcut-header">
      <span>${t('shortcutsCmd')}</span>
      <button class="btn" id="btn-close-shortcuts" type="button">${t('closeBtn')}</button>
    </div>
    <div class="shortcut-grid">
      ${SHORTCUT_GROUPS.map(
        (g) => `
        <section class="shortcut-group">
          <h4>${g.title}</h4>
          ${g.items.map(([keys, desc]) => `<div class="shortcut-row"><kbd>${keys}</kbd><span>${desc}</span></div>`).join('')}
        </section>`
      ).join('')}
    </div>
  `;
  document.getElementById('btn-close-shortcuts')!.onclick = () => setShortcutPanelOpen(false);
  backdrop.classList.add('open');
}

document.getElementById('btn-shortcuts')!.onclick = () => setShortcutPanelOpen(true);
document.getElementById('shortcut-backdrop')!.onclick = (e) => {
  if (e.target === e.currentTarget) setShortcutPanelOpen(false);
};
window.addEventListener('keydown', (e) => {
  const shortcutOpen = document.getElementById('shortcut-backdrop')!.classList.contains('open');
  if (e.key === 'Escape' && shortcutOpen) {
    setShortcutPanelOpen(false);
    return;
  }
  const tag = document.activeElement?.tagName;
  if (tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT') return;
  if (e.key === '?' && !store.isPlaytesting) {
    e.preventDefault();
    setShortcutPanelOpen(!shortcutOpen);
  }
});

store.subscribe(() => {
  if (uiRenderQueued) return;
  uiRenderQueued = true;
  requestAnimationFrame(flushUIRender);
  uiRenderFallbackTimer = window.setTimeout(flushUIRender, 120);
});

renderAllUI();
