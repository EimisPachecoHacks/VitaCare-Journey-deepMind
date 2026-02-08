
import React from 'react';
import { Info, CalendarDays } from 'lucide-react';

interface RecoveryPhase {
  label: string;
  phaseName: string;
  description: string;
  color: 'red' | 'amber' | 'blue' | 'cyan' | 'green';
}

interface RecoveryTimelineProps {
  phases: RecoveryPhase[];
  procedure?: string;
}

const RecoveryTimeline: React.FC<RecoveryTimelineProps> = ({ phases, procedure }) => {
  const getColorClasses = (color: string) => {
    switch(color) {
      case 'red': return 'bg-[#FFF1F2] border-l-[#F43F5E]'; // Soft pinkish-red
      case 'amber': return 'bg-[#FFFBEB] border-l-[#F59E0B]'; // Soft yellow-amber
      case 'blue': return 'bg-[#EFF6FF] border-l-[#3B82F6]'; // Soft blue
      case 'cyan': return 'bg-[#ECFEFF] border-l-[#06B6D4]'; // Soft cyan
      case 'green': return 'bg-[#F0FDF4] border-l-[#10B981]'; // Soft green
      default: return 'bg-slate-50 border-l-slate-400';
    }
  };

  return (
    <div className="bg-white rounded-[32px] p-10 border border-slate-100 shadow-sm space-y-4">
      <div className="flex items-center gap-3 mb-6">
        <CalendarDays size={24} className="text-slate-600" />
        <h3 className="text-xl font-bold text-slate-800">Recovery Timeline</h3>
      </div>
      {phases.map((phase, idx) => (
        <div key={idx} className="flex items-center gap-6 group">
          <div className="w-24 text-right">
             <span className="text-[11px] font-black text-slate-800 uppercase tracking-tight">{phase.label}</span>
          </div>
          <div className={`flex-1 p-4 px-6 rounded-2xl border-l-[6px] shadow-sm transition-transform group-hover:scale-[1.01] ${getColorClasses(phase.color)}`}>
            <p className="text-sm font-medium text-slate-800 leading-relaxed">
              <span className="font-black mr-2">{phase.phaseName}:</span>
              <span className="text-slate-600">{phase.description}</span>
            </p>
          </div>
        </div>
      ))}

      {/* Medication Support Block — only for hair restoration */}
      {procedure === 'hair_restoration' && (
        <div className="mt-8 p-6 bg-[#F0FDF9] rounded-2xl border border-[#D1FAE5] flex gap-4 items-start">
          <div className="w-8 h-8 rounded-full bg-white flex items-center justify-center text-[#059669] shadow-sm border border-[#D1FAE5] shrink-0">
            <Info size={18} />
          </div>
          <div>
            <h4 className="text-sm font-bold text-[#065F46] mb-1">Medication Support</h4>
            <p className="text-[13px] text-[#047857] leading-relaxed">
              Finasteride and Minoxidil are typically recommended to maintain existing hair and support graft survival. Discuss with your surgeon for personalized recommendations.
            </p>
          </div>
        </div>
      )}
    </div>
  );
};

export default RecoveryTimeline;
