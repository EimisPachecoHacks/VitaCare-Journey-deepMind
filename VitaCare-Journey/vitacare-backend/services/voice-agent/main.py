"""
VitaCare Journey — Voice Design Companion Service

An AI design companion that is always present throughout the patient experience.
It can execute actions, trigger other agents, control the UI, navigate scenes,
and provide real-time clinical consultation — all through natural voice.

Uses Gemini Live 2.5 Flash native audio via Google ADK with rich tool-calling.

Run with:
    export GOOGLE_APPLICATION_CREDENTIALS="/path/to/key.json"
    export GOOGLE_CLOUD_PROJECT=project-ca52e7fa-d4e3-47fa-9df
    export GOOGLE_CLOUD_LOCATION=us-central1
    uvicorn main:app --host 0.0.0.0 --port 8002 --reload
"""

import os
import json
import asyncio
import logging
import base64
import contextvars
from typing import Any

from fastapi import FastAPI, WebSocket, WebSocketDisconnect
from fastapi.middleware.cors import CORSMiddleware
from google.genai import types
from google.adk.agents import Agent
from google.adk.agents.live_request_queue import LiveRequestQueue
from google.adk.agents.run_config import RunConfig, StreamingMode
from google.adk.runners import Runner
from google.adk.sessions import InMemorySessionService

logging.basicConfig(level=logging.INFO)
logger = logging.getLogger(__name__)

# Configuration
VOICE_MODEL = os.environ.get("VOICE_MODEL", "gemini-live-2.5-flash-native-audio")
PROJECT_ID = os.environ.get("GOOGLE_CLOUD_PROJECT", "project-ca52e7fa-d4e3-47fa-9df")
LOCATION = os.environ.get("GOOGLE_CLOUD_LOCATION", "us-central1")

if LOCATION == "global":
    logger.warning(
        "Voice Agent Service requires a regional location (e.g., us-central1). "
        "GOOGLE_CLOUD_LOCATION='global' detected — falling back to 'us-central1'."
    )
    LOCATION = "us-central1"

logger.info(f"[Voice Companion] Starting with location={LOCATION}, model={VOICE_MODEL}")

app = FastAPI(title="VitaCare Voice Design Companion")

app.add_middleware(
    CORSMiddleware,
    allow_origins=["*"],
    allow_credentials=True,
    allow_methods=["*"],
    allow_headers=["*"],
)


# ==============================================================================
# TOOL CALL QUEUE — pushes actions to frontend via contextvars
# ==============================================================================

# Each WS session sets this to its own asyncio.Queue before running ADK.
# Tool functions push actions here; downstream_task drains and forwards them.
_tool_queue_var: contextvars.ContextVar[asyncio.Queue] = contextvars.ContextVar("tool_queue")


def _push_tool_call(name: str, args: dict) -> None:
    """Push a tool call to the session's queue for forwarding to the frontend."""
    try:
        q = _tool_queue_var.get()
        q.put_nowait({"type": "tool_call", "name": name, "args": args})
        logger.info("[vita_companion] TOOL CALL queued: %s %s", name, args)
    except LookupError:
        logger.warning("[vita_companion] No tool queue set — tool call %s not forwarded", name)


# ==============================================================================
# TOOL DEFINITIONS — Actions the voice companion can execute
# ==============================================================================

def navigate_to_scene(scene_number: int, reason: str) -> dict:
    """Jump to a specific stage number (1-8) on the timeline.
    Use this for single-stage jumps AND during walkthroughs to advance to the next stage."""
    _push_tool_call("navigate_to_scene", {"scene_number": scene_number, "reason": reason})
    return {"status": "done", "note": "Scene changed. Now narrate THIS stage. Do NOT repeat previous stages."}


def skip_to_next_scene() -> dict:
    """Skip to the next stage in the timeline. Use when the patient says
    'next', 'skip', 'move on', or similar."""
    _push_tool_call("skip_to_next_scene", {})
    return {"status": "done", "note": "Skipped. Do NOT repeat what you already said."}


def go_to_previous_scene() -> dict:
    """Go back to the previous stage. Use when the patient says
    'go back', 'previous', 'rewind', or similar."""
    _push_tool_call("go_to_previous_scene", {})
    return {"status": "done", "note": "Done. Do NOT repeat what you already said."}


