import {
  AUTO_DRESS_THEMES,
  findMaterialAsset,
  findModelAsset,
  THREEJS_MATERIALS,
  THREEJS_MODELS,
  THREEJS_SKY_PRESETS,
} from './catalog/threejs-catalog';
import { parseNaturalLanguageToCommands } from './core/nl-prompt-parser';
import { DresserStore } from './core/store';
import {
  AutoDressThemeId,
  BlockRole,
  DressedLevelDocument,
  DresserAICommand,
  LevelDocument,
  SkyPresetId,
} from './core/types';
import { DresserViewport3D } from './renderer/DresserViewport3D';
import './style.css';

const ROLE_LABELS: Record<BlockRole, string> = {
  walkable: '可行走地面 (walkable)',
  one_way_platform: '单向跳台 (one_way_platform)',
  wall: '阻挡高墙 (wall)',
  cover_low: '半身掩体 (cover_low)',
  cover_full: '全身掩体 (cover_full)',
  climbable: '可攀爬梯/网 (climbable)',
  hazard: '危险伤害区 (hazard)',
  trigger_combat: '战斗触发区 (trigger_combat)',
  trigger_puzzle: '解谜触发区 (trigger_puzzle)',
  water: '动态水体 (water)',
  objective: '核心目标点 (objective)',
};

class LevelDresserApp {
  private store = new DresserStore();
  private viewport!: DresserViewport3D;

  private leftTab: 'materials' | 'gltf' | 'prefabs' | 'env' = 'materials';
  private rightTab: 'inspector' | 'outliner' | 'ai' = 'inspector';
  private searchQuery = '';
  private aiChatHistory: Array<{ prompt: string; reply: string; time: string }> = [
    {
      prompt: '系统初始化',
      reply: '已连接 Three.js 官方资源库 (threejs.org/examples) 并自动装扮当前白盒关卡。你可以在下方直接用中文告诉 AI 如何装扮关卡！',
      time: new Date().toLocaleTimeString(),
    },
  ];

  private leftScrollEl!: HTMLElement;
  private rightScrollEl!: HTMLElement;
  private headerEl!: HTMLElement;
  private hudTopEl!: HTMLElement;
  private aiDockEl!: HTMLElement;
  private footerEl!: HTMLElement;
  private fileInput!: HTMLInputElement;

  constructor(root: HTMLElement) {
    root.innerHTML = `
      <div class="studio-shell">
        <header class="studio-header" id="studio-header"></header>
        <div class="studio-body">
          <!-- Left Sidebar: Three.js Official Resource Library -->
          <aside class="side-panel left">
            <div class="panel-tabs" id="left-tabs">
              <button class="tab-btn active" data-ltab="materials">🧱 材质贴图</button>
              <button class="tab-btn" data-ltab="gltf">🕺 官方模型</button>
              <button class="tab-btn" data-ltab="prefabs">🌲 道具灯光</button>
              <button class="tab-btn" data-ltab="env">🌅 天空后处理</button>
            </div>
            <div class="panel-search-bar">
              <input type="text" class="input-text" id="catalog-search" placeholder="搜索 threejs.org 材质 / GLTF / 道具..." />
            </div>
            <div class="panel-scroll" id="left-scroll"></div>
          </aside>

          <!-- Center 3D Viewport -->
          <main class="viewport-stage" id="viewport-stage">
            <div class="viewport-canvas-host" id="viewport-host"></div>
            <div class="viewport-top-hud" id="viewport-hud"></div>
            <div class="viewport-ai-dock" id="viewport-ai-dock"></div>
          </main>

          <!-- Right Sidebar: Inspector, Outliner & AI Bridge Console -->
          <aside class="side-panel right">
            <div class="panel-tabs three-cols" id="right-tabs">
              <button class="tab-btn active" data-rtab="inspector">🔍 属性与换肤</button>
              <button class="tab-btn" data-rtab="outliner">📋 场景大纲</button>
              <button class="tab-btn" data-rtab="ai">🤖 网页 AI 助手</button>
            </div>
            <div class="panel-scroll" id="right-scroll"></div>
          </aside>
        </div>
        <footer class="studio-footer" id="studio-footer"></footer>
        <input type="file" id="level-file-input" accept=".json" style="display:none" />
      </div>
    `;

    this.headerEl = root.querySelector('#studio-header')!;
    this.leftScrollEl = root.querySelector('#left-scroll')!;
    this.rightScrollEl = root.querySelector('#right-scroll')!;
    this.hudTopEl = root.querySelector('#viewport-hud')!;
    this.aiDockEl = root.querySelector('#viewport-ai-dock')!;
    this.footerEl = root.querySelector('#studio-footer')!;
    this.fileInput = root.querySelector('#level-file-input')!;

    const viewportHost = root.querySelector('#viewport-host') as HTMLElement;
    this.viewport = new DresserViewport3D(viewportHost, this.store);

    this.renderAIDock();
    this.bindStaticEvents(root);
    this.store.subscribe(() => this.renderUI());
    this.renderUI();
  }

  private runNaturalLanguagePrompt(promptText: string): void {
    const trimmed = promptText.trim();
    if (!trimmed) return;
    const { commands, summary } = parseNaturalLanguageToCommands(trimmed, this.store.doc);
    if (commands.length === 0) {
      // Fallback: if no keyword matched, default to a fresh theme or helpful tip
      this.aiChatHistory.unshift({
        prompt: trimmed,
        reply: '未识别到具体材质或道具关键词。试试输入：「换成赛博朋克风格」「把墙换成红砖，地面换成草地」「在庭院散布6个木箱和4棵松树」「二层高台放2个机甲守卫」',
        time: new Date().toLocaleTimeString(),
      });
      this.renderRightPanel();
      return;
    }
    this.store.executeBatchCommands(commands);
    const replyText = `已执行 ${commands.length} 项 Three.js 装扮指令：${summary.join('；')}`;
    this.store.lastLogMessage = replyText;
    this.aiChatHistory.unshift({
      prompt: trimmed,
      reply: replyText,
      time: new Date().toLocaleTimeString(),
    });
    this.renderFooter();
    this.renderRightPanel();
  }

