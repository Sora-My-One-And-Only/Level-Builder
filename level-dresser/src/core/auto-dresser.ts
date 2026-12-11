import {
  AUTO_DRESS_THEMES,
  findMaterialAsset,
  findModelAsset,
  findSkyPreset,
} from '../catalog/threejs-catalog';
import {
  AutoDressThemeId,
  BlockRole,
  DressedLevelDocument,
  DresserAICommand,
  EnvironmentConfig,
  LevelBlock,
  LevelDocument,
  PlacedProp,
  POIAssetBinding,
  Vec3,
} from './types';

function uid(prefix: string): string {
  return `${prefix}_${Math.random().toString(36).slice(2, 8)}`;
}

export function createDefaultEnvironment(): EnvironmentConfig {
  return {
    skyPreset: 'three_procedural_sky',
    sunElevation: 32,
    sunAzimuth: 145,
    sunIntensity: 2.2,
    ambientIntensity: 0.78,
    fogEnabled: true,
    fogColor: '#cbd5e1',
    fogDensity: 0.004,
    bloomEnabled: true,
    bloomStrength: 0.28,
    bloomRadius: 0.45,
    bloomThreshold: 0.65,
    waterPlaneEnabled: false,
    waterPlaneLevelY: -0.6,
    showGreyboxComparison: false,
    greyboxOpacity: 0.35,
    showEdgeTrim: true,
    showPOIMarkers: true,
    showFlowPaths: true,
  };
}

export function createStarterGreyboxLevel(): LevelDocument {
  return {
    version: '1.0.0',
    metadata: {
      name: '双层战术中庭与狙击长廊 (Tactical Courtyard_01)',
      author: 'LevelDesigner',
      genre: 'Tactical Action / TPS',
      gridSize: 0.5,
      snapRotation: 15,
      targetCompletionTimeSec: 45,
      description: '包含1F掩体交火庭院、东西两侧楼梯/斜坡包抄通道、2F北侧狙击高台与中央断桥跳跃点的标准白盒关卡。',
      updatedAt: new Date().toISOString(),
    },
    blocks: [
      {
        id: 'flr_main_courtyard',
        name: '1F 中央庭院地面',
        type: 'box',
        role: 'walkable',
        position: [0, -0.25, 2],
        size: [28, 0.5, 28],
        rotation: [0, 0, 0],
        floor: 0,
      },
      {
        id: 'flr_north_balcony',
        name: '2F 北侧狙击高台',
        type: 'box',
        role: 'walkable',
        position: [0, 2.75, -10],
        size: [24, 0.5, 6],
        rotation: [0, 0, 0],
        floor: 1,
      },
      {
        id: 'stairs_west',
        name: '西侧包抄主楼梯',
        type: 'stairs',
        role: 'walkable',
        position: [-10, 1.5, -3.5],
        size: [4, 3, 7],
        rotation: [0, 0, 0],
        floor: 0,
        steps: 10,
      },
      {
        id: 'ramp_east',
        name: '东侧货运斜坡',
        type: 'ramp',
        role: 'walkable',
        position: [10, 1.5, -3.5],
        size: [4, 3, 7],
        rotation: [0, 0, 0],
        floor: 0,
      },
      {
        id: 'arch_north_gate',
        name: '北侧要塞大门拱洞',
        type: 'arch',
        role: 'wall',
        position: [0, 5.25, -12.5],
        size: [8, 4.5, 1.2],
        rotation: [0, 0, 0],
        floor: 1,
      },
      {
        id: 'wall_perimeter_west',
        name: '西侧外围高墙',
        type: 'box',
        role: 'wall',
        position: [-13.5, 2.5, 2],
        size: [1, 5, 28],
        rotation: [0, 0, 0],
        floor: 0,
      },
      {
        id: 'wall_perimeter_east',
        name: '东侧外围高墙',
        type: 'box',
        role: 'wall',
        position: [13.5, 2.5, 2],
        size: [1, 5, 28],
        rotation: [0, 0, 0],
        floor: 0,
      },
      {
        id: 'cov_center_low_1',
        name: '庭院前排半身掩体 A',
        type: 'box',
        role: 'cover_low',
        position: [-4, 0.55, 6],
        size: [4.5, 1.1, 1],
        rotation: [0, 0, 0],
        floor: 0,
      },
      {
        id: 'cov_center_low_2',
        name: '庭院前排半身掩体 B',
        type: 'box',
        role: 'cover_low',
        position: [4, 0.55, 6],
        size: [4.5, 1.1, 1],
        rotation: [0, 0, 0],
        floor: 0,
      },
      {
        id: 'cov_pillar_mid',
        name: '中央视线阻断立柱',
        type: 'cylinder',
        role: 'cover_full',
        position: [0, 1.5, 1],
        size: [2.6, 3, 2.6],
        rotation: [0, 0, 0],
        floor: 0,
      },
      {
        id: 'water_moat',
        name: '中央景观水道',
        type: 'box',
        role: 'water',
        position: [0, -0.05, -4],
        size: [14, 0.3, 3.5],
        rotation: [0, 0, 0],
        floor: 0,
      },
    ],
    paths: [
      {
        id: 'path_main',
        name: '主推进路线',
        type: 'main',
        points: [
          [0, 0.2, 13],
          [-3, 0.2, 5],
          [-10, 0.2, 0],
          [-10, 3.2, -8],
          [0, 3.2, -10],
        ],
      },
    ],
    pois: [
      {
        id: 'poi_spawn_player',
        name: '玩家初始出生点',
        category: 'spawn_player',
        position: [0, 0, 13],
        yaw: 0,
        eyeHeight: 1.65,
      },
      {
        id: 'poi_sniper_north',
        name: '2F 北台狙击手',
        category: 'sniper_nest',
        position: [4, 3, -9.5],
        yaw: 180,
        eyeHeight: 1.65,
      },
      {
        id: 'poi_enemy_patrol',
        name: '1F 中庭巡逻卫兵',
        category: 'spawn_enemy',
        position: [-5, 0, 2],
        yaw: 160,
        eyeHeight: 1.65,
      },
      {
        id: 'poi_boss_gate',
        name: '北门重装首领',
        category: 'boss',
        position: [0, 3, -11],
        yaw: 180,
        eyeHeight: 2.0,
      },
      {
        id: 'poi_loot_east',
        name: '东侧暗角补给箱',
        category: 'loot',
        position: [9.5, 0, 8],
        yaw: -90,
        eyeHeight: 1.0,
      },
    ],
    jumps: [],
  };
}

