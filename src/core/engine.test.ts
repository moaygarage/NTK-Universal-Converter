import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import {
  applyCustomPresetToJob,
  applyPresetToJob,
  createCustomPresetFromJob,
  createJobFromProbe,
  createJobFromUrl,
  exportCustomPresetsJson,
  importCustomPresetsJson,
  parseMediaUrls,
  PRESET_DEFINITIONS,
  updateJobWithProEdit,
} from './presets';
import {
  applyValidationFix,
  validateJobAst,
  wouldCreateDependencyCycle,
} from './validator';
import {
  compileJobToCli,
  computeCompressorVideoBitrateKbps,
  estimateOutputBytes,
  generateRustSpec,
  updateEwmaMetrics,
} from './compiler';
import {
  browserPhase1Adapter,
  detectRuntimeCapabilities,
  resolveRuntimeAdapter,
  type GlobalRuntimeTarget,
} from './adapter';
import { buildGoldenFixturesV2 } from './fixtures';
import { convertSubtitleText } from './probe';
import {
  deserializeWorkbenchState,
  serializeWorkbenchState,
} from './storage';
import {
  applyAutoClearPolicy,
  cancelJobsById,
  clearJobsByStatus,
  DEFAULT_CLEANUP_POLICY,
  deleteJobsWithMode,
  duplicateJob,
  getBatchStorageSummary,
  purgeTempAndCache,
  retryJobsById,
  selectJobIdsByStatus,
} from './cleanup';
import type { ConversionJobState, StagedMediaRef, WatchFolderRule } from './types';

function makeTestFixtureJobs(): ConversionJobState[] {
  const hdrVideo = createJobFromProbe(
    'test-job-1',
    'clip_hdr.mov',
    {
      mediaKind: 'video',
      container: 'mov',
      fileSizeBytes: 2_500_000_000,
      durationSec: 214,
      videoCodec: 'prores_422_hq',
      audioCodec: 'pcm_s24le',
      width: 3840,
      height: 2160,
      fps: 59.94,
      audioChannels: 2,
      audioSampleRate: 48000,
      colorSpace: 'BT.2020nc / PQ',
      bitDepth: 10,
      isHdr: true,
      hdrFormat: 'HDR10 (SMPTE ST 2084)',
      subtitleTracks: [{ index: 0, language: 'eng', codec: 'mov_text', title: 'English' }],
      bitrateKbps: 120_000,
    },
    'best-universal-video',
    'mountain',
    'nvenc'
  );

  const sdrVideo = createJobFromProbe(
    'test-job-2',
    'clip_sdr.mp4',
    {
      mediaKind: 'video',
      container: 'mp4',
      fileSizeBytes: 500_000_000,
      durationSec: 120,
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
      bitrateKbps: 25_000,
    },
    'fast-social-mobile',
    'ocean',
    'nvenc'
  );

  const imageJob = createJobFromProbe(
    'test-job-3',
    'frame.png',
    {
      mediaKind: 'image',
      container: 'png',
      fileSizeBytes: 12_000_000,
      durationSec: 0,
      videoCodec: 'png',
      audioCodec: null,
      width: 3840,
      height: 2160,
      fps: null,
      audioChannels: null,
      audioSampleRate: null,
      colorSpace: 'sRGB',
      bitDepth: 8,
      isHdr: false,
      hdrFormat: null,
      subtitleTracks: [],
      bitrateKbps: 0,
    },
    'image-batch-convert',
    'document',
    'nvenc'
  );

  return [hdrVideo, sdrVideo, imageJob];
}

test('forward compilation compiles all 8 v2.0.0 presets cleanly with basePresetId and schemaVersion 2.0.0', () => {
  const fixtures = makeTestFixtureJobs();
  const lead = fixtures[0];
  assert.equal(lead.schemaVersion, '2.0.0');
  assert.equal(PRESET_DEFINITIONS.length, 8);

  const expectedIds = [
    'best-universal-video',
    'smart-size-compressor',
    'fast-social-mobile',
    'lossless-archival-master',
    'audio-extractor-voice',
    'gif-quick-clip',
    'image-batch-convert',
    'url-media-downloader',
  ];
  for (const id of expectedIds) {
    assert.ok(PRESET_DEFINITIONS.some((p) => p.id === id), `Missing preset ${id}`);
  }

  for (const preset of PRESET_DEFINITIONS) {
    const compiled = applyPresetToJob(lead, preset.id, 'nvenc');
    assert.equal(compiled.basePresetId, preset.id);
    assert.equal(compiled.presetStatus, 'preset');
    assert.deepEqual(compiled.customizedBranches, []);
    assert.equal(compiled.id, lead.id);
    assert.equal(compiled.filename, lead.filename);
    assert.equal(compiled.probe.width, lead.probe.width);
  }
});

