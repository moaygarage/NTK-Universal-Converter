import type { ConversionJobState, ValidationIssue } from './types';

const VIDEO_CONTAINERS = new Set(['mp4', 'mkv', 'webm', 'mov']);
const AUDIO_CONTAINERS = new Set(['mp3', 'm4a', 'flac', 'wav', 'opus']);
const IMAGE_DOC_CONTAINERS = new Set([
  'png',
  'jpg',
  'webp',
  'avif',
  'gif',
  'svg',
  'pdf',
  'txt',
  'md',
  'srt',
  'vtt',
  'ass',
]);

/**
 * Pre-Flight Compatibility Validation Engine (AST v2.0.0).
 * Inspects container/codec pairs, HDR/SDR color integrity, trim bounds,
 * compressor target-size feasibility, URL source validity, and hardware mismatches.
 */
export function validateJobAst(job: ConversionJobState): ValidationIssue[] {
  const issues: ValidationIssue[] = [];

  // 0. URL stream source must have a valid HTTP(S) URL
  if (job.source.kind === 'url-stream') {
    let urlValid = false;
    if (job.source.url) {
      try {
        const u = new URL(job.source.url);
        urlValid = u.protocol === 'http:' || u.protocol === 'https:';
      } catch {
        urlValid = false;
      }
    }
    if (!urlValid) {
      issues.push({
        id: 'invalid-source-url',
        severity: 'error',
        code: 'INVALID_SOURCE_URL',
        title: 'Invalid or missing media URL',
        description: 'URL stream jobs require a valid http:// or https:// media link.',
        fixLabel: 'Reset URL Field',
      });
    }
  }

  // 1. WebM strictly supports VP8/VP9/AV1 video and Opus/Vorbis audio
  if (job.container === 'webm') {
    if (
      job.video.codec !== 'none' &&
      job.video.codec !== 'libvpx-vp9' &&
      job.video.codec !== 'libsvtav1'
    ) {
      issues.push({
        id: 'webm-video-codec',
        severity: 'error',
        code: 'CONTAINER_CODEC_MISMATCH',
        title: `Invalid WebM video codec (${job.video.codec})`,
        description:
          'WebM containers only support VP9 or AV1 video streams. H.264/HEVC/ProRes will fail muxing.',
        fixLabel: 'Switch to VP9 + Opus',
      });
    }
    if (job.audio.codec !== 'none' && job.audio.codec !== 'libopus') {
      issues.push({
        id: 'webm-audio-codec',
        severity: 'error',
        code: 'CONTAINER_AUDIO_MISMATCH',
        title: `Incompatible WebM audio codec (${job.audio.codec})`,
        description: 'WebM requires Opus or Vorbis audio. Switch audio codec to libopus.',
        fixLabel: 'Use Opus Audio',
      });
    }
  }

  // 2. MP4 cannot mux ProRes or uncompressed PCM cleanly for universal playback
  if (job.container === 'mp4') {
    if (job.video.codec === 'prores_ks') {
      issues.push({
        id: 'mp4-prores',
        severity: 'error',
        code: 'CONTAINER_CODEC_MISMATCH',
        title: 'ProRes is not supported in MP4',
        description:
          'Apple ProRes requires a QuickTime (.mov) or Matroska (.mkv) container.',
        fixLabel: 'Switch Container to .mov',
      });
    }
    if (job.audio.codec === 'flac' || job.audio.codec === 'pcm_s16le') {
      issues.push({
        id: 'mp4-lossless-audio',
        severity: 'warning',
        code: 'MP4_PLAYBACK_WARNING',
        title: `Lossless ${job.audio.codec.toUpperCase()} inside MP4`,
        description:
          'Many web browsers and mobile players reject PCM/FLAC in MP4. Use AAC or switch to MKV.',
        fixLabel: 'Switch Audio to AAC',
      });
    }
  }

  // 3. Audio-only container paired with an active video codec
  if (AUDIO_CONTAINERS.has(job.container) && job.video.codec !== 'none') {
    issues.push({
      id: 'audio-container-has-video',
      severity: 'error',
      code: 'STREAM_TYPE_CONFLICT',
      title: `Video codec enabled for audio-only .${job.container}`,
      description: `Container .${job.container} cannot carry a video stream (${job.video.codec}). Disable video stream.`,
      fixLabel: 'Set Video Codec to None',
    });
  }

  // 4. MP3 container requires libmp3lame
  if (job.container === 'mp3' && job.audio.codec !== 'libmp3lame') {
    issues.push({
      id: 'mp3-audio-codec',
      severity: 'error',
      code: 'CONTAINER_AUDIO_MISMATCH',
      title: `MP3 container requires MP3 encoder (found ${job.audio.codec})`,
      description: 'An .mp3 output file must use libmp3lame.',
      fixLabel: 'Use libmp3lame',
    });
  }

  // 5. FLAC container requires flac codec
  if (job.container === 'flac' && job.audio.codec !== 'flac') {
    issues.push({
      id: 'flac-audio-codec',
      severity: 'error',
      code: 'CONTAINER_AUDIO_MISMATCH',
      title: `FLAC container requires flac encoder (found ${job.audio.codec})`,
      description: 'A .flac output file must use the flac audio codec.',
      fixLabel: 'Use FLAC Codec',
    });
  }

  // 6. HDR source -> 8-bit SDR pixel format without HDR-to-SDR Tone-Mapping
  if (
    VIDEO_CONTAINERS.has(job.container) &&
    job.video.codec !== 'none' &&
    job.video.codec !== 'copy' &&
    job.probe.isHdr &&
    (job.video.pixelFormat === 'yuv420p' || job.video.pixelFormat === 'yuv422p') &&
    !job.video.toneMap.enabled
  ) {
    issues.push({
      id: 'hdr-sdr-mismatch',
      severity: 'warning',
      code: 'HDR_SDR_COLOR_CLIPPING',
      title: 'HDR source to 8-bit SDR without tone-mapping',
      description: `Source is ${job.probe.hdrFormat ?? '10-bit HDR'} (${job.probe.colorSpace}), but target is 8-bit ${job.video.pixelFormat} with tone-mapping off. Colors will appear washed out.`,
      fixLabel: 'Enable libplacebo Tone-Map',
    });
  }

  // 7. Stream copy cannot be combined with video filters, crop/rotate, watermark, or subtitle burn-in
  const hasGeometryFilters =
    job.edit.cropAspect !== 'none' ||
    job.edit.rotation !== 0 ||
    job.edit.flipHorizontal ||
    job.edit.flipVertical;

  if (
    job.video.codec === 'copy' &&
    (job.video.toneMap.enabled ||
      job.subtitles.mode === 'burn-in' ||
      job.watermark.enabled ||
      hasGeometryFilters ||
      job.video.customFilterChain.trim().length > 0)
  ) {
    issues.push({
      id: 'copy-with-filters',
      severity: 'error',
      code: 'COPY_FILTER_CONFLICT',
      title: 'Stream copy (-c:v copy) cannot apply video filters or overlays',
      description:
        'Tone-mapping, crop/rotate, watermark, subtitle burn-in, or custom -vf filters require re-encoding.',
      fixLabel: 'Switch to libx264',
    });
  }

  // 8. NVENC codec selected while Hardware Acceleration is CPU Fallback
  if (
    (job.video.codec === 'h264_nvenc' || job.video.codec === 'hevc_nvenc') &&
    job.video.hwAccel === 'cpu-fallback'
  ) {
    issues.push({
      id: 'nvenc-cpu-mismatch',
      severity: 'warning',
      code: 'HWACCEL_CODEC_MISMATCH',
      title: 'NVENC codec selected with CPU fallback mode',
      description:
        'Using h264_nvenc/hevc_nvenc requires CUDA/NVENC hardware acceleration, or switch to libx264/libx265.',
      fixLabel: 'Enable NVENC (CUDA)',
    });
  }

  // 9. Image/document container on audio-only source
  if (
    IMAGE_DOC_CONTAINERS.has(job.container) &&
    job.container !== 'srt' &&
    job.container !== 'vtt' &&
    job.container !== 'ass' &&
    job.probe.mediaKind === 'audio'
  ) {
    issues.push({
      id: 'audio-to-image-invalid',
      severity: 'error',
      code: 'MEDIA_KIND_MISMATCH',
      title: `Cannot convert audio source to .${job.container}`,
      description: 'Audio-only sources require an audio container (.mp3, .m4a, .flac, .wav).',
      fixLabel: 'Switch to .mp3',
    });
  }

  // 10. Trim range sanity check
  if (
    job.edit.trimEnabled &&
    job.edit.endSec !== null &&
    job.edit.endSec <= job.edit.startSec
  ) {
    issues.push({
      id: 'invalid-trim-range',
      severity: 'error',
      code: 'INVALID_TRIM_RANGE',
      title: 'Trim end time must be after start time',
      description: `Trim range (${job.edit.startSec}s -> ${job.edit.endSec}s) has zero or negative duration.`,
      fixLabel: 'Fix Trim Range',
    });
  }

  // 11. Smart Size Compressor target MB feasibility check
  if (
    job.compressor.enabled &&
    job.compressor.mode === 'target-mb' &&
    job.compressor.targetSizeMb !== null &&
    job.probe.durationSec > 0 &&
    job.video.codec !== 'none'
  ) {
    const trimmedDuration =
      job.edit.trimEnabled && job.edit.endSec !== null && job.edit.endSec > job.edit.startSec
        ? job.edit.endSec - job.edit.startSec
        : job.probe.durationSec;
    const totalKbpsBudget = (job.compressor.targetSizeMb * 8192) / Math.max(trimmedDuration, 1);
    const audioKbps = job.audio.codec === 'none' ? 0 : job.audio.bitrateKbps || 128;
    if (totalKbpsBudget - audioKbps < 180) {
      issues.push({
        id: 'compressor-target-too-low',
        severity: 'warning',
        code: 'COMPRESSOR_TARGET_TOO_LOW',
        title: `Target size (${job.compressor.targetSizeMb} MB) leaves minimal video bitrate`,
        description:
          'This file size target is too tight for the clip duration and audio bitrate, which may cause heavy artifacts.',
        fixLabel: 'Auto-Raise Target MB',
      });
    }
  }

  // 12. GIF duration warning (> 20s GIFs get very large)
  if (job.container === 'gif' && job.probe.mediaKind === 'video') {
    const effDur =
      job.edit.trimEnabled && job.edit.endSec !== null && job.edit.endSec > job.edit.startSec
        ? job.edit.endSec - job.edit.startSec
        : job.probe.durationSec;
    if (effDur > 20) {
      issues.push({
        id: 'gif-duration-warning',
        severity: 'warning',
        code: 'GIF_DURATION_WARNING',
        title: `Long GIF clip (${Math.round(effDur)}s) will produce a large file`,
        description: 'Trim GIF clips to 10 seconds or less for crisp web playback and smaller size.',
        fixLabel: 'Trim to 8 Seconds',
      });
    }
  }

  // 13. Lossless cut/join segments sanity check
  if (job.edit.losslessCutJoin.enabled) {
    const badSeg = job.edit.losslessCutJoin.segments.find((s) => s.endSec <= s.startSec);
    if (badSeg) {
      issues.push({
        id: 'invalid-lossless-segment',
        severity: 'error',
        code: 'INVALID_CUT_SEGMENT',
        title: `Invalid lossless cut segment "${badSeg.label || badSeg.id}"`,
        description: `Cut segment (${badSeg.startSec}s -> ${badSeg.endSec}s) must end after its start time.`,
        fixLabel: 'Fix Cut Segments',
      });
    }
  }

  // 14. Audio-to-video cover image set while target is audio-only container
  if (
    job.audio.enhance.coverImagePath.trim().length > 0 &&
    AUDIO_CONTAINERS.has(job.container) &&
    job.container !== 'mp3' &&
    job.container !== 'm4a'
  ) {
    issues.push({
      id: 'cover-image-container-mismatch',
      severity: 'warning',
      code: 'COVER_IMAGE_VIDEO_RECOMMENDED',
      title: `Cover image attached for .${job.container} audio output`,
      description:
        'To export an audio-to-video clip with a still cover image, switch output container to .mp4.',
      fixLabel: 'Switch to Audio-to-Video (.mp4)',
    });
  }

  return issues;
}

