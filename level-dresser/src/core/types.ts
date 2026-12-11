export type BlockType = 'box' | 'ramp' | 'stairs' | 'cylinder' | 'arch';

export type BlockRole =
  | 'walkable'
  | 'one_way_platform'
  | 'wall'
  | 'cover_low'
  | 'cover_full'
  | 'climbable'
  | 'hazard'
  | 'trigger_combat'
  | 'trigger_puzzle'
  | 'water'
  | 'objective';

export type POICategory =
  | 'spawn_player'
  | 'spawn_enemy'
  | 'sniper_nest'
  | 'boss'
  | 'objective'
  | 'checkpoint'
  | 'loot'
  | 'key'
  | 'locked_door'
  | 'vantage_point'
  | 'note';

export type Vec3 = [number, number, number];
export type Vec2 = [number, number];

export interface LevelBlock {
  id: string;
  name: string;
  type: BlockType;
  role: BlockRole;
  position: Vec3;
  size: Vec3;
  rotation: Vec3;
  floor: number;
  color?: string;
  steps?: number;
  designTag?: string;
  notes?: string;
  mechanicsTip?: string;
  linkedId?: string;
  locked?: boolean;
  hidden?: boolean;
}

export interface LevelPOI {
  id: string;
  name: string;
  category: POICategory;
  position: Vec3;
  yaw: number;
  showVision?: boolean;
  fov?: number;
  visionRange?: number;
  eyeHeight?: number;
  notes?: string;
}

export interface FlowPath {
  id: string;
  name: string;
  type: string;
  points: Vec3[];
  color?: string;
  oneWay?: boolean;
}

export interface JumpLink {
  id: string;
  name: string;
  from: Vec3;
  to: Vec3;
  fromId?: string;
  toId?: string;
  mode?: 'normal' | 'sprint' | 'double';
}

export interface LevelMetadata {
  name: string;
  author: string;
  genre: string;
  gridSize: number;
  snapRotation: number;
  targetCompletionTimeSec: number;
  description: string;
  updatedAt: string;
}

export interface LevelDocument {
  version: string;
  metadata: LevelMetadata;
  metricsProfile?: Record<string, unknown>;
  sectionPlane?: Record<string, unknown>;
  blocks: LevelBlock[];
  paths: FlowPath[];
  pois: LevelPOI[];
  jumps: JumpLink[];
}

// ============================================================================
// LevelDresser Studio — Three.js Asset & Dressing Types
// ============================================================================

export type AutoDressThemeId =
  | 'courtyard_classic'
  | 'cyberpunk_neon'
  | 'ancient_ruins'
  | 'industrial_warehouse'
  | 'threejs_showcase';

export type SkyPresetId =
  | 'three_procedural_sky'
  | 'hdri_royal_esplanade'
  | 'hdri_venice_sunset'
  | 'hdri_quarry'
  | 'night_cyberpunk'
  | 'studio_dark';

export interface ThreeJSMaterialAsset {
  id: string;
  name: string;
  nameEn: string;
  category: 'architecture' | 'terrain' | 'metal_scifi' | 'wood_crate' | 'special_shader';
  description: string;
  sourceUrl: string;
  /** Official threejs.org/examples/textures/... relative path or URL */
  diffuseUrl?: string;
  normalUrl?: string;
  bumpUrl?: string;
  roughnessUrl?: string;
  baseColor: string;
  roughness: number;
  metalness: number;
  emissive?: string;
  emissiveIntensity?: number;
  defaultUvScale: number;
  isDynamicWater?: boolean;
  isHoloShader?: boolean;
  recommendedRoles: BlockRole[];
  previewGradient: string;
}

