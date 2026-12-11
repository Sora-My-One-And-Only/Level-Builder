import {
  AUTO_DRESS_THEMES,
  THREEJS_MATERIALS,
  THREEJS_MODELS,
  THREEJS_SKY_PRESETS,
} from '../src/catalog/threejs-catalog';
import { applyDresserCommand } from '../src/core/auto-dresser';
import {
  AutoDressThemeId,
  BlockRole,
  DresserAICommand,
  SkyPresetId,
  Vec3,
} from '../src/core/types';
import {
  loadDressedFile,
  loadLevelBuilderFile,
  saveDressedViaBridgeOrFile,
} from './dresser-io';

function getFlag(args: string[], flag: string): string | undefined {
  const idx = args.indexOf(flag);
  if (idx !== -1 && idx + 1 < args.length) return args[idx + 1];
  return undefined;
}

function parseVec3(str: string | undefined, fallback: Vec3 = [0, 0, 0]): Vec3 {
  if (!str) return fallback;
  const parts = str.split(',').map((s) => Number(s.trim()));
  return [parts[0] || 0, parts[1] || 0, parts[2] || 0];
}

async function main() {
  const args = process.argv.slice(2);
  const sub = args[0] || 'help';

  if (sub === 'help' || sub === '--help' || sub === '-h') {
    printHelp();
    return;
  }

  if (sub === 'catalog') {
    console.log(
      JSON.stringify(
        {
          themes: AUTO_DRESS_THEMES.map((t) => ({ id: t.id, name: t.name, description: t.description })),
          materials: THREEJS_MATERIALS.map((m) => ({
            id: m.id,
            name: m.name,
            recommendedRoles: m.recommendedRoles,
            sourceUrl: m.sourceUrl,
          })),
          models: THREEJS_MODELS.map((m) => ({
            id: m.id,
            name: m.name,
            kind: m.kind,
            category: m.category,
            animations: m.availableAnimations,
            sourceUrl: m.sourceUrl,
          })),
          skyPresets: THREEJS_SKY_PRESETS.map((s) => ({ id: s.id, name: s.name, sourceUrl: s.sourceUrl })),
        },
        null,
        2
      )
    );
    return;
  }

  const doc = loadDressedFile();

  if (sub === 'status') {
    console.log(
      JSON.stringify(
        {
          levelName: doc.level.metadata?.name,
          activeTheme: doc.activeTheme,
          environment: doc.environment,
          roleMaterialRules: doc.roleMaterialRules,
          blockCount: doc.level.blocks.length,
          blocks: doc.level.blocks.map((b) => ({
            id: b.id,
            name: b.name,
            type: b.type,
            role: b.role,
            position: b.position,
            size: b.size,
            appliedMaterial: doc.blockOverrides[b.id]?.materialId || doc.roleMaterialRules[b.role],
          })),
          poiCount: doc.level.pois.length,
          pois: doc.level.pois.map((p) => ({
            id: p.id,
            name: p.name,
            category: p.category,
            position: p.position,
            boundModel: doc.poiBindings[p.id]?.assetId || null,
          })),
          propCount: doc.props.length,
          props: doc.props,
        },
        null,
        2
      )
    );
    return;
  }

  if (sub === 'sync-levelbuilder' || sub === 'import-level') {
    const file = getFlag(args, '--file');
    const theme = (getFlag(args, '--theme') as AutoDressThemeId | undefined) || 'courtyard_classic';
    const lb = loadLevelBuilderFile(file);
    if (!lb) {
      console.error(`Error: Could not load LevelBuilder file (${file || '../levels/current.level.json'})`);
      process.exit(1);
    }
    const out = applyDresserCommand(doc, {
      action: 'import_level',
      level: lb,
      autoDressTheme: theme,
    });
    await saveDressedViaBridgeOrFile(out.doc, `[CLI] ${out.message}`);
    console.log(JSON.stringify({ ok: true, message: out.message }, null, 2));
    return;
  }

  if (sub === 'auto-dress') {
    const theme = (getFlag(args, '--theme') as AutoDressThemeId) || 'courtyard_classic';
    const out = applyDresserCommand(doc, { action: 'auto_dress', theme });
    await saveDressedViaBridgeOrFile(out.doc, `[CLI] ${out.message}`);
    console.log(JSON.stringify({ ok: true, message: out.message, propCount: out.doc.props.length }, null, 2));
    return;
  }

  if (sub === 'set-role-material') {
    const role = (getFlag(args, '--role') as BlockRole) || 'walkable';
    const materialId = getFlag(args, '--material') || 'mat_checker_marble';
    const out = applyDresserCommand(doc, { action: 'set_role_material', role, materialId });
    await saveDressedViaBridgeOrFile(out.doc, `[CLI] ${out.message}`);
    console.log(JSON.stringify({ ok: true, message: out.message }, null, 2));
    return;
  }

  if (sub === 'skin-block') {
    const blockId = getFlag(args, '--id');
    const materialId = getFlag(args, '--material') || 'mat_brick_wall';
    if (!blockId) {
      console.error('Error: --id <block_id> is required');
      process.exit(1);
    }
    const uvScale = getFlag(args, '--uv-scale') ? Number(getFlag(args, '--uv-scale')) : undefined;
    const tintColor = getFlag(args, '--tint');
    const out = applyDresserCommand(doc, {
      action: 'skin_block',
      blockId,
      override: { materialId, uvScale, tintColor },
    });
    await saveDressedViaBridgeOrFile(out.doc, `[CLI] ${out.message}`);
    console.log(JSON.stringify({ ok: true, message: out.message }, null, 2));
    return;
  }

  if (sub === 'place-prop') {
    const assetId = getFlag(args, '--asset') || 'prop_wooden_crate';
    const name = getFlag(args, '--name');
    const position = parseVec3(getFlag(args, '--pos'), [0, 0, 0]);
    const rotation = parseVec3(getFlag(args, '--rot'), [0, 0, 0]);
    const scale = parseVec3(getFlag(args, '--scale'), [1, 1, 1]);
    const animationClip = getFlag(args, '--anim');
    const out = applyDresserCommand(doc, {
      action: 'place_prop',
      prop: { assetId, name, position, rotation, scale, animationClip },
    });
    await saveDressedViaBridgeOrFile(out.doc, `[CLI] ${out.message}`);
    console.log(JSON.stringify({ ok: true, message: out.message, affectedIds: out.affectedIds }, null, 2));
    return;
  }

  if (sub === 'scatter-props') {
    const blockId = getFlag(args, '--block');
    const assetId = getFlag(args, '--asset') || 'prop_wooden_crate';
    const count = Number(getFlag(args, '--count') || 4);
    if (!blockId) {
      console.error('Error: --block <block_id> is required');
      process.exit(1);
    }
    const out = applyDresserCommand(doc, {
      action: 'scatter_props_on_block',
      blockId,
      assetId,
      count,
    });
    await saveDressedViaBridgeOrFile(out.doc, `[CLI] ${out.message}`);
    console.log(JSON.stringify({ ok: true, message: out.message, affectedIds: out.affectedIds }, null, 2));
    return;
  }

  if (sub === 'perimeter-props') {
    const blockId = getFlag(args, '--block');
    const assetId = getFlag(args, '--asset') || 'prop_roman_pillar';
    const spacing = Number(getFlag(args, '--spacing') || 6);
    if (!blockId) {
      console.error('Error: --block <block_id> is required');
      process.exit(1);
    }
    const out = applyDresserCommand(doc, {
      action: 'place_perimeter_props',
      blockId,
      assetId,
      spacing,
    });
    await saveDressedViaBridgeOrFile(out.doc, `[CLI] ${out.message}`);
    console.log(JSON.stringify({ ok: true, message: out.message, affectedIds: out.affectedIds }, null, 2));
    return;
  }

  if (sub === 'bind-poi') {
    const poiId = getFlag(args, '--poi');
    const assetId = getFlag(args, '--asset') || 'gltf_soldier';
    const animationClip = getFlag(args, '--anim');
    if (!poiId) {
      console.error('Error: --poi <poi_id> is required');
      process.exit(1);
    }
    const out = applyDresserCommand(doc, {
      action: 'bind_poi',
      poiId,
      binding: { assetId, animationClip },
    });
    await saveDressedViaBridgeOrFile(out.doc, `[CLI] ${out.message}`);
    console.log(JSON.stringify({ ok: true, message: out.message }, null, 2));
    return;
  }

  if (sub === 'set-env') {
    const skyPreset = getFlag(args, '--sky') as SkyPresetId | undefined;
    const bloomStr = getFlag(args, '--bloom-strength');
    const water = getFlag(args, '--water');
    const out = applyDresserCommand(doc, {
      action: 'set_environment',
      env: {
        ...(skyPreset ? { skyPreset } : {}),
        ...(bloomStr !== undefined ? { bloomEnabled: true, bloomStrength: Number(bloomStr) } : {}),
        ...(water !== undefined ? { waterPlaneEnabled: water === 'true' } : {}),
      },
    });
    await saveDressedViaBridgeOrFile(out.doc, `[CLI] ${out.message}`);
    console.log(JSON.stringify({ ok: true, message: out.message }, null, 2));
    return;
  }

  if (sub === 'exec-json') {
    const raw = getFlag(args, '--json');
    if (!raw) {
      console.error('Error: --json <json_string> is required');
      process.exit(1);
    }
    const parsed = JSON.parse(raw);
    const cmds: DresserAICommand[] = Array.isArray(parsed) ? parsed : [parsed];
    let cur = doc;
    const messages: string[] = [];
    for (const c of cmds) {
      const out = applyDresserCommand(cur, c);
      cur = out.doc;
      messages.push(out.message);
    }
    await saveDressedViaBridgeOrFile(cur, `[CLI Batch] ${messages.join(' | ')}`);
    console.log(JSON.stringify({ ok: true, messages }, null, 2));
    return;
  }

  printHelp();
}

