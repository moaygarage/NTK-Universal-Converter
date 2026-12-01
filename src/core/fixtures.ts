import type { ConversionJobState, CustomUserPreset, WatchFolderRule } from './types';
import {
  createJobFromProbe,
  createJobFromUrl,
  parseMediaUrls,
  updateJobWithProEdit,
} from './presets';

export interface GoldenFixturesManifestV2 {
  schemaVersion: '2.0.0';
  exportedAt: string;
  phase: 'phase-1-web';
  targetRuntime: string;
  jobCount: number;
  customPresets: CustomUserPreset[];
  watchFolderRules: WatchFolderRule[];
  jobs: ConversionJobState[];
}

const FIXED_TIMESTAMP_MS = 1764500000000;
const FIXED_ISO = '2026-11-30T12:00:00.000Z';

function stabilizeTimestamps(job: ConversionJobState): ConversionJobState {
  return {
    ...job,
    stagedMedia: (job.stagedMedia ?? []).map((ref) => ({
      ...ref,
      createdAt: FIXED_TIMESTAMP_MS,
    })),
    telemetry: {
      ...job.telemetry,
      logs: job.telemetry.logs.map((entry, idx) => ({
        ...entry,
        id: `log-${job.id}-${idx}`,
        timestamp: '00:00:00',
      })),
    },
  };
}

/**
 * Deterministically builds canonical schemaVersion 2.0.0 golden fixtures covering
 * every major pipeline branch for Antigravity Rust `serde` + `cargo test` validation.
 */
