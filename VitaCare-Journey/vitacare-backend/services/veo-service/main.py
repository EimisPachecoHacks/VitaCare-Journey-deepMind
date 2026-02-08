"""
VitaCare Journey — Veo Video Generation Service

Generates multi-scene transformation journey videos using Veo 3.1,
applies global voice and style constraints, stitches scenes, and returns signed URLs.
"""

import os
import time
import base64
import tempfile
import subprocess
import uuid
import asyncio
import json
import logging
from typing import Any, Dict, List, Optional

try:
    from dotenv import load_dotenv
    load_dotenv(os.path.join(os.path.dirname(__file__), ".env"))
except Exception:
    pass

from fastapi import FastAPI, HTTPException, WebSocket
from fastapi.middleware.cors import CORSMiddleware
from pydantic import BaseModel
from google import genai
from google.genai import types
from google.genai.types import VideoGenerationReferenceImage
from google.cloud import storage

import websockets

logger = logging.getLogger(__name__)
if not logging.getLogger().handlers:
    logging.basicConfig(level=logging.INFO)
logger.setLevel(logging.INFO)


# --------------------------------------------------------------------------
# Configuration
# --------------------------------------------------------------------------

PROJECT_ID = os.environ.get("GOOGLE_CLOUD_PROJECT", "crafty-cairn-469222-a8")
LOCATION = os.environ.get("GOOGLE_CLOUD_REGION", "us-central1")
BUCKET_NAME = os.environ.get("GCS_BUCKET", "vitacare-journey")
VIDEO_MODEL = os.environ.get("VEO_MODEL", "veo-3.1-generate-preview")

REQUIRE_SCENE_COUNT = int(os.environ.get("REQUIRE_SCENE_COUNT", "0"))

DEFAULT_NEGATIVE_PROMPT = (
    "logos, watermarks, text overlays, harsh tone, deep voice, scary mood, "
    "realistic humans, violence, dark lighting, horror, adult themes, "
    "blood, surgical tools, graphic medical content, wounds"
)

GLOBAL_VOICE_PROMPT = (
    "Use a warm, professional narrator voice that is calm, reassuring, and clear. "
    "Use SAME VOICE across all scenes. "
    "Tone should be empathetic, hopeful, and natural with clear articulation. "
    "Avoid cold, clinical, robotic, or overly dramatic delivery."
)

GLOBAL_STYLE_PROMPT = (
    "High-quality 3D animated style with warm color palette and soft, natural lighting. "
    "Professional medical environment with modern, welcoming aesthetics. "
    "Expressive character acting with calm, confident expressions. "
    "Smooth animation and clean composition with gentle depth of field. "
    "\n\n"
    "CRITICAL CHARACTER CONSISTENCY REQUIREMENTS:\n"
    "- The avatar MUST match the provided reference image EXACTLY across ALL scenes\n"
    "- NO redesign, reinterpretation, or variation of the avatar\n"
    "- Keep IDENTICAL: face shape, eyes, skin tone, hair style/color, proportions\n"
    "- The avatar should look like the SAME individual in every scene\n"
    "- Avatar appearance must be perfectly consistent from scene to scene\n"
    "\n"
    "Add gentle, uplifting instrumental background music at low volume under the dialogue."
)


# --------------------------------------------------------------------------
# FastAPI App
# --------------------------------------------------------------------------

app = FastAPI(title="VitaCare Veo Generation Service")

app.add_middleware(
    CORSMiddleware,
    allow_origins=["*"],
    allow_credentials=True,
    allow_methods=["*"],
    allow_headers=["*"],
)


# --------------------------------------------------------------------------
# Voice Agent WebSocket Proxy
# --------------------------------------------------------------------------

