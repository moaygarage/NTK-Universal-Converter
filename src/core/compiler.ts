import type { ConversionJobState, HwAccelMode, JobTelemetry } from './types';

function hwAccelFlags(mode: HwAccelMode): string[] {
  switch (mode) {
    case 'nvenc':
      return ['-hwaccel', 'cuda', '-hwaccel_output_format', 'cuda'];
    case 'qsv':
      return ['-hwaccel', 'qsv'];
    case 'amf':
      return ['-hwaccel', 'd3d11va'];
    case 'vaapi':
      return ['-hwaccel', 'vaapi', '-vaapi_device', '/dev/dri/renderD128'];
    case 'mediacodec':
      return ['-hwaccel', 'mediacodec'];
    case 'auto':
      return ['-hwaccel', 'auto'];
    case 'cpu-fallback':
      return [];
  }
}

/**
 * Compiles a ConversionJobState AST into a deterministic CLI pipeline string
 * (FFmpeg for audio/video or ntk-img/ntk-doc for image/document pipelines).
 */
export function compileJobToCli(job: ConversionJobState): string {
  const isImageOrDoc =
    job.probe.mediaKind === 'image' ||
    job.probe.mediaKind === 'document' ||
    job.probe.mediaKind === 'subtitle';

  if (isImageOrDoc && job.video.codec === 'none') {
    const parts = [
      'ntk-core convert',
      `--input "${job.filename}"`,
      `--format ${job.container}`,
      `--quality ${job.imageDoc.quality}`,
    ];
    if (job.imageDoc.stripMetadata) parts.push('--strip-meta');
    if (job.imageDoc.resizeWidth) parts.push(`--resize-w ${job.imageDoc.resizeWidth}`);
    if (job.probe.mediaKind === 'document') {
      parts.push(`--doc-theme ${job.imageDoc.markdownTheme}`);
    }
    parts.push(`--output "${job.outputFilename}"`);
    return parts.join(' ');
  }

  const args: string[] = ['ffmpeg', '-y'];

  // Hardware acceleration flags (only when video encoding is active)
  if (job.video.codec !== 'none' && job.video.codec !== 'copy') {
    args.push(...hwAccelFlags(job.video.hwAccel));
  }

  args.push('-i', `"${job.filename}"`);

  // Video branch
  if (job.video.codec === 'none') {
    args.push('-vn');
  } else {
    args.push('-c:v', job.video.codec);

    if (job.video.codec !== 'copy') {
      if (job.video.rateControl === 'crf') {
        if (job.video.codec === 'libvpx-vp9') {
          args.push('-b:v', '0', '-crf', String(job.video.qualityValue));
        } else {
          args.push('-crf', String(job.video.qualityValue));
        }
      } else if (job.video.rateControl === 'cq') {
        args.push('-rc', 'vbr', '-cq', String(job.video.qualityValue));
      } else if (job.video.rateControl === 'vbr') {
        args.push(
          '-b:v',
          `${job.video.bitrateKbps}k`,
          '-maxrate',
          `${Math.round(job.video.bitrateKbps * 1.35)}k`,
          '-bufsize',
          `${Math.round(job.video.bitrateKbps * 2)}k`
        );
      } else if (job.video.rateControl === 'cbr') {
        args.push(
          '-b:v',
          `${job.video.bitrateKbps}k`,
          '-minrate',
          `${job.video.bitrateKbps}k`,
          '-maxrate',
          `${job.video.bitrateKbps}k`,
          '-bufsize',
          `${job.video.bitrateKbps}k`
        );
      }

      if (job.video.codec === 'libvpx-vp9') {
        args.push('-cpu-used', '2', '-row-mt', '1');
      } else if (job.video.codec === 'libsvtav1') {
        const av1Preset = job.video.encoderPreset.startsWith('p') ? '6' : '5';
        args.push('-preset', av1Preset);
      } else if (job.video.encoderPreset && job.video.codec !== 'prores_ks') {
        const isNvencCodec = job.video.codec === 'h264_nvenc' || job.video.codec === 'hevc_nvenc';
        const effectivePreset =
          !isNvencCodec && job.video.encoderPreset.startsWith('p')
            ? job.video.encoderPreset === 'p7'
              ? 'slow'
              : 'medium'
            : job.video.encoderPreset;
        args.push('-preset', effectivePreset);
      }

      if (job.video.fps) {
        args.push('-r', String(job.video.fps));
      }

      // Build -vf filter graph
      const vfParts: string[] = [];
      if (job.video.maxWidth && job.video.maxHeight) {
        vfParts.push(
          `scale='min(${job.video.maxWidth},iw)':'min(${job.video.maxHeight},ih)':force_original_aspect_ratio=decrease`
        );
      }
      if (job.video.toneMap.enabled) {
        if (job.video.toneMap.algorithm === 'libplacebo') {
          vfParts.push(
            'libplacebo=tonemapping=bt.2446a:colorspace=bt709:color_primaries=bt709:color_trc=bt709'
          );
        } else if (job.video.toneMap.algorithm === 'zimg') {
          vfParts.push(
            'zscale=t=linear:npl=100,format=gbrpf32le,tonemap=mobius:desat=0,zscale=p=bt709:t=bt709:m=bt709'
          );
        } else {
          vfParts.push('zscale=t=linear,tonemap=hable,zscale=m=bt709');
        }
      }
      vfParts.push(`format=${job.video.pixelFormat}`);

      if (job.subtitles.mode === 'burn-in') {
        const subSrc = job.subtitles.sourceFile.trim() || 'subtitle_file.srt';
        vfParts.push(`subtitles='${subSrc}'`);
      }

      // Append DAG custom filter nodes
      for (const node of job.dag.nodes) {
        if (
          node.kind === 'filter' &&
          node.enabled &&
          node.filterOp &&
          node.filterOp !== 'tonemap' &&
          node.filterOp !== 'subtitles'
        ) {
          vfParts.push(node.filterOp);
        }
      }

      if (job.video.customFilterChain.trim()) {
        vfParts.push(job.video.customFilterChain.trim());
      }

      if (vfParts.length > 0) {
        args.push('-vf', `"${vfParts.join(',')}"`);
      }
    }
  }

  // Audio branch
  if (job.audio.codec === 'none') {
    args.push('-an');
  } else {
    args.push('-c:a', job.audio.codec);
    if (job.audio.codec !== 'copy' && job.audio.codec !== 'flac' && job.audio.codec !== 'pcm_s16le') {
      args.push('-b:a', `${job.audio.bitrateKbps}k`);
    }
    if (job.audio.channels) {
      args.push('-ac', String(job.audio.channels));
    }
    if (job.audio.sampleRate) {
      args.push('-ar', String(job.audio.sampleRate));
    }
    if (job.audio.loudness.enabled) {
      const { targetI, targetTP, lra, twoPass } = job.audio.loudness;
      const passFlag = twoPass ? ':linear=true:print_format=json' : '';
      args.push('-af', `"loudnorm=I=${targetI}:TP=${targetTP}:LRA=${lra}${passFlag}"`);
    }
  }

  // Sidecar subtitle export note
  if (job.subtitles.mode === 'sidecar-srt') {
    args.push('-map', '0:s:0?', '-c:s', 'srt');
  } else if (job.subtitles.mode === 'sidecar-vtt') {
    args.push('-map', '0:s:0?', '-c:s', 'webvtt');
  }

  // Container muxing flags
  if (job.container === 'mp4' && job.video.faststart) {
    args.push('-movflags', '+faststart');
  }

  // Chunking / DAG parallelization hint
  if (job.dag.chunkStrategy !== 'none') {
    args.push(
      '#',
      `dag-chunks=${job.dag.chunkStrategy}:${job.dag.chunkDurationSec}s`,
      `workers=${job.dag.maxParallelWorkers}`
    );
  }

  args.push(`"${job.outputFilename}"`);
  return args.join(' ');
}