test('backward reconciliation tracks customized branches across compressor, edit, watermark, and audio enhance', () => {
  const [lead] = makeTestFixtureJobs();
  assert.equal(lead.presetStatus, 'preset');

  const edited = updateJobWithProEdit(
    lead,
    (draft) => ({
      ...draft,
      compressor: {
        ...draft.compressor,
        enabled: true,
        mode: 'target-mb',
        targetSizeMb: 45,
        twoPass: true,
      },
      edit: {
        ...draft.edit,
        trimEnabled: true,
        startSec: 10,
        endSec: 40,
        cropAspect: '9:16',
        rotation: 90,
      },
      watermark: {
        ...draft.watermark,
        enabled: true,
        text: 'NTK Studio',
      },
      audio: {
        ...draft.audio,
        enhance: { ...draft.audio.enhance, noiseReduction: true, vocalClarity: true },
      },
    }),
    'nvenc'
  );

  assert.equal(edited.presetStatus, 'custom-pro');
  assert.ok(edited.customizedBranches.includes('compressor'));
  assert.ok(edited.customizedBranches.includes('edit.trimCropRotate'));
  assert.ok(edited.customizedBranches.includes('edit.watermark'));
  assert.ok(edited.customizedBranches.includes('audio.enhance'));

  const reset = applyPresetToJob(edited, edited.basePresetId, 'nvenc');
  assert.equal(reset.presetStatus, 'preset');
  assert.deepEqual(reset.customizedBranches, []);
  assert.equal(reset.compressor.enabled, false);
  assert.equal(reset.watermark.enabled, false);
});

test('CLI compiler fixes: dag-chunks comment on own line, no CUDA output lock with CPU filters, genuine 2-pass loudnorm', () => {
  const [hdrJob] = makeTestFixtureJobs();
  const compressed = applyPresetToJob(hdrJob, 'smart-size-compressor', 'nvenc');
  const cliCompressed = compileJobToCli(compressed);

  const lines = cliCompressed.split('\n');
  assert.ok(
    lines[0].startsWith('# dag-chunks=scene-detect:20s workers=4'),
    'DAG chunk comment must sit on its own comment line above the command'
  );
  // Output filename must NEVER sit after an inline # comment on the same line
  const ffmpegLine = lines.find((l) => l.startsWith('ffmpeg') && l.includes(compressed.outputFilename));
  assert.ok(ffmpegLine, 'Expected ffmpeg command line ending with output filename');
  assert.ok(!ffmpegLine.includes('# dag-chunks='), 'Inline comment before output filename must not exist');
  assert.ok(
    !ffmpegLine.includes('-hwaccel_output_format cuda'),
    'Must not emit -hwaccel_output_format cuda when CPU -vf filters are present'
  );
  assert.ok(ffmpegLine.includes('-hwaccel cuda'), 'Should still keep -hwaccel cuda decode');

  // Verify genuine 2-pass loudnorm on best-universal-video
  const universalCli = compileJobToCli(hdrJob);
  assert.ok(universalCli.includes('LOUDNORM_JSON=$(ffmpeg -y -i'), 'Expected Pass 1 measurement command');
  assert.ok(universalCli.includes('measured_I=$MEASURED_I'), 'Expected Pass 2 linear gain application');
  assert.ok(universalCli.includes('libplacebo=tonemapping=bt.2446a'), 'Expected HDR tone-mapping');

  // Verify Smart Size Compressor target bitrate calculation
  const targetMbJob = updateJobWithProEdit(
    hdrJob,
    (d) => ({
      ...d,
      compressor: {
        enabled: true,
        mode: 'target-mb',
        targetSizeMb: 50,
        reductionPercent: 50,
        twoPass: true,
        vfr: false,
      },
    }),
    'nvenc'
  );
  const calcKbps = computeCompressorVideoBitrateKbps(targetMbJob);
  assert.ok(calcKbps !== null && calcKbps > 1000 && calcKbps < 2500);
});

test('URL media downloader parses single/batch/playlist URLs, injects download DAG stage, and compiles yt-dlp CLI', () => {
  const { entries, invalidLines } = parseMediaUrls(
    'https://www.youtube.com/watch?v=dQw4w9WgXcQ\nhttps://vimeo.com/123456789\nnot-a-valid-url'
  );
  assert.equal(entries.length, 2);
  assert.equal(invalidLines.length, 1);
  assert.equal(entries[0].platformHint, 'YouTube');
  assert.equal(entries[1].platformHint, 'Vimeo');

  const urlJob = createJobFromUrl(
    'url-job-1',
    entries[0],
    'url-media-downloader',
    {
      mode: 'video-audio',
      preferredQuality: '1080p',
      remuxWhenCompatible: false,
      subtitleAction: 'sidecar',
      subtitleLangs: ['en'],
      embedChapters: true,
      embedThumbnail: true,
    },
    'nvenc'
  );

  assert.equal(urlJob.source.kind, 'url-stream');
  assert.equal(urlJob.dag.nodes[0].kind, 'download');
  assert.equal(browserPhase1Adapter.getCapability(urlJob).mode, 'url-download-pipeline');

  const cli = compileJobToCli(urlJob);
  assert.ok(cli.includes('yt-dlp'), 'Expected yt-dlp download command');
  assert.ok(cli.includes('--embed-chapters'), 'Expected chapters flag');
  assert.ok(cli.includes('--embed-thumbnail'), 'Expected thumbnail flag');
  assert.ok(cli.includes('ffmpeg -y'), 'Expected chained FFmpeg transcode when remuxWhenCompatible is false');
});