  private renderAIDock(): void {
    const quickPrompts = [
      '🏛️ 换成古典砖石庭院风格，四周布置一圈罗马柱',
      '⚡ 换成赛博朋克霓虹暗夜风格，二层高台放2个机甲守卫',
      '🌿 换成失落神庙遗迹风格，地面换成草地，庭院散布6棵松树和4个火把',
      '🌅 切换成威尼斯日落天空，开启水面，庭院散布6个木箱和4个红桶',
      '🎨 换成Three.js官方展厅风格，放置战损头盔与奔腾战马',
    ];

    this.aiDockEl.innerHTML = `
      <div class="ai-dock-chips">
        <span style="font-size:11px;color:#38bdf8;font-weight:600;flex-shrink:0;">✨ 网页 AI 快捷指令:</span>
        ${quickPrompts
          .map((p) => `<button class="ai-chip" data-quick-prompt="${p}">${p}</button>`)
          .join('')}
      </div>
      <div class="ai-dock-input-row">
        <input
          type="text"
          class="ai-dock-input"
          id="web-ai-prompt-input"
          placeholder="在这里直接用自然语言让 AI 装扮关卡（例如：把墙换成红砖，地面铺实木，庭院散布6个木箱和4盏路灯，切换夕阳天空）..."
        />
        <button class="btn primary" id="web-ai-prompt-submit">✨ AI 立即装扮</button>
      </div>
    `;

    const inputEl = this.aiDockEl.querySelector('#web-ai-prompt-input') as HTMLInputElement;
    const submitBtn = this.aiDockEl.querySelector('#web-ai-prompt-submit') as HTMLButtonElement;

    const trigger = () => {
      if (!inputEl.value.trim()) return;
      this.runNaturalLanguagePrompt(inputEl.value);
      inputEl.value = '';
    };

    submitBtn.onclick = trigger;
    inputEl.addEventListener('keydown', (e) => {
      if (e.key === 'Enter') {
        e.preventDefault();
        trigger();
      }
    });

    this.aiDockEl.querySelectorAll<HTMLButtonElement>('[data-quick-prompt]').forEach((btn) => {
      btn.onclick = () => {
        this.runNaturalLanguagePrompt(btn.dataset.quickPrompt!);
      };
    });
  }

  private bindStaticEvents(root: HTMLElement): void {
    root.querySelectorAll<HTMLButtonElement>('[data-ltab]').forEach((btn) => {
      btn.onclick = () => {
        this.leftTab = btn.dataset.ltab as typeof this.leftTab;
        root.querySelectorAll('[data-ltab]').forEach((b) => b.classList.toggle('active', b === btn));
        this.renderLeftPanel();
      };
    });

    root.querySelectorAll<HTMLButtonElement>('[data-rtab]').forEach((btn) => {
      btn.onclick = () => {
        this.rightTab = btn.dataset.rtab as typeof this.rightTab;
        root.querySelectorAll('[data-rtab]').forEach((b) => b.classList.toggle('active', b === btn));
        this.renderRightPanel();
      };
    });

    const searchInput = root.querySelector('#catalog-search') as HTMLInputElement;
    searchInput.oninput = () => {
      this.searchQuery = searchInput.value.trim().toLowerCase();
      this.renderLeftPanel();
    };

    this.fileInput.onchange = () => {
      const file = this.fileInput.files?.[0];
      if (!file) return;
      this.loadJsonFile(file);
      this.fileInput.value = '';
    };

    // Drag and drop .level.json or .dressed.json anywhere on window
    window.addEventListener('dragover', (e) => e.preventDefault());
    window.addEventListener('drop', (e) => {
      e.preventDefault();
      const file = e.dataTransfer?.files?.[0];
      if (file && file.name.endsWith('.json')) {
        this.loadJsonFile(file);
      }
    });
  }

  private loadJsonFile(file: File): void {
    const reader = new FileReader();
    reader.onload = () => {
      try {
        const parsed = JSON.parse(String(reader.result));
        if (parsed.dresserVersion && parsed.level?.blocks) {
          this.store.pushUndo();
          this.store.doc = parsed as DressedLevelDocument;
          this.store.lastLogMessage = `已加载装扮工程文件: ${file.name}`;
          this.store.notify(true);
        } else if (Array.isArray(parsed.blocks)) {
          this.store.importLevelDocument(parsed as LevelDocument);
        } else if (Array.isArray(parsed.doc?.blocks)) {
          this.store.importLevelDocument(parsed.doc as LevelDocument);
        } else {
          alert('无法识别的 JSON 格式：请上传 LevelBuilder 导出的 .level.json 或 .dressed.json');
        }
      } catch (err) {
        alert(`解析 JSON 失败: ${(err as Error).message}`);
      }
    };
    reader.readAsText(file);
  }

  private renderUI(): void {
    this.renderHeader();
    this.renderViewportHUD();
    this.renderLeftPanel();
    this.renderRightPanel();
    this.renderFooter();
  }

