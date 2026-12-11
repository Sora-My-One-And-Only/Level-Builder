import * as THREE from 'three';
import { GLTF, GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js';
import { RGBELoader } from 'three/examples/jsm/loaders/RGBELoader.js';
import * as SkeletonUtils from 'three/examples/jsm/utils/SkeletonUtils.js';
import {
  findMaterialAsset,
  findModelAsset,
  resolveThreeJSAssetUrl,
} from '../catalog/threejs-catalog';
import { BlockSkinOverride, ThreeJSMaterialAsset, ThreeJSModelAsset } from '../core/types';

export interface ActiveAnimationInstance {
  mixer: THREE.AnimationMixer;
  action?: THREE.AnimationAction;
  speed: number;
}

export class ThreeJSAssetManager {
  private texLoader = new THREE.TextureLoader();
  private gltfLoader = new GLTFLoader();
  private rgbeLoader = new RGBELoader();

  private textureCache = new Map<string, THREE.Texture>();
  private gltfCache = new Map<string, Promise<GLTF>>();
  private hdrCache = new Map<string, Promise<THREE.DataTexture>>();
  private onAssetLoadedCallback?: () => void;

  constructor(onAssetLoaded?: () => void) {
    this.texLoader.setCrossOrigin('anonymous');
    this.gltfLoader.setCrossOrigin('anonymous');
    this.rgbeLoader.setCrossOrigin('anonymous');
    this.onAssetLoadedCallback = onAssetLoaded;
  }

  /**
   * Generate procedural fallback / instant-preview texture so materials look rich immediately
   * and never render black while streaming from threejs.org/examples.
   */
  public createProceduralFallbackTexture(matAsset: ThreeJSMaterialAsset): THREE.CanvasTexture {
    const canvas = document.createElement('canvas');
    canvas.width = 256;
    canvas.height = 256;
    const ctx = canvas.getContext('2d')!;

    ctx.fillStyle = matAsset.baseColor || '#64748b';
    ctx.fillRect(0, 0, 256, 256);

    if (matAsset.id === 'mat_checker_marble') {
      for (let y = 0; y < 4; y++) {
        for (let x = 0; x < 4; x++) {
          ctx.fillStyle = (x + y) % 2 === 0 ? '#e2e8f0' : '#334155';
          ctx.fillRect(x * 64, y * 64, 64, 64);
          ctx.strokeStyle = 'rgba(148,163,184,0.35)';
          ctx.strokeRect(x * 64, y * 64, 64, 64);
        }
      }
    } else if (matAsset.id === 'mat_brick_wall') {
      ctx.fillStyle = '#7c2d12';
      ctx.fillRect(0, 0, 256, 256);
      const rows = 8;
      const cols = 4;
      const bh = 256 / rows;
      const bw = 256 / cols;
      for (let r = 0; r < rows; r++) {
        const offset = (r % 2) * (bw / 2);
        for (let c = -1; c <= cols; c++) {
          ctx.fillStyle = (r + c) % 2 === 0 ? '#b45309' : '#9a3412';
          ctx.fillRect(c * bw + offset + 2, r * bh + 2, bw - 4, bh - 4);
        }
      }
    } else if (matAsset.id === 'mat_hardwood_floor') {
      const planks = 6;
      const ph = 256 / planks;
      for (let i = 0; i < planks; i++) {
        ctx.fillStyle = i % 2 === 0 ? '#92400e' : '#78350f';
        ctx.fillRect(0, i * ph, 256, ph - 2);
        ctx.fillStyle = '#451a03';
        ctx.fillRect(0, (i + 1) * ph - 2, 256, 2);
      }
    } else if (matAsset.id === 'mat_crate_wood') {
      ctx.fillStyle = '#b45309';
      ctx.fillRect(0, 0, 256, 256);
      ctx.strokeStyle = '#78350f';
      ctx.lineWidth = 18;
      ctx.strokeRect(9, 9, 238, 238);
      ctx.beginPath();
      ctx.moveTo(12, 12);
      ctx.lineTo(244, 244);
      ctx.moveTo(244, 12);
      ctx.lineTo(12, 244);
      ctx.stroke();
    } else if (matAsset.id === 'mat_neon_cyber_grid') {
      ctx.fillStyle = '#090d16';
      ctx.fillRect(0, 0, 256, 256);
      ctx.strokeStyle = '#06b6d4';
      ctx.lineWidth = 3;
      for (let i = 0; i <= 256; i += 64) {
        ctx.beginPath();
        ctx.moveTo(i, 0);
        ctx.lineTo(i, 256);
        ctx.moveTo(0, i);
        ctx.lineTo(256, i);
        ctx.stroke();
      }
      ctx.strokeStyle = '#ec4899';
      ctx.lineWidth = 1.5;
      ctx.strokeRect(32, 32, 192, 192);
    } else if (matAsset.id === 'mat_holo_forcefield') {
      ctx.fillStyle = 'rgba(14, 165, 233, 0.25)';
      ctx.fillRect(0, 0, 256, 256);
      ctx.strokeStyle = '#38bdf8';
      ctx.lineWidth = 2;
      for (let y = 0; y < 256; y += 32) {
        ctx.beginPath();
        ctx.moveTo(0, y);
        ctx.lineTo(256, y);
        ctx.stroke();
      }
    } else {
      // Subtle noise grain for rock/grass/metal
      for (let i = 0; i < 600; i++) {
        ctx.fillStyle = i % 2 === 0 ? 'rgba(255,255,255,0.06)' : 'rgba(0,0,0,0.08)';
        ctx.fillRect((i * 73) % 256, (i * 139) % 256, 8, 8);
      }
    }

    const tex = new THREE.CanvasTexture(canvas);
    tex.wrapS = THREE.RepeatWrapping;
    tex.wrapT = THREE.RepeatWrapping;
    tex.colorSpace = THREE.SRGBColorSpace;
    tex.needsUpdate = true;
    return tex;
  }

  public getOrLoadTexture(url: string, isSRGB = true, repeatScale = 1): THREE.Texture {
    const cacheKey = `${url}|${repeatScale}`;
    const existing = this.textureCache.get(cacheKey);
    if (existing) return existing;

    const tex = this.texLoader.load(
      url,
      (loaded) => {
        loaded.wrapS = THREE.RepeatWrapping;
        loaded.wrapT = THREE.RepeatWrapping;
        loaded.repeat.set(repeatScale, repeatScale);
        if (isSRGB) loaded.colorSpace = THREE.SRGBColorSpace;
        loaded.needsUpdate = true;
        if (this.onAssetLoadedCallback) this.onAssetLoadedCallback();
      },
      undefined,
      () => {
        // Keep fallback quietly if offline
      }
    );
    tex.wrapS = THREE.RepeatWrapping;
    tex.wrapT = THREE.RepeatWrapping;
    tex.repeat.set(repeatScale, repeatScale);
    if (isSRGB) tex.colorSpace = THREE.SRGBColorSpace;
    this.textureCache.set(cacheKey, tex);
    return tex;
  }

  public buildBlockMaterial(
    materialId: string,
    override?: BlockSkinOverride
  ): THREE.MeshStandardMaterial {
    const asset = findMaterialAsset(materialId);
    const uvScale = override?.uvScale ?? asset.defaultUvScale ?? 1.0;

    const fallbackTex = this.createProceduralFallbackTexture(asset);
    fallbackTex.repeat.set(uvScale, uvScale);

    const mapTex = asset.diffuseUrl
      ? this.getOrLoadTexture(asset.diffuseUrl, true, uvScale)
      : fallbackTex;

    const mat = new THREE.MeshStandardMaterial({
      color: new THREE.Color(override?.tintColor || (asset.diffuseUrl ? '#ffffff' : asset.baseColor)),
      map: mapTex,
      roughness: Math.max(0.04, Math.min(1, asset.roughness + (override?.roughnessOffset || 0))),
      metalness: Math.max(0, Math.min(1, asset.metalness + (override?.metalnessOffset || 0))),
      transparent: Boolean(asset.isHoloShader),
      opacity: asset.isHoloShader ? 0.55 : 1.0,
    });

    if (asset.normalUrl) {
      mat.normalMap = this.getOrLoadTexture(asset.normalUrl, false, uvScale);
      mat.normalScale = new THREE.Vector2(0.85, 0.85);
    }
    if (asset.bumpUrl) {
      mat.bumpMap = this.getOrLoadTexture(asset.bumpUrl, false, uvScale);
      mat.bumpScale = 0.04;
    }
    if (asset.roughnessUrl) {
      mat.roughnessMap = this.getOrLoadTexture(asset.roughnessUrl, false, uvScale);
    }

    const emColor = override?.emissiveColor || asset.emissive;
    if (emColor) {
      mat.emissive = new THREE.Color(emColor);
      mat.emissiveIntensity = override?.emissiveIntensity ?? asset.emissiveIntensity ?? 0.5;
      if (asset.id === 'mat_neon_cyber_grid' || asset.id === 'mat_lava_hazard') {
        mat.emissiveMap = mapTex;
      }
    }

    return mat;
  }

  public loadHDRTexture(url: string): Promise<THREE.DataTexture> {
    if (!this.hdrCache.has(url)) {
      const p = new Promise<THREE.DataTexture>((resolve, reject) => {
        this.rgbeLoader.load(
          url,
          (tex) => {
            tex.mapping = THREE.EquirectangularReflectionMapping;
            resolve(tex);
          },
          undefined,
          (err) => reject(err)
        );
      });
      this.hdrCache.set(url, p);
    }
    return this.hdrCache.get(url)!;
  }

  private loadGLTF(url: string): Promise<GLTF> {
    if (!this.gltfCache.has(url)) {
      const p = new Promise<GLTF>((resolve, reject) => {
        this.gltfLoader.load(
          url,
          (gltf) => resolve(gltf),
          undefined,
          (err) => reject(err)
        );
      });
      this.gltfCache.set(url, p);
    }
    return this.gltfCache.get(url)!;
  }

  /**
   * Build either an official Three.js GLTF model instance (with animations + normalized height)
   * or a Three.js textured kitbash prefab.
   */
  public createModelInstance(
    assetId: string,
    options: {
      animationClip?: string;
      animationSpeed?: number;
      tintColor?: string;
      lightColor?: string;
      lightIntensity?: number;
      lightDistance?: number;
      onAnimationReady?: (anim: ActiveAnimationInstance) => void;
    } = {}
  ): THREE.Group {
    const asset = findModelAsset(assetId);
    const root = new THREE.Group();
    root.userData = { assetId: asset.id };

    // Optional PointLight if the prop or asset emits light
    const lightIntensity = options.lightIntensity ?? asset.emitsLight?.intensity ?? 0;
    if (lightIntensity > 0) {
      const lCol = new THREE.Color(options.lightColor || asset.emitsLight?.color || '#fde047');
      const lDist = options.lightDistance ?? asset.emitsLight?.distance ?? 12;
      const ptLight = new THREE.PointLight(lCol, lightIntensity, lDist, 1.5);
      ptLight.position.set(0, asset.emitsLight?.offsetY ?? 2.0, 0);
      ptLight.castShadow = false; // keep frame rate blazing fast with many lights
      root.add(ptLight);
    }

    if (asset.kind === 'kitbash_prefab') {
      const prefab = this.buildKitbashPrefab(asset, options.tintColor);
      root.add(prefab);
      return root;
    }

    // Official GLTF Model: Add immediate placeholder while loading, then swap in real GLTF
    const placeholder = this.createGLTFPlaceholder(asset);
    root.add(placeholder);

    if (asset.gltfUrl) {
      this.loadGLTF(asset.gltfUrl)
        .then((gltf) => {
          root.remove(placeholder);
          const cloned = SkeletonUtils.clone(gltf.scene) as THREE.Group;

          cloned.traverse((child) => {
            const mesh = child as THREE.Mesh;
            if (mesh.isMesh) {
              mesh.castShadow = true;
              mesh.receiveShadow = true;
              if (options.tintColor && mesh.material) {
                const mat = (mesh.material as THREE.MeshStandardMaterial).clone();
                if (mat.color) mat.color.multiply(new THREE.Color(options.tintColor));
                mesh.material = mat;
              }
            }
          });

          // Use calibrated nativeScale on a dedicated wrapper group so skeletal animations never distort scale
          const normGroup = new THREE.Group();
          const scaleFactor = asset.nativeScale ?? 1.0;
          normGroup.scale.setScalar(scaleFactor);
          normGroup.position.y = asset.groundOffsetY ?? 0;
          normGroup.add(cloned);

          // Add an architectural pedestal for statue/landmark assets (DamagedHelmet, LeePerrySmith)
          if (asset.category === 'statue_landmark') {
            const pedMat = new THREE.MeshStandardMaterial({
              color: '#334155',
              roughness: 0.45,
              metalness: 0.35,
            });
            const ped = new THREE.Mesh(new THREE.CylinderGeometry(0.62, 0.78, 0.48, 20), pedMat);
            ped.position.y = 0.24;
            ped.castShadow = true;
            ped.receiveShadow = true;
            root.add(ped);
          }

          root.add(normGroup);

          // Setup AnimationMixer if GLTF contains animation clips
          if (gltf.animations && gltf.animations.length > 0 && options.onAnimationReady) {
            const mixer = new THREE.AnimationMixer(cloned);
            const clipName = options.animationClip || asset.defaultAnimation;
            const clip =
              (clipName ? THREE.AnimationClip.findByName(gltf.animations, clipName) : null) ||
              gltf.animations[0];
            if (clip) {
              const action = mixer.clipAction(clip);
              action.play();
              options.onAnimationReady({
                mixer,
                action,
                speed: options.animationSpeed ?? 1.0,
              });
            }
          }

          if (this.onAssetLoadedCallback) this.onAssetLoadedCallback();
        })
        .catch(() => {
          // Keep stylized placeholder if network is unreachable
        });
    }

    return root;
  }

  private createGLTFPlaceholder(asset: ThreeJSModelAsset): THREE.Group {
    const g = new THREE.Group();
    const h = asset.targetHeightMeters || 1.8;
    const mat = new THREE.MeshStandardMaterial({
      color: asset.category === 'character' ? '#38bdf8' : '#a855f7',
      roughness: 0.35,
      metalness: 0.3,
    });
    const body = new THREE.Mesh(new THREE.CapsuleGeometry(0.28, Math.max(0.3, h - 0.6), 8, 16), mat);
    body.position.y = h / 2;
    body.castShadow = true;
    g.add(body);
    return g;
  }

  private buildKitbashPrefab(asset: ThreeJSModelAsset, tintColor?: string): THREE.Group {
    const g = new THREE.Group();
    const type = asset.prefabType;

    if (type === 'wooden_crate') {
      const crateTex = this.getOrLoadTexture(resolveThreeJSAssetUrl('textures/crate.gif'), true, 1);
      const mat = new THREE.MeshStandardMaterial({
        color: tintColor || '#ffffff',
        map: crateTex,
        roughness: 0.72,
      });
      const box = new THREE.Mesh(new THREE.BoxGeometry(1.05, 1.05, 1.05), mat);
      box.position.y = 0.525;
      box.castShadow = true;
      box.receiveShadow = true;
      g.add(box);
      return g;
    }

    if (type === 'sandbag_barricade') {
      const bagMat = new THREE.MeshStandardMaterial({
        color: tintColor || '#a8a29e',
        roughness: 0.92,
        metalness: 0.02,
      });
      for (let row = 0; row < 3; row++) {
        const count = row === 2 ? 3 : 4;
        for (let i = 0; i < count; i++) {
          const bag = new THREE.Mesh(new THREE.CapsuleGeometry(0.16, 0.42, 6, 10), bagMat);
          bag.rotation.z = Math.PI / 2;
          bag.rotation.y = ((row + i) % 2 === 0 ? 1 : -1) * 0.06;
          bag.scale.set(1, 1, 0.72);
          const x = (i - (count - 1) / 2) * 0.62;
          const y = 0.16 + row * 0.25;
          bag.position.set(x, y, 0);
          bag.castShadow = true;
          bag.receiveShadow = true;
          g.add(bag);
        }
      }
      return g;
    }

    if (type === 'explosive_barrel') {
      const bodyMat = new THREE.MeshStandardMaterial({
        color: tintColor || '#dc2626',
        roughness: 0.38,
        metalness: 0.45,
      });
      const rimMat = new THREE.MeshStandardMaterial({
        color: '#1e293b',
        roughness: 0.3,
        metalness: 0.8,
      });
      const warnMat = new THREE.MeshStandardMaterial({
        color: '#facc15',
        emissive: '#f59e0b',
        emissiveIntensity: 0.25,
        roughness: 0.4,
      });
      const cyl = new THREE.Mesh(new THREE.CylinderGeometry(0.36, 0.36, 1.12, 20), bodyMat);
      cyl.position.y = 0.56;
      cyl.castShadow = true;
      cyl.receiveShadow = true;
      g.add(cyl);

      for (const ry of [0.06, 0.56, 1.06]) {
        const ring = new THREE.Mesh(new THREE.CylinderGeometry(0.38, 0.38, 0.06, 20), rimMat);
        ring.position.y = ry;
        g.add(ring);
      }
      const band = new THREE.Mesh(new THREE.CylinderGeometry(0.37, 0.37, 0.18, 20), warnMat);
      band.position.y = 0.78;
      g.add(band);
      return g;
    }

    if (type === 'roman_pillar') {
      const rockTex = this.getOrLoadTexture(
        resolveThreeJSAssetUrl('textures/terrain/backgrounddetailed6.jpg'),
        true,
        2
      );
      const stoneMat = new THREE.MeshStandardMaterial({
        color: tintColor || '#e2e8f0',
        map: rockTex,
        roughness: 0.78,
        metalness: 0.05,
      });
      const base = new THREE.Mesh(new THREE.BoxGeometry(0.95, 0.32, 0.95), stoneMat);
      base.position.y = 0.16;
      base.castShadow = true;
      base.receiveShadow = true;
      g.add(base);

      const shaft = new THREE.Mesh(new THREE.CylinderGeometry(0.32, 0.36, 2.56, 16), stoneMat);
      shaft.position.y = 1.6;
      shaft.castShadow = true;
      shaft.receiveShadow = true;
      g.add(shaft);

      const cap = new THREE.Mesh(new THREE.BoxGeometry(1.0, 0.32, 1.0), stoneMat);
      cap.position.y = 3.04;
      cap.castShadow = true;
      cap.receiveShadow = true;
      g.add(cap);
      return g;
    }

    if (type === 'pine_tree') {
      const trunkMat = new THREE.MeshStandardMaterial({ color: '#5c4033', roughness: 0.9 });
      const leafMat = new THREE.MeshStandardMaterial({
        color: tintColor || '#15803d',
        roughness: 0.82,
      });
      const trunk = new THREE.Mesh(new THREE.CylinderGeometry(0.16, 0.24, 1.2, 10), trunkMat);
      trunk.position.y = 0.6;
      trunk.castShadow = true;
      g.add(trunk);

      const tiers: Array<[number, number, number]> = [
        [1.15, 1.4, 1.5],
        [0.92, 1.25, 2.25],
        [0.68, 1.1, 2.95],
        [0.42, 0.85, 3.5],
      ];
      for (const [r, h, y] of tiers) {
        const cone = new THREE.Mesh(new THREE.ConeGeometry(r, h, 9), leafMat);
        cone.position.y = y;
        cone.castShadow = true;
        cone.receiveShadow = true;
        g.add(cone);
      }
      return g;
    }

    if (type === 'bush_cluster') {
      const leafMat = new THREE.MeshStandardMaterial({
        color: tintColor || '#22c55e',
        roughness: 0.85,
      });
      const blobs: Array<[number, number, number, number]> = [
        [0, 0.42, 0, 0.48],
        [-0.38, 0.32, 0.18, 0.36],
        [0.36, 0.34, -0.15, 0.38],
        [0.12, 0.28, 0.35, 0.32],
      ];
      for (const [x, y, z, r] of blobs) {
        const sp = new THREE.Mesh(new THREE.DodecahedronGeometry(r, 1), leafMat);
        sp.position.set(x, y, z);
        sp.castShadow = true;
        sp.receiveShadow = true;
        g.add(sp);
      }
      return g;
    }

    if (type === 'street_lamp') {
      const ironMat = new THREE.MeshStandardMaterial({
        color: '#1e293b',
        roughness: 0.35,
        metalness: 0.78,
      });
      const bulbMat = new THREE.MeshStandardMaterial({
        color: '#fef08a',
        emissive: new THREE.Color(tintColor || '#fde047'),
        emissiveIntensity: 2.5,
      });
      const base = new THREE.Mesh(new THREE.CylinderGeometry(0.18, 0.28, 0.4, 12), ironMat);
      base.position.y = 0.2;
      g.add(base);

      const pole = new THREE.Mesh(new THREE.CylinderGeometry(0.06, 0.08, 3.0, 12), ironMat);
      pole.position.y = 1.7;
      pole.castShadow = true;
      g.add(pole);

      const hood = new THREE.Mesh(new THREE.ConeGeometry(0.32, 0.22, 8), ironMat);
      hood.position.y = 3.32;
      g.add(hood);

      const bulb = new THREE.Mesh(new THREE.SphereGeometry(0.16, 12, 12), bulbMat);
      bulb.position.y = 3.14;
      g.add(bulb);
      return g;
    }

    if (type === 'wall_torch') {
      const standMat = new THREE.MeshStandardMaterial({
        color: '#334155',
        roughness: 0.5,
        metalness: 0.6,
      });
      const flameMat = new THREE.MeshStandardMaterial({
        color: '#fb923c',
        emissive: new THREE.Color('#f97316'),
        emissiveIntensity: 3.0,
      });
      const pillar = new THREE.Mesh(new THREE.CylinderGeometry(0.12, 0.2, 1.45, 10), standMat);
      pillar.position.y = 0.725;
      pillar.castShadow = true;
      g.add(pillar);

      const bowl = new THREE.Mesh(new THREE.CylinderGeometry(0.28, 0.14, 0.22, 12), standMat);
      bowl.position.y = 1.5;
      g.add(bowl);

      const flame = new THREE.Mesh(new THREE.ConeGeometry(0.2, 0.48, 8), flameMat);
      flame.position.y = 1.78;
      g.add(flame);
      return g;
    }

    if (type === 'scifi_turret') {
      const metalMat = new THREE.MeshStandardMaterial({
        color: tintColor || '#475569',
        roughness: 0.3,
        metalness: 0.8,
      });
      const laserMat = new THREE.MeshStandardMaterial({
        color: '#ef4444',
        emissive: '#ef4444',
        emissiveIntensity: 2.2,
      });
      const tripod = new THREE.Mesh(new THREE.ConeGeometry(0.55, 0.75, 6), metalMat);
      tripod.position.y = 0.375;
      tripod.castShadow = true;
      g.add(tripod);

      const head = new THREE.Mesh(new THREE.BoxGeometry(0.58, 0.42, 0.68), metalMat);
      head.position.y = 0.95;
      head.castShadow = true;
      g.add(head);

      for (const ox of [-0.16, 0.16]) {
        const barrel = new THREE.Mesh(new THREE.CylinderGeometry(0.05, 0.05, 0.75, 10), metalMat);
        barrel.rotation.x = Math.PI / 2;
        barrel.position.set(ox, 0.95, -0.55);
        g.add(barrel);
      }

      const eye = new THREE.Mesh(new THREE.SphereGeometry(0.09, 10, 10), laserMat);
      eye.position.set(0, 1.06, -0.35);
      g.add(eye);
      return g;
    }

    if (type === 'loot_chest') {
      const boxMat = new THREE.MeshStandardMaterial({
        color: tintColor || '#1e3a8a',
        roughness: 0.35,
        metalness: 0.6,
      });
      const goldMat = new THREE.MeshStandardMaterial({
        color: '#facc15',
        emissive: '#eab308',
        emissiveIntensity: 0.6,
        roughness: 0.25,
        metalness: 0.85,
      });
      const chest = new THREE.Mesh(new THREE.BoxGeometry(0.95, 0.58, 0.62), boxMat);
      chest.position.y = 0.29;
      chest.castShadow = true;
      g.add(chest);

      const trim = new THREE.Mesh(new THREE.BoxGeometry(0.98, 0.1, 0.65), goldMat);
      trim.position.y = 0.52;
      g.add(trim);
      return g;
    }

    if (type === 'locked_gate') {
      const frameMat = new THREE.MeshStandardMaterial({
        color: '#334155',
        roughness: 0.35,
        metalness: 0.8,
      });
      const beamMat = new THREE.MeshStandardMaterial({
        color: '#f43f5e',
        emissive: '#e11d48',
        emissiveIntensity: 2.4,
      });
      for (const ox of [-1.2, 1.2]) {
        const post = new THREE.Mesh(new THREE.BoxGeometry(0.28, 2.7, 0.28), frameMat);
        post.position.set(ox, 1.35, 0);
        post.castShadow = true;
        g.add(post);
      }
      for (const y of [0.6, 1.2, 1.8, 2.4]) {
        const bar = new THREE.Mesh(new THREE.CylinderGeometry(0.04, 0.04, 2.3, 8), beamMat);
        bar.rotation.z = Math.PI / 2;
        bar.position.y = y;
        g.add(bar);
      }
      return g;
    }

    // Default: objective_beacon
    const crystalMat = new THREE.MeshStandardMaterial({
      color: '#38bdf8',
      emissive: new THREE.Color(tintColor || '#0ea5e9'),
      emissiveIntensity: 2.2,
      roughness: 0.15,
      metalness: 0.5,
    });
    const base = new THREE.Mesh(
      new THREE.CylinderGeometry(0.55, 0.7, 0.24, 16),
      new THREE.MeshStandardMaterial({ color: '#1e293b', roughness: 0.3, metalness: 0.8 })
    );
    base.position.y = 0.12;
    g.add(base);

    const crystal = new THREE.Mesh(new THREE.OctahedronGeometry(0.45, 0), crystalMat);
    crystal.position.y = 1.45;
    crystal.userData = { spinCrystal: true };
    g.add(crystal);

    const beamMat = new THREE.MeshBasicMaterial({
      color: tintColor || '#38bdf8',
      transparent: true,
      opacity: 0.22,
      side: THREE.DoubleSide,
      depthWrite: false,
    });
    const beam = new THREE.Mesh(new THREE.CylinderGeometry(0.18, 0.45, 4.2, 16, 1, true), beamMat);
    beam.position.y = 2.1;
    g.add(beam);

    return g;
  }
}
