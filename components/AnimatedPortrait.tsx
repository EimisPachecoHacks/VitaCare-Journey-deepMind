
import React, { useState, useEffect, useRef } from 'react';
import { Maximize2, Minimize2 } from 'lucide-react';
import Portrait3D from './Portrait3D';

interface AnimatedPortraitProps {
  spriteSheets: string[]; // base64-encoded individual portrait frames
  patientName?: string;
  className?: string;
}

const FRAME_INTERVAL_MS = 300; // 300ms per frame for smooth animation

const AnimatedPortrait: React.FC<AnimatedPortraitProps> = ({
  spriteSheets,
  patientName,
  className = '',
}) => {
  const [currentFrame, setCurrentFrame] = useState(0);
  const [isFullscreen, setIsFullscreen] = useState(false);
  const timerRef = useRef<ReturnType<typeof setInterval> | null>(null);

  const totalFrames = spriteSheets.length;

  // Animation timer — loops through frames
  useEffect(() => {
    if (totalFrames <= 1) return;

    timerRef.current = setInterval(() => {
      setCurrentFrame((prev) => (prev + 1) % totalFrames);
    }, FRAME_INTERVAL_MS);

    return () => {
      if (timerRef.current) clearInterval(timerRef.current);
    };
  }, [totalFrames]);

  if (totalFrames === 0) {
    return (
      <div className={`flex items-center justify-center p-12 text-slate-400 ${className}`}>
        <p className="text-sm">No portrait frames available</p>
      </div>
    );
  }

  const currentBase64 = spriteSheets[currentFrame];

  return (
    <div className={`flex flex-col items-center gap-4 ${className}`}>
      {/* Portrait container */}
      <div
        className={`relative overflow-hidden rounded-3xl border-2 border-blue-100 shadow-xl bg-white transition-all duration-300 ${
          isFullscreen
            ? 'fixed inset-8 z-50 flex items-center justify-center bg-black/90 border-none rounded-none'
            : ''
        }`}
      >
        {isFullscreen && (
          <div
            className="absolute inset-0 bg-black/80 cursor-pointer"
            onClick={() => setIsFullscreen(false)}
          />
        )}

        {/* 3D Depth Parallax Portrait */}
        <div className={`relative ${isFullscreen ? 'max-w-full max-h-full relative z-10' : 'w-full'}`}>
          <Portrait3D
            imageSrc={currentBase64}
            depthSourceSrc={spriteSheets[0]}
            width={512}
            height={512}
            depthStrength={5.0}
            autoAnimate={true}
          />
        </div>

        {/* "Living Portrait" badge */}
        <div className="absolute top-4 left-4 z-30 pointer-events-none">
          <span className="px-3 py-1.5 bg-blue-600/80 backdrop-blur-md rounded-lg text-white text-[9px] font-black uppercase tracking-widest border border-white/20 shadow-lg flex items-center gap-1.5">
            <span className="w-1.5 h-1.5 rounded-full bg-green-400 animate-pulse" />
            Living Portrait 3D
          </span>
        </div>

        {/* Fullscreen toggle */}
        <button
          onClick={() => setIsFullscreen(!isFullscreen)}
          className="absolute top-4 right-4 z-30 w-9 h-9 bg-white/80 backdrop-blur-sm rounded-full flex items-center justify-center text-slate-500 hover:bg-white hover:text-blue-600 transition-all shadow-lg border border-white/50"
        >
          {isFullscreen ? <Minimize2 size={16} /> : <Maximize2 size={16} />}
        </button>
      </div>

      {/* Label */}
      <div className="flex items-center gap-3 text-[10px] font-bold text-slate-400 uppercase tracking-widest">
        <span>Post-Surgery Preview</span>
        {totalFrames > 1 && (
          <>
            <span className="w-1 h-1 bg-slate-300 rounded-full" />
            <span>{totalFrames} frames</span>
          </>
        )}
        {patientName && (
          <>
            <span className="w-1 h-1 bg-slate-300 rounded-full" />
            <span>{patientName}</span>
          </>
        )}
      </div>
    </div>
  );
};

export default AnimatedPortrait;
