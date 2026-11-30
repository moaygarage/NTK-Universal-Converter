import React, { useState } from 'react';
import type {
  ConversionJobState,
  CropAspectRatio,
  DownloadMode,
  DownloadQuality,
  DownloadSpec,
  RotationDegrees,
  SubtitleFormat,
  WatermarkPosition,
} from '../core/types';
import { computeCompressorVideoBitrateKbps } from '../core/compiler';
import { ChevronDown, ChevronRight, Plus, Trash2 } from 'lucide-react';

interface ProEditPanelsProps {
  job: ConversionJobState;
  onProEdit: (jobId: string, updater: (draft: ConversionJobState) => ConversionJobState) => void;
  hasBranch: (prefix: string) => boolean;
}

const selectClasses =
  'w-full px-3 py-2 rounded-lg bg-[#161a24] border border-[#333d50] text-sm text-[#eef2f7] focus:outline-none focus:border-[#3b82f6] transition-colors';

const inputClasses =
  'w-full px-3 py-2 rounded-lg bg-[#161a24] border border-[#333d50] text-sm text-[#eef2f7] font-mono focus:outline-none focus:border-[#3b82f6] transition-colors';

function CollapsibleCard({
  title,
  defaultOpen = false,
  badge,
  children,
}: {
  title: string;
  defaultOpen?: boolean;
  badge?: string;
  children: React.ReactNode;
}) {
  const [open, setOpen] = useState(defaultOpen);
  return (
    <div className="rounded-xl bg-[#212734] border border-[#313a4d] overflow-hidden">
      <button
        type="button"
        onClick={() => setOpen((o) => !o)}
        aria-expanded={open}
        className="w-full flex items-center justify-between px-4 py-3 text-left hover:bg-[#262d3c] transition-colors cursor-pointer"
      >
        <div className="flex items-center gap-2">
          {open ? (
            <ChevronDown className="w-4 h-4 text-[#8d9ab0]" />
          ) : (
            <ChevronRight className="w-4 h-4 text-[#8d9ab0]" />
          )}
          <span className="text-sm font-semibold text-[#eef2f7]">{title}</span>
        </div>
        {badge && <span className="text-[11px] font-mono text-[#fbbf24]">{badge}</span>}
      </button>
      {open && (
        <div className="px-4 pb-4 pt-1 space-y-3.5 border-t border-[#2c3446]">{children}</div>
      )}
    </div>
  );
}