/**
 * Estimates output file size in bytes from the AST and source probe metadata.
 */
export function estimateOutputBytes(job: ConversionJobState): number {
  const srcBytes = Math.max(job.probe.fileSizeBytes, 1024);

  if (job.probe.mediaKind === 'image') {
    const qualityFactor = Math.max(0.12, job.imageDoc.quality / 100);
    const fmtRatio: Record<string, number> = {
      avif: 0.22,
      webp: 0.34,
      jpg: 0.42,
      png: 0.92,
      gif: 0.65,
      svg: 0.18,
    };
    const ratio = (fmtRatio[job.container] ?? 0.5) * qualityFactor;
    return Math.max(2048, Math.round(srcBytes * ratio));
  }

  if (job.probe.mediaKind === 'document' || job.probe.mediaKind === 'subtitle') {
    const ratio = job.container === 'pdf' ? 1.85 : 0.9;
    return Math.max(1024, Math.round(srcBytes * ratio));
  }

  const duration = Math.max(job.probe.durationSec, 1);

  // Audio bitrate contribution
  const audioKbps =
    job.audio.codec === 'none'
      ? 0
      : job.audio.codec === 'flac'
      ? 950
      : job.audio.codec === 'pcm_s16le'
      ? 1536
      : job.audio.bitrateKbps || 192;

  // Video bitrate contribution
  let videoKbps = 0;
  if (job.video.codec === 'copy') {
    return srcBytes;
  } else if (job.video.codec !== 'none') {
    if (job.video.rateControl === 'vbr' || job.video.rateControl === 'cbr') {
      videoKbps = job.video.bitrateKbps;
    } else {
      // Estimate bitrate from resolution, codec efficiency, and CRF/CQ
      const effW = Math.min(job.probe.width ?? 1920, job.video.maxWidth ?? 3840);
      const effH = Math.min(job.probe.height ?? 1080, job.video.maxHeight ?? 2160);
      const pixelRatio = (effW * effH) / (1920 * 1080);
      const fpsRatio = (job.video.fps ?? job.probe.fps ?? 30) / 30;
      const codecEfficiency =
        job.video.codec === 'libsvtav1'
          ? 0.52
          : job.video.codec === 'libx265' || job.video.codec === 'hevc_nvenc'
          ? 0.65
          : job.video.codec === 'libvpx-vp9'
          ? 0.68
          : job.video.codec === 'prores_ks'
          ? 14.0
          : 1.0;

      // CRF 20 baseline ~ 8500 kbps for 1080p30 H.264; every +6 CRF halves bitrate
      const crfFactor = Math.pow(2, (20 - job.video.qualityValue) / 6);
      videoKbps = Math.max(350, 8500 * pixelRatio * Math.sqrt(fpsRatio) * codecEfficiency * crfFactor);
    }
  }

  const totalKbps = videoKbps + audioKbps;
  const bytes = Math.round(((totalKbps * 1000) / 8) * duration);
  return Math.max(8192, bytes);
}