  private renderHeader(): void {
    const doc = this.store.doc;
    this.headerEl.innerHTML = `
      <div class="brand-group">
        <div class="brand-logo">
          <span class="brand-logo-badge">Three.js</span>
          <span>LevelDresser Studio</span>
        </div>
        <span class="bridge-pill ${this.store.bridgeConnected ? 'online' : ''}">
          ${this.store.bridgeConnected ? '🟢 AI Bridge :4400 在线' : '⚪ 本地独立模式'}
        </span>
        <div class="divider-v"></div>
        <button class="btn emerald" id="btn-sync-lb" title="一键读取 ../levels/current.level.json 并自动装扮">
          🔗 同步 LevelBuilder 白盒
        </button>
        <button class="btn" id="btn-upload-json" title="上传任意 .level.json 或 .dressed.json 文件 (支持拖拽到窗口)">
          📂 上传关卡 JSON
        </button>
      </div>

      <div class="header-actions">
        <span style="font-size:11px;color:var(--text-muted);">AI 主题装扮:</span>
        ${AUTO_DRESS_THEMES.map(
          (t) => `
          <button class="btn sm ${doc.activeTheme === t.id ? 'active' : ''}" data-theme-btn="${t.id}" title="${t.description}">
            ${t.name}
          </button>
        `
        ).join('')}
        <div class="divider-v"></div>
        <button class="btn sm" id="btn-undo" title="撤销 (Ctrl+Z)">↩</button>
        <button class="btn sm" id="btn-redo" title="重做 (Ctrl+Y)">↪</button>
        <button class="btn sm ${doc.environment.showGreyboxComparison ? 'active' : ''}" id="btn-toggle-gb" title="叠加显示原始 LevelBuilder 语义白盒以对比装扮效果">
          🧊 白盒对比
        </button>
        <button class="btn sm ${this.store.isPlaytesting ? 'primary' : ''}" id="btn-playtest" title="进入第一人称 WASD 实机漫游">
          ${this.store.isPlaytesting ? '⏹ 退出漫游' : '🎮 实机漫游'}
        </button>
        <div class="divider-v"></div>
        <button class="btn primary sm" id="btn-export-glb" title="将装扮后的完整 3D 场景导出为标准 .glb 模型">
          📦 导出 GLB
        </button>
        <button class="btn sm" id="btn-export-json" title="保存包含材质与道具布局的 .dressed.json 工程">
          💾 保存工程
        </button>
        <button class="btn sm" id="btn-screenshot" title="保存高清渲染截图">
          📸
        </button>
      </div>
    `;

    this.headerEl.querySelector('#btn-sync-lb')!.addEventListener('click', async () => {
      try {
        await this.store.syncFromLevelBuilderWorkspace();
      } catch (e) {
        alert(`同步提示: ${(e as Error).message}\n你也可以直接点击 [📂 上传关卡 JSON] 导入文件。`);
      }
    });

    this.headerEl.querySelector('#btn-upload-json')!.addEventListener('click', () => {
      this.fileInput.click();
    });

    this.headerEl.querySelectorAll<HTMLButtonElement>('[data-theme-btn]').forEach((btn) => {
      btn.onclick = () => {
        const theme = btn.dataset.themeBtn as AutoDressThemeId;
        this.store.executeCommand({ action: 'auto_dress', theme });
      };
    });

    this.headerEl.querySelector('#btn-undo')!.addEventListener('click', () => this.store.undo());
    this.headerEl.querySelector('#btn-redo')!.addEventListener('click', () => this.store.redo());

    this.headerEl.querySelector('#btn-toggle-gb')!.addEventListener('click', () => {
      this.store.executeCommand({
        action: 'set_environment',
        env: { showGreyboxComparison: !doc.environment.showGreyboxComparison },
      });
    });

    this.headerEl.querySelector('#btn-playtest')!.addEventListener('click', () => {
      if (this.store.isPlaytesting) this.viewport.stopPlaytest();
      else this.viewport.startPlaytest();
    });

    this.headerEl.querySelector('#btn-export-glb')!.addEventListener('click', () => {
      this.viewport.exportSceneGLB();
    });

    this.headerEl.querySelector('#btn-export-json')!.addEventListener('click', () => {
      const blob = new Blob([JSON.stringify(this.store.doc, null, 2)], { type: 'application/json' });
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      const safeName = (this.store.doc.level.metadata?.name || 'level').replace(/[^\w\u4e00-\u9fa5-]+/g, '_');
      a.download = `${safeName}.dressed.json`;
      a.click();
      URL.revokeObjectURL(url);
    });

    this.headerEl.querySelector('#btn-screenshot')!.addEventListener('click', () => {
      this.viewport.takeScreenshot();
    });
  }

  private renderViewportHUD(): void {
    const tool = this.store.activeTool;
    const gMode = this.store.gizmoMode;

    let toolBanner = '';
    if (this.store.isPlaytesting) {
      toolBanner = `
        <div class="hud-pill highlight">
          <span>🎮 <b>实机漫游中</b> · WASD 移动 · Shift 冲刺 · Space 跳跃 · 鼠标拖拽旋转视角</span>
          <button class="btn sm" id="hud-stop-play">退出 (Esc)</button>
        </div>
      `;
    } else if (tool.mode === 'place_prop') {
      const asset = findModelAsset(tool.assetId);
      toolBanner = `
        <div class="hud-pill highlight">
          <span>📍 <b>放置模式</b>: 点击场景中任意白盒表面放置 <b>${asset.name}</b>（按住 Shift 连续放置）</span>
          <button class="btn sm" id="hud-cancel-tool">取消 (Esc)</button>
        </div>
      `;
    } else if (tool.mode === 'paint_material') {
      const mat = findMaterialAsset(tool.materialId);
      toolBanner = `
        <div class="hud-pill highlight">
          <span>🖌️ <b>材质涂刷模式</b>: 点击体块涂刷 <b>${mat.name}</b>（按住 Shift+点击 替换同 Role 全部体块）</span>
          <button class="btn sm" id="hud-cancel-tool">取消 (Esc)</button>
        </div>
      `;
    } else {
      toolBanner = `
        <div class="hud-pill">
          <button class="btn sm ${tool.mode === 'select' ? 'active' : ''}" id="hud-select">🖱️ 选择</button>
          <button class="btn sm ${gMode === 'translate' ? 'active' : ''}" data-gizmo="translate">✥ 移动(W)</button>
          <button class="btn sm ${gMode === 'rotate' ? 'active' : ''}" data-gizmo="rotate">↻ 旋转(E)</button>
          <button class="btn sm ${gMode === 'scale' ? 'active' : ''}" data-gizmo="scale">⤢ 缩放(R)</button>
          <button class="btn sm" id="hud-focus">🎯 聚焦(F)</button>
          <button class="btn sm" id="hud-reset-cam">🎥 复位镜头</button>
        </div>
      `;
    }

    this.hudTopEl.innerHTML = `
      ${toolBanner}
      <div class="hud-pill">
        <span>关卡: <b>${this.store.doc.level.metadata?.name || 'Untitled'}</b></span>
        <span class="mono" style="color:#38bdf8;">${this.store.doc.level.blocks.length} 体块 · ${this.store.doc.props.length} 道具 · ${this.store.doc.level.pois.length} POI</span>
      </div>
    `;

    this.hudTopEl.querySelector('#hud-cancel-tool')?.addEventListener('click', () => {
      this.store.setActiveTool({ mode: 'select' });
    });
    this.hudTopEl.querySelector('#hud-stop-play')?.addEventListener('click', () => {
      this.viewport.stopPlaytest();
    });
    this.hudTopEl.querySelectorAll<HTMLButtonElement>('[data-gizmo]').forEach((btn) => {
      btn.onclick = () => this.store.setGizmoMode(btn.dataset.gizmo as typeof gMode);
    });
    this.hudTopEl.querySelector('#hud-focus')?.addEventListener('click', () => {
      this.viewport.frameSelected();
    });
    this.hudTopEl.querySelector('#hud-reset-cam')?.addEventListener('click', () => {
      this.viewport.resetCamera();
    });
  }

