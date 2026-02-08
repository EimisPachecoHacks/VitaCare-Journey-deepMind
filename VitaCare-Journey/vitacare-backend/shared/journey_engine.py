"""
Transformation Journey Engine for VitaCare Journey
Uses Gemini 3 Pro with thinking levels to orchestrate journey generation.
Generates a scene-by-scene animated transformation journey showing the
patient's avatar at each recovery milestone.
"""

import json
import os
import logging
import requests
from typing import Dict, List, Any, Optional
from google import genai
from google.genai import types
import base64

logger = logging.getLogger(__name__)
if not logging.getLogger().handlers:
    logging.basicConfig(level=logging.INFO)
logger.setLevel(logging.INFO)

GEMINI_3_MODEL = "gemini-3-pro-preview"
MAX_VALIDATION_RETRIES = 3

REQUIRED_SCENE_COUNT = 8
INTERACTIVE_SCENE_INDICES = {2, 4, 6}
NON_INTERACTIVE_SCENE_INDICES = {1, 3, 5, 7, 8}

VEO_GENERATION_ENDPOINT = os.getenv(
    "VEO_GENERATION_ENDPOINT",
    "http://localhost:9001/generate-journey",
)

# Procedure-specific recovery information
PROCEDURE_RECOVERY_INFO = {
    "rhinoplasty": {
        "timeline": "12-18 months for final results",
        "stages": "Splint removal (week 1) → Swelling subsides (month 1-3) → Tip definition (month 6) → Final contours (month 12+)",
        "key_milestones": "Cast removal at week 1, bridge refinement month 1-3, tip definition month 6-12",
    },
    "facelift": {
        "timeline": "4-6 months for final results",
        "stages": "Compression (week 1) → Suture removal (week 2-3) → Softening (month 1-2) → Final lift (month 4-6)",
        "key_milestones": "Drain removal day 3-5, stitches out week 2, tissue settling month 2-4",
    },
    "hair_restoration": {
        "timeline": "12-18 months for final results",
        "stages": "Initial recovery (day 1-3) → Shock loss (week 2-3) → New growth (month 3-4) → Full density (month 12-18)",
        "key_milestones": "Graft healing week 1, shock loss week 2-3, first new growth month 3-4",
    },
    "blepharoplasty": {
        "timeline": "3-6 months for final results",
        "stages": "Swelling/bruising (week 1) → Suture removal (week 1-2) → Eyes freshen (month 1) → Final result (month 3-6)",
        "key_milestones": "Sutures out week 1, bruising fades week 2-3, final smoothing month 3",
    },
    "jaw_contour": {
        "timeline": "3-6 months for final results",
        "stages": "Swelling (week 1-2) → Definition emerging (month 1) → Jawline visible (month 2-3) → Final contour (month 6)",
        "key_milestones": "Compression garment week 1-2, swelling subsides month 1, definition month 3",
    },
    "skin_tightening": {
        "timeline": "3-6 months for final results",
        "stages": "Redness (day 1-3) → Peeling/healing (week 1-2) → Collagen building (month 1-3) → Full effect (month 6)",
        "key_milestones": "Skin calming week 1, texture improvement month 1, collagen remodeling month 3-6",
    },
    "invisalign": {
        "timeline": "12-18 months for final results",
        "stages": "Initial alignment (month 1-3) → Arch expansion (month 6) → Refinement (month 12) → Retention (month 15+)",
        "key_milestones": "First movements month 1, gaps closing month 6, final alignment month 12",
    },
}