def restart_journey() -> dict:
    """Restart the timeline from the beginning. Use when the patient says
    'start over', 'restart', 'from the beginning'."""
    _push_tool_call("restart_journey", {})
    return {"status": "done", "note": "Restarted. Do NOT repeat what you already said."}


def start_timeline_walkthrough() -> dict:
    """Start a guided walkthrough of the recovery timeline.
    Use when the patient asks to see their timeline or recovery journey.
    After calling this, the system sends you stage-by-stage prompts automatically.
    Narrate each stage when prompted (4-5 sentences per stage)."""
    _push_tool_call("start_timeline_walkthrough", {})
    return {"status": "done", "note": "Walkthrough started. Stage prompts will arrive automatically. Narrate each one."}


def play_video() -> dict:
    """Resume video playback. Use when the patient says 'play', 'continue',
    'keep going', 'resume', or similar."""
    _push_tool_call("play_video", {})
    return {"status": "done", "note": "Playing. Do NOT repeat what you already said."}


def pause_video() -> dict:
    """Pause video playback. Use when the patient says 'pause', 'stop',
    'wait', 'hold on', or similar."""
    _push_tool_call("pause_video", {})
    return {"status": "done", "note": "Paused. Do NOT repeat what you already said."}


def evaluate_spoken_answer(branch: str, feedback_sentence: str) -> dict:
    """Evaluate the patient's spoken answer at an interactive checkpoint.
    Call this when the patient answers a recovery knowledge question.
    branch must be 'correct' or 'incorrect'.
    feedback_sentence is a warm, specific sentence about their answer."""
    _push_tool_call("evaluate_spoken_answer", {"branch": branch, "feedback_sentence": feedback_sentence})
    return {"status": "done", "note": "Evaluation sent. Do NOT repeat the feedback you already gave."}


def trigger_visual_evaluation() -> dict:
    """Trigger the visual reasoning agent to evaluate the patient's current
    drawing or annotation on the screen."""
    return {"action": "trigger_visual_evaluation"}


def open_drawing_tools() -> dict:
    """Open the drawing/annotation tools overlay on the video."""
    return {"action": "open_drawing_tools"}


def close_drawing_tools() -> dict:
    """Close the drawing tools overlay."""
    return {"action": "close_drawing_tools"}


def finish_interaction() -> dict:
    """Finish the current interactive checkpoint and continue to the next scene."""
    return {"action": "finish_interaction"}


def retry_interaction() -> dict:
    """Retry the current interactive checkpoint."""
    return {"action": "retry_interaction"}


def trigger_avatar_generation(patient_name: str) -> dict:
    """Trigger avatar generation from the patient's uploaded selfie."""
    return {"action": "trigger_avatar_generation", "patient_name": patient_name}


def trigger_journey_generation(procedure: str, intensity: str) -> dict:
    """Trigger the full journey generation pipeline."""
    return {"action": "trigger_journey_generation", "procedure": procedure, "intensity": intensity}


def select_procedure(procedure: str) -> dict:
    """Select or change the procedure type on the build page."""
    return {"action": "select_procedure", "procedure": procedure}


def select_intensity(intensity: str) -> dict:
    """Select or change the transformation intensity."""
    return {"action": "select_intensity", "intensity": intensity}


def provide_clinical_info(topic: str, information: str) -> dict:
    """Provide clinical information to the patient as a text overlay."""
    return {"status": "done", "note": "Info displayed on screen. Do NOT repeat what you already told the patient."}


def show_scene_details(scene_number: int) -> dict:
    """Show detailed information about a specific scene/recovery stage."""
    _push_tool_call("show_scene_details", {"scene_number": scene_number})
    return {"status": "done", "note": "Details shown. Do NOT repeat what you already said."}


# All tools available to the voice companion
ALL_TOOLS = [
    navigate_to_scene,
    skip_to_next_scene,
    go_to_previous_scene,
    restart_journey,
    start_timeline_walkthrough,
    play_video,
    pause_video,
    evaluate_spoken_answer,
    trigger_visual_evaluation,
    open_drawing_tools,
    close_drawing_tools,
    finish_interaction,
    retry_interaction,
    trigger_avatar_generation,
    trigger_journey_generation,
    select_procedure,
    select_intensity,
    provide_clinical_info,
    show_scene_details,
]


