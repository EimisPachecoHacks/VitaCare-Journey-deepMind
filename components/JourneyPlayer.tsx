import { useEffect, useState, useRef, useCallback } from "react";

type SceneMetadata = {
  scene_number: number;
  interaction: boolean;
  prompt: string;
  dialogue: string;
  task?: string;
  expected_response?: string;
  interaction_mode?: "draw" | "voice" | "both";
};

type Journey = {
  journey_id: string;
  title: string;
  description: string;
  procedure: string;
  intensity: string;
  scene_video_urls: string[];
  scene_feedback_urls: Array<{ correct_url: string; incorrect_url: string } | null>;
  scene_idle_urls: Array<string | null>;
  scene_metadata: SceneMetadata[];
  skills: string[];
  avatar_image?: string;
  patient_name?: string;
};

type JourneyListItem = {
  journey_id: string;
  title: string;
  description: string;
  procedure: string;
  scene_1_url?: string;
};

interface JourneyPlayerProps {
  journeyId: string;
  onBack: () => void;
}

// @ts-ignore
const backendUrl: string = import.meta.env?.VITE_MAIN_BACKEND_URL || "http://localhost:9000";
// @ts-ignore
const voiceAgentUrl: string = import.meta.env?.VITE_VOICE_SERVICE_URL || "http://localhost:9002";