def validate_journey_schema(journey_data: Dict[str, Any]) -> tuple[bool, List[str]]:
    """
    Validates that the journey JSON matches the required schema.
    Returns (is_valid, list_of_errors).
    """
    errors = []

    required_fields = ["journey_id", "title", "description", "procedure", "scenes"]
    for field in required_fields:
        if field not in journey_data:
            errors.append(f"Missing required field: {field}")

    if "scenes" not in journey_data:
        errors.append("Missing 'scenes' field")
        return False, errors

    scenes = journey_data["scenes"]

    if len(scenes) != REQUIRED_SCENE_COUNT:
        errors.append(f"Expected {REQUIRED_SCENE_COUNT} scenes, got {len(scenes)}")

    for i, scene in enumerate(scenes, start=1):
        scene_num = scene.get("scene_number", i)

        required_scene_fields = ["scene_number", "interaction", "video_url", "prompt", "dialogue"]
        for field in required_scene_fields:
            if field not in scene:
                errors.append(f"Scene {scene_num}: Missing required field '{field}'")

        is_interactive = scene.get("interaction", False)
        should_be_interactive = scene_num in INTERACTIVE_SCENE_INDICES

        if is_interactive != should_be_interactive:
            errors.append(
                f"Scene {scene_num}: interaction should be {should_be_interactive}, got {is_interactive}"
            )

        if is_interactive:
            interactive_fields = [
                "interaction_mode", "task", "expected_response",
                "correct_feedback_url", "incorrect_feedback_url", "idle_url"
            ]
            for field in interactive_fields:
                if field not in scene:
                    errors.append(f"Scene {scene_num}: Interactive scene missing '{field}'")

        if not is_interactive:
            forbidden_fields = [
                "interaction_mode", "task", "expected_response",
                "correct_feedback_url", "incorrect_feedback_url", "idle_url"
            ]
            for field in forbidden_fields:
                if field in scene:
                    errors.append(f"Scene {scene_num}: Non-interactive scene should not have '{field}'")

    return len(errors) == 0, errors


def get_gemini_client() -> genai.Client:
    """Initialize and return Gemini client with Vertex AI authentication."""
    project_id = os.getenv("GOOGLE_CLOUD_PROJECT", "crafty-cairn-469222-a8")
    location = os.getenv("GOOGLE_CLOUD_LOCATION", "global")

    return genai.Client(
        vertexai=True,
        project=project_id,
        location=location
    )


