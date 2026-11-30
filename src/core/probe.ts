import type { ConversionJobState, MediaKind, MediaProbeMetadata } from './types';
import { compileJobToCli } from './compiler';

const VIDEO_EXTS = new Set(['mp4', 'mov', 'mkv', 'webm', 'avi', 'm4v', 'braw', 'ts', 'mts']);
const AUDIO_EXTS = new Set(['mp3', 'wav', 'flac', 'aac', 'm4a', 'ogg', 'opus', 'aiff']);
const IMAGE_EXTS = new Set(['png', 'jpg', 'jpeg', 'webp', 'avif', 'gif', 'svg', 'bmp', 'tiff']);
const SUBTITLE_EXTS = new Set(['srt', 'vtt', 'ass', 'ssa']);
const DOC_EXTS = new Set(['pdf', 'md', 'markdown', 'txt', 'csv', 'json']);

export function detectExtension(filename: string): string {
  const idx = filename.lastIndexOf('.');
  return idx >= 0 ? filename.slice(idx + 1).toLowerCase() : 'bin';
}

export function classifyMediaKind(filename: string, mimeType: string): MediaKind {
  const ext = detectExtension(filename);
  if (mimeType.startsWith('video/') || VIDEO_EXTS.has(ext)) return 'video';
  if (mimeType.startsWith('audio/') || AUDIO_EXTS.has(ext)) return 'audio';
  if (mimeType.startsWith('image/') || IMAGE_EXTS.has(ext)) return 'image';
  if (SUBTITLE_EXTS.has(ext)) return 'subtitle';
  if (DOC_EXTS.has(ext) || mimeType.startsWith('text/') || mimeType === 'application/pdf') {
    return 'document';
  }
  return 'video';
}

function readImageDimensions(file: File): Promise<{ width: number; height: number } | null> {
  return new Promise((resolve) => {
    const url = URL.createObjectURL(file);
    const img = new Image();
    img.onload = () => {
      URL.revokeObjectURL(url);
      resolve({ width: img.naturalWidth, height: img.naturalHeight });
    };
    img.onerror = () => {
      URL.revokeObjectURL(url);
      resolve(null);
    };
    img.src = url;
  });
}

function readAvMetadata(
  file: File,
  kind: 'video' | 'audio'
): Promise<{ durationSec: number; width: number | null; height: number | null } | null> {
  return new Promise((resolve) => {
    const url = URL.createObjectURL(file);
    const el = document.createElement(kind);
    el.preload = 'metadata';
    const timeout = window.setTimeout(() => {
      URL.revokeObjectURL(url);
      resolve(null);
    }, 1500);

    el.onloadedmetadata = () => {
      window.clearTimeout(timeout);
      const durationSec = Number.isFinite(el.duration) ? Math.round(el.duration) : 60;
      const width = kind === 'video' ? (el as HTMLVideoElement).videoWidth || null : null;
      const height = kind === 'video' ? (el as HTMLVideoElement).videoHeight || null : null;
      URL.revokeObjectURL(url);
      resolve({ durationSec, width, height });
    };
    el.onerror = () => {
      window.clearTimeout(timeout);
      URL.revokeObjectURL(url);
      resolve(null);
    };
    el.src = url;
  });
}

/**
 * Inspects a browser-dropped File using native DOM decoders where available
 * and deterministic container/codec heuristics for professional raw/unplayable formats.
 */