export interface ThreeJSModelAsset {
  id: string;
  name: string;
  nameEn: string;
  kind: 'gltf_official' | 'kitbash_prefab';
  category: 'character' | 'statue_landmark' | 'nature_animal' | 'tactical_prop' | 'lighting_fx';
  description: string;
  /** Official threejs.org example URL */
  sourceUrl: string;
  gltfUrl?: string;
  prefabType?:
    | 'wooden_crate'
    | 'explosive_barrel'
    | 'street_lamp'
    | 'wall_torch'
    | 'pine_tree'
    | 'bush_cluster'
    | 'roman_pillar'
    | 'sandbag_barricade'
    | 'scifi_turret'
    | 'loot_chest'
    | 'objective_beacon'
    | 'locked_gate';
  defaultScale: Vec3;
  /** Calibrated native scale factor for official Three.js GLTF models */
  nativeScale?: number;
  /** Calibrated vertical offset in meters after scaling so base sits on Y=0 */
  groundOffsetY?: number;
  /** Vertical offset or normalization target height in meters */
  targetHeightMeters?: number;
  availableAnimations?: string[];
  defaultAnimation?: string;
  emitsLight?: {
    color: string;
    intensity: number;
    distance: number;
    offsetY: number;
  };
  recommendedPOIs?: POICategory[];
  badge: string;
}

export interface BlockSkinOverride {
  blockId: string;
  materialId: string;
  uvScale?: number;
  tintColor?: string;
  roughnessOffset?: number;
  metalnessOffset?: number;
  emissiveColor?: string;
  emissiveIntensity?: number;
  edgeTrim?: boolean;
  hiddenInDressed?: boolean;
}

export interface POIAssetBinding {
  poiId: string;
  assetId: string;
  scale: Vec3;
  yawOffset: number;
  animationClip?: string;
  animationSpeed?: number;
  showMarkerRing?: boolean;
}

export interface PlacedProp {
  id: string;
  name: string;
  assetId: string;
  position: Vec3;
  rotation: Vec3;
  scale: Vec3;
  animationClip?: string;
  animationSpeed?: number;
  tintColor?: string;
  lightColor?: string;
  lightIntensity?: number;
  lightDistance?: number;
  attachedBlockId?: string;
  tag?: string;
  notes?: string;
}

export interface EnvironmentConfig {
  skyPreset: SkyPresetId;
  sunElevation: number; // 0..90 deg
  sunAzimuth: number;   // -180..180 deg
  sunIntensity: number;
  ambientIntensity: number;
  fogEnabled: boolean;
  fogColor: string;
  fogDensity: number;
  bloomEnabled: boolean;
  bloomStrength: number;
  bloomRadius: number;
  bloomThreshold: number;
  waterPlaneEnabled: boolean;
  waterPlaneLevelY: number;
  showGreyboxComparison: boolean;
  greyboxOpacity: number;
  showEdgeTrim: boolean;
  showPOIMarkers: boolean;
  showFlowPaths: boolean;
}

export interface DressedLevelDocument {
  dresserVersion: string;
  activeTheme: AutoDressThemeId | 'custom';
  updatedAt: string;
  level: LevelDocument;
  environment: EnvironmentConfig;
  roleMaterialRules: Record<BlockRole, string>;
  blockOverrides: Record<string, BlockSkinOverride>;
  poiBindings: Record<string, POIAssetBinding>;
  props: PlacedProp[];
}

export type DresserAICommand =
  | { action: 'auto_dress'; theme: AutoDressThemeId; clearExistingAutoProps?: boolean }
  | { action: 'set_role_material'; role: BlockRole; materialId: string }
  | { action: 'skin_block'; blockId: string; override: Partial<BlockSkinOverride> & { materialId: string } }
  | { action: 'reset_block_skin'; blockId: string }
  | { action: 'place_prop'; prop: Partial<PlacedProp> & { assetId: string; position?: Vec3 } }
  | { action: 'update_prop'; id: string; patch: Partial<PlacedProp> }
  | { action: 'delete_prop'; id: string }
  | { action: 'clear_props'; tagFilter?: string }
  | {
      action: 'scatter_props_on_block';
      blockId: string;
      assetId: string;
      count: number;
      margin?: number;
      randomYaw?: boolean;
      scaleRange?: [number, number];
      tag?: string;
    }
  | {
      action: 'place_perimeter_props';
      blockId: string;
      assetId: string;
      spacing?: number;
      inset?: number;
      sides?: ('north' | 'south' | 'east' | 'west')[];
      tag?: string;
    }
  | { action: 'bind_poi'; poiId: string; binding: Partial<POIAssetBinding> & { assetId: string } }
  | { action: 'unbind_poi'; poiId: string }
  | { action: 'set_environment'; env: Partial<EnvironmentConfig> }
  | { action: 'import_level'; level: LevelDocument; autoDressTheme?: AutoDressThemeId };
