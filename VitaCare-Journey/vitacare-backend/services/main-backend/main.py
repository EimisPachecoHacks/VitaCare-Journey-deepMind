"""
VitaCare Journey — Main Backend Service
Handles patient data, journey management, avatar generation, and clinical analysis.
"""

from pathlib import Path
from dotenv import load_dotenv

# Load .env.local from project root (4 levels up from this file)
try:
    _project_root = Path(__file__).resolve().parents[4]
    _env_local = _project_root / ".env.local"
    if _env_local.exists():
        load_dotenv(_env_local, override=False)
except (IndexError, Exception):
    pass  # Cloud Run: env vars set via service config

from fastapi import FastAPI, HTTPException, File, UploadFile, Form, BackgroundTasks
from fastapi.middleware.cors import CORSMiddleware
from pydantic import BaseModel
from typing import List, Optional, Dict, Any
import os
import io
import base64
import time
import uuid
import logging
import threading
import hashlib
import json as _json

logger = logging.getLogger(__name__)
if not logging.getLogger().handlers:
    logging.basicConfig(level=logging.INFO)
logger.setLevel(logging.INFO)

# Validation constants
ALLOWED_PROCEDURES = {
    "rhinoplasty", "facelift", "hair_restoration", "blepharoplasty",
    "jaw_contour", "skin_tightening", "invisalign", "acne_scar_treatment",
}
ALLOWED_INTENSITIES = {"conservative", "balanced", "enhanced"}
MAX_AVATAR_FILE_SIZE = 10 * 1024 * 1024  # 10 MB

import sys
sys.path.append("/app")
# Also support local dev where shared is relative
sys.path.append(os.path.join(os.path.dirname(__file__), "../.."))

from shared.journey_engine import generate_complete_journey, generate_journey as generate_journey_plan
from shared.avatar_generator import generate_avatar_from_selfie, generate_avatar_from_description
from shared.animated_portrait import generate_animated_portrait

from google.cloud import storage

BUCKET_NAME = os.getenv("GCS_BUCKET", "vitacare-journey")


def gcs_object_name_from_uri(uri: str) -> str:
    if uri.startswith("gs://"):
        parts = uri.replace("gs://", "").split("/", 1)
        if len(parts) == 2:
            return parts[1]
    return uri


def get_signed_url(gcs_uri: str, expiration_minutes: int = 60) -> str:
    try:
        from datetime import timedelta
        from google.oauth2 import service_account

        if gcs_uri.startswith("https://") or gcs_uri.startswith("http://"):
            return gcs_uri

        object_name = gcs_object_name_from_uri(gcs_uri)

        credentials_path = os.getenv("GOOGLE_APPLICATION_CREDENTIALS")

        if credentials_path and os.path.exists(credentials_path):
            credentials = service_account.Credentials.from_service_account_file(
                credentials_path,
                scopes=["https://www.googleapis.com/auth/cloud-platform"]
            )
            storage_client = storage.Client(credentials=credentials)
            bucket = storage_client.bucket(BUCKET_NAME)
            blob = bucket.blob(object_name)
            url = blob.generate_signed_url(
                version="v4",
                expiration=timedelta(minutes=expiration_minutes),
                method="GET"
            )
        else:
            # Cloud Run: use IAM-based signing (no key file available)
            import google.auth
            from google.auth.transport import requests as auth_requests
            credentials, _project = google.auth.default()
            auth_req = auth_requests.Request()
            credentials.refresh(auth_req)
            storage_client = storage.Client(credentials=credentials)
            bucket = storage_client.bucket(BUCKET_NAME)
            blob = bucket.blob(object_name)
            url = blob.generate_signed_url(
                version="v4",
                expiration=timedelta(minutes=expiration_minutes),
                method="GET",
                service_account_email=credentials.service_account_email,
                access_token=credentials.token,
            )

        return url
    except Exception as e:
        logger.error("Error generating signed URL: %s", e)
        object_name = gcs_object_name_from_uri(gcs_uri)
        return f"https://storage.googleapis.com/{BUCKET_NAME}/{object_name}"


# In-memory stores
USER_GENERATED_JOURNEYS: List[Dict] = []
JOURNEY_GENERATION_STATUS: Dict[str, Dict] = {}
SHOWCASE_JOURNEYS: List[Dict] = []

# --------------------------------------------------------------------------
# Redis cache for Gemini API calls (reduces duplicate API costs)
# --------------------------------------------------------------------------
_redis_client = None
REDIS_CACHE_TTL = 86400  # 24 hours
REDIS_GEMINI_CACHE_TTL = 3600  # 1 hour for general Gemini calls (shorter — responses may vary)
REDIS_SEARCH_CACHE_TTL = 86400  # 24 hours for Google Search (stable factual data)

try:
    import redis as _redis_mod
    _redis_url = os.getenv("REDIS_URL", "redis://localhost:6379/0")
    _redis_client = _redis_mod.from_url(_redis_url, decode_responses=True, socket_connect_timeout=2)
    _redis_client.ping()
    logger.info(f"[Redis] Connected to {_redis_url}")
except Exception as _redis_err:
    logger.warning(f"[Redis] Not available ({_redis_err}). Caching disabled — all calls go to API.")
    _redis_client = None


def _gemini_cache_key(model: str, contents: Any, config: Any, prefix: str = "gemini") -> str:
    """Build a deterministic cache key from the request payload (text-only parts)."""
    text_parts = []
    if isinstance(contents, list):
        for c in contents:
            if isinstance(c, dict):
                for part in c.get("parts", []):
                    if isinstance(part, dict) and "text" in part:
                        text_parts.append(part["text"])
    elif isinstance(contents, dict):
        for part in contents.get("parts", []):
            if isinstance(part, dict) and "text" in part:
                text_parts.append(part["text"])
    # Include response schema in key if present (different schemas = different responses)
    schema_str = ""
    if isinstance(config, dict):
        schema = config.get("responseMimeType") or config.get("response_mime_type") or ""
        schema_str = str(schema)
    raw = f"{model}::{schema_str}::{':'.join(text_parts)}"
    return f"vitacare:{prefix}:{hashlib.sha256(raw.encode()).hexdigest()}"


def _has_google_search_tool(config: Any) -> bool:
    """Check if the request config includes Google Search grounding."""
    if not isinstance(config, dict):
        return False
    tools = config.get("tools") or config.get("Tools") or []
    for tool in tools:
        if isinstance(tool, dict) and ("googleSearch" in tool or "google_search" in tool):
            return True
    return False


def _has_inline_images(contents: Any) -> bool:
    """Check if contents include inline image data (base64). These are unique per patient and should NOT be cached."""
    if isinstance(contents, list):
        for c in contents:
            if isinstance(c, dict):
                for part in c.get("parts", []):
                    if isinstance(part, dict) and ("inlineData" in part or "inline_data" in part):
                        return True
    elif isinstance(contents, dict):
        for part in contents.get("parts", []):
            if isinstance(part, dict) and ("inlineData" in part or "inline_data" in part):
                return True
    return False


app = FastAPI(title="VitaCare Journey API")

ALLOWED_ORIGINS = os.getenv("ALLOWED_ORIGINS", "").split(",") if os.getenv("ALLOWED_ORIGINS") else [
    "http://localhost:3000",
    "http://localhost:4000",
    "https://vitacare-journey.vercel.app",
]

app.add_middleware(
    CORSMiddleware,
    allow_origins=ALLOWED_ORIGINS,
    allow_credentials=True,
    allow_methods=["*"],
    allow_headers=["*"],
)


# --------------------------------------------------------------------------
# Journey Endpoints
# --------------------------------------------------------------------------

@app.get("/journeys")
async def list_journeys():
    """List all available transformation journeys."""
    journeys_list = []

    all_journeys = SHOWCASE_JOURNEYS + USER_GENERATED_JOURNEYS

    for j in all_journeys:
        try:
            thumbnail_signed_url = ""
            if "thumbnail_url" in j and j["thumbnail_url"] and "placeholder" not in j["thumbnail_url"]:
                thumbnail_signed_url = get_signed_url(j["thumbnail_url"])
            elif j.get("scenes"):
                video_url = j["scenes"][0].get("video_url", "")
                if video_url and "placeholder" not in video_url:
                    thumbnail_signed_url = get_signed_url(video_url)

            journeys_list.append({
                "journey_id": j["journey_id"],
                "title": j["title"],
                "description": j["description"],
                "procedure": j.get("procedure", ""),
                "intensity": j.get("intensity", "balanced"),
                "scene_count": len(j["scenes"]),
                "interactive_scene_count": sum(1 for s in j["scenes"] if s.get("interaction")),
                "scene_1_url": thumbnail_signed_url,
                "skills": j.get("skills", []),
                "avatar_image": j.get("avatar_image"),
                "patient_name": j.get("patient_name"),
            })
        except Exception as e:
            logger.error("Error processing journey %s: %s", j.get('journey_id', 'unknown'), e)
            continue

    return {"journeys": journeys_list}