test('pre-flight validation catches WebM, HDR/SDR, invalid trim range, and GIF duration, and auto-fixes cleanly', () => {
  const [hdrJob] = makeTestFixtureJobs();

  const broken = updateJobWithProEdit(
    hdrJob,
    (draft) => ({
      ...draft,
      container: 'webm',
      video: {
        ...draft.video,
        codec: 'h264_nvenc',
        pixelFormat: 'yuv420p',
        toneMap: { ...draft.video.toneMap, enabled: false },
      },
      edit: {
        ...draft.edit,
        trimEnabled: true,
        startSec: 40,
        endSec: 20,
      },
    }),
    'nvenc'
  );

  const ids = validateJobAst(broken).map((i) => i.id);
  assert.ok(ids.includes('webm-video-codec'));
  assert.ok(ids.includes('webm-audio-codec'));
  assert.ok(ids.includes('hdr-sdr-mismatch'));
  assert.ok(ids.includes('invalid-trim-range'));

  let fixed = applyValidationFix(broken, 'webm-video-codec');
  fixed = applyValidationFix(fixed, 'hdr-sdr-mismatch');
  fixed = applyValidationFix(fixed, 'invalid-trim-range');
  assert.equal(validateJobAst(fixed).length, 0);

  // GIF preset compiles palettegen/paletteuse cleanly
  const gifJob = applyPresetToJob(hdrJob, 'gif-quick-clip', 'nvenc');
  const gifCli = compileJobToCli(gifJob);
  assert.ok(gifCli.includes('palettegen[p];[s1][p]paletteuse'));
  assert.ok(gifCli.includes('-loop 0'));
});

test('DAG cycles, EWMA, SRT<->VTT<->ASS conversion, v2.0.0 persistence, and Rust serde v2.0.0 spec', () => {
  const fixtures = makeTestFixtureJobs();
  const [a, b, c] = fixtures;

  assert.equal(wouldCreateDependencyCycle(fixtures, a.id, a.id), true);
  const chained = fixtures.map((j) =>
    j.id === b.id
      ? { ...j, dag: { ...j.dag, dependsOnJobId: a.id } }
      : j.id === c.id
      ? { ...j, dag: { ...j.dag, dependsOnJobId: b.id } }
      : j
  );
  assert.equal(wouldCreateDependencyCycle(chained, a.id, c.id), true);

  // Real subtitle transform
  const srt = '1\n00:00:01,000 --> 00:00:04,500\nHello NTK\n';
  const vtt = convertSubtitleText(srt, 'vtt');
  assert.ok(vtt.startsWith('WEBVTT'));
  assert.ok(vtt.includes('00:00:01.000 --> 00:00:04.500'));
  const ass = convertSubtitleText(vtt, 'ass');
  assert.ok(ass.includes('Dialogue: 0,0:00:01.00,0:00:04.50,Default,,0,0,0,,Hello NTK'));

  // EWMA + Persistence
  const est = estimateOutputBytes(a);
  const t1 = updateEwmaMetrics(a.telemetry, 2.5, 25, 214, 59.94, est);
  assert.equal(t1.ewmaSpeedX, 2.5);

  const raw = serializeWorkbenchState({
    schemaVersion: '2.0.0',
    settings: {
      defaultHwAccel: 'nvenc',
      maxConcurrentJobs: 2,
      outputNamingPattern: '{name}_{preset}.{ext}',
      destinationDir: '~/NTK_Exports',
      phase2TargetOs: 'linux-x86_64',
      autoAnalyzeOnDrop: true,
      cleanupPolicy: { ...DEFAULT_CLEANUP_POLICY },
    },
    jobs: fixtures.map((j, idx) => (idx === 0 ? { ...j, status: 'Processing' as const } : j)),
    selectedJobId: a.id,
    customPresets: [],
    watchFolderRules: [],
  });
  const restored = deserializeWorkbenchState(raw);
  assert.ok(restored !== null);
  assert.equal(restored.schemaVersion, '2.0.0');
  assert.equal(restored.jobs[0].status, 'Paused');
  assert.equal(restored.settings.cleanupPolicy.retainOutputs, true);

  // Rust v2.0.0 spec alignment
  const rust = generateRustSpec(fixtures, 'linux-x86_64');
  assert.ok(rust.includes('pub const AST_SCHEMA_VERSION: &str = "2.0.0";'));
  assert.ok(rust.includes('pub struct SourceSpec'));
  assert.ok(rust.includes('pub struct DownloadSpec'));
  assert.ok(rust.includes('pub struct CompressorSpec'));
  assert.ok(rust.includes('pub struct TrimCropRotateSpec'));
  assert.ok(rust.includes('pub struct WatermarkSpec'));
  assert.ok(rust.includes('pub struct AudioEnhanceSpec'));
  assert.ok(rust.includes('pub struct SubtitleOpsSpec'));
  assert.ok(rust.includes('pub struct ImageBatchSpec'));
  assert.ok(rust.includes('pub struct SmartToolSpec'));
  assert.ok(rust.includes('pub struct WatchFolderRule'));
  assert.ok(rust.includes('pub enum DeleteMode'));
  assert.ok(rust.includes('pub struct CleanupPolicySpec'));
  assert.ok(rust.includes('pub struct StagedMediaRef'));
  assert.ok(rust.includes('fn download_stream(&self, job: &ConversionJobState)'));
  assert.ok(rust.includes('fn delete_job_media(&self, job: &ConversionJobState, mode: DeleteMode)'));
});