export function createInitialDressedDocument(level?: LevelDocument): DressedLevelDocument {
  const baseLevel = level || createStarterGreyboxLevel();
  const baseTheme = AUTO_DRESS_THEMES[0];
  const doc: DressedLevelDocument = {
    dresserVersion: '1.0.0',
    activeTheme: baseTheme.id,
    updatedAt: new Date().toISOString(),
    level: baseLevel,
    environment: createDefaultEnvironment(),
    roleMaterialRules: { ...baseTheme.roleMaterials },
    blockOverrides: {},
    poiBindings: {},
    props: [],
  };
  return autoDressLevel(doc, 'courtyard_classic', true);
}

/** Get the top surface Y coordinate of a block */
export function getBlockTopY(b: LevelBlock): number {
  return Number((b.position[1] + b.size[1] / 2).toFixed(2));
}

/**
 * Semantic AI Auto-Dressing Engine:
 * Analyzes LevelBuilder greybox blocks (role, type, size, floor) & POIs,
 * and populates materials, sky/lighting, POI character bindings, and 3D props.
 */
export function autoDressLevel(
  doc: DressedLevelDocument,
  themeId: AutoDressThemeId,
  clearExistingAutoProps = true
): DressedLevelDocument {
  const theme = AUTO_DRESS_THEMES.find((t) => t.id === themeId) || AUTO_DRESS_THEMES[0];
  const skyMeta = findSkyPreset(theme.skyPreset);

  const nextEnv: EnvironmentConfig = {
    ...doc.environment,
    skyPreset: theme.skyPreset,
    ...skyMeta.defaultEnv,
  };

  const nextRoleMaterials: Record<BlockRole, string> = {
    ...theme.roleMaterials,
  };

  const nextOverrides: Record<string, typeof doc.blockOverrides[string]> = {};

  // 1. Smart Per-Block Material Refinement
  for (const b of doc.level.blocks) {
    if (b.hidden) continue;
    // Upper floor walkable platforms or stairs get a distinct material for visual hierarchy
    if (b.role === 'walkable' && (b.floor >= 1 || b.type === 'stairs' || b.type === 'ramp')) {
      const upperMat =
        themeId === 'cyberpunk_neon'
          ? 'mat_scifi_metal'
          : themeId === 'ancient_ruins'
          ? 'mat_canyon_rock'
          : 'mat_hardwood_floor';
      nextOverrides[b.id] = {
        blockId: b.id,
        materialId: upperMat,
        edgeTrim: true,
      };
    } else if (b.type === 'cylinder' && b.role === 'cover_full') {
      nextOverrides[b.id] = {
        blockId: b.id,
        materialId: themeId === 'cyberpunk_neon' ? 'mat_carbon_fiber' : 'mat_canyon_rock',
        edgeTrim: true,
      };
    } else if (b.type === 'arch') {
      nextOverrides[b.id] = {
        blockId: b.id,
        materialId: themeId === 'cyberpunk_neon' ? 'mat_scifi_metal' : 'mat_brick_wall',
        edgeTrim: true,
      };
    }
  }

  // 2. Smart POI -> Three.js 3D Model Bindings
  const nextPoiBindings: Record<string, POIAssetBinding> = {};
  for (const poi of doc.level.pois) {
    let assetId = 'prop_objective_beacon';
    let anim: string | undefined;
    let scale: Vec3 = [1, 1, 1];

    switch (poi.category) {
      case 'spawn_player':
        assetId = 'gltf_soldier';
        anim = 'Run';
        break;
      case 'spawn_enemy':
        assetId = themeId === 'cyberpunk_neon' ? 'gltf_robot' : 'gltf_soldier';
        anim = themeId === 'cyberpunk_neon' ? 'Walking' : 'Idle';
        break;
      case 'sniper_nest':
        assetId = themeId === 'cyberpunk_neon' ? 'prop_scifi_turret' : 'gltf_soldier';
        anim = 'Idle';
        break;
      case 'boss':
        assetId = 'gltf_robot';
        anim = 'Standing';
        scale = [1.25, 1.25, 1.25];
        break;
      case 'loot':
      case 'key':
        assetId = 'prop_loot_chest';
        break;
      case 'locked_door':
        assetId = 'prop_locked_gate';
        break;
      case 'objective':
        assetId = theme.landmarkAssetId || 'gltf_damaged_helmet';
        break;
      case 'vantage_point':
        assetId = 'gltf_lee_perry_smith';
        break;
      case 'checkpoint':
        assetId = 'prop_objective_beacon';
        break;
      default:
        assetId = 'prop_objective_beacon';
        break;
    }

    nextPoiBindings[poi.id] = {
      poiId: poi.id,
      assetId,
      scale,
      yawOffset: 0,
      animationClip: anim,
      animationSpeed: 1.0,
      showMarkerRing: true,
    };
  }

  // 3. Smart Procedural Set-Dressing Props
  const keptProps = clearExistingAutoProps
    ? doc.props.filter((p) => p.tag !== 'ai_auto_dressed')
    : [...doc.props];

  const autoProps: PlacedProp[] = [];
  const addAutoProp = (
    name: string,
    assetId: string,
    position: Vec3,
    yawDeg = 0,
    scale: Vec3 = [1, 1, 1],
    attachedBlockId?: string,
    animationClip?: string
  ) => {
    const asset = findModelAsset(assetId);
    autoProps.push({
      id: uid('prop'),
      name,
      assetId,
      position: [
        Number(position[0].toFixed(2)),
        Number(position[1].toFixed(2)),
        Number(position[2].toFixed(2)),
      ],
      rotation: [0, yawDeg, 0],
      scale,
      animationClip: animationClip || asset.defaultAnimation,
      animationSpeed: 1.0,
      lightColor: asset.emitsLight?.color,
      lightIntensity: asset.emitsLight?.intensity,
      lightDistance: asset.emitsLight?.distance,
      attachedBlockId,
      tag: 'ai_auto_dressed',
    });
  };

  // 3a. Dress Large Walkable Floors (Courtyard Corners: Lamps/Torches + Trees + Pillars)
  const walkableBlocks = doc.level.blocks.filter((b) => !b.hidden && b.role === 'walkable' && b.type === 'box');
  for (const flr of walkableBlocks) {
    const [w, , d] = flr.size;
    const topY = getBlockTopY(flr);
    const [cx, , cz] = flr.position;

    if (w >= 14 && d >= 14) {
      // Main courtyard floor: place 4 corner lights & foliage
      const insetX = w / 2 - 2.2;
      const insetZ = d / 2 - 2.2;
      const lightAsset = themeId === 'ancient_ruins' ? 'prop_wall_torch' : 'prop_street_lamp';
      const treeAsset = themeId === 'cyberpunk_neon' ? 'prop_objective_beacon' : 'prop_pine_tree';

      const corners: Array<[number, number, number]> = [
        [cx - insetX, cz - insetZ, 45],
        [cx + insetX, cz - insetZ, -45],
        [cx - insetX, cz + insetZ, 135],
        [cx + insetX, cz + insetZ, -135],
      ];

      corners.forEach(([px, pz, yaw], idx) => {
        addAutoProp(`庭院照明灯 #${idx + 1}`, lightAsset, [px, topY, pz], yaw, [1, 1, 1], flr.id);
        const treeOffset = idx < 2 ? 1.8 : -1.8;
        addAutoProp(
          `庭院景观 #${idx + 1}`,
          treeAsset,
          [px + (idx % 2 === 0 ? 1.6 : -1.6), topY, pz + treeOffset],
          (idx * 75) % 360,
          [1, 1, 1],
          flr.id
        );
      });

      // Central or Landmark Statue if no water block is right at the center
      const landmarkAsset = theme.landmarkAssetId;
      addAutoProp(
        `中庭主题地标 (${landmarkAsset})`,
        landmarkAsset,
        [cx, topY, cz + d * 0.28],
        0,
        [1.2, 1.2, 1.2],
        flr.id
      );

      // Ambient flying creature or horse statue
      if (theme.ambientCreatureId) {
        const isBird = theme.ambientCreatureId === 'gltf_flamingo' || theme.ambientCreatureId === 'gltf_parrot';
        const birdY = isBird ? topY + 5.8 : topY;
        addAutoProp(
          `环境生态 A (${theme.ambientCreatureId})`,
          theme.ambientCreatureId,
          [cx - 4.5, birdY, cz - 2.0],
          25,
          [1, 1, 1],
          flr.id
        );
        if (isBird) {
          addAutoProp(
            `环境生态 B (${theme.ambientCreatureId})`,
            theme.ambientCreatureId,
            [cx + 4.8, birdY + 1.1, cz - 3.2],
            -15,
            [0.9, 0.9, 0.9],
            flr.id
          );
        }
      }
    } else if (flr.floor >= 1 && w >= 10) {
      // Upper balcony / 2F sniper gallery: place Roman pillars or torches at ends
      const pillarAsset = themeId === 'cyberpunk_neon' ? 'prop_street_lamp' : 'prop_roman_pillar';
      addAutoProp(
        `${flr.name} 西端廊柱`,
        pillarAsset,
        [cx - w / 2 + 1.4, topY, cz + d / 2 - 0.6],
        0,
        [1, 1, 1],
        flr.id
      );
      addAutoProp(
        `${flr.name} 东端廊柱`,
        pillarAsset,
        [cx + w / 2 - 1.4, topY, cz + d / 2 - 0.6],
        0,
        [1, 1, 1],
        flr.id
      );
    }
  }

  // 3b. Dress Low Cover & Full Cover Blocks (Sandbags, Crates, Explosive Barrels)
  const coverBlocks = doc.level.blocks.filter(
    (b) => !b.hidden && (b.role === 'cover_low' || b.role === 'cover_full')
  );
  coverBlocks.forEach((cov, idx) => {
    const [w, h, d] = cov.size;
    const bottomY = Number((cov.position[1] - h / 2).toFixed(2));
    const [cx, , cz] = cov.position;

    if (cov.role === 'cover_low') {
      const flankAsset = theme.coverPropIds[idx % theme.coverPropIds.length] || 'prop_wooden_crate';
      const sideSign = idx % 2 === 0 ? 1 : -1;
      addAutoProp(
        `${cov.name} 侧翼陈设`,
        flankAsset,
        [cx + sideSign * (w / 2 + 0.85), bottomY, cz],
        idx * 35,
        [1, 1, 1],
        cov.id
      );
      // Place sandbags or flower/bush in front of low cover
      const frontAsset = themeId === 'ancient_ruins' ? 'prop_bush_cluster' : 'prop_sandbag_barricade';
      addAutoProp(
        `${cov.name} 前沿掩体加固`,
        frontAsset,
        [cx, bottomY, cz + d / 2 + 0.55],
        cov.rotation[1],
        [1, 1, 1],
        cov.id
      );
    } else if (cov.role === 'cover_full') {
      const barrelAsset = themeId === 'ancient_ruins' ? 'prop_wall_torch' : 'prop_explosive_barrel';
      addAutoProp(
        `${cov.name} 战术点缀`,
        barrelAsset,
        [cx + w / 2 + 0.75, bottomY, cz + d / 2 + 0.4],
        0,
        [1, 1, 1],
        cov.id
      );
    }
  });

  return {
    ...doc,
    activeTheme: themeId,
    updatedAt: new Date().toISOString(),
    environment: nextEnv,
    roleMaterialRules: nextRoleMaterials,
    blockOverrides: nextOverrides,
    poiBindings: nextPoiBindings,
    props: [...keptProps, ...autoProps],
  };
}