@app.get("/journeys/{journey_id}")
async def get_journey(journey_id: str):
    """Get a specific transformation journey with all scene data."""

    # Check generation status
    if journey_id in JOURNEY_GENERATION_STATUS:
        status_info = JOURNEY_GENERATION_STATUS[journey_id]

        if status_info["status"] in ["pending", "generating"]:
            return {
                "journey_id": journey_id,
                "status": status_info["status"],
                "message": f"Journey is {status_info['status']}. Please wait...",
                "created_at": status_info["created_at"],
                "updated_at": status_info["updated_at"]
            }

        if status_info["status"] == "failed":
            return {
                "journey_id": journey_id,
                "status": "failed",
                "error": status_info.get("error", "Unknown error"),
                "created_at": status_info["created_at"],
                "updated_at": status_info["updated_at"]
            }

    journey = None
    all_journeys = SHOWCASE_JOURNEYS + USER_GENERATED_JOURNEYS
    for j in all_journeys:
        if j["journey_id"] == journey_id:
            journey = j
            break

    if not journey:
        raise HTTPException(status_code=404, detail=f"Journey '{journey_id}' not found")

    def safe_signed_url(uri: str) -> str:
        """Return signed URL for real GCS URIs, empty string for placeholders."""
        if not uri or "placeholder" in uri:
            return ""
        return get_signed_url(uri)

    # Build response with signed URLs (gracefully handle placeholder URLs)
    scene_video_urls = []
    scene_feedback_urls = []
    scene_idle_urls = []
    scene_metadata = []

    for scene in journey["scenes"]:
        scene_video_urls.append(safe_signed_url(scene.get("video_url", "")))

        metadata = {
            "scene_number": scene["scene_number"],
            "interaction": scene["interaction"],
            "prompt": scene.get("prompt"),
            "dialogue": scene.get("dialogue"),
        }

        if scene["interaction"]:
            scene_feedback_urls.append({
                "correct_url": safe_signed_url(scene.get("correct_feedback_url", "")),
                "incorrect_url": safe_signed_url(scene.get("incorrect_feedback_url", ""))
            })
            scene_idle_urls.append(safe_signed_url(scene.get("idle_url", "")))

            metadata["task"] = scene.get("task")
            metadata["expected_response"] = scene.get("expected_response")
            metadata["interaction_mode"] = scene.get("interaction_mode", "voice")
        else:
            scene_feedback_urls.append(None)
            scene_idle_urls.append(None)

        scene_metadata.append(metadata)

    return {
        "journey_id": journey["journey_id"],
        "title": journey["title"],
        "description": journey["description"],
        "procedure": journey.get("procedure", ""),
        "intensity": journey.get("intensity", "balanced"),
        "skills": journey.get("skills", []),
        "stitched_video_url": scene_video_urls[0] if scene_video_urls else "",
        "scene_video_urls": scene_video_urls,
        "scene_feedback_urls": scene_feedback_urls,
        "scene_idle_urls": scene_idle_urls,
        "scene_metadata": scene_metadata,
        "avatar_image": journey.get("avatar_image"),
        "patient_name": journey.get("patient_name"),
    }


# --------------------------------------------------------------------------
# Journey Generation
# --------------------------------------------------------------------------

class GenerateJourneyResponse(BaseModel):
    success: bool
    journey: Optional[Dict[str, Any]] = None
    error: Optional[str] = None


def generate_journey_background(
    journey_id: str,
    procedure: str,
    intensity: str,
    avatar_image_base64: Optional[str],
    patient_name: Optional[str]
):
    try:
        logger.info("[Background] Starting journey plan generation for %s", journey_id)
        JOURNEY_GENERATION_STATUS[journey_id]["status"] = "generating"
        JOURNEY_GENERATION_STATUS[journey_id]["updated_at"] = time.time()

        # Generate journey plan with Gemini (skip Veo video generation)
        journey_data = generate_journey_plan(
            procedure=procedure,
            intensity=intensity,
            patient_name=patient_name
        )

        if isinstance(journey_data, list):
            journey_data = journey_data[0] if len(journey_data) > 0 else {}

        journey_data["journey_id"] = journey_id
        if avatar_image_base64:
            journey_data["avatar_image"] = f"data:image/png;base64,{avatar_image_base64}"
        if patient_name:
            journey_data["patient_name"] = patient_name

        USER_GENERATED_JOURNEYS.append(journey_data)
        JOURNEY_GENERATION_STATUS[journey_id]["status"] = "complete"
        JOURNEY_GENERATION_STATUS[journey_id]["data"] = journey_data
        JOURNEY_GENERATION_STATUS[journey_id]["updated_at"] = time.time()

        logger.info("[Background] Journey %s plan generation complete", journey_id)

    except Exception as e:
        error_msg = str(e)
        logger.error("[Background] Journey %s generation failed: %s", journey_id, error_msg)

        user_error_msg = (
            "That didn't work — please try again.\n"
            "Make sure your photo is a clear, well-lit selfie."
        )

        JOURNEY_GENERATION_STATUS[journey_id]["status"] = "failed"
        JOURNEY_GENERATION_STATUS[journey_id]["error"] = user_error_msg
        JOURNEY_GENERATION_STATUS[journey_id]["error_details"] = error_msg
        JOURNEY_GENERATION_STATUS[journey_id]["updated_at"] = time.time()


@app.post("/generate-journey", response_model=GenerateJourneyResponse)
async def generate_journey_endpoint(
    background_tasks: BackgroundTasks,
    procedure: str = Form(...),
    intensity: str = Form("balanced"),
    patient_name: Optional[str] = Form(None),
    avatar_image: Optional[UploadFile] = File(None)
):
    """Start background generation of a transformation journey."""
    try:
        # Input validation
        procedure = procedure.strip().lower()
        if procedure not in ALLOWED_PROCEDURES:
            return GenerateJourneyResponse(
                success=False,
                error=f"Invalid procedure '{procedure}'. Allowed: {', '.join(sorted(ALLOWED_PROCEDURES))}"
            )
        intensity = intensity.strip().lower()
        if intensity not in ALLOWED_INTENSITIES:
            return GenerateJourneyResponse(
                success=False,
                error=f"Invalid intensity '{intensity}'. Allowed: {', '.join(sorted(ALLOWED_INTENSITIES))}"
            )

        journey_id = f"tj_{int(time.time())}_{uuid.uuid4().hex[:8]}"

        avatar_image_base64 = None
        if avatar_image:
            image_bytes = await avatar_image.read()
            if len(image_bytes) == 0:
                return GenerateJourneyResponse(success=False, error="Avatar image file is empty.")
            if len(image_bytes) > MAX_AVATAR_FILE_SIZE:
                return GenerateJourneyResponse(
                    success=False,
                    error=f"Avatar image must be smaller than {MAX_AVATAR_FILE_SIZE // (1024*1024)} MB."
                )
            avatar_image_base64 = base64.b64encode(image_bytes).decode("utf-8")

        JOURNEY_GENERATION_STATUS[journey_id] = {
            "status": "pending",
            "journey_id": journey_id,
            "procedure": procedure,
            "created_at": time.time(),
            "updated_at": time.time(),
            "data": None,
            "error": None,
        }

        background_tasks.add_task(
            generate_journey_background,
            journey_id,
            procedure,
            intensity,
            avatar_image_base64,
            patient_name
        )

        logger.info("[Generate Journey] Started background generation for %s (procedure=%s, intensity=%s)",
                     journey_id, procedure, intensity)

        return GenerateJourneyResponse(
            success=True,
            journey={
                "journey_id": journey_id,
                "status": "pending",
                "message": "Journey generation started. Poll GET /journeys/{journey_id} for status."
            }
        )

    except Exception as e:
        error_msg = f"Failed to start journey generation: {str(e)}"
        logger.error("[Generate Journey] Error: %s", error_msg, exc_info=True)
        return GenerateJourneyResponse(success=False, error=error_msg)


# --------------------------------------------------------------------------
# Avatar Generation
# --------------------------------------------------------------------------

class GenerateAvatarResponse(BaseModel):
    success: bool
    avatar_image_base64: Optional[str] = None
    error: Optional[str] = None


@app.post("/generate-avatar", response_model=GenerateAvatarResponse)
async def generate_avatar_endpoint(
    patient_name: Optional[str] = Form(None),
    patient_description: Optional[str] = Form(None),
    procedure_type: Optional[str] = Form(None),
    selfie_image: Optional[UploadFile] = File(None)
):
    """Generate a stylized avatar from a patient selfie or description."""
    try:
        # Case 1: Selfie provided
        if selfie_image:
            logger.info("[Generate Avatar] Processing selfie%s...",
                        f" for {patient_name}" if patient_name else "")

            selfie_bytes = await selfie_image.read()
            if len(selfie_bytes) == 0:
                return GenerateAvatarResponse(success=False, error="Selfie image file is empty.")
            if len(selfie_bytes) > MAX_AVATAR_FILE_SIZE:
                return GenerateAvatarResponse(
                    success=False,
                    error=f"Selfie image must be smaller than {MAX_AVATAR_FILE_SIZE // (1024*1024)} MB."
                )
            selfie_base64 = base64.b64encode(selfie_bytes).decode("utf-8")

            avatar_image_base64 = generate_avatar_from_selfie(
                selfie_base64=selfie_base64,
                patient_name=patient_name,
                procedure_type=procedure_type
            )

            logger.info("[Generate Avatar] Successfully generated avatar from selfie!")

            return GenerateAvatarResponse(
                success=True,
                avatar_image_base64=avatar_image_base64
            )

        # Case 2: No selfie — generate from description
        elif patient_name and patient_description:
            logger.info("[Generate Avatar] Generating avatar for '%s' from description...", patient_name)

            avatar_image_base64 = generate_avatar_from_description(
                patient_name=patient_name,
                description=patient_description
            )

            return GenerateAvatarResponse(
                success=True,
                avatar_image_base64=avatar_image_base64
            )

        else:
            return GenerateAvatarResponse(
                success=False,
                error="Please provide either a selfie image OR both name and description."
            )

    except Exception as e:
        error_msg = str(e)
        logger.error("[Generate Avatar] Error: %s", error_msg, exc_info=True)
        return GenerateAvatarResponse(success=False, error=error_msg)


# --------------------------------------------------------------------------
# Visual Agent (Drawing Evaluation)
# --------------------------------------------------------------------------

class VisualAgentRequest(BaseModel):
    imageBase64Jpeg: str
    sceneDialogue: str = ""
    scenePrompt: str = ""
    task: Optional[str] = None
    expectedResponse: Optional[str] = None