def generate_journey_plan(
    client: genai.Client,
    procedure: str,
    intensity: str,
    patient_name: Optional[str] = None
) -> Dict[str, Any]:
    """
    Phase A: Generate complete transformation journey plan using HIGH thinking.
    Returns a structured journey outline with all 8 scenes.
    """

    recovery_info = PROCEDURE_RECOVERY_INFO.get(procedure, {
        "timeline": "6-12 months",
        "stages": "Recovery → Healing → Improvement → Final Result",
        "key_milestones": "Initial healing, visible improvement, final outcome",
    })

    reference_journey = '''
{
  "journey_id": "hair_restoration_journey",
  "title": "Your Hair Restoration Journey",
  "description": "Follow your transformation from today through to your full, natural-looking results.",
  "procedure": "hair_restoration",
  "intensity": "balanced",
  "skills": ["Recovery Knowledge", "Self-Care", "Patience"],
  "scenes": [
    {
      "scene_number": 1,
      "interaction": false,
      "video_url": "gs://placeholder/scene1.mp4",
      "prompt": "High-quality 3D animated scene. The patient avatar stands in a warm, modern medical consultation room. Soft natural lighting. The avatar looks at a mirror with a calm, hopeful expression. Clean medical environment with plants and warm wood accents. NO text overlays.",
      "dialogue": "This is you, right now. Let me show you the incredible journey ahead."
    },
    {
      "scene_number": 2,
      "interaction": true,
      "interaction_mode": "voice",
      "video_url": "gs://placeholder/scene2.mp4",
      "correct_feedback_url": "gs://placeholder/scene2_correct.mp4",
      "incorrect_feedback_url": "gs://placeholder/scene2_incorrect.mp4",
      "idle_url": "gs://placeholder/scene2_idle.mp4",
      "prompt": "Same warm consultation room. The avatar is shown in the first days after the procedure. Slight redness on the scalp area. The avatar touches their head gently, looking curious. Bright, optimistic lighting. NO text.",
      "dialogue": "Right after the procedure, your scalp needs time to heal. What do you think is most important during this first week?",
      "task": "Answer what is most important during the first week of recovery.",
      "expected_response": "Rest, avoid touching the grafts, keep head elevated, follow doctor instructions"
    }
  ]
}
'''

    planning_prompt = f"""
You are an expert medical visualization content designer creating personalized
transformation journey videos for patients.

PATIENT REQUEST:
- Procedure: {procedure}
- Intensity Level: {intensity}
- Recovery Timeline: {recovery_info['timeline']}
- Key Stages: {recovery_info['stages']}
- Key Milestones: {recovery_info['key_milestones']}
{f"- Patient Name: {patient_name}" if patient_name else ""}

REFERENCE JOURNEY (for schema and style guidance):
{reference_journey}

CRITICAL REQUIREMENTS:

1. CHARACTER CONSISTENCY (CRITICAL):
   - ONLY ONE CHARACTER: the patient's animated avatar
   - NO other characters in any scene — the avatar is ALONE
   - All dialogue is spoken by the avatar or a narrator TO the patient (second person)
   - The avatar is the sole figure throughout all scenes

2. JOURNEY STRUCTURE (NON-NEGOTIABLE):
   - Exactly 8 scenes
   - Scenes 2, 4, and 6 have interaction checkpoints
   - Scenes 1, 3, 5, 7, and 8 are non-interactive

3. SCENE PURPOSE:
   - Scene 1: BEFORE — Show the patient as they are today. Hopeful, forward-looking. (non-interactive)
   - Scene 2: EARLY RECOVERY (Day 1-7) — Interactive checkpoint about recovery care (INTERACTIVE)
   - Scene 3: HEALING PHASE (Week 2-4) — Show early healing progress (non-interactive)
   - Scene 4: PROGRESS MILESTONE (Month 1-3) — Interactive checkpoint about patience/care (INTERACTIVE)
   - Scene 5: VISIBLE IMPROVEMENT (Month 3-6) — Show significant progress (non-interactive)
   - Scene 6: NEAR-FINAL (Month 6-9) — Interactive checkpoint, spot-the-difference style (INTERACTIVE)
   - Scene 7: FINAL RESULT (Month 12+) — Show the complete transformation (non-interactive)
   - Scene 8: MOTIVATIONAL CLOSE — Avatar speaks directly: "Look at your future you, this can be you" (non-interactive)

4. REQUIRED JSON SCHEMA:
{{
  "journey_id": "unique_id",
  "title": "Journey Title",
  "description": "Brief description",
  "procedure": "{procedure}",
  "intensity": "{intensity}",
  "skills": ["Skill1", "Skill2"],
  "scenes": [
    {{
      "scene_number": 1,
      "interaction": false,
      "video_url": "gs://placeholder/scene1.mp4",
      "prompt": "Detailed Veo video generation prompt",
      "dialogue": "What the narrator/avatar says"
    }},
    {{
      "scene_number": 2,
      "interaction": true,
      "interaction_mode": "voice" or "draw" or "both",
      "video_url": "gs://placeholder/scene2.mp4",
      "correct_feedback_url": "gs://placeholder/scene2_correct.mp4",
      "incorrect_feedback_url": "gs://placeholder/scene2_incorrect.mp4",
      "idle_url": "gs://placeholder/scene2_idle.mp4",
      "prompt": "Detailed Veo prompt",
      "dialogue": "Question or task prompt",
      "task": "Clear description of what the patient needs to do",
      "expected_response": "What constitutes a correct answer"
    }}
  ]
}}

5. DIALOGUE REQUIREMENTS:
   - All dialogue must be concise (6-10 seconds to speak)
   - Warm, reassuring, professional tone
   - Second person ("you", "your") — speaking TO the patient
   - Scene 8 MUST include: "Look at your future you. This can be you."
   - Encouraging and hopeful throughout
   - Medically accurate but accessible language

6. INTERACTION DESIGN:
   - Scene 2: Voice-based recovery knowledge question
   - Scene 4: Voice-based patience/self-care question
   - Scene 6: Visual comparison or voice-based progress recognition
   - Tasks should educate the patient about their recovery
   - Be encouraging, not testing — there are no "wrong" answers, just learning moments

7. VEO PROMPT GUIDELINES:
   - Each prompt: detailed, specific for video generation
   - Maintain visual consistency across all scenes
   - Show REALISTIC recovery progression (including temporary setbacks like swelling)
   - Warm, modern medical environments
   - Soft, professional lighting
   - NO text overlays in videos
   - NO other characters — avatar is always alone
   - Use "animated character", "3D cartoon style" language (Veo safety)
   
   FORBIDDEN in Veo prompts:
   - "patient", "person", "human", "man", "woman" — use "character", "avatar"
   - Violence, scary content, graphic medical details
   - Blood, surgical instruments, open wounds
   - Dark or clinical/cold lighting

8. SCENE 8 — THE "FUTURE YOU" MOMENT:
   This is the emotional climax. The avatar should:
   - Be shown looking confident and happy with their final result
   - Turn to face the camera directly
   - The dialogue MUST say: "Look at your future you. This can be you in a year."
   - Warm, golden lighting. Uplifting mood.

Generate the complete 8-scene journey JSON now.
"""

    response = client.models.generate_content(
        model=GEMINI_3_MODEL,
        contents=planning_prompt,
        config=types.GenerateContentConfig(
            thinking_config=types.ThinkingConfig(
                thinking_level=types.ThinkingLevel.HIGH,
                include_thoughts=False,
            ),
            response_mime_type="application/json",
        ),
    )

    if not response.text:
        raise ValueError("Gemini returned empty response for journey plan")
    try:
        journey_json = json.loads(response.text)
    except json.JSONDecodeError as e:
        logger.error("Failed to parse journey plan JSON: %s\nRaw response: %s", e, response.text[:500])
        raise ValueError(f"Gemini returned invalid JSON for journey plan: {e}")
    return journey_json