  private renderLeftPanel(): void {
    const q = this.searchQuery;

    if (this.leftTab === 'materials') {
      const list = THREEJS_MATERIALS.filter(
        (m) =>
          !q ||
          m.name.toLowerCase().includes(q) ||
          m.nameEn.toLowerCase().includes(q) ||
          m.description.toLowerCase().includes(q) ||
          m.id.toLowerCase().includes(q)
      );

      this.leftScrollEl.innerHTML = list
        .map((m) => {
          const isPainting =
            this.store.activeTool.mode === 'paint_material' &&
            this.store.activeTool.materialId === m.id;
          return `
            <div class="asset-card ${isPainting ? 'active-tool' : ''}">
              <div class="asset-card-head">
                <div class="material-swatch" style="background: ${m.previewGradient};"></div>
                <div class="asset-title-wrap">
                  <div class="asset-title">${m.name}</div>
                  <div class="asset-sub">${m.id}</div>
                </div>
              </div>
              <div class="asset-desc">${m.description}</div>
              <div class="asset-actions">
                <a class="asset-link" href="${m.sourceUrl}" target="_blank" rel="noopener">🔗 threejs.org 源贴图</a>
                <div style="display:flex;gap:5px;">
                  <button class="btn sm ${isPainting ? 'active' : ''}" data-paint-mat="${m.id}">
                    🖌️ 涂刷
                  </button>
                  <button class="btn primary sm" data-apply-mat="${m.id}" title="应用到当前选中的白盒体块（或按 Role 全局应用）">
                    ✨ 应用
                  </button>
                </div>
              </div>
            </div>
          `;
        })
        .join('');

      this.leftScrollEl.querySelectorAll<HTMLButtonElement>('[data-paint-mat]').forEach((btn) => {
        btn.onclick = () => {
          const matId = btn.dataset.paintMat!;
          if (
            this.store.activeTool.mode === 'paint_material' &&
            this.store.activeTool.materialId === matId
          ) {
            this.store.setActiveTool({ mode: 'select' });
          } else {
            this.store.setActiveTool({ mode: 'paint_material', materialId: matId });
          }
        };
      });

      this.leftScrollEl.querySelectorAll<HTMLButtonElement>('[data-apply-mat]').forEach((btn) => {
        btn.onclick = () => {
          const matId = btn.dataset.applyMat!;
          if (this.store.selection?.kind === 'block') {
            this.store.executeCommand({
              action: 'skin_block',
              blockId: this.store.selection.id,
              override: { materialId: matId },
            });
          } else {
            const mat = findMaterialAsset(matId);
            const targetRole = mat.recommendedRoles[0] || 'walkable';
            this.store.executeCommand({
              action: 'set_role_material',
              role: targetRole,
              materialId: matId,
            });
          }
        };
      });
      return;
    }

    if (this.leftTab === 'gltf' || this.leftTab === 'prefabs') {
      const targetKind = this.leftTab === 'gltf' ? 'gltf_official' : 'kitbash_prefab';
      const list = THREEJS_MODELS.filter(
        (m) =>
          m.kind === targetKind &&
          (!q ||
            m.name.toLowerCase().includes(q) ||
            m.nameEn.toLowerCase().includes(q) ||
            m.description.toLowerCase().includes(q) ||
            m.id.toLowerCase().includes(q))
      );

      this.leftScrollEl.innerHTML = list
        .map((m) => {
          const isPlacing =
            this.store.activeTool.mode === 'place_prop' && this.store.activeTool.assetId === m.id;
          return `
            <div class="asset-card ${isPlacing ? 'active-tool' : ''}">
              <div class="asset-card-head">
                <div class="asset-title-wrap">
                  <div class="asset-title">${m.name}</div>
                  <div class="asset-sub">${m.id}</div>
                </div>
                <span class="asset-badge">${m.badge}</span>
              </div>
              <div class="asset-desc">${m.description}</div>
              ${
                m.availableAnimations
                  ? `<div style="font-size:11px;color:#38bdf8;">🎬 动画: ${m.availableAnimations.join(', ')}</div>`
                  : ''
              }
              <div class="asset-actions">
                <a class="asset-link" href="${m.sourceUrl}" target="_blank" rel="noopener">🔗 threejs.org 资源</a>
                <div style="display:flex;gap:5px;">
                  ${
                    this.store.selection?.kind === 'poi'
                      ? `<button class="btn emerald sm" data-bind-poi-asset="${m.id}">🎯 绑定选中POI</button>`
                      : ''
                  }
                  <button class="btn primary sm ${isPlacing ? 'active' : ''}" data-place-asset="${m.id}">
                    ${isPlacing ? '📍 点击场景放置中...' : '➕ 放入场景'}
                  </button>
                </div>
              </div>
            </div>
          `;
        })
        .join('');

      this.leftScrollEl.querySelectorAll<HTMLButtonElement>('[data-place-asset]').forEach((btn) => {
        btn.onclick = () => {
          const assetId = btn.dataset.placeAsset!;
          if (
            this.store.activeTool.mode === 'place_prop' &&
            this.store.activeTool.assetId === assetId
          ) {
            this.store.setActiveTool({ mode: 'select' });
          } else {
            this.store.setActiveTool({ mode: 'place_prop', assetId });
          }
        };
      });

      this.leftScrollEl.querySelectorAll<HTMLButtonElement>('[data-bind-poi-asset]').forEach((btn) => {
        btn.onclick = () => {
          if (this.store.selection?.kind !== 'poi') return;
          this.store.executeCommand({
            action: 'bind_poi',
            poiId: this.store.selection.id,
            binding: { assetId: btn.dataset.bindPoiAsset! },
          });
        };
      });
      return;
    }

    // Environment & Post-Processing Tab
    const env = this.store.doc.environment;
    this.leftScrollEl.innerHTML = `
      <div class="section-box">
        <div class="section-title">🌅 Three.js 官方天空与 HDRI 环境光</div>
        ${THREEJS_SKY_PRESETS.map(
          (s) => `
          <div class="asset-card ${env.skyPreset === s.id ? 'active-tool' : ''}" style="padding:8px;">
            <div style="display:flex;justify-content:space-between;align-items:center;">
              <strong style="font-size:12px;">${s.name}</strong>
              <button class="btn sm ${env.skyPreset === s.id ? 'active' : 'primary'}" data-sky-preset="${s.id}">
                ${env.skyPreset === s.id ? '当前使用' : '切换'}
              </button>
            </div>
            <div class="asset-desc">${s.description}</div>
            <a class="asset-link" href="${s.sourceUrl}" target="_blank" rel="noopener">🔗 threejs.org 示例</a>
          </div>
        `
        ).join('')}
      </div>

      <div class="section-box">
        <div class="section-title">☀️ 太阳光与阴影调节</div>
        <div class="prop-row">
          <span class="prop-label">太阳高度角 (${env.sunElevation}°)</span>
          <input type="range" min="2" max="88" step="1" value="${env.sunElevation}" id="env-sun-el" />
        </div>
        <div class="prop-row">
          <span class="prop-label">太阳方位角 (${env.sunAzimuth}°)</span>
          <input type="range" min="-180" max="180" step="5" value="${env.sunAzimuth}" id="env-sun-az" />
        </div>
        <div class="prop-row">
          <span class="prop-label">主光强度 (${env.sunIntensity})</span>
          <input type="range" min="0" max="4" step="0.1" value="${env.sunIntensity}" id="env-sun-int" />
        </div>
        <div class="prop-row">
          <span class="prop-label">环境光强度 (${env.ambientIntensity})</span>
          <input type="range" min="0.1" max="2" step="0.05" value="${env.ambientIntensity}" id="env-amb-int" />
        </div>
      </div>

      <div class="section-box">
        <div class="section-title">✨ UnrealBloomPass 泛光与水面</div>
        <div class="prop-row">
          <span class="prop-label">开启辉光后处理 (Bloom)</span>
          <input type="checkbox" id="env-bloom-on" ${env.bloomEnabled ? 'checked' : ''} />
        </div>
        <div class="prop-row">
          <span class="prop-label">Bloom 强度 (${env.bloomStrength})</span>
          <input type="range" min="0" max="1.5" step="0.05" value="${env.bloomStrength}" id="env-bloom-str" />
        </div>
        <div class="prop-row">
          <span class="prop-label">开启全局 Three.js 动态海洋平面</span>
          <input type="checkbox" id="env-water-on" ${env.waterPlaneEnabled ? 'checked' : ''} />
        </div>
        <div class="prop-row">
          <span class="prop-label">白盒对比叠加透明度 (${env.greyboxOpacity})</span>
          <input type="range" min="0.1" max="0.85" step="0.05" value="${env.greyboxOpacity}" id="env-gb-op" />
        </div>
      </div>
    `;

    this.leftScrollEl.querySelectorAll<HTMLButtonElement>('[data-sky-preset]').forEach((btn) => {
      btn.onclick = () => {
        this.store.executeCommand({
          action: 'set_environment',
          env: { skyPreset: btn.dataset.skyPreset as SkyPresetId },
        });
      };
    });

    const bindRange = (sel: string, key: keyof typeof env) => {
      const el = this.leftScrollEl.querySelector(sel) as HTMLInputElement | null;
      if (!el) return;
      el.onchange = () => {
        this.store.executeCommand({
          action: 'set_environment',
          env: { [key]: Number(el.value) },
        });
      };
    };
    bindRange('#env-sun-el', 'sunElevation');
    bindRange('#env-sun-az', 'sunAzimuth');
    bindRange('#env-sun-int', 'sunIntensity');
    bindRange('#env-amb-int', 'ambientIntensity');
    bindRange('#env-bloom-str', 'bloomStrength');
    bindRange('#env-gb-op', 'greyboxOpacity');

    const bloomChk = this.leftScrollEl.querySelector('#env-bloom-on') as HTMLInputElement | null;
    if (bloomChk) {
      bloomChk.onchange = () => {
        this.store.executeCommand({
          action: 'set_environment',
          env: { bloomEnabled: bloomChk.checked },
        });
      };
    }

    const waterChk = this.leftScrollEl.querySelector('#env-water-on') as HTMLInputElement | null;
    if (waterChk) {
      waterChk.onchange = () => {
        this.store.executeCommand({
          action: 'set_environment',
          env: { waterPlaneEnabled: waterChk.checked },
        });
      };
    }
  }

