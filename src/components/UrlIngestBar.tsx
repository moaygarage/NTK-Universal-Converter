import React, { useMemo, useState } from 'react';
import type { DownloadMode, DownloadQuality, DownloadSpec } from '../core/types';
import { parseMediaUrls } from '../core/presets';
import { AlertCircle, CheckCircle2, CloudDownload, Link2, ListVideo } from 'lucide-react';

interface UrlIngestBarProps {
  onAddUrls: (rawUrls: string, options: Partial<DownloadSpec>) => void;
  compact?: boolean;
}

export function UrlIngestBar({ onAddUrls, compact = false }: UrlIngestBarProps) {
  const [rawInput, setRawInput] = useState('');
  const [mode, setMode] = useState<DownloadMode>('video-audio');
  const [preferredQuality, setPreferredQuality] = useState<DownloadQuality>('1080p');
  const [remuxWhenCompatible, setRemuxWhenCompatible] = useState(true);
  const [subtitleAction, setSubtitleAction] = useState<DownloadSpec['subtitleAction']>('none');
  const [subtitleLang, setSubtitleLang] = useState('en');
  const [embedChapters, setEmbedChapters] = useState(true);
  const [embedThumbnail, setEmbedThumbnail] = useState(true);
  const [showAdvanced, setShowAdvanced] = useState(false);

  const inspection = useMemo(() => {
    if (!rawInput.trim()) return { entries: [], invalidLines: [] };
    return parseMediaUrls(rawInput);
  }, [rawInput]);

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    if (inspection.entries.length === 0) return;

    onAddUrls(rawInput, {
      mode,
      preferredQuality: mode === 'audio-only' ? 'audio-best' : preferredQuality,
      remuxWhenCompatible,
      subtitleAction,
      subtitleLangs: subtitleLang
        .split(',')
        .map((s) => s.trim())
        .filter(Boolean),
      embedChapters,
      embedThumbnail,
    });
    setRawInput('');
  };

  return (
    <form
      onSubmit={handleSubmit}
      aria-label="URL Media Downloader"
      className="rounded-xl bg-[#1a1f29] border border-[#313b4e] p-4 space-y-3 flex flex-col justify-between"
    >
      <div className="space-y-2.5">
        <div className="flex items-center justify-between gap-2">
          <div className="flex items-center gap-2">
            <CloudDownload className="w-4 h-4 text-[#22d3ee] shrink-0" />
            <span className="text-sm font-semibold text-[#f1f5f9]">
              URL &amp; Batch Link Downloader
            </span>
          </div>
          <button
            type="button"
            onClick={() => setShowAdvanced((v) => !v)}
            aria-expanded={showAdvanced}
            className="text-xs text-[#93c5fd] hover:text-white transition-colors cursor-pointer whitespace-nowrap"
          >
            {showAdvanced ? 'Hide stream options' : 'Stream & subtitle options'}
          </button>
        </div>

        <p className="text-xs text-[#8b98b0]">
          Paste a media URL, playlist, HLS/DASH stream, or multiple links (one per line) to download and convert in one queue.
        </p>

        <div className="relative">
          <Link2
            className="w-4 h-4 text-[#6c7b96] absolute left-3 top-2.5 pointer-events-none"
            aria-hidden="true"
          />
          <textarea
            aria-label="Media URLs to download"
            rows={compact ? 2 : 3}
            value={rawInput}
            onChange={(e) => setRawInput(e.target.value)}
            placeholder="https://example.com/watch?v=... (paste one or multiple links)"
            className="w-full pl-9 pr-3 py-2 rounded-lg bg-[#131720] border border-[#313b4f] text-xs font-mono text-[#eef2f7] placeholder:text-[#5d6b84] focus:outline-none focus:border-[#3b82f6] resize-none"
          />
        </div>

        {/* Live Pre-Flight URL Inspection Feedback */}
        {rawInput.trim().length > 0 && (
          <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
            {inspection.entries.length > 0 ? (
              <div className="flex flex-wrap items-center gap-2 text-[#86efac]">
                <CheckCircle2 className="w-3.5 h-3.5 shrink-0" />
                <span>
                  {inspection.entries.length}{' '}
                  {inspection.entries.length === 1 ? 'stream' : 'streams'} ready:{' '}
                  <span className="font-mono text-[#dcfce7]">
                    {inspection.entries
                      .slice(0, 2)
                      .map((e) => e.platformHint)
                      .join(', ')}
                    {inspection.entries.length > 2 ? ` +${inspection.entries.length - 2}` : ''}
                  </span>
                </span>
                {inspection.entries.some((e) => e.isPlaylist) && (
                  <span className="inline-flex items-center gap-1 text-[#22d3ee]">
                    <ListVideo className="w-3.5 h-3.5" />
                    Playlist detected
                  </span>
                )}
              </div>
            ) : null}
            {inspection.invalidLines.length > 0 && (
              <div className="flex items-center gap-1.5 text-[#fca5a5]">
                <AlertCircle className="w-3.5 h-3.5 shrink-0" />
                <span>
                  {inspection.invalidLines.length} invalid{' '}
                  {inspection.invalidLines.length === 1 ? 'URL' : 'URLs'} ignored
                </span>
              </div>
            )}
          </div>
        )}

        {/* Quick Mode + Quality Row */}
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
          <label className="block space-y-1">
            <span className="text-[11px] text-[#8d9ab0]">Download Mode</span>
            <select
              aria-label="URL Download Mode"
              value={mode}
              onChange={(e) => setMode(e.target.value as DownloadMode)}
              className="w-full px-2.5 py-1.5 rounded-lg bg-[#131720] border border-[#313b4f] text-xs text-[#e6edf5] focus:outline-none focus:border-[#3b82f6]"
            >
              <option value="video-audio">Video + Audio</option>
              <option value="audio-only">Audio Only (Extract)</option>
              <option value="subtitles-only">Subtitles Only</option>
            </select>
          </label>

          <label className="block space-y-1">
            <span className="text-[11px] text-[#8d9ab0]">Target Stream Quality</span>
            <select
              aria-label="Target Stream Quality"
              disabled={mode === 'audio-only' || mode === 'subtitles-only'}
              value={preferredQuality}
              onChange={(e) => setPreferredQuality(e.target.value as DownloadQuality)}
              className="w-full px-2.5 py-1.5 rounded-lg bg-[#131720] border border-[#313b4f] text-xs text-[#e6edf5] focus:outline-none focus:border-[#3b82f6] disabled:opacity-45"
            >
              <option value="best">Best Available</option>
              <option value="2160p">4K Ultra HD (2160p)</option>
              <option value="1080p">Full HD (1080p)</option>
              <option value="720p">HD Ready (720p)</option>
              <option value="480p">Compact (480p)</option>
            </select>
          </label>
        </div>

        {/* Optional Stream / Subtitle / Metadata Controls */}
        {showAdvanced && (
          <div className="pt-2 border-t border-[#2c3445] space-y-2.5">
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
              <label className="block space-y-1">
                <span className="text-[11px] text-[#8d9ab0]">Subtitle Handling</span>
                <select
                  aria-label="URL Subtitle Handling"
                  value={subtitleAction}
                  onChange={(e) =>
                    setSubtitleAction(e.target.value as DownloadSpec['subtitleAction'])
                  }
                  className="w-full px-2.5 py-1.5 rounded-lg bg-[#131720] border border-[#313b4f] text-xs text-[#e6edf5] focus:outline-none focus:border-[#3b82f6]"
                >
                  <option value="none">No Subtitles</option>
                  <option value="sidecar">Download Sidecar (.srt/.vtt)</option>
                  <option value="embed">Embed Soft Subtitles</option>
                  <option value="burn-in">Burn Captions into Video</option>
                </select>
              </label>

              <label className="block space-y-1">
                <span className="text-[11px] text-[#8d9ab0]">Subtitle Languages</span>
                <input
                  type="text"
                  aria-label="Subtitle Languages"
                  disabled={subtitleAction === 'none'}
                  value={subtitleLang}
                  onChange={(e) => setSubtitleLang(e.target.value)}
                  placeholder="en,es"
                  className="w-full px-2.5 py-1.5 rounded-lg bg-[#131720] border border-[#313b4f] text-xs font-mono text-[#e6edf5] focus:outline-none focus:border-[#3b82f6] disabled:opacity-45"
                />
              </label>
            </div>

            <div className="flex flex-wrap items-center gap-x-4 gap-y-2 text-xs text-[#c7d2e3]">
              <label className="inline-flex items-center gap-1.5 cursor-pointer">
                <input
                  type="checkbox"
                  checked={remuxWhenCompatible}
                  onChange={(e) => setRemuxWhenCompatible(e.target.checked)}
                  className="accent-[#3b82f6]"
                />
                <span>Remux when compatible</span>
              </label>
              <label className="inline-flex items-center gap-1.5 cursor-pointer">
                <input
                  type="checkbox"
                  checked={embedChapters}
                  onChange={(e) => setEmbedChapters(e.target.checked)}
                  className="accent-[#3b82f6]"
                />
                <span>Embed chapters</span>
              </label>
              <label className="inline-flex items-center gap-1.5 cursor-pointer">
                <input
                  type="checkbox"
                  checked={embedThumbnail}
                  onChange={(e) => setEmbedThumbnail(e.target.checked)}
                  className="accent-[#3b82f6]"
                />
                <span>Embed thumbnail</span>
              </label>
            </div>
          </div>
        )}
      </div>

      <div className="flex items-center justify-between gap-3 pt-1">
        <span className="text-[11px] text-[#7f8ca3]">
          Enters the unified conversion queue with download DAG stage
        </span>
        <button
          type="submit"
          disabled={inspection.entries.length === 0}
          className="inline-flex items-center gap-1.5 px-4 py-2 rounded-lg text-xs font-semibold bg-[#3b82f6] hover:bg-[#2563eb] text-white transition-colors disabled:opacity-40 disabled:cursor-not-allowed cursor-pointer whitespace-nowrap"
        >
          <CloudDownload className="w-3.5 h-3.5" />
          Add URL{inspection.entries.length > 1 ? `s (${inspection.entries.length})` : ''} to Queue
        </button>
      </div>
    </form>
  );
}