test('v1.0.0 -> v2.0.0 migration preserves presetStatus & customizedBranches, and custom presets / extended CLI work cleanly', () => {
  const [hdrJob] = makeTestFixtureJobs();

  // Simulate legacy v1.0.0 persisted payload (missing cleanupPolicy and stagedMedia)
  const legacyV1Payload = JSON.stringify({
    schemaVersion: '1.0.0',
    settings: {
      defaultHwAccel: 'nvenc',
      maxConcurrentJobs: 2,
      outputNamingPattern: '{name}_{preset}.{ext}',
      destinationDir: '~/NTK_Exports',
      phase2TargetOs: 'linux-x86_64',
      autoAnalyzeOnDrop: true,
    },
    selectedJobId: 'legacy-1',
    jobs: [
      {
        schemaVersion: '1.0.0',
        id: 'legacy-1',
        filename: 'legacy_clip.mov',
        sourcePath: '/media/legacy_clip.mov',
        outputFilename: 'legacy_clip_web.mp4',
        destinationDir: '~/NTK_Exports',
        thumbnailTone: 'mountain',
        probe: hdrJob.probe,
        basePresetId: 'web-youtube',
        presetStatus: 'custom-pro',
        customizedBranches: ['video.rateControl'],
        container: 'mp4',
        video: hdrJob.video,
        audio: {
          codec: 'aac',
          channels: 2,
          sampleRate: 48000,
          bitrateKbps: 192,
          loudness: hdrJob.audio.loudness,
        },
        subtitles: { mode: 'none', sourceFile: '', trackIndex: 0, language: 'eng' },
        imageDoc: hdrJob.imageDoc,
        dag: hdrJob.dag,
        status: 'Pending',
        telemetry: hdrJob.telemetry,
      },
    ],
  });

  const migrated = deserializeWorkbenchState(legacyV1Payload);
  assert.ok(migrated !== null, 'v1.0.0 payload should migrate cleanly to v2.0.0');
  assert.equal(migrated.schemaVersion, '2.0.0');
  assert.equal(migrated.jobs.length, 1);
  assert.equal(migrated.jobs[0].basePresetId, 'best-universal-video');
  assert.equal(migrated.jobs[0].presetStatus, 'custom-pro');
  assert.deepEqual(migrated.jobs[0].customizedBranches, ['video.rateControl']);
  assert.equal(migrated.jobs[0].source.kind, 'local-file');
  assert.equal(migrated.jobs[0].compressor.vfr, false);
  assert.equal(migrated.jobs[0].smartTools.aiUpscale, 'none');
  assert.equal(migrated.settings.cleanupPolicy.autoCleanupTempFiles, true);
  assert.equal(migrated.settings.cleanupPolicy.retainOutputs, true);

  // Test VFR + custom cropBox + lossless cut/join + speed + metadata + smartTools CLI
  const advancedJob = updateJobWithProEdit(
    hdrJob,
    (d) => ({
      ...d,
      compressor: { ...d.compressor, enabled: true, mode: 'target-mb', targetSizeMb: 40, vfr: true },
      edit: {
        ...d.edit,
        cropBox: { x: 10, y: 20, width: 1280, height: 720 },
        playbackSpeed: 1.5,
        metadata: { ...d.edit.metadata, title: 'Master Cut', stripAll: false },
        losslessCutJoin: {
          enabled: true,
          segments: [{ id: 'seg-1', startSec: 5, endSec: 25, label: 'Intro' }],
          mergeInputPaths: ['outro.mp4'],
        },
      },
      smartTools: {
        ...d.smartTools,
        watermarkCleanup: true,
        aiUpscale: '2x',
        captureProfile: { ...d.smartTools.captureProfile, enabled: true, source: 'screen', fps: 60 },
      },
    }),
    'nvenc'
  );
  const advCli = compileJobToCli(advancedJob);
  assert.ok(advCli.includes('-fps_mode vfr'));
  assert.ok(advCli.includes('crop=1280:720:10:20'));
  assert.ok(advCli.includes('setpts=0.667*PTS'));
  assert.ok(advCli.includes('atempo=1.50'));
  assert.ok(advCli.includes('-metadata title="Master Cut"'));
  assert.ok(advCli.includes('# phase2-smart-tools=watermark-cleanup,ai-upscale=2x,capture=screen@60fps'));
  assert.ok(advCli.includes('ntk_concat.txt'));

  // Custom preset save / export / import / apply
  const saved = createCustomPresetFromJob(advancedJob, 'Studio Master', 'Custom 2x + VFR');
  const exportedJson = exportCustomPresetsJson([saved]);
  const reimported = importCustomPresetsJson(exportedJson);
  assert.equal(reimported.length, 1);
  assert.equal(reimported[0].name, 'Studio Master');

  const applied = applyCustomPresetToJob(hdrJob, reimported[0], 'nvenc');
  assert.equal(applied.compressor.vfr, true);
  assert.equal(applied.smartTools.aiUpscale, '2x');
  assert.equal(applied.filename, hdrJob.filename);
});

