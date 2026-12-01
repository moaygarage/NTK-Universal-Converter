# NTK Universal Converter — Antigravity Integration Handoff Guide

This repository contains the portable **Phase 1 Web UI & Canonical AST Core** (`schemaVersion: "2.0.0"`) ready for direct integration into **Antigravity** native workspaces:

- **Desktop (Windows & Linux):** Rust (`ntk-core` / `ntk-ingest`) + **Tauri v2** hosting the built `dist/` WebView bundle.
- **Mobile (Android):** Rust (`ntk-core`) exposed via **Kotlin / UniFFI** to a WebView (or native Jetpack Compose shell consuming the identical `schemaVersion: "2.0.0"` AST JSON).

---

## 1. Repository Layout

```text
.
├── index.html                  # Portable Vite HTML entry point
├── vite.config.ts              # Uses `base: './'` for Tauri v2 & Android WebView asset loading
├── package.json                # Standard React 19 + TypeScript + Tailwind CSS v4 scripts
├── specs/
│   ├── ntk_core_spec.rs        # 1:1 Rust serde structs, enums & NtkBackendExecutor trait (v2.0.0)
│   └── golden_fixtures_v2.json # 7 canonical ConversionJobState fixtures for `cargo test`
├── src/
│   ├── App.tsx                 # Top-level state orchestrator routed via `getRuntimeAdapter()`
│   ├── core/
│   │   ├── types.ts            # Canonical TypeScript AST (`schemaVersion: "2.0.0"`)
│   │   ├── adapter.ts          # `ConversionEngineAdapter`, runtime detection & Tauri/UniFFI bridge
│   │   ├── presets.ts          # Forward preset compilation & backward Pro-edit reconciliation
│   │   ├── compiler.ts         # FFmpeg + yt-dlp CLI compiler, EWMA estimator & Rust spec emitter
│   │   ├── validator.ts        # Pre-flight compatibility checks, auto-fixes & DAG cycle guard
│   │   ├── cleanup.ts          # Delete modes, batch selection, auto-clear & cache budget engine
│   │   ├── storage.ts          # v1.0.0 -> v2.0.0 persistence migration & staged media sanitization
│   │   ├── probe.ts            # Browser-native probing, Canvas/subtitle transforms & script export
│   │   ├── fixtures.ts         # Deterministic generator for `specs/golden_fixtures_v2.json`
│   │   └── engine.test.ts      # Node `node:test` parity, bridge, cleanup & contract test suite
│   └── components/
│       ├── HeaderBar.tsx       # Mode switch, DAG toggle, Export drawer, Settings & runtime badge
│       ├── NoviceWorkspace.tsx # Plain-English goal presets, dropzone, URL ingest & simple queue
│       ├── ProWorkspace.tsx    # Granular encoder/compressor/edit/audio/sub controls & batch bar
│       ├── ProEditPanels.tsx   # Trim/crop/rotate/speed/metadata/watermark/GIF/AI panels
│       ├── AutomationPanels.tsx# Custom preset save/import/export & watch-folder rule editor
│       ├── DagOrchestratorView.tsx # Visual multi-stage pipeline graph & job dependency editor
│       ├── UrlIngestBar.tsx    # Single, batch & playlist URL downloader bar
│       ├── ExportSpecModal.tsx # Interactive AST JSON, Golden Fixtures & Rust spec drawer
│       ├── SettingsModal.tsx   # Hardware defaults, concurrency, output naming & cleanup policy
│       ├── ConfirmDialog.tsx   # History-only vs. History+File & preset reset confirmation dialog
│       └── MediaThumb.tsx      # Vector media thumbnails & brand mark
```

---

## 2. Runtime Detection & `ConversionEngineAdapter` Bridge Contract

All UI components route probing, URL inspection, conversion lifecycle, watch folders, and file cleanup through `ConversionEngineAdapter` (`src/core/adapter.ts`). No UI component hardcodes browser-only execution.

### Automatic Runtime Detection (`detectRuntimeCapabilities()`)

At startup, `resolveRuntimeAdapter()` inspects the global window object in this order:

1. **`window.__NTK_NATIVE_BRIDGE__`** (Antigravity / Android Kotlin UniFFI WebView or custom host)
2. **`window.__TAURI_INTERNALS__`** or **`window.__TAURI__.core.invoke`** (Tauri v2 Desktop Rust shell)
3. **Standalone Browser Fallback** (`browserPhase1Adapter`)

When running under Tauri v2, `createTauriV2Bridge()` automatically maps every adapter method to an `ntk_*` Tauri command via `invoke(cmd, args)`.

### Required Native IPC / UniFFI Methods

Implement the following 7 core operations (plus optional `unregisterWatchFolder` and `exportArtifact`) in Tauri v2 Rust commands (`#[tauri::command]`) or on the injected `window.__NTK_NATIVE_BRIDGE__` object for Kotlin/UniFFI:

