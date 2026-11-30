import test from 'node:test';
import assert from 'node:assert/strict';
import {
  applyPresetToJob,
  createJobFromProbe,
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
  estimateOutputBytes,
  generateRustSpec,
  updateEwmaMetrics,
} from './compiler';
import { browserPhase1Adapter } from './adapter';
import {
  deserializeWorkbenchState,
  serializeWorkbenchState,
} from './storage';
import type { ConversionJobState } from './types';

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
    'web-youtube',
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
    'whatsapp-phone',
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
    'image-doc-convert',
    'document',
    'nvenc'
  );

  return [hdrVideo, sdrVideo, imageJob];
}

test('forward compilation compiles all 6 presets cleanly with basePresetId and schemaVersion 1.0.0', () => {
  const fixtures = makeTestFixtureJobs();
  const lead = fixtures[0];
  assert.equal(lead.schemaVersion, '1.0.0');

  const presetIds = PRESET_DEFINITIONS.map((p) => p.id);
  assert.ok(presetIds.includes('smaller-size'), 'Expected smaller-size preset ID');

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

test('backward reconciliation tracks customized branches and resets cleanly to preset', () => {
  const [lead] = makeTestFixtureJobs();
  assert.equal(lead.presetStatus, 'preset');

  const edited = updateJobWithProEdit(
    lead,
    (draft) => ({
      ...draft,
      video: {
        ...draft.video,
        qualityValue: 23,
        customFilterChain: 'hqdn3d=1.5:1.5:6:6',
      },
      audio: {
        ...draft.audio,
        bitrateKbps: 256,
      },
    }),
    'nvenc'
  );

  assert.equal(edited.presetStatus, 'custom-pro');
  assert.ok(edited.customizedBranches.includes('video.rateControl'));
  assert.ok(edited.customizedBranches.includes('video.filters'));
  assert.ok(edited.customizedBranches.includes('audio.bitrate'));
  assert.equal(edited.probe.hdrFormat, lead.probe.hdrFormat);

  const reset = applyPresetToJob(edited, edited.basePresetId, 'nvenc');
  assert.equal(reset.presetStatus, 'preset');
  assert.deepEqual(reset.customizedBranches, []);
  assert.equal(reset.video.qualityValue, 19);
  assert.equal(reset.video.customFilterChain, '');
});

test('pre-flight validation flags WebM + H.264 and HDR/SDR mismatch and auto-fix resolves both', () => {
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
    }),
    'nvenc'
  );

  const issues = validateJobAst(broken);
  const ids = issues.map((i) => i.id);
  assert.ok(ids.includes('webm-video-codec'), 'Expected WebM video codec error');
  assert.ok(ids.includes('webm-audio-codec'), 'Expected WebM audio codec error');
  assert.ok(ids.includes('hdr-sdr-mismatch'), 'Expected HDR-to-SDR warning');

  let fixed = applyValidationFix(broken, 'webm-video-codec');
  fixed = applyValidationFix(fixed, 'hdr-sdr-mismatch');

  const remaining = validateJobAst(fixed);
  assert.equal(
    remaining.length,
    0,
    `Expected 0 issues after fixes, found: ${remaining.map((r) => r.id).join(', ')}`
  );

  const vp9Cli = compileJobToCli(fixed);
  assert.ok(vp9Cli.includes('-c:v libvpx-vp9'), 'Expected libvpx-vp9 codec flag');
  assert.ok(vp9Cli.includes('-b:v 0 -crf 30'), 'Expected VP9 constrained quality flags');
  assert.ok(vp9Cli.includes('-cpu-used 2'), 'Expected VP9 cpu-used flag');
  assert.ok(!vp9Cli.includes('-preset p7'), 'VP9 CLI must not emit NVENC-only -preset p7');
});

test('DAG dependency cycle detection prevents self-loops and multi-hop cycles', () => {
  const fixtures = makeTestFixtureJobs();
  const [a, b, c] = fixtures;

  assert.equal(wouldCreateDependencyCycle(fixtures, a.id, a.id), true);
  assert.equal(wouldCreateDependencyCycle(fixtures, b.id, a.id), false);

  const chained = fixtures.map((j) => {
    if (j.id === b.id) return { ...j, dag: { ...j.dag, dependsOnJobId: a.id } };
    if (j.id === c.id) return { ...j, dag: { ...j.dag, dependsOnJobId: b.id } };
    return j;
  });

  assert.equal(wouldCreateDependencyCycle(chained, a.id, c.id), true);
  assert.equal(wouldCreateDependencyCycle(chained, a.id, b.id), true);
  assert.equal(wouldCreateDependencyCycle(chained, c.id, null), false);
});