class VisualAgentResponse(BaseModel):
    branch: Optional[str] = None
    feedbackSentence: Optional[str] = None

@app.post("/evaluate-visual", response_model=VisualAgentResponse)
async def evaluate_visual(request: VisualAgentRequest):
    """Evaluate a patient's drawing/annotation on a transformation scene."""
    try:
        # Validate base64 image data
        if not request.imageBase64Jpeg or not request.imageBase64Jpeg.strip():
            logger.warning("[Visual Agent] Received empty image data")
            return VisualAgentResponse(
                branch="incorrect",
                feedbackSentence="I couldn't see your drawing. Could you try again?"
            )

        try:
            image_bytes = base64.b64decode(request.imageBase64Jpeg)
            if len(image_bytes) == 0:
                raise ValueError("Decoded image is empty")
        except Exception as decode_err:
            logger.warning("[Visual Agent] Invalid base64 image data: %s", decode_err)
            return VisualAgentResponse(
                branch="incorrect",
                feedbackSentence="I couldn't process your image. Could you try drawing again?"
            )

        from google import genai
        from google.genai import types

        # Use Vertex AI client (same as the Gemini proxy)
        _project = os.getenv("GOOGLE_CLOUD_PROJECT", os.getenv("VITE_GCP_PROJECT", ""))
        _location = os.getenv("GOOGLE_CLOUD_LOCATION", "global")
        client = genai.Client(vertexai=True, project=_project, location=_location)

        system_instruction = """You are the Visual Reasoning Agent for VitaCare Journey — an AI-powered medical transformation journey platform.

The patient can draw or annotate directly on top of a paused video frame from their transformation journey. You see:
- The video frame showing a scene from their recovery timeline.
- The patient's drawing or annotation on top.
- The scene's dialogue text, which describes the task or question.

Your job is to:
1) Infer the task from the dialogue text and scene context.
2) Look at the patient's drawing/annotation and decide if they understood the concept.
3) Respond with a JSON object containing:
   - branch: 'correct' if they show understanding, 'incorrect' if fundamentally wrong.
   - feedback_sentence: ONE warm, specific sentence.

Rules:
- Be GENEROUS — patients are learning about their recovery, not being tested.
- If their intent is clear and shows basic understanding, mark as 'correct'.
- Feedback must be specific, warm, and medically appropriate.
- Use "you" and "your" (second person, addressing the patient).
- Always respond with valid JSON: {"branch": "correct"|"incorrect", "feedback_sentence": "..."}"""

        prompt_parts = [
            "You are seeing a frame from a medical transformation journey with the patient's annotation on top.",
            "",
            f"Scene prompt: {request.scenePrompt}",
            f"Scene dialogue: {request.sceneDialogue}",
        ]
        if request.task:
            prompt_parts.extend(["", f"Task: {request.task}"])
        if request.expectedResponse:
            prompt_parts.extend(["", f"What counts as correct: {request.expectedResponse}"])
        prompt_parts.extend([
            "",
            'Respond with JSON: {"branch": "correct"|"incorrect", "feedback_sentence": "your feedback here"}'
        ])

        logger.info("[Visual Agent] Sending evaluation request to Gemini...")

        response = client.models.generate_content(
            model="gemini-3-pro-preview",
            contents=[
                types.Part.from_bytes(data=image_bytes, mime_type="image/jpeg"),
                types.Part.from_text(text="\n".join(prompt_parts)),
            ],
            config=types.GenerateContentConfig(
                system_instruction=system_instruction,
                temperature=0.2,
                response_mime_type="application/json",
            ),
        )

        import json
        result = json.loads(response.text)
        branch = result.get("branch")
        feedback = result.get("feedback_sentence", "")

        if branch not in ("correct", "incorrect"):
            logger.warning("[Visual Agent] Model returned unexpected branch value: %s", branch)
            branch = "incorrect"
        if not feedback:
            feedback = "I couldn't quite see your response — could you try making it a bit clearer?"

        logger.info("[Visual Agent] Evaluation result: branch=%s", branch)
        return VisualAgentResponse(branch=branch, feedbackSentence=feedback)

    except Exception as e:
        logger.error("[Visual Agent] Error: %s", e, exc_info=True)
        return VisualAgentResponse(
            branch="incorrect",
            feedbackSentence="I couldn't quite see your response — could you try making it a bit clearer?"
        )


# --------------------------------------------------------------------------
# Animated Portrait Generation
# --------------------------------------------------------------------------

PORTRAIT_GENERATION_STATUS: Dict[str, Dict] = {}


class GeneratePortraitResponse(BaseModel):
    success: bool
    portrait_id: Optional[str] = None
    sprite_sheets: Optional[List[str]] = None
    error: Optional[str] = None


def generate_portrait_background(
    portrait_id: str,
    avatar_image_base64: str,
    patient_name: Optional[str],
    procedure: Optional[str],
):
    try:
        logger.info("[Background] Starting animated portrait generation for %s", portrait_id)
        PORTRAIT_GENERATION_STATUS[portrait_id]["status"] = "generating"
        PORTRAIT_GENERATION_STATUS[portrait_id]["batch_progress"] = "0/7"
        PORTRAIT_GENERATION_STATUS[portrait_id]["updated_at"] = time.time()

        # Inject a progress callback on the animated_portrait module's logger
        import re as _re
        import shared.animated_portrait as _ap_mod
        _ap_logger = logging.getLogger(_ap_mod.__name__)
        _original_ap_info = _ap_logger.info
        _original_ap_warning = _ap_logger.warning

        def _track_batch(msg, *args):
            _original_ap_info(msg, *args)
            try:
                formatted = msg % args if args else msg
            except Exception:
                return
            now = time.time()
            status = PORTRAIT_GENERATION_STATUS[portrait_id]

            if "Starting batch" in formatted:
                m = _re.search(r"batch (\d+)/(\d+)", formatted)
                if m:
                    batch_num = m.group(1)
                    # Close previous batch timing
                    prev = status.get("current_batch_start")
                    prev_num = status.get("batch_progress", "0/7").split("/")[0]
                    if prev and prev_num != "0":
                        bt = status["batch_timings"].get(prev_num, {})
                        bt["end"] = now
                        bt["duration"] = round(now - bt.get("start", now), 1)
                        status["batch_timings"][prev_num] = bt

                    # Start new batch timing
                    status["batch_timings"][batch_num] = {"start": now, "end": None, "duration": None}
                    status["current_batch_start"] = now
                    status["batch_progress"] = f"{batch_num}/{m.group(2)}"
                    status["updated_at"] = now

            elif "complete" in formatted.lower() and "batch" in formatted.lower():
                m = _re.search(r"Batch (\d+) complete", formatted)
                if m:
                    batch_num = m.group(1)
                    bt = status["batch_timings"].get(batch_num, {"start": now})
                    bt["end"] = now
                    bt["duration"] = round(now - bt.get("start", now), 1)
                    status["batch_timings"][batch_num] = bt
                    status["updated_at"] = now

        def _track_warning(msg, *args):
            _original_ap_warning(msg, *args)
            try:
                formatted = msg % args if args else msg
            except Exception:
                return
            # Track retries in status
            if "rate limit" in formatted.lower() or "timeout" in formatted.lower():
                status = PORTRAIT_GENERATION_STATUS[portrait_id]
                status["last_warning"] = formatted
                status["updated_at"] = time.time()

        _ap_logger.info = _track_batch
        _ap_logger.warning = _track_warning

        debug_data = {}
        sheets = generate_animated_portrait(
            selfie_image_base64=avatar_image_base64,
            patient_name=patient_name,
            procedure=procedure,
            debug_data=debug_data,
        )

        _ap_logger.info = _original_ap_info
        _ap_logger.warning = _original_ap_warning

        # Close timing for the final batch
        now = time.time()
        status = PORTRAIT_GENERATION_STATUS[portrait_id]
        last_num = status.get("batch_progress", "0/7").split("/")[0]
        if last_num != "0" and last_num in status["batch_timings"]:
            bt = status["batch_timings"][last_num]
            if bt.get("end") is None:
                bt["end"] = now
                bt["duration"] = round(now - bt.get("start", now), 1)
        status["total_duration"] = round(now - status["created_at"], 1)

        PORTRAIT_GENERATION_STATUS[portrait_id]["status"] = "complete"
        PORTRAIT_GENERATION_STATUS[portrait_id]["sprite_sheets"] = sheets
        PORTRAIT_GENERATION_STATUS[portrait_id]["debug_raw_batches"] = debug_data
        PORTRAIT_GENERATION_STATUS[portrait_id]["updated_at"] = time.time()
        logger.info("[Background] Animated portrait %s complete (%d sheets, %d debug batches)", portrait_id, len(sheets), len(debug_data))

    except Exception as e:
        error_msg = str(e)
        logger.error("[Background] Portrait %s generation failed: %s", portrait_id, error_msg)
        PORTRAIT_GENERATION_STATUS[portrait_id]["status"] = "failed"
        PORTRAIT_GENERATION_STATUS[portrait_id]["error"] = error_msg
        PORTRAIT_GENERATION_STATUS[portrait_id]["updated_at"] = time.time()


