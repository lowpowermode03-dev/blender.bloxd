# Development roadmap

## Implemented

- WebGL 2 scene editor with Bloxd rigs, skins, blocks and held models
- Character posing, motion presets, animation actions and per-channel Bézier curves
- Parenting, copy-location, copy-rotation and track-to constraints
- Block shapes, material tint and transparency, point lights, sun controls, fog and filmic tone mapping
- Camera cuts, audio tracks, PNG and WebM export, offline PNG sequences in ZIP
- Avro Bloxd schematic import and decoded replay JSON import
- Static glTF 2.0 interchange, GLSL viewport shaders and WGSL WebGPU shader preview
- Version 9 replay decoding, editable player tracks and optional initial terrain
- WGSL scene rendering with textured meshes and lighting
- Local tab collaboration and manual WebRTC remote sessions
- Vercel static deployment

## Further work

- Validate version 9 replay decoding against real replay fixtures and support later block changes
- Broader block-name coverage and block metadata for schematics
- Animated glTF, multiple imported materials, GLB and external buffer support
- WebGPU shadow maps, automatic session signaling and optional TURN relay support
- More advanced lighting, transparency sorting and constraints
- Larger world batching, audio waveform display and higher-resolution rendering

Compatibility work should be tested with documented formats and user-provided files.
