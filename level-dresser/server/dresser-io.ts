import fs from 'fs';
import path from 'path';
import { fileURLToPath } from 'url';
import { createInitialDressedDocument } from '../src/core/auto-dresser';
import { AutoDressThemeId, DressedLevelDocument, LevelDocument } from '../src/core/types';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

export const DRESSER_ROOT = path.resolve(__dirname, '..');
export const DRESSED_FILE_PATH = path.resolve(DRESSER_ROOT, 'dressed-levels', 'current.dressed.json');
export const LEVELBUILDER_DEFAULT_PATH = path.resolve(DRESSER_ROOT, '..', 'levels', 'current.level.json');
export const DRESSER_PORT = Number(process.env.LEVELDRESSER_PORT || 4400);

export function loadLevelBuilderFile(customPath?: string): LevelDocument | null {
  const targetPath = customPath ? path.resolve(process.cwd(), customPath) : LEVELBUILDER_DEFAULT_PATH;
  try {
    if (!fs.existsSync(targetPath)) return null;
    const raw = fs.readFileSync(targetPath, 'utf-8');
    const parsed = JSON.parse(raw);
    if (Array.isArray(parsed?.blocks)) return parsed as LevelDocument;
    if (Array.isArray(parsed?.doc?.blocks)) return parsed.doc as LevelDocument;
    return null;
  } catch {
    return null;
  }
}

export function loadDressedFile(): DressedLevelDocument {
  const dir = path.dirname(DRESSED_FILE_PATH);
  if (!fs.existsSync(dir)) {
    fs.mkdirSync(dir, { recursive: true });
  }
  if (fs.existsSync(DRESSED_FILE_PATH)) {
    try {
      const raw = fs.readFileSync(DRESSED_FILE_PATH, 'utf-8');
      const parsed = JSON.parse(raw);
      if (parsed && parsed.level && Array.isArray(parsed.level.blocks)) {
        return parsed as DressedLevelDocument;
      }
    } catch {
      // fall through to create fresh
    }
  }

  // Try loading from ../levels/current.level.json on first boot if available
  const lbLevel = loadLevelBuilderFile();
  const initial = createInitialDressedDocument(lbLevel || undefined);
  writeDressedFile(initial);
  return initial;
}

export function writeDressedFile(doc: DressedLevelDocument): string {
  const dir = path.dirname(DRESSED_FILE_PATH);
  if (!fs.existsSync(dir)) {
    fs.mkdirSync(dir, { recursive: true });
  }
  const text = JSON.stringify(doc, null, 2);
  fs.writeFileSync(DRESSED_FILE_PATH, text, 'utf-8');
  return text;
}

export async function saveDressedViaBridgeOrFile(
  doc: DressedLevelDocument,
  message: string
): Promise<void> {
  try {
    const resp = await fetch(`http://127.0.0.1:${DRESSER_PORT}/api/dressed-level`, {
      method: 'PUT',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ doc, message }),
    });
    if (resp.ok) return;
  } catch {
    // Bridge server not running; write directly to disk
  }
  writeDressedFile(doc);
}
