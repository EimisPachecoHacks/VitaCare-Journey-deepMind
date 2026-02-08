
import React, { useState, useEffect } from 'react';
import {
  Users, Copy, Check, Search, Eye, Clock,
  ShieldCheck, FileText, Activity, ArrowLeft,
  RefreshCw, Trash2
} from 'lucide-react';
import { fetchAllCases, deleteCase, DEMO_SURGEON } from '../services/supabase';
import { PatientData, SimulationResult } from '../types';

interface CaseRecord {
  id: string;
  pin: string;
  patient_id: string;
  procedure_type: string;
  patient_data: PatientData;
  simulation_data: SimulationResult;
  portrait_data?: { frameUrls: string[] };
  created_at: string;
}

interface SurgeonDashboardProps {
  surgeon: typeof DEMO_SURGEON;
  onViewCase: (caseData: CaseRecord) => void;
  onBack: () => void;
}

const SurgeonDashboard: React.FC<SurgeonDashboardProps> = ({ surgeon, onViewCase, onBack }) => {
  const [cases, setCases] = useState<CaseRecord[]>([]);
  const [isLoading, setIsLoading] = useState(true);
  const [searchQuery, setSearchQuery] = useState('');
  const [copiedPin, setCopiedPin] = useState<string | null>(null);

  const loadCases = async () => {
    setIsLoading(true);
    const data = await fetchAllCases();
    setCases(data);
    setIsLoading(false);
  };

  useEffect(() => {
    loadCases();
  }, []);

  const copyPin = (pin: string) => {
    navigator.clipboard.writeText(pin);
    setCopiedPin(pin);
    setTimeout(() => setCopiedPin(null), 2000);
  };

  const filteredCases = cases.filter(c => {
    const query = searchQuery.toLowerCase();
    const name = `${c.patient_data.firstName || ''} ${c.patient_data.lastName || ''}`.toLowerCase();
    return name.includes(query) || c.pin.toLowerCase().includes(query) || c.procedure_type.toLowerCase().includes(query);
  });

  const procedureLabel = (type: string) => {
    const map: Record<string, string> = {
      rhinoplasty: 'Rhinoplasty',
      facelift: 'Facelift',
      blepharoplasty: 'Blepharoplasty',
      hair_restoration: 'Hair Restoration',
      jaw_contour: 'Jaw Contour',
      skin_tightening: 'Skin Tightening',
      acne_scar_treatment: 'Acne Scar Treatment',
      invisalign: 'Invisalign',
    };
    return map[type] || type;
  };

  const formatDate = (dateStr: string) => {
    const d = new Date(dateStr);
    return d.toLocaleDateString('en-US', { month: 'short', day: 'numeric', year: 'numeric' });
  };

  return (
    <div className="max-w-7xl mx-auto px-6 py-8">
      {/* Header */}
      <div className="flex items-center justify-between mb-8">
        <div className="flex items-center gap-4">
          <button onClick={onBack} className="flex items-center gap-2 text-slate-400 hover:text-slate-700 transition-colors">
            <ArrowLeft size={18} />
          </button>
          <div>
            <h1 className="text-3xl font-serif text-slate-900">Patient Dashboard</h1>
            <p className="text-sm text-slate-500 mt-1">{surgeon.name} — {surgeon.specialty}</p>
          </div>
        </div>
        <button
          onClick={loadCases}
          className="flex items-center gap-2 px-4 py-2 bg-slate-100 hover:bg-slate-200 rounded-xl text-xs font-bold text-slate-600 uppercase tracking-wider transition-all"
        >
          <RefreshCw size={14} /> Refresh
        </button>
      </div>

      {/* Stats Row */}
      <div className="grid grid-cols-3 gap-6 mb-8">
        <div className="neu-card-white p-6 flex items-center gap-4">
          <div className="w-12 h-12 bg-blue-100 rounded-xl flex items-center justify-center text-blue-700">
            <Users size={22} />
          </div>
          <div>
            <p className="text-2xl font-bold text-slate-900">{cases.length}</p>
            <p className="text-xs text-slate-400 font-bold uppercase tracking-wider">Total Patients</p>
          </div>
        </div>
        <div className="neu-card-white p-6 flex items-center gap-4">
          <div className="w-12 h-12 bg-emerald-100 rounded-xl flex items-center justify-center text-emerald-700">
            <FileText size={22} />
          </div>
          <div>
            <p className="text-2xl font-bold text-slate-900">{cases.filter(c => Object.values(c.simulation_data?.viewData || {}).some((v: any) => v?.timeline?.length > 0)).length}</p>
            <p className="text-xs text-slate-400 font-bold uppercase tracking-wider">With Simulations</p>
          </div>
        </div>
        <div className="neu-card-white p-6 flex items-center gap-4">
          <div className="w-12 h-12 bg-purple-100 rounded-xl flex items-center justify-center text-purple-700">
            <Activity size={22} />
          </div>
          <div>
            <p className="text-2xl font-bold text-slate-900">{new Set(cases.map(c => c.procedure_type)).size}</p>
            <p className="text-xs text-slate-400 font-bold uppercase tracking-wider">Procedures</p>
          </div>
        </div>
      </div>

      {/* Search */}
      <div className="mb-6">
        <div className="relative">
          <Search size={18} className="absolute left-4 top-1/2 -translate-y-1/2 text-slate-400" />
          <input
            type="text"
            value={searchQuery}
            onChange={(e) => setSearchQuery(e.target.value)}
            placeholder="Search by patient name, PIN, or procedure..."
            className="w-full h-12 bg-white border-2 border-slate-200 rounded-xl pl-12 pr-4 text-sm text-slate-800 focus:border-blue-600 focus:ring-2 focus:ring-blue-200 outline-none transition-all placeholder:text-slate-300"
          />
        </div>
      </div>

      {/* Cases List */}
      <div className="neu-card-white overflow-hidden">
        {isLoading ? (
          <div className="p-16 text-center">
            <div className="w-8 h-8 border-3 border-blue-200 border-t-blue-600 rounded-full animate-spin mx-auto mb-4" />
            <p className="text-sm text-slate-400 font-bold uppercase tracking-wider">Loading patient records...</p>
          </div>
        ) : filteredCases.length === 0 ? (
          <div className="p-16 text-center">
            <Users size={40} className="mx-auto mb-4 text-slate-300" />
            <h3 className="text-lg font-bold text-slate-800 mb-2">
              {cases.length === 0 ? 'No patients yet' : 'No results found'}
            </h3>
            <p className="text-sm text-slate-400">
              {cases.length === 0
                ? 'Create a clinical case from the Workspace to see it here.'
                : 'Try adjusting your search query.'}
            </p>
          </div>
        ) : (
          <div>
            {/* Table Header */}
            <div className="grid grid-cols-12 gap-4 px-6 py-4 bg-slate-50 border-b border-slate-100 text-xs font-bold text-slate-400 uppercase tracking-wider">
              <div className="col-span-3">Patient</div>
              <div className="col-span-2">Procedure</div>
              <div className="col-span-2">Patient PIN</div>
              <div className="col-span-2">Date</div>
              <div className="col-span-1">Score</div>
              <div className="col-span-2 text-right">Actions</div>
            </div>

            {/* Table Body */}
            {filteredCases.map((c) => (
              <div
                key={c.id}
                className="grid grid-cols-12 gap-4 px-6 py-5 border-b border-slate-50 hover:bg-blue-50/30 transition-colors items-center"
              >
                {/* Patient Name */}
                <div className="col-span-3 flex items-center gap-3">
                  <div className="w-10 h-10 bg-blue-100 rounded-full flex items-center justify-center text-blue-700 font-bold text-sm shrink-0">
                    {(c.patient_data.firstName?.[0] || '?').toUpperCase()}
                    {(c.patient_data.lastName?.[0] || '').toUpperCase()}
                  </div>
                  <div>
                    <p className="text-sm font-bold text-slate-800">
                      {c.patient_data.firstName || 'Unknown'} {c.patient_data.lastName || ''}
                    </p>
                    <p className="text-xs text-slate-400">
                      {c.patient_data.age ? `${c.patient_data.age}y` : ''} {c.patient_data.gender || ''}
                    </p>
                  </div>
                </div>

                {/* Procedure */}
                <div className="col-span-2">
                  <span className="px-3 py-1.5 bg-blue-50 text-blue-700 rounded-lg text-xs font-bold">
                    {procedureLabel(c.procedure_type)}
                  </span>
                </div>

                {/* PIN */}
                <div className="col-span-2">
                  <button
                    onClick={() => copyPin(c.pin)}
                    className="flex items-center gap-2 px-3 py-2 bg-slate-100 hover:bg-slate-200 rounded-lg transition-colors group"
                  >
                    <code className="text-sm font-mono font-bold text-slate-800">{c.pin}</code>
                    {copiedPin === c.pin ? (
                      <Check size={12} className="text-emerald-500" />
                    ) : (
                      <Copy size={12} className="text-slate-400 group-hover:text-slate-600" />
                    )}
                  </button>
                </div>

                {/* Date */}
                <div className="col-span-2 flex items-center gap-2 text-sm text-slate-500">
                  <Clock size={14} />
                  {formatDate(c.created_at)}
                </div>

                {/* Score */}
                <div className="col-span-1">
                  <span className="text-sm font-bold text-slate-700">
                    {c.simulation_data.analysis?.confidenceScore
                      ? `${Math.round(c.simulation_data.analysis.confidenceScore * 100)}%`
                      : '—'}
                  </span>
                </div>

                {/* Actions */}
                <div className="col-span-2 flex items-center justify-end gap-2">
                  <button
                    onClick={async (e) => {
                      e.stopPropagation();
                      if (!confirm(`Delete ${c.patient_data.firstName || 'this patient'}'s record? This cannot be undone.`)) return;
                      const result = await deleteCase(c.id);
                      if (result.success) {
                        setCases(prev => prev.filter(x => x.id !== c.id));
                      } else {
                        alert(`Delete failed: ${result.error}`);
                      }
                    }}
                    className="w-9 h-9 flex items-center justify-center rounded-lg text-slate-400 hover:bg-red-50 hover:text-red-500 transition-all"
                    title="Delete patient"
                  >
                    <Trash2 size={15} />
                  </button>
                  <button
                    onClick={() => onViewCase(c)}
                    className="neu-button-primary flex items-center gap-2 px-4 py-2 text-xs font-bold"
                  >
                    <Eye size={14} /> View
                  </button>
                </div>
              </div>
            ))}
          </div>
        )}
      </div>

      {/* Instructions for Judges */}
      <div className="mt-8 neu-card-white p-8 bg-gradient-to-r from-blue-50 to-indigo-50 border border-blue-100">
        <div className="flex items-start gap-4">
          <div className="w-10 h-10 bg-blue-600 rounded-xl flex items-center justify-center text-white shrink-0">
            <ShieldCheck size={20} />
          </div>
          <div>
            <h3 className="font-bold text-slate-800 mb-2">How Patient Access Works</h3>
            <p className="text-sm text-slate-600 leading-relaxed">
              Each case gets a unique PIN (e.g. <code className="bg-white px-1.5 py-0.5 rounded font-mono text-blue-800 text-xs">VC-1234</code>).
              Share this PIN with your patient — they can access their read-only file, view their clinical journey,
              and speak with <strong>Vita</strong>, their personal recovery companion, to learn about their journey.
              Patients cannot modify any clinical data.
            </p>
          </div>
        </div>
      </div>
    </div>
  );
};

export default SurgeonDashboard;
