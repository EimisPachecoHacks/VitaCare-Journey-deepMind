
import { useState, useCallback } from 'react';
import {
  PatientData,
  PatientImage,
  SimulationResult,
  ProcedureType,
  IntensityLevel,
  SimulationViewData,
  JourneyMilestone,
  AppState,
} from '../types';
import { getTimelineStages, RECOVERY_PHASES_MAP, DEFAULT_RECOVERY } from '../constants';
import { analyzePatientPhoto, searchProcedureBenchmarks, generateSimulation, generateSimulationGrid } from '../services/gemini';
import { fetchCaseByPatientId } from '../services/supabase';

export function useSimulation() {
  const [state, setState] = useState<AppState>({
    currentPatient: {
      id: `P-${Date.now().toString(36).toUpperCase()}`,
      images: [],
    },
    currentSimulation: null,
    isAnalyzing: false,
    isGenerating: false,
    error: null,
    loadingStep: 0,
  });

  const [isSearchingWeb, setIsSearchingWeb] = useState(false);
  const [isRegeneratingTimeline, setIsRegeneratingTimeline] = useState(false);

  const [loadingSteps, setLoadingSteps] = useState([
    { label: 'Loading patient photos', completed: false },
    { label: 'Searching web for clinical benchmarks', completed: false },
    { label: 'Analyzing with web-verified data', completed: false },
    { label: 'Generating clinical report', completed: false },
  ]);

  const resetLoadingSteps = useCallback(() => {
    setLoadingSteps([
      { label: 'Loading patient photos', completed: false },
      { label: 'Searching web for clinical benchmarks', completed: false },
      { label: 'Analyzing with web-verified data', completed: false },
      { label: 'Generating clinical report', completed: false },
    ]);
  }, []);

  const handlePatientUpload = useCallback((image: PatientImage) => {
    setState(prev => {
      const existingImages = prev.currentPatient?.images.filter(img => img.view !== image.view) || [];
      return {
        ...prev,
        currentPatient: {
          ...prev.currentPatient!,
          images: [...existingImages, image],
        },
      };
    });
  }, []);

  const updatePatient = useCallback((patient: PatientData) => {
    setState(prev => ({ ...prev, currentPatient: patient }));
  }, []);

  const clearError = useCallback(() => {
    setState(prev => ({ ...prev, error: null }));
  }, []);

  const startAnalysis = useCallback(
    async (selectedProcedure: ProcedureType, selectedIntensity: IntensityLevel) => {
      const images = state.currentPatient?.images.map(img => img.data);
      if (!images || images.length === 0) return;

      resetLoadingSteps();
      setState(prev => ({ ...prev, isAnalyzing: true, loadingStep: 10, error: null }));

      const updateStep = (idx: number, progress: number) => {
        setLoadingSteps(prev => prev.map((s, i) => (i === idx ? { ...s, completed: true } : s)));
        setState(prev => ({ ...prev, loadingStep: progress }));
      };

      setTimeout(() => updateStep(0, 30), 800);
      setTimeout(() => updateStep(1, 60), 2500);

      try {
        // Step 1: Web-Grounded Research FIRST — get real clinical benchmarks
        setIsSearchingWeb(true);
        console.log('[VitaCare] Step 1/2: Running web-grounded research...');
        const webData = await searchProcedureBenchmarks(selectedProcedure);
        console.log('[VitaCare] Step 1/2: Web research complete', webData.benchmarks ? '(benchmarks found)' : '(no benchmarks)');

        updateStep(1, 50);

        // Step 2: Clinical Analysis informed by web benchmarks
        console.log('[VitaCare] Step 2/2: Running clinical analysis with web context...');
        const analysis = await analyzePatientPhoto(images, selectedProcedure, webData.benchmarks);
        console.log('[VitaCare] Step 2/2: Clinical analysis complete');

        // Attach web research data to analysis
        if (webData.summary) {
          analysis.searchEnrichedSummary = webData.summary;
          analysis.searchSources = webData.sources;
        }

        setIsSearchingWeb(false);

        const randomPin = `VC-${Date.now().toString(36).toUpperCase()}-${Math.floor(Math.random() * 1000).toString().padStart(3, '0')}`;

        const initialViewData: Record<string, SimulationViewData> = {};
        state.currentPatient?.images.forEach(img => {
          initialViewData[img.view] = {
            view: img.view as any,
            beforeImage: img.data,
            afterImage: img.data,
            timeline: [],
          };
        });

        updateStep(2, 90);
        setTimeout(() => {
          updateStep(3, 100);
          setTimeout(() => setState(prev => ({ ...prev, isAnalyzing: false })), 500);
        }, 1000);

        // Show everything together — analysis + web research in one update
        setState(prev => ({
          ...prev,
          currentSimulation: {
            intensity: selectedIntensity,
            procedure: selectedProcedure,
            viewData: initialViewData,
            analysis,
            patientAccessPin: randomPin,
            recoveryPhases: RECOVERY_PHASES_MAP[selectedProcedure] || DEFAULT_RECOVERY,
          },
        }));
      } catch (error) {
        console.error('[VitaCare] Analysis failed:', error);
        setIsSearchingWeb(false);
        setState(prev => ({
          ...prev,
          isAnalyzing: false,
          error: 'Analysis failed. Please check your API key and try again.',
        }));
      }
    },
    [state.currentPatient, resetLoadingSteps]
  );

  const runSimulation = useCallback(
    async (selectedProcedure: ProcedureType, selectedIntensity: IntensityLevel) => {
      if (!state.currentSimulation || !state.currentPatient?.images.length) return;

      setState(prev => ({ ...prev, isGenerating: true, error: null }));

      try {
        // Process front view first, then back (if present)
        const frontImage = state.currentPatient.images.find(img => img.view === 'front');
        const backImage = state.currentPatient.images.find(img => img.view === 'back');
        const viewsToProcess = [frontImage, backImage].filter(Boolean) as PatientImage[];

        const stages = getTimelineStages(selectedProcedure);
        const lastStage = stages[stages.length - 1];
        console.log(`%c═══════════════════════════════════════════════════════`, 'color: #0066ff; font-size: 14px;');
        console.log(`%c[VitaCare] 🚀 SIMULATION START — ${selectedProcedure.toUpperCase()} (${selectedIntensity}) — ${viewsToProcess.length} view(s)`, 'color: #0066ff; font-size: 18px; font-weight: bold;');
        console.log(`%c  Order: 1) Front Final → 2) Back Final → 3) Timeline Grids → 4) Portrait (auto)`, 'color: #0066ff; font-size: 12px;');
        console.log(`%c═══════════════════════════════════════════════════════`, 'color: #0066ff; font-size: 14px;');

        // Helper: incrementally update state so UI reflects progress immediately
        const pushViewData = (viewName: string, data: Partial<SimulationViewData>) => {
          setState(prev => {
            if (!prev.currentSimulation) return prev;
            const existing = prev.currentSimulation.viewData[viewName] || { view: viewName, beforeImage: '', afterImage: '', timeline: [] };
            return {
              ...prev,
              currentSimulation: {
                ...prev.currentSimulation,
                viewData: {
                  ...prev.currentSimulation.viewData,
                  [viewName]: { ...existing, ...data } as SimulationViewData,
                },
              },
            };
          });
        };

        // ── Step 1: Front final result ──
        if (frontImage) {
          console.log(`%c[VitaCare] ▶ STEP 1/4 — FRONT FINAL RESULT`, 'color: #0066ff; font-size: 16px; font-weight: bold; background: #e6f0ff; padding: 4px 8px; border-radius: 4px;');
          const frontResult = await generateSimulation(
            frontImage.data, selectedProcedure, selectedIntensity, lastStage.legend, 'front'
          );
          pushViewData('front', { view: 'front', beforeImage: frontImage.data, afterImage: frontResult });
        }

        // ── Step 2: Back final result (if applicable) ──
        if (backImage) {
          console.log(`%c[VitaCare] ▶ STEP 2/4 — BACK FINAL RESULT`, 'color: #9933cc; font-size: 16px; font-weight: bold; background: #f3e6ff; padding: 4px 8px; border-radius: 4px;');
          const backResult = await generateSimulation(
            backImage.data, selectedProcedure, selectedIntensity, lastStage.legend, 'back'
          );
          pushViewData('back', { view: 'back', beforeImage: backImage.data, afterImage: backResult });
        } else {
          console.log(`%c[VitaCare] ⏭ STEP 2/4 — BACK FINAL RESULT (skipped, no back photo)`, 'color: #999; font-size: 14px;');
        }

        // ── Step 3: Timeline grids (front first, then back) ──
        for (const img of viewsToProcess) {
          const viewName = img.view;
          console.log(`%c[VitaCare] ▶ STEP 3/4 — TIMELINE GRID (${viewName.toUpperCase()})`, 'color: #ff6600; font-size: 16px; font-weight: bold; background: #fff3e6; padding: 4px 8px; border-radius: 4px;');

          let stageImages: string[] = [];
          try {
            stageImages = await generateSimulationGrid(
              img.data, selectedProcedure, selectedIntensity, stages, viewName
            );
          } catch (e: any) {
            console.error(`%c[VitaCare] ❌ TIMELINE GRID FAILED (${viewName.toUpperCase()})`, 'color: #cc0000; font-size: 14px; font-weight: bold;', e.message || e);
            throw e;
          }

          const milestones: JourneyMilestone[] = stages.map((stage, i) => ({
            id: stage.id,
            label: stage.label,
            timeframe: stage.timeframe,
            image: i === 0 ? img.data : (stageImages[i - 1] || img.data),
            description: `Visual progression: ${stage.label} — ${stage.legend}.`,
            clinicalNotes: `Anatomical maturation stage ${i + 1}/${stages.length} reached.`,
            legend: stage.legend,
          }));

          pushViewData(viewName, { timeline: milestones });
        }

        // ── Step 4: Portrait will auto-trigger via useEffect when afterImage is available ──
        console.log(`%c[VitaCare] ▶ STEP 4/4 — PORTRAIT (will auto-trigger from afterImage)`, 'color: #cc3399; font-size: 16px; font-weight: bold; background: #ffe6f3; padding: 4px 8px; border-radius: 4px;');

        // Finalize
        setState(prev => ({
          ...prev,
          currentSimulation: {
            ...prev.currentSimulation!,
            recoveryPhases: RECOVERY_PHASES_MAP[selectedProcedure] || DEFAULT_RECOVERY,
            intensity: selectedIntensity,
            procedure: selectedProcedure,
          },
          isGenerating: false,
        }));

        console.log(`%c[VitaCare] ✅ SIMULATION COMPLETE — ${viewsToProcess.length} view(s) processed`, 'color: #00cc44; font-size: 18px; font-weight: bold;');
        console.log(`%c═══════════════════════════════════════════════════════`, 'color: #00cc44; font-size: 14px;');

      } catch (err: any) {
        console.error('[VitaCare] Simulation failed:', err.message || err, err.stack || '');
        setState(prev => ({
          ...prev,
          error: 'Simulation failed. Please verify your API key and try again.',
          isGenerating: false,
        }));
      }
    },
    [state.currentSimulation, state.currentPatient]
  );

  const regenerateTimeline = useCallback(
    async (selectedProcedure: ProcedureType, selectedIntensity: IntensityLevel) => {
      if (!state.currentSimulation || !state.currentPatient?.images.length) return;

      setIsRegeneratingTimeline(true);
      setState(prev => ({ ...prev, error: null }));

      try {
        const frontImage = state.currentPatient.images.find(img => img.view === 'front');
        const backImage = state.currentPatient.images.find(img => img.view === 'back');
        const viewsToProcess = [frontImage, backImage].filter(Boolean) as PatientImage[];
        const stages = getTimelineStages(selectedProcedure);

        const pushViewData = (viewName: string, data: Partial<SimulationViewData>) => {
          setState(prev => {
            if (!prev.currentSimulation) return prev;
            const existing = prev.currentSimulation.viewData[viewName] || { view: viewName, beforeImage: '', afterImage: '', timeline: [] };
            return {
              ...prev,
              currentSimulation: {
                ...prev.currentSimulation,
                viewData: {
                  ...prev.currentSimulation.viewData,
                  [viewName]: { ...existing, ...data } as SimulationViewData,
                },
              },
            };
          });
        };

        for (const img of viewsToProcess) {
          const viewName = img.view;
          console.log(`[VitaCare] Regenerating timeline grid (${viewName.toUpperCase()})...`);

          const stageImages = await generateSimulationGrid(
            img.data, selectedProcedure, selectedIntensity, stages, viewName
          );

          const milestones: JourneyMilestone[] = stages.map((stage, i) => ({
            id: stage.id,
            label: stage.label,
            timeframe: stage.timeframe,
            image: i === 0 ? img.data : (stageImages[i - 1] || img.data),
            description: `Visual progression: ${stage.label} — ${stage.legend}.`,
            clinicalNotes: `Anatomical maturation stage ${i + 1}/${stages.length} reached.`,
            legend: stage.legend,
          }));

          pushViewData(viewName, { timeline: milestones });
        }
      } catch (err: any) {
        console.error('[VitaCare] Timeline regeneration failed:', err.message || err);
        setState(prev => ({
          ...prev,
          error: 'Timeline regeneration failed. Please try again.',
        }));
      } finally {
        setIsRegeneratingTimeline(false);
      }
    },
    [state.currentSimulation, state.currentPatient]
  );

  const loadExistingCase = useCallback(
    async (patientId: string, procedureType: string): Promise<boolean> => {
      try {
        const existing = await fetchCaseByPatientId(patientId, procedureType);
        if (!existing) return false;

        // Merge portrait_data.frameUrls into simulation if not already present
        const sim = { ...existing.simulation };
        if (!sim.portraitFrameUrls?.length && existing.portraitData?.frameUrls?.length) {
          sim.portraitFrameUrls = existing.portraitData.frameUrls;
        }

        setState(prev => ({
          ...prev,
          currentPatient: existing.patient,
          currentSimulation: sim,
        }));
        return true;
      } catch (err) {
        console.warn('[VitaCare] Auto-load failed:', err);
        return false;
      }
    },
    []
  );

  return {
    state,
    setState,
    loadingSteps,
    isSearchingWeb,
    handlePatientUpload,
    updatePatient,
    startAnalysis,
    runSimulation,
    clearError,
    loadExistingCase,
    regenerateTimeline,
    isRegeneratingTimeline,
  };
}