test('deleteJobsWithMode distinguishes history-only vs history-and-file deletion and revokes URLs cleanly', () => {
  const [a, b] = makeTestFixtureJobs();
  const stagedA: StagedMediaRef[] = [
    {
      id: 'ref-a-temp',
      role: 'source-temp',
      backend: 'opfs',
      label: 'OPFS staged source',
      byteSize: 4_000_000,
      createdAt: 1000,
      objectUrl: 'blob:ntk/preview-a',
      storageKey: 'opfs-a',
    },
    {
      id: 'ref-a-out',
      role: 'output-artifact',
      backend: 'output-blob',
      label: 'Converted MP4 blob',
      byteSize: 2_500_000,
      createdAt: 2000,
      objectUrl: 'blob:ntk/output-a',
    },
  ];
  const jobA: ConversionJobState = { ...a, stagedMedia: stagedA };
  const jobB: ConversionJobState = { ...b, dag: { ...b.dag, dependsOnJobId: a.id } };

  // 1. history-only: removes job & revokes URLs, but does NOT delete stored media refs
  const revokedOnly: string[] = [];
  const deletedOnly: string[] = [];
  const resHistory = deleteJobsWithMode([jobA, jobB], [jobA.id], 'history-only', {
    revokeObjectUrl: (u) => revokedOnly.push(u),
    deleteStagedRef: (r) => deletedOnly.push(r.id),
  });
  assert.equal(resHistory.remainingJobs.length, 1);
  assert.equal(resHistory.remainingJobs[0].dag.dependsOnJobId, null, 'Clears dangling DAG dependency');
  assert.deepEqual(revokedOnly, ['blob:ntk/preview-a', 'blob:ntk/output-a']);
  assert.deepEqual(deletedOnly, [], 'history-only must NOT delete stored files');
  assert.equal(resHistory.freedBytes, 0);

  // 2. history-and-file: removes job, revokes URLs, releases memory file, AND deletes staged files
  const revokedFull: string[] = [];
  const deletedFull: string[] = [];
  const releasedMem: string[] = [];
  const resFull = deleteJobsWithMode([jobA, jobB], [jobA.id], 'history-and-file', {
    revokeObjectUrl: (u) => revokedFull.push(u),
    deleteStagedRef: (r) => deletedFull.push(r.id),
    releaseMemoryFile: (id) => releasedMem.push(id),
  });
  assert.equal(resFull.remainingJobs.length, 1);
  assert.deepEqual(revokedFull, ['blob:ntk/preview-a', 'blob:ntk/output-a']);
  assert.deepEqual(deletedFull, ['ref-a-temp', 'ref-a-out']);
  assert.deepEqual(releasedMem, [jobA.id]);
  assert.equal(resFull.freedBytes, 6_500_000);
});

test('batch selection by status, duplicate, retry, cancel, and clear helpers behave deterministically', () => {
  const [a, b, c] = makeTestFixtureJobs();
  const jobs: ConversionJobState[] = [
    { ...a, status: 'Processing' },
    { ...b, status: 'Completed' },
    { ...c, status: 'Failed' },
  ];

  assert.deepEqual(selectJobIdsByStatus(jobs, 'all'), [a.id, b.id, c.id]);
  assert.deepEqual(selectJobIdsByStatus(jobs, 'running'), [a.id]);
  assert.deepEqual(selectJobIdsByStatus(jobs, 'completed'), [b.id]);
  assert.deepEqual(selectJobIdsByStatus(jobs, 'failed'), [c.id]);
  assert.deepEqual(selectJobIdsByStatus(jobs, 'queued'), []);

  // Duplicate creates fresh Pending copy without mutating source
  const dup = duplicateJob(b, 'dup-b-1', 9999);
  assert.equal(dup.id, 'dup-b-1');
  assert.equal(dup.status, 'Pending');
  assert.equal(dup.filename, 'clip_sdr_copy.mp4');
  assert.equal(dup.basePresetId, b.basePresetId);

  // Cancel active job only affects active status
  const cancelled = cancelJobsById(jobs, [a.id, b.id]);
  assert.equal(cancelled[0].status, 'Cancelled');
  assert.equal(cancelled[1].status, 'Completed');

  // Batch retry re-analyzes failed/cancelled jobs without interrupting running ones
  const { jobs: retried, retriedCount } = retryJobsById(jobs, [a.id, c.id], 5000);
  assert.equal(retriedCount, 1);
  assert.equal(retried[0].status, 'Processing');
  assert.equal(retried[2].status, 'Analyzing');

  // Batch clear completed leaves other statuses intact
  const cleared = clearJobsByStatus(jobs, ['Completed'], 'history-only');
  assert.equal(cleared.remainingJobs.length, 2);
  assert.ok(!cleared.remainingJobs.some((j) => j.id === b.id));
});

