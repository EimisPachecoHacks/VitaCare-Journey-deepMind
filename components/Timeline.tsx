
import React, { useState, useEffect, useRef, useCallback, forwardRef, useImperativeHandle } from 'react';
import { Play, Pause, X, ChevronLeft, ChevronRight, Volume2, VolumeX } from 'lucide-react';
import { JourneyMilestone } from '../types';

export interface TimelineHandle {
  goToStage: (idx: number) => void;
  getCurrentStage: () => number;
  stopAutoplay: () => void;
}

interface TimelineProps {
  milestones: JourneyMilestone[];
  selectedId: string;
  onSelect: (id: string) => void;
  ttsBackendUrl?: string;
  gender?: string;
  cacheKey?: string;
  procedure?: string;
  patientName?: string;
  onStageChange?: (idx: number, milestone: JourneyMilestone) => void;
}

const Timeline = forwardRef<TimelineHandle, TimelineProps>(
  ({ milestones, selectedId, onSelect, ttsBackendUrl, gender, cacheKey, procedure, patientName, onStageChange }, ref) => {
    const [expandedIdx, setExpandedIdx] = useState<number | null>(null);
    const [isAutoplay, setIsAutoplay] = useState(false);
    const [narrateEnabled, setNarrateEnabled] = useState(true);
    const [isNarrating, setIsNarrating] = useState(false);
    const autoplayRef = useRef<ReturnType<typeof setInterval> | null>(null);
    const audioRef = useRef<HTMLAudioElement | null>(null);
    const narratingRef = useRef(false);
    const items = milestones.slice(0, 8);

    useImperativeHandle(ref, () => ({
      goToStage: (idx: number) => {
        if (idx >= 0 && idx < items.length) {
          // Don't call stopAllAutoplay — just navigate (voice agent drives timing)
          setExpandedIdx(idx);
          onSelect(items[idx].id);
          onStageChange?.(idx, items[idx]);
        }
      },
      getCurrentStage: () => expandedIdx ?? 0,
      stopAutoplay: stopAllAutoplay,
    }));

    const stopAllAutoplay = useCallback(() => {
      setIsAutoplay(false);
      setIsNarrating(false);
      narratingRef.current = false;
      if (autoplayRef.current) {
        clearInterval(autoplayRef.current);
        autoplayRef.current = null;
      }
      if (audioRef.current) {
        audioRef.current.pause();
        audioRef.current = null;
      }
    }, []);

    const [narrationTexts, setNarrationTexts] = useState<string[]>([]);
    const [isLoadingNarrations, setIsLoadingNarrations] = useState(false);

    // Narrated autoplay — AI-generated rich narrations, TTS for each stage
    const startNarratedAutoplay = useCallback(async () => {
      stopAllAutoplay();
      setIsAutoplay(true);
      setIsNarrating(true);
      narratingRef.current = true;

      // Step 1: Generate AI narrations for all stages via Gemini
      let narrations: string[] = [];
      if (ttsBackendUrl) {
        setIsLoadingNarrations(true);
        try {
          const resp = await fetch(`${ttsBackendUrl}/api/timeline/narrate`, {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({
              stages: items.map(m => ({
                timeframe: m.timeframe,
                label: m.label,
                legend: (m as any).legend || undefined,
                description: m.description || undefined,
                clinicalNotes: m.clinicalNotes || undefined,
              })),
              procedure: procedure || 'cosmetic procedure',
              patient_name: patientName || 'you',
            }),
          });
          const data = await resp.json();
          narrations = data.narrations || [];
          setNarrationTexts(narrations);
        } catch (e) {
          console.warn('[Timeline] Failed to generate AI narrations, falling back to basic text:', e);
        }
        setIsLoadingNarrations(false);
      }

      if (!narratingRef.current) return;

      // Step 2: Walk through each stage with TTS
      for (let i = 0; i < items.length; i++) {
        if (!narratingRef.current) break;

        setExpandedIdx(i);
        onSelect(items[i].id);
        onStageChange?.(i, items[i]);

        if (ttsBackendUrl) {
          // Use AI-generated narration if available, fallback to basic text
          const text = narrations[i] || `${items[i].timeframe}: ${(items[i] as any).legend || items[i].label}. ${items[i].description || items[i].clinicalNotes || ''}`;
          try {
            const resp = await fetch(`${ttsBackendUrl}/api/tts/speak`, {
              method: 'POST',
              headers: { 'Content-Type': 'application/json' },
              body: JSON.stringify({ text, gender: gender || 'male', cache_key: `tl_${cacheKey || ''}_${i}` }),
            });
            const data = await resp.json();
            if (data.audio && narratingRef.current) {
              await new Promise<void>(resolve => {
                const audio = new Audio(`data:audio/mp3;base64,${data.audio}`);
                audioRef.current = audio;
                audio.onended = () => { audioRef.current = null; resolve(); };
                audio.onerror = () => { audioRef.current = null; resolve(); };
                audio.play().catch(() => resolve());
              });
            } else if (narratingRef.current) {
              await new Promise(r => setTimeout(r, 3000));
            }
          } catch {
            if (narratingRef.current) await new Promise(r => setTimeout(r, 3000));
          }
        } else {
          await new Promise(r => setTimeout(r, 4000));
        }
      }

      if (narratingRef.current) {
        setExpandedIdx(null);
        stopAllAutoplay();
      }
    }, [items, onSelect, stopAllAutoplay, ttsBackendUrl, gender, cacheKey, procedure, patientName, onStageChange]);

    // Simple autoplay (no narration) — original 2.5s behavior
    const startAutoplay = useCallback(() => {
      stopAllAutoplay();
      setExpandedIdx(0);
      onSelect(items[0]?.id);
      setIsAutoplay(true);

      let currentIdx = 0;
      autoplayRef.current = setInterval(() => {
        const next = currentIdx + 1;
        if (next >= items.length) {
          stopAllAutoplay();
          setExpandedIdx(null);
          return;
        }
        currentIdx = next;
        setExpandedIdx(next);
        onSelect(items[next].id);
      }, 2500);
    }, [items, onSelect, stopAllAutoplay]);

    const toggleAutoplay = () => {
      if (isAutoplay) {
        stopAllAutoplay();
      } else if (narrateEnabled && ttsBackendUrl) {
        startNarratedAutoplay();
      } else {
        startAutoplay();
      }
    };

    const handleThumbnailClick = (idx: number) => {
      stopAllAutoplay();
      onSelect(items[idx].id);
      setExpandedIdx(expandedIdx === idx ? null : idx);
    };

    const navigateExpanded = (dir: -1 | 1) => {
      if (expandedIdx === null) return;
      const next = expandedIdx + dir;
      if (next >= 0 && next < items.length) {
        setExpandedIdx(next);
        onSelect(items[next].id);
      }
    };

    // Cleanup on unmount
    useEffect(() => {
      return () => {
        if (autoplayRef.current) clearInterval(autoplayRef.current);
        if (audioRef.current) { audioRef.current.pause(); audioRef.current = null; }
        narratingRef.current = false;
      };
    }, []);

    const expandedItem = expandedIdx !== null ? items[expandedIdx] : null;

    return (
      <div className="w-full py-6">
        {/* Autoplay controls */}
        <div className="flex justify-end items-center gap-3 mb-4 px-2">
          {/* Narration toggle */}
          {ttsBackendUrl && (
            <button
              onClick={() => setNarrateEnabled(!narrateEnabled)}
              className={`flex items-center gap-1.5 px-3 py-2 rounded-lg text-[9px] font-bold uppercase tracking-wider transition-all ${
                narrateEnabled
                  ? 'bg-blue-50 text-blue-600 border border-blue-200'
                  : 'bg-slate-50 text-slate-400 border border-slate-200'
              }`}
              title={narrateEnabled ? 'Narration enabled' : 'Narration disabled'}
            >
              {narrateEnabled ? <Volume2 size={12} /> : <VolumeX size={12} />}
              Narrate
            </button>
          )}
          <button
            onClick={toggleAutoplay}
            className={`flex items-center gap-2 px-5 py-2.5 rounded-xl text-[10px] font-black uppercase tracking-widest transition-all ${
              isAutoplay
                ? 'bg-blue-600 text-white shadow-lg shadow-blue-200'
                : 'bg-white text-slate-500 border border-slate-200 hover:bg-blue-50 hover:text-blue-600 hover:border-blue-200'
            }`}
          >
            {isLoadingNarrations ? (
              <div className="w-4 h-4 border-2 border-white/30 border-t-white rounded-full animate-spin" />
            ) : isAutoplay ? <Pause size={14} /> : <Play size={14} />}
            {isLoadingNarrations ? 'Preparing...' : isAutoplay ? (isNarrating ? 'Stop Narration' : 'Stop') : 'Autoplay'}
          </button>
        </div>

        <div className="relative px-2">
          {/* Continuous Horizontal Line */}
          <div className="absolute top-[33px] left-0 right-0 h-[3px] bg-blue-100 rounded-full z-0" />

          <div className="relative z-10 grid grid-cols-8 gap-1">
            {items.map((ms, idx) => {
              const isSelected = selectedId === ms.id;
              const isExpanded = expandedIdx === idx;
              return (
                <div
                  key={ms.id}
                  className="flex flex-col items-center cursor-pointer group"
                  onClick={() => handleThumbnailClick(idx)}
                >
                  {/* 1. Top Label (Timeframe) */}
                  <span className={`text-[8px] font-bold uppercase tracking-wider mb-3 transition-colors text-center leading-tight min-h-[24px] flex items-end ${isSelected ? 'text-blue-600' : 'text-slate-400 group-hover:text-blue-400'}`}>
                    {ms.timeframe}
                  </span>

                  {/* 2. Node (Circle on Line) */}
                  <div className={`w-3.5 h-3.5 rounded-full bg-white border-2 z-10 mb-4 flex items-center justify-center transition-all duration-300 ${isSelected ? 'border-blue-600 shadow-lg shadow-blue-200 scale-110' : 'border-slate-200 group-hover:border-blue-300'}`}>
                      {isSelected && <div className="w-1.5 h-1.5 rounded-full bg-blue-600" />}
                  </div>

                  {/* 3. Image Thumbnail */}
                  <div className={`relative w-[72px] h-[96px] rounded-2xl overflow-hidden border-2 transition-all duration-300 bg-white ${
                    isExpanded
                      ? 'border-blue-600 shadow-xl ring-4 ring-blue-200 scale-110'
                      : isSelected
                        ? 'border-blue-600 shadow-xl ring-4 ring-blue-100 scale-105'
                        : 'border-transparent opacity-90 hover:opacity-100 hover:shadow-lg'
                  }`}>
                     <img src={ms.image} alt={ms.label} className="w-full h-full object-cover" />
                  </div>

                  {/* 4. Bottom Legend (Phase Name) */}
                  <span className={`text-[8px] font-black uppercase tracking-wide mt-3 block text-center leading-tight min-h-[24px] ${isSelected ? 'text-slate-900' : 'text-slate-400'}`}>
                    {(ms as any).legend || ms.label}
                  </span>
                </div>
              );
            })}
          </div>
        </div>

        {/* Expanded Preview */}
        {expandedItem && (
          <div className="mt-8 animate-fade-in">
            <div className="max-w-md mx-auto neu-card-white p-6 relative">
              {/* Close button */}
              <button
                onClick={() => { setExpandedIdx(null); stopAllAutoplay(); }}
                className="absolute top-4 right-4 w-8 h-8 flex items-center justify-center rounded-full bg-slate-100 text-slate-400 hover:bg-red-50 hover:text-red-500 transition-all z-10"
              >
                <X size={14} />
              </button>

              {/* Navigation arrows */}
              {expandedIdx > 0 && (
                <button
                  onClick={(e) => { e.stopPropagation(); navigateExpanded(-1); }}
                  className="absolute left-4 top-1/2 -translate-y-1/2 w-10 h-10 flex items-center justify-center rounded-full bg-white shadow-lg border border-slate-200 text-slate-500 hover:text-blue-600 hover:border-blue-200 transition-all z-10"
                >
                  <ChevronLeft size={18} />
                </button>
              )}
              {expandedIdx < items.length - 1 && (
                <button
                  onClick={(e) => { e.stopPropagation(); navigateExpanded(1); }}
                  className="absolute right-4 top-1/2 -translate-y-1/2 w-10 h-10 flex items-center justify-center rounded-full bg-white shadow-lg border border-slate-200 text-slate-500 hover:text-blue-600 hover:border-blue-200 transition-all z-10"
                >
                  <ChevronRight size={18} />
                </button>
              )}

              {/* Large image */}
              <div className="w-64 h-80 mx-auto rounded-3xl overflow-hidden border-2 border-blue-100 shadow-xl mb-5">
                <img
                  src={expandedItem.image}
                  alt={expandedItem.label}
                  className="w-full h-full object-cover transition-all duration-500"
                />
              </div>

              {/* Info */}
              <div className="text-center">
                <div className="inline-flex items-center gap-2 px-4 py-1.5 bg-blue-50 rounded-full border border-blue-100 mb-3">
                  <span className="text-[9px] font-black text-blue-600 uppercase tracking-widest">{expandedItem.timeframe}</span>
                </div>
                <h4 className="text-lg font-bold text-slate-800 mb-1">
                  {(expandedItem as any).legend || expandedItem.label}
                </h4>
                {/* Show AI narration text during narrated autoplay */}
                {isNarrating && expandedIdx !== null && narrationTexts[expandedIdx] && (
                  <p className="text-xs text-slate-500 mt-2 leading-relaxed max-w-sm mx-auto">
                    {narrationTexts[expandedIdx]}
                  </p>
                )}
                <p className="text-xs text-slate-400 font-medium mt-2">
                  Stage {expandedIdx + 1} of {items.length}
                </p>
              </div>

              {/* Progress dots */}
              <div className="flex justify-center gap-1.5 mt-4">
                {items.map((_, i) => (
                  <button
                    key={i}
                    onClick={(e) => { e.stopPropagation(); setExpandedIdx(i); onSelect(items[i].id); }}
                    className={`w-2 h-2 rounded-full transition-all ${i === expandedIdx ? 'bg-blue-600 scale-125' : 'bg-slate-200 hover:bg-blue-300'}`}
                  />
                ))}
              </div>
            </div>
          </div>
        )}
      </div>
    );
  }
);

Timeline.displayName = 'Timeline';

export default Timeline;