export function ProEditPanels({ job, onProEdit, hasBranch }: ProEditPanelsProps) {
  const computedCompKbps = computeCompressorVideoBitrateKbps(job);

  return (
    <>
      {/* URL Download & Stream Options (shown for URL-sourced jobs) */}
      {job.source.kind === 'url-stream' && job.source.download && (
        <CollapsibleCard
          title="URL Stream & Downloader Options"
          defaultOpen={true}
          badge={hasBranch('source.download') ? 'Customized' : 'URL Stream'}
        >
          <div className="space-y-3">
            <label className="block space-y-1.5">
              <span className="text-xs text-[#9aa7bc]">Source Media URL</span>
              <input
                type="url"
                aria-label="Source Media URL"
                value={job.source.url ?? ''}
                onChange={(e) =>
                  onProEdit(job.id, (d) => ({
                    ...d,
                    sourcePath: e.target.value,
                    source: { ...d.source, url: e.target.value },
                  }))
                }
                className={inputClasses}
              />
            </label>

            <div className="grid grid-cols-1 md:grid-cols-2 gap-3.5">
              <label className="block space-y-1.5">
                <span className="text-xs text-[#9aa7bc]">Download Mode</span>
                <select
                  aria-label="Pro URL Download Mode"
                  value={job.source.download.mode}
                  onChange={(e) =>
                    onProEdit(job.id, (d) => ({
                      ...d,
                      source: {
                        ...d.source,
                        download: d.source.download
                          ? { ...d.source.download, mode: e.target.value as DownloadMode }
                          : null,
                      },
                    }))
                  }
                  className={selectClasses}
                >
                  <option value="video-audio">Video + Audio</option>
                  <option value="audio-only">Audio Only</option>
                  <option value="subtitles-only">Subtitles Only</option>
                </select>
              </label>

              <label className="block space-y-1.5">
                <span className="text-xs text-[#9aa7bc]">Preferred Stream Quality</span>
                <select
                  aria-label="Pro Preferred Stream Quality"
                  value={job.source.download.preferredQuality}
                  onChange={(e) => {
                    const q = e.target.value as DownloadQuality;
                    const selector =
                      q === 'best'
                        ? 'bestvideo+bestaudio/best'
                        : q === 'audio-best'
                        ? 'bestaudio/best'
                        : `bestvideo[height<=${q.replace('p', '')}]+bestaudio/best`;
                    onProEdit(job.id, (d) => ({
                      ...d,
                      source: {
                        ...d.source,
                        download: d.source.download
                          ? { ...d.source.download, preferredQuality: q, formatSelector: selector }
                          : null,
                      },
                    }));
                  }}
                  className={selectClasses}
                >
                  <option value="best">Best Available</option>
                  <option value="2160p">2160p (4K)</option>
                  <option value="1080p">1080p (Full HD)</option>
                  <option value="720p">720p (HD)</option>
                  <option value="480p">480p (SD)</option>
                  <option value="audio-best">Best Audio</option>
                </select>
              </label>

              <label className="block space-y-1.5">
                <span className="text-xs text-[#9aa7bc]">yt-dlp Format Selector</span>
                <input
                  type="text"
                  aria-label="yt-dlp Format Selector"
                  value={job.source.download.formatSelector}
                  onChange={(e) =>
                    onProEdit(job.id, (d) => ({
                      ...d,
                      source: {
                        ...d.source,
                        download: d.source.download
                          ? { ...d.source.download, formatSelector: e.target.value }
                          : null,
                      },
                    }))
                  }
                  className={inputClasses}
                />
              </label>

              <label className="block space-y-1.5">
                <span className="text-xs text-[#9aa7bc]">Output Naming Template</span>
                <input
                  type="text"
                  aria-label="Output Naming Template"
                  value={job.source.download.outputTemplate}
                  onChange={(e) =>
                    onProEdit(job.id, (d) => ({
                      ...d,
                      source: {
                        ...d.source,
                        download: d.source.download
                          ? { ...d.source.download, outputTemplate: e.target.value }
                          : null,
                      },
                    }))
                  }
                  className={inputClasses}
                />
              </label>

              <label className="block space-y-1.5">
                <span className="text-xs text-[#9aa7bc]">Rate Limit (KB/s, optional)</span>
                <input
                  type="number"
                  aria-label="Download Rate Limit KB/s"
                  min={0}
                  placeholder="Unlimited"
                  value={job.source.download.rateLimitKbps ?? ''}
                  onChange={(e) =>
                    onProEdit(job.id, (d) => ({
                      ...d,
                      source: {
                        ...d.source,
                        download: d.source.download
                          ? {
                              ...d.source.download,
                              rateLimitKbps:
                                e.target.value === ''
                                  ? null
                                  : Math.max(50, Number(e.target.value) || 50),
                            }
                          : null,
                      },
                    }))
                  }
                  className={inputClasses}
                />
              </label>

              <label className="block space-y-1.5">
                <span className="text-xs text-[#9aa7bc]">Browser Auth Cookies</span>
                <select
                  aria-label="Cookies From Browser"
                  value={job.source.download.cookiesFromBrowser}
                  onChange={(e) =>
                    onProEdit(job.id, (d) => ({
                      ...d,
                      source: {
                        ...d.source,
                        download: d.source.download
                          ? {
                              ...d.source.download,
                              cookiesFromBrowser: e.target.value as DownloadSpec['cookiesFromBrowser'],
                            }
                          : null,
                      },
                    }))
                  }
                  className={selectClasses}
                >
                  <option value="none">None (Public)</option>
                  <option value="chrome">Chrome</option>
                  <option value="firefox">Firefox</option>
                  <option value="edge">Edge</option>
                  <option value="safari">Safari</option>
                </select>
              </label>
            </div>

            <div className="flex flex-wrap items-center gap-4 pt-1 text-xs text-[#cbd5e1]">
              <label className="inline-flex items-center gap-2 cursor-pointer">
                <input
                  type="checkbox"
                  checked={job.source.download.remuxWhenCompatible}
                  onChange={(e) =>
                    onProEdit(job.id, (d) => ({
                      ...d,
                      source: {
                        ...d.source,
                        download: d.source.download
                          ? { ...d.source.download, remuxWhenCompatible: e.target.checked }
                          : null,
                      },
                    }))
                  }
                  className="accent-[#3b82f6]"
                />
                <span>Remux when compatible (skip re-encode)</span>
              </label>

              <label className="inline-flex items-center gap-2 cursor-pointer">
                <input
                  type="checkbox"
                  checked={job.source.download.embedChapters}
                  onChange={(e) =>
                    onProEdit(job.id, (d) => ({
                      ...d,
                      source: {
                        ...d.source,
                        download: d.source.download
                          ? { ...d.source.download, embedChapters: e.target.checked }
                          : null,
                      },
                    }))
                  }
                  className="accent-[#3b82f6]"
                />
                <span>Embed Chapters</span>
              </label>

              <label className="inline-flex items-center gap-2 cursor-pointer">
                <input
                  type="checkbox"
                  checked={job.source.download.embedThumbnail}
                  onChange={(e) =>
                    onProEdit(job.id, (d) => ({
                      ...d,
                      source: {
                        ...d.source,
                        download: d.source.download
                          ? { ...d.source.download, embedThumbnail: e.target.checked }
                          : null,
                      },
                    }))
                  }
                  className="accent-[#3b82f6]"
                />
                <span>Embed Cover Art</span>
              </label>

              <label className="inline-flex items-center gap-2">
                <span className="text-[#9aa7bc]">Subs:</span>
                <select
                  aria-label="Downloader Subtitle Action"
                  value={job.source.download.subtitleAction}
                  onChange={(e) =>
                    onProEdit(job.id, (d) => ({
                      ...d,
                      source: {
                        ...d.source,
                        download: d.source.download
                          ? {
                              ...d.source.download,
                              subtitleAction: e.target.value as DownloadSpec['subtitleAction'],
                            }
                          : null,
                      },
                    }))
                  }
                  className="px-2 py-1 rounded bg-[#161a24] border border-[#333d50] text-xs text-[#eef2f7]"
                >
                  <option value="none">None</option>
                  <option value="sidecar">Sidecar</option>
                  <option value="embed">Soft Embed</option>
                  <option value="burn-in">Burn-In</option>
                </select>
              </label>
            </div>
          </div>
        </CollapsibleCard>
      )}

      {/* Smart Size Compressor (Target MB / % Reduction / 2-Pass) */}
      <CollapsibleCard
        title="Smart Size Compressor"
        defaultOpen={job.compressor.enabled}
        badge={hasBranch('compressor') ? 'Customized' : job.compressor.enabled ? 'Active' : undefined}
      >
        <div className="flex items-center justify-between gap-3 px-3 py-2 rounded-lg bg-[#161a24] border border-[#333d50]">
          <div>
            <span className="text-xs font-semibold text-[#eef2f7]">
              Enable Target Size Compression
            </span>
            <p className="text-[11px] text-[#8593ab]">
              Automatically computes constrained video bitrate to hit a target MB or % reduction
            </p>
          </div>
          <button
            type="button"
            role="switch"
            aria-checked={job.compressor.enabled}
            aria-label="Toggle Smart Size Compressor"
            onClick={() =>
              onProEdit(job.id, (d) => ({
                ...d,
                compressor: {
                  ...d.compressor,
                  enabled: !d.compressor.enabled,
                  targetSizeMb:
                    d.compressor.targetSizeMb ??
                    Math.max(5, Math.round((d.probe.fileSizeBytes / (1024 * 1024)) * 0.5)),
                },
              }))
            }
            className={`relative w-10 h-5 rounded-full transition-colors shrink-0 cursor-pointer ${
              job.compressor.enabled ? 'bg-[#3b82f6]' : 'bg-[#353f54]'
            }`}
          >
            <span
              className={`absolute top-0.5 left-0.5 w-4 h-4 rounded-full bg-white transition-transform ${
                job.compressor.enabled ? 'translate-x-5' : 'translate-x-0'
              }`}
            />
          </button>
        </div>

        {job.compressor.enabled && (
          <div className="grid grid-cols-1 md:grid-cols-3 gap-3.5 items-end">
            <label className="block space-y-1.5">
              <span className="text-xs text-[#9aa7bc]">Compression Mode</span>
              <select
                aria-label="Compression Mode"
                value={job.compressor.mode}
                onChange={(e) =>
                  onProEdit(job.id, (d) => ({
                    ...d,
                    compressor: {
                      ...d.compressor,
                      mode: e.target.value as ConversionJobState['compressor']['mode'],
                    },
                  }))
                }
                className={selectClasses}
              >
                <option value="target-mb">Exact Target MB</option>
                <option value="percent-reduction">Percent Smaller (%)</option>
                <option value="quality">CRF / Quality Guided</option>
              </select>
            </label>

            {job.compressor.mode === 'target-mb' ? (
              <label className="block space-y-1.5">
                <span className="text-xs text-[#9aa7bc]">Target Size (MB)</span>
                <input
                  type="number"
                  aria-label="Target Size in MB"
                  min={1}
                  max={50000}
                  value={job.compressor.targetSizeMb ?? 25}
                  onChange={(e) =>
                    onProEdit(job.id, (d) => ({
                      ...d,
                      compressor: {
                        ...d.compressor,
                        targetSizeMb: Math.max(1, Number(e.target.value) || 1),
                      },
                    }))
                  }
                  className={inputClasses}
                />
              </label>
            ) : (
              <label className="block space-y-1.5">
                <span className="text-xs text-[#9aa7bc]">
                  Size Reduction ({job.compressor.reductionPercent}%)
                </span>
                <input
                  type="range"
                  aria-label="Compression Reduction Percent"
                  min={15}
                  max={85}
                  step={5}
                  value={job.compressor.reductionPercent}
                  onChange={(e) =>
                    onProEdit(job.id, (d) => ({
                      ...d,
                      compressor: { ...d.compressor, reductionPercent: Number(e.target.value) },
                    }))
                  }
                  className="ntk-slider w-full"
                />
              </label>
            )}

            <div className="flex flex-col gap-2">
              <label className="inline-flex items-center gap-2 px-3 py-2 rounded-lg bg-[#161a24] border border-[#333d50] text-xs text-[#dce4f0] cursor-pointer">
                <input
                  type="checkbox"
                  checked={job.compressor.twoPass}
                  onChange={(e) =>
                    onProEdit(job.id, (d) => ({
                      ...d,
                      compressor: { ...d.compressor, twoPass: e.target.checked },
                    }))
                  }
                  className="accent-[#3b82f6]"
                />
                <span>2-Pass Precision Bitrate</span>
              </label>

              <label className="inline-flex items-center gap-2 px-3 py-2 rounded-lg bg-[#161a24] border border-[#333d50] text-xs text-[#dce4f0] cursor-pointer">
                <input
                  type="checkbox"
                  checked={job.compressor.vfr}
                  onChange={(e) =>
                    onProEdit(job.id, (d) => ({
                      ...d,
                      compressor: { ...d.compressor, vfr: e.target.checked },
                    }))
                  }
                  className="accent-[#3b82f6]"
                />
                <span>VFR (Variable Frame Rate)</span>
              </label>
            </div>
          </div>
        )}

        {job.compressor.enabled && computedCompKbps !== null && (
          <div className="text-xs font-mono text-[#93c5fd] bg-[#161a24] border border-[#2d3648] rounded-lg px-3 py-2">
            Computed target video budget: {computedCompKbps} kbps
            {job.compressor.twoPass ? ' (Two-Pass VBR)' : ' (Single-Pass VBR)'}
            {job.compressor.vfr ? ' · VFR' : ''}
          </div>
        )}
      </CollapsibleCard>

      {/* Trim, Crop, Rotate & GIF */}
      <CollapsibleCard
        title="Trim, Crop, Rotate & GIF"
        defaultOpen={job.edit.trimEnabled || job.container === 'gif'}
        badge={hasBranch('edit.trimCropRotate') ? 'Customized' : undefined}
      >
        <div className="grid grid-cols-1 md:grid-cols-3 gap-3.5 items-end">
          <label className="inline-flex items-center gap-2 px-3 py-2.5 rounded-lg bg-[#161a24] border border-[#333d50] text-xs text-[#dce4f0] cursor-pointer">
            <input
              type="checkbox"
              checked={job.edit.trimEnabled}
              onChange={(e) =>
                onProEdit(job.id, (d) => ({
                  ...d,
                  edit: {
                    ...d.edit,
                    trimEnabled: e.target.checked,
                    endSec:
                      d.edit.endSec ??
                      (d.probe.durationSec > 0 ? Math.min(d.probe.durationSec, 30) : 15),
                  },
                }))
              }
              className="accent-[#3b82f6]"
            />
            <span>Enable Clip Trim</span>
          </label>

          <label className="block space-y-1.5">
            <span className="text-xs text-[#9aa7bc]">Start Time (sec)</span>
            <input
              type="number"
              aria-label="Trim Start Seconds"
              min={0}
              disabled={!job.edit.trimEnabled}
              value={job.edit.startSec}
              onChange={(e) =>
                onProEdit(job.id, (d) => ({
                  ...d,
                  edit: { ...d.edit, startSec: Math.max(0, Number(e.target.value) || 0) },
                }))
              }
              className={`${inputClasses} disabled:opacity-45`}
            />
          </label>

          <label className="block space-y-1.5">
            <span className="text-xs text-[#9aa7bc]">End Time (sec)</span>
            <input
              type="number"
              aria-label="Trim End Seconds"
              min={0}
              disabled={!job.edit.trimEnabled}
              value={job.edit.endSec ?? ''}
              placeholder="Full"
              onChange={(e) =>
                onProEdit(job.id, (d) => ({
                  ...d,
                  edit: {
                    ...d.edit,
                    endSec: e.target.value === '' ? null : Math.max(0, Number(e.target.value)),
                  },
                }))
              }
              className={`${inputClasses} disabled:opacity-45`}
            />
          </label>
        </div>

        <div className="grid grid-cols-1 md:grid-cols-3 gap-3.5 items-end">
          <label className="block space-y-1.5">
            <span className="text-xs text-[#9aa7bc]">Aspect Ratio Crop</span>
            <select
              aria-label="Aspect Ratio Crop"
              value={job.edit.cropAspect}
              onChange={(e) =>
                onProEdit(job.id, (d) => ({
                  ...d,
                  edit: { ...d.edit, cropAspect: e.target.value as CropAspectRatio },
                }))
              }
              className={selectClasses}
            >
              <option value="none">No Crop (Original)</option>
              <option value="16:9">16:9 Widescreen</option>
              <option value="9:16">9:16 Vertical / Shorts</option>
              <option value="1:1">1:1 Square</option>
              <option value="4:5">4:5 Social Feed</option>
              <option value="4:3">4:3 Classic</option>
            </select>
          </label>

          <label className="block space-y-1.5">
            <span className="text-xs text-[#9aa7bc]">Rotation</span>
            <select
              aria-label="Video Rotation"
              value={String(job.edit.rotation)}
              onChange={(e) =>
                onProEdit(job.id, (d) => ({
                  ...d,
                  edit: { ...d.edit, rotation: Number(e.target.value) as RotationDegrees },
                }))
              }
              className={selectClasses}
            >
              <option value="0">0° (None)</option>
              <option value="90">90° Clockwise</option>
              <option value="180">180° Upside Down</option>
              <option value="270">270° Counter-CW</option>
            </select>
          </label>

          <div className="flex items-center gap-3 px-3 py-2.5 rounded-lg bg-[#161a24] border border-[#333d50] text-xs text-[#dce4f0]">
            <label className="inline-flex items-center gap-1.5 cursor-pointer">
              <input
                type="checkbox"
                checked={job.edit.flipHorizontal}
                onChange={(e) =>
                  onProEdit(job.id, (d) => ({
                    ...d,
                    edit: { ...d.edit, flipHorizontal: e.target.checked },
                  }))
                }
                className="accent-[#3b82f6]"
              />
              <span>Flip H</span>
            </label>
            <label className="inline-flex items-center gap-1.5 cursor-pointer">
              <input
                type="checkbox"
                checked={job.edit.flipVertical}
                onChange={(e) =>
                  onProEdit(job.id, (d) => ({
                    ...d,
                    edit: { ...d.edit, flipVertical: e.target.checked },
                  }))
                }
                className="accent-[#3b82f6]"
              />
              <span>Flip V</span>
            </label>
          </div>
        </div>

        {/* Speed & Metadata Tags */}
        <div className="grid grid-cols-1 md:grid-cols-3 gap-3 items-end pt-2 border-t border-[#2c3446]">
          <label className="block space-y-1.5">
            <span className="text-xs text-[#9aa7bc]">
              Playback Speed ({job.edit.playbackSpeed.toFixed(2)}x)
            </span>
            <select
              aria-label="Playback Speed"
              value={String(job.edit.playbackSpeed)}
              onChange={(e) =>
                onProEdit(job.id, (d) => ({
                  ...d,
                  edit: { ...d.edit, playbackSpeed: Number(e.target.value) || 1 },
                }))
              }
              className={selectClasses}
            >
              <option value="0.5">0.5x (Half Speed)</option>
              <option value="0.75">0.75x (Slow)</option>
              <option value="1">1.0x (Original)</option>
              <option value="1.25">1.25x (Brisk)</option>
              <option value="1.5">1.5x (Fast)</option>
              <option value="2">2.0x (Double Speed)</option>
            </select>
          </label>

          <label className="block space-y-1.5">
            <span className="text-xs text-[#9aa7bc]">Metadata Title Tag</span>
            <input
              type="text"
              aria-label="Metadata Title Tag"
              placeholder="Keep original"
              disabled={job.edit.metadata.stripAll}
              value={job.edit.metadata.title}
              onChange={(e) =>
                onProEdit(job.id, (d) => ({
                  ...d,
                  edit: { ...d.edit, metadata: { ...d.edit.metadata, title: e.target.value } },
                }))
              }
              className={`${inputClasses} disabled:opacity-45`}
            />
          </label>

          <label className="inline-flex items-center gap-2 px-3 py-2.5 rounded-lg bg-[#161a24] border border-[#333d50] text-xs text-[#dce4f0] cursor-pointer">
            <input
              type="checkbox"
              checked={job.edit.metadata.stripAll}
              onChange={(e) =>
                onProEdit(job.id, (d) => ({
                  ...d,
                  edit: {
                    ...d.edit,
                    metadata: { ...d.edit.metadata, stripAll: e.target.checked },
                  },
                }))
              }
              className="accent-[#3b82f6]"
            />
            <span>Strip All Metadata / EXIF</span>
          </label>
        </div>

        {job.container === 'gif' && (
          <div className="grid grid-cols-1 md:grid-cols-3 gap-3.5 pt-2 border-t border-[#2c3446] items-end">
            <label className="block space-y-1.5">
              <span className="text-xs text-[#9aa7bc]">GIF Frame Rate (fps)</span>
              <input
                type="number"
                min={5}
                max={30}
                value={job.edit.gifFps}
                onChange={(e) =>
                  onProEdit(job.id, (d) => ({
                    ...d,
                    edit: { ...d.edit, gifFps: Math.min(30, Math.max(5, Number(e.target.value) || 15)) },
                  }))
                }
                className={inputClasses}
              />
            </label>
            <label className="block space-y-1.5">
              <span className="text-xs text-[#9aa7bc]">GIF Width (px)</span>
              <input
                type="number"
                min={160}
                max={1280}
                step={20}
                value={job.edit.gifWidth}
                onChange={(e) =>
                  onProEdit(job.id, (d) => ({
                    ...d,
                    edit: {
                      ...d.edit,
                      gifWidth: Math.min(1280, Math.max(160, Number(e.target.value) || 480)),
                    },
                  }))
                }
                className={inputClasses}
              />
            </label>
            <label className="inline-flex items-center gap-2 px-3 py-2.5 rounded-lg bg-[#161a24] border border-[#333d50] text-xs text-[#dce4f0] cursor-pointer">
              <input
                type="checkbox"
                checked={job.edit.gifLoop}
                onChange={(e) =>
                  onProEdit(job.id, (d) => ({
                    ...d,
                    edit: { ...d.edit, gifLoop: e.target.checked },
                  }))
                }
                className="accent-[#3b82f6]"
              />
              <span>Infinite Loop</span>
            </label>
          </div>
        )}

        {/* Custom Crop Box (Optional Pixel Coordinates) */}
        <div className="pt-2 border-t border-[#2c3446] space-y-2">
          <label className="inline-flex items-center gap-2 text-xs text-[#dce4f0] cursor-pointer">
            <input
              type="checkbox"
              checked={job.edit.cropBox !== null}
              onChange={(e) =>
                onProEdit(job.id, (d) => ({
                  ...d,
                  edit: {
                    ...d.edit,
                    cropBox: e.target.checked
                      ? {
                          x: 0,
                          y: 0,
                          width: d.probe.width ?? 1280,
                          height: d.probe.height ?? 720,
                        }
                      : null,
                  },
                }))
              }
              className="accent-[#3b82f6]"
            />
            <span>Custom Pixel Crop Box (x, y, width, height)</span>
          </label>

          {job.edit.cropBox && (
            <div className="grid grid-cols-2 md:grid-cols-4 gap-2">
              {(['x', 'y', 'width', 'height'] as const).map((field) => (
                <label key={field} className="block space-y-1">
                  <span className="text-[11px] text-[#9aa7bc] uppercase">{field}</span>
                  <input
                    type="number"
                    min={0}
                    value={job.edit.cropBox?.[field] ?? 0}
                    onChange={(e) =>
                      onProEdit(job.id, (d) => ({
                        ...d,
                        edit: {
                          ...d.edit,
                          cropBox: d.edit.cropBox
                            ? { ...d.edit.cropBox, [field]: Math.max(0, Number(e.target.value) || 0) }
                            : null,
                        },
                      }))
                    }
                    className={inputClasses}
                  />
                </label>
              ))}
            </div>
          )}
        </div>

        {/* Lossless Cut & Join Segment List */}
        <div className="pt-2 border-t border-[#2c3446] space-y-2.5">
          <div className="flex items-center justify-between gap-2">
            <label className="inline-flex items-center gap-2 text-xs text-[#dce4f0] cursor-pointer">
              <input
                type="checkbox"
                checked={job.edit.losslessCutJoin.enabled}
                onChange={(e) =>
                  onProEdit(job.id, (d) => ({
                    ...d,
                    edit: {
                      ...d.edit,
                      losslessCutJoin: {
                        ...d.edit.losslessCutJoin,
                        enabled: e.target.checked,
                      },
                    },
                  }))
                }
                className="accent-[#3b82f6]"
              />
              <span>Lossless Cut &amp; Join List (-c copy segments / concat)</span>
            </label>

            {job.edit.losslessCutJoin.enabled && (
              <button
                type="button"
                onClick={() =>
                  onProEdit(job.id, (d) => {
                    const count = d.edit.losslessCutJoin.segments.length;
                    const start = count * 15;
                    return {
                      ...d,
                      edit: {
                        ...d.edit,
                        losslessCutJoin: {
                          ...d.edit.losslessCutJoin,
                          segments: [
                            ...d.edit.losslessCutJoin.segments,
                            {
                              id: `seg-${Date.now()}-${count}`,
                              startSec: start,
                              endSec: start + 10,
                              label: `Clip ${count + 1}`,
                            },
                          ],
                        },
                      },
                    };
                  })
                }
                className="inline-flex items-center gap-1 px-2.5 py-1 rounded-md text-xs font-medium bg-[#253652] border border-[#3b82f6]/45 text-[#dbeafe] hover:bg-[#2c4266] cursor-pointer"
              >
                <Plus className="w-3 h-3" />
                Add Segment
              </button>
            )}
          </div>

          {job.edit.losslessCutJoin.enabled && (
            <div className="space-y-2">
              {job.edit.losslessCutJoin.segments.map((seg, idx) => (
                <div
                  key={seg.id}
                  className="grid grid-cols-12 gap-2 items-center bg-[#161a24] border border-[#2c3446] rounded-lg p-2"
                >
                  <input
                    type="text"
                    aria-label={`Segment ${idx + 1} label`}
                    value={seg.label}
                    onChange={(e) =>
                      onProEdit(job.id, (d) => ({
                        ...d,
                        edit: {
                          ...d.edit,
                          losslessCutJoin: {
                            ...d.edit.losslessCutJoin,
                            segments: d.edit.losslessCutJoin.segments.map((s) =>
                              s.id === seg.id ? { ...s, label: e.target.value } : s
                            ),
                          },
                        },
                      }))
                    }
                    className="col-span-5 px-2 py-1 rounded bg-[#1d2330] border border-[#333d50] text-xs text-[#eef2f7]"
                  />
                  <input
                    type="number"
                    aria-label={`Segment ${idx + 1} start`}
                    min={0}
                    value={seg.startSec}
                    onChange={(e) =>
                      onProEdit(job.id, (d) => ({
                        ...d,
                        edit: {
                          ...d.edit,
                          losslessCutJoin: {
                            ...d.edit.losslessCutJoin,
                            segments: d.edit.losslessCutJoin.segments.map((s) =>
                              s.id === seg.id ? { ...s, startSec: Math.max(0, Number(e.target.value) || 0) } : s
                            ),
                          },
                        },
                      }))
                    }
                    className="col-span-3 px-2 py-1 rounded bg-[#1d2330] border border-[#333d50] text-xs font-mono text-[#eef2f7]"
                  />
                  <input
                    type="number"
                    aria-label={`Segment ${idx + 1} end`}
                    min={0}
                    value={seg.endSec}
                    onChange={(e) =>
                      onProEdit(job.id, (d) => ({
                        ...d,
                        edit: {
                          ...d.edit,
                          losslessCutJoin: {
                            ...d.edit.losslessCutJoin,
                            segments: d.edit.losslessCutJoin.segments.map((s) =>
                              s.id === seg.id ? { ...s, endSec: Math.max(0, Number(e.target.value) || 0) } : s
                            ),
                          },
                        },
                      }))
                    }
                    className="col-span-3 px-2 py-1 rounded bg-[#1d2330] border border-[#333d50] text-xs font-mono text-[#eef2f7]"
                  />
                  <button
                    type="button"
                    aria-label={`Remove segment ${seg.label}`}
                    onClick={() =>
                      onProEdit(job.id, (d) => ({
                        ...d,
                        edit: {
                          ...d.edit,
                          losslessCutJoin: {
                            ...d.edit.losslessCutJoin,
                            segments: d.edit.losslessCutJoin.segments.filter((s) => s.id !== seg.id),
                          },
                        },
                      }))
                    }
                    className="col-span-1 flex justify-center text-[#9aa7bc] hover:text-[#fca5a5] cursor-pointer"
                  >
                    <Trash2 className="w-3.5 h-3.5" />
                  </button>
                </div>
              ))}

              <label className="block space-y-1">
                <span className="text-[11px] text-[#9aa7bc]">
                  Merge / Join Additional Clips (comma-separated paths)
                </span>
                <input
                  type="text"
                  placeholder="intro.mp4, outro.mp4"
                  value={job.edit.losslessCutJoin.mergeInputPaths.join(', ')}
                  onChange={(e) =>
                    onProEdit(job.id, (d) => ({
                      ...d,
                      edit: {
                        ...d.edit,
                        losslessCutJoin: {
                          ...d.edit.losslessCutJoin,
                          mergeInputPaths: e.target.value
                            .split(',')
                            .map((s) => s.trim())
                            .filter(Boolean),
                        },
                      },
                    }))
                  }
                  className={inputClasses}
                />
              </label>
            </div>
          )}
        </div>
      </CollapsibleCard>

      {/* Watermark Overlay */}
      <CollapsibleCard
        title="Watermark Overlay"
        defaultOpen={job.watermark.enabled}
        badge={hasBranch('edit.watermark') ? 'Customized' : undefined}
      >
        <div className="flex items-center justify-between gap-3 px-3 py-2 rounded-lg bg-[#161a24] border border-[#333d50]">
          <span className="text-xs font-semibold text-[#eef2f7]">Enable Text / Logo Watermark</span>
          <button
            type="button"
            role="switch"
            aria-checked={job.watermark.enabled}
            aria-label="Toggle Watermark"
            onClick={() =>
              onProEdit(job.id, (d) => ({
                ...d,
                watermark: { ...d.watermark, enabled: !d.watermark.enabled },
              }))
            }
            className={`relative w-10 h-5 rounded-full transition-colors cursor-pointer ${
              job.watermark.enabled ? 'bg-[#3b82f6]' : 'bg-[#353f54]'
            }`}
          >
            <span
              className={`absolute top-0.5 left-0.5 w-4 h-4 rounded-full bg-white transition-transform ${
                job.watermark.enabled ? 'translate-x-5' : 'translate-x-0'
              }`}
            />
          </button>
        </div>

        {job.watermark.enabled && (
          <div className="grid grid-cols-1 md:grid-cols-2 gap-3.5">
            <label className="block space-y-1.5">
              <span className="text-xs text-[#9aa7bc]">Watermark Type</span>
              <select
                aria-label="Watermark Type"
                value={job.watermark.kind}
                onChange={(e) =>
                  onProEdit(job.id, (d) => ({
                    ...d,
                    watermark: { ...d.watermark, kind: e.target.value as 'text' | 'image' },
                  }))
                }
                className={selectClasses}
              >
                <option value="text">Text (drawtext)</option>
                <option value="image">Image Logo (overlay)</option>
              </select>
            </label>

            <label className="block space-y-1.5">
              <span className="text-xs text-[#9aa7bc]">
                {job.watermark.kind === 'text' ? 'Watermark Text' : 'Logo File Path'}
              </span>
              <input
                type="text"
                aria-label="Watermark Content"
                value={job.watermark.kind === 'text' ? job.watermark.text : job.watermark.imagePath}
                placeholder={job.watermark.kind === 'text' ? 'NTK Media' : 'logo.png'}
                onChange={(e) =>
                  onProEdit(job.id, (d) => ({
                    ...d,
                    watermark:
                      d.watermark.kind === 'text'
                        ? { ...d.watermark, text: e.target.value }
                        : { ...d.watermark, imagePath: e.target.value },
                  }))
                }
                className={inputClasses}
              />
            </label>

            <label className="block space-y-1.5">
              <span className="text-xs text-[#9aa7bc]">Position</span>
              <select
                aria-label="Watermark Position"
                value={job.watermark.position}
                onChange={(e) =>
                  onProEdit(job.id, (d) => ({
                    ...d,
                    watermark: { ...d.watermark, position: e.target.value as WatermarkPosition },
                  }))
                }
                className={selectClasses}
              >
                <option value="bottom-right">Bottom Right</option>
                <option value="bottom-left">Bottom Left</option>
                <option value="top-right">Top Right</option>
                <option value="top-left">Top Left</option>
                <option value="center">Center</option>
              </select>
            </label>

            <div className="grid grid-cols-2 gap-2.5">
              <label className="block space-y-1.5">
                <span className="text-xs text-[#9aa7bc]">
                  Opacity ({Math.round(job.watermark.opacity * 100)}%)
                </span>
                <input
                  type="range"
                  min={0.1}
                  max={1}
                  step={0.05}
                  value={job.watermark.opacity}
                  onChange={(e) =>
                    onProEdit(job.id, (d) => ({
                      ...d,
                      watermark: { ...d.watermark, opacity: Number(e.target.value) },
                    }))
                  }
                  className="ntk-slider w-full mt-2"
                />
              </label>

              <label className="block space-y-1.5">
                <span className="text-xs text-[#9aa7bc]">Margin (px)</span>
                <input
                  type="number"
                  min={0}
                  max={200}
                  value={job.watermark.marginPx}
                  onChange={(e) =>
                    onProEdit(job.id, (d) => ({
                      ...d,
                      watermark: { ...d.watermark, marginPx: Math.max(0, Number(e.target.value) || 0) },
                    }))
                  }
                  className={inputClasses}
                />
              </label>
            </div>
          </div>
        )}
      </CollapsibleCard>

      {/* Image & Document Batch Options */}
      {(job.probe.mediaKind === 'image' ||
        job.probe.mediaKind === 'document' ||
        job.probe.mediaKind === 'subtitle') && (
        <CollapsibleCard
          title="Image & Document Batch Options"
          defaultOpen={true}
          badge={hasBranch('imageDoc') ? 'Customized' : undefined}
        >
          <div className="grid grid-cols-1 md:grid-cols-3 gap-3.5 items-end">
            <label className="block space-y-1.5">
              <span className="text-xs text-[#9aa7bc]">Quality ({job.imageDoc.quality}%)</span>
              <input
                type="range"
                min={20}
                max={100}
                value={job.imageDoc.quality}
                onChange={(e) =>
                  onProEdit(job.id, (d) => ({
                    ...d,
                    imageDoc: { ...d.imageDoc, quality: Number(e.target.value) },
                  }))
                }
                className="ntk-slider w-full"
              />
            </label>

            <label className="block space-y-1.5">
              <span className="text-xs text-[#9aa7bc]">Resize Width (px)</span>
              <input
                type="number"
                placeholder="Original"
                min={32}
                max={8192}
                value={job.imageDoc.resizeWidth ?? ''}
                onChange={(e) =>
                  onProEdit(job.id, (d) => ({
                    ...d,
                    imageDoc: {
                      ...d.imageDoc,
                      resizeWidth: e.target.value === '' ? null : Math.max(32, Number(e.target.value)),
                    },
                  }))
                }
                className={inputClasses}
              />
            </label>

            <label className="block space-y-1.5">
              <span className="text-xs text-[#9aa7bc]">PDF Page Size</span>
              <select
                value={job.imageDoc.pdfPageSize}
                onChange={(e) =>
                  onProEdit(job.id, (d) => ({
                    ...d,
                    imageDoc: {
                      ...d.imageDoc,
                      pdfPageSize: e.target.value as 'a4' | 'letter' | 'fit',
                    },
                  }))
                }
                className={selectClasses}
              >
                <option value="a4">A4 Standard</option>
                <option value="letter">US Letter</option>
                <option value="fit">Fit to Image</option>
              </select>
            </label>
          </div>

          <label className="inline-flex items-center gap-2 text-xs text-[#dce4f0] cursor-pointer">
            <input
              type="checkbox"
              checked={job.imageDoc.stripMetadata}
              onChange={(e) =>
                onProEdit(job.id, (d) => ({
                  ...d,
                  imageDoc: { ...d.imageDoc, stripMetadata: e.target.checked },
                }))
              }
              className="accent-[#3b82f6]"
            />
            <span>Strip EXIF / GPS privacy metadata</span>
          </label>
        </CollapsibleCard>
      )}

      {/* Phase 2 Smart Tools & Screen/App Capture AST Hooks */}
      <CollapsibleCard
        title="Phase 2 Smart Tools & Capture Hooks"
        defaultOpen={false}
        badge={hasBranch('smartTools') ? 'Configured' : 'Rust Ready'}
      >
        <p className="text-[11px] text-[#8593ab]">
          AST v2.0.0 hooks serialized into JSON &amp; <code className="font-mono">ntk_core_spec.rs</code> for native Phase 2 execution.
        </p>

        <div className="flex flex-wrap items-center gap-4 px-3 py-2.5 rounded-lg bg-[#161a24] border border-[#30394c] text-xs text-[#dce4f0]">
          <label className="inline-flex items-center gap-2 cursor-pointer">
            <input
              type="checkbox"
              checked={job.smartTools.watermarkCleanup}
              onChange={(e) =>
                onProEdit(job.id, (d) => ({
                  ...d,
                  smartTools: { ...d.smartTools, watermarkCleanup: e.target.checked },
                }))
              }
              className="accent-[#3b82f6]"
            />
            <span>Watermark Cleanup</span>
          </label>

          <label className="inline-flex items-center gap-2 cursor-pointer">
            <input
              type="checkbox"
              checked={job.smartTools.backgroundRemoval}
              onChange={(e) =>
                onProEdit(job.id, (d) => ({
                  ...d,
                  smartTools: { ...d.smartTools, backgroundRemoval: e.target.checked },
                }))
              }
              className="accent-[#3b82f6]"
            />
            <span>Background Removal</span>
          </label>

          <label className="inline-flex items-center gap-2 cursor-pointer">
            <input
              type="checkbox"
              checked={job.smartTools.restorationColorize}
              onChange={(e) =>
                onProEdit(job.id, (d) => ({
                  ...d,
                  smartTools: { ...d.smartTools, restorationColorize: e.target.checked },
                }))
              }
              className="accent-[#3b82f6]"
            />
            <span>Restoration / Colorize</span>
          </label>

          <label className="inline-flex items-center gap-2 cursor-pointer">
            <input
              type="checkbox"
              checked={job.smartTools.sceneDetection}
              onChange={(e) =>
                onProEdit(job.id, (d) => ({
                  ...d,
                  smartTools: { ...d.smartTools, sceneDetection: e.target.checked },
                }))
              }
              className="accent-[#3b82f6]"
            />
            <span>Scene Detection</span>
          </label>

          <label className="inline-flex items-center gap-2 cursor-pointer">
            <input
              type="checkbox"
              checked={job.smartTools.autoTranscribe.enabled}
              onChange={(e) =>
                onProEdit(job.id, (d) => ({
                  ...d,
                  smartTools: {
                    ...d.smartTools,
                    autoTranscribe: {
                      ...d.smartTools.autoTranscribe,
                      enabled: e.target.checked,
                    },
                  },
                }))
              }
              className="accent-[#3b82f6]"
            />
            <span>Auto-Transcribe Captions</span>
          </label>

          <label className="inline-flex items-center gap-2 cursor-pointer">
            <input
              type="checkbox"
              checked={job.smartTools.ttsVoice.enabled}
              onChange={(e) =>
                onProEdit(job.id, (d) => ({
                  ...d,
                  smartTools: {
                    ...d.smartTools,
                    ttsVoice: {
                      ...d.smartTools.ttsVoice,
                      enabled: e.target.checked,
                    },
                  },
                }))
              }
              className="accent-[#3b82f6]"
            />
            <span>TTS Voiceover Track</span>
          </label>
        </div>

        <div className="grid grid-cols-1 md:grid-cols-3 gap-3">
          <label className="block space-y-1.5">
            <span className="text-xs text-[#9aa7bc]">AI Upscale Factor</span>
            <select
              aria-label="AI Upscale Factor"
              value={job.smartTools.aiUpscale}
              onChange={(e) =>
                onProEdit(job.id, (d) => ({
                  ...d,
                  smartTools: {
                    ...d.smartTools,
                    aiUpscale: e.target.value as 'none' | '2x' | '4x',
                  },
                }))
              }
              className={selectClasses}
            >
              <option value="none">None (Native)</option>
              <option value="2x">2x Super-Resolution</option>
              <option value="4x">4x Super-Resolution</option>
            </select>
          </label>

          <label className="block space-y-1.5">
            <span className="text-xs text-[#9aa7bc]">Transcribe Output</span>
            <select
              aria-label="Transcribe Output Format"
              disabled={!job.smartTools.autoTranscribe.enabled}
              value={job.smartTools.autoTranscribe.outputFormat}
              onChange={(e) =>
                onProEdit(job.id, (d) => ({
                  ...d,
                  smartTools: {
                    ...d.smartTools,
                    autoTranscribe: {
                      ...d.smartTools.autoTranscribe,
                      outputFormat: e.target.value as SubtitleFormat,
                    },
                  },
                }))
              }
              className={`${selectClasses} disabled:opacity-45`}
            >
              <option value="srt">SRT (.srt)</option>
              <option value="vtt">WebVTT (.vtt)</option>
              <option value="ass">ASS (.ass)</option>
            </select>
          </label>

          <label className="block space-y-1.5">
            <span className="text-xs text-[#9aa7bc]">Screen / App Capture Profile</span>
            <select
              aria-label="Capture Recorder Profile"
              value={job.smartTools.captureProfile.source}
              onChange={(e) => {
                const src = e.target.value as 'none' | 'screen' | 'window' | 'webcam';
                onProEdit(job.id, (d) => ({
                  ...d,
                  smartTools: {
                    ...d.smartTools,
                    captureProfile: {
                      ...d.smartTools.captureProfile,
                      enabled: src !== 'none',
                      source: src,
                    },
                  },
                }));
              }}
              className={selectClasses}
            >
              <option value="none">Disabled</option>
              <option value="screen">Full Display Capture (60/30fps)</option>
              <option value="window">Application Window Capture</option>
              <option value="webcam">Camera / Webcam Capture</option>
            </select>
          </label>
        </div>
      </CollapsibleCard>
    </>
  );
}
