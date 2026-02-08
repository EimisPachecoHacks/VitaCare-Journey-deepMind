
import React, { useState, useRef, useEffect } from 'react';
import { SimulationResult, PatientData } from '../types';
import { PROCEDURES, CLINICAL_DISCLAIMER } from '../constants';
import { FileText, Download, User, Calendar, ExternalLink, Bot, Pause, Play, Volume2, AlertCircle, Save, Mail } from 'lucide-react';
import { generateClinicalNarration } from '../services/gemini';
import { generateReportPdf, downloadPdfFromBase64 } from '../services/report';


interface ClinicalReportProps {
  simulation: SimulationResult;
  patient: PatientData;
  onSave?: () => void;
  isSaving?: boolean;
  isPatientView?: boolean;
}

const ClinicalReport: React.FC<ClinicalReportProps> = ({ simulation, patient, onSave, isSaving, isPatientView }) => {
  const procedure = PROCEDURES.find(p => p.id === simulation.procedure);
  const [isGeneratingAudio, setIsGeneratingAudio] = useState(false);
  const [isPlaying, setIsPlaying] = useState(false);
  const [audioError, setAudioError] = useState<string | null>(null);
  const [isGeneratingPdf, setIsGeneratingPdf] = useState(false);
  const [pdfError, setPdfError] = useState<string | null>(null);
  const [isSendingPin, setIsSendingPin] = useState(false);
  const [pinEmailSent, setPinEmailSent] = useState(false);
  const [showEmailInput, setShowEmailInput] = useState(false);
  const [patientEmail, setPatientEmail] = useState('');
  const audioContextRef = useRef<AudioContext | null>(null);
  const sourceNodeRef = useRef<AudioBufferSourceNode | null>(null);

  const mainViewKey = 'front' in simulation.viewData ? 'front' : Object.keys(simulation.viewData)[0];
  const mainViewData = simulation.viewData[mainViewKey];
  const backViewData = simulation.viewData['back'];

  const decodeBase64 = (base64: string) => {
    const binaryString = atob(base64);
    const len = binaryString.length;
    const bytes = new Uint8Array(len);
    for (let i = 0; i < len; i++) {
      bytes[i] = binaryString.charCodeAt(i);
    }
    return bytes;
  };

  const playPcmAudio = async (base64Audio: string) => {
    try {
      if (!audioContextRef.current) {
        audioContextRef.current = new (window.AudioContext || (window as any).webkitAudioContext)({ sampleRate: 24000 });
      }
      
      const ctx = audioContextRef.current;
      if (ctx.state === 'suspended') {
        await ctx.resume();
      }

      const audioData = decodeBase64(base64Audio);
      const dataInt16 = new Int16Array(audioData.buffer);
      const buffer = ctx.createBuffer(1, dataInt16.length, 24000);
      const channelData = buffer.getChannelData(0);
      
      for (let i = 0; i < dataInt16.length; i++) {
        channelData[i] = dataInt16[i] / 32768.0;
      }

      const source = ctx.createBufferSource();
      source.buffer = buffer;
      source.connect(ctx.destination);
      
      source.onended = () => setIsPlaying(false);
      source.start(0);
      
      sourceNodeRef.current = source;
      setIsPlaying(true);
    } catch (error) {
      console.error("Audio playback error:", error);
      setIsPlaying(false);
    }
  };

  const stopAudio = () => {
    if (sourceNodeRef.current) {
      sourceNodeRef.current.stop();
      sourceNodeRef.current = null;
    }
    setIsPlaying(false);
  };

  const handleVoiceAgent = async () => {
    if (isPlaying) {
      stopAudio();
      return;
    }

    setIsGeneratingAudio(true);
    try {
      const audioData = await generateClinicalNarration(
        patient, 
        simulation.analysis, 
        procedure?.label || 'Procedure'
      );
      await playPcmAudio(audioData);
    } catch (err) {
      console.error("Failed to generate narration", err);
      setAudioError("Vita is unavailable right now. Please try again in a moment.");
      setTimeout(() => setAudioError(null), 5000);
    } finally {
      setIsGeneratingAudio(false);
    }
  };

  // @ts-ignore
  const backendUrl = import.meta.env?.VITE_MAIN_BACKEND_URL || 'http://localhost:9000';

  const handleSendPin = async () => {
    if (!patientEmail || !simulation.patientAccessPin) return;
    setIsSendingPin(true);
    try {
      const resp = await fetch(`${backendUrl}/api/send-pin`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          patient_email: patientEmail,
          patient_name: `${patient.firstName || ''} ${patient.lastName || ''}`.trim() || 'Patient',
          pin: simulation.patientAccessPin,
          procedure: procedure?.label || simulation.procedure,
        }),
      });
      if (!resp.ok) {
        const body = await resp.json().catch(() => ({}));
        const detail = body.detail || `HTTP ${resp.status}`;
        console.error('[VitaCare] Send PIN email failed:', detail);
        alert(`Email failed: ${detail}`);
        return;
      }
      setPinEmailSent(true);
      setShowEmailInput(false);
    } catch (err: any) {
      console.error('[VitaCare] Send PIN email failed:', err?.message || err);
    } finally {
      setIsSendingPin(false);
    }
  };

  useEffect(() => {
    return () => {
      if (sourceNodeRef.current) {
        sourceNodeRef.current.stop();
      }
      if (audioContextRef.current) {
        audioContextRef.current.close();
      }
    };
  }, []);

  const handleExportPdf = async () => {
    setIsGeneratingPdf(true);
    setPdfError(null);
    try {
      const pdfBase64 = await generateReportPdf(patient, simulation);
      const filename = `VitaCare_Report_${patient.id}_${procedure?.label?.replace(/\s+/g, '_') || 'report'}.pdf`;
      downloadPdfFromBase64(pdfBase64, filename);
    } catch (err: any) {
      console.error('[VitaCare] Foxit PDF failed, falling back to browser print:', err);
      window.print();
    } finally {
      setIsGeneratingPdf(false);
    }
  };

  return (
    <div className="max-w-4xl mx-auto space-y-8 animate-in fade-in slide-in-from-bottom-4 duration-700">
      <div className="flex justify-between items-end border-b border-slate-200 pb-6">
        <div>
          <h1 className="text-3xl font-serif text-slate-900 mb-2">Clinical Assessment Report</h1>
          <p className="text-slate-500 text-sm">Case Study and Simulated Outcome Summary</p>
        </div>
        <div className="flex gap-3">
           <button
            onClick={handleVoiceAgent}
            disabled={isGeneratingAudio}
            className={`flex items-center gap-2 px-5 py-2.5 rounded-2xl transition-all border ${
              isPlaying
                ? 'bg-red-50 text-red-600 border-red-100 hover:bg-red-100 shadow-md'
                : 'neu-button-primary'
            }`}
          >
            {isGeneratingAudio ? (
              <div className="w-4 h-4 border-2 border-white/30 border-t-white rounded-full animate-spin" />
            ) : isPlaying ? (
              <Pause size={18} />
            ) : (
              <Bot size={18} />
            )}
            <span className="text-sm font-semibold">
              {isGeneratingAudio ? 'Vita is thinking...' : isPlaying ? 'Stop Vita' : 'Ask Vita'}
            </span>
          </button>

          <button
            onClick={handleExportPdf}
            disabled={isGeneratingPdf}
            className="neu-button-primary flex items-center gap-2 px-5 py-2.5"
          >
            {isGeneratingPdf ? (
              <div className="w-4 h-4 border-2 border-white/30 border-t-white rounded-full animate-spin" />
            ) : (
              <Download size={18} />
            )}
            <span className="text-sm font-semibold">
              {isGeneratingPdf ? 'Generating PDF...' : 'Export PDF'}
            </span>
          </button>

          {onSave && (
            <button
              onClick={onSave}
              disabled={isSaving}
              className="neu-button-primary flex items-center gap-2 px-5 py-2.5"
            >
              {isSaving ? <div className="w-4 h-4 border-2 border-white/30 border-t-white rounded-full animate-spin" /> : <Save size={18} />}
              <span className="text-sm font-semibold">{isSaving ? 'Saving...' : 'Save'}</span>
            </button>
          )}

          {simulation.patientAccessPin && !isPatientView && (
            <div className="relative">
              {pinEmailSent ? (
                <div className="flex items-center gap-2 px-5 py-2.5 bg-green-50 text-green-700 rounded-2xl border border-green-200 text-sm font-semibold">
                  <Mail size={18} />
                  PIN Sent
                </div>
              ) : showEmailInput ? (
                <div className="flex items-center gap-1">
                  <input
                    type="email"
                    value={patientEmail}
                    onChange={(e) => setPatientEmail(e.target.value)}
                    placeholder="patient@email.com"
                    className="w-44 bg-white border border-slate-200 rounded-xl px-3 py-2.5 text-sm outline-none focus:ring-2 focus:ring-blue-300"
                    autoFocus
                    onKeyDown={(e) => e.key === 'Enter' && handleSendPin()}
                  />
                  <button
                    onClick={handleSendPin}
                    disabled={isSendingPin || !patientEmail}
                    className="neu-button-primary flex items-center gap-1.5 px-4 py-2.5"
                  >
                    {isSendingPin ? <div className="w-4 h-4 border-2 border-white/30 border-t-white rounded-full animate-spin" /> : <Mail size={16} />}
                    <span className="text-sm font-semibold">{isSendingPin ? 'Sending...' : 'Send'}</span>
                  </button>
                  <button
                    onClick={() => setShowEmailInput(false)}
                    className="text-slate-400 hover:text-slate-600 px-2 py-2.5 text-sm"
                  >
                    Cancel
                  </button>
                </div>
              ) : (
                <button
                  onClick={() => setShowEmailInput(true)}
                  className="neu-button-primary flex items-center gap-2 px-5 py-2.5"
                >
                  <Mail size={18} />
                  <span className="text-sm font-semibold">Send PIN</span>
                </button>
              )}
            </div>
          )}
        </div>
      </div>

      {audioError && (
        <div className="flex items-center gap-3 px-5 py-3 bg-red-50 border border-red-200 rounded-xl text-sm text-red-700 font-medium animate-in fade-in duration-300">
          <AlertCircle size={16} className="shrink-0" />
          {audioError}
        </div>
      )}

      {pdfError && (
        <div className="flex items-center gap-3 px-5 py-3 bg-red-50 border border-red-200 rounded-xl text-sm text-red-700 font-medium animate-in fade-in duration-300">
          <AlertCircle size={16} className="shrink-0" />
          {pdfError}
        </div>
      )}

      <div className="grid grid-cols-1 md:grid-cols-3 gap-6">
        <div className="bg-white p-6 rounded-2xl border border-slate-200 shadow-sm">
          <div className="flex items-center gap-3 mb-4 text-blue-600">
            <User size={20} />
            <h3 className="font-semibold">Patient Metadata</h3>
          </div>
          <div className="space-y-3">
            <div className="flex justify-between">
              <span className="text-xs text-slate-400 font-medium">CASE ID</span>
              <span className="text-xs font-bold text-slate-700 tracking-tight">{patient.id}</span>
            </div>
            {patient.firstName && (
              <div className="flex justify-between">
                <span className="text-xs text-slate-400 font-medium">NAME</span>
                <span className="text-xs font-bold text-slate-700">{patient.firstName} {patient.lastName}</span>
              </div>
            )}
            <div className="flex justify-between">
              <span className="text-xs text-slate-400 font-medium">AGE ESTIMATE</span>
              <span className="text-xs font-bold text-slate-700">{patient.age || 'N/A'}</span>
            </div>
            <div className="flex justify-between">
              <span className="text-xs text-slate-400 font-medium">PROCEDURE</span>
              <span className="text-xs font-bold text-slate-700 uppercase tracking-tighter">{procedure?.label}</span>
            </div>
          </div>
        </div>

        <div className="md:col-span-2 bg-blue-50 p-6 rounded-2xl border border-blue-200">
          <div className="flex items-center gap-3 mb-4 text-blue-700">
            <Calendar size={20} />
            <h3 className="font-semibold">Suggested Plan Overview</h3>
          </div>
          <p className="text-sm text-blue-800 leading-relaxed">
            {simulation.analysis?.summaryText
              ? simulation.analysis.summaryText
              : `Based on clinical analysis and desired ${simulation.intensity} refinements, the proposed ${procedure?.label} plan targets ${simulation.analysis?.attributes?.conditionSeverity || 'the identified areas'}. Recovery time is estimated at ${simulation.analysis?.clinicalInsights?.recoveryTime || 'several weeks to months'}.`}
          </p>
        </div>
      </div>

      <div className="space-y-8">
        {mainViewData && (
          <div className="space-y-4">
             <div className="flex items-center gap-2">
               <div className="w-1 h-6 bg-blue-500 rounded-full" />
               <h4 className="font-bold text-slate-800 uppercase tracking-wide text-sm">
                 {mainViewKey === 'front' ? 'Recipient Area Analysis' : 'Primary View Analysis'}
               </h4>
             </div>
             <div className="grid grid-cols-2 gap-8">
              <div className="space-y-3">
                <p className="text-xs font-bold text-slate-400 uppercase tracking-widest text-center">Baseline (Before)</p>
                {/* Changed aspect ratio to 3/4 and added object-top to prevent head cropping */}
                <img src={mainViewData.beforeImage} alt="Baseline" className="w-full aspect-[3/4] object-cover object-top rounded-2xl border border-slate-200 shadow-sm" />
              </div>
              <div className="space-y-3">
                <p className="text-xs font-bold text-blue-600 uppercase tracking-widest text-center">Simulated Final Result</p>
                {/* Changed aspect ratio to 3/4 and added object-top */}
                <img src={mainViewData.afterImage} alt="Projected" className="w-full aspect-[3/4] object-cover object-top rounded-2xl border border-blue-200 shadow-md" />
              </div>
            </div>
          </div>
        )}

        {backViewData && (
          <div className="space-y-4 pt-4 border-t border-slate-100">
             <div className="flex items-center gap-2">
               <div className="w-1 h-6 bg-emerald-500 rounded-full" />
               <h4 className="font-bold text-slate-800 uppercase tracking-wide text-sm">Donor Area Analysis</h4>
             </div>
             <div className="grid grid-cols-2 gap-8">
              <div className="space-y-3">
                <p className="text-xs font-bold text-slate-400 uppercase tracking-widest text-center">Baseline (Before)</p>
                {/* Changed aspect ratio to 3/4 and added object-top */}
                <img src={backViewData.beforeImage} alt="Donor Baseline" className="w-full aspect-[3/4] object-cover object-top rounded-2xl border border-slate-200 shadow-sm" />
              </div>
              <div className="space-y-3">
                <p className="text-xs font-bold text-emerald-600 uppercase tracking-widest text-center">Healed Donor Site</p>
                {/* Changed aspect ratio to 3/4 and added object-top */}
                <img src={backViewData.afterImage} alt="Donor Simulated" className="w-full aspect-[3/4] object-cover object-top rounded-2xl border border-emerald-200 shadow-md" />
              </div>
            </div>
          </div>
        )}
      </div>

      {simulation.analysis?.clinicalInsights && !isPatientView && (
        <div className="bg-white p-8 rounded-3xl border border-slate-200 shadow-sm">
          <h3 className="text-lg font-semibold text-slate-800 mb-6 flex items-center gap-2">
            <ExternalLink size={20} className="text-slate-400" />
            Clinical Details
          </h3>
          <div className="grid md:grid-cols-2 gap-x-8 gap-y-4 p-4 bg-slate-50 rounded-xl">
            {simulation.analysis.clinicalInsights.technique && (
              <div className="text-sm text-slate-700">
                <strong>Technique:</strong> {simulation.analysis.clinicalInsights.technique}
                {simulation.analysis.clinicalInsights.techniqueDescription && (
                  <span className="text-slate-500"> — {simulation.analysis.clinicalInsights.techniqueDescription}</span>
                )}
              </div>
            )}
            {simulation.analysis.clinicalInsights.surgeryDuration && (
              <div className="text-sm text-slate-700">
                <strong>Duration:</strong> {simulation.analysis.clinicalInsights.surgeryDuration}
              </div>
            )}
            {simulation.analysis.clinicalInsights.recoveryTime && (
              <div className="text-sm text-slate-700">
                <strong>Recovery:</strong> {simulation.analysis.clinicalInsights.recoveryTime}
              </div>
            )}
            {simulation.analysis.clinicalInsights.survivalRate && (
              <div className="text-sm text-slate-700">
                <strong>Success Rate:</strong> {simulation.analysis.clinicalInsights.survivalRate}
              </div>
            )}
            {simulation.analysis.clinicalInsights.anesthesiaType && (
              <div className="text-sm text-slate-700">
                <strong>Anesthesia:</strong> {simulation.analysis.clinicalInsights.anesthesiaType}
              </div>
            )}
          </div>
        </div>
      )}

      {!isPatientView && (
        <>
          <div className="bg-amber-50 p-6 rounded-2xl border border-amber-100">
            <h4 className="text-xs font-bold text-amber-700 uppercase mb-2">Legal Disclosure</h4>
            <p className="text-xs text-amber-600/80 leading-relaxed font-medium">
              {CLINICAL_DISCLAIMER} This document is a clinical tool for educational purposes and should be signed by the patient to acknowledge understanding of simulation limitations.
            </p>
          </div>

          <div className="flex justify-center gap-12 pt-12 pb-24 border-t border-slate-100">
            <div className="text-center">
              <div className="w-48 h-px bg-slate-300 mb-2" />
              <p className="text-[10px] text-slate-400 font-bold uppercase tracking-widest">Clinician Signature</p>
            </div>
            <div className="text-center">
              <div className="w-48 h-px bg-slate-300 mb-2" />
              <p className="text-[10px] text-slate-400 font-bold uppercase tracking-widest">Patient Acknowledgment</p>
            </div>
          </div>
        </>
      )}
    </div>
  );
};

export default ClinicalReport;