export async function probeUploadedFile(file: File): Promise<MediaProbeMetadata> {
  const ext = detectExtension(file.name);
  const kind = classifyMediaKind(file.name, file.type);

  if (kind === 'image') {
    const dims = await readImageDimensions(file);
    return {
      mediaKind: 'image',
      container: ext,
      fileSizeBytes: file.size || 240_000,
      durationSec: 0,
      videoCodec: ext,
      audioCodec: null,
      width: dims?.width ?? 1920,
      height: dims?.height ?? 1080,
      fps: null,
      audioChannels: null,
      audioSampleRate: null,
      colorSpace: 'sRGB',
      bitDepth: 8,
      isHdr: false,
      hdrFormat: null,
      subtitleTracks: [],
      bitrateKbps: 0,
    };
  }

  if (kind === 'document' || kind === 'subtitle') {
    return {
      mediaKind: kind,
      container: ext,
      fileSizeBytes: file.size || 4096,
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
      subtitleTracks:
        kind === 'subtitle'
          ? [{ index: 0, language: 'eng', codec: ext, title: file.name }]
          : [],
      bitrateKbps: 0,
    };
  }

  if (kind === 'audio') {
    const av = await readAvMetadata(file, 'audio');
    const duration = av?.durationSec ?? Math.max(15, Math.round(file.size / 32_000));
    const bitrateKbps = Math.round(((file.size * 8) / Math.max(duration, 1)) / 1000) || 320;
    return {
      mediaKind: 'audio',
      container: ext,
      fileSizeBytes: file.size,
      durationSec: duration,
      videoCodec: null,
      audioCodec:
        ext === 'wav'
          ? 'pcm_s16le'
          : ext === 'flac'
          ? 'flac'
          : ext === 'mp3'
          ? 'mp3'
          : ext === 'opus'
          ? 'opus'
          : 'aac',
      width: null,
      height: null,
      fps: null,
      audioChannels: 2,
      audioSampleRate: 48000,
      colorSpace: 'N/A',
      bitDepth: ext === 'wav' || ext === 'flac' ? 24 : 16,
      isHdr: false,
      hdrFormat: null,
      subtitleTracks: [],
      bitrateKbps,
    };
  }

  const av = await readAvMetadata(file, 'video');
  const isProRaw = ext === 'braw' || ext === 'mov' || ext === 'mkv';
  const width = av?.width ?? (isProRaw ? 3840 : 1920);
  const height = av?.height ?? (isProRaw ? 2160 : 1080);
  const durationSec = av?.durationSec ?? Math.max(12, Math.round(file.size / 1_200_000));
  const isHdr = ext === 'braw' || (ext === 'mkv' && width >= 3840);
  const bitrateKbps = Math.round(((file.size * 8) / Math.max(durationSec, 1)) / 1000) || 12_000;

  return {
    mediaKind: 'video',
    container: ext,
    fileSizeBytes: file.size,
    durationSec,
    videoCodec:
      ext === 'webm' ? 'vp9' : ext === 'braw' ? 'braw_12bit' : ext === 'mov' ? 'hevc' : 'h264',
    audioCodec: ext === 'webm' ? 'opus' : ext === 'mov' ? 'pcm_s24le' : 'aac',
    width,
    height,
    fps: 30,
    audioChannels: 2,
    audioSampleRate: 48000,
    colorSpace: isHdr ? 'BT.2020nc / PQ' : 'BT.709',
    bitDepth: isHdr ? 10 : 8,
    isHdr,
    hdrFormat: isHdr ? 'HDR10 (SMPTE ST 2084)' : null,
    subtitleTracks: [],
    bitrateKbps,
  };
}

/**
 * Converts subtitle text cleanly between SRT, WebVTT, and ASS formats in-browser.
 */
export function convertSubtitleText(
  rawText: string,
  targetFormat: 'srt' | 'vtt' | 'ass'
): string {
  const normalized = rawText.replace(/\r\n/g, '\n').trim();
  const cues: Array<{ start: string; end: string; text: string }> = [];

  // Parse SRT / VTT cues
  const blocks = normalized
    .replace(/^WEBVTT[^\n]*\n+/i, '')
    .split(/\n{2,}/)
    .map((b) => b.trim())
    .filter(Boolean);

  for (const block of blocks) {
    const lines = block.split('\n');
    const timeIdx = lines.findIndex((l) => l.includes('-->'));
    if (timeIdx >= 0) {
      const [rawStart, rawEnd] = lines[timeIdx].split('-->').map((s) => s.trim().split(/\s+/)[0]);
      const text = lines.slice(timeIdx + 1).join('\n').trim();
      if (rawStart && rawEnd && text) {
        cues.push({
          start: rawStart.replace(',', '.'),
          end: rawEnd.replace(',', '.'),
          text,
        });
      }
    }
  }

  if (cues.length === 0) {
    return normalized;
  }

  if (targetFormat === 'vtt') {
    const body = cues.map((c) => `${c.start} --> ${c.end}\n${c.text}`).join('\n\n');
    return `WEBVTT\n\n${body}\n`;
  }

  if (targetFormat === 'srt') {
    return (
      cues
        .map(
          (c, i) =>
            `${i + 1}\n${c.start.replace('.', ',')} --> ${c.end.replace('.', ',')}\n${c.text}`
        )
        .join('\n\n') + '\n'
    );
  }

  // ASS format
  const toAssTime = (t: string) => {
    const parts = t.split(':');
    if (parts.length === 2) return `0:${parts[0]}:${parts[1].slice(0, 5)}`;
    const h = Number(parts[0]) || 0;
    const m = parts[1] ?? '00';
    const s = (parts[2] ?? '00.00').slice(0, 5);
    return `${h}:${m}:${s}`;
  };

  const assLines = cues.map(
    (c) =>
      `Dialogue: 0,${toAssTime(c.start)},${toAssTime(c.end)},Default,,0,0,0,,${c.text.replace(/\n/g, '\\N')}`
  );
  return [
    '[Script Info]',
    'ScriptType: v4.00+',
    'PlayResX: 1920',
    'PlayResY: 1080',
    '',
    '[V4+ Styles]',
    'Format: Name, Fontname, Fontsize, PrimaryColour, SecondaryColour, OutlineColour, BackColour, Bold, Italic, Underline, StrikeOut, ScaleX, ScaleY, Spacing, Angle, BorderStyle, Outline, Shadow, Alignment, MarginL, MarginR, MarginV, Encoding',
    'Style: Default,Arial,42,&H00FFFFFF,&H000000FF,&H00000000,&H64000000,0,0,0,0,100,100,0,0,1,2,1,2,20,20,30,1',
    '',
    '[Events]',
    'Format: Layer, Start, End, Style, Name, MarginL, MarginR, MarginV, Effect, Text',
    ...assLines,
    '',
  ].join('\n');
}

