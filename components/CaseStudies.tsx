
import React, { useState } from 'react';
import { ArrowLeft, Filter, BadgeCheck, User, Calendar, Star, Sparkles } from 'lucide-react';
import { ProcedureType } from '../types';

interface CaseStudy {
  id: string;
  title: string;
  procedure: ProcedureType;
  patientAge: number;
  gender: string;
  description: string;
  beforeImage: string;
  afterImage: string;
  timeframe: string;
  tags: string[];
  imagePosition?: string;
  clinicRating: number;
}

export type { CaseStudy };

export const CASE_STUDIES: CaseStudy[] = [
  {
    id: 'cs-001',
    title: 'High-Density FUE Hairline Restoration',
    procedure: 'hair_restoration',
    patientAge: 32,
    gender: 'Male',
    description: 'Patient presented with Norwood Stage 3 recession. A 3,500 graft FUE procedure was performed to reconstruct the hairline and temporal peaks for a youthful, dense appearance.',
    beforeImage: 'https://images.unsplash.com/photo-1552058544-f2b08422138a?q=80&w=500&auto=format&fit=crop',
    afterImage: 'https://images.unsplash.com/photo-1507003211169-0a1dd7228f2d?q=80&w=500&auto=format&fit=crop',
    timeframe: '14 Months Post-Op',
    tags: ['3500 Grafts', 'FUE Technique', 'Natural Hairline'],
    clinicRating: 5
  },
  {
    id: 'cs-002',
    title: 'Precision Dorsal Hump Refinement',
    procedure: 'rhinoplasty',
    patientAge: 26,
    gender: 'Female',
    description: 'Open rhinoplasty focused on smoothing the nasal bridge and elevating the tip. Result achieved a harmonious profile that complements the patient\'s mid-face structure.',
    beforeImage: 'https://images.unsplash.com/photo-1531746020798-e6953c6e8e04?q=80&w=500&auto=format&fit=crop',
    afterImage: 'https://images.unsplash.com/photo-1544005313-94ddf0286df2?q=80&w=500&auto=format&fit=crop',
    timeframe: '9 Months Post-Op',
    tags: ['Open Rhinoplasty', 'Structural Support'],
    clinicRating: 5
  },
  {
    id: 'cs-003',
    title: 'SMAS Deep-Plane Facelift Rejuvenation',
    procedure: 'facelift',
    patientAge: 54,
    gender: 'Female',
    description: 'Comprehensive facial rejuvenation targeting jowl laxity and neck banding. Deep-plane SMAS lifting provided a long-lasting, natural-looking lift without tension.',
    beforeImage: 'https://images.unsplash.com/photo-1499557354967-2b2d8910bcca?q=80&w=500&auto=format&fit=crop',
    afterImage: 'https://images.unsplash.com/photo-1508214751196-bcfd4ca60f91?q=80&w=500&auto=format&fit=crop',
    timeframe: '12 Months Post-Op',
    tags: ['SMAS Lift', 'Neck Contouring'],
    clinicRating: 5
  },
  {
    id: 'cs-004',
    title: 'Lower Blepharoplasty Fat Repositioning',
    procedure: 'blepharoplasty',
    patientAge: 41,
    gender: 'Male',
    description: 'Addressed orbital fat prolapse (eye bags) using a transconjunctival approach with fat repositioning to smooth the lid-cheek junction.',
    beforeImage: 'https://images.unsplash.com/photo-1560250097-0b93528c311a?q=80&w=500&auto=format&fit=crop',
    afterImage: 'https://images.unsplash.com/photo-1500648767791-00dcc994a43e?q=80&w=500&auto=format&fit=crop',
    timeframe: '4 Months Post-Op',
    tags: ['Fat Repositioning', 'Scarless Entry'],
    clinicRating: 4.8
  },
  {
    id: 'cs-005',
    title: 'Mandibular Angle & Jaw Contouring',
    procedure: 'jaw_contour',
    patientAge: 29,
    gender: 'Male',
    description: 'Customized jawline enhancement using high-G prime dermal fillers to achieve a more masculine, chiseled mandibular angle.',
    beforeImage: 'https://images.unsplash.com/photo-1583195764036-6dc248ac07d9?q=80&w=500&auto=format&fit=crop',
    afterImage: 'https://images.unsplash.com/photo-1506794778202-cad84cf45f1d?q=80&w=500&auto=format&fit=crop',
    timeframe: 'Immediate Result',
    tags: ['Nonsurgical', 'Jaw Definition'],
    clinicRating: 5
  },
  {
    id: 'cs-006',
    title: 'Fractional CO2 Laser Resurfacing',
    procedure: 'acne_scar_treatment',
    patientAge: 23,
    gender: 'Female',
    description: 'Significant reduction in boxcar and rolling acne scars after three sessions of fractional CO2 laser and subcision therapy.',
    beforeImage: 'https://images.unsplash.com/photo-1438761681033-6461ffad8d80?q=80&w=500&auto=format&fit=crop',
    afterImage: 'https://images.unsplash.com/photo-1509967419530-da38b4704bc6?q=80&w=500&auto=format&fit=crop',
    timeframe: '6 Months (3 Sessions)',
    tags: ['Laser Resurfacing', 'Texture Correction'],
    clinicRating: 4.9
  }
];