@app.post("/generate-animated-portrait")
async def generate_animated_portrait_endpoint(
    patient_name: Optional[str] = Form(None),
    procedure: Optional[str] = Form(None),
    avatar_image: Optional[UploadFile] = File(None),
):
    """Start background generation of animated portrait sprite sheets."""
    try:
        avatar_image_base64 = None
        if avatar_image:
            image_bytes = await avatar_image.read()
            if len(image_bytes) == 0:
                return GeneratePortraitResponse(success=False, error="Avatar image is empty.")
            if len(image_bytes) > MAX_AVATAR_FILE_SIZE:
                return GeneratePortraitResponse(
                    success=False,
                    error=f"Image must be smaller than {MAX_AVATAR_FILE_SIZE // (1024*1024)} MB.",
                )
            avatar_image_base64 = base64.b64encode(image_bytes).decode("utf-8")
        else:
            return GeneratePortraitResponse(success=False, error="Avatar image is required.")

        portrait_id = f"ap_{int(time.time())}_{uuid.uuid4().hex[:8]}"

        PORTRAIT_GENERATION_STATUS[portrait_id] = {
            "status": "pending",
            "portrait_id": portrait_id,
            "created_at": time.time(),
            "updated_at": time.time(),
            "sprite_sheets": None,
            "error": None,
            "batch_progress": "0/7",
            "batch_timings": {},       # {"1": {"start": t, "end": t, "duration": s}, ...}
            "current_batch_start": None,
        }

        # Run in a dedicated thread so the event loop stays responsive
        thread = threading.Thread(
            target=generate_portrait_background,
            args=(portrait_id, avatar_image_base64, patient_name, procedure),
            daemon=True,
        )
        thread.start()

        logger.info("[Animated Portrait] Started background generation for %s", portrait_id)

        return GeneratePortraitResponse(
            success=True,
            portrait_id=portrait_id,
        )

    except Exception as e:
        logger.error("[Animated Portrait] Error: %s", str(e), exc_info=True)
        return GeneratePortraitResponse(success=False, error=str(e))


@app.get("/animated-portrait/{portrait_id}")
async def get_animated_portrait(portrait_id: str):
    """Poll for animated portrait generation status."""
    if portrait_id not in PORTRAIT_GENERATION_STATUS:
        raise HTTPException(status_code=404, detail=f"Portrait '{portrait_id}' not found")

    status_info = PORTRAIT_GENERATION_STATUS[portrait_id]

    elapsed = round(time.time() - status_info.get("created_at", time.time()), 1)
    batch_timings = status_info.get("batch_timings", {})

    # Calculate current batch elapsed time
    current_batch_elapsed = None
    current_batch_start = status_info.get("current_batch_start")
    if current_batch_start and status_info["status"] == "generating":
        current_batch_elapsed = round(time.time() - current_batch_start, 1)

    if status_info["status"] in ["pending", "generating"]:
        # Veo portraits (vp_*) don't use batch progress
        is_veo = portrait_id.startswith("vp_")
        batch_progress = status_info.get("batch_progress", "0/7") if not is_veo else None
        message = status_info.get("message") or (
            f"Generating Veo 3 video... ({int(elapsed)}s)" if is_veo
            else f"Generating batch {batch_progress}..."
        )
        return {
            "portrait_id": portrait_id,
            "status": status_info["status"],
            "batch_progress": batch_progress,
            "elapsed": elapsed,
            "current_batch_elapsed": current_batch_elapsed if not is_veo else None,
            "batch_timings": {k: v.get("duration") for k, v in batch_timings.items() if v.get("duration") is not None} if not is_veo else {},
            "last_warning": status_info.get("last_warning"),
            "message": message,
        }

    if status_info["status"] == "failed":
        return {
            "portrait_id": portrait_id,
            "status": "failed",
            "error": status_info.get("error", "Unknown error"),
            "elapsed": elapsed,
            "batch_timings": {k: v.get("duration") for k, v in batch_timings.items() if v.get("duration") is not None},
        }

    return {
        "portrait_id": portrait_id,
        "status": "complete",
        "sprite_sheets": status_info.get("sprite_sheets"),
        "video_url": status_info.get("video_url"),
        "video_gcs_uri": status_info.get("video_gcs_uri"),
        "total_duration": status_info.get("total_duration", elapsed),
        "batch_timings": {k: v.get("duration") for k, v in batch_timings.items() if v.get("duration") is not None},
        "has_debug_batches": bool(status_info.get("debug_raw_batches")),
    }


# --------------------------------------------------------------------------
# Debug: List all portrait generations
# --------------------------------------------------------------------------

@app.get("/debug/portraits")
async def debug_portraits():
    """List all portrait generation statuses (debug only)."""
    result = {}
    for pid, info in PORTRAIT_GENERATION_STATUS.items():
        result[pid] = {
            "status": info.get("status"),
            "batch_progress": info.get("batch_progress"),
            "error": info.get("error"),
            "created_at": info.get("created_at"),
            "updated_at": info.get("updated_at"),
            "frames": len(info.get("sprite_sheets") or []) if info.get("sprite_sheets") else 0,
            "has_debug_batches": bool(info.get("debug_raw_batches")),
        }
    return result


@app.get("/debug/portrait-batch/{portrait_id}/{batch_num}")
async def debug_portrait_batch(portrait_id: str, batch_num: int):
    """Return raw AI-generated images for a specific batch (before grid splitting)."""
    if portrait_id not in PORTRAIT_GENERATION_STATUS:
        raise HTTPException(status_code=404, detail=f"Portrait '{portrait_id}' not found")

    status_info = PORTRAIT_GENERATION_STATUS[portrait_id]
    raw_batches = status_info.get("debug_raw_batches", {})
    batch_key = str(batch_num)

    if batch_key not in raw_batches:
        raise HTTPException(
            status_code=404,
            detail=f"Batch {batch_num} debug data not found. Available: {list(raw_batches.keys())}",
        )

    images = raw_batches[batch_key]
    # Get dimensions of each raw image
    image_info = []
    for img_b64 in images:
        try:
            from PIL import Image as PILImage
            img = PILImage.open(io.BytesIO(base64.b64decode(img_b64)))
            image_info.append({"width": img.size[0], "height": img.size[1]})
        except Exception:
            image_info.append({"width": 0, "height": 0})

    return {
        "portrait_id": portrait_id,
        "batch_num": batch_num,
        "image_count": len(images),
        "images": images,
        "image_info": image_info,
    }


# --------------------------------------------------------------------------
# Veo 3 Portrait Generation
# --------------------------------------------------------------------------

VEO_PROCEDURE_OUTCOMES = {
    "rhinoplasty": "a refined, natural nose profile and a confident expression",
    "facelift": "smooth, youthful skin and a rejuvenated appearance",
    "hair_restoration": "natural looking hair growth and a happy, confident expression",
    "blepharoplasty": "bright, refreshed eyes and a rested appearance",
    "jaw_contour": "a defined, balanced jawline and a confident expression",
    "skin_tightening": "firm, radiant skin and a refreshed look",
    "acne_scar_treatment": "clear, smooth skin and a confident smile",
    "invisalign": "a perfectly aligned, bright smile",
}


def build_veo_portrait_prompt(patient_name: str, procedure: str, gender: str) -> str:
    """Build a personalized Veo 3.1 prompt for a talking-head portrait video."""
    outcome = VEO_PROCEDURE_OUTCOMES.get(procedure, "a positive post-surgical outcome")
    pronoun_subj = "He" if gender == "male" else "She"
    noun = "man" if gender == "male" else "woman"
    # Use only first name to avoid Veo audio hallucinations on full names
    first_name = patient_name.split()[0] if patient_name else ""
    return (
        f"Create a realistic video based on this image. "
        f"Show the {noun} with {outcome}. "
        f"{pronoun_subj} should look directly at the camera, smile naturally, "
        f"and say exactly: \"This can be you, {first_name}. "
        f"This is what you could look like at the end of your journey.\" "
        f"The person must say only these words, nothing else. "
        f"The video should feel warm, hopeful, and represent a positive outcome."
    )