@app.websocket("/ws/voice-agent/{session_id}")
async def voice_agent_endpoint(websocket: WebSocket, session_id: str) -> None:
    """WebSocket proxy to standalone voice agent service."""
    await websocket.accept()

    voice_agent_url = os.getenv("VOICE_AGENT_URL", "ws://localhost:9002/ws/voice-agent")
    voice_agent_ws_url = f"{voice_agent_url}/{session_id}"

    logger.info(f"[Voice Agent Proxy] Connecting to {voice_agent_ws_url}")

    try:
        async with websockets.connect(voice_agent_ws_url) as voice_ws:
            async def forward_to_voice():
                try:
                    while True:
                        message = await websocket.receive()
                        if "text" in message:
                            await voice_ws.send(message["text"])
                        elif "bytes" in message:
                            await voice_ws.send(message["bytes"])
                except Exception as e:
                    logger.error(f"[Voice Agent Proxy] Error forwarding to voice: {e}")

            async def forward_from_voice():
                try:
                    async for message in voice_ws:
                        await websocket.send_text(message)
                except Exception as e:
                    logger.error(f"[Voice Agent Proxy] Error forwarding from voice: {e}")

            await asyncio.gather(
                forward_to_voice(),
                forward_from_voice(),
                return_exceptions=True
            )
    except Exception as e:
        logger.error(f"[Voice Agent Proxy] Connection error: {e}")
        try:
            await websocket.close(code=1011, reason=str(e))
        except Exception:
            pass


# --------------------------------------------------------------------------
# Data Models
# --------------------------------------------------------------------------

class Scene(BaseModel):
    prompt: str
    dialogue: Optional[str] = None
    frame_image_base64: Optional[str] = None
    interaction: Optional[bool] = False
    task: Optional[str] = None
    expected_response: Optional[str] = None
    interaction_mode: Optional[str] = "voice"


class GenerateJourneyRequest(BaseModel):
    scenes: List[Scene]
    duration_seconds: int = 8
    aspect_ratio: str = "16:9"
    generate_audio: bool = True
    style_reference_image_base64: Optional[str] = None


class SceneFeedbackUrls(BaseModel):
    correct_url: str
    incorrect_url: str


class SceneMetadata(BaseModel):
    scene_number: int
    interaction: bool
    dialogue: Optional[str] = None
    task: Optional[str] = None
    expected_response: Optional[str] = None
    interaction_mode: Optional[str] = "voice"


class GenerateJourneyResponse(BaseModel):
    stitched_video_url: str
    scene_video_urls: List[str]
    scene_feedback_urls: List[Optional[SceneFeedbackUrls]]
    scene_idle_urls: List[Optional[str]]
    scene_metadata: List[SceneMetadata]


# --------------------------------------------------------------------------
# Utility Functions
# --------------------------------------------------------------------------

def get_signed_url(bucket_name: str, blob_name: str, expires_seconds: int = 3600) -> str:
    from google.oauth2 import service_account
    from datetime import timedelta

    credentials_path = os.environ.get("GOOGLE_APPLICATION_CREDENTIALS")
    if credentials_path and os.path.exists(credentials_path):
        credentials = service_account.Credentials.from_service_account_file(credentials_path)
        client = storage.Client(project=PROJECT_ID, credentials=credentials)
    else:
        client = storage.Client(project=PROJECT_ID)

    bucket = client.bucket(bucket_name)
    blob = bucket.blob(blob_name)
    return blob.generate_signed_url(
        version="v4",
        expiration=timedelta(seconds=expires_seconds),
        method="GET",
    )


def gcs_object_name_from_uri(gcs_uri: str) -> str:
    gs_prefix = f"gs://{BUCKET_NAME}/"
    if gcs_uri.startswith(gs_prefix):
        return gcs_uri[len(gs_prefix):]

    https_prefix = f"https://storage.googleapis.com/{BUCKET_NAME}/"
    if gcs_uri.startswith(https_prefix):
        path_with_query = gcs_uri[len(https_prefix):]
        path = path_with_query.split("?")[0]
        return path

    raise ValueError(f"Unexpected GCS URI format: {gcs_uri[:100]}")


def download_gcs_file(gcs_uri: str, local_path: str) -> None:
    client = storage.Client(project=PROJECT_ID)
    bucket_name, blob_path = gcs_uri.replace("gs://", "").split("/", 1)
    bucket = client.bucket(bucket_name)
    blob = bucket.blob(blob_path)
    blob.download_to_filename(local_path)


