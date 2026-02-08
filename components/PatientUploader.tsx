
import React, { useState } from 'react';
import { Upload, Camera, FileText, User, ChevronRight, Check, AlertCircle } from 'lucide-react';
import { PatientData, PatientImage, ProcedureType } from '../types';
import { validateImageFile, compressImage, validateAge } from '../utils/imageUtils';

interface PatientUploaderProps {
  onUpload: (image: PatientImage) => void;
  onPatientChange: (patient: PatientData) => void;
  patient: PatientData;
  procedureType: ProcedureType;
  onError?: (message: string) => void;
}

const PatientUploader: React.FC<PatientUploaderProps> = ({ onUpload, onPatientChange, patient, procedureType, onError }) => {
  const [uploadingView, setUploadingView] = useState<string | null>(null);

  const handleFileChange = async (e: React.ChangeEvent<HTMLInputElement>, view: PatientImage['view']) => {
    const file = e.target.files?.[0];
    if (!file) return;

    // Validate file type and size
    const validation = validateImageFile(file);
    if (!validation.valid) {
      onError?.(validation.error!);
      e.target.value = ''; // Reset input
      return;
    }

    setUploadingView(view);
    try {
      // Compress image before storing (resize large images, re-encode as JPEG)
      const compressed = await compressImage(file);
      onUpload({
        id: `${view}-${Date.now()}`,
        view,
        data: compressed,
      });
    } catch (err) {
      onError?.('Failed to process image. Please try a different file.');
    } finally {
      setUploadingView(null);
    }
  };

  const handleAgeChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    const value = parseInt(e.target.value);
    onPatientChange({ ...patient, age: isNaN(value) ? undefined : value });
  };

  const isHairRestoration = procedureType === 'hair_restoration';
  
  // Required views based on procedure
  const requiredViews: {id: PatientImage['view'], label: string, required: boolean}[] = isHairRestoration 
    ? [
        { id: 'front', label: 'Frontal View', required: true },
        { id: 'back', label: 'Donor Area (Back)', required: true },
        { id: 'side_left', label: 'Left Profile', required: false },
        { id: 'side_right', label: 'Right Profile', required: false }
      ]
    : [
        { id: 'front', label: 'Primary Angle', required: true }
      ];

  const getImageForView = (view: PatientImage['view']) => patient.images.find(img => img.view === view);

  return (
    <div className="space-y-8">
      {/* Patient Profile Section */}
      <div className="space-y-4">
        <div className="flex items-center gap-3 mb-2">
          <div className="w-8 h-8 neu-button rounded-lg flex items-center justify-center text-blue-500">
            <User size={16} />
          </div>
          <h3 className="text-xs font-bold text-slate-500 uppercase tracking-widest">Patient Profile</h3>
        </div>
        
        <div className="neu-pressed p-4 space-y-4 rounded-2xl">
          {patient.nationalId && (
            <div className="flex justify-between items-center border-b border-slate-200/50 pb-2">
              <label className="text-[10px] font-bold text-slate-400 uppercase">ID</label>
              <span className="text-xs font-bold text-slate-700 font-mono">{patient.nationalId}</span>
            </div>
          )}

          <div>
            <label className="block text-[10px] font-bold text-slate-400 uppercase mb-1">
              National ID
            </label>
            <input
              type="text"
              value={patient.nationalId || ''}
              onChange={(e) => onPatientChange({ ...patient, nationalId: e.target.value })}
              className="w-full bg-white/50 border-none rounded-lg px-3 py-2 text-sm font-bold text-slate-700 outline-none focus:ring-2 focus:ring-blue-300 placeholder-slate-300 font-mono"
              placeholder="e.g. 123-45-6789"
            />
          </div>

          <div className="grid grid-cols-2 gap-4">
             <div>
                <label className="block text-[10px] font-bold text-slate-400 uppercase mb-1">
                  First Name
                </label>
                <input 
                  type="text" 
                  value={patient.firstName || ''}
                  onChange={(e) => onPatientChange({ ...patient, firstName: e.target.value })}
                  className="w-full bg-white/50 border-none rounded-lg px-3 py-2 text-sm font-bold text-slate-700 outline-none focus:ring-2 focus:ring-blue-300 placeholder-slate-300"
                  placeholder="First Name"
                />
             </div>
             <div>
                <label className="block text-[10px] font-bold text-slate-400 uppercase mb-1">
                  Last Name
                </label>
                <input 
                  type="text" 
                  value={patient.lastName || ''}
                  onChange={(e) => onPatientChange({ ...patient, lastName: e.target.value })}
                  className="w-full bg-white/50 border-none rounded-lg px-3 py-2 text-sm font-bold text-slate-700 outline-none focus:ring-2 focus:ring-blue-300 placeholder-slate-300"
                  placeholder="Last Name"
                />
             </div>
          </div>
          
          <div className="grid grid-cols-2 gap-4">
             <div>
                <label className="block text-[10px] font-bold text-slate-400 uppercase mb-1">
                  Age <span className="text-red-400">*</span>
                </label>
                <input 
                  type="number" 
                  value={patient.age || ''}
                  onChange={handleAgeChange}
                  min={16}
                  max={100}
                  className="w-full bg-white/50 border-none rounded-lg px-3 py-2 text-sm font-bold text-slate-700 outline-none focus:ring-2 focus:ring-blue-300 placeholder-slate-300"
                  placeholder="Req"
                  required
                />
             </div>
             <div>
                <label className="block text-[10px] font-bold text-slate-400 uppercase mb-1">
                  Sex <span className="text-red-400">*</span>
                </label>
                <select 
                  value={patient.gender || ''}
                  onChange={(e) => onPatientChange({ ...patient, gender: e.target.value })}
                  className="w-full bg-white/50 border-none rounded-lg px-3 py-2 text-sm font-bold text-slate-700 outline-none focus:ring-2 focus:ring-blue-300"
                  required
                >
                  <option value="">Select</option>
                  <option value="male">Male</option>
                  <option value="female">Female</option>
                </select>
             </div>
          </div>
        </div>
      </div>

      {/* Photo Upload Section */}
      <div className="space-y-4">
        <div className="flex items-center gap-3 mb-2">
          <div className="w-8 h-8 neu-button rounded-lg flex items-center justify-center text-blue-500">
            <Camera size={16} />
          </div>
          <h3 className="text-xs font-bold text-slate-500 uppercase tracking-widest">Clinical Imagery</h3>
        </div>

        <div className={`grid ${isHairRestoration ? 'grid-cols-2' : 'grid-cols-1'} gap-4`}>
          {requiredViews.map((view) => {
            const existingImage = getImageForView(view.id);
            return (
              <label 
                key={view.id}
                className={`group relative aspect-square neu-button rounded-2xl flex flex-col items-center justify-center cursor-pointer overflow-hidden transition-all ${existingImage ? 'ring-2 ring-blue-500 ring-offset-2' : 'hover:bg-blue-50/50'}`}
              >
                <input type="file" className="hidden" accept="image/*" onChange={(e) => handleFileChange(e, view.id)} />
                
                {uploadingView === view.id ? (
                  <div className="flex flex-col items-center gap-2">
                    <div className="w-8 h-8 border-2 border-blue-200 border-t-blue-600 rounded-full animate-spin" />
                    <span className="text-[10px] font-bold text-blue-500 uppercase">Processing...</span>
                  </div>
                ) : existingImage ? (
                  <>
                    <img src={existingImage.data} alt={view.label} className="absolute inset-0 w-full h-full object-cover opacity-80" />
                    <div className="absolute inset-0 bg-black/20 flex items-center justify-center">
                       <div className="w-8 h-8 bg-white rounded-full flex items-center justify-center shadow-lg">
                         <Check size={16} className="text-green-500" />
                       </div>
                    </div>
                  </>
                ) : (
                  <>
                    <div className="w-10 h-10 rounded-full bg-blue-50 flex items-center justify-center mb-2 group-hover:scale-110 transition-transform text-blue-400">
                      <Upload size={18} />
                    </div>
                    <span className="text-[10px] font-bold text-slate-400 uppercase text-center px-2">
                      {view.label} 
                      {view.required && <span className="text-red-400 ml-1">*</span>}
                    </span>
                  </>
                )}
              </label>
            );
          })}
        </div>
        
        <div className="px-4 py-3 bg-blue-50/50 rounded-xl border border-blue-100 flex gap-3 items-start">
          <FileText className="text-blue-500 shrink-0 mt-0.5" size={14} />
          <p className="text-[10px] text-blue-900 font-medium leading-relaxed">
            {isHairRestoration 
              ? "Accurate graft calculation requires clear views of both the recipient area (Front) and donor area (Back)."
              : "Standard aesthetic analysis requires consistent lighting and neutral expression."}
          </p>
        </div>
      </div>
    </div>
  );
};

export default PatientUploader;