/**
 * Triggers a clean browser file download for converted assets, scripts, JSON AST, or Rust specs.
 */
export function triggerBlobDownload(blob: Blob, filename: string): void {
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
  window.setTimeout(() => URL.revokeObjectURL(url), 1000);
}

/**
 * Performs real client-side conversion for browser-uploaded images and text/subtitle/markdown files,
 * or generates a ready-to-run FFmpeg + yt-dlp export script for video/audio/URL jobs in Phase 1 Web.
 */
export async function exportConvertedJob(
  job: ConversionJobState,
  rawFile?: File
): Promise<{ filename: string; mode: 'native-canvas' | 'native-text' | 'cli-script' }> {
  // Real browser canvas image conversion when user uploaded an image
  if (
    rawFile &&
    job.probe.mediaKind === 'image' &&
    (job.container === 'png' || job.container === 'jpg' || job.container === 'webp')
  ) {
    const imgUrl = URL.createObjectURL(rawFile);
    try {
      const img = await new Promise<HTMLImageElement>((resolve, reject) => {
        const el = new Image();
        el.onload = () => resolve(el);
        el.onerror = reject;
        el.src = imgUrl;
      });
      const targetW = job.imageDoc.resizeWidth || img.naturalWidth;
      const targetH =
        !job.imageDoc.maintainAspect && job.imageDoc.resizeHeight
          ? job.imageDoc.resizeHeight
          : Math.max(1, Math.round(img.naturalHeight * (targetW / img.naturalWidth)));
      const canvas = document.createElement('canvas');
      canvas.width = targetW;
      canvas.height = targetH;
      const ctx = canvas.getContext('2d');
      if (ctx) {
        ctx.drawImage(img, 0, 0, targetW, targetH);
        const mime =
          job.container === 'png'
            ? 'image/png'
            : job.container === 'webp'
            ? 'image/webp'
            : 'image/jpeg';
        const blob = await new Promise<Blob | null>((resolve) =>
          canvas.toBlob(resolve, mime, job.imageDoc.quality / 100)
        );
        if (blob) {
          triggerBlobDownload(blob, job.outputFilename);
          return { filename: job.outputFilename, mode: 'native-canvas' };
        }
      }
    } finally {
      URL.revokeObjectURL(imgUrl);
    }
  }

  // Real subtitle or document transformation
  if (rawFile && (job.probe.mediaKind === 'document' || job.probe.mediaKind === 'subtitle')) {
    const text = await rawFile.text();
    let converted = text;
    if (job.container === 'srt' || job.container === 'vtt' || job.container === 'ass') {
      converted = convertSubtitleText(text, job.container);
    } else if (job.container === 'txt') {
      converted = text.replace(/^#{1,6}\s+/gm, '').replace(/\*\*(.*?)\*\*/g, '$1');
    } else if (job.container === 'md') {
      converted = `# Converted Document: ${job.filename}\n\n${text}`;
    }
    const blob = new Blob([converted], { type: 'text/plain;charset=utf-8' });
    triggerBlobDownload(blob, job.outputFilename);
    return { filename: job.outputFilename, mode: 'native-text' };
  }

  // Video / Audio / URL stream: export executable shell script containing compiled yt-dlp + FFmpeg pipeline
  const cli = compileJobToCli(job);
  const scriptContent = [
    '#!/usr/bin/env bash',
    `# NTK Universal Converter — Phase 1 Web Export Script (AST schemaVersion ${job.schemaVersion})`,
    `# Job ID: ${job.id}`,
    `# Source Kind: ${job.source.kind}${job.source.url ? ` (${job.source.url})` : ''}`,
    `# Source: ${job.filename} -> Target: ${job.outputFilename}`,
    `# Base Preset: ${job.basePresetId} (${job.presetStatus})`,
    'set -euo pipefail',
    '',
    cli,
    '',
  ].join('\n');

  const scriptName = `${job.outputFilename}.ntk.sh`;
  const blob = new Blob([scriptContent], { type: 'text/x-shellscript;charset=utf-8' });
  triggerBlobDownload(blob, scriptName);
  return { filename: scriptName, mode: 'cli-script' };
}