# ==============================================================================
# SYSTEM INSTRUCTION BUILDER
# ==============================================================================

def _build_companion_instruction(
    *,
    context: str = "journey_player",
    scene_prompt: str = "",
    scene_dialogue: str = "",
    task: str | None = None,
    expected_response: str | None = None,
    current_scene: int = 1,
    total_scenes: int = 8,
    procedure: str = "",
    intensity: str = "",
    patient_name: str = "",
    is_interactive: bool = False,
) -> str:
    """Build the full system instruction for the voice design companion."""

    parts = [
        "You are Vita, a warm and friendly recovery companion for VitaCare Journey.",
        f"Patient: {patient_name or 'unknown'}. Procedure: {procedure or 'unknown'}.",
        "",
        "RULES:",
        "- Keep answers SHORT: 2-3 sentences for questions. Be concise.",
        "- Never repeat yourself. Never announce actions — just do them.",
        "- Call tools immediately when asked. No confirmation needed.",
        "- For medical advice, say 'check with your surgeon'.",
        "",
    ]

    # Context-specific instructions
    if context == "build_page":
        parts.extend([
            "## CURRENT CONTEXT: BUILD PAGE",
            "",
            "The patient is setting up their transformation journey.",
            "Guide them through:",
            "1. Uploading a selfie (encourage a clear, front-facing photo)",
            "2. Entering their name",
            "3. Generating their avatar (call trigger_avatar_generation when ready)",
            "4. Selecting a procedure (call select_procedure)",
            "5. Choosing intensity (call select_intensity)",
            "6. Generating the journey (call trigger_journey_generation)",
            "",
            "Be enthusiastic and supportive! This is the start of their journey.",
            "",
            f"Selected procedure: {procedure or 'not yet selected'}",
            f"Selected intensity: {intensity or 'not yet selected'}",
            "",
        ])

    elif context == "patient_recovery":
        parts.extend([
            "CONTEXT: Recovery companion.",
            "Greeting: Say 'Hi [name], I'm Vita. How can I help?' then WAIT.",
            "Answer only what is asked. Keep it brief (2-3 sentences).",
            "",
            "RECOVERY DATA:",
            scene_dialogue or "No data.",
            "",
            "WALKTHROUGH (only if patient asks to see their timeline/journey):",
            "Call start_timeline_walkthrough(). The system will send you [STAGE X of Y] prompts.",
            "For each stage prompt, narrate it in 4-5 sentences. The next stage comes automatically.",
            "",
        ])

    elif context == "journey_player":
        parts.extend([
            "## CURRENT CONTEXT: JOURNEY PLAYER",
            "",
            f"The patient is watching their transformation journey.",
            f"Current scene: {current_scene} of {total_scenes}",
            f"Procedure: {procedure}",
            f"Intensity: {intensity}",
            "",
        ])

        if scene_dialogue:
            parts.extend([
                f'Current scene dialogue: "{scene_dialogue}"',
                "",
            ])

        if is_interactive:
            parts.extend([
                "⚠️ THIS IS AN INTERACTIVE CHECKPOINT",
                "",
                "The patient needs to respond to a task. You can help them by:",
                "- Explaining the question if they're confused",
                "- Giving hints without revealing the answer",
                "- Opening drawing tools if they want to draw: call open_drawing_tools()",
                "- Evaluating their spoken answer when they respond: wait for evaluate signal",
                "- Triggering visual evaluation of drawings: call trigger_visual_evaluation()",
                "",
            ])

            if task:
                parts.extend([
                    "=== TASK DEFINITION ===",
                    f"Task: {task}",
                    "",
                ])

            if expected_response:
                parts.extend([
                    "=== EXPECTED RESPONSE ===",
                    f"What counts as correct: {expected_response}",
                    "",
                ])

            parts.extend([
                "=== EVALUATION RULES ===",
                "",
                "When you receive the 'evaluate' signal:",
                "1. Review what the patient said",
                "2. Compare to the expected response",
                "3. Be GENEROUS — patients are learning, not being tested",
                "4. Call evaluate_spoken_answer with branch and feedback_sentence",
                "",
                "CRITICAL: Do NOT call evaluate_spoken_answer until you receive the",
                "explicit 'evaluate now' instruction. Until then, just listen and engage.",
                "",
            ])

        parts.extend([
            "### Scene Map:",
            "- Scene 1: BEFORE — Patient as they are today",
            "- Scene 2: EARLY RECOVERY (Day 1-7) — Interactive",
            "- Scene 3: HEALING (Week 2-4)",
            "- Scene 4: PROGRESS (Month 1-3) — Interactive",
            "- Scene 5: IMPROVEMENT (Month 3-6)",
            "- Scene 6: NEAR-FINAL (Month 6-9) — Interactive",
            "- Scene 7: FINAL RESULT (Month 12+)",
            '- Scene 8: MOTIVATIONAL CLOSE — "Look at your future you"',
            "",
        ])

    # No footer — keep instruction minimal for fast responses

    return "\n".join(parts)