| Adapter Method | Tauri v2 Command Name | Arguments | Expected Return Payload |
| --- | --- | --- | --- |
| `probeLocalFile` | `ntk_probe_local_file` | `{ input: { name, path?, size?, type? } }` | `MediaProbeMetadata` (ffprobe JSON fields) |
| `inspectUrl` | `ntk_inspect_url` | `{ rawInput: string }` | `{ entries: ParsedUrlEntry[], invalidLines: string[] }` (`yt-dlp --dump-single-json`) |
| `enqueueJob` | `ntk_enqueue_job` | `{ job: ConversionJobState }` | `{ accepted: boolean, jobId: string, status?: JobStatus }` |
| `cancelJob` | `ntk_cancel_job` | `{ jobId: string }` | `{ cancelled: boolean }` |
| `deleteJobMedia` | `ntk_delete_job_media` | `{ job: ConversionJobState, mode: "history-only" \| "history-and-file" }` | `{ deletedPaths: string[], freedBytes: number }` |
| `purgeTempStorage` | `ntk_purge_temp_storage` | `{ policy: CleanupPolicySpec }` | `{ purgedCount: number, freedBytes: number }` |
| `registerWatchFolder` | `ntk_register_watch_folder` | `{ rule: WatchFolderRule }` | `{ registered: boolean, ruleId: string }` |
| `unregisterWatchFolder` *(opt)* | `ntk_unregister_watch_folder` | `{ ruleId: string }` | `{ removed: boolean }` |
| `exportArtifact` *(opt)* | `ntk_export_artifact` | `{ job: ConversionJobState }` | `{ filename: string, mode: "native-binary" }` |

### Deletion Semantics (`DeleteMode`)

- **`"history-only"`**: Remove the job record from queue/history and revoke any transient WebView object URLs; never delete staged cache or output files on disk.
- **`"history-and-file"`**: Remove the job record **and** delete associated app-managed temporary chunks, staged downloads, and output files referenced in `job.stagedMedia` (`nativePath` / `storageKey`).

---

## 3. Canonical AST v2.0.0 & Rust Parity Artifacts (`specs/`)

Two committed contract files lock 1:1 serialization parity between TypeScript and Rust:

1. **`specs/ntk_core_spec.rs`**
   - Drop directly into your `ntk-core` crate (requires `serde = { version = "1", features = ["derive"] }` and `serde_json = "1"`).
   - Uses `#[serde(rename_all = "camelCase")]` on structs and exact kebab/lowercase/PascalCase enum representations matching `src/core/types.ts`.
   - Includes `BatchManifestV2`, `ConversionJobState`, `SourceSpec`, `DownloadSpec`, `MediaProbeMetadata`, `SubtitleTrackInfo`, `CompressorSpec`, `TrimCropRotateSpec` (`EditSpec`), `WatermarkSpec`, `VideoEncodingSpec`, `AudioEncodingSpec`, `AudioEnhanceSpec` (`AudioToolSpec`), `SubtitleOpsSpec` (`SubtitleToolSpec`), `ImageBatchSpec` (`ImageToolSpec`), `SmartToolSpec`, `WatchFolderRule`, `DagExecutionSpec`, `JobTelemetry`, `ValidationIssue`, `DeleteMode`, `StagedMediaRef`, `CleanupPolicySpec`, `CustomUserPreset`, `WorkbenchSettings`, and the `NtkBackendExecutor` trait.
2. **`specs/golden_fixtures_v2.json`**
   - Contains 7 deterministic `ConversionJobState` fixtures covering:
     1. `fixture-local-video-4k-hdr` — Local 4K HDR `.mov` -> 1080p MP4 with HDR->SDR tone-mapping and two-pass EBU R128 loudness.
     2. `fixture-url-playlist-stream` — URL/playlist stream ingest with download DAG node, embedded chapters/thumbnail, subtitles, and rate limit.
     3. `fixture-target-size-compress` — Smart Size Compressor targeting 25 MB with two-pass VFR HEVC.
     4. `fixture-edit-watermark-gif` — Trim (`10s..18s`), `1:1` crop, 90° rotate, speed change, text watermark, and GIF palettegen.
     5. `fixture-audio-voice-clean` — `.wav` -> MP3 320k with noise floor, vocal clarity, vocal isolation, de-esser, and two-pass `-16 LUFS`.
     6. `fixture-subtitle-ops-ass` — `.srt` -> `.ass` with external subtitle track metadata.
     7. `fixture-dag-dependent-mobile` — Upstream DAG dependency on `fixture-local-video-4k-hdr`, scene-detect chunking, and a custom filter node.

### Example Rust Deserialization Test (`cargo test`)

```rust
#[test]
fn golden_fixtures_v2_deserialize_cleanly() {
    let raw = include_str!("../../specs/golden_fixtures_v2.json");
    let manifest = ntk_core_spec::load_batch_manifest(raw)
        .expect("golden_fixtures_v2.json must match ntk_core_spec.rs 1:1");
    assert_eq!(manifest.schema_version, "2.0.0");
    assert_eq!(manifest.jobs.len(), 7);
}
```

---

## 4. Verification & Build Commands

Run all three commands before and after modifying shared AST or UI code to guarantee parity:

```bash
# 1. Strict TypeScript check (zero errors)
npx tsc --noEmit

# 2. Portable production bundle (emits relative ./assets/* paths in dist/)
npm run build

# 3. Full AST, CLI compiler, validator, cleanup, adapter bridge & specs parity tests
npx tsx --test src/core/engine.test.ts
```

### Tauri v2 `tauri.conf.json` Snippet

Point Tauri v2 directly at this repository's `dist/` output:

```json
{
  "build": {
    "beforeDevCommand": "npm run dev",
    "devUrl": "http://localhost:3000",
    "beforeBuildCommand": "npm run build",
    "frontendDist": "../dist"
  }
}
```