def generate_veo_portrait_background(
    portrait_id: str,
    avatar_image_base64: str,
    patient_name: str,
    procedure: str,
    gender: str,
):
    """Background thread: generate a Veo 3.1 talking-head portrait video."""
    import tempfile
    try:
        logger.info("[Veo Portrait %s] Starting generation (patient=%s, procedure=%s, gender=%s)",
                     portrait_id, patient_name, procedure, gender)
        PORTRAIT_GENERATION_STATUS[portrait_id]["status"] = "generating"
        PORTRAIT_GENERATION_STATUS[portrait_id]["message"] = "Initializing Veo 3.1..."
        PORTRAIT_GENERATION_STATUS[portrait_id]["updated_at"] = time.time()

        from google.genai import types as _vtypes

        _project = os.getenv("GOOGLE_CLOUD_PROJECT", os.getenv("VITE_GCP_PROJECT", ""))
        _location = os.getenv("GOOGLE_CLOUD_LOCATION", "global")
        logger.info("[Veo Portrait %s] Creating Veo client (project=%s, location=%s)", portrait_id, _project, _location)
        _veo_client = _genai.Client(vertexai=True, project=_project, location=_location)

        prompt = build_veo_portrait_prompt(patient_name, procedure, gender)
        logger.info("[Veo Portrait %s] Prompt: %s", portrait_id, prompt)

        # Write image to temp file (Veo SDK uses file-based images)
        image_bytes = base64.b64decode(avatar_image_base64)
        logger.info("[Veo Portrait %s] Image size: %d bytes", portrait_id, len(image_bytes))
        fd, temp_image_path = tempfile.mkstemp(suffix=".jpg")
        with os.fdopen(fd, "wb") as tmp:
            tmp.write(image_bytes)

        image_part = _vtypes.Image.from_file(location=temp_image_path)
        logger.info("[Veo Portrait %s] Image loaded from temp file: %s", portrait_id, temp_image_path)

        # Use reference_images in config (same pattern as TrendSync)
        from google.genai.types import VideoGenerationReferenceImage
        reference_config = VideoGenerationReferenceImage(
            image=image_part,
            reference_type="asset",
        )

        PORTRAIT_GENERATION_STATUS[portrait_id]["message"] = "Sending request to Veo 3.1..."

        request_start = time.time()
        operation = _veo_client.models.generate_videos(
            model="veo-3.1-generate-preview",
            prompt=prompt,
            config=_vtypes.GenerateVideosConfig(
                aspect_ratio="9:16",
                number_of_videos=1,
                duration_seconds=8,
                generate_audio=True,
                negative_prompt="logos, watermarks, text overlays, low quality, blurry, distorted, ugly, deformed, noisy, grainy",
                reference_images=[reference_config],
            ),
        )
        request_elapsed = round(time.time() - request_start, 1)

        logger.info("[Veo Portrait %s] Operation started in %.1fs. name=%s, done=%s",
                     portrait_id, request_elapsed, getattr(operation, 'name', 'N/A'), operation.done)

        # Poll until done (max ~8 minutes)
        PORTRAIT_GENERATION_STATUS[portrait_id]["message"] = "Veo 3.1 is generating your video..."
        poll_start = time.time()
        poll_count = 0
        max_polls = 60  # 60 * 8s = 480s = 8 min max (matching TrendSync)
        for _ in range(max_polls):
            if operation.done:
                break
            time.sleep(8)
            poll_count += 1
            poll_get_start = time.time()
            operation = _veo_client.operations.get(operation)
            poll_get_elapsed = round(time.time() - poll_get_start, 2)
            elapsed = round(time.time() - PORTRAIT_GENERATION_STATUS[portrait_id]["created_at"], 1)
            PORTRAIT_GENERATION_STATUS[portrait_id]["message"] = f"Veo 3.1 generating... ({int(elapsed)}s elapsed)"
            PORTRAIT_GENERATION_STATUS[portrait_id]["updated_at"] = time.time()
            if poll_count % 3 == 0:
                logger.info("[Veo Portrait %s] Poll #%d — done=%s, elapsed=%.0fs, poll_rtt=%.2fs",
                             portrait_id, poll_count, operation.done, elapsed, poll_get_elapsed)

        # Clean up temp file
        if os.path.exists(temp_image_path):
            os.remove(temp_image_path)

        poll_total = round(time.time() - poll_start, 1)
        logger.info("[Veo Portrait %s] Polling complete. done=%s, poll_count=%d, poll_total=%.1fs",
                     portrait_id, operation.done, poll_count, poll_total)

        if not operation.done:
            raise RuntimeError("Veo 3.1 generation timed out after 8 minutes")

        # Log the full operation result for debugging
        logger.info("[Veo Portrait %s] operation.result type: %s", portrait_id, type(operation.result))
        if operation.result:
            logger.info("[Veo Portrait %s] operation.result.generated_videos: %s",
                         portrait_id, getattr(operation.result, 'generated_videos', 'MISSING'))
        # Check for error in operation
        op_error = getattr(operation, 'error', None)
        if op_error:
            logger.error("[Veo Portrait %s] operation.error: %s", portrait_id, op_error)
        # Check for RAI filtering
        if operation.result and hasattr(operation.result, 'rai_media_filtered_count'):
            if operation.result.rai_media_filtered_count and operation.result.rai_media_filtered_count > 0:
                logger.error("[Veo Portrait %s] Video blocked by Veo safety filter (RAI)", portrait_id)
                raise RuntimeError("Video was blocked by Veo safety filter (RAI). Try a different prompt.")

        if not operation.result or not operation.result.generated_videos:
            debug_info = {
                "done": operation.done,
                "result": str(operation.result),
                "error": str(op_error) if op_error else None,
                "name": getattr(operation, 'name', None),
            }
            logger.error("[Veo Portrait %s] NO VIDEO RESULTS. Debug: %s", portrait_id, debug_info)
            raise RuntimeError(f"Veo 3.1 returned no video results. Debug: {debug_info}")

        video = operation.result.generated_videos[0].video
        logger.info("[Veo Portrait %s] Veo video URI: %s", portrait_id, video.uri)

        # Download video from Veo, then upload to our bucket (same pattern as TrendSync)
        PORTRAIT_GENERATION_STATUS[portrait_id]["message"] = "Saving video..."
        temp_video_path = tempfile.mktemp(suffix=".mp4")
        if video.uri:
            try:
                veo_bucket_name, veo_blob_path = video.uri.replace("gs://", "").split("/", 1)
                credentials_path = os.getenv("GOOGLE_APPLICATION_CREDENTIALS")
                if credentials_path and os.path.exists(credentials_path):
                    from google.oauth2 import service_account as _sa
                    _creds = _sa.Credentials.from_service_account_file(credentials_path)
                    _dl_client = storage.Client(credentials=_creds)
                else:
                    _dl_client = storage.Client()
                _dl_client.bucket(veo_bucket_name).blob(veo_blob_path).download_to_filename(temp_video_path)
                logger.info("[Veo Portrait %s] Downloaded from Veo GCS", portrait_id)
            except Exception as dl_err:
                logger.error("[Veo Portrait %s] GCS download failed: %s", portrait_id, dl_err)
                if hasattr(video, 'video_bytes') and video.video_bytes:
                    with open(temp_video_path, "wb") as f:
                        f.write(video.video_bytes)
                else:
                    raise RuntimeError(f"Cannot download video: {dl_err}")
        elif hasattr(video, 'video_bytes') and video.video_bytes:
            with open(temp_video_path, "wb") as f:
                f.write(video.video_bytes)
        else:
            raise RuntimeError("No video URI or bytes returned from Veo")

        # Upload to our own bucket for persistence
        our_object_name = f"portraits/{portrait_id}/video.mp4"
        video_uri = f"gs://{BUCKET_NAME}/{our_object_name}"
        try:
            credentials_path = os.getenv("GOOGLE_APPLICATION_CREDENTIALS")
            if credentials_path and os.path.exists(credentials_path):
                from google.oauth2 import service_account as _sa2
                _ul_client = storage.Client(credentials=_sa2.Credentials.from_service_account_file(credentials_path))
            else:
                _ul_client = storage.Client()
            _ul_client.bucket(BUCKET_NAME).blob(our_object_name).upload_from_filename(temp_video_path, content_type="video/mp4")
            logger.info("[Veo Portrait %s] Uploaded to our bucket: %s", portrait_id, video_uri)
        except Exception as ul_err:
            logger.warning("[Veo Portrait %s] Upload to our bucket failed: %s — using Veo URI", portrait_id, ul_err)
            video_uri = video.uri

        # Clean up temp file
        if os.path.exists(temp_video_path):
            os.remove(temp_video_path)

        video_url = get_signed_url(video_uri)
        logger.info("[Veo Portrait %s] Signed URL generated (length=%d)", portrait_id, len(video_url))

        now = time.time()
        PORTRAIT_GENERATION_STATUS[portrait_id]["status"] = "complete"
        PORTRAIT_GENERATION_STATUS[portrait_id]["video_url"] = video_url
        PORTRAIT_GENERATION_STATUS[portrait_id]["video_gcs_uri"] = video_uri  # permanent URI for DB persistence
        PORTRAIT_GENERATION_STATUS[portrait_id]["message"] = "Video ready!"
        PORTRAIT_GENERATION_STATUS[portrait_id]["total_duration"] = round(
            now - PORTRAIT_GENERATION_STATUS[portrait_id]["created_at"], 1
        )
        PORTRAIT_GENERATION_STATUS[portrait_id]["updated_at"] = now
        logger.info("[Veo Portrait %s] Complete! Duration=%.1fs", portrait_id,
                     PORTRAIT_GENERATION_STATUS[portrait_id]["total_duration"])

    except Exception as e:
        error_msg = str(e)
        logger.error("[Veo Portrait %s] FAILED: %s", portrait_id, error_msg, exc_info=True)
        PORTRAIT_GENERATION_STATUS[portrait_id]["status"] = "failed"
        PORTRAIT_GENERATION_STATUS[portrait_id]["error"] = error_msg
        PORTRAIT_GENERATION_STATUS[portrait_id]["updated_at"] = time.time()


@app.post("/generate-veo-portrait")
async def generate_veo_portrait_endpoint(
    patient_name: Optional[str] = Form(None),
    procedure: Optional[str] = Form(None),
    gender: Optional[str] = Form("male"),
    avatar_image: Optional[UploadFile] = File(None),
):
    """Start background generation of a Veo 3.1 talking-head portrait video."""
    try:
        if not avatar_image:
            return {"success": False, "error": "Avatar image is required."}

        image_bytes = await avatar_image.read()
        if len(image_bytes) == 0:
            return {"success": False, "error": "Avatar image is empty."}
        if len(image_bytes) > MAX_AVATAR_FILE_SIZE:
            return {
                "success": False,
                "error": f"Image must be smaller than {MAX_AVATAR_FILE_SIZE // (1024*1024)} MB.",
            }

        avatar_image_base64 = base64.b64encode(image_bytes).decode("utf-8")

        portrait_id = f"vp_{int(time.time())}_{uuid.uuid4().hex[:8]}"

        PORTRAIT_GENERATION_STATUS[portrait_id] = {
            "status": "pending",
            "portrait_id": portrait_id,
            "created_at": time.time(),
            "updated_at": time.time(),
            "video_url": None,
            "error": None,
            "batch_timings": {},
        }

        thread = threading.Thread(
            target=generate_veo_portrait_background,
            args=(
                portrait_id,
                avatar_image_base64,
                patient_name or "Patient",
                procedure or "cosmetic",
                gender or "male",
            ),
            daemon=True,
        )
        thread.start()

        logger.info("[Veo Portrait] Started background generation for %s", portrait_id)

        return {"success": True, "portrait_id": portrait_id}

    except Exception as e:
        logger.error("[Veo Portrait] Error: %s", str(e), exc_info=True)
        return {"success": False, "error": str(e)}


# --------------------------------------------------------------------------
# Vertex AI Gemini Proxy — Enterprise-grade AI gateway
# --------------------------------------------------------------------------
# All Gemini API calls from the frontend are routed through this endpoint.
# The backend authenticates with Vertex AI using a GCP service account,
# with auto-refreshing OAuth2 tokens managed by google-auth.
# This enables deployment on Cloud Run, GKE, or any GCP compute with
# a service account attached — no API keys needed in production.

