import chokidar from 'chokidar';
import cors from 'cors';
import express from 'express';
import fs from 'fs';
import http from 'http';
import { WebSocket, WebSocketServer } from 'ws';
import {
  AUTO_DRESS_THEMES,
  THREEJS_MATERIALS,
  THREEJS_MODELS,
  THREEJS_SKY_PRESETS,
} from '../src/catalog/threejs-catalog';
import { applyDresserCommand } from '../src/core/auto-dresser';
import { AutoDressThemeId, DressedLevelDocument, DresserAICommand } from '../src/core/types';
import {
  DRESSED_FILE_PATH,
  DRESSER_PORT,
  LEVELBUILDER_DEFAULT_PATH,
  loadDressedFile,
  loadLevelBuilderFile,
  writeDressedFile,
} from './dresser-io';

let currentDoc: DressedLevelDocument = loadDressedFile();
let lastWrittenText = JSON.stringify(currentDoc, null, 2);
let pendingTimer: NodeJS.Timeout | null = null;

function saveNow(doc: DressedLevelDocument): void {
  if (pendingTimer) {
    clearTimeout(pendingTimer);
    pendingTimer = null;
  }
  currentDoc = doc;
  lastWrittenText = writeDressedFile(doc);
}

function saveDeferred(doc: DressedLevelDocument): void {
  currentDoc = doc;
  if (pendingTimer) return;
  pendingTimer = setTimeout(() => {
    pendingTimer = null;
    lastWrittenText = writeDressedFile(currentDoc);
  }, 200);
}

const app = express();
app.use(cors());
app.use(express.json({ limit: '15mb' }));

const server = http.createServer(app);
const wss = new WebSocketServer({ server, path: '/ws' });

function broadcastDressed(message?: string, excludeWs?: WebSocket): void {
  const payload = JSON.stringify({
    type: 'dressed_updated',
    doc: currentDoc,
    message,
  });
  for (const client of wss.clients) {
    if (client !== excludeWs && client.readyState === WebSocket.OPEN) {
      client.send(payload);
    }
  }
}

wss.on('connection', (ws) => {
  ws.on('message', (raw) => {
    try {
      const msg = JSON.parse(String(raw));
      if (msg.type === 'client_update' && msg.doc?.level?.blocks) {
        saveDeferred(msg.doc as DressedLevelDocument);
        broadcastDressed('Web 视口装扮编辑同步', ws);
      }
    } catch {
      // ignore invalid ws payload
    }
  });
});

// Watch dressed-levels/current.dressed.json for external AI / CLI edits
chokidar
  .watch(DRESSED_FILE_PATH, {
    ignoreInitial: true,
    awaitWriteFinish: { stabilityThreshold: 80, pollInterval: 20 },
  })
  .on('all', (ev) => {
    if (ev !== 'change' && ev !== 'add') return;
    try {
      const raw = fs.readFileSync(DRESSED_FILE_PATH, 'utf-8');
      if (raw === lastWrittenText) return;
      const parsed = JSON.parse(raw);
      if (!parsed?.level?.blocks) return;
      currentDoc = parsed;
      lastWrittenText = raw;
      broadcastDressed('检测到外部 AI 修改 current.dressed.json，已实时热更新');
    } catch {
      // ignore partial file write
    }
  });

// REST API
app.get('/api/dressed-level', (_req, res) => {
  res.json({
    doc: currentDoc,
    summary: {
      levelName: currentDoc.level.metadata?.name,
      activeTheme: currentDoc.activeTheme,
      blockCount: currentDoc.level.blocks.length,
      poiCount: currentDoc.level.pois.length,
      propCount: currentDoc.props.length,
      skyPreset: currentDoc.environment.skyPreset,
    },
  });
});

app.put('/api/dressed-level', (req, res) => {
  const doc = req.body?.doc as DressedLevelDocument | undefined;
  if (!doc || !Array.isArray(doc.level?.blocks)) {
    res.status(400).json({ error: 'Invalid DressedLevelDocument payload' });
    return;
  }
  saveNow(doc);
  broadcastDressed(req.body?.message || '全量更新装扮关卡');
  res.json({ ok: true });
});

app.get('/api/catalog', (_req, res) => {
  res.json({
    themes: AUTO_DRESS_THEMES,
    materials: THREEJS_MATERIALS,
    models: THREEJS_MODELS,
    skyPresets: THREEJS_SKY_PRESETS,
  });
});

app.post('/api/command', (req, res) => {
  const body = req.body;
  const rawList = Array.isArray(body) ? body : Array.isArray(body?.command) ? body.command : [body?.command ?? body];
  const cmds = rawList.filter(
    (c: unknown): c is DresserAICommand =>
      Boolean(c && typeof c === 'object' && typeof (c as { action?: unknown }).action === 'string')
  );
  if (cmds.length === 0) {
    res.status(400).json({ error: 'Provide a command object or array with an "action" field' });
    return;
  }

  let nextDoc = currentDoc;
  const messages: string[] = [];
  const affectedIds: string[] = [];

  for (const cmd of cmds) {
    const out = applyDresserCommand(nextDoc, cmd);
    nextDoc = out.doc;
    messages.push(out.message);
    affectedIds.push(...out.affectedIds);
  }

  saveNow(nextDoc);
  broadcastDressed(messages.join(' | '));
  res.json({ ok: true, messages, affectedIds, doc: currentDoc });
});

app.post('/api/import-levelbuilder', (req, res) => {
  const customFile = req.body?.file as string | undefined;
  const theme = (req.body?.theme as AutoDressThemeId | undefined) || undefined;
  const lbLevel = loadLevelBuilderFile(customFile);
  if (!lbLevel) {
    res.status(404).json({
      error: `未找到 LevelBuilder 关卡文件 (${customFile || LEVELBUILDER_DEFAULT_PATH})`,
    });
    return;
  }
  const out = applyDresserCommand(currentDoc, {
    action: 'import_level',
    level: lbLevel,
    autoDressTheme: theme,
  });
  saveNow(out.doc);
  broadcastDressed(out.message);
  res.json({ ok: true, message: out.message, doc: currentDoc });
});

server.listen(DRESSER_PORT, '127.0.0.1', () => {
  console.log(`[LevelDresser Bridge] Listening on http://127.0.0.1:${DRESSER_PORT}`);
  console.log(`[LevelDresser Bridge] Dressed file: ${DRESSED_FILE_PATH}`);
});
