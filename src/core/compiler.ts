import type {
  ConversionJobState,
  CropAspectRatio,
  HwAccelMode,
  JobTelemetry,
  WatermarkPosition,
} from './types';

function getEffectiveDurationSec(job: ConversionJobState): number {
  const base = Math.max(job.probe.durationSec, 1);
  if (job.edit.trimEnabled && job.edit.endSec !== null && job.edit.endSec > job.edit.startSec) {
    return Math.max(1, job.edit.endSec - job.edit.startSec);
  }
  if (job.edit.trimEnabled && job.edit.startSec > 0 && job.edit.startSec < base) {
    return Math.max(1, base - job.edit.startSec);
  }
  return base;
}

/**
 * Computes target video bitrate in kbps when Smart Size Compressor is active.
 */
export function computeCompressorVideoBitrateKbps(job: ConversionJobState): number | null {
  if (!job.compressor.enabled || job.video.codec === 'none' || job.video.codec === 'copy') {
    return null;
  }
  if (job.compressor.mode === 'quality') return null;

  const duration = getEffectiveDurationSec(job);
  const audioKbps =
    job.audio.codec === 'none'
      ? 0
      : job.audio.codec === 'flac'
      ? 950
      : job.audio.bitrateKbps || 128;

  let targetBytes = job.probe.fileSizeBytes * 0.5;
  if (job.compressor.mode === 'target-mb' && job.compressor.targetSizeMb) {
    targetBytes = job.compressor.targetSizeMb * 1024 * 1024;
  } else if (job.compressor.mode === 'percent-reduction') {
    const keepRatio = Math.max(0.1, Math.min(0.95, 1 - job.compressor.reductionPercent / 100));
    targetBytes = job.probe.fileSizeBytes * keepRatio;
  }

  // Reserve 4% for container muxing overhead
  const totalKbps = ((targetBytes * 0.96) * 8) / (duration * 1000);
  return Math.max(250, Math.round(totalKbps - audioKbps));
}

function cropFilterForAspect(aspect: CropAspectRatio): string | null {
  switch (aspect) {
    case '16:9':
      return "crop='min(iw,ih*16/9)':'min(ih,iw*9/16)'";
    case '9:16':
      return "crop='min(iw,ih*9/16)':'min(ih,iw*16/9)'";
    case '1:1':
      return "crop='min(iw,ih)':'min(iw,ih)'";
    case '4:3':
      return "crop='min(iw,ih*4/3)':'min(ih,iw*3/4)'";
    case '4:5':
      return "crop='min(iw,ih*4/5)':'min(ih,iw*5/4)'";
    default:
      return null;
  }
}

function watermarkCoordinates(pos: WatermarkPosition, margin: number): { x: string; y: string } {
  switch (pos) {
    case 'top-left':
      return { x: `${margin}`, y: `${margin}` };
    case 'top-right':
      return { x: `w-tw-${margin}`, y: `${margin}` };
    case 'bottom-left':
      return { x: `${margin}`, y: `h-th-${margin}` };
    case 'center':
      return { x: '(w-tw)/2', y: '(h-th)/2' };
    case 'bottom-right':
    default:
      return { x: `w-tw-${margin}`, y: `h-th-${margin}` };
  }
}

/**
 * Hardware decode flags — avoids `-hwaccel_output_format cuda` when CPU `-vf`
 * filters are present so FFmpeg transfers decoded frames cleanly instead of failing.
 */