  private renderRightPanel(): void {
    if (this.rightTab === 'outliner') {
      this.renderOutlinerTab();
      return;
    }
    if (this.rightTab === 'ai') {
      this.renderAIConsoleTab();
      return;
    }
    this.renderInspectorTab();
  }

  private renderInspectorTab(): void {
    const sel = this.store.selection;
    const doc = this.store.doc;

    // 1. Selected Block Inspector
    if (sel?.kind === 'block') {
      const blk = doc.level.blocks.find((b) => b.id === sel.id);
      if (blk) {
        const override = doc.blockOverrides[blk.id];
        const currentMatId = override?.materialId || doc.roleMaterialRules[blk.role] || 'mat_checker_marble';
        const uvScale = override?.uvScale ?? findMaterialAsset(currentMatId).defaultUvScale;

        this.rightScrollEl.innerHTML = `
          <div class="section-box">
            <div class="section-title">
              <span>🧱 白盒体块换肤检视器</span>
              <span class="mono" style="color:var(--text-muted);">${blk.id}</span>
            </div>
            <div class="prop-row">
              <span class="prop-label">体块名称</span>
              <strong>${blk.name}</strong>
            </div>
            <div class="prop-row">
              <span class="prop-label">几何类型 / 语义角色</span>
              <span class="asset-badge">${blk.type} · ${blk.role}</span>
            </div>
            <div class="prop-row">
              <span class="prop-label">尺寸 (W×H×D)</span>
              <span class="mono">${blk.size.join('m × ')}m</span>
            </div>
          </div>

          <div class="section-box">
            <div class="section-title">🎨 Three.js 材质覆盖 (Block Skin)</div>
            <label class="prop-label">选择当前体块专属材质:</label>
            <select class="select-box" id="ins-blk-mat">
              ${THREEJS_MATERIALS.map(
                (m) => `<option value="${m.id}" ${m.id === currentMatId ? 'selected' : ''}>${m.name}</option>`
              ).join('')}
            </select>
            <div class="prop-row">
              <span class="prop-label">UV 贴图平铺缩放 (${uvScale}x)</span>
              <input type="range" min="0.25" max="4" step="0.25" value="${uvScale}" id="ins-blk-uv" />
            </div>
            <div class="prop-row">
              <span class="prop-label">色调染色 (Tint)</span>
              <input type="color" value="${override?.tintColor || '#ffffff'}" id="ins-blk-tint" />
            </div>
            <div style="display:flex;gap:6px;margin-top:4px;">
              <button class="btn sm" id="ins-blk-reset" style="flex:1;">恢复默认角色材质</button>
              <button class="btn primary sm" id="ins-blk-apply-role" style="flex:1;">应用到所有 ${blk.role}</button>
            </div>
          </div>

          <div class="section-box">
            <div class="section-title">🌲 在此体块表面快速生成陈设</div>
            <label class="prop-label">选择要散布或阵列布置的 Three.js 道具:</label>
            <select class="select-box" id="ins-scatter-asset">
              ${THREEJS_MODELS.map((m) => `<option value="${m.id}">${m.name}</option>`).join('')}
            </select>
            <div style="display:flex;gap:6px;margin-top:4px;">
              <button class="btn emerald sm" id="ins-btn-scatter" style="flex:1;">🎲 随机散布 4 个</button>
              <button class="btn primary sm" id="ins-btn-perimeter" style="flex:1;">🏛️ 沿四周边缘阵列</button>
            </div>
          </div>
        `;

        const matSelect = this.rightScrollEl.querySelector('#ins-blk-mat') as HTMLSelectElement;
        matSelect.onchange = () => {
          this.store.executeCommand({
            action: 'skin_block',
            blockId: blk.id,
            override: { materialId: matSelect.value },
          });
        };

        const uvInput = this.rightScrollEl.querySelector('#ins-blk-uv') as HTMLInputElement;
        uvInput.onchange = () => {
          this.store.executeCommand({
            action: 'skin_block',
            blockId: blk.id,
            override: { materialId: currentMatId, uvScale: Number(uvInput.value) },
          });
        };

        const tintInput = this.rightScrollEl.querySelector('#ins-blk-tint') as HTMLInputElement;
        tintInput.onchange = () => {
          this.store.executeCommand({
            action: 'skin_block',
            blockId: blk.id,
            override: { materialId: currentMatId, tintColor: tintInput.value },
          });
        };

        this.rightScrollEl.querySelector('#ins-blk-reset')!.addEventListener('click', () => {
          this.store.executeCommand({ action: 'reset_block_skin', blockId: blk.id });
        });

        this.rightScrollEl.querySelector('#ins-blk-apply-role')!.addEventListener('click', () => {
          this.store.executeCommand({
            action: 'set_role_material',
            role: blk.role,
            materialId: matSelect.value,
          });
        });

        const assetSel = this.rightScrollEl.querySelector('#ins-scatter-asset') as HTMLSelectElement;
        this.rightScrollEl.querySelector('#ins-btn-scatter')!.addEventListener('click', () => {
          this.store.executeCommand({
            action: 'scatter_props_on_block',
            blockId: blk.id,
            assetId: assetSel.value,
            count: 4,
          });
        });

        this.rightScrollEl.querySelector('#ins-btn-perimeter')!.addEventListener('click', () => {
          this.store.executeCommand({
            action: 'place_perimeter_props',
            blockId: blk.id,
            assetId: assetSel.value,
            spacing: 7,
          });
        });
        return;
      }
    }

    // 2. Selected Prop Inspector
    if (sel?.kind === 'prop') {
      const prop = doc.props.find((p) => p.id === sel.id);
      if (prop) {
        const asset = findModelAsset(prop.assetId);
        this.rightScrollEl.innerHTML = `
          <div class="section-box">
            <div class="section-title">
              <span>🕺 3D 道具 / 模型属性</span>
              <span class="mono" style="color:var(--text-muted);">${prop.id}</span>
            </div>
            <div class="prop-row">
              <span class="prop-label">名称</span>
              <input type="text" class="input-text" id="ins-prop-name" value="${prop.name}" style="width:180px;" />
            </div>
            <div class="prop-row">
              <span class="prop-label">切换 Three.js 资产</span>
              <select class="select-box" id="ins-prop-asset" style="width:180px;">
                ${THREEJS_MODELS.map(
                  (m) => `<option value="${m.id}" ${m.id === prop.assetId ? 'selected' : ''}>${m.name}</option>`
                ).join('')}
              </select>
            </div>
            <label class="prop-label">位置 Position (X, Y, Z):</label>
            <div class="vec3-grid">
              <input type="number" step="0.25" class="vec3-input" id="prop-px" value="${prop.position[0]}" />
              <input type="number" step="0.25" class="vec3-input" id="prop-py" value="${prop.position[1]}" />
              <input type="number" step="0.25" class="vec3-input" id="prop-pz" value="${prop.position[2]}" />
            </div>
            <label class="prop-label">旋转 Rotation (RX, RY, RZ °):</label>
            <div class="vec3-grid">
              <input type="number" step="15" class="vec3-input" id="prop-rx" value="${prop.rotation[0]}" />
              <input type="number" step="15" class="vec3-input" id="prop-ry" value="${prop.rotation[1]}" />
              <input type="number" step="15" class="vec3-input" id="prop-rz" value="${prop.rotation[2]}" />
            </div>
            <label class="prop-label">缩放 Scale (SX, SY, SZ):</label>
            <div class="vec3-grid">
              <input type="number" step="0.1" class="vec3-input" id="prop-sx" value="${prop.scale[0]}" />
              <input type="number" step="0.1" class="vec3-input" id="prop-sy" value="${prop.scale[1]}" />
              <input type="number" step="0.1" class="vec3-input" id="prop-sz" value="${prop.scale[2]}" />
            </div>

            ${
              asset.availableAnimations
                ? `
              <div class="prop-row" style="margin-top:4px;">
                <span class="prop-label">🎬 骨骼动画 Clip</span>
                <select class="select-box" id="ins-prop-anim" style="width:160px;">
                  ${asset.availableAnimations
                    .map(
                      (a) =>
                        `<option value="${a}" ${a === prop.animationClip ? 'selected' : ''}>${a}</option>`
                    )
                    .join('')}
                </select>
              </div>
            `
                : ''
            }

            <div style="display:flex;gap:6px;margin-top:6px;">
              <button class="btn sm" id="ins-prop-dup" style="flex:1;">📋 复制 (Ctrl+D)</button>
              <button class="btn sm" id="ins-prop-del" style="flex:1;border-color:#f43f5e;color:#fda4af;">🗑 删除 (Del)</button>
            </div>
          </div>
        `;

        const commitTransform = () => {
          const val = (id: string) => Number((this.rightScrollEl.querySelector(id) as HTMLInputElement).value || 0);
          this.store.executeCommand({
            action: 'update_prop',
            id: prop.id,
            patch: {
              name: (this.rightScrollEl.querySelector('#ins-prop-name') as HTMLInputElement).value,
              assetId: (this.rightScrollEl.querySelector('#ins-prop-asset') as HTMLSelectElement).value,
              position: [val('#prop-px'), val('#prop-py'), val('#prop-pz')],
              rotation: [val('#prop-rx'), val('#prop-ry'), val('#prop-rz')],
              scale: [
                Math.max(0.1, val('#prop-sx')),
                Math.max(0.1, val('#prop-sy')),
                Math.max(0.1, val('#prop-sz')),
              ],
              animationClip: (this.rightScrollEl.querySelector('#ins-prop-anim') as HTMLSelectElement | null)?.value,
            },
          });
        };

        this.rightScrollEl
          .querySelectorAll('input, select')
          .forEach((el) => el.addEventListener('change', commitTransform));

        this.rightScrollEl.querySelector('#ins-prop-dup')!.addEventListener('click', () => {
          this.store.duplicateSelectedProp();
        });
        this.rightScrollEl.querySelector('#ins-prop-del')!.addEventListener('click', () => {
          this.store.setSelection(null);
          this.store.executeCommand({ action: 'delete_prop', id: prop.id });
        });
        return;
      }
    }

    // 3. Selected POI Inspector
    if (sel?.kind === 'poi') {
      const poi = doc.level.pois.find((p) => p.id === sel.id);
      if (poi) {
        const binding = doc.poiBindings[poi.id];
        const curAssetId = binding?.assetId || 'gltf_soldier';
        const asset = findModelAsset(curAssetId);

        this.rightScrollEl.innerHTML = `
          <div class="section-box">
            <div class="section-title">
              <span>📍 POI 角色/模型绑定</span>
              <span class="asset-badge">${poi.category}</span>
            </div>
            <div class="prop-row">
              <span class="prop-label">点位名称</span>
              <strong>${poi.name}</strong>
            </div>
            <label class="prop-label">绑定 Three.js 3D 模型:</label>
            <select class="select-box" id="ins-poi-asset">
              ${THREEJS_MODELS.map(
                (m) => `<option value="${m.id}" ${m.id === curAssetId ? 'selected' : ''}>${m.name}</option>`
              ).join('')}
            </select>
            ${
              asset.availableAnimations
                ? `
              <div class="prop-row">
                <span class="prop-label">🎬 动作 Clip</span>
                <select class="select-box" id="ins-poi-anim" style="width:160px;">
                  ${asset.availableAnimations
                    .map(
                      (a) =>
                        `<option value="${a}" ${a === binding?.animationClip ? 'selected' : ''}>${a}</option>`
                    )
                    .join('')}
                </select>
              </div>
            `
                : ''
            }
          </div>
        `;

        const poiAssetSel = this.rightScrollEl.querySelector('#ins-poi-asset') as HTMLSelectElement;
        const poiAnimSel = this.rightScrollEl.querySelector('#ins-poi-anim') as HTMLSelectElement | null;
        const updatePoi = () => {
          this.store.executeCommand({
            action: 'bind_poi',
            poiId: poi.id,
            binding: {
              assetId: poiAssetSel.value,
              animationClip: poiAnimSel?.value,
            },
          });
        };
        poiAssetSel.onchange = updatePoi;
        if (poiAnimSel) poiAnimSel.onchange = updatePoi;
        return;
      }
    }

    // 4. Default Inspector: Global Role -> Material Mapping Matrix
    const roles = Object.keys(ROLE_LABELS) as BlockRole[];
    this.rightScrollEl.innerHTML = `
      <div class="section-box">
        <div class="section-title">🎨 全局白盒语义角色 (Role) 材质映射表</div>
        <div class="asset-desc">
          自动将 LevelBuilder 白盒中的不同语义角色映射到对应的 Three.js PBR 材质或着色器。点击 3D 视口中的任意体块或道具可单独微调。
        </div>
        ${roles
          .map((role) => {
            const curMat = doc.roleMaterialRules[role] || 'mat_checker_marble';
            return `
              <div class="prop-row" style="margin-top:4px;">
                <span class="prop-label" style="font-size:11px;">${ROLE_LABELS[role]}</span>
                <select class="select-box" data-role-select="${role}" style="width:165px;padding:4px 6px;font-size:11px;">
                  ${THREEJS_MATERIALS.map(
                    (m) => `<option value="${m.id}" ${m.id === curMat ? 'selected' : ''}>${m.name.split(' ')[0]}</option>`
                  ).join('')}
                </select>
              </div>
            `;
          })
          .join('')}
      </div>
    `;

    this.rightScrollEl.querySelectorAll<HTMLSelectElement>('[data-role-select]').forEach((selEl) => {
      selEl.onchange = () => {
        const role = selEl.dataset.roleSelect as BlockRole;
        this.store.executeCommand({
          action: 'set_role_material',
          role,
          materialId: selEl.value,
        });
      };
    });
  }