def upload_to_gcs(local_path: str, object_name: str) -> str:
    client = storage.Client(project=PROJECT_ID)
    bucket = client.bucket(BUCKET_NAME)
    blob = bucket.blob(object_name)
    blob.upload_from_filename(local_path)
    return f"gs://{BUCKET_NAME}/{object_name}"


def stitch_videos(video_paths: List[str], output_path: str) -> None:
    with tempfile.NamedTemporaryFile(mode="w", suffix=".txt", delete=False) as f:
        concat_file = f.name
        for path in video_paths:
            f.write(f"file '{path}'\n")

    cmd = [
        "ffmpeg", "-y", "-f", "concat", "-safe", "0",
        "-i", concat_file, "-c", "copy", output_path,
    ]
    subprocess.run(cmd, check=True)
    os.remove(concat_file)


def extract_last_frame(video_path: str, output_png_path: str) -> None:
    cmd = [
        "ffmpeg", "-y", "-sseof", "-0.15", "-i", video_path,
        "-vframes", "1", "-q:v", "2", output_png_path,
    ]
    subprocess.run(cmd, check=True, stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL)


def build_prompt(scene_prompt: str, dialogue: Optional[str]) -> str:
    parts = [scene_prompt]
    parts.append(f"Global style rules: {GLOBAL_STYLE_PROMPT}")
    if dialogue:
        parts.append(f'Spoken dialogue: "{dialogue}"')
    parts.append(f"Voice style rules: {GLOBAL_VOICE_PROMPT}")
    return "\n".join(parts)


# --------------------------------------------------------------------------
# Generate Journey API
# --------------------------------------------------------------------------