import re as _re
from google import genai as _genai

_GCP_PROJECT = os.getenv("GOOGLE_CLOUD_PROJECT", os.getenv("VITE_GCP_PROJECT", ""))
_GCP_LOCATION = os.getenv("GOOGLE_CLOUD_LOCATION", "global")

# Initialize Gemini client via Vertex AI with service account authentication.
_gemini_client = None
try:
    if _GCP_PROJECT:
        _gemini_client = _genai.Client(vertexai=True, project=_GCP_PROJECT, location=_GCP_LOCATION)
        logger.info(f"[Gemini Proxy] Initialized Vertex AI client (project={_GCP_PROJECT}, location={_GCP_LOCATION})")
    else:
        logger.error("[Gemini Proxy] GOOGLE_CLOUD_PROJECT not set — client cannot initialize")
except Exception as _e:
    logger.error(f"[Gemini Proxy] Failed to initialize: {_e}")


def _camel_to_snake(name: str) -> str:
    """Convert camelCase to snake_case (e.g. responseMimeType → response_mime_type)."""
    s1 = _re.sub("(.)([A-Z][a-z]+)", r"\1_\2", name)
    return _re.sub("([a-z0-9])([A-Z])", r"\1_\2", s1).lower()


def _convert_keys(obj, converter, *, _preserve=False):
    """Recursively convert all dict keys using the given converter function.

    Keys inside 'properties' of a responseSchema/response_schema are preserved
    as-is because they define the output field names in Gemini's structured JSON
    response — converting them would make the output snake_case instead of the
    camelCase the frontend expects.
    """
    if isinstance(obj, dict):
        result = {}
        for k, v in obj.items():
            new_key = k if _preserve else converter(k)
            # When we enter a "properties" dict inside a schema, preserve child keys
            child_preserve = _preserve or k == "properties"
            result[new_key] = _convert_keys(v, converter, _preserve=child_preserve)
        return result
    elif isinstance(obj, list):
        return [_convert_keys(item, converter, _preserve=_preserve) for item in obj]
    return obj


def _serialize_response(response) -> dict:
    """Convert Python SDK GenerateContentResponse to the JSON format the JS frontend expects."""
    result: Dict[str, Any] = {"text": None, "candidates": []}

    # response.text is a computed property — access it safely
    try:
        result["text"] = response.text
    except Exception:
        pass

    if not response.candidates:
        return result

    for candidate in response.candidates:
        c: Dict[str, Any] = {
            "content": {"role": "model", "parts": []},
            "finishReason": str(candidate.finish_reason) if candidate.finish_reason else None,
        }

        if candidate.content and candidate.content.parts:
            for part in candidate.content.parts:
                p: Dict[str, Any] = {}
                if part.text is not None:
                    p["text"] = part.text
                if part.inline_data:
                    raw = part.inline_data.data
                    # Vertex AI returns bytes for images — encode to base64 string
                    if isinstance(raw, bytes):
                        raw = base64.b64encode(raw).decode("utf-8")
                    p["inlineData"] = {
                        "data": raw,
                        "mimeType": part.inline_data.mime_type,
                    }
                if p:
                    c["content"]["parts"].append(p)

        # Grounding metadata (Google Search enrichment)
        gm = getattr(candidate, "grounding_metadata", None)
        if gm:
            gm_dict: Dict[str, Any] = {}
            chunks = getattr(gm, "grounding_chunks", None)
            if chunks:
                gm_dict["groundingChunks"] = []
                for chunk in chunks:
                    web = getattr(chunk, "web", None)
                    if web:
                        gm_dict["groundingChunks"].append({
                            "web": {"uri": getattr(web, "uri", ""), "title": getattr(web, "title", "")}
                        })
            if gm_dict:
                c["groundingMetadata"] = gm_dict

        result["candidates"].append(c)

    return result


@app.post("/api/gemini/generate")
async def gemini_generate(request: Dict[str, Any]):
    """
    Vertex AI Gemini proxy — accepts the same JSON format as the @google/genai JS SDK.
    Converts camelCase keys to snake_case for the Python SDK, calls Vertex AI,
    and returns the response in JS-SDK-compatible format.
    """
    if not _gemini_client:
        raise HTTPException(status_code=503, detail="Gemini client not initialized. Check GOOGLE_CLOUD_PROJECT.")

    model = request.get("model")
    if not model:
        raise HTTPException(status_code=400, detail="'model' is required")

    # Validate model name — only allow Gemini models
    model_base = model.split("/")[-1] if "/" in model else model
    if not model_base.startswith("gemini"):
        raise HTTPException(status_code=403, detail=f"Model '{model}' not allowed")

    contents = request.get("contents")
    config = request.get("config", {})

    # --- Redis cache: check for cached result ---
    is_search = _has_google_search_tool(config)
    has_images = _has_inline_images(contents)
    # Cache text-only requests (Google Search + pure text prompts). Skip image requests (unique per patient).
    cacheable = _redis_client and not has_images
    cache_key = None
    if cacheable:
        prefix = "search" if is_search else "gemini"
        cache_key = _gemini_cache_key(model, contents, config, prefix=prefix)
        try:
            cached = _redis_client.get(cache_key)
            if cached:
                logger.info(f"[Gemini Proxy] Cache HIT ({prefix}) ({cache_key[:50]}…)")
                return _json.loads(cached)
        except Exception as cache_err:
            logger.warning(f"[Redis] Cache read error: {cache_err}")

    # Convert camelCase keys from JS frontend to snake_case for Python SDK
    snake_contents = _convert_keys(contents, _camel_to_snake)
    snake_config = _convert_keys(config, _camel_to_snake)

    # Add role to contents if missing (Vertex AI requires it)
    if isinstance(snake_contents, list):
        for c in snake_contents:
            if isinstance(c, dict) and "role" not in c:
                c["role"] = "user"
    elif isinstance(snake_contents, dict) and "role" not in snake_contents:
        snake_contents["role"] = "user"

    try:
        logger.info(f"[Gemini Proxy] → {model}{' (Google Search)' if is_search else ''}{' (with images)' if has_images else ''}")
        response = _gemini_client.models.generate_content(
            model=model,
            contents=snake_contents,
            config=snake_config,
        )
        result = _serialize_response(response)

        # --- Redis cache: store successful results ---
        if cacheable and cache_key and result.get("candidates"):
            try:
                ttl = REDIS_SEARCH_CACHE_TTL if is_search else REDIS_GEMINI_CACHE_TTL
                _redis_client.setex(cache_key, ttl, _json.dumps(result))
                logger.info(f"[Gemini Proxy] Cached result ({cache_key[:50]}…, TTL={ttl}s)")
            except Exception as cache_err:
                logger.warning(f"[Redis] Cache write error: {cache_err}")

        return result
    except Exception as e:
        logger.error(f"[Gemini Proxy] Error: {e}")
        raise HTTPException(status_code=502, detail=str(e))


# --------------------------------------------------------------------------
# Timeline Narration — AI-generated rich narration for each stage
# --------------------------------------------------------------------------

class TimelineStage(BaseModel):
    timeframe: str
    label: str
    legend: Optional[str] = None
    description: Optional[str] = None
    clinicalNotes: Optional[str] = None

class NarrateTimelineRequest(BaseModel):
    stages: List[TimelineStage]
    procedure: str
    patient_name: str = "the patient"
    intensity: str = "balanced"

@app.post("/api/timeline/narrate")
async def narrate_timeline(req: NarrateTimelineRequest):
    """Generate rich AI narrations for each timeline stage using Gemini."""
    if not _gemini_client:
        raise HTTPException(status_code=503, detail="Gemini client not initialized")

    stages_text = "\n".join(
        f"Stage {i+1} — {s.timeframe}: {s.legend or s.label}"
        f"{(' — ' + s.description) if s.description else ''}"
        f"{(' | Clinical: ' + s.clinicalNotes) if s.clinicalNotes else ''}"
        for i, s in enumerate(req.stages)
    )

    prompt = f"""You are a warm, knowledgeable cosmetic surgery consultant narrating a patient's
recovery timeline. The patient's name is {req.patient_name} and they are undergoing
{req.procedure.replace('_', ' ')} ({req.intensity} intensity).

Generate a spoken narration for EACH of the following {len(req.stages)} recovery stages.
Each narration should be 3-4 sentences, spoken directly to the patient in second person ("you").

Requirements:
- Be warm, encouraging, and medically informative
- Explain what is ACTUALLY happening to their body at this stage (biology, healing process)
- Set realistic expectations — what they will see, feel, and experience
- Include a practical tip or reassurance specific to that stage
- Make each stage feel different and progressive — build excitement toward the final result
- Do NOT just read back the stage label — provide NEW clinical insight and emotional context
- Sound natural, like a caring doctor speaking to a patient in person
- For the final stage, be celebratory and uplifting

STAGES:
{stages_text}

Return ONLY a JSON array of strings, one narration per stage. No markdown, no code fences.
Example: ["Stage 1 narration...", "Stage 2 narration...", ...]"""

    try:
        from google.genai import types as _gtypes
        response = _gemini_client.models.generate_content(
            model="gemini-3-pro-preview",
            contents=_gtypes.Content(
                role="user",
                parts=[_gtypes.Part(text=prompt)],
            ),
            config=_gtypes.GenerateContentConfig(
                temperature=0.8,
                max_output_tokens=4096,
                response_mime_type="application/json",
            ),
        )
        raw = response.text.strip()
        # Parse the JSON array
        narrations = _json.loads(raw)
        if not isinstance(narrations, list):
            raise ValueError("Expected JSON array")
        # Pad or trim to match stage count
        while len(narrations) < len(req.stages):
            narrations.append(f"Stage {len(narrations)+1} of your recovery journey.")
        narrations = narrations[:len(req.stages)]
        logger.info(f"[Timeline Narrate] Generated {len(narrations)} narrations for {req.procedure}")
        return {"narrations": narrations}
    except Exception as e:
        logger.error(f"[Timeline Narrate] Gemini error: {e}")
        raise HTTPException(status_code=502, detail=f"Narration generation failed: {str(e)}")