def expand_scene(
    client: genai.Client,
    scene_stub: Dict[str, Any],
    journey_context: Dict[str, Any],
    thinking_level: str
) -> Dict[str, Any]:
    """
    Expand a scene stub into a complete scene with detailed prompts.
    """

    scene_num = scene_stub.get("scene_number")
    is_interactive = scene_stub.get("interaction", False)

    expansion_prompt = f"""
You are refining scene {scene_num} of a medical transformation journey video.

JOURNEY CONTEXT:
- Title: {journey_context.get('title')}
- Procedure: {journey_context.get('procedure')}
- Description: {journey_context.get('description')}

SCENE STUB:
{json.dumps(scene_stub, indent=2)}

CHARACTER CONSISTENCY:
- ONLY ONE CHARACTER: the patient's animated avatar
- NO other characters — the avatar is alone in every scene
- All dialogue addresses the viewer in second person

TASK:
{"INTERACTIVE SCENE — " if is_interactive else "NON-INTERACTIVE SCENE — "}
Enhance this scene with:
1. A detailed Veo video generation prompt (200-300 words)
2. Warm, reassuring dialogue (6-10 seconds to speak)
{"3. A clear, answerable task description" if is_interactive else ""}
{"4. Specific expected_response criteria" if is_interactive else ""}

DIALOGUE REQUIREMENTS:
- Concise, warm, professional
- Second person ("you", "your")
- Medically accurate but accessible
- Encouraging and hopeful

{"INTERACTION DESIGN:" if is_interactive else ""}
{"- Tasks should educate about recovery" if is_interactive else ""}
{"- Voice-based preferred for medical Q&A" if is_interactive else ""}
{"- Be encouraging — frame incorrect answers as learning opportunities" if is_interactive else ""}

VEO SAFETY — FORBIDDEN WORDS:
- "patient", "person", "human", "man", "woman", "child"
- Use: "character", "avatar", "animated figure"
- NO blood, surgical tools, graphic medical content
- Warm environments, professional lighting

Return the complete scene JSON.
"""

    response = client.models.generate_content(
        model=GEMINI_3_MODEL,
        contents=expansion_prompt,
        config=types.GenerateContentConfig(
            thinking_config=types.ThinkingConfig(
                thinking_level=thinking_level,
                include_thoughts=False
            ),
            response_mime_type="application/json"
        )
    )

    if not response.text:
        logger.warning("Gemini returned empty response for scene %s expansion, using original", scene_num)
        return scene_stub
    try:
        expanded_scene = json.loads(response.text)
    except json.JSONDecodeError as e:
        logger.error("Failed to parse scene %s expansion JSON: %s\nRaw: %s", scene_num, e, response.text[:500])
        return scene_stub

    if isinstance(expanded_scene, list) and len(expanded_scene) > 0:
        expanded_scene = expanded_scene[0]
    elif not isinstance(expanded_scene, dict):
        logger.warning("Scene %s expansion returned unexpected type, using original", scene_num)
        return scene_stub

    return expanded_scene


