
import React, { useState, useRef, useEffect, useCallback } from "react";
import DrawingCanvas, { DrawingCanvasRef } from "./DrawingCanvas";
import AnimatedPortrait from "./AnimatedPortrait";
import { ArrowLeft, ChevronRight, Sparkles, Loader2 } from "lucide-react";
import { PROCEDURES, INTENSITY_LEVELS } from "../constants";

interface JourneyBuilderProps {
  onComplete: (journeyId: string) => void;
  onBack: () => void;
}

const JourneyBuilder: React.FC<JourneyBuilderProps> = ({ onComplete, onBack }) => {
  const fileInputRef = useRef<HTMLInputElement>(null);

  const [currentStep, setCurrentStep] = useState(1);
  const [selfiePreview, setSelfiePreview] = useState<string>("");
  const [selfieFile, setSelfieFile] = useState<File | null>(null);
  const [patientName, setPatientName] = useState("");
  const [generatedAvatar, setGeneratedAvatar] = useState("");
  const [isGeneratingAvatar, setIsGeneratingAvatar] = useState(false);

  const [selectedProcedure, setSelectedProcedure] = useState("");
  const [selectedIntensity, setSelectedIntensity] = useState("balanced");
  const [isGeneratingJourney, setIsGeneratingJourney] = useState(false);
  const [portraitId, setPortraitId] = useState<string | null>(null);
  const [spriteSheets, setSpriteSheets] = useState<string[]>([]);
  const [portraitStatus, setPortraitStatus] = useState<string>("");
  const [showDebugFrames, setShowDebugFrames] = useState(false);
  const [generationStartTime, setGenerationStartTime] = useState<number | null>(null);
  const [elapsedSeconds, setElapsedSeconds] = useState(0);
  const [totalGenerationTime, setTotalGenerationTime] = useState(0);
  const [batchTimings, setBatchTimings] = useState<Record<string, number>>({});
  const [currentBatchElapsed, setCurrentBatchElapsed] = useState<number | null>(null);
  const [lastWarning, setLastWarning] = useState<string | null>(null);

  // Vita Voice Companion State
  const [isVitaActive, setIsVitaActive] = useState(false);
  const isVitaActiveRef = useRef(false);
  const [vitaStatus, setVitaStatus] = useState("");
  const vitaWsRef = useRef<WebSocket | null>(null);
  const vitaAudioCtxRef = useRef<AudioContext | null>(null);
  const vitaProcessorRef = useRef<ScriptProcessorNode | null>(null);
  const vitaMicRef = useRef<MediaStream | null>(null);

  // @ts-ignore
  const backendUrl = import.meta.env?.VITE_MAIN_BACKEND_URL || "http://localhost:9000";
  // @ts-ignore
  const voiceUrl = import.meta.env?.VITE_VOICE_SERVICE_URL || "http://localhost:9002";

  const stopVita = useCallback(async () => {
    isVitaActiveRef.current = false;
    setIsVitaActive(false);
    setVitaStatus("");
    if (vitaProcessorRef.current) { try { vitaProcessorRef.current.disconnect(); } catch {} vitaProcessorRef.current = null; }
    if (vitaAudioCtxRef.current) { try { await vitaAudioCtxRef.current.close(); } catch {} vitaAudioCtxRef.current = null; }
    if (vitaMicRef.current) { vitaMicRef.current.getTracks().forEach(t => t.stop()); vitaMicRef.current = null; }
    if (vitaWsRef.current) {
      try { if (vitaWsRef.current.readyState === WebSocket.OPEN) vitaWsRef.current.send(JSON.stringify({ type: "stop" })); } catch {}
      try { vitaWsRef.current.close(); } catch {}
      vitaWsRef.current = null;
    }
  }, []);

  useEffect(() => { return () => { void stopVita(); }; }, [stopVita]);

  // Elapsed time ticker for portrait generation
  useEffect(() => {
    if (!generationStartTime) { setElapsedSeconds(0); return; }
    const tick = setInterval(() => {
      setElapsedSeconds(Math.floor((Date.now() - generationStartTime) / 1000));
    }, 1000);
    return () => clearInterval(tick);
  }, [generationStartTime]);

  const dispatchVitaBuildAction = useCallback((payload: unknown) => {
    const visit = (node: unknown): void => {
      if (!node || typeof node !== "object") return;
      if (Array.isArray(node)) { node.forEach(visit); return; }
      const obj = node as Record<string, unknown>;
      const name = obj.name as string | undefined;
      const args = (obj.args ?? obj.arguments ?? {}) as Record<string, unknown>;
      if (name) {
        switch (name) {
          case "trigger_avatar_generation": {
            const n = String(args.patient_name ?? args.patientName ?? patientName);
            if (n) setPatientName(n);
            setVitaStatus("Generating your avatar...");
            setTimeout(() => handleGenerateAvatar(), 100);
            break;
          }
          case "select_procedure": {
            const p = String(args.procedure ?? "");
            if (p) { setSelectedProcedure(p); setVitaStatus(`Selected: ${p.replace("_", " ")}`); }
            break;
          }
          case "select_intensity": {
            const i = String(args.intensity ?? "");
            if (i) { setSelectedIntensity(i); setVitaStatus(`Intensity: ${i}`); }
            break;
          }
          case "trigger_journey_generation": {
            const proc = String(args.procedure ?? selectedProcedure);
            const int = String(args.intensity ?? selectedIntensity);
            if (proc) setSelectedProcedure(proc);
            if (int) setSelectedIntensity(int);
            setVitaStatus("Generating your journey...");
            setTimeout(() => handleGenerateJourney(), 100);
            break;
          }
          case "provide_clinical_info": {
            const info = String(args.information ?? "");
            if (info) setVitaStatus(info.slice(0, 100));
            break;
          }
          default: break;
        }
      }
      for (const key of Object.keys(obj)) { if (key !== "name" && key !== "args") visit(obj[key]); }
    };
    visit(payload);
  }, [patientName, selectedProcedure, selectedIntensity]);

  const startVita = async () => {
    setVitaStatus("Connecting...");
    const sid = `build_${Date.now()}_${Math.random().toString(16).slice(2)}`;
    const wsProto = voiceUrl.startsWith("https") ? "wss" : "ws";
    const wsHost = voiceUrl.replace(/^https?:\/\//, "");
    const ws = new WebSocket(`${wsProto}://${wsHost}/ws/voice-agent/${sid}`);
    ws.binaryType = "arraybuffer";
    vitaWsRef.current = ws;

    let acked = false;
    let ackResolve: (() => void) | null = null;
    const ackPromise = new Promise<void>(r => { ackResolve = r; });

    ws.onmessage = (ev) => {
      try {
        const p = JSON.parse(String(ev.data ?? "{}"));
        if (p.type === "ack" && p.event === "start") { acked = true; ackResolve?.(); return; }
        dispatchVitaBuildAction(p);
      } catch {}
    };
    ws.onclose = () => { vitaWsRef.current = null; isVitaActiveRef.current = false; setIsVitaActive(false); setVitaStatus(""); };
    await new Promise<void>((res, rej) => { ws.onopen = () => res(); ws.onerror = () => rej(); });

    if (ws.readyState !== WebSocket.OPEN) return;
    ws.send(JSON.stringify({
      type: "start",
      context: "build_page",
      patientName: patientName,
      procedure: selectedProcedure,
      intensity: selectedIntensity,
    }));

    try { await Promise.race([ackPromise, new Promise<void>((_, rej) => setTimeout(rej, 3000))]); } catch { void stopVita(); return; }
    if (!acked) { void stopVita(); return; }

    const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
    vitaMicRef.current = stream;
    const AC = window.AudioContext || (window as any).webkitAudioContext;
    const ctx = new AC();
    vitaAudioCtxRef.current = ctx;
    const src = ctx.createMediaStreamSource(stream);
    const proc = ctx.createScriptProcessor(4096, 1, 1);
    vitaProcessorRef.current = proc;
    isVitaActiveRef.current = true;
    setIsVitaActive(true);
    setVitaStatus("Hi! I'm Vita. How can I help you build your journey?");

    proc.onaudioprocess = (e) => {
      const sock = vitaWsRef.current;
      if (!sock || sock.readyState !== WebSocket.OPEN || !isVitaActiveRef.current) return;
      const input = e.inputBuffer.getChannelData(0);
      const ratio = ctx.sampleRate / 16000;
      const downLen = Math.round(input.length / ratio);
      const down = new Float32Array(downLen);
      for (let i = 0; i < downLen; i++) { const s = Math.round(i * ratio); down[i] = input[s] ?? 0; }
      const pcm = new Int16Array(down.length);
      for (let i = 0; i < down.length; i++) { const s = Math.max(-1, Math.min(1, down[i])); pcm[i] = s < 0 ? s * 0x8000 : s * 0x7fff; }
      sock.send(pcm.buffer);
    };
    src.connect(proc);
    const silentGain = ctx.createGain();
    silentGain.gain.value = 0;
    proc.connect(silentGain);
    silentGain.connect(ctx.destination);
  };

  const handleFileSelect = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    setSelfieFile(file);
    const reader = new FileReader();
    reader.onload = (ev) => { setSelfiePreview(ev.target?.result as string); };
    reader.readAsDataURL(file);
  };

  const handleGenerateAvatar = async () => {
    if (!selfieFile || !patientName.trim()) return;
    setIsGeneratingAvatar(true);

    try {
      const formData = new FormData();
      formData.append("selfie_image", selfieFile);
      formData.append("patient_name", patientName);
      if (selectedProcedure) formData.append("procedure_type", selectedProcedure);

      const response = await fetch(`${backendUrl}/generate-avatar`, { method: "POST", body: formData });
      const data = await response.json();

      if (data.success && data.avatar_image_base64) {
        setGeneratedAvatar(`data:image/png;base64,${data.avatar_image_base64}`);
      } else {
        alert(data.error || "Avatar generation failed. Please try again.");
      }
    } catch (error) {
      console.error("Error generating avatar:", error);
      alert("Something went wrong. Please try again.");
    } finally {
      setIsGeneratingAvatar(false);
    }
  };

  const handleGenerateJourney = async () => {
    if (!selectedProcedure || !selfieFile) return;
    setIsGeneratingJourney(true);
    setGenerationStartTime(Date.now());
    setPortraitStatus("Starting animated portrait generation...");

    try {
      const formData = new FormData();
      formData.append("procedure", selectedProcedure);
      formData.append("patient_name", patientName);
      // Send the ORIGINAL selfie, not the cartoon avatar — Gemini will apply
      // the post-surgery modifications while preserving the real person's identity
      formData.append("avatar_image", selfieFile, "selfie.jpg");

      const response = await fetch(`${backendUrl}/generate-animated-portrait`, { method: "POST", body: formData });
      const data = await response.json();

      if (data.success && data.portrait_id) {
        setPortraitId(data.portrait_id);
        setPortraitStatus("Generating sprite sheets... This may take a minute.");
        // Start polling for completion
        pollPortraitStatus(data.portrait_id);
      } else {
        alert(data.error || "Portrait generation failed. Please try again.");
        setIsGeneratingJourney(false);
        setPortraitStatus("");
      }
    } catch (error) {
      console.error("Error generating portrait:", error);
      alert("Something went wrong. Please try again.");
      setIsGeneratingJourney(false);
      setPortraitStatus("");
    }
  };

  const pollPortraitStatus = async (id: string) => {
    const poll = async () => {
      try {
        const res = await fetch(`${backendUrl}/animated-portrait/${id}`);
        const data = await res.json();

        if (data.batch_timings) setBatchTimings(data.batch_timings);
        if (data.current_batch_elapsed != null) setCurrentBatchElapsed(data.current_batch_elapsed);
        else setCurrentBatchElapsed(null);
        setLastWarning(data.last_warning || null);

        if (data.status === "complete" && data.sprite_sheets) {
          setSpriteSheets(data.sprite_sheets);
          setPortraitStatus("");
          setIsGeneratingJourney(false);
          setTotalGenerationTime(data.total_duration || elapsedSeconds);
          setGenerationStartTime(null);
          setCurrentStep(3);
        } else if (data.status === "failed") {
          alert(data.error || "Portrait generation failed.");
          setPortraitStatus("");
          setIsGeneratingJourney(false);
          setGenerationStartTime(null);
        } else {
          // Still generating, poll again — show batch progress
          const batchInfo = data.batch_progress || "";
          setPortraitStatus(batchInfo ? `Generating batch ${batchInfo}...` : `Generating (${data.status})...`);
          setTimeout(poll, 3000);
        }
      } catch {
        setTimeout(poll, 5000);
      }
    };
    poll();
  };

  return (
    <div className="max-w-6xl mx-auto px-6 py-8 animate-fade-in">
      {/* Header with steps */}
      <div className="flex items-center justify-between mb-8">
        <button onClick={onBack} className="flex items-center gap-2 text-slate-500 hover:text-slate-800 font-bold text-sm uppercase tracking-wider">
          <ArrowLeft size={16} /> Back
        </button>
        <div className="flex items-center gap-3">
          {[1, 2, 3].map((step) => (
            <div key={step} className="flex items-center gap-2">
              <div className={`w-8 h-8 rounded-full flex items-center justify-center text-sm font-bold transition-all ${
                currentStep >= step
                  ? "bg-blue-600 text-white shadow-lg shadow-blue-500/30"
                  : "bg-slate-200 text-slate-400"
              }`}>
                {step}
              </div>
              <span className={`text-sm font-medium ${currentStep >= step ? "text-slate-700" : "text-slate-400"}`}>
                {step === 1 ? "Create Avatar" : step === 2 ? "Configure" : "Animated Portrait"}
              </span>
              {step < 3 && <div className="w-8 h-0.5 bg-slate-200 mx-1" />}
            </div>
          ))}
        </div>
      </div>

      {currentStep === 3 ? (
        /* Step 3: Animated Portrait Result */
        <div className="max-w-3xl mx-auto space-y-8">
          <div className="text-center">
            <h2 className="text-3xl font-serif text-slate-900">Your Living Portrait</h2>
            <p className="text-slate-500 mt-2">
              AI-generated animated portrait of {patientName || "the patient"} — {PROCEDURES.find(p => p.id === selectedProcedure)?.label || "procedure"} result
            </p>
          </div>

          <div className="neu-card-white p-8">
            <AnimatedPortrait
              spriteSheets={spriteSheets}
              patientName={patientName}
            />
          </div>

          <div className="flex gap-4 pt-4">
            <button
              onClick={() => setCurrentStep(2)}
              className="px-6 py-4 neu-button text-slate-600 font-semibold text-sm flex items-center gap-2"
            >
              <ArrowLeft size={16} /> Back
            </button>
            <button
              onClick={() => {
                setSpriteSheets([]);
                setPortraitId(null);
                setCurrentStep(2);
              }}
              className="flex-1 py-4 rounded-xl font-bold text-sm neu-button-primary hover:scale-[1.01] transition-all"
            >
              Regenerate Portrait
            </button>
          </div>

          {/* Debug: Show all frames grouped by batch */}
          <div className="pt-4 border-t border-slate-200">
            <button
              onClick={() => setShowDebugFrames(!showDebugFrames)}
              className="text-xs font-mono text-slate-400 hover:text-slate-600 transition-colors"
            >
              {showDebugFrames ? "Hide" : "Show"} Debug Frames ({spriteSheets.length} frames{totalGenerationTime > 0 ? ` — generated in ${Math.floor(totalGenerationTime / 60)}m ${totalGenerationTime % 60}s` : ""})
            </button>

            {showDebugFrames && spriteSheets.length > 0 && (
              <div className="mt-4 space-y-6">
                {[0, 1, 2, 3, 4, 5, 6].map((batchIdx) => {
                  const batchFrames = spriteSheets.slice(batchIdx * 8, (batchIdx + 1) * 8);
                  if (batchFrames.length === 0) return null;
                  const batchLabels = [
                    "Batch 1: Slightly open, comfortable eyes (BASELINE)",
                    "Batch 2: Slightly open, attentive eyes",
                    "Batch 3: Closed, soft relaxed eyes",
                    "Batch 4: Slightly open, resting eyes",
                    "Batch 5: Closed, gently attentive eyes",
                    "Batch 6: Slightly open, soft eyes",
                    "Batch 7: Micro-smile, warm eyes",
                  ];
                  return (
                    <div key={batchIdx}>
                      <p className="text-[10px] font-bold text-slate-500 uppercase tracking-wider mb-2">
                        {batchLabels[batchIdx] || `Batch ${batchIdx + 1}`} — {batchFrames.length} frames
                      </p>
                      <div className="grid grid-cols-4 gap-2">
                        {batchFrames.map((frame, fIdx) => (
                          <div key={fIdx} className="relative rounded-lg overflow-hidden border border-slate-200">
                            <img
                              src={`data:image/png;base64,${frame}`}
                              alt={`B${batchIdx + 1} F${fIdx + 1}`}
                              className="w-full h-auto"
                            />
                            <span className="absolute bottom-1 left-1 bg-black/60 text-white text-[8px] font-mono px-1 rounded">
                              {batchIdx * 8 + fIdx + 1}
                            </span>
                          </div>
                        ))}
                      </div>
                    </div>
                  );
                })}
              </div>
            )}
          </div>
        </div>
      ) : currentStep === 1 ? (
        /* Step 1: Upload Selfie & Generate Avatar */
        <div className="grid grid-cols-2 gap-8">
          {/* Left: Selfie Upload */}
          <div className="space-y-4">
            <h2 className="text-2xl font-serif text-slate-900">Upload Your Selfie</h2>
            <p className="text-sm text-slate-500">
              Upload a clear, front-facing photo. We'll create a stylized animated avatar.
            </p>

            <div
              onClick={() => fileInputRef.current?.click()}
              className="relative w-full aspect-[3/4] neu-card-white overflow-hidden cursor-pointer border-2 border-dashed border-slate-300 hover:border-blue-400 transition-colors"
            >
              {selfiePreview ? (
                <img src={selfiePreview} alt="Selfie preview" className="w-full h-full object-cover" />
              ) : (
                <div className="absolute inset-0 flex flex-col items-center justify-center text-slate-400">
                  <svg width="48" height="48" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.5">
                    <rect x="3" y="3" width="18" height="18" rx="2" />
                    <circle cx="8.5" cy="8.5" r="1.5" />
                    <path d="M21 15l-5-5L5 21" />
                  </svg>
                  <p className="mt-3 text-sm font-medium">Click to upload a selfie</p>
                  <p className="text-xs text-slate-300 mt-1">or drag and drop</p>
                </div>
              )}
              <input
                ref={fileInputRef}
                type="file"
                accept="image/*"
                capture="user"
                onChange={handleFileSelect}
                className="hidden"
              />
            </div>

            <div>
              <label className="block text-sm font-medium text-slate-700 mb-1">Your Name</label>
              <input
                type="text"
                value={patientName}
                onChange={(e) => setPatientName(e.target.value)}
                placeholder="Enter your name"
                maxLength={30}
                className="w-full px-4 py-3 border border-slate-200 rounded-xl text-sm focus:outline-none focus:border-blue-500 focus:ring-2 focus:ring-blue-300"
              />
            </div>

            <button
              onClick={handleGenerateAvatar}
              disabled={!selfieFile || !patientName.trim() || isGeneratingAvatar}
              className={`w-full py-4 rounded-xl font-bold text-sm transition-all ${
                selfieFile && patientName.trim() && !isGeneratingAvatar
                  ? "neu-button-primary hover:scale-[1.02]"
                  : "bg-slate-200 text-slate-400 cursor-not-allowed"
              }`}
            >
              {isGeneratingAvatar ? "Generating Avatar..." : "Generate My Avatar"}
            </button>
          </div>

          {/* Right: Generated Avatar */}
          <div className="space-y-4">
            <h2 className="text-2xl font-serif text-slate-900">Your Animated Avatar</h2>
            <p className="text-sm text-slate-500">
              This avatar will represent you throughout your transformation journey video.
            </p>

            <div className="w-full aspect-[3/4] neu-card-white overflow-hidden flex items-center justify-center bg-gradient-to-br from-slate-800 to-slate-900">
              {isGeneratingAvatar ? (
                <div className="text-center">
                  <div className="animate-spin rounded-full h-16 w-16 border-b-4 border-white mx-auto mb-4" />
                  <p className="text-white text-sm">Creating your avatar...</p>
                  <p className="text-slate-400 text-xs mt-1">This may take a moment</p>
                </div>
              ) : generatedAvatar ? (
                <img src={generatedAvatar} alt={`Avatar: ${patientName}`} className="w-full h-full object-contain" />
              ) : (
                <div className="text-center px-8">
                  <div className="text-5xl mb-4">🎨</div>
                  <p className="text-slate-400 text-sm">
                    Upload a selfie and click "Generate My Avatar" to see the magic!
                  </p>
                </div>
              )}
            </div>

            {generatedAvatar && (
              <button
                onClick={() => setCurrentStep(2)}
                className="w-full py-4 neu-button-primary font-bold text-sm flex items-center justify-center gap-2"
              >
                Next: Configure Journey
                <ChevronRight size={16} />
              </button>
            )}
          </div>
        </div>
      ) : (
        /* Step 2: Procedure & Intensity Selection */
        <div className="max-w-3xl mx-auto space-y-8">
          <div className="text-center">
            <h2 className="text-3xl font-serif text-slate-900">Configure Your Journey</h2>
            <p className="text-slate-500 mt-2">Choose your procedure and transformation intensity</p>
          </div>

          {/* Procedure Selection */}
          <div>
            <label className="block text-sm font-bold text-slate-700 uppercase tracking-wider mb-4">
              Select Procedure
            </label>
            <div className="grid grid-cols-2 md:grid-cols-4 gap-3">
              {PROCEDURES.map((proc) => (
                <button
                  key={proc.id}
                  onClick={() => setSelectedProcedure(proc.id)}
                  className={`neu-card-white p-4 text-center transition-all border-2 ${
                    selectedProcedure === proc.id
                      ? "border-blue-500 bg-blue-50 shadow-lg"
                      : "border-transparent hover:bg-slate-50"
                  }`}
                >
                  <div className="text-3xl mb-2">{proc.icon}</div>
                  <div className="text-xs font-bold text-slate-800">{proc.label}</div>
                  <div className="text-[10px] text-slate-400 mt-0.5">{proc.description}</div>
                </button>
              ))}
            </div>
          </div>

          {/* Intensity Selection */}
          <div>
            <label className="block text-sm font-bold text-slate-700 uppercase tracking-wider mb-4">
              Transformation Intensity
            </label>
            <div className="grid grid-cols-3 gap-3">
              {INTENSITY_LEVELS.map((level) => (
                <button
                  key={level.id}
                  onClick={() => setSelectedIntensity(level.id)}
                  className={`neu-card-white p-5 text-left transition-all border-2 ${
                    selectedIntensity === level.id
                      ? "border-blue-500 shadow-lg"
                      : "border-transparent hover:bg-slate-50"
                  }`}
                >
                  <div className={`font-bold text-sm mb-1 ${selectedIntensity === level.id ? "text-blue-700" : "text-slate-700"}`}>
                    {level.label}
                  </div>
                  <div className="text-xs text-slate-400">{level.description}</div>
                </button>
              ))}
            </div>
          </div>

          {/* Action Buttons */}
          <div className="flex gap-4 pt-4">
            <button
              onClick={() => setCurrentStep(1)}
              className="px-6 py-4 neu-button text-slate-600 font-semibold text-sm flex items-center gap-2"
            >
              <ArrowLeft size={16} /> Back
            </button>
            <button
              onClick={handleGenerateJourney}
              disabled={!selectedProcedure || !selfieFile || isGeneratingJourney}
              className={`flex-1 py-4 rounded-xl font-bold text-sm transition-all ${
                selectedProcedure && selfieFile && !isGeneratingJourney
                  ? "neu-button-primary hover:scale-[1.01]"
                  : "bg-slate-200 text-slate-400 cursor-not-allowed"
              }`}
            >
              {isGeneratingJourney ? (
                <span className="flex items-center justify-center gap-2">
                  <Loader2 size={16} className="animate-spin" />
                  {portraitStatus || "Generating..."}
                  {elapsedSeconds > 0 && (
                    <span className="font-mono text-xs opacity-70">
                      ({Math.floor(elapsedSeconds / 60)}:{String(elapsedSeconds % 60).padStart(2, "0")})
                    </span>
                  )}
                </span>
              ) : "Generate Animated Portrait"}
            </button>

            {/* Batch timing details during generation */}
            {isGeneratingJourney && (
              <div className="mt-3 space-y-2">
                {currentBatchElapsed != null && (
                  <p className="text-[10px] font-mono text-center text-blue-500">
                    Current batch: {Math.floor(currentBatchElapsed / 60)}:{String(Math.floor(currentBatchElapsed % 60)).padStart(2, "0")}
                  </p>
                )}
                {lastWarning && (
                  <p className="text-[10px] font-mono text-center text-amber-500">{lastWarning}</p>
                )}
                {Object.keys(batchTimings).length > 0 && (
                  <div className="flex gap-1 items-end h-8 max-w-xs mx-auto">
                    {[1,2,3,4,5,6,7].map(b => {
                      const dur = batchTimings[String(b)];
                      const maxDur = Math.max(...Object.values(batchTimings).filter(Boolean) as number[], 1);
                      const h = dur != null ? Math.max((dur / maxDur) * 100, 10) : 0;
                      const currentBatch = parseInt((portraitStatus.match(/(\d+)\/7/) || [])[1] || "0");
                      const isActive = b === currentBatch && dur == null;
                      return (
                        <div key={b} className="flex-1 flex flex-col items-center">
                          {dur != null ? (
                            <div className="w-full bg-blue-400 rounded-t" style={{ height: `${h}%` }} title={`Batch ${b}: ${dur}s`} />
                          ) : isActive ? (
                            <div className="w-full bg-blue-200 animate-pulse rounded-t" style={{ height: "50%" }} />
                          ) : (
                            <div className="w-full bg-slate-100 rounded-t" style={{ height: "10%" }} />
                          )}
                          <span className="text-[8px] text-slate-400 mt-0.5">{b}</span>
                        </div>
                      );
                    })}
                  </div>
                )}
                {Object.keys(batchTimings).length > 0 && (
                  <p className="text-[8px] font-mono text-center text-slate-400">
                    {Object.entries(batchTimings).filter(([,v]) => v != null).map(([k,v]) => `B${k}:${v}s`).join("  ")}
                  </p>
                )}
              </div>
            )}
          </div>
        </div>
      )}

      {/* Persistent Vita Companion Button */}
      <div className="fixed bottom-6 right-6 z-50 flex flex-col items-end gap-2">
        {vitaStatus && (
          <div className="glass rounded-xl px-4 py-2 shadow-lg text-sm text-slate-700 font-medium max-w-xs">
            {vitaStatus}
          </div>
        )}
        <button
          onClick={async () => {
            if (isVitaActive) { await stopVita(); }
            else { try { await startVita(); } catch { setVitaStatus("Vita is unavailable"); setTimeout(() => setVitaStatus(""), 3000); } }
          }}
          className={`group relative flex items-center justify-center w-16 h-16 rounded-full shadow-2xl transition-all hover:scale-110 active:scale-95 ${
            isVitaActive
              ? "bg-gradient-to-br from-blue-500 to-purple-600 ring-4 ring-blue-300/50"
              : "bg-gradient-to-br from-slate-800 to-slate-900 hover:from-blue-600 hover:to-purple-600"
          }`}
        >
          {isVitaActive && <div className="absolute inset-0 rounded-full bg-blue-400/30 animate-ping" />}
          <svg width="28" height="28" viewBox="0 0 24 24" fill="white" className="relative z-10">
            <path d="M12 14c1.66 0 3-1.34 3-3V5c0-1.66-1.34-3-3-3S9 3.34 9 5v6c0 1.66 1.34 3 3 3z" opacity={isVitaActive ? 1 : 0.7} />
            <path d="M17 11c0 2.76-2.24 5-5 5s-5-2.24-5-5H5c0 3.53 2.61 6.43 6 6.92V21h2v-3.08c3.39-.49 6-3.39 6-6.92h-2z" opacity={isVitaActive ? 1 : 0.7} />
          </svg>
          <span className="absolute -top-8 bg-slate-900 text-white text-xs font-semibold px-3 py-1 rounded-lg opacity-0 group-hover:opacity-100 transition-opacity whitespace-nowrap">
            {isVitaActive ? "Vita is listening" : "Talk to Vita"}
          </span>
        </button>
      </div>
    </div>
  );
};

export default JourneyBuilder;
