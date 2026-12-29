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

The graph button opens per-channel curves for transforms and character joints. Select a key to reveal its Bézier handles. Tools contains saved animation actions, groups, glTF interchange, lighting, shader editing, collaboration and PNG sequence rendering. Properties provides parenting, copy-location, copy-rotation and track-to constraints, material tint and opacity, and block shapes.

GLSL compiles into the live WebGL viewport. The shader editor also offers a WGSL scene renderer and a separate fullscreen preview. Both require a compatible WebGPU adapter. Scene shaders use `vs` and `fs`, the studio's position, normal, UV and tint attributes at locations 0–3, a 272-byte scene uniform at group 0 binding 0, and a texture and sampler at group 1 bindings 0 and 1. The default scene shader includes sun and point lighting, fog and filmic tone mapping. WebGL currently supplies shadow maps. Use the WebGL renderer button to return to it.

Image sequences render frames independently into a ZIP, with a limit of 240 frames per export. glTF 2.0 export captures the current scene as a static snapshot. Import supports embedded JSON buffers, triangle meshes and the first embedded base-color texture. Local collaboration synchronizes tabs on the same browser and origin through BroadcastChannel.

Remote collaboration uses an ordered WebRTC data channel. Open Tools → Remote collaboration in both browsers. Create an invitation in one browser, share it with the other editor, answer it there, and paste the answer into the first browser. The inviting editor's project becomes the initial shared project. Subsequent edits exchange whole project snapshots up to 16 MB. Connect only to trusted editors because incoming snapshots replace the open project. Optional public STUN can help with internet connections and shares your network address with Google. Networks requiring a TURN relay cannot currently connect. Simultaneous edits use last-arriving snapshots.

## Imports

Skin import accepts a transparent 64 × 64 PNG using the character UV layout. Download the current texture from the skin dialog for a template. OBJ imports support polygon faces and UV coordinates. Image planes accept PNG, JPEG and WebP. Audio imports are limited to 3 MB per file.

Block scene JSON uses coordinates in scene units:

    {"blocks":[{"position":[0,0,0],"tile":"stone"}]}

Scene → Import Bloxd map accepts `.bloxdschem` and `.bloxdshem` filenames containing the Bloxd schematic format. Choose local placement or original world coordinates. The map becomes a movable scene object with hidden faces removed. Its Properties panel supports setting and removing blocks by coordinates relative to the map origin. Maps of up to 20,000 blocks can also be converted into individually selectable objects. Map import supports up to 1,024 chunks, 2 million mapped blocks and 300,000 visible blocks. Unsupported block types are skipped and reported.

Recording JSON creates editable player keyframes:

    {"players":[{"name":"Player","preset":"bob","frames":[{"frame":1,"position":[0,0,0],"rotation":[0,0,0],"pose":{"2":[0,20,0]}}]}]}

Scene → Import Bloxd schematic reads the Avro-encoded `.bloxdschem` chunk format. Known block names are mapped to the visual library, and unmapped types are reported and skipped. Imports are limited to 20,000 visible blocks. Scene → Import Bloxd replay reads version 9 compressed Avro records and creates editable player tracks. Set the replay tick rate in the import dialog. Initial terrain can be included up to 20,000 mapped blocks. Later block changes, cosmetics and other replay events are currently omitted. The decoder has synthetic round-trip tests and still needs validation against real replay files. Scene → Import decoded replay accepts JSON with `meta.tickRate` and `ticks[].players[]` snapshots containing `id`, `position`, and optional `yaw` and `pitch`. The separate recording importer handles the JSON format shown above.

The numeric block-name lookup is derived from the factual ID list in [replayutils](https://github.com/quentin-x/replayutils/blob/main/block-names.js). The v9 schema and entity field mapping were derived from static inspection of [replayutils](https://github.com/quentin-x/replayutils). The schematic format was researched using the public [format handler](https://github.com/hansdiewurst/converter/blob/main/src/schematic-handlers/bloxdschem.ts). No third-party editor or decoder code is executed.

## Assets and development

The visual pack contains 2,079 PNG, model and data entries in approximately 28 MB of chunks. Its index maps filenames to offsets and chunks are fetched on demand. See [ASSET-CREDITS.md](ASSET-CREDITS.md) for attribution and rights considerations.

Run tests with `npm test` or `node --test tests/*.test.mjs`. The main modules are `engine.js` for WebGL and math, `resources.js` for assets, `world.js` for scene data, `editor-tools.js` for editing operations, `workbench.js` for editor tools and `studio.js` for the interface. `tools/pack.mjs` packs a locally supplied asset directory.

Run `node build.mjs` to produce the static `dist` directory. Vercel uses `vercel.json` to build and serve that directory. The GitHub main branch is connected to the existing Vercel project.

See [ROADMAP.md](ROADMAP.md) for remaining work. The reference editor is never executed.
