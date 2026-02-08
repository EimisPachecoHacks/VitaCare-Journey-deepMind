
import React, { useState, useEffect, useRef } from 'react';
import { SimulationResult, PatientData } from '../types';
import { ArrowLeft, Search, Lock, ShieldCheck, Download, History, User, Stethoscope, Mic, MicOff, Bot, Loader2, Eye, Heart, AlertCircle, Volume2 } from 'lucide-react';
import Timeline, { TimelineHandle } from './Timeline';
import RecoveryTimeline from './RecoveryTimeline';
import ClinicalReport from './ClinicalReport';
import AnimatedPortrait from './AnimatedPortrait';
import { fetchCaseByPin, logAuditEvent } from '../services/supabase';
import { CLINICAL_DISCLAIMER } from '../constants';

// @ts-ignore
const voiceServiceUrl: string = import.meta.env?.VITE_VOICE_SERVICE_URL || 'http://localhost:9002';
// @ts-ignore
const backendUrl: string = import.meta.env?.VITE_MAIN_BACKEND_URL || 'http://localhost:9000';

// -------------------------------------------------------------------
// Patient Voice Agent — information-only, recovery-focused
// Routes through backend voice-agent service (Vertex AI) instead of direct API
// -------------------------------------------------------------------
const PatientVoiceAgent: React.FC<{
  patientName: string;
  procedure: string;
  recoveryPhases: SimulationResult['recoveryPhases'];
  analysis: SimulationResult['analysis'];
  timelineMilestones?: { timeframe: string; label: string; legend?: string; description?: string }[];
  onToolCall?: (name: string, args: Record<string, any>) => void;
  onWsRef?: (ws: WebSocket | null) => void;
}> = ({ patientName, procedure, recoveryPhases, analysis, timelineMilestones, onToolCall, onWsRef }) => {
  const [isActive, setIsActive] = useState(false);
  const [isConnecting, setIsConnecting] = useState(false);
  const wsRef = React.useRef<WebSocket | null>(null);
  const outputAudioCtxRef = React.useRef<AudioContext | null>(null);
  const inputAudioCtxRef = React.useRef<AudioContext | null>(null);
  const workletNodeRef = React.useRef<AudioWorkletNode | null>(null);
  const nextStartTimeRef = React.useRef<number>(0);
  const sourcesRef = React.useRef<Set<AudioBufferSourceNode>>(new Set());
  const micStreamRef = React.useRef<MediaStream | null>(null);
  const isActiveRef = React.useRef(false);

  const decodeBase64 = (base64: string) => {
    // Convert URL-safe base64 (from ADK/Vertex AI) to standard base64
    let std = base64.replace(/-/g, '+').replace(/_/g, '/');
    while (std.length % 4 !== 0) std += '=';
    const binaryString = atob(std);
    const bytes = new Uint8Array(binaryString.length);
    for (let i = 0; i < binaryString.length; i++) bytes[i] = binaryString.charCodeAt(i);
    return bytes;
  };

  const pcmToAudioBuffer = (data: Uint8Array, ctx: AudioContext, sampleRate: number) => {
    const dataInt16 = new Int16Array(data.buffer);
    const buffer = ctx.createBuffer(1, dataInt16.length, sampleRate);
    const channelData = buffer.getChannelData(0);
    for (let i = 0; i < dataInt16.length; i++) channelData[i] = dataInt16[i] / 32768.0;
    return buffer;
  };

  const extractAudioFromEvent = (payload: any): string | null => {
    const contentParts = payload?.content?.parts;
    if (contentParts) {
      for (const part of contentParts) {
        if (part?.inlineData?.data && part?.inlineData?.mimeType?.startsWith('audio/')) {
          return part.inlineData.data;
        }
      }
    }
    const serverParts = payload?.serverContent?.modelTurn?.parts;
    if (serverParts) {
      for (const part of serverParts) {
        if (part?.inlineData?.data) return part.inlineData.data;
      }
    }
    return null;
  };

  const isInterruptedEvent = (payload: any): boolean => {
    return payload?.interrupted === true || payload?.serverContent?.interrupted === true;
  };

  const playAudioChunk = (base64Audio: string) => {
    const ctx = outputAudioCtxRef.current;
    if (!ctx) return;
    if (ctx.state === 'suspended') ctx.resume();
    nextStartTimeRef.current = Math.max(nextStartTimeRef.current, ctx.currentTime);
    const buffer = pcmToAudioBuffer(decodeBase64(base64Audio), ctx, 24000);
    const source = ctx.createBufferSource();
    source.buffer = buffer;
    source.connect(ctx.destination);
    source.start(nextStartTimeRef.current);
    nextStartTimeRef.current += buffer.duration;
    sourcesRef.current.add(source);
    source.onended = () => sourcesRef.current.delete(source);
  };

  const handleInterruption = () => {
    sourcesRef.current.forEach(s => { try { s.stop(); } catch {} });
    sourcesRef.current.clear();
    nextStartTimeRef.current = 0;
  };


  // Build timeline info from actual visible stages (what the patient sees on screen)
  const timelineInfo = timelineMilestones?.map((m, i) =>
    `Stage ${i + 1}: [${m.timeframe}] ${m.legend || m.label}${m.description ? ' — ' + m.description : ''}`
  ).join('\n') || '';

  const recoveryInfo = timelineInfo
    || recoveryPhases?.map(p => `${p.label}: ${p.phaseName} - ${p.description}`).join('\n')
    || 'No recovery data available.';

  const startSession = async () => {
    setIsConnecting(true);

    const sessionId = `patient_${Date.now()}_${Math.random().toString(16).slice(2)}`;
    const wsProto = voiceServiceUrl.startsWith('https') ? 'wss' : 'ws';
    const wsHost = voiceServiceUrl.replace(/^https?:\/\//, '');
    const ws = new WebSocket(`${wsProto}://${wsHost}/ws/voice-agent/${sessionId}`);
    ws.binaryType = 'arraybuffer';
    wsRef.current = ws;

    const audioCtxOut = new (window.AudioContext || (window as any).webkitAudioContext)({ sampleRate: 24000 });
    if (audioCtxOut.state === 'suspended') audioCtxOut.resume();
    outputAudioCtxRef.current = audioCtxOut;

    let acked = false;
    let ackResolve: (() => void) | null = null;
    const ackPromise = new Promise<void>(r => { ackResolve = r; });

    ws.onmessage = (ev) => {
      // Binary frame = raw PCM audio (low latency path from backend)
      if (ev.data instanceof ArrayBuffer) {
        const ctx = outputAudioCtxRef.current;
        if (!ctx) return;
        if (ctx.state === 'suspended') ctx.resume();
        nextStartTimeRef.current = Math.max(nextStartTimeRef.current, ctx.currentTime);
        const int16 = new Int16Array(ev.data);
        const buffer = ctx.createBuffer(1, int16.length, 24000);
        const channelData = buffer.getChannelData(0);
        for (let i = 0; i < int16.length; i++) channelData[i] = int16[i] / 32768.0;
        const source = ctx.createBufferSource();
        source.buffer = buffer;
        source.connect(ctx.destination);
        source.start(nextStartTimeRef.current);
        nextStartTimeRef.current += buffer.duration;
        sourcesRef.current.add(source);
        source.onended = () => sourcesRef.current.delete(source);
        return;
      }

      try {
        const payload = JSON.parse(String(ev.data ?? '{}'));
        if (payload.type === 'ack' && payload.event === 'start') { acked = true; ackResolve?.(); return; }
        if (payload.type === 'error') {
          console.error('[VitaCare] Patient voice WS error', payload);
          stopSession();
          return;
        }

        // Handle tool calls forwarded from backend
        if (payload.type === 'tool_call' && payload.name && onToolCall) {
          console.log('[Vita] Tool call:', payload.name, payload.args);
          onToolCall(payload.name, payload.args || {});
        }

        // Fallback: play audio from JSON event (base64 encoded)
        const audioData = extractAudioFromEvent(payload);
        if (audioData) {
          playAudioChunk(audioData);
        }

        // Log transcriptions for debugging
        if (payload.outputTranscription?.text) {
          console.log('[Vita]', payload.outputTranscription.text);
        }

        if (isInterruptedEvent(payload)) handleInterruption();
      } catch (e) {
        console.warn('[VitaCare] Voice WS parse error:', e);
      }
    };

    ws.onclose = () => {
      wsRef.current = null;
      onWsRef?.(null);
      isActiveRef.current = false;
      setIsActive(false);
      setIsConnecting(false);
    };
    ws.onerror = () => { stopSession(); };

    try {
      await new Promise<void>((resolve, reject) => { ws.onopen = () => resolve(); ws.onerror = () => reject(); });
    } catch {
      setIsConnecting(false);
      return;
    }

    if (ws.readyState !== WebSocket.OPEN) { setIsConnecting(false); return; }

    ws.send(JSON.stringify({
      type: 'start',
      context: 'patient_recovery',
      patientName: patientName,
      procedure: procedure,
      sceneDialogue: `EXACT TIMELINE STAGES SHOWN ON SCREEN (use ONLY these when narrating — match stage names and timeframes exactly):\n${recoveryInfo}\n\nTotal stages: ${timelineMilestones?.length || 'unknown'}\nCLINICAL CONFIDENCE: ${analysis?.confidenceScore ? Math.round(analysis.confidenceScore * 100) + '%' : 'N/A'}`,
      scenePrompt: `Patient ${patientName} has undergone ${procedure.replace('_', ' ')}. Be warm and reassuring. Call them by first name. You are Vita.\n\nDO NOT proactively explain the timeline or recovery stages. Wait for the patient to ASK. Start with a brief friendly greeting and ask how you can help.`,
    }));

    try {
      await Promise.race([ackPromise, new Promise<void>((_, rej) => setTimeout(rej, 5000))]);
    } catch { stopSession(); return; }
    if (!acked) { stopSession(); return; }

    try {
      const stream = await navigator.mediaDevices.getUserMedia({
        audio: {
          echoCancellation: true,
          noiseSuppression: true,
          autoGainControl: true,
        },
      });
      micStreamRef.current = stream;
      const AudioCtx = window.AudioContext || (window as any).webkitAudioContext;
      const audioCtx = new AudioCtx();
      inputAudioCtxRef.current = audioCtx;
      const source = audioCtx.createMediaStreamSource(stream);

      // Delay mic streaming by 1.5s so the model doesn't double-greet from ambient noise
      let micReady = false;
      setTimeout(() => { micReady = true; }, 1500);

      const sendPCM = (float32: Float32Array) => {
        if (!micReady) return;
        const sock = wsRef.current;
        if (!sock || sock.readyState !== WebSocket.OPEN || !isActiveRef.current) return;
        // Downsample to 16kHz
        const ratio = audioCtx.sampleRate / 16000;
        const newLen = Math.round(float32.length / ratio);
        const pcm = new Int16Array(newLen);
        for (let i = 0; i < newLen; i++) {
          const s = Math.max(-1, Math.min(1, float32[Math.round(i * ratio)] ?? 0));
          pcm[i] = s < 0 ? s * 0x8000 : s * 0x7fff;
        }
        sock.send(pcm.buffer);
      };

      // Try AudioWorklet first, fall back to ScriptProcessorNode
      let useWorklet = false;
      try {
        const workletCode = `class P extends AudioWorkletProcessor{process(i){const d=i[0]?.[0];if(d)this.port.postMessage(d.buffer,[d.buffer]);return true}}registerProcessor('p',P);`;
        const url = URL.createObjectURL(new Blob([workletCode], { type: 'application/javascript' }));
        await audioCtx.audioWorklet.addModule(url);
        URL.revokeObjectURL(url);
        const node = new AudioWorkletNode(audioCtx, 'p');
        workletNodeRef.current = node;
        node.port.onmessage = (e: MessageEvent) => sendPCM(new Float32Array(e.data));
        source.connect(node);
        useWorklet = true;
      } catch (workletErr) {
        console.warn('[VitaCare] AudioWorklet unavailable, using ScriptProcessor fallback:', workletErr);
      }

      if (!useWorklet) {
        const processor = audioCtx.createScriptProcessor(4096, 1, 1);
        workletNodeRef.current = processor as any;
        processor.onaudioprocess = (e: AudioProcessingEvent) => sendPCM(e.inputBuffer.getChannelData(0));
        source.connect(processor);
        processor.connect(audioCtx.createGain()); // silent output to keep processor alive
      }

      isActiveRef.current = true;
      setIsConnecting(false);
      setIsActive(true);
      onWsRef?.(ws);
    } catch (e) {
      console.error('[VitaCare] Mic access failed:', e);
      stopSession();
    }
  };

  const stopSession = () => {
    isActiveRef.current = false;
    setIsActive(false);
    setIsConnecting(false);
    try {
      if (wsRef.current?.readyState === WebSocket.OPEN) {
        wsRef.current.send(JSON.stringify({ type: 'stop' }));
      }
    } catch {}
    wsRef.current?.close();
    wsRef.current = null;
    onWsRef?.(null);
    outputAudioCtxRef.current?.close();
    outputAudioCtxRef.current = null;
    inputAudioCtxRef.current?.close();
    inputAudioCtxRef.current = null;
    workletNodeRef.current?.disconnect();
    workletNodeRef.current = null;
    micStreamRef.current?.getTracks().forEach(t => t.stop());
    micStreamRef.current = null;
    sourcesRef.current.forEach(s => { try { s.stop(); } catch {} });
    sourcesRef.current.clear();
    nextStartTimeRef.current = 0;
  };

  useEffect(() => { return () => { stopSession(); }; }, []);

  return (
    <div className="flex flex-col items-center gap-5 p-8 bg-gradient-to-br from-indigo-900 to-blue-900 rounded-[32px] shadow-2xl text-white relative overflow-hidden">
      {/* Avatar */}
      <div className="relative">
        <div className="w-24 h-24 rounded-full bg-gradient-to-br from-blue-400 to-indigo-500 flex items-center justify-center shadow-xl shadow-blue-500/30 border-4 border-white/20">
          <Bot size={44} className={isActive ? 'text-white animate-pulse' : 'text-white/70'} />
        </div>
        {isActive && (
          <>
            <div className="absolute inset-0 rounded-full border-4 border-blue-400 animate-ping opacity-20" />
            <div className="absolute -bottom-1 -right-1 w-6 h-6 bg-emerald-400 rounded-full border-2 border-white flex items-center justify-center">
              <div className="w-2 h-2 bg-white rounded-full" />
            </div>
          </>
        )}
      </div>

      <div className="text-center">
        <h3 className="text-xl font-bold mb-1">Vita</h3>
        <p className="text-blue-200/70 text-xs font-medium">Your Recovery Companion</p>
      </div>

      <p className="text-blue-100/50 text-xs text-center max-w-[260px] leading-relaxed">
        Ask about your recovery stages, what to expect, or general wellness tips. Vita is here to help you understand your journey.
      </p>

      <button
        onClick={isActive ? stopSession : startSession}
        disabled={isConnecting}
        className={`w-full py-4 rounded-2xl flex items-center justify-center gap-3 transition-all font-bold text-sm uppercase tracking-widest ${
          isActive
            ? 'bg-red-500/20 border border-red-500/50 text-red-200 hover:bg-red-500/30'
            : 'bg-white text-indigo-900 hover:scale-105 active:scale-95 shadow-xl shadow-blue-500/20'
        }`}
      >
        {isConnecting ? <Loader2 className="animate-spin" size={18} /> : isActive ? <MicOff size={18} /> : <Mic size={18} />}
        {isConnecting ? 'Connecting...' : isActive ? 'End Session' : 'Talk to Vita'}
      </button>

      {isActive && (
        <div className="flex gap-1.5 h-6 items-end">
          {[...Array(8)].map((_, i) => (
            <div key={i} className="w-1 bg-blue-400/60 rounded-full animate-pulse" style={{ height: `${Math.random() * 100}%`, animationDelay: `${i * 0.1}s` }} />
          ))}
        </div>
      )}

      {/* Info Badge */}
      <div className="flex items-center gap-2 text-blue-200/40 text-[10px] font-bold uppercase tracking-widest">
        <AlertCircle size={10} />
        Information only — consult your surgeon for medical decisions
      </div>
    </div>
  );
};

// -------------------------------------------------------------------
// Main Patient Portal
// -------------------------------------------------------------------
const PatientPortal: React.FC<{ onBack?: () => void }> = ({ onBack }) => {
  const [pin, setPin] = useState('');
  const [retrievedData, setRetrievedData] = useState<{ simulation: SimulationResult, patient: PatientData } | null>(null);
  const [isLoading, setIsLoading] = useState(false);
  const [error, setError] = useState('');
  const [activeView, setActiveView] = useState<string>('front');
  const [portraitFrames, setPortraitFrames] = useState<string[]>([]);
  const [veoVideoUrl, setVeoVideoUrl] = useState<string | null>(null);
  const [ttsAudioUrl, setTtsAudioUrl] = useState<string | null>(null);
  const hasSpokenRef = useRef(false);
  const audioRef = useRef<HTMLAudioElement | null>(null);
  const timelineRef = useRef<TimelineHandle>(null);
  const [selectedTimelineId, setSelectedTimelineId] = useState<string>('t0');

  // Voice-agent walkthrough — frontend sends stage prompts, backend nudges model with silent audio
  const walkthroughTimerRef = useRef<ReturnType<typeof setInterval> | null>(null);
  const walkthroughStageRef = useRef<number>(0);
  const voiceWsRef = useRef<WebSocket | null>(null);

  const stopWalkthrough = () => {
    if (walkthroughTimerRef.current) {
      clearInterval(walkthroughTimerRef.current);
      walkthroughTimerRef.current = null;
    }
  };

  const sendWalkthroughStagePrompt = (stageIndex: number, totalStages: number) => {
    const ws = voiceWsRef.current;
    if (!ws || ws.readyState !== WebSocket.OPEN) return;
    const timeline = retrievedData?.simulation?.viewData?.[activeView]?.timeline || [];
    const m = timeline[stageIndex];
    if (!m) return;
    const stageInfo = `Stage: ${(m as any).legend || m.label}\nTimeframe: ${m.timeframe}${m.description ? '\nDetails: ' + m.description : ''}`;
    ws.send(JSON.stringify({
      type: 'context_update',
      walkthroughStage: true,
      currentScene: stageIndex + 1,
      totalScenes: totalStages,
      sceneDialogue: stageInfo,
    }));
  };

  const startWalkthrough = () => {
    stopWalkthrough();
    const totalStages = (retrievedData?.simulation?.viewData?.[activeView]?.timeline || []).length;
    if (totalStages === 0) return;
    const maxStages = Math.min(totalStages, 8);
    walkthroughStageRef.current = 0;
    timelineRef.current?.goToStage(0);
    // First stage after a short delay
    setTimeout(() => sendWalkthroughStagePrompt(0, maxStages), 2000);
    // Subsequent stages every 20s
    walkthroughTimerRef.current = setInterval(() => {
      walkthroughStageRef.current += 1;
      if (walkthroughStageRef.current >= maxStages) { stopWalkthrough(); return; }
      timelineRef.current?.goToStage(walkthroughStageRef.current);
      sendWalkthroughStagePrompt(walkthroughStageRef.current, maxStages);
    }, 20000);
  };

  useEffect(() => { return () => stopWalkthrough(); }, []);

  // Derive patient info safely (before early return so hooks stay consistent)
  const firstName = retrievedData?.patient?.firstName || 'there';
  const isFemale = retrievedData?.patient?.gender?.toLowerCase() === 'female' || retrievedData?.patient?.gender?.toLowerCase() === 'f';
  const motivationalMessage = `This can be you, ${firstName}. This is what you could look like at the end of your journey.`;

  const speakMotivational = () => {
    if (audioRef.current) {
      audioRef.current.currentTime = 0;
      audioRef.current.play().catch(() => {});
      return;
    }
    // If no cached audio yet, fetch from backend
    fetchTtsAudio();
  };

  const fetchTtsAudio = () => {
    fetch(`${backendUrl}/api/tts/speak`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        text: motivationalMessage,
        gender: isFemale ? 'female' : 'male',
        cache_key: pin,
      }),
    })
      .then(r => r.json())
      .then(data => {
        if (data.audio) {
          const url = `data:audio/mp3;base64,${data.audio}`;
          setTtsAudioUrl(url);
          const audio = new Audio(url);
          audioRef.current = audio;
          audio.play().catch(() => {});
        }
      })
      .catch(() => {});
  };

  // Auto-speak when portrait loads for the first time
  useEffect(() => {
    if (portraitFrames.length === 0 || hasSpokenRef.current) return;
    hasSpokenRef.current = true;
    const timer = setTimeout(fetchTtsAudio, 800);
    return () => clearTimeout(timer);
  }, [portraitFrames]);

  const handleRetrieve = async () => {
    setIsLoading(true);
    setError('');

    try {
      const caseData = await fetchCaseByPin(pin);

      if (caseData) {
        setRetrievedData(caseData);

        logAuditEvent({
          event_type: 'patient_access',
          actor_name: `${caseData.patient?.firstName || ''} ${caseData.patient?.lastName || ''}`.trim() || undefined,
          patient_pin: pin,
          patient_id: caseData.patient?.id || undefined,
          metadata: { procedure: caseData.simulation?.procedure },
        }).catch(() => {});
        // Notify admin via email (fire-and-forget)
        const patientName = `${caseData.patient?.firstName || ''} ${caseData.patient?.lastName || ''}`.trim() || 'Unknown';
        fetch(`${backendUrl}/api/notify-login`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ login_type: 'patient', name: patientName, pin, procedure: caseData.simulation?.procedure || '' }),
        }).catch(() => {});

        // Fetch portrait frames via backend (Redis-cached for 24h)
        if (caseData.portraitFrameUrls?.length) {
          fetch(`${backendUrl}/api/portrait-frames`, {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ urls: caseData.portraitFrameUrls, cache_key: pin }),
          })
            .then(r => r.json())
            .then(data => setPortraitFrames((data.frames || []).filter(Boolean)))
            .catch(() => {});
        }

        // Fetch Veo video signed URL if available
        const videoGcsUri = caseData.portraitVideoGcsUri
          || caseData.simulation?.portraitVideoGcsUri;
        if (videoGcsUri) {
          fetch(`${backendUrl}/api/sign-url`, {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ gcs_uri: videoGcsUri }),
          })
            .then(r => r.json())
            .then(data => { if (data.url) setVeoVideoUrl(data.url); })
            .catch(err => console.error('[VitaCare] Failed to sign Veo video URL:', err));
        }
      } else {
        setError('Case identifier not found on Supabase server. Please verify your PIN.');
      }
    } catch (err: any) {
      console.error(err);
      setError(`Database connection error: ${err.message || 'Verification failed'}`);
    } finally {
      setIsLoading(false);
    }
  };

  if (!retrievedData) {
    return (
      <div className="min-h-screen bg-[#F3F6F9] flex items-center justify-center p-6">
        <div className="max-w-md w-full">
          <div className="neu-card-white p-12 text-center animate-in fade-in slide-in-from-bottom-8 duration-500">
            <div className="w-20 h-20 bg-blue-100 rounded-full flex items-center justify-center mx-auto mb-8 text-blue-700 shadow-inner">
              <Lock size={32} />
            </div>
            <h1 className="text-3xl font-serif text-slate-900 mb-4">Patient Portal</h1>
            <p className="text-slate-500 text-sm mb-10 leading-relaxed">
              Enter the PIN provided by your surgeon to access your clinical file and speak with Vita, your AI recovery companion.
            </p>

            <div className="space-y-6">
               <div className="relative">
                  <input
                    type="text"
                    value={pin}
                    onChange={(e) => setPin(e.target.value.toUpperCase())}
                    placeholder="ENTER PIN (e.g. VC-1234)"
                    className="w-full h-16 bg-slate-50 border-2 border-slate-200 rounded-2xl px-6 text-center text-2xl font-mono font-bold text-slate-800 focus:border-blue-600 focus:ring-2 focus:ring-blue-200 focus:bg-white outline-none transition-all placeholder:text-slate-300 tracking-widest"
                    onKeyDown={(e) => e.key === 'Enter' && pin && handleRetrieve()}
                  />
               </div>
               {error && <p className="text-red-500 text-xs font-bold uppercase">{error}</p>}
               <button
                  onClick={handleRetrieve}
                  disabled={isLoading || !pin}
                  className="w-full py-5 neu-button-primary rounded-2xl font-bold flex items-center justify-center gap-3 transition-all shadow-xl shadow-blue-200 disabled:opacity-50 disabled:cursor-not-allowed"
               >
                  {isLoading ? <span className="w-5 h-5 border-2 border-white/30 border-t-white rounded-full animate-spin" /> : <Search size={18} />}
                  Access My File
               </button>
            </div>

            <div className="mt-12 flex items-center justify-center gap-2 text-slate-400">
               <ShieldCheck size={14} />
               <span className="text-[10px] font-bold uppercase tracking-widest">Read-Only Secure Access</span>
            </div>
          </div>

          {onBack && (
            <div className="mt-6 text-center">
              <button
                onClick={onBack}
                className="text-sm font-bold text-blue-600 hover:text-blue-800 underline underline-offset-4 transition-colors"
              >
                Back to surgeon login
              </button>
            </div>
          )}
        </div>
      </div>
    );
  }

  const { simulation, patient } = retrievedData;
  const viewKeys = Object.keys(simulation.viewData).sort((a, b) => a === 'front' ? -1 : b === 'front' ? 1 : 0);
  const activeTimeline = simulation.viewData[activeView]?.timeline || [];
  const patientName = `${patient.firstName || ''} ${patient.lastName || ''}`.trim() || 'Patient';

  // Handle voice agent tool calls → control timeline
  const handleToolCall = (name: string, args: Record<string, any>) => {
    if (!timelineRef.current) return;
    switch (name) {
      case 'start_timeline_walkthrough':
        startWalkthrough();
        break;
      case 'navigate_to_scene':
      case 'show_scene_details':
        timelineRef.current.goToStage((args.scene_number || 1) - 1);
        break;
      case 'skip_to_next_scene':
        timelineRef.current.goToStage(timelineRef.current.getCurrentStage() + 1);
        break;
      case 'go_to_previous_scene':
        timelineRef.current.goToStage(timelineRef.current.getCurrentStage() - 1);
        break;
      case 'restart_journey':
        timelineRef.current.goToStage(0);
        break;
      case 'pause_video':
        timelineRef.current.stopAutoplay();
        break;
    }
  };

  return (
    <div className="min-h-screen bg-[#F3F6F9] pb-24">
       <header className="fixed top-0 left-0 right-0 z-50 px-6 py-4 bg-[#F3F6F9]/90 backdrop-blur-md border-b border-slate-200/50">
          <div className="max-w-[1440px] mx-auto h-16 flex items-center justify-between px-8">
             <div className="flex items-center gap-3">
                <div className="w-10 h-10 bg-blue-600 rounded-xl flex items-center justify-center text-white shadow-lg">
                  <Heart size={20} />
                </div>
                <div>
                  <span className="text-xl font-bold text-slate-800 tracking-tight">My Recovery</span>
                  <span className="text-xs text-slate-400 ml-2 font-medium">VitaCare Journey</span>
                </div>
             </div>
             <div className="flex items-center gap-4">
                <div className="flex items-center gap-2 px-4 py-2 bg-emerald-50 rounded-xl border border-emerald-100">
                  <Eye size={14} className="text-emerald-500" />
                  <span className="text-xs font-bold text-emerald-700 uppercase tracking-wider">Read Only</span>
                </div>
                <button
                  onClick={() => setRetrievedData(null)}
                  className="flex items-center gap-2 text-slate-400 hover:text-slate-800 transition-colors text-xs font-bold uppercase"
                >
                  Sign Out <Lock size={14} />
                </button>
             </div>
          </div>
       </header>

       <main className="max-w-7xl mx-auto px-6 pt-32 space-y-12">
          {/* Patient Info Bar */}
          <div className="grid md:grid-cols-12 gap-6">
             <div className="md:col-span-8 neu-card-white p-10 flex items-center gap-8">
                <div className="w-24 h-24 rounded-full bg-gradient-to-br from-blue-100 to-blue-200 flex items-center justify-center text-blue-600 shadow-inner border-4 border-white overflow-hidden">
                   {patient.images?.[0]?.data ? (
                     <img src={patient.images[0].data} alt={patientName} className="w-full h-full object-cover" />
                   ) : portraitFrames.length > 0 ? (
                     <img src={portraitFrames[0]} alt={patientName} className="w-full h-full object-cover" />
                   ) : (
                     <User size={48} />
                   )}
                </div>
                <div className="flex-1">
                   <h2 className="text-3xl font-serif text-slate-900 mb-2">
                     Welcome, {patientName}
                   </h2>
                   <p className="text-slate-500 font-medium text-sm">
                     Your surgeon has prepared a detailed clinical plan for your recovery journey.
                     Review your timeline below and speak with Vita for any questions.
                   </p>
                </div>
                <div className="flex items-center gap-3 px-6 py-3 bg-blue-50 rounded-2xl border border-blue-100 shrink-0">
                   <ShieldCheck className="text-blue-500" size={20} />
                   <div>
                     <p className="text-[9px] font-bold text-slate-400 uppercase tracking-widest">Your PIN</p>
                     <p className="text-sm font-mono font-black text-slate-800">{pin}</p>
                   </div>
                </div>
             </div>

             {/* Voice Agent with Avatar */}
             <div className="md:col-span-4">
               <PatientVoiceAgent
                 patientName={patientName}
                 procedure={simulation.procedure}
                 recoveryPhases={simulation.recoveryPhases}
                 analysis={simulation.analysis}
                 timelineMilestones={activeTimeline.slice(0, 8).map(m => ({ timeframe: m.timeframe, label: m.label, legend: (m as any).legend, description: m.description }))}
                 onToolCall={handleToolCall}
                 onWsRef={(ws) => { voiceWsRef.current = ws; }}
               />
             </div>
          </div>

          {/* Clinical Journey Timeline */}
          <div className="neu-card-white p-10">
             <div className="flex items-center justify-between mb-8">
               <div className="flex items-center gap-3">
                 <History className="text-blue-600" size={22} />
                 <h3 className="text-xl font-bold text-slate-800">Your Recovery Journey</h3>
               </div>
               {viewKeys.length > 1 && (
                 <div className="inline-flex items-center bg-slate-50 rounded-xl border border-slate-100 p-1">
                   {viewKeys.map(v => (
                     <button
                       key={v}
                       onClick={() => setActiveView(v)}
                       className={`px-5 py-2 rounded-lg text-xs font-bold uppercase tracking-wider transition-all ${
                         activeView === v
                           ? 'bg-blue-700 text-white shadow-md'
                           : 'text-slate-400 hover:text-slate-700 hover:bg-white'
                       }`}
                     >
                       {v === 'front' ? 'Frontal View' : v === 'back' ? 'Donor / Back' : v.replace('_', ' ')}
                     </button>
                   ))}
                 </div>
               )}
             </div>
             {activeTimeline.length ? (
                <Timeline
                  ref={timelineRef}
                  key={activeView}
                  milestones={activeTimeline}
                  selectedId={selectedTimelineId}
                  onSelect={setSelectedTimelineId}
                  ttsBackendUrl={backendUrl}
                  gender={isFemale ? 'female' : 'male'}
                  cacheKey={pin}
                  procedure={simulation.procedure}
                  patientName={patientName}
                />
             ) : (
                <p className="text-slate-400 text-center py-8">Timeline not yet available.</p>
             )}
          </div>

          {/* Clinical Report (read-only) */}
          <div className="neu-card-white p-10 relative">
             <div className="absolute top-4 right-4 flex items-center gap-2 px-3 py-1.5 bg-amber-50 border border-amber-100 rounded-lg">
               <Eye size={12} className="text-amber-500" />
               <span className="text-[9px] font-bold text-amber-700 uppercase tracking-wider">View Only</span>
             </div>
             <ClinicalReport simulation={simulation} patient={patient} isPatientView />
          </div>

          {/* Clinical Details + Recovery Tips — side by side */}
          <div className="grid md:grid-cols-2 gap-6">
            {/* Clinical Details */}
            {simulation.analysis?.clinicalInsights && (
              <div className="neu-card-white p-8">
                <div className="flex items-center gap-3 mb-5">
                   <Stethoscope size={20} className="text-blue-600" />
                   <h4 className="font-bold text-slate-800">Clinical Details</h4>
                </div>
                <div className="space-y-4 p-4 bg-slate-50 rounded-xl">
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

            {/* Recovery Tips */}
            <div className="neu-card-white p-8 bg-gradient-to-br from-emerald-50 to-teal-50 border border-emerald-100">
              <div className="flex items-center gap-3 mb-5">
                 <Heart className="text-emerald-600" size={20} />
                 <h4 className="font-bold text-slate-800">Recovery Tips</h4>
              </div>
              <ul className="space-y-4">
                 <li className="flex items-start gap-3 p-3 bg-white/60 rounded-xl">
                   <span className="text-emerald-500 font-bold">1.</span>
                   <p className="text-sm text-slate-600">Follow all post-operative instructions from your surgeon</p>
                 </li>
                 <li className="flex items-start gap-3 p-3 bg-white/60 rounded-xl">
                   <span className="text-emerald-500 font-bold">2.</span>
                   <p className="text-sm text-slate-600">Take medications as prescribed — do not skip doses</p>
                 </li>
                 <li className="flex items-start gap-3 p-3 bg-white/60 rounded-xl">
                   <span className="text-emerald-500 font-bold">3.</span>
                   <p className="text-sm text-slate-600">Attend all scheduled follow-up appointments</p>
                 </li>
                 <li className="flex items-start gap-3 p-3 bg-white/60 rounded-xl">
                   <span className="text-emerald-500 font-bold">4.</span>
                   <p className="text-sm text-slate-600">Contact your surgeon if you notice unusual symptoms</p>
                 </li>
              </ul>
            </div>
          </div>

          {/* Recovery Timeline */}
          {simulation.recoveryPhases && simulation.recoveryPhases.length > 0 && (
            <div className="neu-card-white p-10">
              <RecoveryTimeline phases={simulation.recoveryPhases} procedure={simulation.procedure} />
            </div>
          )}

          {/* Animated Living Portrait / Veo Video + Motivational Voice */}
          {(portraitFrames.length > 0 || veoVideoUrl) && (
            <div className="neu-card-white p-8">
              {veoVideoUrl ? (
                <div className="max-w-md mx-auto">
                  <h3 className="text-lg font-bold text-slate-800 mb-4 text-center">Your Living Portrait</h3>
                  <video
                    src={veoVideoUrl}
                    controls
                    autoPlay
                    loop
                    playsInline
                    className="w-full rounded-2xl shadow-lg"
                    style={{ maxHeight: '70vh' }}
                  />
                </div>
              ) : (
                <AnimatedPortrait
                  spriteSheets={portraitFrames}
                  patientName={patientName}
                />
              )}
              <div className="mt-6 text-center space-y-4">
                <p className="text-lg font-serif text-slate-700 italic leading-relaxed max-w-xl mx-auto">
                  "This can be you, {firstName}. This is what you could look like at the end of your journey."
                </p>
                <button
                  onClick={speakMotivational}
                  className="inline-flex items-center gap-2 px-5 py-2.5 bg-blue-50 hover:bg-blue-100 border border-blue-200 rounded-xl text-blue-700 text-xs font-bold uppercase tracking-wider transition-all hover:scale-105 active:scale-95"
                >
                  <Volume2 size={16} />
                  Hear your message
                </button>
              </div>
            </div>
          )}

          {/* Important Notice */}
          <div className="neu-card-white p-8">
            <div className="flex items-center gap-3 mb-5">
               <AlertCircle size={20} className="text-slate-400" />
               <h4 className="font-bold text-slate-800">Important Notice</h4>
            </div>
            <p className="text-sm text-slate-500 leading-relaxed">
              This portal provides informational access to your clinical data.
              Vita is an AI assistant and cannot replace medical advice from your surgeon.
              Always consult your healthcare provider for medical decisions.
            </p>
          </div>

          {/* Legal Disclosure + Signatures — bottom of page */}
          <div className="neu-card-white p-10">
            <div className="bg-amber-50 p-6 rounded-2xl border border-amber-100 mb-8">
              <h4 className="text-xs font-bold text-amber-700 uppercase mb-2">Legal Disclosure</h4>
              <p className="text-xs text-amber-600/80 leading-relaxed font-medium">
                {CLINICAL_DISCLAIMER} This document is a clinical tool for educational purposes and should be signed by the patient to acknowledge understanding of simulation limitations.
              </p>
            </div>

            <div className="flex justify-center gap-12 pt-8 border-t border-slate-100">
              <div className="text-center">
                <div className="w-48 h-px bg-slate-300 mb-2" />
                <p className="text-[10px] text-slate-400 font-bold uppercase tracking-widest">Clinician Signature</p>
              </div>
              <div className="text-center">
                <div className="w-48 h-px bg-slate-300 mb-2" />
                <p className="text-[10px] text-slate-400 font-bold uppercase tracking-widest">Patient Acknowledgment</p>
              </div>
            </div>
          </div>
       </main>
    </div>
  );
};

export default PatientPortal;