function printHelp() {
  console.log(`
LevelDresser Studio AI CLI — Populate & Dress LevelBuilder Greybox Levels with Three.js Assets

Usage:
  npm run ai -- status
  npm run ai -- catalog
  npm run ai -- sync-levelbuilder [--file ../levels/current.level.json] [--theme courtyard_classic]
  npm run ai -- auto-dress --theme <courtyard_classic|cyberpunk_neon|ancient_ruins|industrial_warehouse|threejs_showcase>
  npm run ai -- set-role-material --role <walkable|wall|cover_low|...> --material <mat_id>
  npm run ai -- skin-block --id <block_id> --material <mat_id> [--uv-scale 1.5] [--tint #ffffff]
  npm run ai -- place-prop --asset <asset_id> --pos x,y,z [--rot rx,ry,rz] [--scale sx,sy,sz] [--anim Idle]
  npm run ai -- scatter-props --block <block_id> --asset <asset_id> --count 5
  npm run ai -- perimeter-props --block <block_id> --asset <asset_id> --spacing 6
  npm run ai -- bind-poi --poi <poi_id> --asset <asset_id> [--anim Run]
  npm run ai -- set-env [--sky <sky_id>] [--bloom-strength 0.6] [--water true]
  npm run ai -- exec-json --json '[{"action":"auto_dress","theme":"cyberpunk_neon"}]'
`);
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