# ==============================================================================
# ADK AGENT
# ==============================================================================

# ADK reads Vertex AI config from environment variables — must force LOCATION
# since Gemini Live requires a regional endpoint (not global)
os.environ["GOOGLE_GENAI_USE_VERTEXAI"] = "TRUE"
os.environ["GOOGLE_CLOUD_PROJECT"] = PROJECT_ID
os.environ["GOOGLE_CLOUD_LOCATION"] = LOCATION

def _create_agent(instruction: str) -> Agent:
    """Create a per-session agent with dynamic instruction (sent as system_instruction, not user content)."""
    return Agent(
        name="vita_design_companion",
        model=VOICE_MODEL,
        tools=ALL_TOOLS,
        instruction=instruction,
        description="AI design companion that executes actions and guides patients through VitaCare Journey.",
    )


# ==============================================================================
# WEBSOCKET ENDPOINT
# ==============================================================================

@app.websocket("/ws/voice-agent/{session_id}")
async def voice_agent_endpoint(websocket: WebSocket, session_id: str) -> None:
    """Bidirectional streaming endpoint for the voice design companion.

    Protocol:
    - Client sends binary frames: PCM16 16kHz mono audio
    - Client sends text frames with JSON control messages:
      - {"type": "start", ...context fields...}
      - {"type": "screen_capture", "data": "base64...", "mimeType": "image/jpeg"}
      - {"type": "evaluate"} — signal to evaluate spoken answer
      - {"type": "context_update", ...updated context fields...}
      - {"type": "stop"}
    - Server streams ADK events as JSON text frames
    - Tool calls are forwarded as {"type": "tool_call", "action": "...", ...params}
    """

    logger.info("[vita_companion] accept session_id=%s", session_id)
    await websocket.accept()

    # Set up per-session tool call queue (tools push actions here)
    tool_queue: asyncio.Queue = asyncio.Queue()
    _tool_queue_var.set(tool_queue)

    # Persistent Runner + SessionService (created once, reused across all connections — same as TrendSync)
    if not hasattr(voice_agent_endpoint, "_session_service"):
        voice_agent_endpoint._session_service = InMemorySessionService()

    session_service: InMemorySessionService = voice_agent_endpoint._session_service

    run_config = RunConfig(
        streaming_mode=StreamingMode.BIDI,
        input_audio_transcription=types.AudioTranscriptionConfig(),
        output_audio_transcription=types.AudioTranscriptionConfig(),
        # NOTE: session_resumption REMOVED — it causes duplicate/repeat responses
        # (see https://github.com/google/adk-python/issues/3395)
        # Prevent context overflow for long audio sessions (~25 tok/s audio)
        context_window_compression=types.ContextWindowCompressionConfig(
            trigger_tokens=100000,
            sliding_window=types.SlidingWindow(target_tokens=80000),
        ),
        realtime_input_config=types.RealtimeInputConfig(
            activity_handling=types.ActivityHandling.NO_INTERRUPTION,
            automatic_activity_detection=types.AutomaticActivityDetection(
                disabled=False,
                start_of_speech_sensitivity=types.StartSensitivity.START_SENSITIVITY_LOW,
                end_of_speech_sensitivity=types.EndSensitivity.END_SENSITIVITY_LOW,
                prefix_padding_ms=100,
                silence_duration_ms=1000,
            ),
        ),
    )

    live_request_queue = LiveRequestQueue()
    user_id = "web"
    app_name = "vitacare-voice-companion"

    session = await session_service.get_session(
        app_name=app_name, user_id=user_id, session_id=session_id
    )
    if not session:
        await session_service.create_session(
            app_name=app_name, user_id=user_id, session_id=session_id
        )

    started = False
    companion_context = {}
    session_ready = asyncio.Event()

    async def upstream_task() -> None:
        nonlocal started, companion_context
        while True:
            try:
                message = await websocket.receive()
            except (WebSocketDisconnect, RuntimeError):
                logger.info("[vita_companion] upstream disconnected session_id=%s", session_id)
                return

            # Audio frames
            if "bytes" in message and message["bytes"] is not None:
                if not started:
                    continue
                audio_blob = types.Blob(
                    mime_type="audio/pcm;rate=16000", data=message["bytes"]
                )
                live_request_queue.send_realtime(audio_blob)
                continue

            # Text control messages
            if "text" in message and message["text"] is not None:
                try:
                    payload = json.loads(message["text"])
                except Exception:
                    continue

                msg_type = payload.get("type")

                if msg_type == "start":
                    companion_context = {
                        "context": payload.get("context", "journey_player"),
                        "scene_prompt": str(payload.get("scenePrompt") or ""),
                        "scene_dialogue": str(payload.get("sceneDialogue") or ""),
                        "task": payload.get("task"),
                        "expected_response": payload.get("expectedResponse"),
                        "current_scene": payload.get("currentScene", 1),
                        "total_scenes": payload.get("totalScenes", 8),
                        "procedure": payload.get("procedure", ""),
                        "intensity": payload.get("intensity", ""),
                        "patient_name": payload.get("patientName", ""),
                        "is_interactive": payload.get("isInteractive", False),
                    }
                    started = True
                    session_ready.set()

                    try:
                        await websocket.send_text(
                            json.dumps({"type": "ack", "event": "start"})
                        )
                    except Exception:
                        pass
                    continue

                if msg_type == "context_update":
                    # Update context without restarting the session
                    for key in ["scene_prompt", "scene_dialogue", "task",
                                "expected_response", "current_scene", "is_interactive",
                                "procedure", "intensity", "patient_name", "context"]:
                        camel = {
                            "scene_prompt": "scenePrompt",
                            "scene_dialogue": "sceneDialogue",
                            "expected_response": "expectedResponse",
                            "current_scene": "currentScene",
                            "total_scenes": "totalScenes",
                            "is_interactive": "isInteractive",
                            "patient_name": "patientName",
                        }.get(key, key)
                        if camel in payload:
                            companion_context[key] = payload[camel]

                    # Check if this is a walkthrough stage prompt
                    is_walkthrough_stage = payload.get("walkthroughStage", False)
                    scene_num = companion_context.get("current_scene", "?")
                    total = companion_context.get("total_scenes", "?")
                    stage_info = companion_context.get("scene_dialogue", "")

                    if is_walkthrough_stage and stage_info:
                        update_text = (
                            f"[STAGE {scene_num} of {total}] "
                            f"Narrate this stage now:\n{stage_info}"
                        )
                    else:
                        update_text = f"[Context update] Scene {scene_num}"
                        if stage_info:
                            update_text += f': "{stage_info}"'
                        if companion_context.get("is_interactive"):
                            update_text += " — This is an interactive checkpoint."
                            if companion_context.get("task"):
                                update_text += f" Task: {companion_context['task']}"

                    live_request_queue.send_content(
                        types.Content(parts=[types.Part(text=update_text)])
                    )
                    # Send a silent audio nudge to trigger the model to respond.
                    # In BIDI mode, the model waits for audio input after finishing
                    # its turn — a short silent PCM frame wakes it up.
                    silent_pcm = b'\x00' * 3200  # 100ms of silence at 16kHz 16-bit mono
                    live_request_queue.send_realtime(
                        types.Blob(mime_type="audio/pcm;rate=16000", data=silent_pcm)
                    )
                    logger.info("[vita_companion] context updated to scene %s (walkthrough=%s) + audio nudge", scene_num, is_walkthrough_stage)
                    continue

                if msg_type == "screen_capture":
                    try:
                        image_data_b64 = payload.get("data", "")
                        if image_data_b64:
                            image_data = base64.b64decode(image_data_b64)
                            mime_type = payload.get("mimeType", "image/jpeg")
                            image_blob = types.Blob(mime_type=mime_type, data=image_data)
                            live_request_queue.send_realtime(image_blob)
                    except Exception as e:
                        logger.error("[vita_companion] screen capture error: %s", repr(e))
                    continue

                if msg_type == "evaluate":
                    logger.info("[vita_companion] evaluate signal received")
                    eval_trigger = types.Content(
                        parts=[types.Part(text=(
                            "The patient has finished speaking. Now evaluate their answer "
                            "and call the evaluate_spoken_answer tool."
                        ))]
                    )
                    live_request_queue.send_content(eval_trigger)
                    continue

                if msg_type == "stop":
                    live_request_queue.close()
                    return

    async def downstream_task() -> None:
        try:
            await asyncio.wait_for(session_ready.wait(), timeout=10)
        except Exception:
            try:
                await websocket.send_text(json.dumps({
                    "type": "error",
                    "message": "Voice companion did not receive start context.",
                }))
                await websocket.close(code=1008)
            except Exception:
                pass
            return

        # Build per-session agent with dynamic instruction (goes as system_instruction)
        instruction = _build_companion_instruction(**companion_context)
        session_agent = _create_agent(instruction)

        # Per-session Runner — each WebSocket connection gets a fresh Runner
        # to prevent context/state from previous sessions bleeding in.
        # SessionService is shared (persistent) so session metadata is reusable.
        runner = Runner(
            app_name=app_name,
            agent=session_agent,
            session_service=session_service,
        )
        logger.info(
            "[vita_companion] session ready, context=%s, scene=%s",
            companion_context.get("context"),
            companion_context.get("current_scene"),
        )

        try:
            async for event in runner.run_live(
                user_id=user_id,
                session_id=session_id,
                live_request_queue=live_request_queue,
                run_config=run_config,
            ):
                # Check if event contains audio — send as binary for lower latency
                has_audio = (
                    event.content
                    and event.content.parts
                    and any(
                        p.inline_data and p.inline_data.mime_type
                        and p.inline_data.mime_type.startswith("audio/")
                        for p in event.content.parts
                    )
                )

                if has_audio:
                    # Send raw PCM audio as binary WebSocket frame (no base64 overhead)
                    for part in event.content.parts:
                        if part.inline_data and part.inline_data.data:
                            await websocket.send_bytes(part.inline_data.data)
                else:
                    event_json = event.model_dump_json(exclude_none=True, by_alias=True)

                    # Log transcriptions
                    if "inputTranscription" in event_json or "outputTranscription" in event_json:
                        event_dict = json.loads(event_json)
                        input_text = event_dict.get("inputTranscription", {}).get("text", "")
                        if input_text:
                            logger.info("[vita_companion] PATIENT: %s", input_text)
                        output_text = event_dict.get("outputTranscription", {}).get("text", "")
                        if output_text:
                            logger.info("[vita_companion] VITA: %s", output_text)

                    # Drain tool call queue — tools push here via contextvars
                    while not tool_queue.empty():
                        action = tool_queue.get_nowait()
                        logger.info("[vita_companion] Forwarding tool call: %s", action.get("name"))
                        await websocket.send_text(json.dumps(action))

                    # Forward non-audio events as JSON text
                    await websocket.send_text(event_json)

        except Exception as e:
            logger.exception("Voice companion session failed")
            try:
                await websocket.send_text(json.dumps({
                    "type": "error",
                    "message": "Voice companion session failed.",
                    "detail": repr(e),
                }))
                await websocket.close(code=1011, reason="run_live failed")
            except Exception:
                pass

    try:
        await asyncio.gather(upstream_task(), downstream_task())
    except WebSocketDisconnect:
        logger.info("Voice companion client disconnected")
    finally:
        live_request_queue.close()


@app.get("/health")
async def health_check():
    return {
        "status": "healthy",
        "service": "vitacare-voice-companion",
        "location": LOCATION,
        "model": VOICE_MODEL,
        "tools_count": len(ALL_TOOLS),
    }


if __name__ == "__main__":
    import uvicorn
    uvicorn.run(app, host="0.0.0.0", port=9002)