interface CaseStudiesProps {
  onBack: () => void;
}

const CaseStudies: React.FC<CaseStudiesProps> = ({ onBack }) => {
  const [filter, setFilter] = useState<ProcedureType | 'all'>('all');

  const filteredCases = filter === 'all' 
    ? CASE_STUDIES 
    : CASE_STUDIES.filter(cs => cs.procedure === filter);

  return (
    <div className="max-w-7xl mx-auto px-6 py-12 animate-in slide-in-from-bottom-8 duration-500">
      <div className="flex items-center justify-between mb-12">
        <button 
          onClick={onBack}
          className="flex items-center gap-2 px-6 py-3 bg-white neu-button text-slate-500 hover:text-slate-800 transition-all font-bold text-xs uppercase tracking-wider"
        >
          <ArrowLeft size={16} /> Dashboard
        </button>
        <div className="flex items-center gap-2 px-4 py-2 bg-blue-100 text-blue-800 rounded-full border border-blue-300">
          <Sparkles size={14} className="animate-pulse" />
          <span className="text-[10px] font-black uppercase tracking-widest">Premium Gallery</span>
        </div>
      </div>

      <div className="text-center mb-16">
        <h2 className="text-5xl font-serif text-slate-900 mb-6">Patient Success <span className="text-blue-600">Archive</span></h2>
        <p className="text-slate-500 max-w-2xl mx-auto text-lg leading-relaxed">
          Witness the transformation. Our clinical portfolio showcases the intersection of advanced surgical technique and AI-guided planning.
        </p>
      </div>

      <div className="flex justify-center mb-12">
        <div className="flex flex-wrap items-center justify-center gap-2 bg-white p-2 rounded-2xl shadow-sm border border-slate-100">
          <button 
            onClick={() => setFilter('all')}
            className={`px-6 py-2 rounded-xl text-xs font-bold uppercase transition-all ${filter === 'all' ? 'bg-blue-700 text-white shadow-lg shadow-blue-200' : 'text-slate-500 hover:bg-slate-50'}`}
          >
            All Outcomes
          </button>
          {['hair_restoration', 'rhinoplasty', 'facelift', 'blepharoplasty', 'jaw_contour', 'acne_scar_treatment'].map(p => (
            <button 
              key={p}
              onClick={() => setFilter(p as any)}
              className={`px-6 py-2 rounded-xl text-xs font-bold uppercase transition-all ${filter === p ? 'bg-blue-700 text-white shadow-lg shadow-blue-200' : 'text-slate-500 hover:bg-slate-50'}`}
            >
              {p.replace(/_/g, ' ')}
            </button>
          ))}
        </div>
      </div>

      <div className="grid md:grid-cols-2 xl:grid-cols-3 gap-10">
        {filteredCases.map((study) => (
          <div key={study.id} className="neu-card-white group overflow-hidden transition-all hover:shadow-2xl hover:-translate-y-2 flex flex-col bg-white">
            
            <div className="p-5 grid grid-cols-2 gap-4 bg-slate-50/50">
              <div className="relative aspect-[3/4] rounded-2xl overflow-hidden shadow-inner ring-1 ring-slate-200">
                 <img 
                    src={study.beforeImage} 
                    alt="Before" 
                    className={`w-full h-full object-cover grayscale-[0.2] transition-transform duration-1000 group-hover:scale-110 ${study.imagePosition || 'object-center'}`} 
                 />
                 <div className="absolute top-3 left-3 bg-black/70 backdrop-blur-md text-white text-[9px] font-black px-3 py-1.5 rounded-lg uppercase tracking-widest border border-white/20">Baseline</div>
              </div>
              <div className="relative aspect-[3/4] rounded-2xl overflow-hidden shadow-xl ring-1 ring-blue-100">
                 <img 
                    src={study.afterImage} 
                    alt="After" 
                    className={`w-full h-full object-cover transition-transform duration-1000 group-hover:scale-110 ${study.imagePosition || 'object-center'}`} 
                 />
                 <div className="absolute top-3 right-3 bg-blue-600/90 backdrop-blur-md text-white text-[9px] font-black px-3 py-1.5 rounded-lg uppercase tracking-widest border border-white/20">Outcome</div>
                 <div className="absolute bottom-3 right-3 w-8 h-8 bg-white/90 backdrop-blur-md rounded-full flex items-center justify-center text-blue-600 shadow-lg">
                    <Star size={14} fill="currentColor" />
                 </div>
              </div>
            </div>

            <div className="p-8 flex flex-col flex-1">
              <div className="flex items-center gap-2 mb-4">
                <div className="flex gap-0.5">
                  {[...Array(5)].map((_, i) => (
                    <Star key={i} size={12} className={i < Math.floor(study.clinicRating) ? "text-amber-400 fill-amber-400" : "text-slate-200"} />
                  ))}
                </div>
                <span className="text-[10px] font-bold text-slate-400">{study.clinicRating} Case Rating</span>
              </div>
              
              <h3 className="text-xl font-bold text-slate-800 mb-3 group-hover:text-blue-600 transition-colors leading-tight">
                {study.title}
              </h3>
              
              <p className="text-sm text-slate-500 mb-6 line-clamp-3 leading-relaxed">
                {study.description}
              </p>

              <div className="mt-auto space-y-6">
                 <div className="flex flex-wrap gap-2">
                  {study.tags.map(tag => (
                      <span key={tag} className="text-[9px] font-black text-blue-800 bg-blue-100 border border-blue-200 px-3 py-1.5 rounded-lg uppercase tracking-wider">
                          {tag}
                      </span>
                  ))}
                </div>

                <div className="flex items-center gap-4 text-xs font-bold text-slate-400 border-t border-slate-50 pt-6">
                  <div className="flex items-center gap-2">
                    <User size={14} />
                    {study.gender}, {study.patientAge}y
                  </div>
                  <div className="flex items-center gap-2">
                     <Calendar size={14} />
                     {study.timeframe}
                  </div>
                  <div className="flex items-center gap-2 ml-auto text-emerald-600 bg-emerald-50 px-3 py-1.5 rounded-xl">
                    <BadgeCheck size={16} />
                    <span className="uppercase tracking-widest text-[9px] font-black">Verified</span>
                  </div>
                </div>
              </div>
            </div>
          </div>
        ))}
      </div>
      
      <div className="mt-20 p-12 neu-card-white bg-slate-900 text-white text-center overflow-hidden relative">
         <div className="absolute -right-20 -top-20 w-64 h-64 bg-blue-500/20 blur-[100px] rounded-full" />
         <div className="absolute -left-20 -bottom-20 w-64 h-64 bg-purple-500/20 blur-[100px] rounded-full" />
         
         <h3 className="text-3xl font-serif mb-4 relative z-10">Visualize Your Clinical Future</h3>
         <p className="text-slate-400 mb-8 max-w-lg mx-auto relative z-10">Experience the precision of AI-driven aesthetic planning. Define your goals and track your recovery milestones with confidence.</p>
         <button 
           onClick={onBack}
           className="px-10 py-5 bg-white text-blue-800 rounded-2xl font-black text-xs uppercase tracking-[0.2em] hover:scale-105 transition-all shadow-xl shadow-white/10 relative z-10"
         >
           Create My Case Now
         </button>
      </div>
    </div>
  );
};

export default CaseStudies;