# --------------------------------------------------------------------------
# Send PIN Email via Resend
# --------------------------------------------------------------------------

RESEND_API_KEY = os.getenv("RESEND_API_KEY", "re_8qVGLNHW_H1V82xtM3X3k5mvPFJk2T2dH")


class SendPinRequest(BaseModel):
    patient_email: str
    patient_name: str
    pin: str
    procedure: str
    doctor_name: str = "Dr. Sarah Mitchell"


@app.post("/api/send-pin")
async def send_pin_email(req: SendPinRequest):
    """Send patient access PIN via Resend email."""
    if not RESEND_API_KEY:
        raise HTTPException(status_code=503, detail="RESEND_API_KEY not configured. Set it as an environment variable.")
    import urllib.request

    html_body = f"""
    <div style="font-family: 'Inter', Arial, sans-serif; max-width: 520px; margin: 0 auto; padding: 40px 24px; background: #F3F6F9;">
      <div style="background: white; border-radius: 24px; padding: 40px 32px; box-shadow: 0 4px 20px rgba(0,0,0,0.06);">
        <div style="text-align: center; margin-bottom: 32px;">
          <div style="display: inline-block; background: linear-gradient(135deg, #2563EB, #1D4ED8); color: white; width: 48px; height: 48px; line-height: 48px; border-radius: 12px; font-size: 24px;">&#9829;</div>
          <h1 style="color: #1E293B; font-size: 22px; margin: 16px 0 4px;">VitaCare Journey</h1>
          <p style="color: #64748B; font-size: 13px; margin: 0;">Your Clinical Recovery Portal</p>
        </div>
        <p style="color: #334155; font-size: 15px; line-height: 1.6;">
          Hello <strong>{req.patient_name}</strong>,
        </p>
        <p style="color: #334155; font-size: 15px; line-height: 1.6;">
          {req.doctor_name} has created a personalized <strong>{req.procedure}</strong> recovery plan for you.
          Use the PIN below to access your patient portal, track your recovery timeline, and speak with <strong>Vita</strong> — your AI care companion.
        </p>
        <div style="background: linear-gradient(135deg, #EFF6FF, #DBEAFE); border: 2px solid #BFDBFE; border-radius: 16px; padding: 24px; text-align: center; margin: 24px 0;">
          <p style="color: #64748B; font-size: 10px; font-weight: 800; letter-spacing: 2px; text-transform: uppercase; margin: 0 0 8px;">Your Access PIN</p>
          <p style="color: #1E293B; font-size: 28px; font-weight: 900; font-family: monospace; letter-spacing: 3px; margin: 0;">{req.pin}</p>
        </div>
        <p style="color: #64748B; font-size: 13px; text-align: center;">
          Enter this PIN at the VitaCare patient portal to view your clinical report, recovery timeline, and animated portrait.
        </p>
        <hr style="border: none; border-top: 1px solid #E2E8F0; margin: 24px 0;" />
        <p style="color: #94A3B8; font-size: 11px; text-align: center; line-height: 1.5;">
          This is a confidential medical communication from VitaCare Journey.<br/>
          If you did not request this, please disregard this email.
        </p>
      </div>
    </div>
    """

    payload = _json.dumps({
        "from": "VitaCare Journey <onboarding@resend.dev>",
        "to": [req.patient_email],
        "subject": f"Your VitaCare Recovery PIN — {req.procedure.replace('_', ' ').title()}",
        "html": html_body,
    }).encode("utf-8")

    request = urllib.request.Request(
        "https://api.resend.com/emails",
        data=payload,
        headers={
            "Authorization": f"Bearer {RESEND_API_KEY}",
            "Content-Type": "application/json",
            "User-Agent": "VitaCare/1.0",
        },
        method="POST",
    )

    try:
        with urllib.request.urlopen(request, timeout=10) as resp:
            result = _json.loads(resp.read().decode())
            logger.info(f"[Resend] Email sent to {req.patient_email}: {result.get('id')}")
            return {"success": True, "email_id": result.get("id")}
    except urllib.error.HTTPError as e:
        body = e.read().decode() if e.fp else ""
        logger.error(f"[Resend] HTTP {e.code}: {body}")
        try:
            detail = _json.loads(body).get("message", body)
        except Exception:
            detail = body or str(e)
        raise HTTPException(status_code=502, detail=f"Resend error: {detail}")
    except Exception as e:
        logger.error(f"[Resend] Failed to send email: {e}")
        raise HTTPException(status_code=502, detail=f"Email send failed: {str(e)}")


# --------------------------------------------------------------------------
# Login Notification Email via Resend
# --------------------------------------------------------------------------

ADMIN_EMAIL = "eimispacheco@gmail.com"


class NotifyLoginRequest(BaseModel):
    login_type: str  # "surgeon" or "patient"
    name: str = "Unknown"
    email: str = ""
    pin: str = ""
    procedure: str = ""
    metadata: dict = {}


@app.post("/api/notify-login")
async def notify_login(req: NotifyLoginRequest):
    """Send a login notification email to the admin via Resend."""
    if not RESEND_API_KEY:
        return {"success": False, "reason": "RESEND_API_KEY not configured"}
    import urllib.request
    from datetime import datetime

    now = datetime.utcnow().strftime("%Y-%m-%d %H:%M:%S UTC")
    is_doctor = req.login_type == "surgeon"

    if is_doctor:
        subject = f"🩺 Doctor Login — {req.name}"
        badge_color = "#2563EB"
        badge_label = "SURGEON LOGIN"
        details = f"""
        <tr><td style="color:#64748B;padding:6px 12px;font-size:13px;">Name</td><td style="color:#1E293B;padding:6px 12px;font-size:13px;font-weight:600;">{req.name}</td></tr>
        <tr><td style="color:#64748B;padding:6px 12px;font-size:13px;">Email</td><td style="color:#1E293B;padding:6px 12px;font-size:13px;font-weight:600;">{req.email}</td></tr>
        """
    else:
        subject = f"🔑 Patient Access — PIN {req.pin}"
        badge_color = "#059669"
        badge_label = "PATIENT ACCESS"
        proc_label = req.procedure.replace("_", " ").title() if req.procedure else "N/A"
        details = f"""
        <tr><td style="color:#64748B;padding:6px 12px;font-size:13px;">Patient</td><td style="color:#1E293B;padding:6px 12px;font-size:13px;font-weight:600;">{req.name}</td></tr>
        <tr><td style="color:#64748B;padding:6px 12px;font-size:13px;">PIN</td><td style="color:#1E293B;padding:6px 12px;font-size:13px;font-weight:600;font-family:monospace;letter-spacing:2px;">{req.pin}</td></tr>
        <tr><td style="color:#64748B;padding:6px 12px;font-size:13px;">Procedure</td><td style="color:#1E293B;padding:6px 12px;font-size:13px;font-weight:600;">{proc_label}</td></tr>
        """

    html_body = f"""
    <div style="font-family:'Inter',Arial,sans-serif;max-width:480px;margin:0 auto;padding:32px 16px;background:#F3F6F9;">
      <div style="background:white;border-radius:20px;padding:32px 24px;box-shadow:0 4px 20px rgba(0,0,0,0.06);">
        <div style="text-align:center;margin-bottom:24px;">
          <div style="display:inline-block;background:linear-gradient(135deg,#2563EB,#1D4ED8);color:white;width:40px;height:40px;line-height:40px;border-radius:10px;font-size:20px;">&#9829;</div>
          <h2 style="color:#1E293B;font-size:18px;margin:12px 0 4px;">VitaCare Journey</h2>
          <span style="display:inline-block;background:{badge_color};color:white;font-size:10px;font-weight:800;letter-spacing:2px;padding:4px 12px;border-radius:6px;">{badge_label}</span>
        </div>
        <table style="width:100%;border-collapse:collapse;margin:16px 0;">
          {details}
          <tr><td style="color:#64748B;padding:6px 12px;font-size:13px;">Time</td><td style="color:#1E293B;padding:6px 12px;font-size:13px;font-weight:600;">{now}</td></tr>
        </table>
        <hr style="border:none;border-top:1px solid #E2E8F0;margin:20px 0;" />
        <p style="color:#94A3B8;font-size:11px;text-align:center;">Automated notification from VitaCare Journey</p>
      </div>
    </div>
    """

    payload = _json.dumps({
        "from": "VitaCare Journey <onboarding@resend.dev>",
        "to": [ADMIN_EMAIL],
        "subject": subject,
        "html": html_body,
    }).encode("utf-8")

    request = urllib.request.Request(
        "https://api.resend.com/emails",
        data=payload,
        headers={
            "Authorization": f"Bearer {RESEND_API_KEY}",
            "Content-Type": "application/json",
            "User-Agent": "VitaCare/1.0",
        },
        method="POST",
    )

    try:
        with urllib.request.urlopen(request, timeout=10) as resp:
            result = _json.loads(resp.read().decode())
            logger.info(f"[Resend] Login notification sent to {ADMIN_EMAIL}: {result.get('id')} ({req.login_type})")
            return {"success": True, "email_id": result.get("id")}
    except Exception as e:
        logger.warning(f"[Resend] Login notification failed (non-blocking): {e}")
        return {"success": False, "reason": str(e)}


