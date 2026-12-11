import { THREEJS_MATERIALS, THREEJS_MODELS } from '../catalog/threejs-catalog';
import {
  AutoDressThemeId,
  BlockRole,
  DressedLevelDocument,
  DresserAICommand,
  LevelBlock,
  SkyPresetId,
} from './types';

/**
 * Built-in Web Natural Language Prompt -> Three.js Dressing Commands Parser.
 * Allows users to type natural Chinese/English prompts directly in the web UI
 * (e.g. "把墙换成红砖，地面换成草地，在庭院散布6个木箱和4棵松树，切换成夕阳天空")
 * and immediately execute them in the 3D scene without touching the terminal.
 */
export function parseNaturalLanguageToCommands(
  promptText: string,
  doc: DressedLevelDocument
): { commands: DresserAICommand[]; summary: string[] } {
  const text = promptText.trim();
  const lower = text.toLowerCase();
  const commands: DresserAICommand[] = [];
  const summary: string[] = [];

  if (!text) return { commands, summary };

  // 1. Check Theme Switching
  const themeMatchers: Array<{ keys: string[]; theme: AutoDressThemeId; label: string }> = [
    { keys: ['赛博', '霓虹', '科幻', 'cyber', 'neon', 'scifi'], theme: 'cyberpunk_neon', label: '⚡ 赛博朋克霓虹暗夜' },
    { keys: ['遗迹', '神庙', '丛林', '废墟', '古迹', 'ruin', 'temple'], theme: 'ancient_ruins', label: '🌿 失落神庙遗迹' },
    { keys: ['仓库', '军械', '工业', '工厂', 'warehouse', 'industrial'], theme: 'industrial_warehouse', label: '🏭 工业军械仓库' },
    { keys: ['展厅', '博物馆', '官方展示', 'showcase', 'museum'], theme: 'threejs_showcase', label: '🎨 Three.js 官方展厅' },
    { keys: ['古典', '砖石', '中庭', 'classic', 'courtyard'], theme: 'courtyard_classic', label: '🏛️ 古典砖石战术庭院' },
  ];

  for (const tm of themeMatchers) {
    if (
      (lower.includes('主题') || lower.includes('风格') || lower.includes('整套') || lower.includes('一键') || lower.includes('换成') || lower.includes('改为')) &&
      tm.keys.some((k) => lower.includes(k))
    ) {
      commands.push({ action: 'auto_dress', theme: tm.theme });
      summary.push(`切换全场景主题为「${tm.label}」`);
      break;
    }
  }

  // 2. Check Clear Props
  if (lower.includes('清空道具') || lower.includes('删除所有道具') || lower.includes('清除道具') || lower.includes('clear props')) {
    commands.push({ action: 'clear_props' });
    summary.push('清空场景中的所有 3D 陈设道具');
  }

  // 3. Check Role / Block Material Replacements
  const materialKeywords: Array<{ keys: string[]; matId: string }> = [
    { keys: ['红砖', '砖墙', 'brick'], matId: 'mat_brick_wall' },
    { keys: ['大理石', '棋盘', 'marble', 'checker'], matId: 'mat_checker_marble' },
    { keys: ['实木', '木地板', '木板', 'hardwood', 'wood floor'], matId: 'mat_hardwood_floor' },
    { keys: ['木箱材质', '板条箱材质', 'crate'], matId: 'mat_crate_wood' },
    { keys: ['草地', '草坪', '苔藓', 'grass'], matId: 'mat_grass_terrain' },
    { keys: ['岩石', '石头', '石墙', '岩壁', 'rock', 'stone'], matId: 'mat_canyon_rock' },
    { keys: ['碳纤维', 'carbon'], matId: 'mat_carbon_fiber' },
    { keys: ['金属', '合金', '钢板', 'metal', 'alloy'], matId: 'mat_scifi_metal' },
    { keys: ['uv', '校准格', '网格贴图'], matId: 'mat_uv_grid' },
    { keys: ['熔岩', '岩浆', 'lava'], matId: 'mat_lava_hazard' },
    { keys: ['动态水', '水面', '波浪水'], matId: 'mat_water_dynamic' },
    { keys: ['霓虹网格', '赛博地面', 'neon grid'], matId: 'mat_neon_cyber_grid' },
    { keys: ['全息', '力场', '护盾', 'holo'], matId: 'mat_holo_forcefield' },
  ];

  const roleTargets: Array<{ keys: string[]; role: BlockRole; label: string }> = [
    { keys: ['地面', '地板', '地板块', 'ground', 'floor'], role: 'walkable', label: '可行走地面' },
    { keys: ['墙', '墙壁', '围墙', '高墙', 'wall'], role: 'wall', label: '墙壁' },
    { keys: ['半身掩体', '矮掩体', '掩体', 'cover'], role: 'cover_low', label: '掩体' },
    { keys: ['高掩体', '全身掩体', '立柱'], role: 'cover_full', label: '全身掩体' },
    { keys: ['危险区', '陷阱', 'hazard'], role: 'hazard', label: '危险区' },
    { keys: ['水池', '水道', '水体'], role: 'water', label: '水体' },
  ];

  // Segment clauses by comma / semicolon / period
  const clauses = text.split(/[，,。；;！!\n]+/);
  for (const clause of clauses) {
    const cl = clause.toLowerCase();
    for (const mk of materialKeywords) {
      if (mk.keys.some((k) => cl.includes(k))) {
        const matAsset = THREEJS_MATERIALS.find((m) => m.id === mk.matId)!;
        let matchedRole = false;
        for (const rt of roleTargets) {
          if (rt.keys.some((rk) => cl.includes(rk))) {
            commands.push({ action: 'set_role_material', role: rt.role, materialId: mk.matId });
            summary.push(`将「${rt.label}」材质替换为 ${matAsset.name}`);
            matchedRole = true;
          }
        }
        // Check if clause mentions a specific block name (e.g., "二层", "高台", "楼梯", "斜坡")
        for (const b of doc.level.blocks) {
          if (cl.includes(b.name.toLowerCase()) || (cl.includes('二层') && b.floor >= 1) || (cl.includes('楼梯') && b.type === 'stairs') || (cl.includes('斜坡') && b.type === 'ramp')) {
            commands.push({
              action: 'skin_block',
              blockId: b.id,
              override: { materialId: mk.matId },
            });
            summary.push(`为体块「${b.name}」换肤 ${matAsset.name}`);
            matchedRole = true;
          }
        }
        if (!matchedRole && matAsset.recommendedRoles[0]) {
          commands.push({
            action: 'set_role_material',
            role: matAsset.recommendedRoles[0],
            materialId: mk.matId,
          });
          summary.push(`应用材质 ${matAsset.name}`);
        }
      }
    }
  }

  // 4. Check Prop Placement / Scattering / Perimeter Array
  const modelKeywords: Array<{ keys: string[]; assetId: string }> = [
    { keys: ['士兵', '突击兵', '特种兵', 'soldier'], assetId: 'gltf_soldier' },
    { keys: ['机甲', '机器人', '守卫', 'robot', 'mecha'], assetId: 'gltf_robot' },
    { keys: ['头盔', '战损头盔', 'helmet'], assetId: 'gltf_damaged_helmet' },
    { keys: ['巨石像', '雕像', '头像', 'statue', 'smith'], assetId: 'gltf_lee_perry_smith' },
    { keys: ['战马', '马', 'horse'], assetId: 'gltf_horse' },
    { keys: ['火烈鸟', '飞鸟', 'flamingo', 'bird'], assetId: 'gltf_flamingo' },
    { keys: ['鹦鹉', 'parrot'], assetId: 'gltf_parrot' },
    { keys: ['花', '盆栽', '植物', 'flower'], assetId: 'gltf_flower' },
    { keys: ['木箱', '军火箱', '箱子', 'crate', 'box'], assetId: 'prop_wooden_crate' },
    { keys: ['沙袋', '工事', 'sandbag'], assetId: 'prop_sandbag_barricade' },
    { keys: ['红桶', '油桶', '爆炸桶', '炸药桶', 'barrel'], assetId: 'prop_explosive_barrel' },
    { keys: ['罗马柱', '石柱', '廊柱', '柱子', 'pillar', 'column'], assetId: 'prop_roman_pillar' },
    { keys: ['松树', '树', '树木', 'tree', 'pine'], assetId: 'prop_pine_tree' },
    { keys: ['灌木', '草丛', 'bush'], assetId: 'prop_bush_cluster' },
    { keys: ['路灯', '街灯', 'lamp', 'street light'], assetId: 'prop_street_lamp' },
    { keys: ['火把', '火盆', '篝火', 'torch'], assetId: 'prop_wall_torch' },
    { keys: ['哨戒炮', '炮塔', '机枪塔', 'turret'], assetId: 'prop_scifi_turret' },
    { keys: ['补给箱', '宝箱', '战利品箱', 'chest', 'loot'], assetId: 'prop_loot_chest' },
    { keys: ['信标', '水晶塔', '光柱', 'beacon'], assetId: 'prop_objective_beacon' },
    { keys: ['激光门', '封锁门', '铁门', 'gate'], assetId: 'prop_locked_gate' },
  ];

  // Find target block from clause (default to largest walkable floor, or upper balcony if mentioned)
  const findTargetBlock = (clauseText: string): LevelBlock => {
    const blocks = doc.level.blocks.filter((b) => !b.hidden);
    if (clauseText.includes('二层') || clauseText.includes('2f') || clauseText.includes('高台') || clauseText.includes('北台') || clauseText.includes('狙击台')) {
      const upper = blocks.find((b) => b.floor >= 1 && b.role === 'walkable');
      if (upper) return upper;
    }
    if (clauseText.includes('悬空') || clauseText.includes('中央平台')) {
      const mid = blocks.find((b) => b.name.includes('悬空') || b.name.includes('岛'));
      if (mid) return mid;
    }
    for (const b of blocks) {
      if (clauseText.includes(b.name.toLowerCase())) return b;
    }
    // Default: largest walkable block
    return (
      blocks
        .filter((b) => b.role === 'walkable')
        .sort((a, b) => b.size[0] * b.size[2] - a.size[0] * a.size[2])[0] || blocks[0]
    );
  };

  for (const clause of clauses) {
    const cl = clause.toLowerCase();
    for (const mk of modelKeywords) {
      if (mk.keys.some((k) => cl.includes(k))) {
        const asset = THREEJS_MODELS.find((m) => m.id === mk.assetId)!;
        const targetBlock = findTargetBlock(cl);
        const numMatch = cl.match(/(\d+)\s*[个只棵盏座根条台]/);
        const count = numMatch ? Math.max(1, Math.min(25, Number(numMatch[1]))) : cl.includes('散布') || cl.includes('一些') || cl.includes('几') ? 4 : 2;

        if (cl.includes('四周') || cl.includes('一圈') || cl.includes('边缘') || cl.includes('阵列') || cl.includes('两侧')) {
          commands.push({
            action: 'place_perimeter_props',
            blockId: targetBlock.id,
            assetId: mk.assetId,
            spacing: 7,
          });
          summary.push(`沿「${targetBlock.name}」四周阵列布置 ${asset.name}`);
        } else {
          commands.push({
            action: 'scatter_props_on_block',
            blockId: targetBlock.id,
            assetId: mk.assetId,
            count,
          });
          summary.push(`在「${targetBlock.name}」表面布置 ${count} 个 ${asset.name}`);
        }
      }
    }
  }

  // 5. Environment / Sky / Bloom / Water adjustments
  const envPatch: Record<string, unknown> = {};
  if (lower.includes('夕阳') || lower.includes('日落') || lower.includes('黄昏') || lower.includes('venice') || lower.includes('sunset')) {
    envPatch.skyPreset = 'hdri_venice_sunset' as SkyPresetId;
    summary.push('切换天空为「威尼斯日落 HDRI (venice_sunset_1k.hdr)」');
  } else if (lower.includes('皇家广场') || lower.includes('esplanade')) {
    envPatch.skyPreset = 'hdri_royal_esplanade' as SkyPresetId;
    summary.push('切换天空为「皇家广场 HDRI (royal_esplanade_1k.hdr)」');
  } else if (lower.includes('峡谷') || lower.includes('采石场') || lower.includes('quarry')) {
    envPatch.skyPreset = 'hdri_quarry' as SkyPresetId;
    summary.push('切换天空为「峡谷采石场 HDRI (quarry_01_1k.hdr)」');
  } else if (lower.includes('黑夜') || lower.includes('暗夜') || lower.includes('夜晚') || lower.includes('night')) {
    envPatch.skyPreset = 'night_cyberpunk' as SkyPresetId;
    envPatch.bloomEnabled = true;
    envPatch.bloomStrength = 0.75;
    summary.push('切换为「暗夜星空 + 高强度 Bloom 泛光」');
  } else if (lower.includes('晴天') || lower.includes('蓝天') || lower.includes('白天')) {
    envPatch.skyPreset = 'three_procedural_sky' as SkyPresetId;
    summary.push('切换为「Three.js 物理大气晴空」');
  }

  if (lower.includes('开启水面') || lower.includes('打开水面') || lower.includes('加海洋') || lower.includes('加水')) {
    envPatch.waterPlaneEnabled = true;
    summary.push('开启全局 Three.js 动态反射水面');
  } else if (lower.includes('关闭水面') || lower.includes('去掉水面')) {
    envPatch.waterPlaneEnabled = false;
    summary.push('关闭全局水面');
  }

  if (lower.includes('开启辉光') || lower.includes('加强辉光') || lower.includes('泛光') || lower.includes('bloom')) {
    envPatch.bloomEnabled = true;
    envPatch.bloomStrength = 0.65;
    summary.push('增强 UnrealBloomPass 辉光后处理');
  }

  if (Object.keys(envPatch).length > 0) {
    commands.push({ action: 'set_environment', env: envPatch });
  }

  return { commands, summary };
}