/**
 * Deterministic AI & User Command Processor for LevelDresser
 */
export function applyDresserCommand(
  doc: DressedLevelDocument,
  cmd: DresserAICommand
): { doc: DressedLevelDocument; message: string; affectedIds: string[] } {
  const next: DressedLevelDocument = structuredClone(doc);
  next.updatedAt = new Date().toISOString();

  switch (cmd.action) {
    case 'auto_dress': {
      const dressed = autoDressLevel(next, cmd.theme, cmd.clearExistingAutoProps !== false);
      return {
        doc: dressed,
        message: `已应用 AI 自动装扮主题 [${cmd.theme}]（共生成 ${dressed.props.length} 件 3D 陈设，绑定 ${Object.keys(dressed.poiBindings).length} 个 POI 模型）`,
        affectedIds: dressed.props.map((p) => p.id),
      };
    }

    case 'set_role_material': {
      const mat = findMaterialAsset(cmd.materialId);
      next.roleMaterialRules[cmd.role] = mat.id;
      return {
        doc: next,
        message: `已将语义角色 [${cmd.role}] 的全局材质设为 "${mat.name}" (${mat.id})`,
        affectedIds: [],
      };
    }

    case 'skin_block': {
      const blk = next.level.blocks.find((b) => b.id === cmd.blockId);
      if (!blk) {
        return { doc: next, message: `未找到体块 ID: ${cmd.blockId}`, affectedIds: [] };
      }
      const mat = findMaterialAsset(cmd.override.materialId);
      next.blockOverrides[cmd.blockId] = {
        ...next.blockOverrides[cmd.blockId],
        ...cmd.override,
        blockId: cmd.blockId,
        materialId: mat.id,
      };
      return {
        doc: next,
        message: `已为体块 "${blk.name}" (${blk.id}) 换肤材质 "${mat.name}"`,
        affectedIds: [cmd.blockId],
      };
    }

    case 'reset_block_skin': {
      delete next.blockOverrides[cmd.blockId];
      return {
        doc: next,
        message: `已重置体块 (${cmd.blockId}) 的材质覆盖，恢复跟随全局角色材质规则`,
        affectedIds: [cmd.blockId],
      };
    }

    case 'place_prop': {
      const asset = findModelAsset(cmd.prop.assetId);
      const id = cmd.prop.id || uid('prop');
      const newProp: PlacedProp = {
        id,
        name: cmd.prop.name || asset.name.split(' ')[0],
        assetId: asset.id,
        position: cmd.prop.position || [0, 0, 0],
        rotation: cmd.prop.rotation || [0, 0, 0],
        scale: cmd.prop.scale || [...asset.defaultScale],
        animationClip: cmd.prop.animationClip ?? asset.defaultAnimation,
        animationSpeed: cmd.prop.animationSpeed ?? 1.0,
        tintColor: cmd.prop.tintColor,
        lightColor: cmd.prop.lightColor ?? asset.emitsLight?.color,
        lightIntensity: cmd.prop.lightIntensity ?? asset.emitsLight?.intensity,
        lightDistance: cmd.prop.lightDistance ?? asset.emitsLight?.distance,
        attachedBlockId: cmd.prop.attachedBlockId,
        tag: cmd.prop.tag || 'custom',
        notes: cmd.prop.notes,
      };
      next.props.push(newProp);
      return {
        doc: next,
        message: `已在 (${newProp.position.join(', ')}) 放置 Three.js 资产 "${newProp.name}" [${asset.id}]`,
        affectedIds: [id],
      };
    }

    case 'update_prop': {
      const idx = next.props.findIndex((p) => p.id === cmd.id);
      if (idx === -1) {
        return { doc: next, message: `未找到道具 ID: ${cmd.id}`, affectedIds: [] };
      }
      next.props[idx] = { ...next.props[idx], ...cmd.patch, id: cmd.id };
      return {
        doc: next,
        message: `已更新道具 "${next.props[idx].name}" (${cmd.id})`,
        affectedIds: [cmd.id],
      };
    }

    case 'delete_prop': {
      const before = next.props.length;
      next.props = next.props.filter((p) => p.id !== cmd.id);
      return {
        doc: next,
        message: next.props.length < before ? `已删除道具 (${cmd.id})` : `未找到道具 (${cmd.id})`,
        affectedIds: [cmd.id],
      };
    }

    case 'clear_props': {
      const before = next.props.length;
      if (cmd.tagFilter) {
        next.props = next.props.filter((p) => p.tag !== cmd.tagFilter);
      } else {
        next.props = [];
      }
      return {
        doc: next,
        message: `已清理 ${before - next.props.length} 件场景道具`,
        affectedIds: [],
      };
    }

    case 'scatter_props_on_block': {
      const blk = next.level.blocks.find((b) => b.id === cmd.blockId);
      if (!blk) {
        return { doc: next, message: `未找到目标体块: ${cmd.blockId}`, affectedIds: [] };
      }
      const asset = findModelAsset(cmd.assetId);
      const count = Math.max(1, Math.min(40, cmd.count || 4));
      const margin = cmd.margin ?? 0.8;
      const [w, , d] = blk.size;
      const topY = getBlockTopY(blk);
      const spanX = Math.max(0.4, w - margin * 2);
      const spanZ = Math.max(0.4, d - margin * 2);
      const [minS, maxS] = cmd.scaleRange || [0.9, 1.15];
      const createdIds: string[] = [];

      for (let i = 0; i < count; i++) {
        // Golden-ratio quasi-random distribution for natural non-clumping placement
        const u = ((i * 0.61803398875) % 1) - 0.5;
        const v = (((i + 0.5) / count) % 1) - 0.5;
        const px = Number((blk.position[0] + u * spanX).toFixed(2));
        const pz = Number((blk.position[2] + v * spanZ).toFixed(2));
        const s = Number((minS + ((i * 0.37) % 1) * (maxS - minS)).toFixed(2));
        const yaw = cmd.randomYaw !== false ? Math.round((i * 137.5) % 360) : 0;
        const id = uid('prop');
        createdIds.push(id);
        next.props.push({
          id,
          name: `${asset.name.split(' ')[0]}_${i + 1}`,
          assetId: asset.id,
          position: [px, topY, pz],
          rotation: [0, yaw, 0],
          scale: [s, s, s],
          animationClip: asset.defaultAnimation,
          animationSpeed: 1.0,
          lightColor: asset.emitsLight?.color,
          lightIntensity: asset.emitsLight?.intensity,
          lightDistance: asset.emitsLight?.distance,
          attachedBlockId: blk.id,
          tag: cmd.tag || 'scattered',
        });
      }

      return {
        doc: next,
        message: `已在体块 "${blk.name}" 表面散布 ${count} 个 "${asset.name}"`,
        affectedIds: createdIds,
      };
    }

    case 'place_perimeter_props': {
      const blk = next.level.blocks.find((b) => b.id === cmd.blockId);
      if (!blk) {
        return { doc: next, message: `未找到目标体块: ${cmd.blockId}`, affectedIds: [] };
      }
      const asset = findModelAsset(cmd.assetId);
      const spacing = Math.max(2, cmd.spacing || 6);
      const inset = cmd.inset ?? 1.0;
      const sides = cmd.sides || ['north', 'south', 'east', 'west'];
      const [w, , d] = blk.size;
      const topY = getBlockTopY(blk);
      const [cx, , cz] = blk.position;
      const createdIds: string[] = [];

      const pushAt = (x: number, z: number, yaw: number, label: string) => {
        const id = uid('prop');
        createdIds.push(id);
        next.props.push({
          id,
          name: `${asset.name.split(' ')[0]}_${label}`,
          assetId: asset.id,
          position: [Number(x.toFixed(2)), topY, Number(z.toFixed(2))],
          rotation: [0, yaw, 0],
          scale: [...asset.defaultScale],
          animationClip: asset.defaultAnimation,
          animationSpeed: 1.0,
          lightColor: asset.emitsLight?.color,
          lightIntensity: asset.emitsLight?.intensity,
          lightDistance: asset.emitsLight?.distance,
          attachedBlockId: blk.id,
          tag: cmd.tag || 'perimeter',
        });
      };

      const countX = Math.max(2, Math.floor((w - inset * 2) / spacing) + 1);
      const countZ = Math.max(2, Math.floor((d - inset * 2) / spacing) + 1);

      if (sides.includes('north')) {
        for (let i = 0; i < countX; i++) {
          const t = countX === 1 ? 0.5 : i / (countX - 1);
          const x = cx - (w / 2 - inset) + t * (w - inset * 2);
          pushAt(x, cz - d / 2 + inset, 0, `N${i + 1}`);
        }
      }
      if (sides.includes('south')) {
        for (let i = 0; i < countX; i++) {
          const t = countX === 1 ? 0.5 : i / (countX - 1);
          const x = cx - (w / 2 - inset) + t * (w - inset * 2);
          pushAt(x, cz + d / 2 - inset, 180, `S${i + 1}`);
        }
      }
      if (sides.includes('west')) {
        for (let i = 1; i < countZ - 1; i++) {
          const t = i / (countZ - 1);
          const z = cz - (d / 2 - inset) + t * (d - inset * 2);
          pushAt(cx - w / 2 + inset, z, 90, `W${i}`);
        }
      }
      if (sides.includes('east')) {
        for (let i = 1; i < countZ - 1; i++) {
          const t = i / (countZ - 1);
          const z = cz - (d / 2 - inset) + t * (d - inset * 2);
          pushAt(cx + w / 2 - inset, z, -90, `E${i}`);
        }
      }

      return {
        doc: next,
        message: `已沿体块 "${blk.name}" 边缘阵列布置 ${createdIds.length} 个 "${asset.name}"`,
        affectedIds: createdIds,
      };
    }

    case 'bind_poi': {
      const poi = next.level.pois.find((p) => p.id === cmd.poiId);
      if (!poi) {
        return { doc: next, message: `未找到 POI: ${cmd.poiId}`, affectedIds: [] };
      }
      const asset = findModelAsset(cmd.binding.assetId);
      next.poiBindings[cmd.poiId] = {
        poiId: cmd.poiId,
        assetId: asset.id,
        scale: cmd.binding.scale || [...asset.defaultScale],
        yawOffset: cmd.binding.yawOffset ?? 0,
        animationClip: cmd.binding.animationClip ?? asset.defaultAnimation,
        animationSpeed: cmd.binding.animationSpeed ?? 1.0,
        showMarkerRing: cmd.binding.showMarkerRing !== false,
      };
      return {
        doc: next,
        message: `已将 POI "${poi.name}" (${poi.category}) 绑定为 Three.js 模型 "${asset.name}"`,
        affectedIds: [cmd.poiId],
      };
    }

    case 'unbind_poi': {
      delete next.poiBindings[cmd.poiId];
      return {
        doc: next,
        message: `已解除 POI (${cmd.poiId}) 的 3D 模型绑定`,
        affectedIds: [cmd.poiId],
      };
    }

    case 'set_environment': {
      if (cmd.env.skyPreset && cmd.env.skyPreset !== next.environment.skyPreset) {
        const preset = findSkyPreset(cmd.env.skyPreset);
        next.environment = {
          ...next.environment,
          ...preset.defaultEnv,
          ...cmd.env,
        };
      } else {
        next.environment = {
          ...next.environment,
          ...cmd.env,
        };
      }
      return {
        doc: next,
        message: `已更新 Three.js 天空、光照与后处理环境配置`,
        affectedIds: [],
      };
    }

    case 'import_level': {
      next.level = cmd.level;
      next.blockOverrides = {};
      next.poiBindings = {};
      next.props = [];
      const theme = cmd.autoDressTheme || (next.activeTheme === 'custom' ? 'courtyard_classic' : next.activeTheme);
      const dressed = autoDressLevel(next, theme, true);
      return {
        doc: dressed,
        message: `已导入白盒关卡 "${cmd.level.metadata?.name || 'Untitled'}" 并应用 [${theme}] 自动装扮`,
        affectedIds: [],
      };
    }
  }
}