test('auto-clear and temp/cache cleanup policies protect in-flight jobs and retain outputs when configured', () => {
  const [a, b, c] = makeTestFixtureJobs();
  const now = 1_000_000_000;
  const oldTs = now - 30 * 3600 * 1000; // 30 hours ago

  const runningJob: ConversionJobState = {
    ...a,
    status: 'Processing',
    stagedMedia: [
      {
        id: 'ref-run-temp',
        role: 'source-temp',
        backend: 'opfs',
        label: 'Active temp',
        byteSize: 10_000_000,
        createdAt: oldTs,
      },
    ],
  };

  const completedRecentJob: ConversionJobState = {
    ...b,
    status: 'Completed',
    telemetry: { ...b.telemetry, completedAt: now - 3000 }, // 3s ago
    stagedMedia: [
      {
        id: 'ref-done-temp',
        role: 'intermediate-chunk',
        backend: 'opfs',
        label: 'Temp chunk',
        byteSize: 5_000_000,
        createdAt: now - 10_000,
      },
      {
        id: 'ref-done-out',
        role: 'output-artifact',
        backend: 'output-blob',
        label: 'Final output',
        byteSize: 8_000_000,
        createdAt: now - 3000,
      },
    ],
  };

  const completedOldJob: ConversionJobState = {
    ...c,
    id: 'test-job-old-done',
    status: 'Completed',
    telemetry: { ...c.telemetry, completedAt: now - 60_000 }, // 60s ago
    stagedMedia: [
      {
        id: 'ref-old-out',
        role: 'output-artifact',
        backend: 'output-blob',
        label: 'Old output',
        byteSize: 2_000_000,
        createdAt: now - 60_000,
      },
    ],
  };

  // Summary check before cleanup
  const summaryBefore = getBatchStorageSummary([runningJob, completedRecentJob, completedOldJob]);
  assert.equal(summaryBefore.tempBytes, 15_000_000);
  assert.equal(summaryBefore.outputBytes, 10_000_000);

  // Run auto-clear with 15s delay + retainOutputs: true + autoCleanupTempFiles: true
  const deletedRefIds: string[] = [];
  const autoRes = applyAutoClearPolicy(
    [runningJob, completedRecentJob, completedOldJob],
    {
      ...DEFAULT_CLEANUP_POLICY,
      autoClearCompleted: true,
      autoClearDelaySec: 15,
      autoCleanupTempFiles: true,
      retainOutputs: true,
    },
    now,
    { deleteStagedRef: (r) => deletedRefIds.push(r.id) }
  );

  // Old completed job (60s > 15s) is cleared; recent completed job (3s < 15s) & running job stay
  assert.deepEqual(autoRes.clearedCompletedIds, ['test-job-old-done']);
  assert.equal(autoRes.jobs.length, 2);

  // Running job's temp file MUST NOT be purged even though createdAt is 30h old
  const runningAfter = autoRes.jobs.find((j) => j.id === runningJob.id)!;
  assert.equal(runningAfter.stagedMedia?.length, 1);

  // Completed recent job's temp chunk IS purged, while its output-artifact IS retained
  const recentAfter = autoRes.jobs.find((j) => j.id === completedRecentJob.id)!;
  assert.equal(recentAfter.stagedMedia?.length, 1);
  assert.equal(recentAfter.stagedMedia?.[0].role, 'output-artifact');
  assert.ok(deletedRefIds.includes('ref-done-temp'));
  assert.ok(!deletedRefIds.includes('ref-done-out'));

  // Explicit purge with maxStorageMb budget when retainOutputs is false evicts finished output too
  const budgetRes = purgeTempAndCache(
    [runningAfter, recentAfter],
    {
      ...DEFAULT_CLEANUP_POLICY,
      maxStorageMb: 1,
      retainOutputs: false,
    },
    now
  );
  const recentAfterBudget = budgetRes.jobs.find((j) => j.id === completedRecentJob.id)!;
  assert.equal(recentAfterBudget.stagedMedia?.length, 0);
  // In-flight job STILL untouched
  assert.equal(budgetRes.jobs.find((j) => j.id === runningJob.id)?.stagedMedia?.length, 1);
});

