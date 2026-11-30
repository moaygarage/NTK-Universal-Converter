import type { ConversionJobState, PresetId } from '../core/types';
import {
  CloudDownload,
  FileText,
  Film,
  Globe,
  Headphones,
  Image as ImageIcon,
  Minimize2,
  Play,
  Scissors,
  Smartphone,
  Trophy,
} from 'lucide-react';

export function NtkLogo({ className = 'w-7 h-7' }: { className?: string }) {
  return (
    <svg
      viewBox="0 0 32 32"
      fill="none"
      aria-hidden="true"
      className={className}
    >
      <path
        d="M5 24V8.5C5 7.4 6.3 6.8 7.1 7.6L16 16.5V24C16 25.1 14.7 25.7 13.9 24.9L9 20V24C9 24.6 8.6 25 8 25H6C5.4 25 5 24.6 5 24Z"
        fill="#E6EDF5"
      />
      <path
        d="M16 8V15.5L24.9 24.4C25.7 25.2 27 24.6 27 23.5V8C27 7.4 26.6 7 26 7H24C23.4 7 23 7.4 23 8V12L18.1 7.1C17.3 6.3 16 6.9 16 8Z"
        fill="#93B4E8"
      />
    </svg>
  );
}

export function PresetBadgeIcon({ presetId }: { presetId: PresetId }) {
  switch (presetId) {
    case 'best-universal-video':
      return (
        <div className="w-10 h-10 rounded-lg bg-[#1d3557]/80 border border-[#3b82f6]/35 flex items-center justify-center shrink-0 text-[#60a5fa]">
          <Globe className="w-5 h-5" />
        </div>
      );
    case 'smart-size-compressor':
      return (
        <div className="w-10 h-10 rounded-lg bg-[#3b3016]/80 border border-[#eab308]/35 flex items-center justify-center shrink-0 text-[#facc15]">
          <Minimize2 className="w-5 h-5" />
        </div>
      );
    case 'fast-social-mobile':
      return (
        <div className="w-10 h-10 rounded-lg bg-[#173b2c]/80 border border-[#22c55e]/35 flex items-center justify-center shrink-0 text-[#4ade80]">
          <Smartphone className="w-5 h-5" />
        </div>
      );
    case 'lossless-archival-master':
      return (
        <div className="w-10 h-10 rounded-lg bg-[#3e2912]/80 border border-[#f59e0b]/35 flex items-center justify-center shrink-0 text-[#fbbf24]">
          <Trophy className="w-5 h-5" />
        </div>
      );
    case 'audio-extractor-voice':
      return (
        <div className="w-10 h-10 rounded-lg bg-[#272f40] border border-[#64748b]/40 flex items-center justify-center shrink-0 text-[#cbd5e1]">
          <Headphones className="w-5 h-5" />
        </div>
      );
    case 'gif-quick-clip':
      return (
        <div className="w-10 h-10 rounded-lg bg-[#311f47]/80 border border-[#a855f7]/35 flex items-center justify-center shrink-0 text-[#c084fc]">
          <Scissors className="w-5 h-5" />
        </div>
      );
    case 'image-batch-convert':
      return (
        <div className="w-10 h-10 rounded-lg bg-[#163344]/80 border border-[#38bdf8]/35 flex items-center justify-center shrink-0 text-[#38bdf8]">
          <ImageIcon className="w-5 h-5" />
        </div>
      );
    case 'url-media-downloader':
      return (
        <div className="w-10 h-10 rounded-lg bg-[#123640]/80 border border-[#06b6d4]/35 flex items-center justify-center shrink-0 text-[#22d3ee]">
          <CloudDownload className="w-5 h-5" />
        </div>
      );
  }
}

export function MediaThumb({
  tone,
  mediaKind,
}: {
  tone: ConversionJobState['thumbnailTone'];
  mediaKind: ConversionJobState['probe']['mediaKind'];
}) {
  const gradients: Record<ConversionJobState['thumbnailTone'], string> = {
    mountain: 'from-[#2d3b55] via-[#1f293b] to-[#111622]',
    ocean: 'from-[#1e3a5f] via-[#1c3147] to-[#101926]',
    studio: 'from-[#382d4c] via-[#242038] to-[#131420]',
    forest: 'from-[#1f3b31] via-[#1a2b29] to-[#10181b]',
    audio: 'from-[#283142] via-[#1d2432] to-[#141923]',
    document: 'from-[#1f3547] via-[#1a2838] to-[#121925]',
    stream: 'from-[#123a46] via-[#192c3e] to-[#101824]',
  };

  return (
    <div
      className={`relative w-14 h-9 rounded-md overflow-hidden border border-[#364154] bg-gradient-to-br ${gradients[tone]} flex items-center justify-center shrink-0`}
    >
      {tone === 'stream' ? (
        <CloudDownload className="w-4 h-4 text-[#22d3ee]" />
      ) : mediaKind === 'video' ? (
        <>
          <svg
            viewBox="0 0 56 36"
            className="absolute inset-0 w-full h-full opacity-40"
            aria-hidden="true"
          >
            <path d="M0 28 L16 14 L29 24 L40 12 L56 26 L56 36 L0 36 Z" fill="#0d1117" />
          </svg>
          <span className="relative z-10 w-5 h-5 rounded-full bg-black/55 border border-white/25 flex items-center justify-center">
            <Play className="w-2.5 h-2.5 text-white fill-white ml-0.5" />
          </span>
        </>
      ) : mediaKind === 'audio' ? (
        <div className="flex items-end gap-0.5 h-4" aria-hidden="true">
          <span className="w-0.5 h-2 bg-[#60a5fa] rounded-full" />
          <span className="w-0.5 h-4 bg-[#93c5fd] rounded-full" />
          <span className="w-0.5 h-3 bg-[#60a5fa] rounded-full" />
          <span className="w-0.5 h-4 bg-[#93c5fd] rounded-full" />
          <span className="w-0.5 h-2 bg-[#60a5fa] rounded-full" />
        </div>
      ) : mediaKind === 'image' ? (
        <ImageIcon className="w-4 h-4 text-[#7dd3fc]" />
      ) : mediaKind === 'document' || mediaKind === 'subtitle' ? (
        <FileText className="w-4 h-4 text-[#93c5fd]" />
      ) : (
        <Film className="w-4 h-4 text-slate-300" />
      )}
    </div>
  );
}