function hwAccelFlags(mode: HwAccelMode, hasCpuVideoFilters: boolean): string[] {
  switch (mode) {
    case 'nvenc':
      return hasCpuVideoFilters
        ? ['-hwaccel', 'cuda']
        : ['-hwaccel', 'cuda', '-hwaccel_output_format', 'cuda'];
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
 * Compiles the `yt-dlp` ingest step when `job.source.kind === 'url-stream'`.
 */
export function compileUrlDownloadStep(job: ConversionJobState): string | null {
  if (job.source.kind !== 'url-stream' || !job.source.url || !job.source.download) {
    return null;
  }
  const dl = job.source.download;
  const args: string[] = ['yt-dlp'];

  if (dl.mode === 'audio-only') {
    args.push('-f', '"bestaudio/best"', '-x');
  } else if (dl.mode === 'subtitles-only') {
    args.push('--skip-download');
  } else {
    args.push('-f', `"${dl.formatSelector}"`);
  }

  if (dl.remuxWhenCompatible && dl.mode === 'video-audio') {
    args.push('--remux-video', job.container);
  }
  if (dl.subtitleAction !== 'none' && dl.subtitleLangs.length > 0) {
    args.push('--write-subs', '--sub-langs', `"${dl.subtitleLangs.join(',')}"`);
    if (dl.subtitleAction === 'embed') {
      args.push('--embed-subs');
    }
  }
  if (dl.embedChapters) args.push('--embed-chapters');
  if (dl.embedThumbnail) args.push('--embed-thumbnail');
  if (dl.concurrentFragments > 1) {
    args.push('-N', String(dl.concurrentFragments));
  }
  if (dl.rateLimitKbps && dl.rateLimitKbps > 0) {
    args.push('--limit-rate', `${dl.rateLimitKbps}K`);
  }
  if (dl.cookiesFromBrowser && dl.cookiesFromBrowser !== 'none') {
    args.push('--cookies-from-browser', dl.cookiesFromBrowser);
  }
  if (!job.source.isPlaylist) {
    args.push('--no-playlist');
  }
  args.push('-o', `"${job.filename}"`, `"${job.source.url}"`);
  return args.join(' ');
}

/**
 * Compiles a ConversionJobState AST (`schemaVersion: "2.0.0"`) into an executable
 * multi-step pipeline CLI string (yt-dlp + FFmpeg, two-pass loudnorm, GIF palettegen,
 * or ntk-core image/document/subtitle command).
 */
export function compileJobToCli(job: ConversionJobState): string {
  const headerComments: string[] = [];

  // Put DAG chunking metadata on its own comment line ABOVE the command (never inline before output!)
  if (job.dag.chunkStrategy !== 'none') {
    headerComments.push(
      `# dag-chunks=${job.dag.chunkStrategy}:${job.dag.chunkDurationSec}s workers=${job.dag.maxParallelWorkers}`
    );
  }
  const activeSmartHooks: string[] = [];
  if (job.smartTools.watermarkCleanup) activeSmartHooks.push('watermark-cleanup');
  if (job.smartTools.backgroundRemoval) activeSmartHooks.push('bg-remove');
  if (job.smartTools.restorationColorize) activeSmartHooks.push('restore-colorize');
  if (job.smartTools.sceneDetection) activeSmartHooks.push('scene-detect');
  if (job.smartTools.aiUpscale !== 'none') activeSmartHooks.push(`ai-upscale=${job.smartTools.aiUpscale}`);
  if (job.smartTools.autoTranscribe.enabled) {
    activeSmartHooks.push(
      `auto-transcribe=${job.smartTools.autoTranscribe.language}:${job.smartTools.autoTranscribe.outputFormat}`
    );
  }
  if (job.smartTools.ttsVoice.enabled) {
    activeSmartHooks.push(`tts=${job.smartTools.ttsVoice.voice}:${job.smartTools.ttsVoice.language}`);
  }
  if (job.smartTools.captureProfile.enabled && job.smartTools.captureProfile.source !== 'none') {
    activeSmartHooks.push(
      `capture=${job.smartTools.captureProfile.source}@${job.smartTools.captureProfile.fps}fps`
    );
  }
  if (activeSmartHooks.length > 0) {
    headerComments.push(`# phase2-smart-tools=${activeSmartHooks.join(',')}`);
  }

  const downloadCmd = compileUrlDownloadStep(job);

  const isImageOrDocOrSub =
    (job.probe.mediaKind === 'image' ||
      job.probe.mediaKind === 'document' ||
      job.probe.mediaKind === 'subtitle') &&
    job.video.codec === 'none';

  if (isImageOrDocOrSub) {
    const parts = [
      'ntk-core convert',
      `--input "${job.filename}"`,
      `--format ${job.container}`,
      `--quality ${job.imageDoc.quality}`,
    ];
    if (job.imageDoc.stripMetadata) parts.push('--strip-meta');
    if (job.imageDoc.resizeWidth) parts.push(`--resize-w ${job.imageDoc.resizeWidth}`);
    if (job.imageDoc.resizeHeight && !job.imageDoc.maintainAspect) {
      parts.push(`--resize-h ${job.imageDoc.resizeHeight}`);
    }
    if (job.container === 'pdf') {
      parts.push(`--pdf-page ${job.imageDoc.pdfPageSize}`);
    }
    if (job.probe.mediaKind === 'document') {
      parts.push(`--doc-theme ${job.imageDoc.markdownTheme}`);
    }
    parts.push(`--output "${job.outputFilename}"`);
    return [...headerComments, ...(downloadCmd ? [downloadCmd] : []), parts.join(' ')].join('\n');
  }

  // If URL stream with remux-when-compatible and no re-encoding/editing filters needed
  const hasFilters =
    job.edit.trimEnabled ||
    job.edit.cropAspect !== 'none' ||
    job.edit.rotation !== 0 ||
    job.edit.flipHorizontal ||
    job.edit.flipVertical ||
    job.watermark.enabled ||
    job.video.toneMap.enabled ||
    job.audio.loudness.enabled ||
    job.audio.enhance.noiseReduction ||
    job.audio.enhance.vocalClarity ||
    job.subtitles.mode === 'burn-in' ||
    job.video.customFilterChain.trim().length > 0;

  if (
    downloadCmd &&
    job.source.download?.remuxWhenCompatible &&
    job.source.download.mode === 'subtitles-only'
  ) {
    return [...headerComments, downloadCmd].join('\n');
  }

  // Build CPU video filter graph first so hwaccel knows whether CPU filters are active
  const vfParts: string[] = [];

  if (job.video.codec !== 'none' && job.video.codec !== 'copy') {
    if (job.edit.cropBox && job.edit.cropBox.width > 0 && job.edit.cropBox.height > 0) {
      const { width, height, x, y } = job.edit.cropBox;
      vfParts.push(`crop=${width}:${height}:${x}:${y}`);
    } else {
      const cropExpr = cropFilterForAspect(job.edit.cropAspect);
      if (cropExpr) vfParts.push(cropExpr);
    }

    if (job.edit.rotation === 90) vfParts.push('transpose=1');
    else if (job.edit.rotation === 180) vfParts.push('transpose=1,transpose=1');
    else if (job.edit.rotation === 270) vfParts.push('transpose=2');
    if (job.edit.flipHorizontal) vfParts.push('hflip');
    if (job.edit.flipVertical) vfParts.push('vflip');
    if (job.edit.playbackSpeed && job.edit.playbackSpeed !== 1) {
      vfParts.push(`setpts=${(1 / job.edit.playbackSpeed).toFixed(3)}*PTS`);
    }

    if (job.container === 'gif') {
      vfParts.push(
        `fps=${job.edit.gifFps},scale=${job.edit.gifWidth}:-1:flags=lanczos,split[s0][s1];[s0]palettegen[p];[s1][p]paletteuse`
      );
    } else {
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

      if (job.watermark.enabled) {
        const coords = watermarkCoordinates(job.watermark.position, job.watermark.marginPx);
        if (job.watermark.kind === 'text') {
          const escapedText = (job.watermark.text || 'NTK').replace(/[':]/g, '\\$&');
          vfParts.push(
            `drawtext=text='${escapedText}':x=${coords.x}:y=${coords.y}:fontsize=24:fontcolor=white@${job.watermark.opacity.toFixed(2)}`
          );
        } else {
          const wmFile = job.watermark.imagePath.trim() || 'watermark.png';
          vfParts.push(`movie='${wmFile}'[wm];[in][wm]overlay=${coords.x}:${coords.y}`);
        }
      }

      vfParts.push(`format=${job.video.pixelFormat}`);

      if (job.subtitles.mode === 'burn-in') {
        const subSrc = job.subtitles.sourceFile.trim() || 'subtitle_file.srt';
        vfParts.push(`subtitles='${subSrc}'`);
      }

      // Append custom DAG filter nodes
      const builtInOps = new Set(['tonemap', 'subtitles', 'edit-geometry', 'watermark']);
      for (const node of job.dag.nodes) {
        if (node.kind === 'filter' && node.enabled && node.filterOp && !builtInOps.has(node.filterOp)) {
          vfParts.push(node.filterOp);
        }
      }

      if (job.video.customFilterChain.trim()) {
        vfParts.push(job.video.customFilterChain.trim());
      }
    }
  }

  const hasCpuVideoFilters = vfParts.length > 0;

  // Build audio filter chain (noise reduction, vocal clarity/isolation, loudness)
  const baseAfParts: string[] = [];
  if (job.audio.codec !== 'none' && job.audio.codec !== 'copy') {
    if (job.audio.enhance.noiseReduction) {
      baseAfParts.push(`afftdn=nf=${job.audio.enhance.noiseFloorDb}`);
    }
    if (job.audio.enhance.vocalIsolation) {
      baseAfParts.push('highpass=f=120,lowpass=f=3800,afftdn=nf=-30');
    }
    if (job.audio.enhance.vocalClarity) {
      baseAfParts.push('highpass=f=80,equalizer=f=3000:t=q:w=1.2:g=3.5');
    }
    if (job.audio.enhance.deEsser) {
      baseAfParts.push('deesser=i=0.4:m=0.5:f=0.5:s=o');
    }
    if (job.edit.playbackSpeed && job.edit.playbackSpeed !== 1) {
      const clampedTempo = Math.max(0.5, Math.min(2.0, job.edit.playbackSpeed));
      baseAfParts.push(`atempo=${clampedTempo.toFixed(2)}`);
    }
  }

  const hasCoverAudioToVideo =
    job.audio.enhance.coverImagePath.trim().length > 0 &&
    job.probe.mediaKind === 'audio' &&
    job.video.codec !== 'none';

  const buildMainFfmpeg = (loudnormPass2Args?: string, videoPass?: 1 | 2): string => {
    const args: string[] = ['ffmpeg', '-y'];

    if (
      job.video.codec !== 'none' &&
      job.video.codec !== 'copy' &&
      job.container !== 'gif' &&
      !hasCoverAudioToVideo
    ) {
      args.push(...hwAccelFlags(job.video.hwAccel, hasCpuVideoFilters));
    }

    if (job.edit.trimEnabled && job.edit.startSec > 0) {
      args.push('-ss', String(job.edit.startSec));
    }
    if (job.edit.trimEnabled && job.edit.endSec !== null && job.edit.endSec > job.edit.startSec) {
      args.push('-to', String(job.edit.endSec));
    }

    if (hasCoverAudioToVideo) {
      args.push('-loop', '1', '-i', `"${job.audio.enhance.coverImagePath.trim()}"`);
    }

    args.push('-i', `"${job.filename}"`);

    // External subtitle tracks for soft-muxing
    const externalSubTracks =
      job.subtitles.mode === 'soft-mux' ? job.subtitles.externalTracks : [];
    for (const track of externalSubTracks) {
      if (track.path.trim()) {
        args.push('-i', `"${track.path.trim()}"`);
      }
    }

    // Video flags
    if (job.video.codec === 'none') {
      args.push('-vn');
    } else if (job.container === 'gif') {
      args.push('-vf', `"${vfParts.join(',')}"`);
      args.push('-loop', job.edit.gifLoop ? '0' : '-1');
    } else {
      args.push('-c:v', job.video.codec);

      if (job.video.codec !== 'copy') {
        const compBitrate = computeCompressorVideoBitrateKbps(job);
        if (compBitrate !== null) {
          args.push(
            '-b:v',
            `${compBitrate}k`,
            '-maxrate',
            `${Math.round(compBitrate * 1.35)}k`,
            '-bufsize',
            `${Math.round(compBitrate * 2)}k`
          );
          if (videoPass) {
            args.push('-pass', String(videoPass));
          }
        } else if (job.video.rateControl === 'crf') {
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

        if (job.compressor.enabled && job.compressor.vfr) {
          args.push('-fps_mode', 'vfr');
        } else if (job.video.fps) {
          args.push('-r', String(job.video.fps));
        }

        if (vfParts.length > 0) {
          args.push('-vf', `"${vfParts.join(',')}"`);
        }

        if (hasCoverAudioToVideo) {
          args.push('-tune', 'stillimage', '-shortest');
        }
      }
    }

    // Video Pass 1 outputs to /dev/null without audio
    if (videoPass === 1) {
      args.push('-an', '-f', 'null', '-');
      return args.join(' ');
    }

    // Audio flags
    if (job.audio.codec === 'none' || job.container === 'gif') {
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

      const afAll = [...baseAfParts];
      if (loudnormPass2Args) {
        afAll.push(loudnormPass2Args);
      } else if (job.audio.loudness.enabled) {
        const { targetI, targetTP, lra } = job.audio.loudness;
        afAll.push(`loudnorm=I=${targetI}:TP=${targetTP}:LRA=${lra}`);
      }
      if (afAll.length > 0) {
        args.push('-af', `"${afAll.join(',')}"`);
      }
    }

    // Subtitle sidecar / soft-mux flags
    if (job.subtitles.mode === 'sidecar-srt') {
      args.push('-map', '0:s:0?', '-c:s', 'srt');
    } else if (job.subtitles.mode === 'sidecar-vtt') {
      args.push('-map', '0:s:0?', '-c:s', 'webvtt');
    } else if (job.subtitles.mode === 'sidecar-ass') {
      args.push('-map', '0:s:0?', '-c:s', 'ass');
    } else if (job.subtitles.mode === 'soft-mux' && job.container !== 'gif') {
      const subCodec = job.container === 'mp4' ? 'mov_text' : 'srt';
      args.push('-map', '0');
      const extTracks = job.subtitles.externalTracks.filter((t) => t.path.trim().length > 0);
      extTracks.forEach((track, i) => {
        const inputIdx = (hasCoverAudioToVideo ? 2 : 1) + i;
        args.push('-map', `${inputIdx}:0`, `-metadata:s:s:${i}`, `language=${track.language}`);
      });
      args.push('-c:s', subCodec);
    }

    if (job.edit.metadata.stripAll) {
      args.push('-map_metadata', '-1');
    } else {
      if (job.edit.metadata.title.trim()) {
        args.push('-metadata', `title="${job.edit.metadata.title.trim()}"`);
      }
      if (job.edit.metadata.artist.trim()) {
        args.push('-metadata', `artist="${job.edit.metadata.artist.trim()}"`);
      }
      if (job.edit.metadata.album.trim()) {
        args.push('-metadata', `album="${job.edit.metadata.album.trim()}"`);
      }
    }

    if (job.container === 'mp4' && job.video.faststart) {
      args.push('-movflags', '+faststart');
    }

    args.push(`"${job.outputFilename}"`);
    return args.join(' ');
  };

  const lines: string[] = [...headerComments];
  if (downloadCmd) {
    lines.push('# Step 1: Download remote stream');
    lines.push(downloadCmd);
    if (job.source.download?.remuxWhenCompatible && !hasFilters) {
      lines.push('# Remux-when-compatible enabled: skipping transcode if stream already matches target');
      return lines.join('\n');
    }
  }

  // Optional Lossless Cut / Join pipeline steps
  if (
    job.edit.losslessCutJoin.enabled &&
    (job.edit.losslessCutJoin.segments.length > 0 ||
      job.edit.losslessCutJoin.mergeInputPaths.length > 0)
  ) {
    lines.push('# Lossless Cut & Join Pre-Step (stream copy concat)');
    job.edit.losslessCutJoin.segments.forEach((seg, idx) => {
      lines.push(
        `ffmpeg -y -ss ${seg.startSec} -to ${seg.endSec} -i "${job.filename}" -c copy "seg_${idx + 1}.${job.container}"`
      );
    });
    if (job.edit.losslessCutJoin.mergeInputPaths.length > 0) {
      const inputs = [
        job.filename,
        ...job.edit.losslessCutJoin.mergeInputPaths.filter((p) => p.trim().length > 0),
      ]
        .map((p) => `file '${p}'`)
        .join('\\n');
      lines.push(`printf "${inputs}\\n" > ntk_concat.txt`);
      lines.push(`ffmpeg -y -f concat -safe 0 -i ntk_concat.txt -c copy "${job.outputFilename}"`);
    }
  }

  const useTwoPassLoudnorm =
    job.audio.codec !== 'none' &&
    job.container !== 'gif' &&
    job.audio.loudness.enabled &&
    job.audio.loudness.twoPass;

  const useTwoPassCompressor =
    job.compressor.enabled &&
    job.compressor.twoPass &&
    computeCompressorVideoBitrateKbps(job) !== null &&
    job.video.codec !== 'none' &&
    job.video.codec !== 'copy' &&
    job.container !== 'gif';

  if (useTwoPassLoudnorm) {
    const { targetI, targetTP, lra } = job.audio.loudness;
    const preAf = baseAfParts.length > 0 ? `${baseAfParts.join(',')},` : '';
    lines.push('# Pass 1: Measure EBU R128 integrated loudness & true peak');
    lines.push(
      `LOUDNORM_JSON=$(ffmpeg -y -i "${job.filename}" -vn -af "${preAf}loudnorm=I=${targetI}:TP=${targetTP}:LRA=${lra}:print_format=json" -f null - 2>&1 | sed -n '/^{/,/^}/p')`
    );
    lines.push(
      'MEASURED_I=$(printf "%s" "$LOUDNORM_JSON" | grep -oE \'"input_i"\\s*:\\s*"[^"]+"\' | cut -d\'"\' -f4)'
    );
    lines.push(
      'MEASURED_TP=$(printf "%s" "$LOUDNORM_JSON" | grep -oE \'"input_tp"\\s*:\\s*"[^"]+"\' | cut -d\'"\' -f4)'
    );
    lines.push(
      'MEASURED_LRA=$(printf "%s" "$LOUDNORM_JSON" | grep -oE \'"input_lra"\\s*:\\s*"[^"]+"\' | cut -d\'"\' -f4)'
    );
    lines.push(
      'MEASURED_THRESH=$(printf "%s" "$LOUDNORM_JSON" | grep -oE \'"input_thresh"\\s*:\\s*"[^"]+"\' | cut -d\'"\' -f4)'
    );
    lines.push(
      'TARGET_OFFSET=$(printf "%s" "$LOUDNORM_JSON" | grep -oE \'"target_offset"\\s*:\\s*"[^"]+"\' | cut -d\'"\' -f4)'
    );

    const pass2Loudnorm = `loudnorm=I=${targetI}:TP=${targetTP}:LRA=${lra}:measured_I=$MEASURED_I:measured_TP=$MEASURED_TP:measured_LRA=$MEASURED_LRA:measured_thresh=$MEASURED_THRESH:offset=$TARGET_OFFSET:linear=true`;

    if (useTwoPassCompressor) {
      lines.push('# Video Pass 1 (Target Size Rate Control)');
      lines.push(buildMainFfmpeg(undefined, 1));
      lines.push('# Pass 2: Linear Loudness + Target Size Encode');
      lines.push(buildMainFfmpeg(pass2Loudnorm, 2));
    } else {
      lines.push('# Pass 2: Apply linear EBU R128 loudness normalization');
      lines.push(buildMainFfmpeg(pass2Loudnorm));
    }
  } else if (useTwoPassCompressor) {
    lines.push('# Pass 1: Analyze motion & bit distribution for target file size');
    lines.push(buildMainFfmpeg(undefined, 1));
    lines.push('# Pass 2: Final constrained target-size encode');
    lines.push(buildMainFfmpeg(undefined, 2));
  } else {
    lines.push(buildMainFfmpeg());
  }

  return lines.join('\n');
}

/**
 * Estimates output file size in bytes from the v2.0.0 AST and source probe metadata.
 */
export function estimateOutputBytes(job: ConversionJobState): number {
  if (job.probe.mediaKind === 'document' || job.probe.mediaKind === 'subtitle') {
    const rawBytes = Math.max(job.probe.fileSizeBytes, 16);
    const ratio = job.container === 'pdf' ? 1.85 : 0.95;
    return Math.max(16, Math.round(rawBytes * ratio));
  }

  const srcBytes = Math.max(job.probe.fileSizeBytes, 1024);

  if (job.probe.mediaKind === 'image') {
    const qualityFactor = Math.max(0.12, job.imageDoc.quality / 100);
    const resizeFactor =
      job.imageDoc.resizeWidth && job.probe.width
        ? Math.min(1, Math.pow(job.imageDoc.resizeWidth / job.probe.width, 2))
        : 1;
    const fmtRatio: Record<string, number> = {
      avif: 0.22,
      webp: 0.34,
      jpg: 0.42,
      png: 0.92,
      gif: 0.65,
      svg: 0.18,
      pdf: 1.05,
    };
    const ratio = (fmtRatio[job.container] ?? 0.5) * qualityFactor * resizeFactor;
    return Math.max(2048, Math.round(srcBytes * ratio));
  }

  const duration = getEffectiveDurationSec(job);

  // GIF estimate from width * fps * duration
  if (job.container === 'gif') {
    const bytesPerSec = (job.edit.gifWidth / 480) * (job.edit.gifFps / 15) * 420_000;
    return Math.max(16_384, Math.round(bytesPerSec * duration));
  }

  // Smart Size Compressor override
  if (job.compressor.enabled && job.video.codec !== 'none' && job.video.codec !== 'copy') {
    if (job.compressor.mode === 'target-mb' && job.compressor.targetSizeMb) {
      return Math.max(65_536, Math.round(job.compressor.targetSizeMb * 1024 * 1024));
    }
    if (job.compressor.mode === 'percent-reduction') {
      const keepRatio = Math.max(0.1, Math.min(0.95, 1 - job.compressor.reductionPercent / 100));
      const trimRatio = Math.min(1, duration / Math.max(job.probe.durationSec, 1));
      return Math.max(65_536, Math.round(srcBytes * keepRatio * trimRatio));
    }
  }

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
    const trimRatio = Math.min(1, duration / Math.max(job.probe.durationSec, 1));
    return Math.max(8192, Math.round(srcBytes * trimRatio));
  } else if (job.video.codec !== 'none') {
    if (job.video.rateControl === 'vbr' || job.video.rateControl === 'cbr') {
      videoKbps = job.video.bitrateKbps;
    } else {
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

      const crfFactor = Math.pow(2, (20 - job.video.qualityValue) / 6);
      videoKbps = Math.max(
        350,
        8500 * pixelRatio * Math.sqrt(fpsRatio) * codecEfficiency * crfFactor
      );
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
    clampedPct >= 100
      ? 0
      : Math.max(1, Math.round((effectiveDuration * remainingFraction) / ewmaSpeedX));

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
 * aligned 1:1 with the canonical ConversionJobState AST schemaVersion 2.0.0.
 */
export function generateRustSpec(jobs: ConversionJobState[], targetOs: string): string {
  const leadJob = jobs[0];
  const leadJson = leadJob ? JSON.stringify(leadJob.id) : '"none"';
  return `//! NTK Universal Converter — Phase 2 Native Rust Specification
//! Generated from Phase 1 Web Workbench (schemaVersion = "2.0.0")
//! Target Platform Profile: ${targetOs}
//! Crates: ntk-core, ntk-ingest, serde, serde_json, tokio, thiserror
//!
//! 1:1 Contract Parity with TypeScript AST (\`src/core/types.ts\`) and
//! \`specs/golden_fixtures_v2.json\`.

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
/// and Android (Kotlin/UniFFI) backends. Mirrors TypeScript \`ConversionEngineAdapter\`.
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

/// Deserializes a BatchManifestV2 (such as \`specs/golden_fixtures_v2.json\`, ${jobs.length} jobs, lead id: ${leadJson})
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
`;
}