test('runtime capability detection and native IPC adapter delegate cleanly for browser, Tauri v2, and Android UniFFI', async () => {
  const [sampleJob] = makeTestFixtureJobs();

  // 1. Standalone browser fallback
  const browserCaps = detectRuntimeCapabilities({});
  assert.equal(browserCaps.kind, 'browser-standalone');
  assert.equal(browserCaps.isNative, false);
  assert.equal(browserCaps.supportsHostFileDeletion, false);
  const browserAdapter = resolveRuntimeAdapter({});
  assert.equal(browserAdapter.id, browserPhase1Adapter.id);

  // 2. Tauri v2 desktop runtime via window.__TAURI_INTERNALS__.invoke
  const tauriCalls: Array<{ cmd: string; args?: Record<string, unknown> }> = [];
  const tauriGlobal: GlobalRuntimeTarget = {
    __TAURI_INTERNALS__: {
      invoke: async <T = unknown>(cmd: string, args?: Record<string, unknown>): Promise<T> => {
        tauriCalls.push({ cmd, args });
        switch (cmd) {
          case 'ntk_probe_local_file':
            return sampleJob.probe as T;
          case 'ntk_inspect_url':
            return { entries: [], invalidLines: [] } as T;
          case 'ntk_enqueue_job':
            return { accepted: true, jobId: sampleJob.id, status: 'Processing' } as T;
          case 'ntk_cancel_job':
            return { cancelled: true } as T;
          case 'ntk_delete_job_media':
            return { deletedPaths: ['/exports/clip_hdr.mp4'], freedBytes: 12_345_678 } as T;
          case 'ntk_purge_temp_storage':
            return { purgedCount: 2, freedBytes: 8_000_000 } as T;
          case 'ntk_register_watch_folder':
            return { registered: true, ruleId: 'wf-1' } as T;
          case 'ntk_unregister_watch_folder':
            return { removed: true } as T;
          case 'ntk_export_artifact':
            return { filename: sampleJob.outputFilename, mode: 'native-binary' } as T;
          default:
            throw new Error(`Unexpected Tauri command: ${cmd}`);
        }
      },
    },
  };

  const tauriCaps = detectRuntimeCapabilities(tauriGlobal);
  assert.equal(tauriCaps.kind, 'tauri-desktop');
  assert.equal(tauriCaps.isNative, true);
  assert.equal(tauriCaps.supportsWatchFolders, true);
  assert.equal(tauriCaps.supportsHostFileDeletion, true);

  const tauriAdapter = resolveRuntimeAdapter(tauriGlobal);
  assert.equal(tauriAdapter.getCapability(sampleJob).mode, 'native-ipc-pipeline');

  const probed = await tauriAdapter.probeLocalFile({ name: 'clip_hdr.mov', size: 1000 });
  assert.equal(probed.width, 3840);

  await tauriAdapter.inspectUrl('https://example.com/video.mp4');
  const enq = await tauriAdapter.enqueueJob(sampleJob);
  assert.equal(enq.accepted, true);
  assert.equal(enq.status, 'Processing');

  const can = await tauriAdapter.cancelJob(sampleJob.id);
  assert.equal(can.cancelled, true);

  // history-only must NOT invoke native host file deletion
  const delHistoryOnly = await tauriAdapter.deleteJob(sampleJob, 'history-only');
  assert.equal(delHistoryOnly.freedBytes, 0);
  assert.ok(!tauriCalls.some((c) => c.cmd === 'ntk_delete_job_media'));

  // history-and-file MUST invoke native host file deletion
  const delFull = await tauriAdapter.deleteJob(sampleJob, 'history-and-file');
  assert.ok(delFull.deletedPaths.includes('/exports/clip_hdr.mp4'));
  assert.equal(delFull.freedBytes, 12_345_678);

  const purgeRes = await tauriAdapter.purgeTempStorage([sampleJob], DEFAULT_CLEANUP_POLICY);
  assert.equal(purgeRes.freedBytes, 8_000_000);

  const watchRule: WatchFolderRule = {
    id: 'wf-1',
    name: 'Camera Ingest',
    watchDir: '~/Inbox',
    outputDir: '~/Exports',
    fileGlob: '*.mov',
    targetPresetId: 'best-universal-video',
    customPresetId: null,
    deleteSourceOnSuccess: false,
    enabled: true,
  };
  const regRes = await tauriAdapter.registerWatchFolder(watchRule);
  assert.equal(regRes.registered, true);
  const unregRes = await tauriAdapter.unregisterWatchFolder('wf-1');
  assert.equal(unregRes.removed, true);

  const exported = await tauriAdapter.exportJobOutput(sampleJob);
  assert.equal(exported.mode, 'native-binary');

  const invokedCmds = tauriCalls.map((c) => c.cmd);
  assert.deepEqual(invokedCmds, [
    'ntk_probe_local_file',
    'ntk_inspect_url',
    'ntk_enqueue_job',
    'ntk_cancel_job',
    'ntk_delete_job_media',
    'ntk_purge_temp_storage',
    'ntk_register_watch_folder',
    'ntk_unregister_watch_folder',
    'ntk_export_artifact',
  ]);

  // 3. Android Kotlin/UniFFI WebView bridge
  let androidDeleted = false;
  const androidGlobal: GlobalRuntimeTarget = {
    __NTK_NATIVE_BRIDGE__: {
      runtime: 'android-uniffi',
      deleteJobMedia: async () => {
        androidDeleted = true;
        return { deletedPaths: ['/storage/emulated/0/Movies/out.mp4'], freedBytes: 4_000_000 };
      },
    },
  };
  const androidCaps = detectRuntimeCapabilities(androidGlobal);
  assert.equal(androidCaps.kind, 'android-uniffi');
  assert.equal(androidCaps.label, 'Android · UniFFI');
  assert.equal(androidCaps.supportsWatchFolders, false);
  const androidAdapter = resolveRuntimeAdapter(androidGlobal);
  const androidDel = await androidAdapter.deleteJobMedia(sampleJob, 'history-and-file');
  assert.equal(androidDeleted, true);
  assert.ok(androidDel.deletedPaths.includes('/storage/emulated/0/Movies/out.mp4'));
});