/**
 * Exponentially Weighted Moving Average (EWMA) update for live conversion speed & ETA.
 */
export function updateEwmaMetrics(
  prev: JobTelemetry,
  instantSpeedX: number,
  nextProgressPct: number,
  durationSec: number,
  sourceFps: number,
  estimatedBytes: number,
  alpha = 0.28
): JobTelemetry {
  const clampedPct = Math.min(100, Math.max(0, nextProgressPct));
  const safeSpeed = Math.max(0.1, instantSpeedX);
  const ewmaSpeedX =
    prev.ewmaSpeedX <= 0 ? safeSpeed : alpha * safeSpeed + (1 - alpha) * prev.ewmaSpeedX;

  const ewmaFps = sourceFps > 0 ? Math.round(sourceFps * ewmaSpeedX) : 0;
  const remainingFraction = Math.max(0, (100 - clampedPct) / 100);
  const effectiveDuration = Math.max(durationSec, 8);
  const etaSeconds =
    clampedPct >= 100 ? 0 : Math.max(1, Math.round((effectiveDuration * remainingFraction) / ewmaSpeedX));

  return {
    ...prev,
    progressPct: Number(clampedPct.toFixed(1)),
    ewmaSpeedX: Number(ewmaSpeedX.toFixed(2)),
    ewmaFps,
    etaSeconds,
    processedBytes: Math.round(estimatedBytes * (clampedPct / 100)),
  };
}

export function formatBytes(bytes: number): string {
  if (!Number.isFinite(bytes) || bytes <= 0) return '0 B';
  const units = ['B', 'KB', 'MB', 'GB', 'TB'];
  const exp = Math.min(Math.floor(Math.log(bytes) / Math.log(1024)), units.length - 1);
  const val = bytes / Math.pow(1024, exp);
  return `${val >= 100 ? val.toFixed(0) : val >= 10 ? val.toFixed(1) : val.toFixed(2)} ${units[exp]}`;
}

export function formatDuration(seconds: number | null): string {
  if (seconds === null || !Number.isFinite(seconds) || seconds <= 0) return '—';
  const hrs = Math.floor(seconds / 3600);
  const mins = Math.floor((seconds % 3600) / 60);
  const secs = Math.floor(seconds % 60);
  if (hrs > 0) {
    return `${hrs}h ${String(mins).padStart(2, '0')}m ${String(secs).padStart(2, '0')}s`;
  }
  if (mins > 0) {
    return `${mins}m ${String(secs).padStart(2, '0')}s`;
  }
  return `${secs}s`;
}

/**
 * Generates an idiomatic Phase 2 Rust (`serde` + `ntk-core`) specification
 * matching the canonical ConversionJobState AST schemaVersion 1.0.0.
 */
