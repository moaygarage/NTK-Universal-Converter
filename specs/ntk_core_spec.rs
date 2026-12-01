//! NTK Universal Converter — Phase 2 Native Rust Specification
//! Generated from Phase 1 Web Workbench (schemaVersion = "2.0.0")
//! Target Platform Profile: windows-x86_64 | linux-x86_64 | android-arm64
//! Crates: ntk-core, ntk-ingest, serde, serde_json, tokio, thiserror
//!
//! 1:1 Contract Parity with TypeScript AST (`src/core/types.ts`) and
//! `specs/golden_fixtures_v2.json`.

use serde::{Deserialize, Serialize};
use std::path::PathBuf;

pub const AST_SCHEMA_VERSION: &str = "2.0.0";

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct BatchManifestV2 {
    pub schema_version: String,
    pub exported_at: String,
    pub phase: String,
    pub target_runtime: String,
    pub job_count: usize,
    #[serde(default)]
    pub custom_presets: Vec<CustomUserPreset>,
    #[serde(default)]
    pub watch_folder_rules: Vec<WatchFolderRule>,
    pub jobs: Vec<ConversionJobState>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct ConversionJobState {
    pub schema_version: String,
    pub id: String,
    pub filename: String,
    pub source_path: PathBuf,
    pub output_filename: String,
    pub destination_dir: PathBuf,
    #[serde(default)]
    pub thumbnail_tone: String,
    pub source: SourceSpec,
    pub probe: MediaProbeMetadata,
    pub base_preset_id: PresetId,
    pub preset_status: PresetStatus,
    pub customized_branches: Vec<String>,
    pub container: ContainerFormat,
    pub video: VideoEncodingSpec,
    pub compressor: CompressorSpec,
    pub edit: TrimCropRotateSpec,
    pub watermark: WatermarkSpec,
    pub audio: AudioEncodingSpec,
    pub subtitles: SubtitleOpsSpec,
    pub image_doc: ImageBatchSpec,
    pub smart_tools: SmartToolSpec,
    pub dag: DagExecutionSpec,
    pub status: JobStatus,
    pub telemetry: JobTelemetry,
    #[serde(default)]
    pub has_browser_file: Option<bool>,
    #[serde(default)]
    pub staged_media: Vec<StagedMediaRef>,
}

#[derive(Debug, Clone, Copy, Serialize, Deserialize, PartialEq, Eq)]
#[serde(rename_all = "kebab-case")]
pub enum PresetId {
    BestUniversalVideo,
    SmartSizeCompressor,
    FastSocialMobile,
    LosslessArchivalMaster,
    AudioExtractorVoice,
    GifQuickClip,
    ImageBatchConvert,
    UrlMediaDownloader,
}

#[derive(Debug, Clone, Copy, Serialize, Deserialize, PartialEq, Eq)]
#[serde(rename_all = "kebab-case")]
pub enum PresetStatus {
    Preset,
    CustomPro,
}

#[derive(Debug, Clone, Copy, Serialize, Deserialize, PartialEq, Eq)]
pub enum JobStatus {
    Pending,
    Analyzing,
    Processing,
    Paused,
    Completed,
    Failed,
    Cancelled,
}

#[derive(Debug, Clone, Copy, Serialize, Deserialize, PartialEq, Eq)]
#[serde(rename_all = "kebab-case")]
pub enum SourceKind {
    LocalFile,
    UrlStream,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct SourceSpec {
    pub kind: SourceKind,
    pub url: Option<String>,
    pub platform_hint: Option<String>,
    pub is_playlist: bool,
    pub playlist_index: Option<u32>,
    pub playlist_title: Option<String>,
    pub title: Option<String>,
    pub uploader: Option<String>,
    pub available_qualities: Vec<String>,
    pub available_subtitle_langs: Vec<String>,
    pub download: Option<DownloadSpec>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct DownloadSpec {
    pub mode: String,
    pub preferred_quality: String,
    pub format_selector: String,
    pub remux_when_compatible: bool,
    pub subtitle_langs: Vec<String>,
    pub subtitle_action: String,
    pub embed_chapters: bool,
    pub embed_thumbnail: bool,
    pub output_template: String,
    pub concurrent_fragments: u8,
    pub rate_limit_kbps: Option<u32>,
    pub cookies_from_browser: String,
}

#[derive(Debug, Clone, Copy, Serialize, Deserialize, PartialEq, Eq)]
#[serde(rename_all = "lowercase")]
pub enum ContainerFormat {
    Mp4, Mkv, Webm, Mov, Mp3, M4a, Flac, Wav, Opus,
    Png, Jpg, Webp, Avif, Gif, Svg, Pdf, Txt, Md, Srt, Vtt, Ass,
}

#[derive(Debug, Clone, Copy, Serialize, Deserialize, PartialEq, Eq)]
#[serde(rename_all = "kebab-case")]
pub enum HwAccelMode {
    Auto, Nvenc, Qsv, Amf, Vaapi, Mediacodec, CpuFallback,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct SubtitleTrackInfo {
    pub index: usize,
    pub language: String,
    pub codec: String,
    pub title: String,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct MediaProbeMetadata {
    pub media_kind: String,
    pub container: String,
    pub file_size_bytes: u64,
    pub duration_sec: f64,
    pub video_codec: Option<String>,
    pub audio_codec: Option<String>,
    pub width: Option<u32>,
    pub height: Option<u32>,
    pub fps: Option<f32>,
    pub audio_channels: Option<u8>,
    pub audio_sample_rate: Option<u32>,
    pub color_space: String,
    pub bit_depth: u8,
    pub is_hdr: bool,
    pub hdr_format: Option<String>,
    #[serde(default)]
    pub subtitle_tracks: Vec<SubtitleTrackInfo>,
    pub bitrate_kbps: u32,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct CompressorSpec {
    pub enabled: bool,
    pub mode: String,
    pub target_size_mb: Option<f32>,
    pub reduction_percent: u8,
    pub two_pass: bool,
    pub vfr: bool,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct CropBoxSpec {
    pub x: u32,
    pub y: u32,
    pub width: u32,
    pub height: u32,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct LosslessCutSegment {
    pub id: String,
    pub start_sec: f64,
    pub end_sec: f64,
    pub label: String,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct LosslessCutJoinSpec {
    pub enabled: bool,
    pub segments: Vec<LosslessCutSegment>,
    pub merge_input_paths: Vec<PathBuf>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct MediaMetadataEdit {
    pub title: String,
    pub artist: String,
    pub album: String,
    pub strip_all: bool,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct TrimCropRotateSpec {
    pub trim_enabled: bool,
    pub start_sec: f64,
    pub end_sec: Option<f64>,
    pub crop_aspect: String,
    pub crop_box: Option<CropBoxSpec>,
    pub rotation: u16,
    pub flip_horizontal: bool,
    pub flip_vertical: bool,
    pub playback_speed: f32,
    pub metadata: MediaMetadataEdit,
    pub lossless_cut_join: LosslessCutJoinSpec,
    pub gif_fps: u8,
    pub gif_width: u32,
    pub gif_loop: bool,
}

pub type EditSpec = TrimCropRotateSpec;

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct WatermarkSpec {
    pub enabled: bool,
    pub kind: String,
    pub text: String,
    pub image_path: String,
    pub position: String,
    pub opacity: f32,
    pub scale_pct: u8,
    pub margin_px: u32,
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
pub struct AudioEnhanceSpec {
    pub noise_reduction: bool,
    pub noise_floor_db: i16,
    pub vocal_clarity: bool,
    pub vocal_isolation: bool,
    pub de_esser: bool,
    pub cover_image_path: String,
}

pub type AudioToolSpec = AudioEnhanceSpec;

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct AudioEncodingSpec {
    pub codec: String,
    pub channels: Option<u8>,
    pub sample_rate: Option<u32>,
    pub bitrate_kbps: u32,
    pub loudness: LoudnessSpec,
    pub enhance: AudioEnhanceSpec,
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
pub struct ExternalSubtitleTrack {
    pub id: String,
    pub path: PathBuf,
    pub language: String,
    pub label: String,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct SubtitleOpsSpec {
    pub mode: String,
    pub output_format: String,
    pub source_file: String,
    pub track_index: usize,
    pub language: String,
    pub external_tracks: Vec<ExternalSubtitleTrack>,
}

pub type SubtitleToolSpec = SubtitleOpsSpec;

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct ImageBatchSpec {
    pub quality: u8,
    pub strip_metadata: bool,
    pub resize_width: Option<u32>,
    pub resize_height: Option<u32>,
    pub maintain_aspect: bool,
    pub pdf_page_size: String,
    pub markdown_theme: String,
}

pub type ImageToolSpec = ImageBatchSpec;

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct AutoTranscribeSpec {
    pub enabled: bool,
    pub language: String,
    pub output_format: String,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct RecorderProfileSpec {
    pub enabled: bool,
    pub source: String,
    pub fps: u16,
    pub include_system_audio: bool,
    pub include_mic: bool,
}

pub type CaptureProfileSpec = RecorderProfileSpec;

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct TtsVoiceSpec {
    pub enabled: bool,
    pub voice: String,
    pub language: String,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct SmartToolSpec {
    pub watermark_cleanup: bool,
    pub background_removal: bool,
    pub restoration_colorize: bool,
    pub scene_detection: bool,
    pub ai_upscale: String,
    pub auto_transcribe: AutoTranscribeSpec,
    pub tts_voice: TtsVoiceSpec,
    pub capture_profile: RecorderProfileSpec,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct WatchFolderRule {
    pub id: String,
    pub name: String,
    pub watch_dir: PathBuf,
    pub output_dir: PathBuf,
    pub file_glob: String,
    pub target_preset_id: PresetId,
    pub custom_preset_id: Option<String>,
    pub delete_source_on_success: bool,
    pub enabled: bool,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct DagPipelineNode {
    pub id: String,
    pub kind: String,
    pub label: String,
    pub detail: String,
    pub filter_op: Option<String>,
    pub enabled: bool,
    pub removable: bool,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct DagExecutionSpec {
    pub chunk_strategy: String,
    pub chunk_duration_sec: u32,
    pub max_parallel_workers: usize,
    pub depends_on_job_id: Option<String>,
    pub nodes: Vec<DagPipelineNode>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct JobLogEntry {
    pub id: String,
    pub timestamp: String,
    pub level: String,
    pub message: String,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct JobTelemetry {
    pub progress_pct: f32,
    pub active_stage_id: Option<String>,
    pub active_stage_label: String,
    pub ewma_speed_x: f32,
    pub ewma_fps: u32,
    pub eta_seconds: Option<u64>,
    pub processed_bytes: u64,
    pub download_speed_mbps: Option<f32>,
    pub started_at: Option<u64>,
    pub completed_at: Option<u64>,
    pub error_message: Option<String>,
    #[serde(default)]
    pub logs: Vec<JobLogEntry>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct ValidationIssue {
    pub id: String,
    pub severity: String,
    pub code: String,
    pub title: String,
    pub description: String,
    pub fix_label: String,
}

#[derive(Debug, Clone, Copy, Serialize, Deserialize, PartialEq, Eq)]
#[serde(rename_all = "kebab-case")]
pub enum DeleteMode {
    HistoryOnly,
    HistoryAndFile,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct StagedMediaRef {
    pub id: String,
    pub role: String,
    pub backend: String,
    pub label: String,
    pub byte_size: u64,
    pub created_at: u64,
    #[serde(default)]
    pub object_url: Option<String>,
    #[serde(default)]
    pub storage_key: Option<String>,
    #[serde(default)]
    pub native_path: Option<PathBuf>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct CleanupPolicySpec {
    pub auto_clear_completed: bool,
    pub auto_clear_delay_sec: u32,
    pub auto_clear_failed: bool,
    pub auto_cleanup_temp_files: bool,
    pub max_temp_age_hours: u32,
    pub max_storage_mb: u32,
    pub retain_outputs: bool,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct CustomUserPreset {
    pub id: String,
    pub name: String,
    pub description: String,
    pub created_at: String,
    pub base_preset_id: PresetId,
    pub container: ContainerFormat,
    pub video: VideoEncodingSpec,
    pub compressor: CompressorSpec,
    pub edit: TrimCropRotateSpec,
    pub watermark: WatermarkSpec,
    pub audio: AudioEncodingSpec,
    pub subtitles: SubtitleOpsSpec,
    pub image_doc: ImageBatchSpec,
    pub smart_tools: SmartToolSpec,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct WorkbenchSettings {
    pub default_hw_accel: HwAccelMode,
    pub max_concurrent_jobs: usize,
    pub output_naming_pattern: String,
    pub destination_dir: PathBuf,
    pub phase2_target_os: String,
    pub auto_analyze_on_drop: bool,
    pub cleanup_policy: CleanupPolicySpec,
}

/// Core Phase 2 execution trait implemented by native Windows/Linux (Tauri v2)
/// and Android (Kotlin/UniFFI) backends. Mirrors TypeScript `ConversionEngineAdapter`.
pub trait NtkBackendExecutor {
    type Error;

    fn probe_local_file(&self, path: &PathBuf) -> Result<MediaProbeMetadata, Self::Error>;
    fn inspect_url(&self, url: &str) -> Result<SourceSpec, Self::Error>;
    fn validate_ast(&self, job: &ConversionJobState) -> Result<Vec<ValidationIssue>, Self::Error>;
    fn download_stream(&self, job: &ConversionJobState) -> Result<PathBuf, Self::Error>;
    fn compile_ffmpeg_args(&self, job: &ConversionJobState) -> Vec<String>;
    fn enqueue_job(&self, job: &ConversionJobState) -> Result<(), Self::Error>;
    fn cancel_job(&self, job_id: &str) -> Result<(), Self::Error>;
    fn execute_dag(&self, batch: &[ConversionJobState]) -> Result<(), Self::Error>;
    fn delete_job_media(&self, job: &ConversionJobState, mode: DeleteMode) -> Result<u64, Self::Error>;
    fn purge_temp_storage(&self, policy: &CleanupPolicySpec) -> Result<u64, Self::Error>;
    fn register_watch_folder(&self, rule: &WatchFolderRule) -> Result<(), Self::Error>;
}

/// Deserializes a BatchManifestV2 (such as `specs/golden_fixtures_v2.json`, 7 jobs, lead id: "fixture-local-video-4k-hdr")
pub fn load_batch_manifest(json_payload: &str) -> Result<BatchManifestV2, serde_json::Error> {
    let manifest: BatchManifestV2 = serde_json::from_str(json_payload)?;
    assert_eq!(manifest.schema_version, AST_SCHEMA_VERSION, "Unsupported manifest schema");
    for job in &manifest.jobs {
        assert_eq!(job.schema_version, AST_SCHEMA_VERSION, "Unsupported job AST schema");
    }
    Ok(manifest)
}

/// Deserializes a raw JSON array of ConversionJobState entries.
pub fn load_jobs_array(json_payload: &str) -> Result<Vec<ConversionJobState>, serde_json::Error> {
    let jobs: Vec<ConversionJobState> = serde_json::from_str(json_payload)?;
    for job in &jobs {
        assert_eq!(job.schema_version, AST_SCHEMA_VERSION, "Unsupported AST schema");
    }
    Ok(jobs)
}
