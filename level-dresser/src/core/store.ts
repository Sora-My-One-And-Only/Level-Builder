import { applyDresserCommand, createInitialDressedDocument } from './auto-dresser';
import {
  AutoDressThemeId,
  DressedLevelDocument,
  DresserAICommand,
  LevelDocument,
  PlacedProp,
} from './types';

export type SelectionTarget =
  | { kind: 'block'; id: string }
  | { kind: 'prop'; id: string }
  | { kind: 'poi'; id: string }
  | null;

export type ActiveDresserTool =
  | { mode: 'select' }
  | { mode: 'place_prop'; assetId: string }
  | { mode: 'paint_material'; materialId: string };

export type GizmoTransformMode = 'translate' | 'rotate' | 'scale';

type Listener = () => void;

export class DresserStore {
  public doc: DressedLevelDocument;
  public selection: SelectionTarget = null;
  public activeTool: ActiveDresserTool = { mode: 'select' };
  public gizmoMode: GizmoTransformMode = 'translate';
  public isPlaytesting = false;
  public bridgeConnected = false;
  public lastLogMessage = '已就绪 · 连接 Three.js 官方资源库';

  private listeners = new Set<Listener>();
  private viewportListeners = new Set<Listener>();
  private undoStack: string[] = [];
  private redoStack: string[] = [];
  private ws: WebSocket | null = null;
  private frameCallback: (() => void) | null = null;

  constructor() {
    this.doc = createInitialDressedDocument();
    this.connectBridge();
  }

  public subscribe(fn: Listener): () => void {
    this.listeners.add(fn);
    return () => this.listeners.delete(fn);
  }

  public subscribeViewport(fn: Listener): () => void {
    this.viewportListeners.add(fn);
    return () => this.viewportListeners.delete(fn);
  }

  public onFrameRequested(fn: () => void): void {
    this.frameCallback = fn;
  }

  public requestFrameSelected(): void {
    if (this.frameCallback) this.frameCallback();
  }

  public notify(syncServer = true): void {
    for (const fn of this.listeners) fn();
    for (const fn of this.viewportListeners) fn();
    if (syncServer) {
      this.sendClientUpdate();
    }
  }

  public notifyViewportOnly(syncServer = true): void {
    for (const fn of this.viewportListeners) fn();
    if (syncServer) {
      this.sendClientUpdate();
    }
  }

  public pushUndo(): void {
    this.undoStack.push(JSON.stringify(this.doc));
    if (this.undoStack.length > 40) this.undoStack.shift();
    this.redoStack = [];
  }

  public undo(): string | null {
    const prev = this.undoStack.pop();
    if (!prev) return null;
    this.redoStack.push(JSON.stringify(this.doc));
    this.doc = JSON.parse(prev);
    this.lastLogMessage = '已撤销上一步装扮操作';
    this.notify(true);
    return this.lastLogMessage;
  }

  public redo(): string | null {
    const next = this.redoStack.pop();
    if (!next) return null;
    this.undoStack.push(JSON.stringify(this.doc));
    this.doc = JSON.parse(next);
    this.lastLogMessage = '已重做装扮操作';
    this.notify(true);
    return this.lastLogMessage;
  }

  public executeCommand(cmd: DresserAICommand, recordUndo = true): string {
    if (recordUndo) this.pushUndo();
    const res = applyDresserCommand(this.doc, cmd);
    this.doc = res.doc;
    this.lastLogMessage = res.message;
    if (cmd.action === 'place_prop' && res.affectedIds[0]) {
      this.selection = { kind: 'prop', id: res.affectedIds[0] };
    }
    this.notify(true);
    return res.message;
  }

  public executeBatchCommands(cmds: DresserAICommand[]): string {
    if (cmds.length === 0) return '无有效指令';
    this.pushUndo();
    let cur = this.doc;
    const msgs: string[] = [];
    for (const c of cmds) {
      const out = applyDresserCommand(cur, c);
      cur = out.doc;
      msgs.push(out.message);
    }
    this.doc = cur;
    this.lastLogMessage = msgs.join(' | ');
    this.notify(true);
    return this.lastLogMessage;
  }

