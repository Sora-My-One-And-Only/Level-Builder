import * as THREE from 'three';
import { OrbitControls } from 'three/examples/jsm/controls/OrbitControls.js';
import { TransformControls } from 'three/examples/jsm/controls/TransformControls.js';
import { GLTFExporter } from 'three/examples/jsm/exporters/GLTFExporter.js';
import { Sky } from 'three/examples/jsm/objects/Sky.js';
import { Water } from 'three/examples/jsm/objects/Water.js';
import { EffectComposer } from 'three/examples/jsm/postprocessing/EffectComposer.js';
import { OutputPass } from 'three/examples/jsm/postprocessing/OutputPass.js';
import { RenderPass } from 'three/examples/jsm/postprocessing/RenderPass.js';
import { UnrealBloomPass } from 'three/examples/jsm/postprocessing/UnrealBloomPass.js';
import {
  findMaterialAsset,
  findSkyPreset,
  resolveThreeJSAssetUrl,
} from '../catalog/threejs-catalog';
import { DresserStore } from '../core/store';
import { BlockRole, LevelBlock, LevelPOI, PlacedProp, Vec3 } from '../core/types';
import { ActiveAnimationInstance, ThreeJSAssetManager } from './AssetLoader';

const ROLE_GREYBOX_COLORS: Record<BlockRole, string> = {
  walkable: '#475569',
  one_way_platform: '#0284c7',
  wall: '#64748b',
  cover_low: '#f59e0b',
  cover_full: '#d97706',
  climbable: '#eab308',
  hazard: '#ef4444',
  trigger_combat: '#f43f5e',
  trigger_puzzle: '#a855f7',
  water: '#0ea5e9',
  objective: '#10b981',
};

export class DresserViewport3D {
  private container: HTMLElement;
  private store: DresserStore;
  public renderer: THREE.WebGLRenderer;
  public scene: THREE.Scene;
  public camera: THREE.PerspectiveCamera;
  public orbit: OrbitControls;
  public transformControl: TransformControls;

  private composer: EffectComposer;
  private renderPass: RenderPass;
  private bloomPass: UnrealBloomPass;
  private skyMesh: Sky;
  private sunLight: THREE.DirectionalLight;
  private hemiLight: THREE.HemisphereLight;
  private oceanWaterMesh: Water | null = null;

  public assetManager: ThreeJSAssetManager;

  public exportableRoot = new THREE.Group();
  private blocksGroup = new THREE.Group();
  private greyboxCompareGroup = new THREE.Group();
  private propsGroup = new THREE.Group();
  private poisGroup = new THREE.Group();
  private flowGroup = new THREE.Group();

  private blockMeshMap = new Map<string, THREE.Object3D>();
  private propMeshMap = new Map<string, THREE.Object3D>();
  private poiMeshMap = new Map<string, THREE.Object3D>();
  private waterMeshes: Water[] = [];
  private activeAnimations: ActiveAnimationInstance[] = [];
  private spinningCrystals: THREE.Object3D[] = [];

  private raycaster = new THREE.Raycaster();
  private pointerDownPos = { x: 0, y: 0 };
  private isDraggingGizmo = false;
  private clock = new THREE.Clock();

  // Placement ghost
  private placementCursorRing: THREE.Mesh;

  // Walkthrough Playtest State
  private pressedKeys = new Set<string>();
  private playPos = new THREE.Vector3(0, 2, 10);
  private playVelY = 0;
  private playYaw = 0;
  private playPitch = -0.15;
  private isRMBFlying = false;

