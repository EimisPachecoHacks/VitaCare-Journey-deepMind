
import React, { useEffect, useRef, useState } from 'react';
import { Mic, MicOff, Bot, Loader2 } from 'lucide-react';

// @ts-ignore
const voiceServiceUrl: string = import.meta.env?.VITE_VOICE_SERVICE_URL || 'http://localhost:9002';

interface VoiceAgentProps {
  patientId: string;
  procedure: string;
}

const VoiceAgent: React.FC<VoiceAgentProps> = ({ patientId, procedure }) => {
  const [isActive, setIsActive] = useState(false);
  const [isConnecting, setIsConnecting] = useState(false);
  const wsRef = useRef<WebSocket | null>(null);
  const outputAudioCtxRef = useRef<AudioContext | null>(null);
  const inputAudioCtxRef = useRef<AudioContext | null>(null);
  const micStreamRef = useRef<MediaStream | null>(null);
  const processorRef = useRef<ScriptProcessorNode | null>(null);
  const nextStartTimeRef = useRef<number>(0);
  const sourcesRef = useRef<Set<AudioBufferSourceNode>>(new Set());
  const isActiveRef = useRef(false);

  const decodeBase64 = (base64: string) => {
    const binaryString = atob(base64);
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
    // Check ADK content path
    const contentParts = payload?.content?.parts;
    if (contentParts) {
      for (const part of contentParts) {
        if (part?.inlineData?.data && part?.inlineData?.mimeType?.startsWith('audio/')) {
          return part.inlineData.data;
        }
      }
    }
    // Check raw Gemini Live server content path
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

  const playAudioChunkBase64 = (base64Audio: string) => {
    const ctx = outputAudioCtxRef.current;
    if (!ctx) return;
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

  const playAudioChunkBinary = (pcmData: ArrayBuffer) => {
    const ctx = outputAudioCtxRef.current;
    if (!ctx) return;
    if (ctx.state === 'suspended') void ctx.resume();
    nextStartTimeRef.current = Math.max(nextStartTimeRef.current, ctx.currentTime);
    const int16 = new Int16Array(pcmData);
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
  };

  const handleInterruption = () => {
    sourcesRef.current.forEach(s => { try { s.stop(); } catch {} });
    sourcesRef.current.clear();
    nextStartTimeRef.current = 0;
  };

  const downsampleTo16kHz = (buffer: Float32Array, inputSampleRate: number) => {
    const ratio = inputSampleRate / 16000;
    const newLength = Math.round(buffer.length / ratio);
    const result = new Float32Array(newLength);
    for (let i = 0; i < newLength; i++) {
      const idx = Math.round(i * ratio);
      result[i] = buffer[idx] ?? 0;
    }
    return result;
  };

  const floatTo16BitPCM = (input: Float32Array) => {
    const output = new Int16Array(input.length);
    for (let i = 0; i < input.length; i++) {
      const s = Math.max(-1, Math.min(1, input[i] ?? 0));
      output[i] = s < 0 ? s * 0x8000 : s * 0x7fff;
    }
    return output;
  };

  const startSession = async () => {
    setIsConnecting(true);

    const sessionId = `voice_${Date.now()}_${Math.random().toString(16).slice(2)}`;
    const wsProto = voiceServiceUrl.startsWith('https') ? 'wss' : 'ws';
    const wsHost = voiceServiceUrl.replace(/^https?:\/\//, '');
    const ws = new WebSocket(`${wsProto}://${wsHost}/ws/voice-agent/${sessionId}`);
    ws.binaryType = 'arraybuffer';
    wsRef.current = ws;

    outputAudioCtxRef.current = new (window.AudioContext || (window as any).webkitAudioContext)({ sampleRate: 24000 });

    let acked = false;
    let ackResolve: (() => void) | null = null;
    const ackPromise = new Promise<void>(r => { ackResolve = r; });

    ws.onmessage = (ev) => {
      // Binary frame = raw PCM audio (low latency, no base64 overhead)
      if (ev.data instanceof ArrayBuffer) {
        playAudioChunkBinary(ev.data);
        return;
      }
      try {
        const payload = JSON.parse(String(ev.data ?? '{}'));
        if (payload.type === 'ack' && payload.event === 'start') { acked = true; ackResolve?.(); return; }
        if (payload.type === 'error') { console.error('[VitaCare] Voice WS error', payload); return; }

        // Fallback: play audio from JSON event (base64 encoded)
        const audioData = extractAudioFromEvent(payload);
        if (audioData) playAudioChunkBase64(audioData);

        // Handle interruptions
        if (isInterruptedEvent(payload)) handleInterruption();
      } catch {}
    };

    ws.onclose = () => {
      wsRef.current = null;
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

    // Send start message with patient_recovery context
    if (ws.readyState !== WebSocket.OPEN) { setIsConnecting(false); return; }
    ws.send(JSON.stringify({
      type: 'start',
      context: 'patient_recovery',
      patientName: '',
      procedure: procedure,
      sceneDialogue: `Patient ID: ${patientId}. Procedure: ${procedure}.`,
      scenePrompt: `The patient has undergone a ${procedure}. Wait for them to ask questions.`,
    }));

    try {
      await Promise.race([ackPromise, new Promise<void>((_, rej) => setTimeout(rej, 5000))]);
    } catch { stopSession(); return; }
    if (!acked) { stopSession(); return; }

    // Start mic capture
    try {
      const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
      micStreamRef.current = stream;
      const AudioCtx = window.AudioContext || (window as any).webkitAudioContext;
      const audioCtx = new AudioCtx();
      inputAudioCtxRef.current = audioCtx;
      const source = audioCtx.createMediaStreamSource(stream);
      const processor = audioCtx.createScriptProcessor(4096, 1, 1);
      processorRef.current = processor;
      isActiveRef.current = true;
      setIsConnecting(false);
      setIsActive(true);

      processor.onaudioprocess = (e) => {
        const sock = wsRef.current;
        if (!sock || sock.readyState !== WebSocket.OPEN || !isActiveRef.current) return;
        const pcm = floatTo16BitPCM(downsampleTo16kHz(e.inputBuffer.getChannelData(0), audioCtx.sampleRate));
        sock.send(pcm.buffer);
      };
      source.connect(processor);
      const silentGain = audioCtx.createGain();
      silentGain.gain.value = 0;
      processor.connect(silentGain);
      silentGain.connect(audioCtx.destination);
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
    outputAudioCtxRef.current?.close();
    outputAudioCtxRef.current = null;
    inputAudioCtxRef.current?.close();
    inputAudioCtxRef.current = null;
    processorRef.current?.disconnect();
    processorRef.current = null;
    micStreamRef.current?.getTracks().forEach(t => t.stop());
    micStreamRef.current = null;
    sourcesRef.current.forEach(s => { try { s.stop(); } catch {} });
    sourcesRef.current.clear();
    nextStartTimeRef.current = 0;
  };

  useEffect(() => { return () => { stopSession(); }; }, []);

  return (
    <div className="flex flex-col items-center gap-6 p-10 bg-gradient-to-br from-indigo-900 to-blue-900 rounded-[40px] shadow-2xl text-white">
      <div className="w-20 h-20 bg-white/10 rounded-full flex items-center justify-center relative">
        {isActive && (
          <div className="absolute inset-0 rounded-full border-4 border-blue-400 animate-ping opacity-20" />
        )}
        <Bot size={40} className={isActive ? 'text-blue-300' : 'text-white/40'} />
      </div>

      <div className="text-center">
        <h3 className="text-2xl font-bold mb-2">Speak with Vita</h3>
        <p className="text-blue-100/60 text-sm max-w-[280px]">Ask about your recovery progress, medications, or hygiene protocols.</p>
      </div>

      <button
        onClick={isActive ? stopSession : startSession}
        disabled={isConnecting}
        className={`w-full py-5 rounded-2xl flex items-center justify-center gap-3 transition-all font-bold text-sm uppercase tracking-widest ${
          isActive
            ? 'bg-red-500/20 border border-red-500/50 text-red-200 hover:bg-red-500/30'
            : 'bg-white text-indigo-900 hover:scale-105 active:scale-95 shadow-xl shadow-blue-500/20'
        }`}
      >
        {isConnecting ? <Loader2 className="animate-spin" /> : isActive ? <MicOff size={18} /> : <Mic size={18} />}
        {isConnecting ? 'Initializing Agent...' : isActive ? 'End Consultation' : 'Start Voice Consultation'}
      </button>

      {isActive && (
        <div className="flex gap-1.5 h-6 items-end">
           {[...Array(8)].map((_, i) => (
             <div key={i} className="w-1 bg-blue-400/60 rounded-full animate-pulse" style={{ height: `${Math.random() * 100}%`, animationDelay: `${i * 0.1}s` }} />
           ))}
        </div>
      )}
    </div>
  );
};

export default VoiceAgent;
