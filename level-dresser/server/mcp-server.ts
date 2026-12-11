import readline from 'readline';
import {
  AUTO_DRESS_THEMES,
  THREEJS_MATERIALS,
  THREEJS_MODELS,
  THREEJS_SKY_PRESETS,
} from '../src/catalog/threejs-catalog';
import { applyDresserCommand } from '../src/core/auto-dresser';
import { AutoDressThemeId, DresserAICommand } from '../src/core/types';
import {
  loadDressedFile,
  loadLevelBuilderFile,
  saveDressedViaBridgeOrFile,
} from './dresser-io';

const TOOLS = [
  {
    name: 'get_dressed_level_status',
    description:
      'Get the current LevelDresser document, including imported LevelBuilder greybox blocks, applied Three.js materials, POI 3D character bindings, placed 3D props, and environment lighting.',
    inputSchema: {
      type: 'object',
      properties: {},
    },
  },
  {
    name: 'get_threejs_catalog',
    description:
      'List all available official Three.js materials (PBR textures, dynamic Water, Neon shaders), GLTF 3D models (Soldier, RobotExpressive, DamagedHelmet, LeePerrySmith, Horse, Flamingo, Parrot), kitbash props, and Sky/HDRI presets.',
    inputSchema: {
      type: 'object',
      properties: {},
    },
  },
  {
    name: 'sync_levelbuilder_greybox',
    description:
      'Import the latest greybox level from ../levels/current.level.json (or a custom file path) and apply an AI auto-dressing theme.',
    inputSchema: {
      type: 'object',
      properties: {
        file: { type: 'string', description: 'Optional path to .level.json file' },
        theme: {
          type: 'string',
          enum: [
            'courtyard_classic',
            'cyberpunk_neon',
            'ancient_ruins',
            'industrial_warehouse',
            'threejs_showcase',
          ],
          description: 'Auto-dressing theme ID',
        },
      },
    },
  },
  {
    name: 'execute_dresser_commands',
    description:
      'Execute one or more LevelDresser AI commands (auto_dress, set_role_material, skin_block, place_prop, scatter_props_on_block, place_perimeter_props, bind_poi, set_environment) and live-sync to the 3D web workbench.',
    inputSchema: {
      type: 'object',
      properties: {
        commands: {
          type: 'array',
          description: 'Array of DresserAICommand objects',
          items: { type: 'object' },
        },
      },
      required: ['commands'],
    },
  },
];

function sendResponse(id: number | string | null, result: unknown): void {
  process.stdout.write(JSON.stringify({ jsonrpc: '2.0', id, result }) + '\n');
}

function sendError(id: number | string | null, code: number, message: string): void {
  process.stdout.write(JSON.stringify({ jsonrpc: '2.0', id, error: { code, message } }) + '\n');
}

function toolError(id: number | string | null, message: string): void {
  sendResponse(id, { content: [{ type: 'text', text: message }], isError: true });
}

const rl = readline.createInterface({ input: process.stdin, terminal: false });

rl.on('line', async (line) => {
  if (!line.trim()) return;
  let req: {
    id?: number | string | null;
    method?: string;
    params?: { name?: string; arguments?: Record<string, unknown> };
  };
  try {
    req = JSON.parse(line);
  } catch (err) {
    sendError(null, -32700, `Parse error: ${(err as Error).message}`);
    return;
  }

  const { method, params } = req;
  const id = req.id ?? null;
  if (req.id === undefined) return;

  try {
    if (method === 'initialize') {
      sendResponse(id, {
        protocolVersion: '2024-11-05',
        capabilities: { tools: {} },
        serverInfo: { name: 'leveldresser-mcp', version: '1.0.0' },
      });
      return;
    }

    if (method === 'ping') {
      sendResponse(id, {});
      return;
    }

    if (method === 'tools/list') {
      sendResponse(id, { tools: TOOLS });
      return;
    }

    if (method === 'tools/call') {
      const toolName = params?.name;
      const args = params?.arguments || {};

      if (toolName === 'get_dressed_level_status') {
        const doc = loadDressedFile();
        sendResponse(id, {
          content: [{ type: 'text', text: JSON.stringify(doc, null, 2) }],
        });
        return;
      }

      if (toolName === 'get_threejs_catalog') {
        sendResponse(id, {
          content: [
            {
              type: 'text',
              text: JSON.stringify(
                {
                  themes: AUTO_DRESS_THEMES,
                  materials: THREEJS_MATERIALS,
                  models: THREEJS_MODELS,
                  skyPresets: THREEJS_SKY_PRESETS,
                },
                null,
                2
              ),
            },
          ],
        });
        return;
      }

      if (toolName === 'sync_levelbuilder_greybox') {
        const lb = loadLevelBuilderFile(args.file as string | undefined);
        if (!lb) {
          toolError(id, 'Could not find LevelBuilder .level.json file');
          return;
        }
        const doc = loadDressedFile();
        const out = applyDresserCommand(doc, {
          action: 'import_level',
          level: lb,
          autoDressTheme: (args.theme as AutoDressThemeId | undefined) || 'courtyard_classic',
        });
        await saveDressedViaBridgeOrFile(out.doc, `[MCP] ${out.message}`);
        sendResponse(id, {
          content: [{ type: 'text', text: JSON.stringify({ ok: true, message: out.message }, null, 2) }],
        });
        return;
      }

      if (toolName === 'execute_dresser_commands') {
        const cmds = (Array.isArray(args.commands) ? args.commands : []) as DresserAICommand[];
        if (cmds.length === 0) {
          toolError(id, 'Provide a non-empty commands array');
          return;
        }
        let doc = loadDressedFile();
        const messages: string[] = [];
        for (const c of cmds) {
          const out = applyDresserCommand(doc, c);
          doc = out.doc;
          messages.push(out.message);
        }
        await saveDressedViaBridgeOrFile(doc, `[MCP] ${messages.join(' | ')}`);
        sendResponse(id, {
          content: [
            {
              type: 'text',
              text: JSON.stringify({ ok: true, messages, propCount: doc.props.length }, null, 2),
            },
          ],
        });
        return;
      }

      toolError(id, `Unknown tool: ${toolName}`);
      return;
    }

    sendError(id, -32601, `Method not found: ${method}`);
  } catch (err) {
    sendError(id, -32603, (err as Error).message);
  }
});