  private renderOutlinerTab(): void {
    const doc = this.store.doc;
    const sel = this.store.selection;

    this.rightScrollEl.innerHTML = `
      <div class="section-box">
        <div class="section-title">
          <span>🌲 已摆放 3D 道具 (${doc.props.length})</span>
          <button class="btn sm" id="out-clear-props">清空道具</button>
        </div>
        ${
          doc.props.length === 0
            ? '<div class="asset-desc">暂无道具，可从左侧资源库点击放置或使用顶部 AI 主题装扮。</div>'
            : doc.props
                .map(
                  (p) => `
              <div class="outliner-item ${sel?.kind === 'prop' && sel.id === p.id ? 'selected' : ''}" data-sel-prop="${p.id}">
                <span>🕺 ${p.name}</span>
                <span class="mono" style="font-size:10px;color:var(--text-muted);">${p.assetId}</span>
              </div>
            `
                )
                .join('')
        }
      </div>

      <div class="section-box">
        <div class="section-title">📍 关卡 POI 角色点位 (${doc.level.pois.length})</div>
        ${doc.level.pois
          .map((poi) => {
            const bind = doc.poiBindings[poi.id];
            return `
              <div class="outliner-item ${sel?.kind === 'poi' && sel.id === poi.id ? 'selected' : ''}" data-sel-poi="${poi.id}">
                <span>🎯 ${poi.name}</span>
                <span class="mono" style="font-size:10px;color:#34d399;">${bind?.assetId || '未绑定'}</span>
              </div>
            `;
          })
          .join('')}
      </div>

      <div class="section-box">
        <div class="section-title">🧱 白盒几何体块 (${doc.level.blocks.length})</div>
        ${doc.level.blocks
          .map((b) => {
            const matId = doc.blockOverrides[b.id]?.materialId || doc.roleMaterialRules[b.role];
            return `
              <div class="outliner-item ${sel?.kind === 'block' && sel.id === b.id ? 'selected' : ''}" data-sel-blk="${b.id}">
                <span>🧱 ${b.name}</span>
                <span class="mono" style="font-size:10px;color:#38bdf8;">${matId}</span>
              </div>
            `;
          })
          .join('')}
      </div>
    `;

    this.rightScrollEl.querySelector('#out-clear-props')?.addEventListener('click', () => {
      this.store.executeCommand({ action: 'clear_props' });
    });

    this.rightScrollEl.querySelectorAll<HTMLElement>('[data-sel-prop]').forEach((el) => {
      el.onclick = () => {
        this.store.setSelection({ kind: 'prop', id: el.dataset.selProp! });
        this.viewport.frameSelected();
      };
    });
    this.rightScrollEl.querySelectorAll<HTMLElement>('[data-sel-poi]').forEach((el) => {
      el.onclick = () => {
        this.store.setSelection({ kind: 'poi', id: el.dataset.selPoi! });
        this.viewport.frameSelected();
      };
    });
    this.rightScrollEl.querySelectorAll<HTMLElement>('[data-sel-blk]').forEach((el) => {
      el.onclick = () => {
        this.store.setSelection({ kind: 'block', id: el.dataset.selBlk! });
        this.viewport.frameSelected();
      };
    });
  }

