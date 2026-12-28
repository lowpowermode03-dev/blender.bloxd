# blender.bloxd

A from-scratch browser voxel animation studio. Build scenes, pose block characters, animate with keyframes, and export your work directly in the browser.

## Run locally

Serve this directory with any static HTTP server. For example, `npx serve .` or `python -m http.server 8080`, then open the local address. WebGL 2 is required. No account or build step is needed.

## Studio guide

- Orbit with right-drag, pan with middle-drag, and zoom with the wheel. Select objects with a click.
- Use the toolbar for move, rotate, scale, and block placement. Drag the colored handles or edit values in the inspector.
- Add actors, blocks, and props from the asset library. Import a custom skin as a 64 × 64 PNG using the skin template.
- Pose an actor in the inspector, insert keys, and scrub or play the timeline. Motion presets generate editable keys.
- Save and open `.bws.json` projects. The browser also saves a local recovery copy.
- Export the current frame as PNG or record the animation as WebM where supported.

## Project structure

`index.html` defines the studio shell, `styles.css` its responsive interface, `engine.js` the WebGL renderer and procedural assets, `studio.js` the editor and project state, and `tests.mjs` the pure math and animation checks.

## Credits and scope

The editor, renderer, geometry, and included pixel art are independently authored. This is an unofficial voxel studio. No game files or reference-studio code are bundled. Users should only import assets they have permission to use. The included skin layout is documented in the studio’s skin importer.

## Roadmap

See [ROADMAP.md](ROADMAP.md) for planned extensions and compatibility research.
Made using ChatGPT Codex using Luna 6 medium.
I am using AI only in this project as I am lazy.
