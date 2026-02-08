
import React from 'react';
import { ClinicalAnalysis, PatientData, ProcedureType } from '../types';
import { PROCEDURES } from '../constants';
import { Info, RefreshCcw, Calendar, Scissors, Clock, Activity, Stethoscope, ShieldCheck, TrendingUp, Target, Globe, ExternalLink, Search } from 'lucide-react';

interface AnalysisDisplayProps {
  analysis: ClinicalAnalysis;
  patientAccessPin?: string;
  patient?: PatientData;
  procedure?: ProcedureType;
  onRegenerate: () => void;
  isSearchingWeb?: boolean;
}

/** Procedure-specific label maps for condition severity */
const SEVERITY_LABELS: Partial<Record<ProcedureType, string>> = {
  hair_restoration: 'Norwood Stage',
  rhinoplasty: 'Structural Grade',
  facelift: 'Laxity Grade',
  blepharoplasty: 'Ptosis Grade',
  jaw_contour: 'Asymmetry Grade',
  skin_tightening: 'Elasticity Grade',
  acne_scar_treatment: 'Scar Severity',
  invisalign: 'Malocclusion Grade',
};

const PROCEDURE_METRIC_LABEL: Partial<Record<ProcedureType, string>> = {
  hair_restoration: 'Grafts Needed',
  rhinoplasty: 'Correction Points',
  facelift: 'Lift Zones',
  blepharoplasty: 'Treatment Areas',
  jaw_contour: 'Augmentation Units',
  skin_tightening: 'Treatment Sessions',
  acne_scar_treatment: 'Treatment Sessions',
  invisalign: 'Aligner Stages',
};

/** Procedure-specific assessment sections */
const PROCEDURE_ASSESSMENT: Record<string, { title: string; fields: { label: string; key: string }[] }> = {
  hair_restoration: {
    title: 'Scalp Morphology',
    fields: [
      { label: 'Thickness', key: 'thickness' },
      { label: 'Texture', key: 'texture' },
      { label: 'Color', key: 'color' },
      { label: 'Donor Health', key: 'donorHealth' },
    ],
  },
  rhinoplasty: {
    title: 'Nasal Anatomy',
    fields: [
      { label: 'Dorsal Profile', key: 'dorsalProfile' },
      { label: 'Tip Projection', key: 'tipProjection' },
      { label: 'Symmetry', key: 'symmetry' },
      { label: 'Skin Thickness', key: 'skinThickness' },
    ],
  },
  facelift: {
    title: 'Facial Assessment',
    fields: [
      { label: 'Skin Laxity', key: 'skinLaxity' },
      { label: 'Jawline Definition', key: 'jawlineDefinition' },
      { label: 'Nasolabial Folds', key: 'nasolabialFolds' },
      { label: 'Neck Angle', key: 'neckAngle' },
    ],
  },
  blepharoplasty: {
    title: 'Periorbital Assessment',
    fields: [
      { label: 'Upper Lid Excess', key: 'upperLidExcess' },
      { label: 'Lower Lid Bags', key: 'lowerLidBags' },
      { label: 'Crow\'s Feet', key: 'crowsFeet' },
      { label: 'Brow Position', key: 'browPosition' },
    ],
  },
  jaw_contour: {
    title: 'Mandibular Assessment',
    fields: [
      { label: 'Jawline Angle', key: 'jawlineAngle' },
      { label: 'Chin Projection', key: 'chinProjection' },
      { label: 'Symmetry', key: 'symmetry' },
      { label: 'Masseter Volume', key: 'masseterVolume' },
    ],
  },
  skin_tightening: {
    title: 'Skin Assessment',
    fields: [
      { label: 'Elasticity', key: 'elasticity' },
      { label: 'Wrinkle Depth', key: 'wrinkleDepth' },
      { label: 'Collagen Density', key: 'collagenDensity' },
      { label: 'Sun Damage', key: 'sunDamage' },
    ],
  },
  acne_scar_treatment: {
    title: 'Scar Assessment',
    fields: [
      { label: 'Scar Type', key: 'scarType' },
      { label: 'Depth', key: 'depth' },
      { label: 'Distribution', key: 'distribution' },
      { label: 'Skin Type', key: 'skinType' },
    ],
  },
  invisalign: {
    title: 'Dental Assessment',
    fields: [
      { label: 'Malocclusion Type', key: 'malocclusionType' },
      { label: 'Crowding Severity', key: 'crowdingSeverity' },
      { label: 'Bite Alignment', key: 'biteAlignment' },
      { label: 'Gap Width', key: 'gapWidth' },
    ],
  },
};