  private renderAIConsoleTab(): void {
    const sampleBatch = JSON.stringify(
      [
        { action: 'auto_dress', theme: 'cyberpunk_neon' },
        {
          action: 'place_prop',
          prop: {
            name: '中庭展示头盔',
            assetId: 'gltf_damaged_helmet',
            position: [0, 0.2, 2],
            scale: [1.5, 1.5, 1.5],
          },
        },
      ],
      null,
      2
    );

    this.rightScrollEl.innerHTML = `
      <div class="section-box">
        <div class="section-title">✨ 网页端 AI 自然语言装扮助手</div>
        <div class="asset-desc">
          无需命令行！直接在下方或 3D 视口底部输入中文指令，AI 会自动调用 Three.js 材质、GLTF 模型、灯光与天空资源装扮白盒：
        </div>
        <div style="display:flex;gap:6px;">
          <input
            type="text"
            class="input-text"
            id="panel-ai-nl-input"
            placeholder="例如：把墙换成红砖，庭院放6个木箱和4棵松树..."
          />
          <button class="btn primary sm" id="panel-ai-nl-btn">发送</button>
        </div>
        <div style="display:flex;flex-direction:column;gap:6px;max-height:220px;overflow-y:auto;margin-top:4px;">
          ${this.aiChatHistory
            .map(
              (item) => `
            <div style="background:#060a14;border:1px solid var(--border-strong);border-radius:6px;padding:7px;font-size:11.5px;">
              <div style="color:#38bdf8;font-weight:600;margin-bottom:3px;">🗣️ "${item.prompt}" <span style="color:var(--text-dim);font-weight:400;float:right;">${item.time}</span></div>
              <div style="color:#cbd5e1;line-height:1.4;">🤖 ${item.reply}</div>
            </div>
          `
            )
            .join('')}
        </div>
      </div>

      <div class="section-box">
        <div class="section-title">⚡ 在线执行 AI 结构化 JSON 指令</div>
        <textarea id="ai-json-box" class="input-text mono" rows="8" style="font-size:11px;resize:vertical;">${sampleBatch}</textarea>
        <button class="btn primary" id="btn-run-ai-json">🚀 在网页中执行 JSON 装扮指令</button>
      </div>
    `;

    const nlInput = this.rightScrollEl.querySelector('#panel-ai-nl-input') as HTMLInputElement;
    const nlBtn = this.rightScrollEl.querySelector('#panel-ai-nl-btn') as HTMLButtonElement;
    const submitNL = () => {
      if (!nlInput.value.trim()) return;
      this.runNaturalLanguagePrompt(nlInput.value);
      nlInput.value = '';
    };
    nlBtn.onclick = submitNL;
    nlInput.addEventListener('keydown', (e) => {
      if (e.key === 'Enter') {
        e.preventDefault();
        submitNL();
      }
    });

    this.rightScrollEl.querySelector('#btn-run-ai-json')!.addEventListener('click', () => {
      const raw = (this.rightScrollEl.querySelector('#ai-json-box') as HTMLTextAreaElement).value;
      try {
        const parsed = JSON.parse(raw);
        const list: DresserAICommand[] = Array.isArray(parsed) ? parsed : [parsed];
        this.store.executeBatchCommands(list);
      } catch (e) {
        alert(`JSON 语法错误: ${(e as Error).message}`);
      }
    });
  }

  private renderFooter(): void {
    this.footerEl.innerHTML = `
      <span>💬 状态: <strong style="color:#f8fafc;">${this.store.lastLogMessage}</strong></span>
      <span class="mono">Three.js r170 Official Assets · https://threejs.org/examples</span>
    `;
  }
}

new LevelDresserApp(document.getElementById('app')!);
