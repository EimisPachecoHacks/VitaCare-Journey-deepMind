
import React from 'react';
import { CheckCircle2, CircleDashed } from 'lucide-react';

interface LoadingOverlayProps {
  progress: number;
  steps: { label: string; completed: boolean }[];
}

const LoadingOverlay: React.FC<LoadingOverlayProps> = ({ progress, steps }) => {
  return (
    <div className="absolute inset-0 z-50 bg-white/80 backdrop-blur-md flex items-center justify-center p-6 animate-in fade-in duration-500">
      <div className="w-full max-w-md bg-white rounded-3xl shadow-2xl p-10 border border-slate-100">
        <div className="flex justify-center mb-8">
          <div className="w-16 h-16 rounded-full border-4 border-blue-200 border-t-blue-700 animate-spin" />
        </div>

        <h2 className="text-2xl font-bold text-slate-800 text-center mb-3">Analyzing Patient Photos</h2>
        <p className="text-slate-500 text-center text-sm mb-8">
          Our AI is performing a clinical assessment using global anatomical standards.
        </p>

        <div className="mb-2 flex justify-between text-xs font-bold uppercase tracking-wider text-slate-400">
          <span>Processing</span>
          <span>{progress}% complete</span>
        </div>
        <div className="h-2 bg-slate-100 rounded-full overflow-hidden mb-10">
          <div 
            className="h-full bg-blue-600 rounded-full transition-all duration-500 ease-out" 
            style={{ width: `${progress}%` }} 
          />
        </div>

        <div className="space-y-4">
          {steps.map((step, idx) => (
            <div key={idx} className="flex items-center gap-4 transition-all duration-300">
              {step.completed ? (
                <CheckCircle2 className="text-emerald-500 shrink-0" size={20} />
              ) : (
                <CircleDashed className="text-slate-300 shrink-0" size={20} />
              )}
              <span className={`text-sm font-medium ${step.completed ? 'text-slate-700' : 'text-slate-400'}`}>
                {step.label}
              </span>
            </div>
          ))}
        </div>
      </div>
    </div>
  );
};

export default LoadingOverlay;