  public setSelection(sel: SelectionTarget): void {
    this.selection = sel;
    this.notify(false);
  }

  public setActiveTool(tool: ActiveDresserTool): void {
    this.activeTool = tool;
    this.notify(false);
  }

  public setGizmoMode(mode: GizmoTransformMode): void {
    this.gizmoMode = mode;
    this.notify(false);
  }

  public updatePropLive(id: string, patch: Partial<PlacedProp>): void {
    const p = this.doc.props.find((item) => item.id === id);
    if (!p) return;
    Object.assign(p, patch);
    this.doc.updatedAt = new Date().toISOString();
    this.notifyViewportOnly(true);
  }

  public duplicateSelectedProp(): PlacedProp | null {
    if (this.selection?.kind !== 'prop') return null;
    const orig = this.doc.props.find((p) => p.id === this.selection!.id);
    if (!orig) return null;
    this.pushUndo();
    const copy: PlacedProp = {
      ...structuredClone(orig),
      id: `prop_${Math.random().toString(36).slice(2, 8)}`,
      name: `${orig.name}_副本`,
      position: [
        Number((orig.position[0] + 1.0).toFixed(2)),
        orig.position[1],
        Number((orig.position[2] + 1.0).toFixed(2)),
      ],
    };
    this.doc.props.push(copy);
    this.selection = { kind: 'prop', id: copy.id };
    this.lastLogMessage = `已复制道具 "${copy.name}"`;
    this.notify(true);
    return copy;
  }

  public importLevelDocument(levelDoc: LevelDocument, theme?: AutoDressThemeId): string {
    return this.executeCommand({
      action: 'import_level',
      level: levelDoc,
      autoDressTheme: theme,
    });
  }

  public async syncFromLevelBuilderWorkspace(theme?: AutoDressThemeId): Promise<string> {
    try {
      const resp = await fetch('/api/import-levelbuilder', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ theme }),
      });
      if (!resp.ok) {
        const err = await resp.json().catch(() => ({ error: resp.statusText }));
        throw new Error(err.error || '读取 LevelBuilder 关卡失败');
      }
      const data = await resp.json();
      if (data.doc) {
        this.pushUndo();
        this.doc = data.doc;
        this.lastLogMessage = data.message || '已从 LevelBuilder 同步最新白盒关卡并自动装扮';
        this.notify(false);
      }
      return this.lastLogMessage;
    } catch (e) {
      throw new Error((e as Error).message);
    }
  }

  private connectBridge(): void {
    try {
      // Load initial document from Bridge server if running
      fetch('/api/dressed-level')
        .then((r) => (r.ok ? r.json() : null))
        .then((data) => {
          if (data?.doc) {
            this.doc = data.doc;
            this.bridgeConnected = true;
            this.lastLogMessage = '已连接 LevelDresser AI Bridge 服务';
            this.notify(false);
          }
        })
        .catch(() => {
          // Offline / static mode works seamlessly too
        });

      const proto = window.location.protocol === 'https:' ? 'wss:' : 'ws:';
      const wsUrl = `${proto}//${window.location.host}/ws`;
      const ws = new WebSocket(wsUrl);
      this.ws = ws;

      ws.onopen = () => {
        this.bridgeConnected = true;
        this.notify(false);
      };

      ws.onmessage = (ev) => {
        try {
          const msg = JSON.parse(String(ev.data));
          if (msg.type === 'dressed_updated' && msg.doc) {
            this.doc = msg.doc;
            if (msg.message) this.lastLogMessage = msg.message;
            this.notify(false);
          }
        } catch {
          // ignore malformed ws message
        }
      };

      ws.onclose = () => {
        this.bridgeConnected = false;
        this.ws = null;
        this.notify(false);
        setTimeout(() => this.connectBridge(), 3000);
      };
    } catch {
      // ignore in pure static environment
    }
  }

  private sendClientUpdate(): void {
    if (this.ws && this.ws.readyState === WebSocket.OPEN) {
      this.ws.send(
        JSON.stringify({
          type: 'client_update',
          doc: this.doc,
        })
      );
    }
  }
}
