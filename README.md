# NTK Universal Converter

**NTK Universal Converter** is a React 19 + TypeScript + Tailwind CSS v4 media conversion, compression, and URL-download workbench architected around a canonical JSON AST (`schemaVersion: "2.0.0"`).

It serves both as a standalone Phase 1 web workbench and as the portable frontend UI layer for **Phase 2 Antigravity** native builds across **Windows / Linux (Rust + Tauri v2)** and **Android (Kotlin + UniFFI)**.

## Key Capabilities

- **Novice-First & Pro-Deep Sync:** Plain-English goal presets compile losslessly into granular Pro settings (`basePresetId`, `presetStatus`, `customizedBranches`) with one-click reset.
- **Unified Local File & URL Stream Queue:** Drag-and-drop video, audio, image, subtitle, and document files alongside single/batch/playlist media URLs in one queue.
- **Decoupled Runtime Bridge (`ConversionEngineAdapter`):** Automatically uses standalone browser execution (real HTML5 Canvas image conversion, SRT/VTT/ASS/text transforms, OPFS/memory cleanup, and `.ntk.sh` script export) or switches seamlessly to a Tauri v2 (`__TAURI_INTERNALS__`) or Kotlin/UniFFI (`__NTK_NATIVE_BRIDGE__`) native backend.
- **Queue, Batch & Cleanup Engine:** History-only vs. history + file deletion with sandbox scope notices, multi-select status buckets, duplicate/retry/cancel/bulk actions, and configurable auto-clear & cache budget policies.
- **1:1 Rust Contract & Golden Fixtures:** Static `specs/ntk_core_spec.rs` and `specs/golden_fixtures_v2.json` artifacts verified directly by automated tests.

## Quick Start

```bash
npm install
npm run dev          # Starts Vite dev server on http://localhost:3000
npx tsc --noEmit     # Type-check strict TypeScript
npm run build        # Build portable dist/ bundle (base: './')
npx tsx --test src/core/engine.test.ts
```

## Antigravity Handoff

See [`HANDOFF_ANTIGRAVITY.md`](./HANDOFF_ANTIGRAVITY.md) for the complete Rust + Tauri v2 and Kotlin/UniFFI integration contract, IPC method signatures, and golden fixture verification guide.