def expand_all_scenes(
    client: genai.Client,
    journey_plan: Dict[str, Any]
) -> Dict[str, Any]:
    """
    Phase B: Expand all scenes with appropriate thinking levels.
    HIGH for interactive scenes (2, 4, 6), LOW for non-interactive.
    """

    expanded_scenes = []

    for scene in journey_plan["scenes"]:
        scene_num = scene.get("scene_number")

        if scene_num in INTERACTIVE_SCENE_INDICES:
            thinking_level = types.ThinkingLevel.HIGH
        else:
            thinking_level = types.ThinkingLevel.LOW

        expanded_scene = expand_scene(
            client=client,
            scene_stub=scene,
            journey_context={
                "title": journey_plan.get("title"),
                "procedure": journey_plan.get("procedure"),
                "description": journey_plan.get("description"),
            },
            thinking_level=thinking_level
        )

        expanded_scenes.append(expanded_scene)

    journey_plan["scenes"] = expanded_scenes
    return journey_plan


def repair_journey_with_gemini(
    client: genai.Client,
    journey_data: Dict[str, Any],
    validation_errors: List[str]
) -> Dict[str, Any]:
    """
    Use Gemini to repair a failed journey based on validation errors.
    """

    repair_prompt = f"""
The following transformation journey JSON has validation errors. Fix them.

VALIDATION ERRORS:
{chr(10).join(f"- {error}" for error in validation_errors)}

CURRENT JSON:
{json.dumps(journey_data, indent=2)}

REQUIREMENTS:
- Exactly 8 scenes
- Only scenes 2, 4, 6 should have "interaction": true
- Interactive scenes MUST have: interaction_mode, task, expected_response,
  correct_feedback_url, incorrect_feedback_url, idle_url
- Non-interactive scenes MUST NOT have those fields
- All scenes must have: scene_number, interaction, video_url, prompt, dialogue

Return the corrected journey JSON.
"""

    response = client.models.generate_content(
        model=GEMINI_3_MODEL,
        contents=repair_prompt,
        config=types.GenerateContentConfig(
            thinking_config=types.ThinkingConfig(
                thinking_level=types.ThinkingLevel.HIGH,
                include_thoughts=False,
            ),
            response_mime_type="application/json",
        ),
    )

    if not response.text:
        raise ValueError("Gemini returned empty response for journey repair")
    try:
        repaired = json.loads(response.text)
    except json.JSONDecodeError as e:
        logger.error("Failed to parse repair JSON: %s\nRaw: %s", e, response.text[:500])
        raise ValueError(f"Gemini returned invalid JSON for repair: {e}")
    return repaired


def generate_journey(
    procedure: str,
    intensity: str,
    patient_name: Optional[str] = None
) -> Dict[str, Any]:
    """
    Main pipeline: Generate a complete transformation journey JSON.
    """

    client = get_gemini_client()

    logger.info("[Phase A] Generating journey plan with HIGH thinking...")
    journey_plan = generate_journey_plan(
        client=client,
        procedure=procedure,
        intensity=intensity,
        patient_name=patient_name
    )

    logger.info("[Phase B] Expanding scenes with mixed thinking levels...")
    complete_journey = expand_all_scenes(client, journey_plan)

    for attempt in range(MAX_VALIDATION_RETRIES):
        logger.info("[Validation] Attempt %d/%d", attempt + 1, MAX_VALIDATION_RETRIES)

        is_valid, errors = validate_journey_schema(complete_journey)

        if is_valid:
            logger.info("[Success] Journey validated successfully!")
            return complete_journey

        logger.warning("[Validation Failed] Errors: %s", errors)

        if attempt < MAX_VALIDATION_RETRIES - 1:
            logger.info("[Repair] Attempting to repair journey...")
            complete_journey = repair_journey_with_gemini(
                client=client,
                journey_data=complete_journey,
                validation_errors=errors
            )
        else:
            raise ValueError(
                f"Journey generation failed after {MAX_VALIDATION_RETRIES} attempts. "
                f"Final errors: {errors}"
            )

    raise ValueError("Journey generation failed — should not reach here")