/**
 * Applies a targeted one-click fix for a specific pre-flight validation issue.
 */
export function applyValidationFix(
  job: ConversionJobState,
  issueId: string
): ConversionJobState {
  switch (issueId) {
    case 'invalid-source-url':
      return {
        ...job,
        source: {
          ...job.source,
          kind: 'local-file',
          url: null,
          download: null,
        },
      };

    case 'webm-video-codec':
      return {
        ...job,
        video: {
          ...job.video,
          codec: 'libvpx-vp9',
          hwAccel: 'cpu-fallback',
          rateControl: 'crf',
          qualityValue: 30,
          encoderPreset: 'medium',
        },
        audio: {
          ...job.audio,
          codec: job.audio.codec === 'none' ? 'none' : 'libopus',
        },
      };

    case 'webm-audio-codec':
      return {
        ...job,
        audio: {
          ...job.audio,
          codec: 'libopus',
        },
      };

    case 'mp4-prores':
      return {
        ...job,
        container: 'mov',
      };

    case 'mp4-lossless-audio':
      return {
        ...job,
        audio: {
          ...job.audio,
          codec: 'aac',
          bitrateKbps: 256,
        },
      };

    case 'audio-container-has-video':
      return {
        ...job,
        video: {
          ...job.video,
          codec: 'none',
        },
      };

    case 'mp3-audio-codec':
      return {
        ...job,
        audio: {
          ...job.audio,
          codec: 'libmp3lame',
        },
      };

    case 'flac-audio-codec':
      return {
        ...job,
        audio: {
          ...job.audio,
          codec: 'flac',
        },
      };

    case 'hdr-sdr-mismatch':
      return {
        ...job,
        video: {
          ...job.video,
          toneMap: {
            ...job.video.toneMap,
            enabled: true,
            algorithm: 'libplacebo',
            targetColorSpace: 'bt709',
          },
        },
      };

    case 'copy-with-filters':
      return {
        ...job,
        video: {
          ...job.video,
          codec: 'libx264',
        },
      };

    case 'nvenc-cpu-mismatch':
      return {
        ...job,
        video: {
          ...job.video,
          hwAccel: 'nvenc',
        },
      };

    case 'audio-to-image-invalid':
      return {
        ...job,
        container: 'mp3',
        video: { ...job.video, codec: 'none' },
        audio: { ...job.audio, codec: 'libmp3lame', bitrateKbps: 320 },
      };

    case 'invalid-trim-range':
      return {
        ...job,
        edit: {
          ...job.edit,
          endSec: job.edit.startSec + Math.min(15, Math.max(5, job.probe.durationSec || 10)),
        },
      };

    case 'compressor-target-too-low': {
      const dur = Math.max(job.probe.durationSec, 10);
      const minSafeMb = Math.max(4, Math.ceil(((650 + (job.audio.bitrateKbps || 128)) * dur) / 8192));
      return {
        ...job,
        compressor: {
          ...job.compressor,
          targetSizeMb: minSafeMb,
        },
      };
    }

    case 'gif-duration-warning':
      return {
        ...job,
        edit: {
          ...job.edit,
          trimEnabled: true,
          startSec: job.edit.startSec,
          endSec: job.edit.startSec + 8,
        },
      };

    case 'invalid-lossless-segment':
      return {
        ...job,
        edit: {
          ...job.edit,
          losslessCutJoin: {
            ...job.edit.losslessCutJoin,
            segments: job.edit.losslessCutJoin.segments.map((s) =>
              s.endSec <= s.startSec ? { ...s, endSec: s.startSec + 10 } : s
            ),
          },
        },
      };

    case 'cover-image-container-mismatch':
      return {
        ...job,
        container: 'mp4',
        video: {
          ...job.video,
          codec: 'libx264',
          pixelFormat: 'yuv420p',
          faststart: true,
        },
        audio: {
          ...job.audio,
          codec: 'aac',
          bitrateKbps: 192,
        },
      };

    default:
      return job;
  }
}

/**
 * Prevents circular job dependencies in the Visual Workflow DAG.
 * Returns true if setting `jobId` to depend on `candidateDepId` would form a cycle.
 */
export function wouldCreateDependencyCycle(
  jobs: ConversionJobState[],
  jobId: string,
  candidateDepId: string | null
): boolean {
  if (!candidateDepId) return false;
  if (candidateDepId === jobId) return true;

  const byId = new Map<string, ConversionJobState>();
  for (const j of jobs) byId.set(j.id, j);

  const visited = new Set<string>();
  let cursor: string | null = candidateDepId;
  while (cursor) {
    if (cursor === jobId) return true;
    if (visited.has(cursor)) return true;
    visited.add(cursor);
    const node = byId.get(cursor);
    cursor = node?.dag.dependsOnJobId ?? null;
  }
  return false;
}