  constructor(container: HTMLElement, store: DresserStore) {
    this.container = container;
    this.store = store;

    this.renderer = new THREE.WebGLRenderer({
      antialias: true,
      preserveDrawingBuffer: true,
      powerPreference: 'high-performance',
    });
    this.renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2));
    this.renderer.shadowMap.enabled = true;
    this.renderer.shadowMap.type = THREE.PCFSoftShadowMap;
    this.renderer.toneMapping = THREE.ACESFilmicToneMapping;
    this.renderer.toneMappingExposure = 1.05;
    container.appendChild(this.renderer.domElement);

    this.scene = new THREE.Scene();
    this.scene.background = new THREE.Color('#0f172a');

    this.camera = new THREE.PerspectiveCamera(55, 1, 0.1, 600);
    this.camera.position.set(20, 16, 24);

    this.orbit = new OrbitControls(this.camera, this.renderer.domElement);
    this.orbit.enableDamping = true;
    this.orbit.dampingFactor = 0.08;
    this.orbit.target.set(0, 1.5, 0);

    this.transformControl = new TransformControls(this.camera, this.renderer.domElement);
    this.scene.add(this.transformControl.getHelper());

    // Post-processing Composer with UnrealBloomPass
    this.composer = new EffectComposer(this.renderer);
    this.renderPass = new RenderPass(this.scene, this.camera);
    this.composer.addPass(this.renderPass);

    this.bloomPass = new UnrealBloomPass(new THREE.Vector2(800, 600), 0.3, 0.4, 0.65);
    this.composer.addPass(this.bloomPass);
    this.composer.addPass(new OutputPass());

    // Official Three.js Sky shader
    this.skyMesh = new Sky();
    this.skyMesh.scale.setScalar(450);
    this.scene.add(this.skyMesh);

    this.hemiLight = new THREE.HemisphereLight(0xe2e8f0, 0x1e293b, 0.8);
    this.scene.add(this.hemiLight);

    this.sunLight = new THREE.DirectionalLight(0xffffff, 2.0);
    this.sunLight.position.set(24, 38, 22);
    this.sunLight.castShadow = true;
    this.sunLight.shadow.mapSize.set(2048, 2048);
    this.sunLight.shadow.camera.near = 1;
    this.sunLight.shadow.camera.far = 140;
    const d = 36;
    this.sunLight.shadow.camera.left = -d;
    this.sunLight.shadow.camera.right = d;
    this.sunLight.shadow.camera.top = d;
    this.sunLight.shadow.camera.bottom = -d;
    this.sunLight.shadow.bias = -0.0005;
    this.scene.add(this.sunLight);

    // Placement ring cursor
    const ringGeo = new THREE.RingGeometry(0.35, 0.52, 28);
    ringGeo.rotateX(-Math.PI / 2);
    this.placementCursorRing = new THREE.Mesh(
      ringGeo,
      new THREE.MeshBasicMaterial({
        color: 0x38bdf8,
        side: THREE.DoubleSide,
        transparent: true,
        opacity: 0.9,
      })
    );
    this.placementCursorRing.visible = false;
    this.scene.add(this.placementCursorRing);

    this.exportableRoot.name = 'LevelDresser_Scene';
    this.exportableRoot.add(this.blocksGroup);
    this.exportableRoot.add(this.propsGroup);
    this.exportableRoot.add(this.poisGroup);
    this.scene.add(this.exportableRoot);
    this.scene.add(this.greyboxCompareGroup);
    this.scene.add(this.flowGroup);

    this.assetManager = new ThreeJSAssetManager(() => {
      // Trigger gentle re-render when async textures/models finish
    });

    this.bindEvents();

    const ro = new ResizeObserver(() => this.resize());
    ro.observe(container);
    this.resize();

    this.store.subscribeViewport(() => {
      if (!this.isDraggingGizmo) {
        this.rebuildScene();
      } else {
        this.syncGizmoAttachment();
      }
    });

    this.store.onFrameRequested(() => this.frameSelected());

    this.rebuildScene();
    this.animate();
  }

  public resize(): void {
    const rect = this.container.getBoundingClientRect();
    if (rect.width === 0 || rect.height === 0) return;
    this.camera.aspect = rect.width / rect.height;
    this.camera.updateProjectionMatrix();
    this.renderer.setSize(rect.width, rect.height);
    this.composer.setSize(rect.width, rect.height);
  }

  public resetCamera(): void {
    this.camera.position.set(22, 16, 26);
    this.orbit.target.set(0, 1.5, 0);
    this.orbit.update();
  }

  public frameSelected(): void {
    const sel = this.store.selection;
    if (!sel) {
      this.resetCamera();
      return;
    }
    let targetObj: THREE.Object3D | undefined;
    if (sel.kind === 'block') targetObj = this.blockMeshMap.get(sel.id);
    if (sel.kind === 'prop') targetObj = this.propMeshMap.get(sel.id);
    if (sel.kind === 'poi') targetObj = this.poiMeshMap.get(sel.id);

    if (!targetObj) return;
    const box = new THREE.Box3().setFromObject(targetObj);
    const center = new THREE.Vector3();
    const size = new THREE.Vector3();
    box.getCenter(center);
    box.getSize(size);
    const dist = Math.max(6, Math.max(size.x, size.y, size.z) * 1.8);
    this.orbit.target.copy(center);
    this.camera.position.copy(center).add(new THREE.Vector3(dist * 0.7, dist * 0.6, dist * 0.8));
    this.orbit.update();
  }

  private bindEvents(): void {
    this.renderer.domElement.addEventListener('contextmenu', (e) => e.preventDefault());

    this.transformControl.addEventListener('dragging-changed', (ev) => {
      this.isDraggingGizmo = Boolean(ev.value);
      this.orbit.enabled = !ev.value;
      if (ev.value) {
        this.store.pushUndo();
      } else {
        this.store.notify(true);
      }
    });

    this.transformControl.addEventListener('objectChange', () => {
      const obj = this.transformControl.object;
      if (!obj || this.store.selection?.kind !== 'prop') return;
      const propId = this.store.selection.id;
      const newPos: Vec3 = [
        Number(obj.position.x.toFixed(2)),
        Number(obj.position.y.toFixed(2)),
        Number(obj.position.z.toFixed(2)),
      ];
      const newRot: Vec3 = [
        Number(THREE.MathUtils.radToDeg(obj.rotation.x).toFixed(1)),
        Number(THREE.MathUtils.radToDeg(obj.rotation.y).toFixed(1)),
        Number(THREE.MathUtils.radToDeg(obj.rotation.z).toFixed(1)),
      ];
      const newScale: Vec3 = [
        Math.max(0.1, Number(obj.scale.x.toFixed(2))),
        Math.max(0.1, Number(obj.scale.y.toFixed(2))),
        Math.max(0.1, Number(obj.scale.z.toFixed(2))),
      ];
      this.store.updatePropLive(propId, {
        position: newPos,
        rotation: newRot,
        scale: newScale,
      });
    });

    this.renderer.domElement.addEventListener('pointerdown', (e) => {
      this.pointerDownPos = { x: e.clientX, y: e.clientY };
      if (e.button === 2 && this.store.isPlaytesting) {
        this.isRMBFlying = true;
      }
    });

    window.addEventListener('pointerup', () => {
      this.isRMBFlying = false;
    });

    this.renderer.domElement.addEventListener('pointermove', (e) => {
      if (this.store.isPlaytesting && (e.buttons & 1 || e.buttons & 2)) {
        this.playYaw -= e.movementX * 0.005;
        this.playPitch = Math.max(-1.2, Math.min(1.0, this.playPitch - e.movementY * 0.005));
        return;
      }

      if (this.store.activeTool.mode === 'place_prop') {
        const hit = this.raycastSurface(e.clientX, e.clientY);
        if (hit) {
          this.placementCursorRing.visible = true;
          this.placementCursorRing.position.set(hit.point[0], hit.point[1] + 0.03, hit.point[2]);
        } else {
          this.placementCursorRing.visible = false;
        }
      } else {
        this.placementCursorRing.visible = false;
      }
    });

    this.renderer.domElement.addEventListener('pointerup', (e) => {
      if (e.button !== 0 || this.isDraggingGizmo || this.store.isPlaytesting) return;
      const moveDist = Math.hypot(e.clientX - this.pointerDownPos.x, e.clientY - this.pointerDownPos.y);
      if (moveDist > 5) return;

      this.handleViewportClick(e);
    });

    window.addEventListener('keydown', (e) => {
      const tag = (e.target as HTMLElement)?.tagName;
      if (tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT') return;

      this.pressedKeys.add(e.code);

      if (this.store.isPlaytesting) {
        if (e.code === 'Escape') {
          this.stopPlaytest();
        } else if (e.code === 'Space') {
          this.playVelY = 7.5;
        }
        return;
      }

      if (e.code === 'KeyW') this.store.setGizmoMode('translate');
      else if (e.code === 'KeyE') this.store.setGizmoMode('rotate');
      else if (e.code === 'KeyR') this.store.setGizmoMode('scale');
      else if (e.code === 'KeyF') this.frameSelected();
      else if (e.code === 'Escape') {
        this.store.setActiveTool({ mode: 'select' });
        this.store.setSelection(null);
      } else if (e.code === 'Delete' || e.code === 'Backspace') {
        if (this.store.selection?.kind === 'prop') {
          const id = this.store.selection.id;
          this.store.setSelection(null);
          this.store.executeCommand({ action: 'delete_prop', id });
        }
      } else if ((e.ctrlKey || e.metaKey) && e.code === 'KeyZ') {
        e.preventDefault();
        this.store.undo();
      } else if ((e.ctrlKey || e.metaKey) && e.code === 'KeyY') {
        e.preventDefault();
        this.store.redo();
      } else if ((e.ctrlKey || e.metaKey) && e.code === 'KeyD') {
        e.preventDefault();
        this.store.duplicateSelectedProp();
      }
    });

    window.addEventListener('keyup', (e) => {
      this.pressedKeys.delete(e.code);
    });
  }

  private raycastSurface(
    clientX: number,
    clientY: number
  ): { point: Vec3; blockId?: string } | null {
    const rect = this.renderer.domElement.getBoundingClientRect();
    const mouse = new THREE.Vector2(
      ((clientX - rect.left) / rect.width) * 2 - 1,
      -((clientY - rect.top) / rect.height) * 2 + 1
    );
    this.raycaster.setFromCamera(mouse, this.camera);

    const blockHits = this.raycaster.intersectObjects(Array.from(this.blockMeshMap.values()), true);
    if (blockHits.length > 0) {
      let cur: THREE.Object3D | null = blockHits[0].object;
      while (cur && !cur.userData?.blockId) cur = cur.parent;
      const p = blockHits[0].point;
      return {
        point: [Number(p.x.toFixed(2)), Number(p.y.toFixed(2)), Number(p.z.toFixed(2))],
        blockId: cur?.userData?.blockId,
      };
    }

    const groundPlane = new THREE.Plane(new THREE.Vector3(0, 1, 0), 0);
    const target = new THREE.Vector3();
    if (this.raycaster.ray.intersectPlane(groundPlane, target)) {
      return {
        point: [Number(target.x.toFixed(2)), 0, Number(target.z.toFixed(2))],
      };
    }
    return null;
  }

  private handleViewportClick(e: PointerEvent): void {
    const tool = this.store.activeTool;

    // 1. Place Prop Mode
    if (tool.mode === 'place_prop') {
      const hit = this.raycastSurface(e.clientX, e.clientY);
      if (hit) {
        this.store.executeCommand({
          action: 'place_prop',
          prop: {
            assetId: tool.assetId,
            position: hit.point,
            attachedBlockId: hit.blockId,
          },
        });
        if (!e.shiftKey) {
          this.store.setActiveTool({ mode: 'select' });
          this.placementCursorRing.visible = false;
        }
      }
      return;
    }

    // Raycast against Props, POIs, and Blocks
    const rect = this.renderer.domElement.getBoundingClientRect();
    const mouse = new THREE.Vector2(
      ((e.clientX - rect.left) / rect.width) * 2 - 1,
      -((e.clientY - rect.top) / rect.height) * 2 + 1
    );
    this.raycaster.setFromCamera(mouse, this.camera);

    // 2. Paint Material Mode
    if (tool.mode === 'paint_material') {
      const blkHits = this.raycaster.intersectObjects(Array.from(this.blockMeshMap.values()), true);
      if (blkHits.length > 0) {
        let cur: THREE.Object3D | null = blkHits[0].object;
        while (cur && !cur.userData?.blockId) cur = cur.parent;
        const blockId = cur?.userData?.blockId;
        if (blockId) {
          const blk = this.store.doc.level.blocks.find((b) => b.id === blockId);
          if (e.shiftKey && blk) {
            this.store.executeCommand({
              action: 'set_role_material',
              role: blk.role,
              materialId: tool.materialId,
            });
          } else {
            this.store.executeCommand({
              action: 'skin_block',
              blockId,
              override: { materialId: tool.materialId },
            });
          }
          this.store.setSelection({ kind: 'block', id: blockId });
        }
      }
      return;
    }

    // 3. Select Mode: Check Props first, then POIs, then Blocks
    const propHits = this.raycaster.intersectObjects(Array.from(this.propMeshMap.values()), true);
    if (propHits.length > 0) {
      let cur: THREE.Object3D | null = propHits[0].object;
      while (cur && !cur.userData?.propId) cur = cur.parent;
      if (cur?.userData?.propId) {
        this.store.setSelection({ kind: 'prop', id: cur.userData.propId });
        return;
      }
    }

    const poiHits = this.raycaster.intersectObjects(Array.from(this.poiMeshMap.values()), true);
    if (poiHits.length > 0) {
      let cur: THREE.Object3D | null = poiHits[0].object;
      while (cur && !cur.userData?.poiId) cur = cur.parent;
      if (cur?.userData?.poiId) {
        this.store.setSelection({ kind: 'poi', id: cur.userData.poiId });
        return;
      }
    }

    const blkHits = this.raycaster.intersectObjects(Array.from(this.blockMeshMap.values()), true);
    if (blkHits.length > 0) {
      let cur: THREE.Object3D | null = blkHits[0].object;
      while (cur && !cur.userData?.blockId) cur = cur.parent;
      if (cur?.userData?.blockId) {
        this.store.setSelection({ kind: 'block', id: cur.userData.blockId });
        return;
      }
    }

    this.store.setSelection(null);
  }

  /**
   * World-scale metric triplanar UVs (1 UV tile = 2m x 2m) matching LevelBuilder
   */
  private applyMetricTriplanarUVs(
    geo: THREE.BufferGeometry,
    partOffset: Vec3,
    blockBottomY: number,
    cylRadius = 0
  ): THREE.BufferGeometry {
    const target = geo.index ? geo.toNonIndexed() : geo;
    target.computeVertexNormals();

    const posAttr = target.getAttribute('position') as THREE.BufferAttribute;
    const normAttr = target.getAttribute('normal') as THREE.BufferAttribute;
    const count = posAttr.count;
    const uvs = new Float32Array(count * 2);
    const phaseShift = 1000;

    for (let i = 0; i < count; i++) {
      const px = posAttr.getX(i) + partOffset[0];
      const py = posAttr.getY(i) + partOffset[1] - blockBottomY;
      const pz = posAttr.getZ(i) + partOffset[2];

      const nx = normAttr.getX(i);
      const ny = normAttr.getY(i);
      const nz = normAttr.getZ(i);
      const anx = Math.abs(nx);
      const any = Math.abs(ny);
      const anz = Math.abs(nz);

      let u = 0;
      let v = 0;

      if (cylRadius > 0 && any < 0.8) {
        const angle = Math.atan2(px, pz);
        const arcMeters = angle * cylRadius;
        u = (arcMeters + phaseShift) / 2;
        v = (py + phaseShift) / 2;
      } else if (any >= anx && any >= anz) {
        u = (px + phaseShift) / 2;
        if (any < 0.98 && anz > 0.05) {
          const slopeSign = nz >= 0 ? -1 : 1;
          const runAndRise = Math.hypot(pz, py) * (pz * slopeSign >= 0 ? 1 : -1);
          v = (runAndRise + phaseShift) / 2;
        } else {
          v = (-pz + phaseShift) / 2;
        }
      } else if (anz >= anx) {
        const horizX = nz >= 0 ? px : -px;
        u = (horizX + phaseShift) / 2;
        v = (py + phaseShift) / 2;
      } else {
        const horizZ = nx >= 0 ? -pz : pz;
        u = (horizZ + phaseShift) / 2;
        v = (py + phaseShift) / 2;
      }

      uvs[i * 2] = u;
      uvs[i * 2 + 1] = v;
    }

    target.setAttribute('uv', new THREE.BufferAttribute(uvs, 2));
    return target;
  }

  private buildDressedBlockMesh(b: LevelBlock): THREE.Object3D {
    const doc = this.store.doc;
    const override = doc.blockOverrides[b.id];
    const materialId = override?.materialId || doc.roleMaterialRules[b.role] || 'mat_checker_marble';
    const matAsset = findMaterialAsset(materialId);
    const isSelected = this.store.selection?.kind === 'block' && this.store.selection.id === b.id;

    const group = new THREE.Group();
    group.name = `Block_${b.name}_${b.id}`;
    group.userData = { blockId: b.id };

    const [w, h, d] = b.size;

    // Special Case: Official Three.js Dynamic Water Shader for water blocks!
    if (matAsset.isDynamicWater || b.role === 'water') {
      const waterGeo = new THREE.PlaneGeometry(w, d);
      const waterNormals = this.assetManager.getOrLoadTexture(
        resolveThreeJSAssetUrl('textures/waternormals.jpg'),
        false,
        4
      );
      const water = new Water(waterGeo, {
        textureWidth: 512,
        textureHeight: 512,
        waterNormals,
        sunDirection: this.sunLight.position.clone().normalize(),
        sunColor: 0xffffff,
        waterColor: 0x003b5c,
        distortionScale: 2.8,
        fog: this.scene.fog !== undefined,
      });
      water.rotation.x = -Math.PI / 2;
      water.position.y = h / 2;
      group.add(water);
      this.waterMeshes.push(water);

      // Subtle basin box beneath the water plane
      const basinMat = new THREE.MeshStandardMaterial({
        color: '#0c4a6e',
        roughness: 0.3,
        transparent: true,
        opacity: 0.65,
      });
      const basin = new THREE.Mesh(new THREE.BoxGeometry(w, h * 0.9, d), basinMat);
      basin.position.y = -h * 0.05;
      group.add(basin);

      group.position.set(b.position[0], b.position[1], b.position[2]);
      group.rotation.set(
        THREE.MathUtils.degToRad(b.rotation[0]),
        THREE.MathUtils.degToRad(b.rotation[1]),
        THREE.MathUtils.degToRad(b.rotation[2])
      );
      return group;
    }

    const pbrMat = this.assetManager.buildBlockMaterial(materialId, override);
    const cylRad = b.type === 'cylinder' ? (w + d) / 4 : 0;
    const showTrim = override?.edgeTrim ?? doc.environment.showEdgeTrim;

    const addPart = (rawGeo: THREE.BufferGeometry, offset: Vec3 = [0, 0, 0]) => {
      const edgeGeo = new THREE.EdgesGeometry(rawGeo, 20);
      const uvGeo = this.applyMetricTriplanarUVs(rawGeo, offset, -h / 2, cylRad);
      if (uvGeo !== rawGeo) rawGeo.dispose();

      const mesh = new THREE.Mesh(uvGeo, pbrMat);
      mesh.position.set(offset[0], offset[1], offset[2]);
      mesh.castShadow = !matAsset.isHoloShader;
      mesh.receiveShadow = true;
      group.add(mesh);

      if (showTrim || isSelected) {
        const edges = new THREE.LineSegments(
          edgeGeo,
          new THREE.LineBasicMaterial({
            color: isSelected ? 0x38bdf8 : 0x1e293b,
            transparent: !isSelected,
            opacity: isSelected ? 1.0 : 0.42,
          })
        );
        edges.position.copy(mesh.position);
        group.add(edges);
      }
    };

    if (b.type === 'box') {
      addPart(new THREE.BoxGeometry(w, h, d));
    } else if (b.type === 'cylinder') {
      addPart(new THREE.CylinderGeometry(w / 2, d / 2, h, 28));
    } else if (b.type === 'ramp') {
      const geo = new THREE.BufferGeometry();
      const hx = w / 2,
        hy = h / 2,
        hz = d / 2;
      const positions = new Float32Array([
        -hx, -hy, -hz, hx, hy, -hz, hx, -hy, -hz,
        -hx, -hy, -hz, -hx, hy, -hz, hx, hy, -hz,
        -hx, -hy, -hz, hx, -hy, -hz, hx, -hy, hz,
        -hx, -hy, -hz, hx, -hy, hz, -hx, -hy, hz,
        -hx, hy, -hz, -hx, -hy, hz, hx, -hy, hz,
        -hx, hy, -hz, hx, -hy, hz, hx, hy, -hz,
        -hx, -hy, -hz, -hx, -hy, hz, -hx, hy, -hz,
        hx, -hy, -hz, hx, hy, -hz, hx, -hy, hz,
      ]);
      geo.setAttribute('position', new THREE.BufferAttribute(positions, 3));
      geo.computeVertexNormals();
      addPart(geo);
    } else if (b.type === 'stairs') {
      const steps = Math.max(2, Math.min(24, b.steps || Math.round(h / 0.25) || 8));
      const stepH = h / steps;
      const stepD = d / steps;
      for (let i = 0; i < steps; i++) {
        const curH = (i + 1) * stepH;
        const zCenter = d / 2 - (i + 0.5) * stepD;
        const yCenter = -h / 2 + curH / 2;
        addPart(new THREE.BoxGeometry(w, curH, stepD), [0, yCenter, zCenter]);
      }
    } else if (b.type === 'arch') {
      const pillarW = Math.max(0.2, w * 0.22);
      const lintelH = Math.max(0.2, h * 0.25);
      const pillarH = h - lintelH;
      addPart(new THREE.BoxGeometry(pillarW, pillarH, d), [-w / 2 + pillarW / 2, -lintelH / 2, 0]);
      addPart(new THREE.BoxGeometry(pillarW, pillarH, d), [w / 2 - pillarW / 2, -lintelH / 2, 0]);
      addPart(new THREE.BoxGeometry(w, lintelH, d), [0, h / 2 - lintelH / 2, 0]);
    }

    group.position.set(b.position[0], b.position[1], b.position[2]);
    group.rotation.set(
      THREE.MathUtils.degToRad(b.rotation[0]),
      THREE.MathUtils.degToRad(b.rotation[1]),
      THREE.MathUtils.degToRad(b.rotation[2])
    );
    return group;
  }

  private buildGreyboxOverlayMesh(b: LevelBlock, opacity: number): THREE.Object3D {
    const col = ROLE_GREYBOX_COLORS[b.role] || '#64748b';
    const mat = new THREE.MeshBasicMaterial({
      color: col,
      wireframe: false,
      transparent: true,
      opacity,
      depthWrite: false,
      polygonOffset: true,
      polygonOffsetFactor: -2,
    });
    const [w, h, d] = b.size;
    const mesh = new THREE.Mesh(new THREE.BoxGeometry(w * 1.004, h * 1.004, d * 1.004), mat);
    mesh.position.set(b.position[0], b.position[1], b.position[2]);
    mesh.rotation.set(
      THREE.MathUtils.degToRad(b.rotation[0]),
      THREE.MathUtils.degToRad(b.rotation[1]),
      THREE.MathUtils.degToRad(b.rotation[2])
    );
    return mesh;
  }

  private buildPropObject(p: PlacedProp): THREE.Object3D {
    const isSelected = this.store.selection?.kind === 'prop' && this.store.selection.id === p.id;
    const container = new THREE.Group();
    container.name = `Prop_${p.name}_${p.id}`;
    container.userData = { propId: p.id };

    const modelGroup = this.assetManager.createModelInstance(p.assetId, {
      animationClip: p.animationClip,
      animationSpeed: p.animationSpeed,
      tintColor: p.tintColor,
      lightColor: p.lightColor,
      lightIntensity: p.lightIntensity,
      lightDistance: p.lightDistance,
      onAnimationReady: (anim) => {
        this.activeAnimations.push(anim);
      },
    });

    modelGroup.traverse((c) => {
      if (c.userData?.spinCrystal) {
        this.spinningCrystals.push(c);
      }
    });

    container.add(modelGroup);

    if (isSelected) {
      const selRingGeo = new THREE.RingGeometry(0.65, 0.82, 28);
      selRingGeo.rotateX(-Math.PI / 2);
      const selRing = new THREE.Mesh(
        selRingGeo,
        new THREE.MeshBasicMaterial({ color: 0x38bdf8, side: THREE.DoubleSide })
      );
      selRing.position.y = 0.03;
      container.add(selRing);
    }

    container.position.set(p.position[0], p.position[1], p.position[2]);
    container.rotation.set(
      THREE.MathUtils.degToRad(p.rotation[0]),
      THREE.MathUtils.degToRad(p.rotation[1]),
      THREE.MathUtils.degToRad(p.rotation[2])
    );
    container.scale.set(p.scale[0], p.scale[1], p.scale[2]);
    return container;
  }

  private buildPOIObject(poi: LevelPOI): THREE.Object3D {
    const binding = this.store.doc.poiBindings[poi.id];
    const isSelected = this.store.selection?.kind === 'poi' && this.store.selection.id === poi.id;

    const group = new THREE.Group();
    group.name = `POI_${poi.name}_${poi.id}`;
    group.userData = { poiId: poi.id };

    if (binding && binding.assetId) {
      const model = this.assetManager.createModelInstance(binding.assetId, {
        animationClip: binding.animationClip,
        animationSpeed: binding.animationSpeed,
        onAnimationReady: (anim) => {
          this.activeAnimations.push(anim);
        },
      });
      model.scale.set(binding.scale[0], binding.scale[1], binding.scale[2]);
      model.rotation.y = THREE.MathUtils.degToRad(binding.yawOffset || 0);
      group.add(model);
    }

    if (this.store.doc.environment.showPOIMarkers || isSelected || !binding) {
      const ringColor =
        poi.category === 'spawn_player'
          ? 0x22c55e
          : poi.category === 'boss' || poi.category === 'spawn_enemy' || poi.category === 'sniper_nest'
          ? 0xef4444
          : 0xfacc15;
      const ringGeo = new THREE.RingGeometry(0.55, 0.72, 24);
      ringGeo.rotateX(-Math.PI / 2);
      const ring = new THREE.Mesh(
        ringGeo,
        new THREE.MeshBasicMaterial({
          color: isSelected ? 0x38bdf8 : ringColor,
          side: THREE.DoubleSide,
          transparent: true,
          opacity: isSelected ? 0.95 : 0.65,
        })
      );
      ring.position.y = 0.03;
      group.add(ring);

      // Direction arrow
      const arrowGeo = new THREE.ConeGeometry(0.16, 0.45, 8);
      arrowGeo.rotateX(-Math.PI / 2);
      const arrow = new THREE.Mesh(arrowGeo, new THREE.MeshBasicMaterial({ color: ringColor }));
      arrow.position.set(0, 0.08, -0.82);
      group.add(arrow);
    }

    group.position.set(poi.position[0], poi.position[1], poi.position[2]);
    group.rotation.y = THREE.MathUtils.degToRad(-poi.yaw);
    return group;
  }

  private updateEnvironmentAndSky(): void {
    const env = this.store.doc.environment;

    // 1. Sun direction from elevation & azimuth
    const phi = THREE.MathUtils.degToRad(90 - env.sunElevation);
    const theta = THREE.MathUtils.degToRad(env.sunAzimuth);
    const sunDir = new THREE.Vector3().setFromSphericalCoords(1, phi, theta);

    this.sunLight.position.copy(sunDir).multiplyScalar(45);
    this.sunLight.intensity = env.sunIntensity;
    this.hemiLight.intensity = env.ambientIntensity;

    // 2. Sky / HDRI
    const skyPreset = findSkyPreset(env.skyPreset);
    if (env.skyPreset === 'three_procedural_sky') {
      this.skyMesh.visible = true;
      const uniforms = this.skyMesh.material.uniforms;
      uniforms['turbidity'].value = 8;
      uniforms['rayleigh'].value = 2.2;
      uniforms['mieCoefficient'].value = 0.005;
      uniforms['mieDirectionalG'].value = 0.8;
      uniforms['sunPosition'].value.copy(sunDir);
      this.scene.environment = null;
    } else if (skyPreset.hdrUrl) {
      this.skyMesh.visible = false;
      this.assetManager
        .loadHDRTexture(skyPreset.hdrUrl)
        .then((hdrTex) => {
          this.scene.background = hdrTex;
          this.scene.environment = hdrTex;
        })
        .catch(() => {
          this.scene.background = new THREE.Color(env.fogColor || '#1e293b');
        });
    } else {
      this.skyMesh.visible = false;
      this.scene.environment = null;
      this.scene.background = new THREE.Color(
        env.skyPreset === 'night_cyberpunk' ? '#070a12' : '#0f172a'
      );
    }

    // 3. Fog
    if (env.fogEnabled) {
      this.scene.fog = new THREE.FogExp2(env.fogColor || '#cbd5e1', env.fogDensity || 0.004);
    } else {
      this.scene.fog = null;
    }

    // 4. Bloom Post-Processing
    this.bloomPass.enabled = env.bloomEnabled;
    this.bloomPass.strength = env.bloomStrength;
    this.bloomPass.radius = env.bloomRadius;
    this.bloomPass.threshold = env.bloomThreshold;

    // 5. Optional global Three.js Water Ocean Plane
    if (env.waterPlaneEnabled) {
      if (!this.oceanWaterMesh) {
        const waterGeo = new THREE.PlaneGeometry(300, 300);
        const waterNormals = this.assetManager.getOrLoadTexture(
          resolveThreeJSAssetUrl('textures/waternormals.jpg'),
          false,
          24
        );
        this.oceanWaterMesh = new Water(waterGeo, {
          textureWidth: 512,
          textureHeight: 512,
          waterNormals,
          sunDirection: sunDir.clone(),
          sunColor: 0xffffff,
          waterColor: 0x001e0f,
          distortionScale: 3.7,
          fog: this.scene.fog !== undefined,
        });
        this.oceanWaterMesh.rotation.x = -Math.PI / 2;
        this.scene.add(this.oceanWaterMesh);
      }
      this.oceanWaterMesh.visible = true;
      this.oceanWaterMesh.position.y = env.waterPlaneLevelY;
    } else if (this.oceanWaterMesh) {
      this.oceanWaterMesh.visible = false;
    }
  }

  public rebuildScene(): void {
    this.transformControl.detach();
    this.blocksGroup.clear();
    this.greyboxCompareGroup.clear();
    this.propsGroup.clear();
    this.poisGroup.clear();
    this.flowGroup.clear();

    this.blockMeshMap.clear();
    this.propMeshMap.clear();
    this.poiMeshMap.clear();
    this.waterMeshes = [];
    this.activeAnimations = [];
    this.spinningCrystals = [];

    this.updateEnvironmentAndSky();

    const doc = this.store.doc;

    // 1. Build Dressed Greybox Blocks
    for (const b of doc.level.blocks) {
      if (b.hidden || doc.blockOverrides[b.id]?.hiddenInDressed) continue;
      // Logic trigger volumes (trigger_combat / trigger_puzzle) are invisible in art-pass render mode
      const isTriggerVolume = b.role === 'trigger_combat' || b.role === 'trigger_puzzle';
      if (!isTriggerVolume) {
        const mesh = this.buildDressedBlockMesh(b);
        this.blocksGroup.add(mesh);
        this.blockMeshMap.set(b.id, mesh);
      }

      if (doc.environment.showGreyboxComparison) {
        const gb = this.buildGreyboxOverlayMesh(b, doc.environment.greyboxOpacity);
        this.greyboxCompareGroup.add(gb);
      }
    }

    // 2. Build Placed 3D Props
    for (const p of doc.props) {
      const obj = this.buildPropObject(p);
      this.propsGroup.add(obj);
      this.propMeshMap.set(p.id, obj);
    }

    // 3. Build POI 3D Bindings
    for (const poi of doc.level.pois) {
      const obj = this.buildPOIObject(poi);
      this.poisGroup.add(obj);
      this.poiMeshMap.set(poi.id, obj);
    }

    // 4. Optional Flow Paths
    if (doc.environment.showFlowPaths && doc.level.paths) {
      for (const fp of doc.level.paths) {
        if (!fp.points || fp.points.length < 2) continue;
        const pts = fp.points.map((pt) => new THREE.Vector3(pt[0], pt[1] + 0.12, pt[2]));
        const curve = new THREE.CatmullRomCurve3(pts);
        const tubeGeo = new THREE.TubeGeometry(curve, pts.length * 10, 0.08, 8, false);
        const tubeMat = new THREE.MeshBasicMaterial({
          color: fp.color || '#38bdf8',
          transparent: true,
          opacity: 0.7,
        });
        this.flowGroup.add(new THREE.Mesh(tubeGeo, tubeMat));
      }
    }

    this.syncGizmoAttachment();
  }

  private syncGizmoAttachment(): void {
    this.transformControl.setMode(this.store.gizmoMode);
    if (this.store.selection?.kind === 'prop' && !this.store.isPlaytesting) {
      const obj = this.propMeshMap.get(this.store.selection.id);
      if (obj) {
        this.transformControl.attach(obj);
        return;
      }
    }
    this.transformControl.detach();
  }

  public startPlaytest(): void {
    const spawn = this.store.doc.level.pois.find((p) => p.category === 'spawn_player');
    if (spawn) {
      this.playPos.set(spawn.position[0], spawn.position[1] + 0.1, spawn.position[2]);
      this.playYaw = THREE.MathUtils.degToRad(-spawn.yaw);
    } else {
      this.playPos.set(0, 0.5, 10);
      this.playYaw = 0;
    }
    this.playPitch = -0.1;
    this.playVelY = 0;
    this.store.isPlaytesting = true;
    this.orbit.enabled = false;
    this.transformControl.detach();
    this.store.notify(false);
  }

  public stopPlaytest(): void {
    this.store.isPlaytesting = false;
    this.orbit.enabled = true;
    this.resetCamera();
    this.store.notify(false);
  }

  private updatePlaytestWalkthrough(dt: number): void {
    const speed = this.pressedKeys.has('ShiftLeft') ? 8.5 : 5.2;
    let fwd = 0;
    let str = 0;
    if (this.pressedKeys.has('KeyW') || this.pressedKeys.has('ArrowUp')) fwd += 1;
    if (this.pressedKeys.has('KeyS') || this.pressedKeys.has('ArrowDown')) fwd -= 1;
    if (this.pressedKeys.has('KeyD') || this.pressedKeys.has('ArrowRight')) str += 1;
    if (this.pressedKeys.has('KeyA') || this.pressedKeys.has('ArrowLeft')) str -= 1;

    const sinY = Math.sin(this.playYaw);
    const cosY = Math.cos(this.playYaw);
    const vx = (-sinY * fwd + cosY * str) * speed;
    const vz = (-cosY * fwd - sinY * str) * speed;

    this.playPos.x += vx * dt;
    this.playPos.z += vz * dt;

    // Gravity & Floor support raycast
    this.playVelY -= 18 * dt;
    this.playPos.y += this.playVelY * dt;

    let floorY = 0;
    for (const b of this.store.doc.level.blocks) {
      if (b.hidden || b.role === 'water') continue;
      const hx = b.size[0] / 2;
      const hy = b.size[1] / 2;
      const hz = b.size[2] / 2;
      if (
        Math.abs(this.playPos.x - b.position[0]) <= hx &&
        Math.abs(this.playPos.z - b.position[2]) <= hz
      ) {
        let top = b.position[1] + hy;
        if (b.type === 'ramp' || b.type === 'stairs') {
          const lz = this.playPos.z - b.position[2];
          const t = Math.max(0, Math.min(1, (hz - lz) / Math.max(0.1, b.size[2])));
          top = b.position[1] - hy + t * b.size[1];
        }
        if (top <= this.playPos.y + 0.8 && top > floorY) {
          floorY = top;
        }
      }
    }

    if (this.playPos.y <= floorY) {
      this.playPos.y = floorY;
      this.playVelY = 0;
    }

    const eyePos = new THREE.Vector3(this.playPos.x, this.playPos.y + 1.68, this.playPos.z);
    this.camera.position.copy(eyePos);
    const lookDir = new THREE.Vector3(
      -Math.sin(this.playYaw) * Math.cos(this.playPitch),
      Math.sin(this.playPitch),
      -Math.cos(this.playYaw) * Math.cos(this.playPitch)
    );
    this.camera.lookAt(eyePos.clone().add(lookDir));
  }

  public exportSceneGLB(): void {
    const exporter = new GLTFExporter();
    const safeName = (this.store.doc.level.metadata?.name || 'dressed_level').replace(
      /[^\w\u4e00-\u9fa5-]+/g,
      '_'
    );
    exporter.parse(
      this.exportableRoot,
      (res) => {
        const blob =
          res instanceof ArrayBuffer
            ? new Blob([res], { type: 'model/gltf-binary' })
            : new Blob([JSON.stringify(res, null, 2)], { type: 'model/gltf+json' });
        const ext = res instanceof ArrayBuffer ? 'glb' : 'gltf';
        const url = URL.createObjectURL(blob);
        const a = document.createElement('a');
        a.href = url;
        a.download = `${safeName}_threejs_dressed.${ext}`;
        a.click();
        URL.revokeObjectURL(url);
      },
      (err) => console.error('GLTF export failed:', err),
      { binary: true }
    );
  }

  public takeScreenshot(): void {
    this.composer.render();
    const url = this.renderer.domElement.toDataURL('image/png');
    const a = document.createElement('a');
    a.href = url;
    a.download = `LevelDresser_${Date.now()}.png`;
    a.click();
  }

  private animate(): void {
    requestAnimationFrame(() => this.animate());
    const dt = Math.min(0.1, this.clock.getDelta());

    // Update Three.js Water shader time uniforms
    for (const w of this.waterMeshes) {
      if (w.material?.uniforms?.['time']) {
        w.material.uniforms['time'].value += dt * 0.65;
      }
    }
    if (this.oceanWaterMesh?.visible && this.oceanWaterMesh.material?.uniforms?.['time']) {
      this.oceanWaterMesh.material.uniforms['time'].value += dt * 0.55;
    }

    // Update GLTF AnimationMixers
    for (const anim of this.activeAnimations) {
      anim.mixer.update(dt * anim.speed);
    }

    // Spin objective crystals
    for (const c of this.spinningCrystals) {
      c.rotation.y += dt * 1.4;
      c.position.y = 1.45 + Math.sin(this.clock.elapsedTime * 2.2) * 0.12;
    }

    if (this.store.isPlaytesting) {
      this.updatePlaytestWalkthrough(dt);
    } else {
      this.orbit.update();
    }

    this.composer.render();
  }
}