def convert_journey_to_veo_request(
    journey_data: Dict[str, Any],
    avatar_image_base64: Optional[str] = None
) -> Dict[str, Any]:
    """
    Convert Gemini-generated journey JSON to Veo generation request format.
    """

    veo_scenes = []

    for scene in journey_data["scenes"]:
        veo_scene = {
            "prompt": scene["prompt"],
            "dialogue": scene.get("dialogue"),
            "interaction": scene.get("interaction", False)
        }

        if scene.get("interaction"):
            veo_scene["task"] = scene.get("task")
            veo_scene["expected_response"] = scene.get("expected_response")
            veo_scene["interaction_mode"] = scene.get("interaction_mode", "voice")

        veo_scenes.append(veo_scene)

    veo_request = {
        "scenes": veo_scenes,
        "duration_seconds": 8,
        "aspect_ratio": "16:9",
        "generate_audio": True
    }

    if avatar_image_base64:
        veo_request["style_reference_image_base64"] = avatar_image_base64

    return veo_request


def generate_videos_for_journey(
    journey_data: Dict[str, Any],
    avatar_image_base64: Optional[str] = None
) -> Dict[str, Any]:
    """
    Trigger Veo video generation and return complete journey with video URLs.
    """

    logger.info("[Veo Generation] Converting journey to Veo request format...")
    veo_request = convert_journey_to_veo_request(journey_data, avatar_image_base64)

    logger.info("[Veo Generation] Sending request to: %s", VEO_GENERATION_ENDPOINT)

    response = requests.post(
        VEO_GENERATION_ENDPOINT,
        json=veo_request,
        timeout=7200  # 2 hour timeout for video generation
    )

    if response.status_code != 200:
        raise ValueError(
            f"Veo generation failed with status {response.status_code}: {response.text}"
        )

    veo_response = response.json()

    logger.info("[Veo Generation] Successfully generated all videos!")

    for i, scene in enumerate(journey_data["scenes"]):
        scene["video_url"] = veo_response["scene_video_urls"][i]

        if scene.get("interaction"):
            feedback_urls = veo_response["scene_feedback_urls"][i]
            if feedback_urls:
                scene["correct_feedback_url"] = feedback_urls["correct_url"]
                scene["incorrect_feedback_url"] = feedback_urls["incorrect_url"]

            idle_url = veo_response["scene_idle_urls"][i]
            if idle_url:
                scene["idle_url"] = idle_url

    journey_data["stitched_video_url"] = veo_response["stitched_video_url"]

    return journey_data


def generate_complete_journey(
    procedure: str,
    intensity: str,
    avatar_image_base64: Optional[str] = None,
    patient_name: Optional[str] = None
) -> Dict[str, Any]:
    """
    Complete pipeline: Generate journey JSON with Gemini, then videos with Veo.
    Main entry point for transformation journey generation.
    """

    logger.info("[Pipeline] Step 1: Generating journey JSON with Gemini 3 Pro...")
    journey_data = generate_journey(
        procedure=procedure,
        intensity=intensity,
        patient_name=patient_name
    )

    logger.info("[Pipeline] Journey JSON generated: %s", journey_data.get('journey_id', 'unknown'))

    logger.info("[Pipeline] Step 2: Generating videos with Veo...")
    complete_journey = generate_videos_for_journey(
        journey_data=journey_data,
        avatar_image_base64=avatar_image_base64
    )

    logger.info("[Pipeline] Complete! Journey ready: %s", complete_journey.get('journey_id', 'unknown'))
    return complete_journey