export default function JourneyPlayer({ journeyId, onBack }: JourneyPlayerProps) {
  const journey_id = journeyId;

  const [journey, setJourney] = useState<Journey | null>(null);
  const [isLoading, setIsLoading] = useState(true);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);
  const [allJourneys, setAllJourneys] = useState<JourneyListItem[]>([]);

  // Video playback state
  const videoRef = useRef<HTMLVideoElement>(null);
  const [currentSceneIndex, setCurrentSceneIndex] = useState(0);
  const [hasStartedPlayback, setHasStartedPlayback] = useState(false);
  const [isJourneyComplete, setIsJourneyComplete] = useState(false);
  const [cumulativeTime, setCumulativeTime] = useState(0);
  const [sceneDurations, setSceneDurations] = useState<number[]>([]);

  // Interaction state
  const [isOverlayVisible, setIsOverlayVisible] = useState(false);
  const [isFeedbackPhase, setIsFeedbackPhase] = useState(false);
  const [currentFeedbackBranch, setCurrentFeedbackBranch] = useState<"correct" | "incorrect" | null>(null);
  const [hasTriggeredCheckpoint, setHasTriggeredCheckpoint] = useState(false);

  // Video source switching
  const [isPlayingFeedback, setIsPlayingFeedback] = useState(false);
  const [activeFeedbackUrl, setActiveFeedbackUrl] = useState<string | null>(null);
  const [isPlayingIdle, setIsPlayingIdle] = useState(false);
  const [activeIdleUrl, setActiveIdleUrl] = useState<string | null>(null);

  // Drawing state
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const [isDrawing, setIsDrawing] = useState(false);
  const [tool, setTool] = useState<"pen" | "eraser">("pen");
  const [selectedColor, setSelectedColor] = useState("#FF0000");
  const [brushSize, setBrushSize] = useState(3);
  const [isEraserMode, setIsEraserMode] = useState(false);
  const [drawingHistory, setDrawingHistory] = useState<ImageData[]>([]);
  const dprRef = useRef(1);

  // Voice companion state (persistent -- always available)
  const [isVoiceSessionActive, setIsVoiceSessionActive] = useState(false);
  const isVoiceSessionActiveRef = useRef(false);
  const [isWaitingForVoiceEval, setIsWaitingForVoiceEval] = useState(false);
  const [voiceTranscription, setVoiceTranscription] = useState("");
  const [vitaStatus, setVitaStatus] = useState<string>("");
  const voiceWsRef = useRef<WebSocket | null>(null);
  const voiceSessionIdRef = useRef<string | null>(null);
  const voiceAudioContextRef = useRef<AudioContext | null>(null);
  const voiceProcessorRef = useRef<ScriptProcessorNode | null>(null);
  const voiceMicStreamRef = useRef<MediaStream | null>(null);
  const videoContainerRef = useRef<HTMLDivElement>(null);

  // Visual agent state
  const [isRunningVisualAgent, setIsRunningVisualAgent] = useState(false);
  const [visualFeedbackText, setVisualFeedbackText] = useState<string | null>(null);
  const [activeAction, setActiveAction] = useState<"draw" | "talk" | null>(null);

  // Slide mode: when scene videos are unavailable, show scene cards instead
  const [slideMode, setSlideMode] = useState(false);

  // Clinical info overlay state (triggered by Vita)
  const [clinicalOverlay, setClinicalOverlay] = useState<{ topic: string; information: string } | null>(null);

  const SCENE_DURATION_SECONDS = 8;

  // Fetch journey with polling
  useEffect(() => {
    let pollInterval: ReturnType<typeof setInterval> | null = null;

    const fetchJourney = async () => {
      try {
        const response = await fetch(`${backendUrl}/journeys/${journey_id}`);
        if (response.ok) {
          const data = await response.json();

          if (data.status === "pending" || data.status === "generating") {
            setIsLoading(true);
            if (!pollInterval) pollInterval = setInterval(fetchJourney, 3000);
            return;
          }

          if (data.status === "failed") {
            setErrorMessage(data.error || "Journey generation failed.");
            setIsLoading(false);
            if (pollInterval) { clearInterval(pollInterval); pollInterval = null; }
            return;
          }

          setJourney(data);
          setIsLoading(false);
          if (pollInterval) { clearInterval(pollInterval); pollInterval = null; }

          if (data.scene_metadata) {
            setSceneDurations(new Array(data.scene_metadata.length).fill(SCENE_DURATION_SECONDS));
          }

          // Detect if videos are unavailable (empty URLs = plan-only mode)
          const hasVideos = data.scene_video_urls?.some((url: string) => url && url.length > 0);
          if (!hasVideos) setSlideMode(true);
        }
      } catch (error) {
        console.error("Error fetching journey:", error);
        setIsLoading(false);
        if (pollInterval) { clearInterval(pollInterval); pollInterval = null; }
      }
    };

    if (journey_id) { setIsLoading(true); fetchJourney(); }
    return () => { if (pollInterval) clearInterval(pollInterval); };
  }, [journey_id]);

  // Fetch all journeys for recommendations
  useEffect(() => {
    const fetchAll = async () => {
      try {
        const res = await fetch(`${backendUrl}/journeys`);
        if (res.ok) { const data = await res.json(); setAllJourneys(data.journeys || []); }
      } catch {}
    };
    fetchAll();
  }, []);

  const totalDuration = sceneDurations.reduce((sum, d) => sum + d, 0);

  const formatTime = (s: number) => {
    if (!Number.isFinite(s) || s < 0) return "0:00";
    const m = Math.floor(s / 60);
    const sec = Math.floor(s) % 60;
    return `${m}:${sec.toString().padStart(2, "0")}`;
  };

  // Video source management
  useEffect(() => {
    if (!journey || !videoRef.current) return;
    const video = videoRef.current;
    const newSrc = isPlayingFeedback && activeFeedbackUrl
      ? activeFeedbackUrl
      : isPlayingIdle && activeIdleUrl
      ? activeIdleUrl
      : journey.scene_video_urls[currentSceneIndex];

    video.src = newSrc;
    video.load();

    const handleLoaded = () => {
      if (video.duration && Number.isFinite(video.duration) && !isPlayingFeedback && !isPlayingIdle) {
        setSceneDurations((prev) => { const n = [...prev]; n[currentSceneIndex] = video.duration; return n; });
      }
      if (isPlayingIdle || isPlayingFeedback) video.play();
      else if (hasStartedPlayback && !isOverlayVisible) video.play();
    };

    video.addEventListener("loadedmetadata", handleLoaded);
    return () => video.removeEventListener("loadedmetadata", handleLoaded);
  }, [currentSceneIndex, journey, hasStartedPlayback, isPlayingFeedback, isPlayingIdle, activeFeedbackUrl, activeIdleUrl, isOverlayVisible]);

  const handleVideoTimeUpdate = () => {
    const video = videoRef.current;
    if (!video || !journey) return;

    const currentTime = video.currentTime;
    const cumDur = sceneDurations.slice(0, currentSceneIndex).reduce((s, d) => s + d, 0);
    setCumulativeTime(cumDur + currentTime);

    if (isOverlayVisible || isPlayingFeedback || isPlayingIdle || hasTriggeredCheckpoint) return;

    const scene = journey.scene_metadata[currentSceneIndex];
    const sceneDur = sceneDurations[currentSceneIndex] || SCENE_DURATION_SECONDS;

    if (scene?.interaction && currentTime >= sceneDur - 0.4 && currentTime <= sceneDur) {
      video.pause();
      setHasTriggeredCheckpoint(true);
      setIsOverlayVisible(true);
      setIsFeedbackPhase(false);
      setDrawingHistory([]);

      const idleUrl = journey.scene_idle_urls[currentSceneIndex];
      if (idleUrl) { setActiveIdleUrl(idleUrl); setIsPlayingIdle(true); }
    }
  };

  const handleVideoEnded = () => {
    if (isPlayingFeedback && isFeedbackPhase) {
      const idleUrl = journey?.scene_idle_urls[currentSceneIndex];
      if (idleUrl) {
        setIsPlayingFeedback(false); setActiveFeedbackUrl(null);
        setActiveIdleUrl(idleUrl); setIsPlayingIdle(true);
      }
      return;
    }

    if (journey && currentSceneIndex < journey.scene_metadata.length - 1) {
      setCurrentSceneIndex(currentSceneIndex + 1);
      setHasTriggeredCheckpoint(false);
    } else if (journey && currentSceneIndex === journey.scene_metadata.length - 1) {
      setIsJourneyComplete(true);
    }
  };

  const handleStartJourney = () => {
    setHasStartedPlayback(true);
    setIsJourneyComplete(false);
    setCurrentSceneIndex(0);
    if (!slideMode) videoRef.current?.play();
  };

  // In slide mode, advance to the next scene (or trigger checkpoint for interactive scenes)
  const handleSlideAdvance = () => {
    if (!journey) return;
    const scene = journey.scene_metadata[currentSceneIndex];
    if (scene?.interaction && !hasTriggeredCheckpoint) {
      setHasTriggeredCheckpoint(true);
      setIsOverlayVisible(true);
      setIsFeedbackPhase(false);
      setDrawingHistory([]);
      return;
    }
    if (currentSceneIndex < journey.scene_metadata.length - 1) {
      setCurrentSceneIndex(currentSceneIndex + 1);
      setHasTriggeredCheckpoint(false);
      setIsOverlayVisible(false);
      setIsFeedbackPhase(false);
      setIsPlayingFeedback(false);
      setIsPlayingIdle(false);
      setActiveIdleUrl(null);
      setActiveFeedbackUrl(null);
      setCurrentFeedbackBranch(null);
    } else {
      setIsJourneyComplete(true);
    }
  };

  const handleFinishInteraction = () => {
    stopVoiceSession();
    if (journey && currentSceneIndex >= journey.scene_metadata.length - 1) {
      setIsOverlayVisible(false); setIsPlayingFeedback(false); setIsPlayingIdle(false);
      setActiveIdleUrl(null); setActiveFeedbackUrl(null);
      setIsFeedbackPhase(false); setCurrentFeedbackBranch(null);
      setHasTriggeredCheckpoint(false); setActiveAction(null); setVisualFeedbackText(null);
      setIsJourneyComplete(true);
      return;
    }
    setCurrentSceneIndex(currentSceneIndex + 1);
    setIsOverlayVisible(false); setIsFeedbackPhase(false);
    setIsPlayingFeedback(false); setIsPlayingIdle(false);
    setActiveIdleUrl(null); setActiveFeedbackUrl(null);
    setCurrentFeedbackBranch(null); setHasTriggeredCheckpoint(false);
    setActiveAction(null); setVisualFeedbackText(null);
  };

  const handleRetryInteraction = () => {
    stopVoiceSession();
    const canvas = canvasRef.current;
    if (canvas) { const ctx = canvas.getContext("2d"); ctx?.clearRect(0, 0, canvas.width, canvas.height); }
    setIsPlayingFeedback(false); setActiveFeedbackUrl(null);
    setIsPlayingIdle(false); setActiveIdleUrl(null);
    setIsFeedbackPhase(false); setIsOverlayVisible(true);
    setActiveAction(null); setCurrentFeedbackBranch(null);

    const idleUrl = journey?.scene_idle_urls[currentSceneIndex];
    if (idleUrl) { setActiveIdleUrl(idleUrl); setIsPlayingIdle(true); }
  };

  const handlePlayFeedback = (type: "correct" | "incorrect") => {
    setCurrentFeedbackBranch(type);
    setIsFeedbackPhase(true);
    setIsOverlayVisible(true);
    setActiveAction(null);

    const feedback = journey?.scene_feedback_urls[currentSceneIndex];
    const url = type === "correct" ? feedback?.correct_url : feedback?.incorrect_url;
    if (url && !slideMode) {
      setIsPlayingIdle(false); setActiveIdleUrl(null);
      setIsPlayingFeedback(true); setActiveFeedbackUrl(url);
    }
    // In slide mode (or no feedback URL), just show the text feedback overlay — no video needed
  };

  // Canvas setup
  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const resize = () => {
      const parent = canvas.parentElement;
      if (!parent) return;
      const rect = parent.getBoundingClientRect();
      if (rect.width <= 0 || rect.height <= 0) return;
      const dpr = window.devicePixelRatio || 1;
      dprRef.current = dpr;
      canvas.width = Math.round(rect.width * dpr);
      canvas.height = Math.round(rect.height * dpr);
      canvas.style.width = `${rect.width}px`;
      canvas.style.height = `${rect.height}px`;
      const ctx = canvas.getContext("2d");
      if (ctx) { ctx.setTransform(dpr, 0, 0, dpr, 0, 0); ctx.lineCap = "round"; ctx.lineJoin = "round"; }
    };
    resize();
    window.addEventListener("resize", resize);
    return () => window.removeEventListener("resize", resize);
  }, [isOverlayVisible]);

  // Drawing handlers
  const handleCanvasPointerDown = (e: React.PointerEvent<HTMLCanvasElement>) => {
    if (e.button !== 0) return;
    e.preventDefault();
    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext("2d");
    if (!ctx) return;
    const rect = canvas.getBoundingClientRect();
    const x = e.clientX - rect.left;
    const y = e.clientY - rect.top;
    e.currentTarget.setPointerCapture(e.pointerId);
    const imageData = ctx.getImageData(0, 0, canvas.width, canvas.height);
    setDrawingHistory((prev) => [...prev, imageData]);
    ctx.beginPath();
    ctx.moveTo(x, y);
    if (isEraserMode) {
      ctx.globalCompositeOperation = "destination-out";
      ctx.lineWidth = brushSize * 2;
      ctx.strokeStyle = "rgba(0,0,0,1)";
    } else {
      ctx.globalCompositeOperation = "source-over";
      ctx.lineWidth = brushSize;
      ctx.strokeStyle = selectedColor;
    }
    setIsDrawing(true);
  };

  const handleCanvasPointerMove = (e: React.PointerEvent<HTMLCanvasElement>) => {
    if (!isDrawing) return;
    e.preventDefault();
    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext("2d");
    if (!ctx) return;
    const rect = e.currentTarget.getBoundingClientRect();
    ctx.lineTo(e.clientX - rect.left, e.clientY - rect.top);
    ctx.stroke();
  };

  const handleCanvasPointerUp = (e: React.PointerEvent<HTMLCanvasElement>) => {
    if (!isDrawing) return;
    e.preventDefault();
    e.currentTarget.releasePointerCapture(e.pointerId);
    canvasRef.current?.getContext("2d")?.closePath();
    setIsDrawing(false);
  };

  // Visual agent (drawing evaluation)
  const handleInteract = async () => {
    if (activeAction === "talk") {
      await stopMicCapture();
      setIsWaitingForVoiceEval(true);
      if (voiceWsRef.current?.readyState === WebSocket.OPEN) {
        voiceWsRef.current.send(JSON.stringify({ type: "evaluate" }));
      }
      return;
    }
    if (!isOverlayVisible) return;
    setIsRunningVisualAgent(true);
    setVisualFeedbackText(null);
    try {
      const overlayCanvas = canvasRef.current;
      if (!overlayCanvas) return;
      const composite = document.createElement("canvas");
      const video = videoRef.current;
      if (slideMode || !video) {
        // Slide mode: use just the drawing canvas
        const cr = overlayCanvas.getBoundingClientRect();
        composite.width = cr.width || 640;
        composite.height = cr.height || 360;
        const ctx = composite.getContext("2d");
        if (!ctx) return;
        ctx.fillStyle = "#1e293b";
        ctx.fillRect(0, 0, composite.width, composite.height);
        ctx.drawImage(overlayCanvas, 0, 0, composite.width, composite.height);
      } else {
        // Video mode: composite video frame + drawing
        const vr = video.getBoundingClientRect();
        composite.width = vr.width;
        composite.height = vr.height;
        const ctx = composite.getContext("2d");
        if (!ctx) return;
        ctx.drawImage(video, 0, 0, composite.width, composite.height);
        ctx.drawImage(overlayCanvas, 0, 0, composite.width, composite.height);
      }
      const base64 = composite.toDataURL("image/jpeg", 0.7).split(",")[1] ?? "";
      if (!base64) return;
      const scene = journey?.scene_metadata[currentSceneIndex];
      const res = await fetch(`${backendUrl}/evaluate-visual`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          imageBase64Jpeg: base64,
          sceneDialogue: scene?.dialogue,
          scenePrompt: scene?.prompt,
          task: scene?.task,
          expectedResponse: scene?.expected_response,
        }),
      });
      if (!res.ok) return;
      const { branch, feedbackSentence } = await res.json();
      if (feedbackSentence) setVisualFeedbackText(feedbackSentence);
      if (branch === "correct" || branch === "incorrect") handlePlayFeedback(branch);
    } catch (err) {
      console.error("Visual agent failed", err);
    } finally {
      setIsRunningVisualAgent(false);
    }
  };

  // Voice helpers
  const downsampleTo16kHz = (buffer: Float32Array, inputSampleRate: number) => {
    const ratio = inputSampleRate / 16000;
    const newLength = Math.round(buffer.length / ratio);
    const result = new Float32Array(newLength);
    for (let i = 0; i < result.length; i++) {
      const start = Math.round(i * ratio);
      const end = Math.round((i + 1) * ratio);
      let sum = 0, count = 0;
      for (let j = start; j < end && j < buffer.length; j++) { sum += buffer[j] ?? 0; count++; }
      result[i] = count > 0 ? sum / count : 0;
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

  // Vita Action Dispatcher
  // Extracts tool calls from the voice companion and dispatches UI actions
  const extractAndDispatchToolCalls = useCallback((payload: unknown) => {
    const visit = (node: unknown): void => {
      if (!node || typeof node !== "object") return;
      if (Array.isArray(node)) { node.forEach(visit); return; }
      const obj = node as Record<string, unknown>;

      // Check if this node is a function/tool call
      const name = obj.name as string | undefined;
      const args = (obj.args ?? obj.arguments ?? {}) as Record<string, unknown>;

      if (name && typeof name === "string") {
        console.log(`[VITA ACTION] ${name}`, args);

        switch (name) {
          case "evaluate_spoken_answer": {
            const b = String(args.branch ?? "").toLowerCase();
            const f = String(args.feedback_sentence ?? args.feedbackSentence ?? "").trim();
            if ((b === "correct" || b === "incorrect") && f) {
              setVisualFeedbackText(f);
              setIsWaitingForVoiceEval(false);
              handlePlayFeedback(b as "correct" | "incorrect");
              // Stop mic capture after evaluation (voice session stays alive)
              isVoiceSessionActiveRef.current = false;
              setIsVoiceSessionActive(false);
            }
            break;
          }
          case "navigate_to_scene": {
            const sceneNum = Number(args.scene_number ?? args.sceneNumber ?? 1);
            const idx = Math.max(0, Math.min(sceneNum - 1, (journey?.scene_metadata.length ?? 8) - 1));
            setCurrentSceneIndex(idx);
            setIsOverlayVisible(false); setIsPlayingFeedback(false); setIsPlayingIdle(false);
            setActiveIdleUrl(null); setActiveFeedbackUrl(null); setHasTriggeredCheckpoint(false);
            setVitaStatus(`Going to scene ${sceneNum}`);
            break;
          }
          case "play_video":
            videoRef.current?.play();
            setVitaStatus("Playing");
            break;
          case "pause_video":
            videoRef.current?.pause();
            setVitaStatus("Paused");
            break;
          case "skip_to_next_scene":
            if (journey && currentSceneIndex < journey.scene_metadata.length - 1) {
              setCurrentSceneIndex(currentSceneIndex + 1);
              setHasTriggeredCheckpoint(false);
              setIsOverlayVisible(false); setIsPlayingFeedback(false); setIsPlayingIdle(false);
              setVitaStatus("Next scene");
            }
            break;
          case "go_to_previous_scene":
            if (currentSceneIndex > 0) {
              setCurrentSceneIndex(currentSceneIndex - 1);
              setHasTriggeredCheckpoint(false);
              setIsOverlayVisible(false); setIsPlayingFeedback(false); setIsPlayingIdle(false);
              setVitaStatus("Previous scene");
            }
            break;
          case "restart_journey":
            setCurrentSceneIndex(0); setHasStartedPlayback(false); setIsJourneyComplete(false);
            setIsOverlayVisible(false); setIsPlayingFeedback(false); setIsPlayingIdle(false);
            setCumulativeTime(0);
            setVitaStatus("Restarting journey");
            break;
          case "trigger_visual_evaluation":
            setVitaStatus("Evaluating drawing...");
            void handleInteract();
            break;
          case "open_drawing_tools":
            setActiveAction("draw");
            setIsEraserMode(false);
            setVitaStatus("Drawing mode");
            break;
          case "close_drawing_tools":
            setActiveAction(null);
            setVitaStatus("");
            break;
          case "finish_interaction":
            handleFinishInteraction();
            setVitaStatus("Continuing journey");
            break;
          case "retry_interaction":
            handleRetryInteraction();
            setVitaStatus("Retrying");
            break;
          case "provide_clinical_info": {
            const topic = String(args.topic ?? "");
            const information = String(args.information ?? "");
            if (topic && information) {
              setClinicalOverlay({ topic, information });
              setVitaStatus(`Showing: ${topic}`);
            }
            break;
          }
          case "show_scene_details": {
            const sn = Number(args.scene_number ?? args.sceneNumber ?? currentSceneIndex + 1);
            const meta = journey?.scene_metadata[sn - 1];
            if (meta) {
              setClinicalOverlay({ topic: `Scene ${sn} Details`, information: meta.dialogue || "" });
            }
            break;
          }
          default:
            console.log(`[VITA ACTION] Unhandled: ${name}`);
        }
      }

      // Recurse into children
      for (const key of Object.keys(obj)) {
        if (key !== "name" && key !== "args" && key !== "arguments") visit(obj[key]);
      }
    };
    visit(payload);
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [journey, currentSceneIndex]);

  const stopMicCapture = useCallback(async () => {
    isVoiceSessionActiveRef.current = false;
    setIsVoiceSessionActive(false);
    if (voiceProcessorRef.current) { try { voiceProcessorRef.current.disconnect(); } catch {} voiceProcessorRef.current = null; }
    if (voiceAudioContextRef.current) { try { await voiceAudioContextRef.current.close(); } catch {} voiceAudioContextRef.current = null; }
    if (voiceMicStreamRef.current) { voiceMicStreamRef.current.getTracks().forEach((t) => t.stop()); voiceMicStreamRef.current = null; }
  }, []);

  const stopVoiceSession = useCallback(async () => {
    await stopMicCapture();
    setIsWaitingForVoiceEval(false);
    if (voiceWsRef.current) {
      try { if (voiceWsRef.current.readyState === WebSocket.OPEN) voiceWsRef.current.send(JSON.stringify({ type: "stop" })); } catch {}
      try { voiceWsRef.current.close(); } catch {}
      voiceWsRef.current = null;
    }
    voiceSessionIdRef.current = null;
  }, [stopMicCapture]);

  useEffect(() => { return () => { void stopVoiceSession(); }; }, [stopVoiceSession]);

  // Send context update to Vita when scene changes
  const sendContextUpdate = useCallback(() => {
    const ws = voiceWsRef.current;
    if (!ws || ws.readyState !== WebSocket.OPEN || !journey) return;
    const scene = journey.scene_metadata[currentSceneIndex];
    ws.send(JSON.stringify({
      type: "context_update",
      currentScene: currentSceneIndex + 1,
      sceneDialogue: scene?.dialogue || "",
      scenePrompt: scene?.prompt || "",
      task: scene?.task || null,
      expectedResponse: scene?.expected_response || null,
      isInteractive: scene?.interaction || false,
    }));
  }, [journey, currentSceneIndex]);

  // Auto-send context updates when scene changes while Vita is active
  useEffect(() => {
    if (isVoiceSessionActive && journey) sendContextUpdate();
  }, [currentSceneIndex, isVoiceSessionActive, journey, sendContextUpdate]);

  const startVoiceSession = async () => {
    setVisualFeedbackText(null);
    setVoiceTranscription("");
    setVitaStatus("Connecting...");
    const sessionId = `${Date.now()}_${Math.random().toString(16).slice(2)}`;
    voiceSessionIdRef.current = sessionId;
    const wsProto = voiceAgentUrl.startsWith("https") ? "wss" : "ws";
    const wsHost = voiceAgentUrl.replace(/^https?:\/\//, "");
    const ws = new WebSocket(`${wsProto}://${wsHost}/ws/voice-agent/${sessionId}`);
    ws.binaryType = "arraybuffer";
    voiceWsRef.current = ws;

    let acked = false;
    let ackResolve: (() => void) | null = null;
    const ackPromise = new Promise<void>((resolve) => { ackResolve = resolve; });

    ws.onmessage = (ev) => {
      try {
        const payload = JSON.parse(String(ev.data ?? "{}"));
        if (payload.type === "ack" && payload.event === "start") { acked = true; ackResolve?.(); return; }
        if (payload.type === "error") { console.error("Vita WS error", payload); return; }
        if (payload.inputTranscription) {
          const text = String(payload.inputTranscription.text ?? "");
          if (text) setVoiceTranscription((p) => p + " " + text);
        }
        // Dispatch ALL tool calls from Vita through the action dispatcher
        extractAndDispatchToolCalls(payload);
      } catch {}
    };
    ws.onclose = () => {
      voiceWsRef.current = null;
      isVoiceSessionActiveRef.current = false;
      setIsVoiceSessionActive(false);
      setVitaStatus("");
    };

    await new Promise<void>((resolve, reject) => { ws.onopen = () => resolve(); ws.onerror = () => reject(); });

    // Send full companion context with the start message
    const scene = journey?.scene_metadata[currentSceneIndex];
    if (ws.readyState !== WebSocket.OPEN) return;
    ws.send(JSON.stringify({
      type: "start",
      context: "journey_player",
      sceneDialogue: scene?.dialogue || "",
      scenePrompt: scene?.prompt || "",
      task: scene?.task || null,
      expectedResponse: scene?.expected_response || null,
      currentScene: currentSceneIndex + 1,
      totalScenes: journey?.scene_metadata.length || 8,
      procedure: journey?.procedure || "",
      intensity: journey?.intensity || "",
      patientName: journey?.patient_name || "",
      isInteractive: scene?.interaction || false,
    }));

    try { await Promise.race([ackPromise, new Promise<void>((_, rej) => setTimeout(() => rej(), 3000))]); } catch { void stopVoiceSession(); return; }
    if (!acked) { void stopVoiceSession(); return; }

    const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
    voiceMicStreamRef.current = stream;
    const AudioCtx = window.AudioContext || (window as any).webkitAudioContext;
    const audioCtx = new AudioCtx();
    voiceAudioContextRef.current = audioCtx;
    const source = audioCtx.createMediaStreamSource(stream);
    const processor = audioCtx.createScriptProcessor(4096, 1, 1);
    voiceProcessorRef.current = processor;
    isVoiceSessionActiveRef.current = true;
    setIsVoiceSessionActive(true);
    setVitaStatus("Listening...");

    processor.onaudioprocess = (e) => {
      const sock = voiceWsRef.current;
      if (!sock || sock.readyState !== WebSocket.OPEN || !isVoiceSessionActiveRef.current) return;
      const pcm = floatTo16BitPCM(downsampleTo16kHz(e.inputBuffer.getChannelData(0), audioCtx.sampleRate));
      sock.send(pcm.buffer);
    };
    source.connect(processor);
    processor.connect(audioCtx.destination);
  };

  const currentVideoSrc = isPlayingFeedback && activeFeedbackUrl
    ? activeFeedbackUrl
    : isPlayingIdle && activeIdleUrl
    ? activeIdleUrl
    : journey?.scene_video_urls[currentSceneIndex] ?? "";

  // Error state
  if (errorMessage) {
    return (
      <div className="flex min-h-screen items-center justify-center bg-slate-50">
        <div className="text-center max-w-lg px-8 animate-fade-in">
          <div className="text-6xl mb-4">!</div>
          <p className="text-xl font-semibold text-slate-800 whitespace-pre-line mb-6 font-serif">
            {errorMessage}
          </p>
          <button onClick={() => onBack()} className="neu-button-primary px-8 py-3 text-white font-semibold rounded-xl transition">
            Try Again
          </button>
        </div>
      </div>
    );
  }

  // Loading state
  if (isLoading) {
    return (
      <div className="flex min-h-screen items-center justify-center bg-slate-50">
        <div className="text-center animate-fade-in">
          <div className="animate-spin rounded-full h-16 w-16 border-b-4 border-blue-500 mx-auto mb-6" />
          <p className="text-2xl font-bold text-slate-800 mb-2 font-serif">
            Creating Your Journey
          </p>
          <p className="text-slate-500">Stay tuned while we bring your transformation to life!</p>
        </div>
      </div>
    );
  }

  if (!journey) {
    return (
      <div className="flex min-h-screen items-center justify-center bg-slate-50">
        <div className="text-center animate-fade-in">
          <h1 className="text-2xl font-bold text-slate-800 mb-4">Journey not found</h1>
          <button onClick={() => onBack()} className="neu-button-primary px-6 py-2 text-white rounded-xl">
            Go Home
          </button>
        </div>
      </div>
    );
  }

  return (
    <div className="relative flex flex-col min-h-screen bg-slate-50">
      {/* Header */}
      <header className="relative z-10 w-full px-8 py-4">
        <div className="flex items-center gap-4">
          <button onClick={() => onBack()} className="text-slate-500 hover:text-slate-800">
            <svg width="24" height="24" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2"><path d="M19 12H5M12 19l-7-7 7-7" /></svg>
          </button>
          <span className="text-sm font-semibold text-slate-600">Back to Home</span>
        </div>
      </header>

      {/* Main */}
      <main className="flex-1 flex justify-center px-8 pb-8 gap-12">
        <div className="flex flex-col justify-center w-full max-w-5xl">
          {/* Video Player / Scene Card */}
          <div ref={videoContainerRef} className="relative w-full">
            {slideMode ? (
              /* Slide Mode: Show scene cards when no videos available */
              <div className="w-full rounded-2xl border border-slate-200 aspect-video overflow-hidden relative bg-gradient-to-br from-slate-800 via-slate-900 to-blue-900">
                {/* Avatar backdrop */}
                {journey.avatar_image && (
                  <img src={journey.avatar_image} alt="" className="absolute inset-0 w-full h-full object-contain opacity-15 blur-sm" />
                )}
                {/* Scene content */}
                {hasStartedPlayback && !isJourneyComplete && !isOverlayVisible && (
                  <div className="absolute inset-0 flex flex-col items-center justify-center px-12 text-center animate-fade-in cursor-pointer" onClick={handleSlideAdvance}>
                    <div className="flex items-center gap-3 mb-6">
                      <div className="w-10 h-10 rounded-full bg-blue-500/30 flex items-center justify-center text-blue-300 font-bold text-lg">
                        {currentSceneIndex + 1}
                      </div>
                      <span className="text-blue-300/70 text-xs font-semibold uppercase tracking-wider">
                        Scene {currentSceneIndex + 1} of {journey.scene_metadata.length}
                      </span>
                      {journey.scene_metadata[currentSceneIndex]?.interaction && (
                        <span className="px-2 py-0.5 bg-yellow-500/20 text-yellow-300 text-xs font-bold rounded-full">Interactive</span>
                      )}
                    </div>
                    <p className="text-white text-xl md:text-2xl font-serif leading-relaxed max-w-2xl">
                      "{journey.scene_metadata[currentSceneIndex]?.dialogue}"
                    </p>
                    {journey.scene_metadata[currentSceneIndex]?.task && (
                      <div className="mt-6 glass rounded-xl px-6 py-3 max-w-lg">
                        <p className="text-blue-200 text-sm font-medium">
                          {journey.scene_metadata[currentSceneIndex]?.task}
                        </p>
                      </div>
                    )}
                    <div className="mt-8 flex items-center gap-2 text-slate-400 text-sm">
                      <span>{journey.scene_metadata[currentSceneIndex]?.interaction ? "Click to interact" : "Click to continue"}</span>
                      <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2"><path d="M5 12h14M12 5l7 7-7 7" /></svg>
                    </div>
                  </div>
                )}
              </div>
            ) : (
              /* Video Mode: Normal video player */
              <video
                ref={videoRef}
                src={currentVideoSrc}
                crossOrigin="anonymous"
                controls={false}
                loop={isPlayingIdle}
                onTimeUpdate={handleVideoTimeUpdate}
                onEnded={handleVideoEnded}
                onClick={() => {
                  if (!isOverlayVisible && hasStartedPlayback && !isJourneyComplete) {
                    const v = videoRef.current;
                    if (v) v.paused ? v.play() : v.pause();
                  }
                }}
                className="w-full rounded-2xl border border-slate-200 bg-black aspect-video object-contain cursor-pointer"
              />
            )}

            {/* Play button overlay */}
            {!hasStartedPlayback && !isJourneyComplete && (
              <button onClick={handleStartJourney} className="absolute inset-0 m-auto flex h-28 w-28 items-center justify-center rounded-full bg-white/30 backdrop-blur-sm hover:bg-white/40 transition active:scale-95">
                <svg width="48" height="48" viewBox="0 0 24 24" fill="white" className="ml-1"><path d="M8 5v14l11-7z" /></svg>
              </button>
            )}

            {/* Journey complete overlay */}
            {isJourneyComplete && (
              <div className="absolute inset-0 flex items-center justify-center bg-black/60 backdrop-blur-sm rounded-2xl glass">
                <div className="text-center space-y-6 animate-fade-in">
                  <p className="text-3xl font-bold text-white font-serif">
                    Your transformation journey is complete!
                  </p>
                  <button
                    onClick={() => { setCurrentSceneIndex(0); setHasStartedPlayback(false); setIsJourneyComplete(false); setCumulativeTime(0); }}
                    className="neu-button-primary px-8 py-3 text-white rounded-xl font-semibold transition"
                  >
                    Watch Again
                  </button>
                </div>
              </div>
            )}

            {/* Interaction Overlay */}
            {isOverlayVisible && (
              <div className="pointer-events-none absolute inset-0 rounded-2xl">
                <div className="relative h-full w-full">
                  <canvas
                    ref={canvasRef}
                    className={`pointer-events-auto absolute inset-0 h-full w-full touch-none ${isRunningVisualAgent ? "animate-pulse" : ""}`}
                    onPointerDown={handleCanvasPointerDown}
                    onPointerMove={handleCanvasPointerMove}
                    onPointerUp={handleCanvasPointerUp}
                    onPointerCancel={handleCanvasPointerUp}
                  />

                  {!isFeedbackPhase ? (
                    <div className="pointer-events-auto absolute bottom-4 left-0 right-0 flex items-center justify-between gap-4 px-6">
                      <div className="flex items-center gap-4">
                        {/* Talk button -- connects to persistent Vita companion */}
                        {journey.scene_metadata[currentSceneIndex]?.interaction_mode !== "draw" && (
                          <button
                            onClick={async () => {
                              if (isVoiceSessionActive) {
                                setActiveAction(activeAction === "talk" ? null : "talk");
                              } else {
                                setActiveAction("talk");
                                try { await startVoiceSession(); }
                                catch { setActiveAction(null); setVisualFeedbackText("Vita is unavailable right now. Please try again in a moment."); }
                              }
                            }}
                            className={`flex h-16 w-16 items-center justify-center rounded-full bg-blue-600 text-white shadow-lg transition hover:bg-blue-700 active:scale-95 ${isVoiceSessionActive && activeAction === "talk" ? "ring-2 ring-blue-300 animate-pulse" : ""}`}
                          >
                            <svg width="28" height="28" viewBox="0 0 24 24" fill="currentColor"><path d="M12 14c1.66 0 3-1.34 3-3V5c0-1.66-1.34-3-3-3S9 3.34 9 5v6c0 1.66 1.34 3 3 3z" /><path d="M17 11c0 2.76-2.24 5-5 5s-5-2.24-5-5H5c0 3.53 2.61 6.43 6 6.92V21h2v-3.08c3.39-.49 6-3.39 6-6.92h-2z" /></svg>
                          </button>
                        )}

                        {/* Draw button */}
                        {journey.scene_metadata[currentSceneIndex]?.interaction_mode !== "voice" && (
                          <button
                            onClick={() => { setActiveAction(activeAction === "draw" ? null : "draw"); setIsEraserMode(false); }}
                            className={`flex h-16 w-16 items-center justify-center rounded-full bg-purple-600 text-white shadow-lg transition hover:bg-purple-700 active:scale-95 ${activeAction === "draw" ? "ring-2 ring-purple-300" : ""}`}
                          >
                            <svg width="28" height="28" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2"><path d="M12 19l7-7 3 3-7 7-3-3z" /><path d="M18 13l-1.5-7.5L2 2l3.5 14.5L13 18l5-5z" /></svg>
                          </button>
                        )}

                        {/* Drawing tools */}
                        {activeAction === "draw" && (
                          <div className="pointer-events-auto glass rounded-xl shadow-lg p-2 flex items-center gap-2">
                            {["#FF0000", "#FF6B00", "#FFD700", "#00FF00", "#0000FF", "#8B00FF", "#000000", "#FFFFFF"].map((c) => (
                              <button key={c} onClick={() => { setSelectedColor(c); setIsEraserMode(false); }} className={`h-6 w-6 rounded-md ${selectedColor === c && !isEraserMode ? "ring-2 ring-blue-400 scale-110" : ""} ${c === "#FFFFFF" ? "border border-gray-300" : ""}`} style={{ backgroundColor: c }} />
                            ))}
                            <div className="h-5 w-px bg-gray-300" />
                            <button onClick={() => setIsEraserMode(!isEraserMode)} className={`p-1.5 rounded-lg ${isEraserMode ? "bg-blue-500 text-white" : "bg-gray-100 text-gray-700"}`}>
                              <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2"><path d="M20 20H7L3 16l5-5 6 6" /><path d="M12 8l5 5-5 5-5-5 5-5z" /></svg>
                            </button>
                            <button
                              onClick={async () => { setActiveAction(null); await handleInteract(); }}
                              className="px-3 py-1 rounded-lg bg-green-500 text-white text-xs font-bold hover:bg-green-600"
                            >
                              Done
                            </button>
                          </div>
                        )}

                        {/* Vita active indicator at checkpoint */}
                        {isVoiceSessionActive && activeAction === "talk" && (
                          <div className="flex items-center gap-2 bg-blue-600/20 backdrop-blur-sm px-3 py-1.5 rounded-full">
                            <div className="w-2 h-2 bg-blue-400 rounded-full animate-pulse" />
                            <span className="text-white text-xs font-medium">Vita is listening</span>
                          </div>
                        )}
                      </div>

                      {isWaitingForVoiceEval && <span className="text-xs text-white/80 animate-pulse">Evaluating...</span>}
                    </div>
                  ) : (
                    /* Feedback phase */
                    <div className="pointer-events-auto absolute bottom-4 right-4 flex flex-col items-end gap-3 px-4">
                      {visualFeedbackText && (
                        <div className="max-w-md rounded-2xl glass px-6 py-4 text-base font-semibold text-slate-800 shadow-xl animate-fade-in">
                          {journey.avatar_image && (
                            <div className="flex items-center gap-3 mb-2">
                              <div className="w-10 h-10 rounded-full overflow-hidden border-2 border-white shadow-md">
                                <img src={journey.avatar_image} alt="" className="w-full h-full object-cover" />
                              </div>
                              {journey.patient_name && <span className="text-xs text-slate-500">{journey.patient_name}</span>}
                            </div>
                          )}
                          {visualFeedbackText}
                        </div>
                      )}
                      <div className="flex items-center gap-2">
                        {currentFeedbackBranch === "incorrect" && (
                          <button onClick={handleRetryInteraction} className="rounded-xl bg-white px-4 py-2 text-xs font-semibold text-slate-800 shadow-md hover:bg-slate-50">
                            Try Again
                          </button>
                        )}
                        <button onClick={handleFinishInteraction} className="neu-button-primary rounded-xl px-4 py-2 text-xs font-semibold text-white shadow-md transition">
                          Continue Journey
                        </button>
                      </div>
                    </div>
                  )}
                </div>
              </div>
            )}
          </div>

          {/* Timeline */}
          <div className="mt-4 w-full">
            <div className="relative h-1 w-full rounded-full bg-slate-200">
              <div className="absolute inset-y-0 left-0 rounded-full bg-blue-600 transition-all duration-300" style={{
                width: slideMode
                  ? `${journey.scene_metadata.length > 0 ? ((currentSceneIndex + (isJourneyComplete ? 1 : 0)) / journey.scene_metadata.length) * 100 : 0}%`
                  : totalDuration ? `${(cumulativeTime / totalDuration) * 100}%` : "0%"
              }} />
            </div>
            <div className="mt-1 flex justify-between text-[10px] font-medium text-slate-400">
              {slideMode ? (
                <>
                  <span>Scene {currentSceneIndex + 1}</span>
                  <span>{journey.scene_metadata.length} scenes</span>
                </>
              ) : (
                <>
                  <span>{formatTime(cumulativeTime)}</span>
                  <span>{formatTime(totalDuration)}</span>
                </>
              )}
            </div>
          </div>

          {/* Journey Info */}
          <div className="mt-6 neu-card-white p-6">
            <div className="flex items-center justify-between mb-3">
              <h2 className="text-2xl font-bold text-slate-800 font-serif">
                {journey.title}
              </h2>
              {journey.procedure && (
                <span className="px-3 py-1 bg-blue-50 text-blue-600 rounded-full text-xs font-semibold">
                  {journey.procedure.replace("_", " ")}
                </span>
              )}
            </div>
            <p className="text-slate-600 text-sm leading-relaxed">{journey.description}</p>
            {journey.skills && journey.skills.length > 0 && (
              <div className="flex gap-2 mt-3">
                {journey.skills.map((skill, i) => (
                  <span key={i} className="px-3 py-1 bg-slate-100 text-slate-600 rounded-full text-xs font-medium">
                    {skill}
                  </span>
                ))}
              </div>
            )}
          </div>
        </div>

        {/* Persistent Vita Companion Button */}
        <div className="fixed bottom-6 right-6 z-50 flex flex-col items-end gap-2">
          {/* Vita status text */}
          {vitaStatus && (
            <div className="glass rounded-xl px-4 py-2 shadow-lg text-sm text-slate-700 font-medium animate-fade-in max-w-xs">
              {vitaStatus}
            </div>
          )}

          {/* Vita transcription */}
          {isVoiceSessionActive && voiceTranscription && (
            <div className="bg-slate-900/90 backdrop-blur-sm rounded-xl px-4 py-2 shadow-lg text-sm text-white/80 max-w-xs animate-fade-in">
              <span className="text-blue-300 font-semibold text-xs uppercase tracking-wider">You said:</span>
              <p className="mt-0.5 text-xs">{voiceTranscription.trim().slice(-120)}</p>
            </div>
          )}

          {/* Main Vita button */}
          <button
            onClick={async () => {
              if (isVoiceSessionActive) {
                await stopVoiceSession();
                setVitaStatus("");
              } else {
                try {
                  await startVoiceSession();
                } catch (err) {
                  console.error("[VITA] Failed to start:", err);
                  setVitaStatus("Vita is unavailable");
                  setTimeout(() => setVitaStatus(""), 3000);
                }
              }
            }}
            className={`group relative flex items-center justify-center w-16 h-16 rounded-full shadow-2xl transition-all hover:scale-110 active:scale-95 ${
              isVoiceSessionActive
                ? "bg-gradient-to-br from-blue-500 to-purple-600 ring-4 ring-blue-300/50"
                : "bg-gradient-to-br from-slate-800 to-slate-900 hover:from-blue-600 hover:to-purple-600"
            }`}
          >
            {/* Pulse ring when active */}
            {isVoiceSessionActive && (
              <div className="absolute inset-0 rounded-full bg-blue-400/30 animate-ping" />
            )}

            {/* Mic icon */}
            <svg width="28" height="28" viewBox="0 0 24 24" fill="white" className="relative z-10">
              {isVoiceSessionActive ? (
                <>
                  <path d="M12 14c1.66 0 3-1.34 3-3V5c0-1.66-1.34-3-3-3S9 3.34 9 5v6c0 1.66 1.34 3 3 3z" />
                  <path d="M17 11c0 2.76-2.24 5-5 5s-5-2.24-5-5H5c0 3.53 2.61 6.43 6 6.92V21h2v-3.08c3.39-.49 6-3.39 6-6.92h-2z" />
                </>
              ) : (
                <>
                  <path d="M12 14c1.66 0 3-1.34 3-3V5c0-1.66-1.34-3-3-3S9 3.34 9 5v6c0 1.66 1.34 3 3 3z" opacity="0.7" />
                  <path d="M17 11c0 2.76-2.24 5-5 5s-5-2.24-5-5H5c0 3.53 2.61 6.43 6 6.92V21h2v-3.08c3.39-.49 6-3.39 6-6.92h-2z" opacity="0.7" />
                </>
              )}
            </svg>

            {/* Label */}
            <span className="absolute -top-8 bg-slate-900 text-white text-xs font-semibold px-3 py-1 rounded-lg opacity-0 group-hover:opacity-100 transition-opacity whitespace-nowrap">
              {isVoiceSessionActive ? "Vita is listening" : "Talk to Vita"}
            </span>
          </button>

          {/* Submit / Evaluate button during voice interaction at checkpoint */}
          {isVoiceSessionActive && isOverlayVisible && !isFeedbackPhase && (
            <button
              onClick={() => {
                void stopMicCapture();
                setIsWaitingForVoiceEval(true);
                setVitaStatus("Evaluating your answer...");
                if (voiceWsRef.current?.readyState === WebSocket.OPEN) {
                  voiceWsRef.current.send(JSON.stringify({ type: "evaluate" }));
                }
              }}
              className="neu-button-primary px-4 py-2 text-white text-sm font-bold rounded-xl shadow-lg transition animate-fade-in"
            >
              Submit Answer
            </button>
          )}
        </div>

        {/* Clinical Info Overlay (triggered by Vita) */}
        {clinicalOverlay && (
          <div className="fixed inset-0 bg-black/40 flex items-center justify-center z-40" onClick={() => setClinicalOverlay(null)}>
            <div className="neu-card-white max-w-lg w-full mx-4 p-8 shadow-2xl animate-fade-in" onClick={(e) => e.stopPropagation()}>
              <div className="flex items-center justify-between mb-4">
                <h3 className="text-lg font-bold text-slate-800 font-serif">
                  {clinicalOverlay.topic}
                </h3>
                <button onClick={() => setClinicalOverlay(null)} className="text-slate-400 hover:text-slate-700">
                  <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2"><line x1="18" y1="6" x2="6" y2="18" /><line x1="6" y1="6" x2="18" y2="18" /></svg>
                </button>
              </div>
              <p className="text-slate-600 text-sm leading-relaxed whitespace-pre-line">{clinicalOverlay.information}</p>
              <div className="mt-4 pt-4 border-t border-slate-100 text-xs text-slate-400">
                Provided by Vita, your AI design companion. Always consult your surgeon for personalized advice.
              </div>
            </div>
          </div>
        )}

        {/* Sidebar: More Journeys */}
        {allJourneys.filter((j) => j.journey_id !== journey_id).length > 0 && (
          <aside className="w-72 flex-shrink-0 self-start pt-12">
            <h3 className="text-lg font-bold text-slate-800 mb-4 font-serif">
              More Journeys
            </h3>
            <div className="space-y-4">
              {allJourneys.filter((j) => j.journey_id !== journey_id).slice(0, 5).map((j) => (
                <div key={j.journey_id} onClick={() => { console.log("Navigate to journey:", j.journey_id); }} className="cursor-pointer group flex gap-3">
                  <div className="relative w-20 h-14 rounded-lg overflow-hidden bg-slate-200 flex-shrink-0">
                    <video src={j.scene_1_url} muted playsInline className="w-full h-full object-cover" onLoadedMetadata={(e) => { (e.target as HTMLVideoElement).currentTime = 0.1; }} />
                  </div>
                  <div>
                    <h4 className="text-xs font-semibold text-slate-800 line-clamp-2 group-hover:text-blue-600 transition">{j.title}</h4>
                    <p className="text-[10px] text-slate-400 line-clamp-1">{j.procedure?.replace("_", " ")}</p>
                  </div>
                </div>
              ))}
            </div>
          </aside>
        )}
      </main>
    </div>
  );
}