@app.post("/generate-journey", response_model=GenerateJourneyResponse)
async def generate_journey(req: GenerateJourneyRequest) -> Dict[str, Any]:
    """Generate a multi-scene transformation journey using Veo."""
    logger.info("[VEO] Received request with %d scenes", len(req.scenes))

    if REQUIRE_SCENE_COUNT > 0 and len(req.scenes) != REQUIRE_SCENE_COUNT:
        raise HTTPException(status_code=400, detail=f"Exactly {REQUIRE_SCENE_COUNT} scenes required.")

    if len(req.scenes) <= 0:
        raise HTTPException(status_code=400, detail="At least 1 scene required.")

    client = genai.Client(vertexai=True, project=PROJECT_ID, location=LOCATION)

    journey_id = f"tj_{int(time.time())}_{uuid.uuid4().hex[:8]}"
    scene_gcs_uris: List[str] = []
    local_video_files: List[str] = []
    scene_feedback_signed_urls: List[Optional[SceneFeedbackUrls]] = [None] * len(req.scenes)
    scene_idle_signed_urls: List[Optional[str]] = [None] * len(req.scenes)
    scene_metadata_list: List[SceneMetadata] = []

    # Process avatar reference image
    asset_reference_config = None
    temp_asset_ref_path = None
    if req.style_reference_image_base64:
        logger.info("[ASSET REF] Processing avatar reference image")
        asset_ref_bytes = base64.b64decode(req.style_reference_image_base64)
        fd, temp_asset_ref_path = tempfile.mkstemp(suffix="_asset_ref.png")
        with os.fdopen(fd, "wb") as tmp:
            tmp.write(asset_ref_bytes)

        asset_reference_config = VideoGenerationReferenceImage(
            image=types.Image.from_file(location=temp_asset_ref_path),
            reference_type="asset"
        )
        logger.info("[ASSET REF] Avatar reference loaded for Veo 3.1")

    # Generate individual scenes
    for idx, scene in enumerate(req.scenes):
        logger.info("[VEO] Processing scene %d/%d", idx + 1, len(req.scenes))

        image_part = None
        temp_image_path = None

        if scene.frame_image_base64:
            image_bytes = base64.b64decode(scene.frame_image_base64)
            fd, temp_image_path = tempfile.mkstemp(suffix=".png")
            with os.fdopen(fd, "wb") as tmp:
                tmp.write(image_bytes)
            image_part = types.Image.from_file(location=temp_image_path)

        final_prompt = build_prompt(scene.prompt, scene.dialogue)

        config_params = {
            "aspect_ratio": req.aspect_ratio,
            "number_of_videos": 1,
            "duration_seconds": req.duration_seconds,
            "generate_audio": req.generate_audio,
            "negative_prompt": DEFAULT_NEGATIVE_PROMPT,
            "output_gcs_uri": f"gs://{BUCKET_NAME}/journeys/{journey_id}/scenes/",
        }

        if asset_reference_config:
            config_params["reference_images"] = [asset_reference_config]

        logger.info("[VEO] Calling Veo API for scene %d...", idx + 1)

        operation = client.models.generate_videos(
            model=VIDEO_MODEL,
            prompt=final_prompt,
            image=image_part,
            config=types.GenerateVideosConfig(**config_params),
        )

        poll_count = 0
        while not operation.done:
            await asyncio.sleep(8)
            poll_count += 1
            if poll_count % 10 == 0:
                logger.info("[VEO] Still waiting for scene %d... (%ds)", idx + 1, poll_count * 8)
            operation = client.operations.get(operation)

        if not operation.result or not operation.result.generated_videos:
            error_msg = f"Scene {idx + 1}: Veo generation failed"
            raise HTTPException(status_code=500, detail=error_msg)

        scene_video_uri = operation.result.generated_videos[0].video.uri
        logger.info("[VEO] Scene %d done: %s", idx + 1, scene_video_uri)
        scene_gcs_uris.append(scene_video_uri)

        local_scene_path = tempfile.mktemp(suffix=f"_scene_{idx}.mp4")
        download_gcs_file(scene_video_uri, local_scene_path)
        local_video_files.append(local_scene_path)

        if temp_image_path and os.path.exists(temp_image_path):
            os.remove(temp_image_path)

        # Feedback + idle clips for interactive scenes
        if scene.interaction:
            logger.info("[VEO] Generating feedback clips for scene %d", idx + 1)

            feedback_prefix = f"gs://{BUCKET_NAME}/journeys/{journey_id}/scene_{idx:02d}/feedback/"
            idle_prefix = f"gs://{BUCKET_NAME}/journeys/{journey_id}/scene_{idx:02d}/idle/"

            last_frame_path = tempfile.mktemp(suffix=f"_scene_{idx}_last.png")
            extract_last_frame(local_scene_path, last_frame_path)

            feedback_global_rules = (
                "Create a short reaction clip continuing from the reference frame. "
                "Use the SAME voice, character design, and lighting. "
                "CRITICAL: Voice must be warm, clear, professional narrator quality. "
                "NO raspy, robotic, or distorted audio."
            )

            feedback_correct_prompt = (
                f"{feedback_global_rules}\n\n"
                "Emotion: warm approval and encouragement.\n"
                "Spoken line: 'That's exactly right! Great understanding of your recovery.'\n"
                "Action: gentle smile and approving nod."
            )

            feedback_incorrect_prompt = (
                f"{feedback_global_rules}\n\n"
                "Emotion: gentle, supportive guidance.\n"
                "Spoken line: 'Not quite, but that's okay. Let me help you understand.'\n"
                "Action: gentle head tilt, then reassuring smile."
            )

            async def generate_feedback_clip(*, reference_image_path: str, prompt: str) -> str:
                image_part_fb = types.Image.from_file(location=reference_image_path)
                op = client.models.generate_videos(
                    model=VIDEO_MODEL,
                    prompt=prompt,
                    image=image_part_fb,
                    config=types.GenerateVideosConfig(
                        aspect_ratio=req.aspect_ratio,
                        number_of_videos=1,
                        duration_seconds=4,
                        generate_audio=True,
                        negative_prompt=DEFAULT_NEGATIVE_PROMPT,
                        output_gcs_uri=feedback_prefix,
                    ),
                )
                while not op.done:
                    await asyncio.sleep(8)
                    op = client.operations.get(op)
                if not op.result or not op.result.generated_videos:
                    raise HTTPException(status_code=500, detail="Feedback clip generation failed.")
                return op.result.generated_videos[0].video.uri

            async def generate_idle_clip(*, reference_image_path: str) -> str:
                image_part_idle = types.Image.from_file(location=reference_image_path)
                idle_prompt = (
                    "Short looping idle animation from the reference frame. "
                    "Character does NOT speak. No mouth movements. "
                    "Subtle breathing, gentle blinks, small weight shifts. "
                    "Same design, framing, lighting. Static camera. "
                    "Silent — no music or sound effects. "
                    "Character patiently waits for viewer response."
                )
                op_idle = client.models.generate_videos(
                    model=VIDEO_MODEL,
                    prompt=idle_prompt,
                    image=image_part_idle,
                    config=types.GenerateVideosConfig(
                        aspect_ratio=req.aspect_ratio,
                        number_of_videos=1,
                        duration_seconds=4,
                        generate_audio=False,
                        negative_prompt=f"{DEFAULT_NEGATIVE_PROMPT}, speech, talking",
                        output_gcs_uri=idle_prefix,
                    ),
                )
                while not op_idle.done:
                    await asyncio.sleep(8)
                    op_idle = client.operations.get(op_idle)
                if not op_idle.result or not op_idle.result.generated_videos:
                    raise HTTPException(status_code=500, detail="Idle clip generation failed.")
                return op_idle.result.generated_videos[0].video.uri

            correct_uri = await generate_feedback_clip(reference_image_path=last_frame_path, prompt=feedback_correct_prompt)
            incorrect_uri = await generate_feedback_clip(reference_image_path=last_frame_path, prompt=feedback_incorrect_prompt)
            idle_uri = await generate_idle_clip(reference_image_path=last_frame_path)

            if os.path.exists(last_frame_path):
                os.remove(last_frame_path)

            scene_feedback_signed_urls[idx] = SceneFeedbackUrls(
                correct_url=get_signed_url(BUCKET_NAME, gcs_object_name_from_uri(correct_uri)),
                incorrect_url=get_signed_url(BUCKET_NAME, gcs_object_name_from_uri(incorrect_uri)),
            )
            scene_idle_signed_urls[idx] = get_signed_url(BUCKET_NAME, gcs_object_name_from_uri(idle_uri))

    # Stitch all scenes
    stitched_local_path = tempfile.mktemp(suffix="_journey.mp4")
    stitch_videos(local_video_files, stitched_local_path)

    stitched_object_name = f"journeys/{journey_id}/journey.mp4"
    upload_to_gcs(stitched_local_path, stitched_object_name)
    stitched_signed_url = get_signed_url(BUCKET_NAME, stitched_object_name)

    signed_scene_urls = [
        get_signed_url(BUCKET_NAME, gcs_object_name_from_uri(uri))
        for uri in scene_gcs_uris
    ]

    if temp_asset_ref_path and os.path.exists(temp_asset_ref_path):
        os.remove(temp_asset_ref_path)

    for idx, scene in enumerate(req.scenes):
        scene_metadata_list.append(SceneMetadata(
            scene_number=idx + 1,
            interaction=scene.interaction or False,
            dialogue=scene.dialogue,
            task=scene.task if scene.interaction else None,
            expected_response=scene.expected_response if scene.interaction else None,
            interaction_mode=scene.interaction_mode if scene.interaction else None,
        ))

    return {
        "stitched_video_url": stitched_signed_url,
        "scene_video_urls": signed_scene_urls,
        "scene_feedback_urls": [
            x.model_dump() if isinstance(x, SceneFeedbackUrls) else None
            for x in scene_feedback_signed_urls
        ],
        "scene_idle_urls": scene_idle_signed_urls,
        "scene_metadata": [meta.model_dump() for meta in scene_metadata_list],
    }


@app.get("/health")
async def health_check():
    return {"status": "healthy", "service": "vitacare-veo-service"}