export function buildGoldenFixturesV2(): GoldenFixturesManifestV2 {
  // 1. Local 4K HDR video conversion (Best Universal Video + HDR->SDR tone-map + 2-pass loudnorm)
  const localHdrVideo = createJobFromProbe(
    'fixture-local-video-4k-hdr',
    'studio_master_4k_hdr.mov',
    {
      mediaKind: 'video',
      container: 'mov',
      fileSizeBytes: 1_450_000_000,
      durationSec: 180,
      videoCodec: 'hevc',
      audioCodec: 'pcm_s24le',
      width: 3840,
      height: 2160,
      fps: 60,
      audioChannels: 2,
      audioSampleRate: 48000,
      colorSpace: 'BT.2020nc / PQ',
      bitDepth: 10,
      isHdr: true,
      hdrFormat: 'HDR10 (SMPTE ST 2084)',
      subtitleTracks: [{ index: 0, language: 'eng', codec: 'mov_text', title: 'English CC' }],
      bitrateKbps: 64_000,
    },
    'best-universal-video',
    'studio',
    'nvenc',
    '~/NTK_Exports',
    false
  );

  // 2. URL / Playlist download + convert (yt-dlp ingest DAG stage + chapters + thumbnail + rate limit)
  const parsedUrl = parseMediaUrls(
    'https://www.youtube.com/watch?v=ntkDemo99&list=PL_NTK_HANDOFF_01'
  );
  const urlStreamJob = createJobFromUrl(
    'fixture-url-playlist-stream',
    parsedUrl.entries[0],
    'url-media-downloader',
    {
      mode: 'video-audio',
      preferredQuality: '1080p',
      remuxWhenCompatible: true,
      subtitleLangs: ['en', 'es'],
      subtitleAction: 'embed',
      embedChapters: true,
      embedThumbnail: true,
      concurrentFragments: 4,
      rateLimitKbps: 12000,
      cookiesFromBrowser: 'none',
    },
    'auto',
    '~/NTK_Exports'
  );

  // 3. Target-size Smart Compressor (25 MB two-pass VFR HEVC)
  const baseCompress = createJobFromProbe(
    'fixture-target-size-compress',
    'conference_keynote_1080p.mkv',
    {
      mediaKind: 'video',
      container: 'mkv',
      fileSizeBytes: 420_000_000,
      durationSec: 600,
      videoCodec: 'h264',
      audioCodec: 'aac',
      width: 1920,
      height: 1080,
      fps: 30,
      audioChannels: 2,
      audioSampleRate: 48000,
      colorSpace: 'BT.709',
      bitDepth: 8,
      isHdr: false,
      hdrFormat: null,
      subtitleTracks: [],
      bitrateKbps: 5600,
    },
    'smart-size-compressor',
    'mountain',
    'cpu-fallback',
    '~/NTK_Exports',
    false
  );
  const targetSizeCompress = updateJobWithProEdit(
    baseCompress,
    (d) => ({
      ...d,
      compressor: {
        ...d.compressor,
        enabled: true,
        mode: 'target-mb',
        targetSizeMb: 25,
        twoPass: true,
        vfr: true,
      },
    }),
    'cpu-fallback'
  );

  // 4. Trim, Crop, Rotate, Text Watermark & GIF palettegen
  const baseGif = createJobFromProbe(
    'fixture-edit-watermark-gif',
    'product_teaser_clip.mp4',
    {
      mediaKind: 'video',
      container: 'mp4',
      fileSizeBytes: 38_000_000,
      durationSec: 45,
      videoCodec: 'h264',
      audioCodec: 'aac',
      width: 1920,
      height: 1080,
      fps: 30,
      audioChannels: 2,
      audioSampleRate: 48000,
      colorSpace: 'BT.709',
      bitDepth: 8,
      isHdr: false,
      hdrFormat: null,
      subtitleTracks: [],
      bitrateKbps: 6750,
    },
    'gif-quick-clip',
    'ocean',
    'cpu-fallback',
    '~/NTK_Exports',
    false
  );
  const editWatermarkGif = updateJobWithProEdit(
    baseGif,
    (d) => ({
      ...d,
      edit: {
        ...d.edit,
        trimEnabled: true,
        startSec: 10,
        endSec: 18,
        cropAspect: '1:1',
        rotation: 90,
        flipHorizontal: false,
        flipVertical: false,
        playbackSpeed: 1.25,
        gifFps: 15,
        gifWidth: 480,
        gifLoop: true,
      },
      watermark: {
        ...d.watermark,
        enabled: true,
        kind: 'text',
        text: 'NTK Preview',
        position: 'bottom-right',
        opacity: 0.8,
        marginPx: 20,
      },
    }),
    'cpu-fallback'
  );

  // 5. Audio cleanup + two-pass EBU R128 loudness normalization
  const baseAudio = createJobFromProbe(
    'fixture-audio-voice-clean',
    'podcast_interview_raw.wav',
    {
      mediaKind: 'audio',
      container: 'wav',
      fileSizeBytes: 165_000_000,
      durationSec: 900,
      videoCodec: null,
      audioCodec: 'pcm_s16le',
      width: null,
      height: null,
      fps: null,
      audioChannels: 2,
      audioSampleRate: 48000,
      colorSpace: 'N/A',
      bitDepth: 24,
      isHdr: false,
      hdrFormat: null,
      subtitleTracks: [],
      bitrateKbps: 1536,
    },
    'audio-extractor-voice',
    'audio',
    'cpu-fallback',
    '~/NTK_Exports',
    false
  );
  const audioVoiceClean = updateJobWithProEdit(
    baseAudio,
    (d) => ({
      ...d,
      audio: {
        ...d.audio,
        loudness: {
          enabled: true,
          twoPass: true,
          targetI: -16,
          targetTP: -1.5,
          lra: 11,
        },
        enhance: {
          ...d.audio.enhance,
          noiseReduction: true,
          noiseFloorDb: -28,
          vocalClarity: true,
          vocalIsolation: true,
          deEsser: true,
        },
      },
    }),
    'cpu-fallback'
  );

  // 6. Subtitle ops (SRT -> ASS + external soft-mux track metadata)
  const baseSub = createJobFromProbe(
    'fixture-subtitle-ops-ass',
    'lecture_captions_en.srt',
    {
      mediaKind: 'subtitle',
      container: 'srt',
      fileSizeBytes: 24_500,
      durationSec: 0,
      videoCodec: null,
      audioCodec: null,
      width: null,
      height: null,
      fps: null,
      audioChannels: null,
      audioSampleRate: null,
      colorSpace: 'UTF-8',
      bitDepth: 8,
      isHdr: false,
      hdrFormat: null,
      subtitleTracks: [{ index: 0, language: 'eng', codec: 'srt', title: 'English' }],
      bitrateKbps: 0,
    },
    'image-batch-convert',
    'document',
    'cpu-fallback',
    '~/NTK_Exports',
    false
  );
  const subtitleOpsAss = updateJobWithProEdit(
    baseSub,
    (d) => ({
      ...d,
      container: 'ass',
      subtitles: {
        ...d.subtitles,
        mode: 'sidecar-ass',
        outputFormat: 'ass',
        sourceFile: 'lecture_captions_en.srt',
        externalTracks: [
          {
            id: 'sub-ext-es',
            path: '/media/subs/lecture_captions_es.srt',
            language: 'spa',
            label: 'Spanish',
          },
        ],
      },
    }),
    'cpu-fallback'
  );

  // 7. Multi-node DAG dependency job (depends on fixture-local-video-4k-hdr + custom filter + scene chunking)
  const baseDag = createJobFromProbe(
    'fixture-dag-dependent-mobile',
    'studio_master_4k_hdr_proxy.mp4',
    {
      mediaKind: 'video',
      container: 'mp4',
      fileSizeBytes: 310_000_000,
      durationSec: 180,
      videoCodec: 'h264',
      audioCodec: 'aac',
      width: 1920,
      height: 1080,
      fps: 30,
      audioChannels: 2,
      audioSampleRate: 48000,
      colorSpace: 'BT.709',
      bitDepth: 8,
      isHdr: false,
      hdrFormat: null,
      subtitleTracks: [],
      bitrateKbps: 13_800,
    },
    'fast-social-mobile',
    'forest',
    'auto',
    '~/NTK_Exports',
    false
  );
  const dagDependentJob = updateJobWithProEdit(
    baseDag,
    (d) => ({
      ...d,
      dag: {
        ...d.dag,
        chunkStrategy: 'scene-detect',
        chunkDurationSec: 20,
        maxParallelWorkers: 4,
        dependsOnJobId: localHdrVideo.id,
        nodes: [
          ...d.dag.nodes,
          {
            id: 'stage-custom-deband',
            kind: 'filter',
            label: 'Custom Deband Filter',
            detail: 'Smooth 8-bit sky gradients before mobile VBR encode',
            filterOp: 'gradfun=strength=1.2:radius=8',
            enabled: true,
            removable: true,
          },
        ],
      },
    }),
    'auto'
  );

  const jobs = [
    localHdrVideo,
    urlStreamJob,
    targetSizeCompress,
    editWatermarkGif,
    audioVoiceClean,
    subtitleOpsAss,
    dagDependentJob,
  ].map(stabilizeTimestamps);

  const watchFolderRules: WatchFolderRule[] = [
    {
      id: 'watch-fixture-camera-ingest',
      name: 'Camera Card Auto-Ingest',
      watchDir: '~/Incoming_Footage',
      outputDir: '~/NTK_Exports/WebReady',
      fileGlob: '*.{mov,mkv,mp4}',
      targetPresetId: 'best-universal-video',
      customPresetId: null,
      deleteSourceOnSuccess: false,
      enabled: true,
    },
  ];

  return {
    schemaVersion: '2.0.0',
    exportedAt: FIXED_ISO,
    phase: 'phase-1-web',
    targetRuntime: 'windows-x86_64 | linux-x86_64 | android-arm64',
    jobCount: jobs.length,
    customPresets: [],
    watchFolderRules,
    jobs,
  };
}