test('CLI compiler reflects hwaccel, tone-mapping, two-pass loudnorm, burn-in subtitles, and custom filters', () => {
  const [hdrJob] = makeTestFixtureJobs();
  const job = updateJobWithProEdit(
    hdrJob,
    (draft) => ({
      ...draft,
      video: {
        ...draft.video,
        hwAccel: 'nvenc',
        codec: 'h264_nvenc',
        rateControl: 'cq',
        qualityValue: 19,
        toneMap: { enabled: true, algorithm: 'libplacebo', targetColorSpace: 'bt709' },
        customFilterChain: 'unsharp=5:5:0.8',
      },
      audio: {
        ...draft.audio,
        loudness: { enabled: true, twoPass: true, targetI: -14, targetTP: -1.0, lra: 11 },
      },
      subtitles: {
        mode: 'burn-in',
        sourceFile: 'subtitle_file.srt',
        trackIndex: 0,
      },
    }),
    'nvenc'
  );

  const cli = compileJobToCli(job);
  assert.ok(cli.includes('-hwaccel cuda'));
  assert.ok(cli.includes('-c:v h264_nvenc'));
  assert.ok(cli.includes('-cq 19'));
  assert.ok(cli.includes('libplacebo=tonemapping=bt.2446a'));
  assert.ok(cli.includes("subtitles='subtitle_file.srt'"));
  assert.ok(cli.includes('unsharp=5:5:0.8'));
  assert.ok(cli.includes('loudnorm=I=-14:TP=-1:LRA=11:linear=true'));
  assert.ok(cli.includes('-movflags +faststart'));
});

test('EWMA telemetry, ConversionEngineAdapter capabilities, persistence, and Rust serde spec work cleanly', () => {
  const fixtures = makeTestFixtureJobs();
  const est = estimateOutputBytes(fixtures[0]);
  assert.ok(est > 10_000, 'Estimated size should be realistic positive bytes');

  const t1 = updateEwmaMetrics(fixtures[0].telemetry, 2.5, 25, 214, 59.94, est);
  assert.equal(t1.ewmaSpeedX, 2.5);
  assert.ok(t1.etaSeconds !== null && t1.etaSeconds > 0);

  const t2 = updateEwmaMetrics(t1, 3.5, 50, 214, 59.94, est);
  assert.ok(t2.ewmaSpeedX > 2.5 && t2.ewmaSpeedX < 3.5, 'EWMA should smooth speed transitions');
  assert.equal(t2.progressPct, 50);

  assert.equal(browserPhase1Adapter.getCapability(fixtures[0]).mode, 'simulated-dag-pipeline');
  const uploadedImage = { ...fixtures[2], hasBrowserFile: true, container: 'webp' as const };
  assert.equal(browserPhase1Adapter.getCapability(uploadedImage).mode, 'browser-native');

  const runningJobs = fixtures.map((j, idx) =>
    idx === 0 ? { ...j, status: 'Processing' as const } : j
  );
  const raw = serializeWorkbenchState({
    schemaVersion: '1.0.0',
    settings: {
      defaultHwAccel: 'nvenc',
      maxConcurrentJobs: 2,
      outputNamingPattern: '{name}_{preset}.{ext}',
      destinationDir: '~/NTK_Exports',
      phase2TargetOs: 'linux-x86_64',
      autoAnalyzeOnDrop: true,
    },
    jobs: runningJobs,
    selectedJobId: fixtures[0].id,
  });
  const restored = deserializeWorkbenchState(raw);
  assert.ok(restored !== null);
  assert.equal(restored.jobs[0].status, 'Paused');

  const rust = generateRustSpec(fixtures, 'linux-x86_64');
  assert.ok(rust.includes('pub struct ConversionJobState'));
  assert.ok(rust.includes('pub base_preset_id: PresetId'));
  assert.ok(rust.includes('SmallerSize'));
  assert.ok(rust.includes('pub trait NtkBackendExecutor'));
  assert.ok(rust.includes('pub const AST_SCHEMA_VERSION: &str = "1.0.0";'));
});
