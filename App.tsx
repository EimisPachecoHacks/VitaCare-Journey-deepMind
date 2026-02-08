
import React, { useState, useEffect, useCallback } from 'react';
import {
  Stethoscope,
  LayoutDashboard,
  FileCheck,
  ChevronRight,
  Plus,
  Sparkles,
  ArrowLeft,
  Eye,
  Camera,
  Send,
  ShieldCheck,
  BookOpen,
  AlertCircle,
  Video,
  PlayCircle,
  Users,
  LogOut,
  Settings2,
  RefreshCcw
} from 'lucide-react';
import {
  ProcedureType,
  IntensityLevel,
} from './types';
import { PROCEDURES, INTENSITY_LEVELS, TIMELINE_STAGES } from './constants';
import PatientUploader from './components/PatientUploader';
import BeforeAfterSlider from './components/BeforeAfterSlider';
import AnalysisDisplay from './components/AnalysisDisplay';
import Timeline from './components/Timeline';
import RecoveryTimeline from './components/RecoveryTimeline';
import ClinicalReport from './components/ClinicalReport';
import LoadingOverlay from './components/LoadingOverlay';
import CaseStudies from './components/CaseStudies';
import PatientPortal from './components/PatientPortal';
import ErrorBoundary from './components/ErrorBoundary';
import JourneyBuilder from './components/JourneyBuilder';
import JourneyPlayer from './components/JourneyPlayer';
import AnimatedPortrait from './components/AnimatedPortrait';
import SurgeonLogin from './components/SurgeonLogin';
import SurgeonDashboard from './components/SurgeonDashboard';
import { DEMO_SURGEON, fetchCaseByPatientId, downloadPortraitFrames } from './services/supabase';
import { useToast } from './components/Toast';
import { useSimulation } from './hooks/useSimulation';
import { useCloudUpload } from './hooks/useCloudUpload';
import { useDraftPersistence } from './hooks/useDraftPersistence';

