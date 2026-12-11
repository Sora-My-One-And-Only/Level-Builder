# LevelDresser Studio — AI & User Guide

**LevelDresser Studio** (`level-dresser/`) is a standalone Three.js Set-Dressing & Art Pass Workbench that imports greybox levels created by **LevelBuilder** (`.level.json`) and populates/skins them with official resources from `https://threejs.org/examples/`.

- **Web Workbench Port**: `http://localhost:5174`
- **AI Bridge & WebSocket Server Port**: `http://127.0.0.1:4400`
- **Active Dressed Document**: `level-dresser/dressed-levels/current.dressed.json`
- **Default LevelBuilder Greybox Source**: `../levels/current.level.json`

## 1. Quick Start
```bash
cd level-dresser
npm start
```

## 2. AI CLI Commands (`npm run ai -- ...` inside `level-dresser/`)
```bash
# Inspect current dressed level status, block materials, POI models, and props
npm run ai -- status

# List all available official Three.js materials, GLTF models, prefabs, and sky presets
npm run ai -- catalog

# Import latest greybox from ../levels/current.level.json and auto-dress with a theme
npm run ai -- sync-levelbuilder --theme courtyard_classic

# Switch AI auto-dressing theme (courtyard_classic | cyberpunk_neon | ancient_ruins | industrial_warehouse | threejs_showcase)
npm run ai -- auto-dress --theme cyberpunk_neon

# Skin a specific greybox block or set global BlockRole material
npm run ai -- skin-block --id flr_main_courtyard --material mat_checker_marble --uv-scale 1.0
npm run ai -- set-role-material --role wall --material mat_brick_wall

# Place or scatter Three.js 3D models & props
npm run ai -- place-prop --asset gltf_soldier --name "北台狙击手" --pos 4,3,-9.5 --rot 0,180,0 --anim Idle
npm run ai -- scatter-props --block flr_main_courtyard --asset prop_wooden_crate --count 6
npm run ai -- perimeter-props --block flr_main_courtyard --asset prop_roman_pillar --spacing 7

# Bind a POI to an official Three.js GLTF character/model
npm run ai -- bind-poi --poi poi_spawn_player --asset gltf_soldier --anim Run
```
