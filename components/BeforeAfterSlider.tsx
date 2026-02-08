
import React, { useState, useRef, useCallback, useEffect } from 'react';
import { GripVertical } from 'lucide-react';

interface BeforeAfterSliderProps {
  before: string;
  after: string;
  isLoading?: boolean;
}

const BeforeAfterSlider: React.FC<BeforeAfterSliderProps> = ({ before, after, isLoading }) => {
  const [sliderPos, setSliderPos] = useState(50);
  const [aspectRatio, setAspectRatio] = useState('3 / 4');
  const [imgStyle, setImgStyle] = useState<React.CSSProperties>({});
  const containerRef = useRef<HTMLDivElement>(null);
  const isDragging = useRef(false);

  // Compute shared dimensions so both images are rendered at exactly the same size/position.
  // We measure both the before and after natural sizes, then compute a transform
  // that centres the face identically regardless of differing source dimensions.
  useEffect(() => {
    if (!before || !after) return;

    const loadImg = (src: string) =>
      new Promise<HTMLImageElement>((resolve) => {
        const img = new window.Image();
        img.onload = () => resolve(img);
        img.onerror = () => resolve(img);
        img.src = src;
      });

    Promise.all([loadImg(before), loadImg(after)]).then(([bImg, aImg]) => {
      // Use the before image's aspect ratio as the container shape
      const bw = bImg.naturalWidth || 1;
      const bh = bImg.naturalHeight || 1;
      setAspectRatio(`${bw} / ${bh}`);

      const aw = aImg.naturalWidth || bw;
      const ah = aImg.naturalHeight || bh;

      // If both images have the same dimensions, no extra styling needed
      if (Math.abs(bw / bh - aw / ah) < 0.02) {
        setImgStyle({});
        return;
      }

      // Use object-position to anchor both images at 50% 30% (face area, upper-centre)
      // This keeps faces aligned even when source aspect ratios differ slightly
      setImgStyle({ objectPosition: '50% 30%' });
    });
  }, [before, after]);

  const handleMove = useCallback((e: MouseEvent | TouchEvent) => {
    if (!containerRef.current || !isDragging.current) return;
    const rect = containerRef.current.getBoundingClientRect();
    const x = 'touches' in e ? e.touches[0].pageX : e.pageX;
    const pos = ((x - rect.left) / rect.width) * 100;
    setSliderPos(Math.max(0, Math.min(100, pos)));
  }, []);

  const handleMouseUp = useCallback(() => {
    isDragging.current = false;
    window.removeEventListener('mousemove', handleMove);
    window.removeEventListener('mouseup', handleMouseUp);
    window.removeEventListener('touchmove', handleMove);
    window.removeEventListener('touchend', handleMouseUp);
  }, [handleMove]);

  const handleMouseDown = useCallback(() => {
    isDragging.current = true;
    window.addEventListener('mousemove', handleMove);
    window.addEventListener('mouseup', handleMouseUp);
    window.addEventListener('touchmove', handleMove);
    window.addEventListener('touchend', handleMouseUp);
  }, [handleMove, handleMouseUp]);

  // Cleanup on unmount to prevent memory leaks
  useEffect(() => {
    return () => {
      window.removeEventListener('mousemove', handleMove);
      window.removeEventListener('mouseup', handleMouseUp);
      window.removeEventListener('touchmove', handleMove);
      window.removeEventListener('touchend', handleMouseUp);
    };
  }, [handleMove, handleMouseUp]);

  return (
    <div
      ref={containerRef}
      className="relative w-full rounded-[32px] overflow-hidden bg-slate-100 cursor-ew-resize select-none shadow-xl border border-slate-200"
      style={{ aspectRatio }}
      onMouseDown={handleMouseDown}
      onTouchStart={handleMouseDown}
    >
      {/* After Image (Background layer) */}
      <img
        src={after}
        alt="After"
        className="absolute inset-0 w-full h-full object-cover z-0"
        draggable={false}
        style={{ ...imgStyle }}
      />

      {/* Before Image (Top layer with clip-path) */}
      <img
        src={before}
        alt="Before"
        className="absolute inset-0 w-full h-full object-cover z-10"
        draggable={false}
        style={{
          ...imgStyle,
          clipPath: `inset(0 ${100 - sliderPos}% 0 0)`,
        }}
      />

      {/* Slider Handle */}
      <div
        className="absolute top-0 bottom-0 w-1 bg-white cursor-ew-resize z-20 shadow-[0_0_15px_rgba(0,0,0,0.2)]"
        style={{ left: `${sliderPos}%` }}
      >
        <div className="absolute top-1/2 left-1/2 -translate-x-1/2 -translate-y-1/2 w-10 h-10 bg-white rounded-full flex items-center justify-center shadow-lg border border-blue-200 text-blue-500 hover:scale-110 transition-transform">
           <GripVertical size={16} />
        </div>
      </div>

      {/* Badges */}
      <div className="absolute top-6 left-6 pointer-events-none z-30">
        <span className="px-3 py-1.5 bg-black/50 backdrop-blur-md rounded-lg text-white text-[10px] font-bold uppercase tracking-widest border border-white/10 shadow-lg">
          Baseline
        </span>
      </div>
      <div className="absolute top-6 right-6 pointer-events-none z-30">
        <span className="px-3 py-1.5 bg-blue-600/90 backdrop-blur-md rounded-lg text-white text-[10px] font-bold uppercase tracking-widest border border-white/10 shadow-lg">
          Simulation
        </span>
      </div>

      {/* Loading State */}
      {isLoading && (
        <div className="absolute inset-0 bg-white/60 backdrop-blur-md flex flex-col items-center justify-center z-40 animate-in fade-in duration-300">
          <div className="w-16 h-16 rounded-full border-4 border-white border-t-blue-600 animate-spin shadow-xl mb-4" />
          <div className="bg-white px-6 py-3 rounded-2xl shadow-lg border border-slate-100 text-center">
             <h4 className="text-sm font-bold text-slate-800 uppercase tracking-wide">Processing Simulation</h4>
             <p className="text-[10px] text-slate-400 font-medium">Applying clinical projection...</p>
          </div>
        </div>
      )}
    </div>
  );
};

export default BeforeAfterSlider;