test('static specs/ golden_fixtures_v2.json and ntk_core_spec.rs stay 1:1 synchronized with AST v2.0.0', () => {
  const specsDir = path.resolve(process.cwd(), 'specs');
  const fixturesPath = path.join(specsDir, 'golden_fixtures_v2.json');
  const rustSpecPath = path.join(specsDir, 'ntk_core_spec.rs');

  assert.ok(fs.existsSync(fixturesPath), 'Expected specs/golden_fixtures_v2.json to exist');
  assert.ok(fs.existsSync(rustSpecPath), 'Expected specs/ntk_core_spec.rs to exist');

  const diskFixturesRaw = fs.readFileSync(fixturesPath, 'utf8').trim();
  const generatedFixtures = buildGoldenFixturesV2();
  const generatedFixturesRaw = JSON.stringify(generatedFixtures, null, 2).trim();
  assert.equal(
    diskFixturesRaw,
    generatedFixturesRaw,
    'specs/golden_fixtures_v2.json must match buildGoldenFixturesV2() byte-for-byte'
  );

  assert.equal(generatedFixtures.schemaVersion, '2.0.0');
  assert.equal(generatedFixtures.jobs.length, 7);

  const expectedFixtureIds = [
    'fixture-local-video-4k-hdr',
    'fixture-url-playlist-stream',
    'fixture-target-size-compress',
    'fixture-edit-watermark-gif',
    'fixture-audio-voice-clean',
    'fixture-subtitle-ops-ass',
    'fixture-dag-dependent-mobile',
  ];
  assert.deepEqual(
    generatedFixtures.jobs.map((j) => j.id),
    expectedFixtureIds
  );

  // Every golden fixture must pass schemaVersion 2.0.0, have 0 fatal validation errors, and compile cleanly to CLI
  for (const job of generatedFixtures.jobs) {
    assert.equal(job.schemaVersion, '2.0.0');
    const fatalIssues = validateJobAst(job).filter((i) => i.severity === 'error');
    assert.equal(
      fatalIssues.length,
      0,
      `Golden fixture ${job.id} has unexpected fatal validation error: ${fatalIssues[0]?.title}`
    );
    const cli = compileJobToCli(job);
    assert.ok(cli.trim().length > 20, `Golden fixture ${job.id} failed to compile CLI`);
  }

  // Verify DAG dependency links cleanly to an earlier fixture with no cycles
  const dagJob = generatedFixtures.jobs.find((j) => j.id === 'fixture-dag-dependent-mobile')!;
  assert.equal(dagJob.dag.dependsOnJobId, 'fixture-local-video-4k-hdr');
  assert.equal(
    wouldCreateDependencyCycle(generatedFixtures.jobs, dagJob.id, dagJob.dag.dependsOnJobId),
    false
  );

  // Verify specs/ntk_core_spec.rs matches generateRustSpec() and includes all 1:1 structs/aliases/traits
  const diskRustSpec = fs.readFileSync(rustSpecPath, 'utf8').trim();
  const generatedRustSpec = generateRustSpec(
    generatedFixtures.jobs,
    'windows-x86_64 | linux-x86_64 | android-arm64'
  ).trim();
  assert.equal(
    diskRustSpec,
    generatedRustSpec,
    'specs/ntk_core_spec.rs must match generateRustSpec(goldenFixtures, multi-platform) byte-for-byte'
  );

  const requiredRustSymbols = [
    'pub const AST_SCHEMA_VERSION: &str = "2.0.0";',
    'pub struct BatchManifestV2',
    'pub struct ConversionJobState',
    'pub struct SourceSpec',
    'pub struct DownloadSpec',
    'pub struct CompressorSpec',
    'pub struct TrimCropRotateSpec',
    'pub type EditSpec = TrimCropRotateSpec;',
    'pub struct AudioEnhanceSpec',
    'pub type AudioToolSpec = AudioEnhanceSpec;',
    'pub struct SubtitleOpsSpec',
    'pub type SubtitleToolSpec = SubtitleOpsSpec;',
    'pub struct ImageBatchSpec',
    'pub type ImageToolSpec = ImageBatchSpec;',
    'pub struct SmartToolSpec',
    'pub struct WatchFolderRule',
    'pub struct CleanupPolicySpec',
    'pub struct DagExecutionSpec',
    'pub struct JobTelemetry',
    'pub struct ValidationIssue',
    'pub struct WorkbenchSettings',
    'pub trait NtkBackendExecutor',
    'pub fn load_batch_manifest',
  ];
  for (const sym of requiredRustSymbols) {
    assert.ok(diskRustSpec.includes(sym), `specs/ntk_core_spec.rs missing required symbol: ${sym}`);
  }
});

