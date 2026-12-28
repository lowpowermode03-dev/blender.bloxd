# Development roadmap

## Implemented

- WebGL 2 scene editor with Bloxd rigs, skins, blocks and held models
- Character posing, motion presets, animation actions and per-channel Bézier curves
- Parenting, copy-location, copy-rotation and track-to constraints
- Block shapes, material tint and transparency, point lights, sun controls, fog and filmic tone mapping
- Camera cuts, audio tracks, PNG and WebM export, offline PNG sequences in ZIP
- Avro Bloxd schematic import and decoded replay JSON import
- Static glTF 2.0 interchange, GLSL viewport shaders and WGSL WebGPU shader preview
- Local collaboration between browser tabs and Vercel static deployment

## Further work

- Version-specific raw `.bloxdreplay` decoding validated against real replay fixtures
- Broader block-name coverage and block metadata for schematics
- Animated glTF, multiple imported materials, GLB and external buffer support
- WGSL rendering of the full scene and a shared remote collaboration service
- More advanced lighting, transparency sorting and constraints
- Larger world batching, audio waveform display and higher-resolution rendering

Compatibility work should be tested with documented formats and user-provided files.
