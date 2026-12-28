# blender.bloxd

A browser-based voxel animation studio with an independently written WebGL renderer and scene editor. It uses a packed visual asset library for Bloxd-style character rigs, creatures, held models, skins and block textures.

## Start

Install Node.js 20 or newer, then run

```sh
npm start
```

Open **http://127.0.0.1:8080**. No dependency installation or build step is needed. Set the `PORT` environment variable to change the port. A WebGL 2 capable browser is required.

For static hosting, publish the repository root. Serve the files over HTTP or HTTPS. Opening `index.html` directly as a file will prevent module and asset loading.

## Using the studio

- Select a card in the asset library to add an actor, creature, block or held model.
- Right-drag to orbit, middle-drag to pan, and scroll to zoom.
- Select an object in the viewport or outliner. Use the move, rotate and scale tools to drag its axis handles.
- Use the inspector to edit transforms, character appearance and joint rotations.
- Insert a keyframe at the current frame, or apply a motion preset. Scrub the timeline and drag diamond keys to retime them.
- The block tool places the last chosen block material. Edit its location in the inspector to stack blocks.
- Save and open projects using the Project menu. Local recovery is stored in the browser.
- Export the current frame as PNG or record the timeline as WebM when supported.

The help button opens keyboard shortcuts. Character skin import accepts a transparent 64 × 64 PNG. Download the current character texture from the import dialog to obtain a UV template.

## Assets

The visual pack contains 2,079 PNG, model and data entries, stored in approximately 28 MB of chunks. The index maps original filenames to offsets. Chunks are fetched on demand. The pack includes the rig, block and skin atlases, held models, creature models, previews, and animation data.

The editor and renderer were written independently. No reference application code is included. See [ASSET-CREDITS.md](ASSET-CREDITS.md) for attribution and rights considerations.

## Development

```sh
npm test
```

The source is split into `engine.js` for WebGL and math, `resources.js` for asset decoding and skin composition, `world.js` for scene and animation data, and `studio.js` for the editor. `tools/pack.mjs` can repack a locally supplied asset directory.

See [ROADMAP.md](ROADMAP.md) for planned features.

## Project notes

Made using ChatGPT Codex using Luna 6 medium.

I am using AI only in this project as I am lazy.