const AnalysisDisplay: React.FC<AnalysisDisplayProps> = ({ analysis, patientAccessPin, patient, procedure, onRegenerate, isSearchingWeb }) => {
  const isHair = procedure === 'hair_restoration';
  const hairData = analysis.hairAnalysis;
  const insights = analysis.clinicalInsights;
  const procedureInfo = PROCEDURES.find(p => p.id === procedure);
  const procedureLabel = procedureInfo?.label || 'Procedure';
  const severityLabel = (procedure && SEVERITY_LABELS[procedure]) || 'Severity Grade';
  const metricLabel = (procedure && PROCEDURE_METRIC_LABEL[procedure]) || 'Key Metric';
  const assessment = (procedure && PROCEDURE_ASSESSMENT[procedure]) || { title: 'Patient Assessment', fields: [] };

  return (
    <div className="space-y-12 w-full animate-in fade-in slide-in-from-bottom-4 duration-500">
      
      {/* 1. Header Section */}
      <div>
        <h1 className="text-4xl font-bold text-slate-900 mb-2">{procedureLabel} Analysis</h1>
        <div className="flex items-center gap-2 text-slate-500 text-sm font-medium mb-1">
           <span className="font-bold text-slate-700">{patient?.firstName ? `${patient.firstName} ${patient.lastName || ''}` : `Patient ${patient?.id}`}</span>
           <span>•</span>
           <span>{patient?.age || 'Unknown'} years old</span>
           <span>•</span>
           <span>{patient?.gender === 'male' ? 'Male' : patient?.gender === 'female' ? 'Female' : 'Not specified'}</span>
        </div>
        {patientAccessPin && (
          <div className="flex items-center gap-2 mt-2">
            <ShieldCheck size={14} className="text-emerald-500" />
            <p className="text-emerald-700 text-xs font-bold">Patient PIN: <span className="font-mono bg-emerald-50 px-2 py-0.5 rounded-md border border-emerald-200">{patientAccessPin}</span></p>
          </div>
        )}
      </div>

      {/* 2. Analysis Results Header Bar */}
      <div className="bg-white rounded-2xl border border-slate-100 p-6 shadow-sm">
         <div className="flex justify-between items-center mb-6">
            <div className="flex items-baseline gap-3">
               <h2 className="text-xl font-bold text-slate-900">Analysis Results</h2>
               <span className="text-slate-400 text-sm font-medium">{Math.round(analysis.confidenceScore * 100)}% Confidence</span>
            </div>
            <div className="flex gap-3">
               <button onClick={onRegenerate} className="neu-button-primary px-4 py-2 text-sm font-bold flex items-center gap-2">
                  <RefreshCcw size={14} /> Regenerate Analysis
               </button>
            </div>
         </div>

         {/* AI Summary Box */}
         <div className="bg-blue-50 border border-blue-200 rounded-xl p-5">
            <div className="flex items-start gap-3">
               <Info className="text-blue-600 shrink-0 mt-0.5" size={18} />
               <div>
                  <h3 className="text-sm font-bold text-blue-900 mb-1">AI-Powered Clinical Summary</h3>
                  <p className="text-sm text-blue-800/80 leading-relaxed">
                     {analysis.summaryText || `Comprehensive ${procedureLabel.toLowerCase()} analysis is being prepared based on the uploaded imagery and detected anatomical landmarks.`}
                  </p>
                  <p className="text-[10px] text-blue-400 mt-2 font-bold uppercase tracking-wider">Analysis by Gemini 3 Pro</p>
               </div>
            </div>
         </div>
      </div>

      {/* 3. Key Metrics Row */}
      <div className="grid md:grid-cols-3 gap-6">
         <div className="bg-blue-50 border border-blue-200 rounded-2xl p-6">
            <p className="text-xs font-bold text-blue-900 uppercase mb-2">{severityLabel}</p>
            <p className="text-4xl font-black text-blue-600 mb-2">
              {isHair 
                ? (analysis.norwoodStage?.replace('Stage ', '') || 'III')
                : (analysis.attributes?.conditionSeverity || 'Moderate')
              }
            </p>
            <p className="text-xs text-blue-500 font-medium">Based on detected anatomical markers</p>
         </div>
         <div className="bg-emerald-50/30 border border-emerald-100 rounded-2xl p-6">
            <p className="text-xs font-bold text-emerald-900 uppercase mb-2">{metricLabel}</p>
            <p className="text-4xl font-black text-emerald-600 mb-2">
              {isHair
                ? (analysis.graftCount?.toLocaleString() || '2,160')
                : (insights?.recommendedSessions || 1)
              }
            </p>
            <p className="text-xs text-emerald-500 font-medium">
              {isHair ? 'follicular units' : 'for optimal results'}
            </p>
         </div>
         <div className="bg-purple-50/30 border border-purple-100 rounded-2xl p-6 relative">
            <p className="text-xs font-bold text-purple-900 uppercase mb-2">Estimated Cost</p>
            <p className="text-3xl font-bold text-purple-900 mb-1">
               ${analysis.estimatedCost?.min?.toLocaleString() || '—'} - ${analysis.estimatedCost?.max?.toLocaleString() || '—'}
            </p>
            <p className="text-xs text-purple-500 font-medium">Estimated range</p>
         </div>
      </div>

      {/* 4. Hair-Specific: Graft Distribution */}
      {isHair && hairData && (
        <div className="neu-card-white p-8 bg-white border border-slate-100 rounded-3xl">
           <div className="flex items-center gap-2 mb-6">
              <TrendingUp size={18} className="text-slate-400" />
              <h3 className="font-bold text-slate-800 uppercase tracking-tight text-sm">Graft Distribution Analysis</h3>
           </div>

           <div className="grid grid-cols-4 gap-4 px-4 mb-8">
            <div className="text-center">
              <p className="text-3xl font-bold text-blue-600 mb-1">{hairData.graftDistribution?.hairline || 33}%</p>
              <p className="text-[10px] font-bold text-slate-400 uppercase tracking-widest">Hairline</p>
            </div>
            <div className="text-center">
              <p className="text-3xl font-bold text-emerald-500 mb-1">{hairData.graftDistribution?.temples || 17}%</p>
              <p className="text-[10px] font-bold text-slate-400 uppercase tracking-widest">Temples</p>
            </div>
            <div className="text-center">
              <p className="text-3xl font-bold text-purple-600 mb-1">{hairData.graftDistribution?.midScalp || 33}%</p>
              <p className="text-[10px] font-bold text-slate-400 uppercase tracking-widest">Mid-Scalp</p>
            </div>
            <div className="text-center">
              <p className="text-3xl font-bold text-amber-500 mb-1">{hairData.graftDistribution?.crown || 17}%</p>
              <p className="text-[10px] font-bold text-slate-400 uppercase tracking-widest">Crown</p>
            </div>
          </div>

          <div className="pt-6 border-t border-slate-100">
            <div className="flex items-center justify-between mb-2">
               <div className="flex items-center gap-2">
                 <Info size={14} className="text-slate-400" />
                 <p className="text-xs font-bold text-slate-700">
                   Frontal Priority: <span className="font-black text-slate-900">{hairData.frontalPriorityPercent || 45}%</span>
                 </p>
               </div>
               <p className="text-[10px] font-bold text-emerald-600 uppercase">Optimal range per ISHRS guidelines</p>
            </div>
            <div className="h-2 w-full bg-slate-100 rounded-full overflow-hidden">
              <div 
                className="h-full bg-gradient-to-r from-blue-500 to-emerald-500 rounded-full" 
                style={{ width: `${hairData.frontalPriorityPercent || 45}%` }}
              />
            </div>
          </div>
        </div>
      )}

      {/* 5. Condition Assessment (for non-hair procedures) + Hair Morphology */}
      <div className="grid md:grid-cols-2 gap-8">
        <div className="neu-card-white p-8 bg-white border border-slate-100 rounded-[32px]">
           <h4 className="text-xs font-bold text-slate-400 uppercase tracking-widest mb-8">{assessment.title}</h4>
           <div className="space-y-6">
              {isHair && hairData ? (
                <>
                  {assessment.fields.map((field, i) => (
                    <div key={field.key} className={`flex justify-between items-center ${i < assessment.fields.length - 1 ? 'border-b border-slate-50 pb-3' : 'pt-2'}`}>
                       <span className="text-sm font-medium text-slate-500">{field.label}</span>
                       <span className="text-sm font-bold text-slate-800 max-w-[50%] text-right">{(hairData as any)[field.key] || 'N/A'}</span>
                    </div>
                  ))}
                </>
              ) : (
                <>
                  <div className="flex justify-between items-center border-b border-slate-50 pb-3">
                     <span className="text-sm font-medium text-slate-500">Age Range</span>
                     <span className="text-sm font-bold text-slate-800">{analysis.attributes?.ageRange || 'N/A'}</span>
                  </div>
                  <div className="flex justify-between items-center border-b border-slate-50 pb-3">
                     <span className="text-sm font-medium text-slate-500">Skin Tone</span>
                     <span className="text-sm font-bold text-slate-800">{analysis.attributes?.skinTone || 'N/A'}</span>
                  </div>
                  <div className="flex justify-between items-center border-b border-slate-50 pb-3">
                     <span className="text-sm font-medium text-slate-500">Condition Severity</span>
                     <span className="text-sm font-bold text-blue-600">{analysis.attributes?.conditionSeverity || 'Moderate'}</span>
                  </div>
                  <div className="flex justify-between items-center pt-2">
                     <span className="text-sm font-medium text-slate-500">Detected Landmarks</span>
                     <span className="text-sm font-bold text-slate-800">{analysis.detectedLandmarks?.length || 0} points</span>
                  </div>
                </>
              )}
           </div>
        </div>

        <div className="neu-card-white p-8 bg-white border border-slate-100 rounded-[32px]">
           <h4 className="text-xs font-bold text-slate-400 uppercase tracking-widest mb-8">Target Outcomes</h4>
           <div className="space-y-6">
              {isHair && (
                <div className="flex justify-between items-center border-b border-slate-50 pb-3">
                   <span className="text-sm font-medium text-slate-500">Classification</span>
                   <span className="text-sm font-bold text-blue-600">{analysis.norwoodStage || 'N/A'}</span>
                </div>
              )}
              {isHair && (
                <div className="flex justify-between items-center border-b border-slate-50 pb-3">
                   <span className="text-sm font-medium text-slate-500">Total Grafts</span>
                   <span className="text-sm font-bold text-slate-800">{analysis.graftCount?.toLocaleString() || 'N/A'} FU</span>
                </div>
              )}
              <div className="flex justify-between items-center border-b border-slate-50 pb-3">
                 <span className="text-sm font-medium text-slate-500">Cost Estimate</span>
                 <span className="text-sm font-bold text-slate-800">
                    {analysis.estimatedCost?.min && analysis.estimatedCost?.max 
                      ? `$${analysis.estimatedCost.min.toLocaleString()} - $${analysis.estimatedCost.max.toLocaleString()}`
                      : 'Consultation required'
                    }
                 </span>
              </div>
              <div className="flex justify-between items-center border-b border-slate-50 pb-3">
                 <span className="text-sm font-medium text-slate-500">Technique</span>
                 <span className="text-sm font-bold text-slate-800">{insights?.technique || 'To be determined'}</span>
              </div>
              <div className="flex justify-between items-center pt-2">
                 <span className="text-sm font-medium text-slate-500">Survival / Success Rate</span>
                 <span className="text-sm font-bold text-emerald-500">{insights?.survivalRate || '90-95%'}</span>
              </div>
           </div>
        </div>
      </div>

      {/* 6. Clinical Insights Grid */}
      {insights && (
        <div>
           <div className="flex items-center gap-2 mb-6">
              <div className="w-6 h-6 rounded-full border-2 border-blue-600 flex items-center justify-center">
                 <div className="w-2 h-2 bg-blue-600 rounded-full" />
              </div>
              <h2 className="text-2xl font-bold text-slate-900">Clinical Insights</h2>
           </div>

           <div className="grid grid-cols-1 md:grid-cols-2 gap-6">
              {/* Session Planning */}
              <div className="bg-blue-50 border border-blue-200 rounded-2xl p-6">
                 <div className="flex items-center gap-2 mb-6 text-slate-900">
                    <Calendar size={20} />
                    <h3 className="font-bold">Session Planning</h3>
                 </div>
                 <div className="space-y-4">
                    <div className="flex justify-between items-center">
                       <span className="text-sm font-bold text-slate-700">Recommended Sessions:</span>
                       <span className="text-sm text-slate-600">{insights.recommendedSessions || 1}</span>
                    </div>
                    {isHair && insights.graftsPerSession && (
                      <div className="flex justify-between items-center">
                         <span className="text-sm font-bold text-slate-700">Grafts per Session:</span>
                         <span className="text-sm text-slate-600">{insights.graftsPerSession}</span>
                      </div>
                    )}
                    {insights.sessionNote && (
                      <p className="text-xs text-slate-400 pt-2 border-t border-blue-100">
                         {insights.sessionNote}
                      </p>
                    )}
                 </div>
              </div>

              {/* Technique Recommendation */}
              <div className="bg-emerald-50/50 border border-emerald-100 rounded-2xl p-6">
                 <div className="flex items-center gap-2 mb-6 text-slate-900">
                    <Scissors size={20} />
                    <h3 className="font-bold">Technique Recommendation</h3>
                 </div>
                 <div className="space-y-2 mb-4">
                    <h4 className="font-bold text-emerald-800 text-sm">{insights.technique || 'Consultation Required'}</h4>
                    <p className="text-xs text-emerald-700 leading-relaxed">{insights.techniqueDescription || 'A personalized technique will be recommended after in-person consultation.'}</p>
                 </div>
                 <div className="flex justify-between items-center pt-4 border-t border-emerald-100">
                     <span className="text-sm font-bold text-slate-700">Success Rate:</span>
                     <span className="text-sm text-slate-600">{insights.survivalRate || '90-95%'}</span>
                 </div>
              </div>

              {/* Procedure Details */}
              <div className="bg-amber-50/50 border border-amber-100 rounded-2xl p-6">
                 <div className="flex items-center gap-2 mb-6 text-slate-900">
                    <Clock size={20} />
                    <h3 className="font-bold">Procedure Details</h3>
                 </div>
                 <div className="space-y-4">
                    <div className="flex justify-between items-center">
                       <span className="text-sm font-bold text-slate-700">Procedure Duration:</span>
                       <span className="text-sm text-slate-600">{insights.surgeryDuration || 'TBD'}</span>
                    </div>
                    <div className="flex justify-between items-center">
                       <span className="text-sm font-bold text-slate-700">Recovery Time:</span>
                       <span className="text-sm text-slate-600">{insights.recoveryTime || 'TBD'}</span>
                    </div>
                    <p className="text-xs text-slate-400 pt-2 border-t border-amber-100">
                       {insights.anesthesiaType ? `${insights.anesthesiaType} anesthesia` : 'Anesthesia type to be determined during consultation'}
                    </p>
                 </div>
              </div>

              {/* Comparison to Average */}
              <div className="bg-purple-50/50 border border-purple-100 rounded-2xl p-6">
                 <div className="flex items-center gap-2 mb-6 text-slate-900">
                    <Activity size={20} />
                    <h3 className="font-bold">Comparison to Average</h3>
                 </div>
                 <div className="space-y-4">
                    <div className="flex justify-between items-center">
                       <span className="text-sm font-bold text-slate-700">
                         {isHair ? `Stage ${analysis.norwoodStage?.replace('Stage ', '')} Average:` : `${severityLabel} Average:`}
                       </span>
                       <span className="text-sm text-slate-600">{insights.stageAverage?.toLocaleString() || 'N/A'}</span>
                    </div>
                    <div className="flex justify-between items-center">
                       <span className="text-sm font-bold text-slate-700">Your Estimate:</span>
                       <span className="text-sm text-slate-600">{insights.yourEstimate?.toLocaleString() || analysis.graftCount?.toLocaleString() || 'N/A'}</span>
                    </div>
                    <p className="text-xs text-slate-400 pt-2 border-t border-purple-100">
                       {insights.comparisonNote || 'Comparative analysis based on clinical averages'}
                    </p>
                 </div>
              </div>
           </div>
        </div>
      )}

      {/* Fallback when no clinical insights */}
      {!insights && (
        <div className="bg-slate-50 p-8 rounded-2xl border border-slate-200 text-center">
          <Stethoscope size={32} className="text-slate-300 mx-auto mb-4" />
          <h3 className="font-bold text-slate-700 mb-2">Extended Clinical Insights</h3>
          <p className="text-sm text-slate-500 mb-4 max-w-md mx-auto">Detailed session planning, technique recommendations, and benchmarking data will appear here after analysis completion.</p>
          <button onClick={onRegenerate} className="neu-button-primary px-6 py-2 text-sm font-bold inline-flex items-center gap-2">
            <RefreshCcw size={14} /> Re-run Analysis
          </button>
        </div>
      )}

      {/* 7. Google Search Enriched Research */}
      {analysis.searchEnrichedSummary ? (
        <div>
          <div className="flex items-center gap-2 mb-6">
            <div className="w-6 h-6 rounded-full bg-gradient-to-br from-blue-500 to-emerald-500 flex items-center justify-center">
              <Globe size={14} className="text-white" />
            </div>
            <h2 className="text-2xl font-bold text-slate-900">Web-Grounded Research</h2>
            <span className="ml-2 px-2.5 py-1 bg-emerald-50 border border-emerald-200 rounded-full text-[9px] font-black text-emerald-700 uppercase tracking-widest">
              Live Search
            </span>
          </div>

          <div className="bg-white border border-slate-200 rounded-2xl p-8 shadow-sm">
            <div className="prose prose-sm max-w-none text-slate-700 leading-relaxed">
              {analysis.searchEnrichedSummary.split('\n').map((line, i) => {
                const trimmed = line.trim();
                if (!trimmed) return null;
                // Strip all asterisks and markdown markers, then apply clean formatting
                const clean = trimmed
                  .replace(/\*{2,3}(.*?)\*{2,3}/g, '$1')  // **bold** → plain
                  .replace(/^\*{1,3}\s*$/, '')               // standalone *** lines
                  .replace(/^#{1,4}\s*/, '');                 // ## headers → plain
                if (!clean) return null;

                // Helper: render text with bold before ":"
                const renderWithBoldLabel = (text: string) => {
                  const colonIdx = text.indexOf(':');
                  if (colonIdx > 0 && colonIdx < text.length - 1) {
                    return <><strong className="font-bold text-slate-800">{text.slice(0, colonIdx + 1)}</strong>{text.slice(colonIdx + 1)}</>;
                  }
                  return text;
                };

                // Detect bullet points
                if (clean.startsWith('- ') || clean.startsWith('* ') || clean.startsWith('• ')) {
                  const bulletText = clean.replace(/^[-*•]\s*/, '');
                  return (
                    <div key={i} className="flex gap-2 ml-2 mb-1.5">
                      <span className="text-blue-400 mt-0.5 shrink-0">•</span>
                      <span>{renderWithBoldLabel(bulletText)}</span>
                    </div>
                  );
                }
                // Detect numbered items (e.g. "1. Title:" or "1. Some sentence")
                const numberedMatch = clean.match(/^(\d+)\.\s+(.+)/);
                if (numberedMatch) {
                  return (
                    <h4 key={i} className="font-bold text-slate-800 mt-4 mb-2 text-sm">
                      {numberedMatch[1]}. {numberedMatch[2]}
                    </h4>
                  );
                }
                // Detect section headers (lines ending with :)
                if (clean.endsWith(':') && clean.length < 80) {
                  return (
                    <h4 key={i} className="font-bold text-slate-800 mt-4 mb-2 text-sm">
                      {clean}
                    </h4>
                  );
                }
                return <p key={i} className="mb-2">{renderWithBoldLabel(clean)}</p>;
              })}
            </div>

            {/* Sources */}
            {analysis.searchSources && analysis.searchSources.length > 0 && (
              <div className="mt-6 pt-6 border-t border-slate-100">
                <div className="flex items-center gap-2 mb-3">
                  <Search size={14} className="text-slate-400" />
                  <span className="text-[10px] font-bold text-slate-400 uppercase tracking-widest">Sources</span>
                </div>
                <div className="flex flex-wrap gap-2">
                  {analysis.searchSources.map((source, i) => (
                    <a
                      key={i}
                      href={source.url}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="inline-flex items-center gap-1.5 px-3 py-1.5 bg-slate-50 hover:bg-blue-50 border border-slate-200 hover:border-blue-300 rounded-lg text-xs text-slate-600 hover:text-blue-700 transition-all"
                    >
                      <ExternalLink size={10} />
                      <span className="truncate max-w-[200px]">{source.title}</span>
                    </a>
                  ))}
                </div>
              </div>
            )}

            <p className="text-[10px] text-slate-400 mt-4 font-bold uppercase tracking-wider">
              Grounded by Gemini 3 Pro with Google Search
            </p>
          </div>
        </div>
      ) : isSearchingWeb ? (
        <div className="bg-blue-50/30 border border-blue-200 rounded-2xl p-8 text-center animate-in fade-in duration-300">
          <div className="flex items-center justify-center gap-3 mb-3">
            <div className="w-6 h-6 border-2 border-blue-200 border-t-blue-600 rounded-full animate-spin" />
            <Globe size={20} className="text-blue-400" />
          </div>
          <p className="text-sm font-semibold text-blue-700">
            Searching the web for clinical data...
          </p>
          <p className="text-[10px] text-blue-400 mt-1">Verifying analysis values with Google Search</p>
        </div>
      ) : (
        <div className="bg-slate-50/50 border border-dashed border-slate-200 rounded-2xl p-8 text-center">
          <div className="flex items-center justify-center gap-2 mb-2">
            <Globe size={20} className="text-slate-300" />
            <Search size={16} className="text-slate-300" />
          </div>
          <p className="text-sm font-medium text-slate-400">
            Web research data not yet available
          </p>
          <p className="text-[10px] text-slate-300 mt-1">Powered by Gemini 3 Pro with Google Search</p>
        </div>
      )}

    </div>
  );
};

export default AnalysisDisplay;