# --------------------------------------------------------------------------
# Portrait Frames — Redis-cached for fast patient portal loads
# --------------------------------------------------------------------------

PORTRAIT_CACHE_TTL = 86400  # 24 hours

@app.post("/api/portrait-frames")
async def get_portrait_frames(payload: dict):
    """Download portrait frames from Supabase Storage URLs, with Redis caching.

    Request body: { "urls": ["https://...frame_0.png", ...], "cache_key": "VC-1234" }
    Response:     { "frames": ["base64...", ...], "cached": true/false }
    """
    urls = payload.get("urls") or []
    cache_key_raw = payload.get("cache_key", "")

    if not urls:
        return {"frames": [], "cached": False}

    redis_key = f"vitacare:portrait:{cache_key_raw}" if cache_key_raw else ""

    # Try Redis cache first
    if _redis_client and redis_key:
        try:
            cached = _redis_client.get(redis_key)
            if cached:
                logger.info(f"[Portrait] Cache HIT for {redis_key}")
                return {"frames": _json.loads(cached), "cached": True}
        except Exception as e:
            logger.warning(f"[Portrait] Cache read error: {e}")

    # Download frames from Supabase Storage
    import urllib.request
    frames: list[str] = []
    for url in urls:
        try:
            req = urllib.request.Request(url, headers={"User-Agent": "VitaCare-Backend/1.0"})
            with urllib.request.urlopen(req, timeout=10) as resp:
                data = resp.read()
                frames.append(base64.b64encode(data).decode("ascii"))
        except Exception as e:
            logger.warning(f"[Portrait] Failed to download frame: {url} — {e}")
            frames.append("")

    # Cache in Redis
    if _redis_client and redis_key and any(frames):
        try:
            _redis_client.setex(redis_key, PORTRAIT_CACHE_TTL, _json.dumps(frames))
            logger.info(f"[Portrait] Cached {len(frames)} frames for {redis_key} (TTL={PORTRAIT_CACHE_TTL}s)")
        except Exception as e:
            logger.warning(f"[Portrait] Cache write error: {e}")

    return {"frames": frames, "cached": False}


# --------------------------------------------------------------------------
# Text-to-Speech — Google Cloud Neural voices, Redis-cached
# --------------------------------------------------------------------------

TTS_CACHE_TTL = 86400 * 7  # 7 days — voice audio doesn't change

# Voice map: gender → natural-sounding voice ID
TTS_VOICES = {
    "male":   "en-US-Journey-D",   # conversational, natural male
    "female": "en-US-Journey-F",   # conversational, natural female
}

@app.post("/api/tts/speak")
async def tts_speak(payload: dict):
    """Generate natural speech from text using Google Cloud TTS.

    Request:  { "text": "...", "gender": "male"|"female", "cache_key": "VC-1234" }
    Response: { "audio": "<base64 mp3>", "cached": true/false, "voice": "en-US-..." }
    """
    text = payload.get("text", "").strip()
    gender = payload.get("gender", "male").lower()
    cache_key_raw = payload.get("cache_key", "")

    if not text:
        raise HTTPException(status_code=400, detail="text is required")

    voice_name = TTS_VOICES.get(gender, TTS_VOICES["male"])
    import hashlib
    text_hash = hashlib.md5(text.encode()).hexdigest()[:8]
    redis_key = f"vitacare:tts:{cache_key_raw}:{gender}:{text_hash}" if cache_key_raw else ""

    # Check Redis cache
    if _redis_client and redis_key:
        try:
            cached = _redis_client.get(redis_key)
            if cached:
                logger.info(f"[TTS] Cache HIT for {redis_key}")
                return {"audio": cached, "cached": True, "voice": voice_name}
        except Exception as e:
            logger.warning(f"[TTS] Cache read error: {e}")

    # Generate speech via Google Cloud TTS
    import asyncio
    loop = asyncio.get_event_loop()

    def _synthesize():
        from google.cloud import texttospeech
        client = texttospeech.TextToSpeechClient()
        language_code = "-".join(voice_name.split("-")[:2])

        response = client.synthesize_speech(
            input=texttospeech.SynthesisInput(text=text),
            voice=texttospeech.VoiceSelectionParams(
                language_code=language_code,
                name=voice_name,
            ),
            audio_config=texttospeech.AudioConfig(
                audio_encoding=texttospeech.AudioEncoding.MP3,
                speaking_rate=0.95,
            ),
        )
        return response.audio_content

    try:
        audio_bytes = await loop.run_in_executor(None, _synthesize)
        audio_b64 = base64.b64encode(audio_bytes).decode("ascii")
    except Exception as e:
        logger.error(f"[TTS] Synthesis failed: {e}")
        raise HTTPException(status_code=502, detail=f"TTS synthesis failed: {str(e)}")

    # Cache in Redis
    if _redis_client and redis_key:
        try:
            _redis_client.setex(redis_key, TTS_CACHE_TTL, audio_b64)
            logger.info(f"[TTS] Cached audio for {redis_key} (TTL={TTS_CACHE_TTL}s)")
        except Exception as e:
            logger.warning(f"[TTS] Cache write error: {e}")

    return {"audio": audio_b64, "cached": False, "voice": voice_name}


# --------------------------------------------------------------------------
# Clinical Report PDF Generation — Foxit Document Generation + PDF Services
# --------------------------------------------------------------------------

from shared.foxit_report import generate_clinical_report_pdf as _generate_report_pdf


class _GenerateReportRequest(BaseModel):
    caseId: str
    patientName: str = "N/A"
    nationalId: str = "N/A"
    patientAge: Optional[int] = None
    patientGender: str = "N/A"
    procedureLabel: str = "N/A"
    patientAccessPin: str = "N/A"
    clinicalDisclaimer: str = ""
    analysis: Dict[str, Any] = {}
    recoveryPhases: List[Dict[str, Any]] = []
    beforeImage: str = ""
    afterImage: str = ""


@app.post("/api/report/generate")
async def generate_clinical_report(req: _GenerateReportRequest):
    """Generate a clinical PDF report via Foxit Document Generation + PDF Services."""
    # Check for DocGen credentials (FOXIT_DOCGEN_CLIENT_ID or fallback FOXIT_CLIENT_ID)
    docgen_id = os.getenv("FOXIT_DOCGEN_CLIENT_ID", "") or os.getenv("FOXIT_CLIENT_ID", "")
    docgen_secret = os.getenv("FOXIT_DOCGEN_CLIENT_SECRET", "") or os.getenv("FOXIT_CLIENT_SECRET", "")
    if not docgen_id or not docgen_secret:
        raise HTTPException(
            status_code=503,
            detail="Foxit API credentials not configured. Set FOXIT_DOCGEN_CLIENT_ID and FOXIT_DOCGEN_CLIENT_SECRET (or FOXIT_CLIENT_ID and FOXIT_CLIENT_SECRET).",
        )

    import asyncio
    loop = asyncio.get_event_loop()

    try:
        report_data = req.dict()
        logger.info("[Report] Generating PDF for case %s via Foxit APIs...", req.caseId)
        logger.info("[Report] FOXIT_DOCGEN_CLIENT_ID: %s", "SET" if docgen_id else "NOT SET")
        logger.info("[Report] FOXIT_PDF_CLIENT_ID: %s", "SET" if os.getenv("FOXIT_PDF_CLIENT_ID", "") or os.getenv("FOXIT_CLIENT_ID", "") else "NOT SET")
        logger.info("[Report] report_data keys: %s", list(report_data.keys()))
        logger.info("[Report] analysis keys: %s", list(report_data.get("analysis", {}).keys()))

        # Run synchronous Foxit calls in a thread executor (same pattern as TTS)
        pdf_base64 = await loop.run_in_executor(None, _generate_report_pdf, report_data)

        logger.info("[Report] PDF generated for case %s (%d chars base64)", req.caseId, len(pdf_base64))
        return {"success": True, "pdfBase64": pdf_base64}

    except FileNotFoundError as e:
        logger.error("[Report] Template file not found: %s", str(e), exc_info=True)
        raise HTTPException(status_code=500, detail=f"Report template not found: {str(e)}")
    except Exception as e:
        logger.error("[Report] PDF generation failed: %s", str(e), exc_info=True)
        raise HTTPException(status_code=502, detail=f"Report generation failed: {str(e)}")


# --------------------------------------------------------------------------
# GCS Signed URL — re-sign a permanent GCS URI for playback
# --------------------------------------------------------------------------

@app.post("/api/sign-url")
async def sign_gcs_url(payload: dict):
    """Generate a fresh signed URL from a permanent GCS URI.

    Request: { "gcs_uri": "gs://vitacare-journey/portraits/vp_.../video.mp4" }
    Response: { "url": "https://storage.googleapis.com/..." }
    """
    gcs_uri = payload.get("gcs_uri", "")
    if not gcs_uri or not gcs_uri.startswith("gs://"):
        raise HTTPException(status_code=400, detail="Valid gcs_uri (gs://...) is required")

    url = get_signed_url(gcs_uri, expiration_minutes=60)
    return {"url": url}


# --------------------------------------------------------------------------
# Health Check
# --------------------------------------------------------------------------

@app.get("/health")
async def health_check():
    redis_ok = False
    cached_keys = 0
    cached_portraits = 0
    if _redis_client:
        try:
            _redis_client.ping()
            redis_ok = True
            cached_keys = len(_redis_client.keys("vitacare:search:*"))
            cached_gemini = len(_redis_client.keys("vitacare:gemini:*"))
            cached_portraits = len(_redis_client.keys("vitacare:portrait:*"))
        except Exception:
            cached_gemini = 0
            pass
    return {
        "status": "healthy",
        "service": "vitacare-main-backend",
        "redis": {"connected": redis_ok, "cached_searches": cached_keys, "cached_gemini": cached_gemini, "cached_portraits": cached_portraits},
    }
