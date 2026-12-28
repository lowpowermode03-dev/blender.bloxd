# blender.bloxd

A browser-based voxel animation workbench with a WebGL 2 renderer, Bloxd visual assets, character posing, scene editing and animation export. The editor and renderer are independently implemented.

## Run locally

Install Node.js 20 or newer and run:

    npm start

Open http://127.0.0.1:8080. Set the PORT environment variable to use another port. Static hosting can serve the repository root over HTTP or HTTPS. A WebGL 2 capable browser is required.

## Scene editing

- Browse and search character presets, creature rigs, blocks and held models. Add objects from their library cards.
- Right-drag to orbit, middle-drag to pan and scroll to zoom. Frame the selection with F.
- Select objects individually, or Shift-click and Shift-drag in the viewport to extend the selection. A selects all, Alt+A deselects and Ctrl+I inverts selection.
- G, R and S start a move, rotation or scale operation. Press X, Y or Z to constrain the axis, type a value and press Enter to confirm. Escape cancels. Shift+D duplicates the selection.
- B places blocks. Left-click a surface to add a block and right-click to remove one. Choose a block in the library to change the material.
- P selects a character joint in the viewport. The properties panel also provides joint rotation, appearance slots, pose mirroring, reset and motion presets. Attach held models to either hand in their properties.
- Scene contains cameras, camera cuts, point lights, text, image planes, OBJ import and scene settings. Camera view is available with C. Scene settings control exposure, lighting quality, background, frame rate and duration.
- Import audio from Scene, then set its start frame and volume in Properties. Supported audio is included in WebM exports.
- Shift+P opens play mode. Click the viewport to capture the mouse, use WASD to move, Space to jump, F to fly and 1–9 to choose a block. Left-click places blocks and right-click removes them. Escape exits.

## Animation and export

Insert keys with I or the properties panel. Scrub the timeline, drag diamonds to retime, and Shift-click to select multiple keys. Ctrl+C and Ctrl+V copy and paste keyframes. The timeline menu also offers key navigation and deletion. Use Ctrl+wheel to zoom the timeline and Shift+wheel to pan.

Save and open project JSON from the Project menu. Local recovery uses browser storage. Export produces a clean PNG frame or a WebM animation when the browser supports MediaRecorder. If a camera exists, exports use the active camera cut or the first visible camera. Without a camera, exports use the viewport.

## Imports

Skin import accepts a transparent 64 × 64 PNG using the character UV layout. Download the current texture from the skin dialog for a template. OBJ imports support polygon faces and UV coordinates. Image planes accept PNG, JPEG and WebP. Audio imports are limited to 3 MB per file.

Block scene JSON uses coordinates in scene units:

    {"blocks":[{"position":[0,0,0],"tile":"stone"}]}

Recording JSON creates editable player keyframes:

    {"players":[{"name":"Player","preset":"bob","frames":[{"frame":1,"position":[0,0,0],"rotation":[0,0,0],"pose":{"2":[0,20,0]}}]}]}

The recording importer handles this documented JSON format. Native Bloxd replay files and arbitrary world formats require an adapter.

## Assets and development

The visual pack contains 2,079 PNG, model and data entries in approximately 28 MB of chunks. Its index maps filenames to offsets and chunks are fetched on demand. See [ASSET-CREDITS.md](ASSET-CREDITS.md) for attribution and rights considerations.

Run tests with `npm test` or `node --test tests/*.test.mjs`. The main modules are `engine.js` for WebGL and math, `resources.js` for assets, `world.js` for scene data, `editor-tools.js` for editing operations, `workbench.js` for editor tools and `studio.js` for the interface. `tools/pack.mjs` packs a locally supplied asset directory.

See [ROADMAP.md](ROADMAP.md) for remaining work. The reference editor is never executed.