const App: React.FC = () => {
  const [view, setView] = useState<'landing' | 'procedure_selection' | 'workspace' | 'results' | 'case_studies' | 'portal' | 'journey_landing' | 'journey_build' | 'journey_player' | 'surgeon_dashboard'>('landing');
  const [selectedProcedure, setSelectedProcedure] = useState<ProcedureType>(PROCEDURES[0].id);
  const [selectedIntensity, setSelectedIntensity] = useState<IntensityLevel>('balanced');
  const [activeView, setActiveView] = useState<'front' | 'back'>('front');
  const [currentTimelineId, setCurrentTimelineId] = useState<string>(TIMELINE_STAGES[0].id);
  const [currentJourneyId, setCurrentJourneyId] = useState<string | null>(null);

  // Animated Portrait state
  const [portraitSpriteSheets, setPortraitSpriteSheets] = useState<string[]>([]);
  const [portraitId, setPortraitId] = useState<string | null>(null);
  const [portraitStatus, setPortraitStatus] = useState('');
  const [isGeneratingPortrait, setIsGeneratingPortrait] = useState(false);
  const [portraitStartTime, setPortraitStartTime] = useState<number | null>(null);
  const [portraitElapsed, setPortraitElapsed] = useState(0);
  const [portraitTotalTime, setPortraitTotalTime] = useState(0);
  const [portraitBatchTimings, setPortraitBatchTimings] = useState<Record<string, number>>({});
  const [portraitCurrentBatchElapsed, setPortraitCurrentBatchElapsed] = useState<number | null>(null);
  const [portraitLastWarning, setPortraitLastWarning] = useState<string | null>(null);
  // Debug: raw batch images from AI
  const [showPortraitDebug, setShowPortraitDebug] = useState(false);
  const [debugBatchImages, setDebugBatchImages] = useState<Record<number, { images: string[], info: { width: number, height: number }[] }>>({});
  const [loadingDebugBatch, setLoadingDebugBatch] = useState<number | null>(null);
  const [hasDebugBatches, setHasDebugBatches] = useState(false);
  // Track which patient+procedure combo the portrait was generated for
  const portraitKeyRef = React.useRef('');
  const [portraitRetryTrigger, setPortraitRetryTrigger] = useState(0);

  // Portrait mode settings
  const [portraitMode, setPortraitMode] = useState<'animated' | 'veo3'>('animated');
  const [showSettings, setShowSettings] = useState(false);
  const [veoVideoUrl, setVeoVideoUrl] = useState<string | null>(null);
  const [veoVideoGcsUri, setVeoVideoGcsUri] = useState<string | null>(null);

  // @ts-ignore
  const backendUrl = import.meta.env?.VITE_MAIN_BACKEND_URL || 'http://localhost:9000';

  const loadDebugBatch = useCallback(async (batchNum: number) => {
    if (!portraitId || debugBatchImages[batchNum]) return;
    setLoadingDebugBatch(batchNum);
    try {
      const res = await fetch(`${backendUrl}/debug/portrait-batch/${portraitId}/${batchNum}`);
      const data = await res.json();
      setDebugBatchImages(prev => ({
        ...prev,
        [batchNum]: { images: data.images || [], info: data.image_info || [] },
      }));
    } catch (e) {
      console.error('Failed to load debug batch', batchNum, e);
    }
    setLoadingDebugBatch(null);
  }, [portraitId, debugBatchImages, backendUrl]);

  // Surgeon auth state
  const [surgeon, setSurgeon] = useState<typeof DEMO_SURGEON | null>(null);
  const [showPatientPortal, setShowPatientPortal] = useState(false);
  // Tracks if current case was loaded from DB (disables re-analysis buttons)
  const [isLoadedCase, setIsLoadedCase] = useState(false);
  const [hasRegeneratedTimeline, setHasRegeneratedTimeline] = useState(false);

  const { showToast } = useToast();
  const { saveDraft, loadDraft, clearDraft } = useDraftPersistence();

  const {
    state,
    setState,
    loadingSteps,
    isSearchingWeb,
    handlePatientUpload,
    updatePatient,
    startAnalysis: _startAnalysis,
    runSimulation: _runSimulation,
    clearError,
    loadExistingCase,
    regenerateTimeline: _regenerateTimeline,
    isRegeneratingTimeline,
  } = useSimulation();

  const { isUploading: isUploadingToCloud, uploadCase } = useCloudUpload();

  // Load draft on mount
  useEffect(() => {
    const draft = loadDraft();
    if (draft) {
      // Restore patient metadata (not images, since we don't persist those)
      if (draft.patient.firstName || draft.patient.lastName || draft.patient.age) {
        updatePatient({
          ...state.currentPatient!,
          firstName: draft.patient.firstName,
          lastName: draft.patient.lastName,
          age: draft.patient.age,
          gender: draft.patient.gender,
        });
        setSelectedProcedure(draft.procedure);
        setSelectedIntensity(draft.intensity);
        showToast('Draft restored from your last session.', 'info');
      }
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // Auto-save draft when patient data changes
  useEffect(() => {
    if (state.currentPatient?.firstName || state.currentPatient?.age) {
      saveDraft(state.currentPatient!, selectedProcedure, selectedIntensity);
    }
  }, [state.currentPatient, selectedProcedure, selectedIntensity, saveDraft]);

  // Show toast when errors occur
  useEffect(() => {
    if (state.error) {
      showToast(state.error, 'error', 6000);
      clearError();
    }
  }, [state.error, showToast, clearError]);

  // Portrait elapsed timer
  useEffect(() => {
    if (!portraitStartTime) { setPortraitElapsed(0); return; }
    const tick = setInterval(() => {
      setPortraitElapsed(Math.floor((Date.now() - portraitStartTime) / 1000));
    }, 1000);
    return () => clearInterval(tick);
  }, [portraitStartTime]);

  // Reset to front view when entering results tab
  useEffect(() => {
    if (view === 'results') setActiveView('front');
  }, [view]);

  // Auto-trigger portrait generation when Results tab is opened (animated mode)
  useEffect(() => {
    if (view !== 'results') return;
    if (portraitMode !== 'animated') return;
    if (!state.currentPatient?.images?.length) return;
    if (!selectedProcedure) return;

    // If portrait frames are already loaded in memory, skip entirely
    if (portraitSpriteSheets.length > 0) return;

    // Build a unique key for this patient+procedure combo
    const frontImage = state.currentPatient.images.find(i => i.view === 'front') || state.currentPatient.images[0];
    if (!frontImage) return;
    const key = `${state.currentPatient.id}_${selectedProcedure}`;

    // Skip if already generated for this combo or currently generating
    if (portraitKeyRef.current === key) return;
    if (isGeneratingPortrait) return;

    // Check if portrait frames are already saved in DB — restore, don't regenerate
    if (state.currentSimulation?.portraitFrameUrls?.length) {
      portraitKeyRef.current = key;
      setPortraitStatus('Restoring saved portrait...');
      setIsGeneratingPortrait(true);
      downloadPortraitFrames(state.currentSimulation.portraitFrameUrls)
        .then(frames => {
          if (frames.length > 0) {
            setPortraitSpriteSheets(frames);
            setPortraitStatus('');
            setIsGeneratingPortrait(false);
          } else {
            // Frames download failed, fall through to generate
            portraitKeyRef.current = '';
          }
        })
        .catch(() => { portraitKeyRef.current = ''; setIsGeneratingPortrait(false); });
      return;
    }

    // Only generate portrait from the FINAL post-surgery result — never the original photo
    const afterImage = state.currentSimulation?.viewData?.front?.afterImage;
    const beforeImage = state.currentSimulation?.viewData?.front?.beforeImage;
    // Wait until simulation is complete: afterImage must exist AND differ from the original photo
    if (!afterImage || afterImage === beforeImage || afterImage === frontImage.data) return;

    let cancelled = false;
    portraitKeyRef.current = key;

    console.log(`%c[VitaCare] ▶ STEP 4/4 — PORTRAIT GENERATION STARTING (using final post-surgery image)`, 'color: #cc3399; font-size: 16px; font-weight: bold; background: #ffe6f3; padding: 4px 8px; border-radius: 4px;');

    setPortraitSpriteSheets([]);
    setIsGeneratingPortrait(true);
    setPortraitStartTime(Date.now());
    setPortraitStatus('Starting animated portrait...');

    const MAX_PORTRAIT_RETRIES = 3;

    (async () => {
      for (let attempt = 1; attempt <= MAX_PORTRAIT_RETRIES; attempt++) {
        if (cancelled) return;
        try {
          if (attempt > 1) {
            const retryDelay = 5000 * attempt;
            setPortraitStatus(`Retrying portrait (attempt ${attempt}/${MAX_PORTRAIT_RETRIES}) in ${retryDelay / 1000}s...`);
            await new Promise(r => setTimeout(r, retryDelay));
            if (cancelled) return;
            setPortraitStartTime(Date.now());
          }

          const imageToUse = afterImage;
          const res = await fetch(imageToUse);
          const blob = await res.blob();
          const file = new File([blob], 'selfie.jpg', { type: blob.type || 'image/jpeg' });

          const formData = new FormData();
          formData.append('procedure', selectedProcedure);
          formData.append('patient_name', `${state.currentPatient?.firstName || ''} ${state.currentPatient?.lastName || ''}`.trim() || 'Patient');
          formData.append('avatar_image', file);

          const resp = await fetch(`${backendUrl}/generate-animated-portrait`, { method: 'POST', body: formData });
          const data = await resp.json();

          if (data.success && data.portrait_id) {
            setPortraitId(data.portrait_id);
            setPortraitStatus('Generating portrait frames...');

            // Poll until complete or failed
            const pollResult = await new Promise<'complete' | 'failed'>((resolve) => {
              const poll = async () => {
                if (cancelled) { resolve('failed'); return; }
                try {
                  const pollRes = await fetch(`${backendUrl}/animated-portrait/${data.portrait_id}`);
                  if (cancelled) { resolve('failed'); return; }
                  const pollData = await pollRes.json();

                  if (pollData.batch_timings) setPortraitBatchTimings(pollData.batch_timings);
                  if (pollData.current_batch_elapsed != null) setPortraitCurrentBatchElapsed(pollData.current_batch_elapsed);
                  else setPortraitCurrentBatchElapsed(null);
                  setPortraitLastWarning(pollData.last_warning || null);

                  if (pollData.status === 'complete' && pollData.sprite_sheets) {
                    setPortraitSpriteSheets(pollData.sprite_sheets);
                    setPortraitStatus('');
                    setIsGeneratingPortrait(false);
                    setPortraitTotalTime(pollData.total_duration || Math.floor((Date.now() - (portraitStartTime || Date.now())) / 1000));
                    setPortraitStartTime(null);
                    setHasDebugBatches(!!pollData.has_debug_batches);
                    setDebugBatchImages({});
                    resolve('complete');
                  } else if (pollData.status === 'failed') {
                    console.warn(`[VitaCare] Portrait failed (attempt ${attempt}): ${pollData.error}`);
                    resolve('failed');
                  } else {
                    const batchInfo = pollData.batch_progress || '';
                    setPortraitStatus(batchInfo ? `Generating batch ${batchInfo}...` : 'Generating...');
                    if (!cancelled) setTimeout(poll, 3000);
                  }
                } catch {
                  if (!cancelled) setTimeout(poll, 5000);
                }
              };
              poll();
            });

            if (pollResult === 'complete') return; // Success — exit retry loop
            // Failed — continue to next attempt
          } else {
            console.warn(`[VitaCare] Portrait request failed (attempt ${attempt}): ${data.error}`);
          }
        } catch (err) {
          console.warn(`[VitaCare] Portrait connection error (attempt ${attempt}):`, err);
        }
      }

      // All retries exhausted
      if (!cancelled) {
        setPortraitStatus('Portrait generation failed after retries.');
        setIsGeneratingPortrait(false);
        setPortraitStartTime(null);
      }
    })();
    return () => { cancelled = true; };
  }, [view, portraitMode, state.currentPatient, selectedProcedure, portraitRetryTrigger, state.currentSimulation?.viewData?.front?.afterImage]);

  // Auto-trigger Veo 3 portrait generation
  useEffect(() => {
    if (view !== 'results') return;
    if (portraitMode !== 'veo3') return;
    if (!state.currentPatient?.images?.length) return;
    if (!selectedProcedure) return;
    if (veoVideoUrl) return;

    // If video is already saved in DB, restore it instead of regenerating
    const savedGcsUri = state.currentSimulation?.portraitVideoGcsUri;
    if (savedGcsUri && !veoVideoGcsUri) {
      setVeoVideoGcsUri(savedGcsUri);
      setIsGeneratingPortrait(true);
      setPortraitStatus('Restoring saved Veo video...');
      fetch(`${backendUrl}/api/sign-url`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ gcs_uri: savedGcsUri }),
      })
        .then(r => r.json())
        .then(data => {
          if (data.url) {
            setVeoVideoUrl(data.url);
            setPortraitStatus('');
            setIsGeneratingPortrait(false);
          }
        })
        .catch(err => {
          console.error('[VitaCare] Failed to restore Veo video:', err);
          setPortraitStatus('Failed to restore video.');
          setIsGeneratingPortrait(false);
        });
      return;
    }

    const afterImage = state.currentSimulation?.viewData?.front?.afterImage;
    const beforeImage = state.currentSimulation?.viewData?.front?.beforeImage;
    const frontImage = state.currentPatient.images.find(i => i.view === 'front') || state.currentPatient.images[0];
    if (!afterImage || afterImage === beforeImage || afterImage === frontImage?.data) return;

    const key = `veo3_${state.currentPatient.id}_${selectedProcedure}`;
    if (portraitKeyRef.current === key) return;
    if (isGeneratingPortrait) return;

    let cancelled = false;
    portraitKeyRef.current = key;

    console.log(`%c[VitaCare] ▶ VEO 3 PORTRAIT GENERATION STARTING`, 'color: #cc3399; font-size: 16px; font-weight: bold; background: #ffe6f3; padding: 4px 8px; border-radius: 4px;');

    setPortraitSpriteSheets([]);
    setIsGeneratingPortrait(true);
    setPortraitStartTime(Date.now());
    setPortraitStatus('Starting Veo 3 video generation...');

    (async () => {
      try {
        const res = await fetch(afterImage);
        const blob = await res.blob();
        const file = new File([blob], 'selfie.jpg', { type: blob.type || 'image/jpeg' });

        const formData = new FormData();
        formData.append('procedure', selectedProcedure);
        formData.append('patient_name', `${state.currentPatient?.firstName || ''} ${state.currentPatient?.lastName || ''}`.trim() || 'Patient');
        formData.append('gender', state.currentPatient?.gender || 'male');
        formData.append('avatar_image', file);

        const resp = await fetch(`${backendUrl}/generate-veo-portrait`, { method: 'POST', body: formData });
        const data = await resp.json();

        if (data.success && data.portrait_id) {
          setPortraitId(data.portrait_id);
          setPortraitStatus('Generating Veo 3 video (this may take a few minutes)...');

          const poll = async () => {
            if (cancelled) return;
            try {
              const pollRes = await fetch(`${backendUrl}/animated-portrait/${data.portrait_id}`);
              const pollData = await pollRes.json();

              if (pollData.status === 'complete' && pollData.video_url) {
                setVeoVideoUrl(pollData.video_url);
                if (pollData.video_gcs_uri) setVeoVideoGcsUri(pollData.video_gcs_uri);
                setPortraitStatus('');
                setIsGeneratingPortrait(false);
                setPortraitTotalTime(pollData.total_duration || 0);
                setPortraitStartTime(null);
              } else if (pollData.status === 'failed') {
                console.error('[VitaCare] Veo 3 generation failed:', pollData.error);
                setPortraitStatus(`Veo 3 generation failed: ${pollData.error || 'Unknown error'}`);
                setIsGeneratingPortrait(false);
                setPortraitStartTime(null);
              } else {
                const msg = pollData.message || 'Generating Veo 3 video...';
                console.log('[VitaCare] Veo 3 poll:', msg, 'elapsed:', pollData.elapsed);
                setPortraitStatus(msg);
                if (!cancelled) setTimeout(poll, 8000);
              }
            } catch {
              if (!cancelled) setTimeout(poll, 10000);
            }
          };
          poll();
        } else {
          setPortraitStatus(`Veo 3 request failed: ${data.error || 'Unknown error'}`);
          setIsGeneratingPortrait(false);
          setPortraitStartTime(null);
        }
      } catch (err) {
        console.warn('[VitaCare] Veo 3 portrait error:', err);
        if (!cancelled) {
          setPortraitStatus('Veo 3 video generation failed.');
          setIsGeneratingPortrait(false);
          setPortraitStartTime(null);
        }
      }
    })();

    return () => { cancelled = true; };
  }, [view, portraitMode, state.currentPatient, selectedProcedure, state.currentSimulation?.viewData?.front?.afterImage, veoVideoUrl]);

  const handleStartAnalysis = async () => {
    // Check for existing case in DB before running new analysis
    const patientId = state.currentPatient?.id;
    if (patientId) {
      try {
        const loaded = await loadExistingCase(patientId, selectedProcedure);
        if (loaded) {
          showToast('Existing case restored from database.', 'info');
          return;
        }
      } catch {
        // Continue with fresh analysis if load fails
      }
    }
    await _startAnalysis(selectedProcedure, selectedIntensity);
  };

  const handleRunSimulation = async () => {
    await _runSimulation(selectedProcedure, selectedIntensity);
  };

  const handleRegenerateTimeline = async () => {
    await _regenerateTimeline(selectedProcedure, selectedIntensity);
    setHasRegeneratedTimeline(true);
  };

  const handleCloudUpload = async () => {
    if (!state.currentSimulation || !state.currentPatient) return;

    const result = await uploadCase(
      state.currentPatient,
      state.currentSimulation,
      portraitSpriteSheets.length > 0 ? portraitSpriteSheets : undefined,
      veoVideoGcsUri || undefined
    );

    if (result.success) {
      showToast(
        `Case saved successfully! Case ID: ${result.patientId}, PIN: ${result.pin}`,
        'success',
        8000
      );
      clearDraft();
    } else {
      showToast(`Save failed: ${result.error}`, 'error', 6000);
    }
  };

  const handleImageError = useCallback((message: string) => {
    showToast(message, 'error');
  }, [showToast]);

  const getMissingRequirements = () => {
    if (!state.currentPatient?.age) return "Patient Age Required";
    if (state.currentPatient.age < 16 || state.currentPatient.age > 100) return "Age must be 16-100";
    if (!state.currentPatient?.gender) return "Patient Sex Required";
    const images = state.currentPatient?.images || [];
    if (selectedProcedure === 'hair_restoration') {
       const hasFront = images.some(img => img.view === 'front');
       const hasBack = images.some(img => img.view === 'back');
       if (!hasFront || !hasBack) return "Frontal & Donor Photos Required";
       return null;
    }
    if (images.length === 0) return "Baseline Photo Required";
    return null;
  };

  const handleNewReport = () => {
    setIsLoadedCase(false);
    setState(prev => ({
      ...prev,
      currentPatient: { id: `VC-${Date.now().toString(36).toUpperCase()}`, images: [], firstName: '', lastName: '', age: 0, gender: 'male' as const, nationalId: '' },
      currentSimulation: null,
      isAnalyzing: false,
      isGenerating: false,
      error: null,
      loadingStep: 0,
    }));
    setPortraitSpriteSheets([]);
    setPortraitStatus('');
    setIsGeneratingPortrait(false);
    portraitKeyRef.current = '';
    setVeoVideoUrl(null);
    setVeoVideoGcsUri(null);
    setShowSettings(false);
    clearDraft();
    setView('workspace');
    showToast('Ready for a new report.', 'info');
  };

  const missingRequirements = getMissingRequirements();

  // Patient portal — accessible without surgeon login
  if (showPatientPortal) {
    return (
      <ErrorBoundary fallbackTitle="Portal encountered an error">
        <PatientPortal onBack={() => setShowPatientPortal(false)} />
      </ErrorBoundary>
    );
  }

  // Portal view (accessible from surgeon's nav too)
  if (view === 'portal') return (
    <ErrorBoundary fallbackTitle="Portal encountered an error">
      <PatientPortal onBack={() => setView('landing')} />
    </ErrorBoundary>
  );

  // Surgeon login gate
  if (!surgeon) {
    return (
      <SurgeonLogin
        onLogin={(s) => setSurgeon(s)}
        onPatientAccess={() => setShowPatientPortal(true)}
      />
    );
  }

  return (
    <div className="min-h-screen flex flex-col bg-[#F3F6F9] relative overflow-hidden">
      {state.isAnalyzing && <LoadingOverlay progress={state.loadingStep || 0} steps={loadingSteps} />}

      <header className="fixed top-0 left-0 right-0 z-50 px-6 py-4 bg-[#F3F6F9]/90 backdrop-blur-md">
        <div className="max-w-[1440px] mx-auto h-16 neu-card-white flex items-center justify-between px-8">
          <div className="flex items-center gap-8">
            <div className="flex items-center gap-3 cursor-pointer group" onClick={() => setView('landing')}>
              <div className="w-10 h-10 bg-gradient-to-tr from-blue-600 to-blue-800 rounded-xl flex items-center justify-center text-white shadow-lg shadow-blue-600/30">
                <Stethoscope size={20} />
              </div>
              <span className="text-xl font-bold text-slate-800 tracking-tight">VitaCare<span className="font-light opacity-60">Journey</span></span>
            </div>

            <nav className="hidden md:flex items-center gap-1">
              {/* Dashboard */}
              <button
                onClick={() => setView('surgeon_dashboard')}
                className={`flex items-center gap-2 px-4 py-2 rounded-xl text-sm font-semibold transition-all ${view === 'surgeon_dashboard' ? 'neu-pressed text-blue-600' : 'hover:bg-blue-50/50 text-slate-500 hover:text-blue-600'}`}
              >
                <Users size={16} /> Patients
              </button>

              {/* Separator */}
              <div className="w-px h-6 bg-slate-200 mx-2" />

              {/* Clinical Section */}
              <button
                onClick={() => setView('workspace')}
                className={`flex items-center gap-2 px-4 py-2 rounded-xl text-sm font-semibold transition-all ${view === 'workspace' ? 'neu-pressed text-blue-600' : 'hover:bg-blue-50/50 text-slate-500 hover:text-blue-600'}`}
              >
                <LayoutDashboard size={16} /> Report
              </button>
              <button
                onClick={() => setView('results')}
                className={`flex items-center gap-2 px-4 py-2 rounded-xl text-sm font-semibold transition-all ${view === 'results' ? 'neu-pressed text-blue-600' : 'hover:bg-blue-50/50 text-slate-500 hover:text-blue-600'}`}
              >
                <FileCheck size={16} /> Timeline
              </button>

            </nav>
          </div>

          <div className="flex items-center gap-3">
             {/* Surgeon Info */}
             <div className="flex items-center gap-2 px-3 py-2 bg-blue-50 rounded-xl border border-blue-100">
               <div className="w-8 h-8 bg-blue-600 rounded-full flex items-center justify-center text-white font-bold text-xs">
                 {surgeon.name.split(' ').map(n => n[0]).join('').slice(0, 2)}
               </div>
               <div className="hidden lg:block">
                 <p className="text-xs font-bold text-slate-800 leading-tight">{surgeon.name}</p>
                 <p className="text-[9px] text-slate-400">{surgeon.specialty}</p>
               </div>
             </div>

             {/* Settings */}
             <div className="relative">
               <button
                 onClick={() => setShowSettings(!showSettings)}
                 className={`p-2.5 rounded-xl transition-all ${showSettings ? 'bg-blue-100 text-blue-600' : 'bg-slate-100 text-slate-400 hover:text-slate-600 hover:bg-slate-200'}`}
                 title="Settings"
               >
                 <Settings2 size={16} />
               </button>
               {showSettings && (
                 <div className="absolute right-0 top-full mt-2 w-72 bg-white rounded-2xl shadow-xl border border-slate-100 p-5 space-y-4 z-50">
                   <p className="text-[10px] font-bold text-slate-400 uppercase tracking-widest">Portrait Mode</p>
                   {([
                     { value: 'animated' as const, label: 'Animated Portrait', desc: 'Gemini 3 Pro sprite sheets (default)' },
                     { value: 'veo3' as const, label: 'Veo 3 Video', desc: 'Veo 3.1 talking-head video' },
                   ] as const).map((opt) => (
                     <label
                       key={opt.value}
                       className={`flex items-start gap-3 p-3 rounded-xl cursor-pointer transition-all ${portraitMode === opt.value ? 'bg-blue-50 border border-blue-200' : 'hover:bg-slate-50 border border-transparent'}`}
                       onClick={() => {
                         if (portraitMode !== opt.value) {
                           setPortraitMode(opt.value);
                           setPortraitSpriteSheets([]);
                           setVeoVideoUrl(null);
                           setVeoVideoGcsUri(null);
                           setPortraitStatus('');
                           setIsGeneratingPortrait(false);
                           portraitKeyRef.current = '';
                           setShowSettings(false);
                         }
                       }}
                     >
                       <div className={`w-4 h-4 rounded-full border-2 mt-0.5 flex items-center justify-center ${portraitMode === opt.value ? 'border-blue-600' : 'border-slate-300'}`}>
                         {portraitMode === opt.value && <div className="w-2 h-2 rounded-full bg-blue-600" />}
                       </div>
                       <div>
                         <p className="text-sm font-bold text-slate-700">{opt.label}</p>
                         <p className="text-[10px] text-slate-400">{opt.desc}</p>
                       </div>
                     </label>
                   ))}
                 </div>
               )}
             </div>

             <button
               onClick={() => { setSurgeon(null); setView('landing'); }}
               className="flex items-center gap-2 px-3 py-2 bg-slate-100 text-slate-500 rounded-xl text-[10px] font-black uppercase tracking-widest hover:bg-red-50 hover:text-red-600 transition-all"
             >
               <LogOut size={14} />
             </button>
          </div>
        </div>
      </header>

      <main className="flex-1 overflow-auto pt-24">
        {view === 'landing' && (
          <div className="relative">
            {/* Background pattern */}
            <div className="absolute inset-0 medical-dots-bg opacity-30 pointer-events-none" />

            {/* Hero Section */}
            <section className="relative max-w-7xl mx-auto px-6 pt-12 pb-20">
              <div className="grid lg:grid-cols-2 gap-16 items-center">
                {/* Left: Text Content */}
                <div className="animate-slide-up">
                  <div className="neu-pill inline-flex items-center gap-2 px-5 py-2.5 mb-8">
                    <div className="w-2 h-2 bg-emerald-400 rounded-full animate-pulse" />
                    <span className="text-[10px] font-black text-slate-500 uppercase tracking-widest">Welcome, {surgeon?.name || 'Doctor'}</span>
                  </div>

                  <h1 className="text-5xl lg:text-6xl font-serif text-slate-900 leading-[1.1] mb-6">
                    AI-Powered<br/>
                    <span className="gradient-text italic">Clinical Recovery</span><br/>
                    <span className="text-slate-400 text-4xl">Platform</span>
                  </h1>

                  <p className="text-lg text-slate-500 leading-relaxed mb-10 max-w-lg">
                    Design surgical outcomes with Gemini AI, generate transformation journeys, and guide patients through recovery with Vita — your personal care companion.
                  </p>

                  <div className="flex flex-wrap items-center gap-4 mb-12">
                    <button
                      onClick={() => setView('procedure_selection')}
                      className="px-8 py-4 neu-button-primary rounded-2xl font-bold text-white flex items-center gap-3 text-sm"
                    >
                      <Plus size={18} /> New Clinical Case
                    </button>
                    <button
                      onClick={() => setView('surgeon_dashboard')}
                      className="px-8 py-4 neu-button text-slate-700 rounded-2xl font-bold flex items-center gap-3 text-sm"
                    >
                      <Users size={18} /> My Patients
                    </button>
                    <button
                      onClick={() => setView('case_studies')}
                      className="px-8 py-4 neu-button text-slate-700 rounded-2xl font-bold flex items-center gap-3 text-sm"
                    >
                      <BookOpen size={18} /> Case Archive
                    </button>
                  </div>

                  {/* Stats row */}
                  <div className="flex items-center gap-6">
                    {[
                      { value: '8', label: 'Procedures' },
                      { value: 'AI', label: 'Analysis' },
                      { value: '3D', label: 'Video Gen' },
                      { value: '24/7', label: 'Vita' },
                    ].map((stat, i) => (
                      <div key={i} className="flex items-center gap-2.5">
                        <div className="w-10 h-10 neu-icon-inset flex items-center justify-center">
                          <span className="text-[10px] font-black text-blue-600">{stat.value}</span>
                        </div>
                        <span className="text-[10px] font-bold text-slate-400 uppercase tracking-wider">{stat.label}</span>
                      </div>
                    ))}
                  </div>
                </div>

                {/* Right: Neumorphic Visual */}
                <div className="hidden lg:block relative animate-slide-up animate-delay-2">
                  <div className="relative">
                    {/* Main card */}
                    <div className="neu-raised p-8 relative">
                      <div className="medical-cross-bg rounded-2xl p-8 flex flex-col items-center gap-6">
                        {/* Floating icons */}
                        <div className="absolute -top-6 -left-6 w-14 h-14 neu-icon flex items-center justify-center animate-float">
                          <Stethoscope size={22} className="text-blue-500" />
                        </div>
                        <div className="absolute -top-4 -right-4 w-12 h-12 neu-icon flex items-center justify-center animate-float-slow">
                          <Sparkles size={18} className="text-purple-400" />
                        </div>
                        <div className="absolute -bottom-5 -right-5 w-14 h-14 neu-icon flex items-center justify-center animate-float-delay">
                          <Video size={22} className="text-emerald-500" />
                        </div>

                        {/* Central neumorphic display */}
                        <div className="w-32 h-32 neu-raised rounded-full flex items-center justify-center animate-pulse-ring">
                          <div className="w-24 h-24 neu-pressed rounded-full flex items-center justify-center">
                            <Stethoscope size={40} className="text-blue-600" />
                          </div>
                        </div>

                        <h3 className="text-xl font-bold text-slate-800">Clinical AI Suite</h3>
                        <p className="text-sm text-slate-400 text-center max-w-xs">Powered by Google Gemini 3 Pro and Gemini Live 2.5 Flash</p>

                        {/* Mini feature cards */}
                        <div className="grid grid-cols-3 gap-3 w-full">
                          {[
                            { icon: Eye, label: 'Analyze', color: 'text-blue-500' },
                            { icon: Camera, label: 'Simulate', color: 'text-purple-500' },
                            { icon: Send, label: 'Share PIN', color: 'text-emerald-500' },
                          ].map((item, i) => (
                            <div key={i} className="neu-button p-4 flex flex-col items-center gap-2 text-center">
                              <item.icon size={20} className={item.color} />
                              <span className="text-[9px] font-bold text-slate-500 uppercase tracking-wider">{item.label}</span>
                            </div>
                          ))}
                        </div>
                      </div>
                    </div>
                  </div>
                </div>
              </div>
            </section>

            {/* Features Grid */}
            <section className="relative max-w-7xl mx-auto px-6 pb-20">
              <div className="text-center mb-14">
                <h2 className="text-3xl font-serif text-slate-900 mb-3">Complete Clinical <span className="gradient-text italic">Workflow</span></h2>
                <p className="text-slate-400 text-sm max-w-xl mx-auto">From initial consultation to patient recovery tracking — everything your practice needs.</p>
              </div>

              <div className="grid md:grid-cols-2 lg:grid-cols-4 gap-6">
                {[
                  { title: 'AI Diagnosis', desc: 'Upload a photo and get instant clinical analysis powered by Gemini 3 Pro.', icon: Eye, action: () => setView('workspace'), color: 'from-blue-500 to-blue-600' },
                  { title: 'Simulation', desc: 'Generate realistic before/after projections with 8-stage recovery timelines.', icon: Camera, action: () => setView('workspace'), color: 'from-purple-500 to-purple-600' },
                  { title: 'Journey Studio', desc: 'Create cinematic transformation journeys with Gemini AI and Vita narration.', icon: Video, action: () => setView('journey_landing'), color: 'from-emerald-500 to-emerald-600' },
                  { title: 'Patient Portal', desc: 'Share a PIN with patients so they can track recovery and talk to Vita, their care companion.', icon: ShieldCheck, action: () => setView('surgeon_dashboard'), color: 'from-amber-500 to-amber-600' },
                ].map((feature, i) => (
                  <div
                    key={i}
                    onClick={feature.action}
                    className={`neu-raised p-8 cursor-pointer group hover:-translate-y-2 transition-all duration-300 animate-slide-up animate-delay-${i + 1}`}
                  >
                    <div className={`w-14 h-14 bg-gradient-to-br ${feature.color} rounded-2xl flex items-center justify-center text-white mb-6 shadow-lg group-hover:scale-110 transition-transform`}>
                      <feature.icon size={24} />
                    </div>
                    <h3 className="text-lg font-bold text-slate-800 mb-3">{feature.title}</h3>
                    <p className="text-slate-400 leading-relaxed text-sm">{feature.desc}</p>
                  </div>
                ))}
              </div>
            </section>

            {/* How it works */}
            <section className="relative max-w-5xl mx-auto px-6 pb-24">
              <div className="neu-raised p-10 lg:p-14">
                <div className="text-center mb-10">
                  <h2 className="text-2xl font-serif text-slate-900 mb-2">How It <span className="gradient-text italic">Works</span></h2>
                </div>
                <div className="grid md:grid-cols-4 gap-8">
                  {[
                    { step: '01', title: 'Upload Photo', desc: 'Patient uploads a clinical baseline photo' },
                    { step: '02', title: 'AI Analysis', desc: 'Gemini analyzes features and generates a clinical report' },
                    { step: '03', title: 'Simulate & Save', desc: 'Generate projections and save with a unique patient PIN' },
                    { step: '04', title: 'Patient Recovery', desc: 'Patient uses PIN to track recovery and speak with Vita' },
                  ].map((item, i) => (
                    <div key={i} className="text-center">
                      <div className="w-14 h-14 neu-icon-inset flex items-center justify-center mx-auto mb-4">
                        <span className="text-sm font-black text-blue-600">{item.step}</span>
                      </div>
                      <h4 className="font-bold text-slate-800 mb-2 text-sm">{item.title}</h4>
                      <p className="text-xs text-slate-400 leading-relaxed">{item.desc}</p>
                    </div>
                  ))}
                </div>
              </div>
            </section>

          </div>
        )}

        {view === 'case_studies' && (
          <ErrorBoundary fallbackTitle="Case studies failed to load">
            <CaseStudies onBack={() => setView('landing')} />
          </ErrorBoundary>
        )}

        {view === 'surgeon_dashboard' && surgeon && (
          <ErrorBoundary fallbackTitle="Dashboard encountered an error">
            <SurgeonDashboard
              surgeon={surgeon}
              onViewCase={(caseData) => {
                // Load the case data into app state and navigate to workspace
                updatePatient(caseData.patient_data);
                // Merge portrait_data.frameUrls into simulation if not already present
                const sim = { ...caseData.simulation_data };
                if (!sim.portraitFrameUrls?.length && caseData.portrait_data?.frameUrls?.length) {
                  sim.portraitFrameUrls = caseData.portrait_data.frameUrls;
                }
                // Merge portrait_data.videoGcsUri into simulation
                if (!sim.portraitVideoGcsUri && caseData.portrait_data?.videoGcsUri) {
                  sim.portraitVideoGcsUri = caseData.portrait_data.videoGcsUri;
                }
                setState(prev => ({ ...prev, currentSimulation: sim }));
                setSelectedProcedure(caseData.procedure_type as ProcedureType);
                setIsLoadedCase(true);
                // Reset portrait state so it restores from DB instead of regenerating
                portraitKeyRef.current = '';
                setPortraitSpriteSheets([]);
                setPortraitStatus('');
                setIsGeneratingPortrait(false);
                setVeoVideoUrl(null);
                setVeoVideoGcsUri(null);
                // Set portrait mode based on what the case actually has saved
                if (sim.portraitVideoGcsUri) {
                  setPortraitMode('veo3');
                  setVeoVideoGcsUri(sim.portraitVideoGcsUri);
                  fetch(`${backendUrl}/api/sign-url`, {
                    method: 'POST',
                    headers: { 'Content-Type': 'application/json' },
                    body: JSON.stringify({ gcs_uri: sim.portraitVideoGcsUri }),
                  })
                    .then(r => r.json())
                    .then(data => { if (data.url) setVeoVideoUrl(data.url); })
                    .catch(err => console.error('[VitaCare] Failed to sign Veo video URL:', err));
                } else {
                  // Case has animated portrait (or none) — ensure we're not in Veo mode
                  setPortraitMode('animated');
                }
                setActiveView('front');
                setView('workspace');
              }}
              onBack={() => setView('landing')}
            />
          </ErrorBoundary>
        )}

        {view === 'procedure_selection' && (
          <div className="max-w-5xl mx-auto px-6 py-12">
            <button onClick={() => setView('landing')} className="flex items-center gap-2 text-slate-500 hover:text-slate-800 mb-8 font-bold text-sm uppercase tracking-wider">
              <ArrowLeft size={16} /> Back
            </button>
            <div className="text-center mb-12">
              <h2 className="text-4xl font-serif text-slate-900 mb-3">Surgical Protocol</h2>
              <p className="text-slate-500">Select the primary procedure area for diagnostic modeling</p>
            </div>
            <div className="grid grid-cols-2 md:grid-cols-4 gap-6">
              {PROCEDURES.map((proc) => (
                <button
                  key={proc.id}
                  onClick={() => { setSelectedProcedure(proc.id); setView('workspace'); }}
                  className="group neu-card-white p-8 text-center hover:scale-105 transition-all hover:bg-blue-50/50 hover:border-blue-300 border-2 border-transparent"
                >
                  <div className="w-20 h-20 neu-button rounded-3xl flex items-center justify-center mx-auto mb-6 text-4xl group-hover:scale-110 transition-transform">{proc.icon}</div>
                  <h3 className="text-sm font-bold text-slate-800 mb-2 uppercase tracking-tight">{proc.label}</h3>
                  <p className="text-[10px] text-slate-400 leading-relaxed line-clamp-2">{proc.description}</p>
                </button>
              ))}
            </div>
          </div>
        )}

        {view === 'workspace' && (
          <div className="flex items-start px-6 pb-6 gap-6">
            {/* LEFT SIDEBAR */}
            <aside className="w-[340px] neu-card-white flex flex-col relative">
               <div className="p-8">
                  <ErrorBoundary fallbackTitle="Upload section error">
                    <PatientUploader 
                      onUpload={handlePatientUpload}
                      onPatientChange={(p) => updatePatient(p)}
                      patient={state.currentPatient!}
                      procedureType={selectedProcedure}
                      onError={handleImageError}
                    />
                  </ErrorBoundary>
               </div>
               <div className="p-8 border-t border-slate-100 bg-white/95 backdrop-blur-sm sticky bottom-0 z-20">
                  <button
                     disabled={!!missingRequirements || isLoadedCase}
                     onClick={handleStartAnalysis}
                     className={`w-full py-4 font-bold transition-all flex items-center justify-center gap-2 ${
                       missingRequirements || isLoadedCase
                         ? 'rounded-xl bg-slate-100 text-slate-400 border border-slate-200 cursor-not-allowed'
                         : 'neu-button-primary'
                     }`}
                  >
                     {isLoadedCase ? (
                       <span className="text-[10px] uppercase font-black tracking-wider">Saved Case — View Only</span>
                     ) : missingRequirements ? (
                       <>
                         <AlertCircle size={16} />
                         <span className="text-[10px] uppercase font-black tracking-wider">{missingRequirements}</span>
                       </>
                     ) : (
                       <>
                         <span>Perform Diagnosis</span>
                         <ChevronRight size={16} />
                       </>
                     )}
                  </button>
                  {state.currentSimulation && (
                    <button
                      onClick={handleNewReport}
                      className="w-full mt-3 py-3 rounded-xl font-bold text-xs uppercase tracking-widest flex items-center justify-center gap-2 neu-button text-slate-600 hover:text-blue-600"
                    >
                      <Plus size={14} /> New Report
                    </button>
                  )}
               </div>
            </aside>

            {/* MAIN CONTENT AREA */}
            <section className="flex-1 flex flex-col gap-6 pt-4 pb-24 px-4 min-h-[calc(100vh-140px)]">
              {/* View Toggle (Front/Back) — only show when patient has multiple views */}
              {state.currentPatient && state.currentPatient.images.length > 1 && (
                <div className="flex justify-center">
                  <div className="inline-flex items-center bg-white rounded-xl shadow-sm border border-slate-100 p-1">
                    {(['front', 'back'] as const).map(v => {
                      const hasView = state.currentPatient!.images.some(i => i.view === v);
                      if (!hasView) return null;
                      return (
                        <button
                          key={v}
                          onClick={() => setActiveView(v)}
                          className={`px-6 py-2 rounded-lg text-xs font-bold uppercase tracking-wider transition-all ${
                            activeView === v
                              ? 'bg-blue-700 text-white shadow-md'
                              : 'text-slate-400 hover:text-slate-700 hover:bg-slate-50'
                          }`}
                        >
                          {v === 'front' ? 'Frontal View' : 'Donor / Back'}
                        </button>
                      );
                    })}
                  </div>
                </div>
              )}

              {/* Slider Container - aspect ratio auto-detected from the before image */}
              <div className="relative w-full max-w-2xl mx-auto">
                {state.currentPatient?.images.some(i => i.view === activeView) ? (
                  <div className="w-full h-full shadow-2xl rounded-[32px]">
                     <ErrorBoundary fallbackTitle="Image comparison error">
                       <BeforeAfterSlider 
                        key={activeView} 
                        before={state.currentPatient.images.find(i => i.view === activeView)!.data} 
                        after={state.currentSimulation?.viewData[activeView]?.afterImage || state.currentPatient.images.find(i => i.view === activeView)!.data} 
                        isLoading={state.isGenerating} 
                      />
                     </ErrorBoundary>
                  </div>
                ) : (
                  <div className="w-full h-full flex items-center justify-center text-center opacity-30 bg-white rounded-[32px] border-2 border-dashed border-slate-300">
                    <p className="font-bold text-slate-500 uppercase tracking-widest text-xs">Awaiting Baseline Input</p>
                  </div>
                )}
              </div>
              
              {/* Analysis Display */}
              {state.currentSimulation?.analysis && (
                <div className="neu-card-white p-8 animate-in slide-in-from-bottom-4 duration-500">
                  <ErrorBoundary fallbackTitle="Analysis display error">
                    <AnalysisDisplay
                      analysis={state.currentSimulation.analysis}
                      patientAccessPin={state.currentSimulation.patientAccessPin}
                      patient={state.currentPatient!}
                      procedure={selectedProcedure}
                      onRegenerate={handleStartAnalysis}
                      isSearchingWeb={isSearchingWeb}
                    />
                  </ErrorBoundary>
                </div>
              )}
            </section>

            {/* RIGHT SIDEBAR */}
            <aside className="w-[320px] neu-card-white p-6 flex flex-col gap-8">
              <div>
                <h3 className="text-xs font-bold text-slate-400 mb-4 uppercase tracking-widest">Protocol</h3>
                <div className="grid grid-cols-2 gap-2">
                  {PROCEDURES.map((p) => (
                    <button
                      key={p.id}
                      onClick={() => setSelectedProcedure(p.id)}
                      className={`p-2.5 rounded-xl transition-all flex flex-col items-center gap-1.5 border ${selectedProcedure === p.id ? 'border-blue-600 bg-blue-100/60 text-blue-800 shadow-md shadow-blue-100' : 'border-transparent bg-slate-50 text-slate-500 hover:bg-blue-50'}`}
                    >
                      <span className="text-xl">{p.icon}</span>
                      <span className="text-[8px] font-bold uppercase tracking-tight leading-tight text-center">{p.label}</span>
                    </button>
                  ))}
                </div>
              </div>

              <div>
                <h3 className="text-xs font-bold text-slate-400 mb-6 uppercase tracking-widest">Intensity</h3>
                <div className="space-y-3">
                  {INTENSITY_LEVELS.map((level) => (
                    <button key={level.id} onClick={() => setSelectedIntensity(level.id as IntensityLevel)} className={`w-full p-4 rounded-xl text-left transition-all border ${selectedIntensity === level.id ? 'border-blue-600 bg-blue-50/40 shadow-lg shadow-blue-100' : 'border-transparent bg-slate-50 hover:bg-blue-50'}`}>
                      <div className={`font-bold text-xs mb-1 ${selectedIntensity === level.id ? 'text-blue-700' : 'text-slate-700'}`}>{level.label}</div>
                      <div className="text-[10px] text-slate-400 leading-snug">{level.description}</div>
                    </button>
                  ))}
                </div>
              </div>

              <div className="mt-auto pt-6">
                <button
                  disabled={!state.currentSimulation || state.isGenerating || isLoadedCase}
                  onClick={handleRunSimulation}
                  className={`w-full py-5 rounded-2xl font-bold flex items-center justify-center gap-3 transition-all text-xs uppercase tracking-widest ${
                    !state.currentSimulation || state.isGenerating || isLoadedCase
                      ? 'bg-slate-100 text-slate-400 cursor-not-allowed'
                      : 'neu-button-primary hover:-translate-y-1'
                  }`}
                >
                  {state.isGenerating ? 'Architecting...' : isLoadedCase ? 'Saved Case' : 'Generate Simulation'}
                  <ChevronRight size={14} />
                </button>
              </div>
            </aside>
          </div>
        )}

        {view === 'results' && (
          <div className="max-w-7xl mx-auto px-6 py-12 space-y-16 pt-32">
            <div className="neu-card-white p-12 overflow-hidden">
               {state.currentSimulation?.patientAccessPin && (
                 <div className="flex items-center justify-end mb-8">
                    <div className="flex items-center gap-2 px-5 py-3 bg-blue-50 rounded-2xl border border-blue-200">
                      <ShieldCheck size={16} className="text-blue-500" />
                      <div>
                        <p className="text-[9px] font-bold text-slate-400 uppercase tracking-widest">Patient PIN</p>
                        <p className="text-sm font-mono font-black text-slate-800">{state.currentSimulation.patientAccessPin}</p>
                      </div>
                    </div>
                 </div>
               )}

              <ErrorBoundary fallbackTitle="Report generation error">
                {state.currentSimulation ? <ClinicalReport simulation={state.currentSimulation} patient={state.currentPatient!} onSave={isLoadedCase && !hasRegeneratedTimeline ? undefined : handleCloudUpload} isSaving={isUploadingToCloud} /> : (
                  <div className="py-24 text-center">
                    <h3 className="text-xl font-bold text-slate-800">No Assessment Data</h3>
                    <p className="text-sm text-slate-400 mt-2">Run an analysis from the Case Workspace first.</p>
                  </div>
                )}
              </ErrorBoundary>
            </div>

            {/* Animated Living Portrait */}
            {state.currentPatient?.images?.length > 0 && (
              <div className="neu-card-white p-12">
                {/* Portrait Content */}
                {portraitMode === 'veo3' && veoVideoUrl ? (
                  <div className="max-w-md mx-auto">
                    <h3 className="text-lg font-bold text-slate-800 mb-4 text-center">Veo 3 Video Portrait</h3>
                    <video
                      src={veoVideoUrl}
                      controls
                      autoPlay
                      loop
                      playsInline
                      className="w-full rounded-2xl shadow-lg"
                      style={{ maxHeight: '70vh' }}
                    />
                    {portraitTotalTime > 0 && (
                      <p className="text-center text-[10px] font-mono text-slate-400 mt-2">
                        Generated in {Math.floor(portraitTotalTime / 60)}m {portraitTotalTime % 60}s
                      </p>
                    )}
                  </div>
                ) : portraitSpriteSheets.length > 0 ? (
                  <div className="max-w-md mx-auto">
                    <AnimatedPortrait
                      spriteSheets={portraitSpriteSheets}
                      patientName={`${state.currentPatient?.firstName || ''} ${state.currentPatient?.lastName || ''}`.trim()}
                    />
                    {portraitTotalTime > 0 && (
                      <p className="text-center text-[10px] font-mono text-slate-400 mt-2">
                        Generated in {Math.floor(portraitTotalTime / 60)}m {portraitTotalTime % 60}s — {portraitSpriteSheets.length} frames
                      </p>
                    )}
                    {/* Debug: Raw Batch Images */}
                    {hasDebugBatches && portraitId && (
                      <div className="mt-6 border-t border-slate-100 pt-4">
                        <button
                          onClick={() => setShowPortraitDebug(!showPortraitDebug)}
                          className="text-[10px] font-bold uppercase tracking-widest text-slate-400 hover:text-blue-600 transition-colors"
                        >
                          {showPortraitDebug ? 'Hide' : 'Show'} Debug: Raw AI Batches
                        </button>
                        {showPortraitDebug && (
                          <div className="mt-4 space-y-6">
                            <div className="flex gap-2 flex-wrap">
                              {[1,2,3,4,5,6,7].map(b => (
                                <button
                                  key={b}
                                  onClick={() => loadDebugBatch(b)}
                                  disabled={loadingDebugBatch === b}
                                  className={`px-3 py-2 rounded-lg text-xs font-bold transition-all ${
                                    debugBatchImages[b]
                                      ? 'bg-blue-100 text-blue-700 ring-1 ring-blue-300'
                                      : loadingDebugBatch === b
                                        ? 'bg-slate-200 text-slate-400 animate-pulse'
                                        : 'bg-slate-100 text-slate-500 hover:bg-blue-50 hover:text-blue-600'
                                  }`}
                                >
                                  {loadingDebugBatch === b ? '...' : `Batch ${b}`}
                                </button>
                              ))}
                              <button
                                onClick={() => { [1,2,3,4,5,6,7].forEach(b => loadDebugBatch(b)); }}
                                className="px-3 py-2 rounded-lg text-xs font-bold bg-blue-600 text-white hover:bg-blue-700 transition-all"
                              >
                                Load All
                              </button>
                            </div>
                            {Object.entries(debugBatchImages)
                              .sort(([a], [b]) => Number(a) - Number(b))
                              .map(([batch, { images, info }]) => (
                              <div key={batch} className="space-y-2">
                                <h4 className="text-xs font-bold text-slate-600">
                                  Batch {batch} — {images.length} raw image{images.length !== 1 ? 's' : ''} from AI
                                  {info?.[0] && <span className="font-normal text-slate-400 ml-2">({info.map(i => `${i.width}x${i.height}`).join(', ')})</span>}
                                </h4>
                                <div className="flex gap-3 flex-wrap">
                                  {images.map((img, i) => (
                                    <div key={i} className="relative group">
                                      <img
                                        src={`data:image/png;base64,${img}`}
                                        className="max-w-[300px] max-h-[300px] object-contain border-2 border-slate-200 rounded-lg shadow-sm group-hover:border-blue-400 transition-colors"
                                        alt={`Batch ${batch} raw image ${i + 1}`}
                                      />
                                      <div className="absolute bottom-1 right-1 bg-black/60 text-white text-[9px] px-1.5 py-0.5 rounded font-mono">
                                        {info?.[i] ? `${info[i].width}x${info[i].height}` : `#${i + 1}`}
                                      </div>
                                    </div>
                                  ))}
                                </div>
                              </div>
                            ))}
                          </div>
                        )}
                      </div>
                    )}
                  </div>
                ) : isGeneratingPortrait ? (
                  <div className="flex flex-col items-center gap-4 py-12">
                    <div className="animate-spin rounded-full h-12 w-12 border-b-4 border-blue-600" />
                    <p className="text-sm font-semibold text-slate-600">{portraitStatus || 'Generating...'}</p>
                    {portraitElapsed > 0 && (
                      <p className="text-xs font-mono text-slate-400">
                        Total: {Math.floor(portraitElapsed / 60)}:{String(portraitElapsed % 60).padStart(2, '0')}
                        {portraitMode === 'animated' && portraitCurrentBatchElapsed != null && (
                          <span className="ml-2 text-blue-500">
                            (current batch: {Math.floor(portraitCurrentBatchElapsed / 60)}:{String(Math.floor(portraitCurrentBatchElapsed % 60)).padStart(2, '0')})
                          </span>
                        )}
                      </p>
                    )}
                    {portraitLastWarning && (
                      <p className="text-[10px] text-amber-500 font-mono">{portraitLastWarning}</p>
                    )}
                    {/* Per-batch timing bars — only for animated portrait mode */}
                    {portraitMode === 'animated' && Object.keys(portraitBatchTimings).length > 0 && (
                      <div className="w-full max-w-xs mt-2">
                        <div className="flex gap-1 items-end h-8">
                          {[1,2,3,4,5,6,7].map(b => {
                            const dur = portraitBatchTimings[String(b)];
                            const maxDur = Math.max(...Object.values(portraitBatchTimings).filter(Boolean) as number[], 1);
                            const h = dur != null ? Math.max((dur / maxDur) * 100, 10) : 0;
                            const currentBatch = parseInt((portraitStatus.match(/(\d+)\/7/) || [])[1] || '0');
                            const isActive = b === currentBatch && dur == null;
                            return (
                              <div key={b} className="flex-1 flex flex-col items-center">
                                {dur != null ? (
                                  <div className="w-full bg-blue-400 rounded-t" style={{ height: `${h}%` }} title={`Batch ${b}: ${dur}s`} />
                                ) : isActive ? (
                                  <div className="w-full bg-blue-200 animate-pulse rounded-t" style={{ height: '50%' }} />
                                ) : (
                                  <div className="w-full bg-slate-100 rounded-t" style={{ height: '10%' }} />
                                )}
                                <span className="text-[8px] text-slate-400 mt-0.5">{b}</span>
                              </div>
                            );
                          })}
                        </div>
                        <div className="flex justify-between mt-1">
                          <span className="text-[8px] text-slate-400">Batch timing (seconds)</span>
                          <span className="text-[8px] text-slate-400">
                            {Object.entries(portraitBatchTimings).filter(([,v]) => v != null).map(([k,v]) => `B${k}:${v}s`).join(' ')}
                          </span>
                        </div>
                      </div>
                    )}
                    <p className="text-[10px] text-slate-400">
                      {portraitMode === 'veo3'
                        ? 'Generating a personalized Veo 3 video portrait'
                        : 'Vita is creating your Living Portrait with natural expressions'}
                    </p>
                  </div>
                ) : portraitStatus ? (
                  <div className="text-center py-8">
                    <p className="text-sm text-red-500">{portraitStatus}</p>
                    <button
                      onClick={() => { portraitKeyRef.current = ''; setPortraitStatus(''); setVeoVideoUrl(null); setVeoVideoGcsUri(null); setPortraitRetryTrigger(prev => prev + 1); }}
                      className="mt-3 text-xs text-blue-600 hover:underline"
                    >
                      Retry
                    </button>
                  </div>
                ) : null}
              </div>
            )}

            {state.currentSimulation && (
              <div className="space-y-12 pb-24">
                 {/* View Toggle for Timeline */}
                 {Object.keys(state.currentSimulation.viewData).length > 1 && (
                   <div className="flex justify-center">
                     <div className="inline-flex items-center bg-white rounded-xl shadow-sm border border-slate-100 p-1">
                       {Object.keys(state.currentSimulation.viewData).sort((a, b) => a === 'front' ? -1 : b === 'front' ? 1 : 0).map(v => (
                         <button
                           key={v}
                           onClick={() => setActiveView(v as 'front' | 'back')}
                           className={`px-6 py-2 rounded-lg text-xs font-bold uppercase tracking-wider transition-all ${
                             activeView === v
                               ? 'bg-blue-700 text-white shadow-md'
                               : 'text-slate-400 hover:text-slate-700 hover:bg-slate-50'
                           }`}
                         >
                           {v === 'front' ? 'Frontal View' : v === 'back' ? 'Donor / Back' : v.replace('_', ' ')}
                         </button>
                       ))}
                     </div>
                   </div>
                 )}

                 <div className="neu-card-white p-12">
                   {state.currentSimulation.viewData[activeView]?.timeline.length > 0 && (
                     <div className="flex justify-end mb-6">
                       <button
                         onClick={handleRegenerateTimeline}
                         disabled={isRegeneratingTimeline}
                         className="flex items-center gap-2 px-5 py-2.5 rounded-xl text-xs font-bold uppercase tracking-wider transition-all bg-orange-50 text-orange-600 border border-orange-200 hover:bg-orange-100 hover:border-orange-300 disabled:opacity-50 disabled:cursor-not-allowed"
                       >
                         <RefreshCcw size={14} className={isRegeneratingTimeline ? 'animate-spin' : ''} />
                         {isRegeneratingTimeline ? 'Regenerating...' : 'Regenerate Timeline'}
                       </button>
                     </div>
                   )}
                   <ErrorBoundary fallbackTitle="Timeline error">
                     {state.currentSimulation.viewData[activeView]?.timeline.length ? (
                       <Timeline
                         key={activeView}
                         milestones={state.currentSimulation.viewData[activeView].timeline}
                         selectedId={currentTimelineId}
                         onSelect={setCurrentTimelineId}
                         ttsBackendUrl={backendUrl}
                         gender={state.currentPatient?.gender === 'female' ? 'female' : 'male'}
                         cacheKey={state.currentPatient?.id || 'surgeon'}
                         procedure={selectedProcedure}
                         patientName={`${state.currentPatient?.firstName || ''} ${state.currentPatient?.lastName || ''}`.trim() || undefined}
                       />
                     ) : (
                       <div className="p-24 text-center text-slate-400 bg-slate-50 rounded-3xl uppercase font-bold text-xs tracking-widest">Simulation Required</div>
                     )}
                   </ErrorBoundary>
                 </div>
                 
                 {state.currentSimulation?.recoveryPhases && (
                   <ErrorBoundary fallbackTitle="Recovery timeline error">
                     <RecoveryTimeline phases={state.currentSimulation.recoveryPhases} procedure={selectedProcedure} />
                   </ErrorBoundary>
                 )}
              </div>
            )}
          </div>
        )}

        {view === 'journey_landing' && (
          <div className="max-w-7xl mx-auto px-6 py-16 animate-fade-in">
            <div className="flex flex-col items-center text-center space-y-8">
              <div className="w-32 h-32 neu-raised rounded-full flex items-center justify-center text-blue-600 mb-4">
                <div className="w-24 h-24 neu-pressed rounded-full flex items-center justify-center">
                  <Video size={40} className="text-blue-600" />
                </div>
              </div>
              <div className="space-y-4">
                <h1 className="text-5xl font-serif text-slate-900 leading-tight">
                  Journey <span className="gradient-text italic">Studio</span>
                </h1>
                <p className="text-lg text-slate-500 max-w-2xl mx-auto leading-relaxed">
                  Create personalized animated transformation journeys with interactive checkpoints and Vita — your caring recovery companion.
                </p>
              </div>
              <div className="flex items-center gap-6 pt-8">
                <button
                  onClick={() => setView('journey_build')}
                  className="px-10 py-5 neu-button-primary rounded-2xl font-bold text-white hover:scale-105 transition-all flex items-center gap-3"
                >
                  <PlayCircle size={20} /> Create New Journey
                </button>
                <button
                  onClick={() => setView('landing')}
                  className="px-10 py-5 neu-button text-slate-700 rounded-2xl font-bold flex items-center gap-3 border border-slate-200"
                >
                  <ArrowLeft size={20} /> Back to Clinical
                </button>
              </div>
            </div>

            {/* How it works */}
            <div className="mt-24 grid md:grid-cols-3 gap-10">
              {[
                { step: '1', title: 'Upload & Create Avatar', desc: 'Upload a selfie and our AI will generate a stylized animated avatar that represents you throughout the journey.' },
                { step: '2', title: 'Choose Your Procedure', desc: 'Select from 8 cosmetic procedures and set your transformation intensity — conservative, balanced, or enhanced.' },
                { step: '3', title: 'Watch & Interact', desc: 'Experience an 8-scene cinematic journey with interactive checkpoints where you draw, speak, and learn about your recovery.' },
              ].map((item, i) => (
                <div key={i} className="neu-card-white p-10 group hover:-translate-y-2 transition-transform duration-300">
                  <div className="w-14 h-14 bg-blue-100 rounded-2xl flex items-center justify-center text-blue-700 mb-8 font-bold text-xl group-hover:bg-blue-700 group-hover:text-white transition-colors">
                    {item.step}
                  </div>
                  <h3 className="text-xl font-bold text-slate-800 mb-4">{item.title}</h3>
                  <p className="text-slate-500 leading-relaxed text-sm">{item.desc}</p>
                </div>
              ))}
            </div>
          </div>
        )}

        {view === 'journey_build' && (
          <ErrorBoundary fallbackTitle="Journey builder encountered an error">
            <JourneyBuilder
              onComplete={(id) => {
                setCurrentJourneyId(id);
                setView('journey_player');
              }}
              onBack={() => setView('journey_landing')}
            />
          </ErrorBoundary>
        )}

        {view === 'journey_player' && currentJourneyId && (
          <ErrorBoundary fallbackTitle="Journey player encountered an error">
            <JourneyPlayer
              journeyId={currentJourneyId}
              onBack={() => setView('journey_landing')}
            />
          </ErrorBoundary>
        )}
      </main>
    </div>
  );
};

export default App;