export function generateRustSpec(jobs: ConversionJobState[], targetOs: string): string {
  const leadJob = jobs[0];
  const leadJson = leadJob ? JSON.stringify(leadJob.id) : '"none"';
  return `//! NTK Universal Converter — Phase 2 Native Rust Specification
//! Generated from Phase 1 Web Workbench (schemaVersion = "1.0.0")
//! Target Platform Profile: ${targetOs}
//! Crates: ntk-core, serde, tokio, thiserror

use serde::{Deserialize, Serialize};
use std::path::PathBuf;

pub const AST_SCHEMA_VERSION: &str = "1.0.0";

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct ConversionJobState {
    pub schema_version: String,
    pub id: String,
    pub filename: String,
    pub source_path: PathBuf,
    pub output_filename: String,
    pub destination_dir: PathBuf,
    pub base_preset_id: PresetId,
    pub preset_status: PresetStatus,
    pub customized_branches: Vec<String>,
    pub container: ContainerFormat,
    pub video: VideoEncodingSpec,
    pub audio: AudioEncodingSpec,
    pub subtitles: SubtitleSpec,
    pub dag: DagExecutionSpec,
    pub probe: MediaProbeMetadata,
}

#[derive(Debug, Clone, Copy, Serialize, Deserialize, PartialEq, Eq)]
#[serde(rename_all = "kebab-case")]
pub enum PresetId {
    WebYoutube,
    WhatsappPhone,
    SmallerSize,
    HighQualityArchive,
    AudioOnlyMp3,
    ImageDocConvert,
}

#[derive(Debug, Clone, Copy, Serialize, Deserialize, PartialEq, Eq)]
#[serde(rename_all = "kebab-case")]
pub enum PresetStatus {
    Preset,
    CustomPro,
}

#[derive(Debug, Clone, Copy, Serialize, Deserialize, PartialEq, Eq)]
#[serde(rename_all = "lowercase")]
pub enum ContainerFormat {
    Mp4, Mkv, Webm, Mov, Mp3, M4a, Flac, Png, Jpg, Webp, Avif, Gif, Svg, Pdf, Txt, Md,
}

#[derive(Debug, Clone, Copy, Serialize, Deserialize, PartialEq, Eq)]
#[serde(rename_all = "kebab-case")]
pub enum HwAccelMode {
    Auto, Nvenc, Qsv, Amf, Vaapi, Mediacodec, CpuFallback,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct VideoEncodingSpec {
    pub codec: String,
    pub profile: String,
    pub hw_accel: HwAccelMode,
    pub rate_control: String,
    pub quality_value: u8,
    pub bitrate_kbps: u32,
    pub encoder_preset: String,
    pub max_width: Option<u32>,
    pub max_height: Option<u32>,
    pub pixel_format: String,
    pub fps: Option<f32>,
    pub faststart: bool,
    pub tone_map: ToneMapSpec,
    pub custom_filter_chain: String,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct ToneMapSpec {
    pub enabled: bool,
    pub algorithm: String,
    pub target_color_space: String,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct AudioEncodingSpec {
    pub codec: String,
    pub channels: Option<u8>,
    pub sample_rate: Option<u32>,
    pub bitrate_kbps: u32,
    pub loudness: LoudnessSpec,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct LoudnessSpec {
    pub enabled: bool,
    pub two_pass: bool,
    pub target_i: f32,
    pub target_tp: f32,
    pub lra: f32,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct SubtitleSpec {
    pub mode: String,
    pub source_file: String,
    pub track_index: usize,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct DagExecutionSpec {
    pub chunk_strategy: String,
    pub chunk_duration_sec: u32,
    pub max_parallel_workers: usize,
    pub depends_on_job_id: Option<String>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct MediaProbeMetadata {
    pub media_kind: String,
    pub container: String,
    pub file_size_bytes: u64,
    pub duration_sec: f64,
    pub is_hdr: bool,
    pub color_space: String,
}

/// Core Phase 2 execution trait implemented by native Windows/Linux/Android backends.
pub trait NtkBackendExecutor {
    type Error;

    fn validate_ast(&self, job: &ConversionJobState) -> Result<(), Self::Error>;
    fn compile_ffmpeg_args(&self, job: &ConversionJobState) -> Vec<String>;
    fn execute_dag(&self, batch: &[ConversionJobState]) -> Result<(), Self::Error>;
}

/// Example manifest deserialization entrypoint for batch (${jobs.length} jobs, lead id: ${leadJson})
pub fn load_batch_manifest(json_payload: &str) -> Result<Vec<ConversionJobState>, serde_json::Error> {
    let jobs: Vec<ConversionJobState> = serde_json::from_str(json_payload)?;
    for job in &jobs {
        assert_eq!(job.schema_version, AST_SCHEMA_VERSION, "Unsupported AST schema");
    }
    Ok(jobs)
}
`;
}
