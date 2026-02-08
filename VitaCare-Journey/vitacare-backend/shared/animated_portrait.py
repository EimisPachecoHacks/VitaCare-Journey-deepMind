"""
Animated Portrait Generator for VitaCare Journey
Uses Gemini 3 Pro Image Preview to generate CONSISTENT portrait frames.

Strategy:
  - Each batch asks Gemini for a 3×3 grid (9 cells) with 8 expressions + 1 repeat.
  - We extract the first 8 cells from each grid.
  - Batch 1: baseline from original selfie.
  - Batches 2-7: use original selfie + Batch 1 frame 0 for consistency.
  - Output: 1:1 square grid images, each cell = 1/3 × 1/3 of total.
  - All frames normalized to same dimensions at the end.
  - 7 batches × 8 frames = 56 total frames for smooth animation.
"""

import io
import os
import base64
import time
import logging
import math
from concurrent.futures import ThreadPoolExecutor, as_completed
from typing import Optional, List, Tuple
from google import genai
from google.genai import types
from PIL import Image

logger = logging.getLogger(__name__)
if not logging.getLogger().handlers:
    logging.basicConfig(level=logging.INFO)
logger.setLevel(logging.INFO)

# Configuration
GEMINI_IMAGE_MODEL = "gemini-3-pro-image-preview"

MAX_RETRIES = 3
RETRY_DELAY = 2
NUM_BATCHES = 7
API_TIMEOUT = 120  # seconds — prevent hanging forever on a single API call

def get_gemini_client() -> genai.Client:
    """Initialize and return Gemini client with Vertex AI authentication."""
    project_id = os.environ.get("GOOGLE_CLOUD_PROJECT", os.environ.get("VITE_GCP_PROJECT", ""))
    location = os.environ.get("GOOGLE_CLOUD_LOCATION", "global")
    return genai.Client(vertexai=True, project=project_id, location=location)


# Procedure-specific descriptions — these PRESERVE the already-applied result in the reference image
PROCEDURE_MODIFICATIONS = {
    "rhinoplasty": "The reference shows the post-rhinoplasty result: a refined nose with smoother bridge and defined tip. You MUST preserve this nose shape exactly — do NOT revert to a pre-surgery nose.",
    "facelift": "The reference shows the post-facelift result: tighter jawline, no jowls, smoother neck, lifted cheeks. You MUST preserve this lifted appearance exactly — do NOT revert to a saggy or aged face.",
    "hair_restoration": "The reference shows the post-hair-transplant result: full, dense hair coverage. You MUST preserve this full hair exactly — do NOT show baldness or thinning.",
    "blepharoplasty": "The reference shows the post-blepharoplasty result: refreshed eyelids, no hooding, no under-eye bags. You MUST preserve these refreshed eyes exactly — do NOT revert to droopy or puffy eyelids.",
    "jaw_contour": "The reference shows the post-jaw-contouring result: defined, sculpted jawline and chin. You MUST preserve this defined jaw exactly — do NOT revert to an undefined or weak jawline.",
    "skin_tightening": "The reference shows the post-skin-tightening result: firm, smooth skin with reduced wrinkles. You MUST preserve this firm skin exactly — do NOT revert to loose or wrinkled skin.",
    "acne_scar_treatment": "The reference shows the post-scar-treatment result: smooth, even-textured skin. You MUST preserve this smooth skin exactly — do NOT revert to scarred or uneven skin.",
    "invisalign": "The reference shows the post-orthodontic result: straight, aligned teeth. You MUST preserve these straight teeth exactly — do NOT revert to crooked or misaligned teeth.",
}

DEFAULT_PROCEDURE_MOD = "Reproduce the person EXACTLY as shown in the reference image. Do NOT change their appearance in any way."


# ---------------------------------------------------------------------------
# 7 batches of 8 frames each = 56 frames
# ---------------------------------------------------------------------------
BATCH_EXPRESSIONS = [
    # Batch 1 — Mouth slightly open, comfortably open eyes (BASELINE)
    [
        "Mouth just barely parting, eyes open at a comfortable natural resting level",
        "Mouth slightly open as if about to speak softly, eyes open comfortably and relaxed",
        "Mouth slightly open mid-word, eyes open naturally at resting level",
        "Mouth slightly open forming a soft vowel, eyes open and relaxed",
        "Mouth slightly open in a subtly different position, eyes open at comfortable resting level",
        "Mouth slightly open as if finishing a quiet thought, eyes open naturally",
        "Mouth gently closing, eyes open at resting level, calm",
        "Mouth returning to barely parted, eyes open comfortably and natural",
    ],
    # Batch 2 — Mouth slightly open, eyes a touch more open (attentive)
    [
        "Mouth just beginning to part, eyes open just slightly more than resting — a soft attentive look",
        "Mouth slightly open, eyes open a little wider than resting as if gently interested",
        "Mouth slightly open as if speaking softly, eyes open with subtle attentiveness",
        "Mouth slightly open a bit more, eyes open slightly wider than comfortable resting",
        "Mouth slightly open in a different subtle shape, eyes open with gentle focus",
        "Mouth slightly open, calm conversational look, eyes open a touch more than usual",
        "Mouth gently beginning to close, eyes open with quiet attentiveness",
        "Mouth nearly closed, eyes open slightly more than resting, settling back",
    ],
    # Batch 3 — Mouth closed, eyes softly relaxed (slightly less open)
    [
        "Mouth fully closed, eyes open but softly relaxed — slightly less open than resting, calm",
        "Mouth fully closed, eyes open in a soft relaxed way, lids just slightly lower than resting",
        "Mouth fully closed, eyes open but gently soft, a peaceful contentment",
        "Mouth fully closed, eyes open with soft lids, slightly less open than alert",
        "Mouth fully closed, eyes open in a gentle relaxed way, quiet contemplation",
        "Mouth fully closed, eyes open but softly heavy, composed and present",
        "Mouth fully closed, eyes open with soft relaxed lids, peaceful composure",
        "Mouth fully closed, eyes open returning to comfortable resting level, serene",
    ],
    # Batch 4 — Mouth slightly open, eyes at natural resting level
    [
        "Mouth just barely parting, eyes open at natural resting level, calm attentive look",
        "Mouth slightly open as if starting to speak quietly, eyes open naturally and steady",
        "Mouth slightly open mid-word, eyes open at comfortable default level",
        "Mouth slightly open forming a soft sound, eyes open relaxed and natural",
        "Mouth slightly open in a subtly different position, eyes open at resting level",
        "Mouth slightly open as if ending a quiet phrase, eyes open naturally",
        "Mouth gently starting to close, eyes open and relaxed at resting level",
        "Mouth returning to barely parted, eyes open naturally and calm",
    ],
    # Batch 5 — Mouth closed, eyes gently attentive (slightly more open)
    [
        "Mouth fully closed, eyes open with gentle attentiveness, slightly more open than resting",
        "Mouth fully closed, eyes open a touch wider, quietly alert and composed",
        "Mouth fully closed, eyes open with soft interest, just slightly more open",
        "Mouth fully closed, eyes open a little wider than resting, relaxed presence",
        "Mouth fully closed, eyes open with subtle alertness, quiet confidence",
        "Mouth fully closed, eyes open slightly wider than comfortable resting, aware",
        "Mouth fully closed, eyes open returning toward resting level, peaceful composure",
        "Mouth fully closed, eyes open at comfortable natural level, neutral calm",
    ],
    # Batch 6 — Mouth slightly open, eyes comfortably relaxed (slightly less open)
    [
        "Mouth just barely open, eyes open but comfortably soft — slightly less open than alert",
        "Mouth slightly open as if saying a soft word, eyes open with gentle softness",
        "Mouth slightly open a bit more, eyes open in a relaxed comfortable way",
        "Mouth slightly open in a gentle round shape, eyes open with soft lids",
        "Mouth slightly open in different subtle position, eyes open softly and naturally",
        "Mouth slightly open as if making a quiet point, eyes open in a gentle relaxed way",
        "Mouth gently closing after speaking, eyes open with comfortable softness",
        "Mouth nearly closed, eyes open at natural resting level, relaxed expression",
    ],
    # Batch 7 — Subtle micro-smile, eyes warmly open (slightly more)
    [
        "Very faint hint of a smile forming, lips together, eyes open with a touch of warmth — slightly more open",
        "Barely perceptible micro-smile, eyes open a little more than resting with quiet warmth",
        "Soft subtle micro-smile, eyes open gently wider, calm and warm",
        "Micro-smile holding gently, eyes open with soft warm attentiveness",
        "Micro-smile, eyes open slightly more than resting, quiet warmth",
        "Micro-smile beginning to soften, eyes open returning toward resting level",
        "Micro-smile fading very gently, eyes open at natural comfortable level",
        "Back to neutral calm expression, mouth closed, eyes open at resting level",
    ],
]

BATCH_LABELS = [
    "Mouth slightly open, comfortable eyes (BASELINE)",
    "Mouth slightly open, attentive eyes",
    "Mouth closed, soft relaxed eyes",
    "Mouth slightly open, resting eyes",
    "Mouth closed, gently attentive eyes",
    "Mouth slightly open, soft eyes",
    "Subtle micro-smile, warm eyes",
]


def _get_procedure_mod(procedure: Optional[str]) -> str:
    if procedure and procedure in PROCEDURE_MODIFICATIONS:
        return PROCEDURE_MODIFICATIONS[procedure]
    return DEFAULT_PROCEDURE_MOD


def _split_grid_image(image_bytes: bytes, expected_cells: int = 9) -> List[bytes]:
    """
    Split a composite grid image into individual cell images.

    For square images we always use 3×3 (the grid layout we explicitly
    request in the prompt).  For non-square images we fall back to
    auto-detection that picks the layout whose cells are closest to
    square.
    """
    img = Image.open(io.BytesIO(image_bytes))
    w, h = img.size
    aspect = w / h if h else 1

    # For square images, always use 3×3 — matches our prompt exactly.
    if 0.9 <= aspect <= 1.1:
        best_cols, best_rows = 3, 3
        logger.info("[Grid Split] Square image %dx%d → forcing 3×3 grid.", w, h)
    else:
        # Fallback auto-detection for unexpected aspect ratios
        PORTRAIT_RATIO = 1.0
        best_cols, best_rows = 1, 1
        best_score = float("inf")

        for cols in range(1, 6):
            for rows in range(1, 6):
                total = cols * rows
                if total < 2:
                    continue
                cell_w = w / cols
                cell_h = h / rows
                if cell_w < 100 or cell_h < 100:
                    continue
                cell_ratio = cell_w / cell_h
                ratio_diff = abs(cell_ratio - PORTRAIT_RATIO)
                remainder_penalty = ((w % cols) + (h % rows)) * 0.01
                # Prefer layouts close to expected_cells
                cells_diff_penalty = abs(total - expected_cells) * 0.05
                score = ratio_diff + remainder_penalty + cells_diff_penalty
                if score < best_score:
                    best_score = score
                    best_cols = cols
                    best_rows = rows

    cell_w = w // best_cols
    cell_h = h // best_rows
    actual_cells = best_cols * best_rows

    logger.info(
        "[Grid Split] Image %dx%d → %d×%d grid (%d cells), cell size %dx%d, cell aspect %.2f",
        w, h, best_cols, best_rows, actual_cells, cell_w, cell_h, cell_w / cell_h,
    )

    cells: List[bytes] = []
    for row in range(best_rows):
        for col in range(best_cols):
            left = col * cell_w
            upper = row * cell_h
            right = left + cell_w
            lower = upper + cell_h
            cell_img = img.crop((left, upper, right, lower))
            buf = io.BytesIO()
            cell_img.save(buf, format="PNG")
            cells.append(buf.getvalue())
    return cells


def _extract_frames_from_response(response, expected: int = 8) -> Tuple[List[str], List[str]]:
    """
    Extract individual frames from a Gemini response.

    Every image part is checked individually:
      - If it looks like a single portrait (cell aspect ~0.75), keep as-is.
      - If it looks like a composite grid, split it.
    This handles ALL cases: 8 separate images, 1 big grid, or a mix.

    Returns:
        (processed_frames_b64, raw_image_parts_b64)
        - processed_frames_b64: individual portrait frames after grid splitting
        - raw_image_parts_b64: the unprocessed image parts straight from Gemini (for debug)
    """
    image_parts: List[bytes] = []
    if response.candidates:
        for part in response.candidates[0].content.parts:
            if (
                hasattr(part, "inline_data")
                and part.inline_data
                and part.inline_data.mime_type.startswith("image/")
            ):
                image_parts.append(part.inline_data.data)

    if not image_parts:
        return [], []

    # Save raw image parts for debugging (before any splitting)
    raw_b64 = [base64.b64encode(p).decode("utf-8") for p in image_parts]

    logger.info("[Animated Portrait] Got %d image part(s) from Gemini.", len(image_parts))

    all_frames: List[bytes] = []
    for img_data in image_parts:
        img = Image.open(io.BytesIO(img_data))
        w, h = img.size
        aspect = w / h if h else 1

        # Decide: single portrait or composite grid?
        # With 1:1 aspect ratio, both single portraits AND grid composites are square.
        # So we can't rely on aspect ratio alone. Instead:
        # - If we got enough separate images already, each one is likely a single portrait
        # - If we got few images but expect many, they're likely grids to split
        # - Also: a single 512x512 portrait is small; a 2x4 grid at 1024x2048 or
        #   2x2 grid at 1024x1024 is larger. Use 600px as the threshold for a single face.
        is_single = (w <= 600 and h <= 600)

        if is_single:
            logger.info("[Animated Portrait]   Part %dx%d (aspect %.2f) → single portrait", w, h, aspect)
            all_frames.append(img_data)
        else:
            logger.info("[Animated Portrait]   Part %dx%d (aspect %.2f) → composite grid, splitting...", w, h, aspect)
            cells = _split_grid_image(img_data, expected_cells=9)
            logger.info("[Animated Portrait]   Split into %d cells.", len(cells))
            all_frames.extend(cells)

    logger.info("[Animated Portrait] Extracted %d total frames (expected %d) from %d image parts.", len(all_frames), expected, len(image_parts))
    return [base64.b64encode(f).decode("utf-8") for f in all_frames[:expected]], raw_b64


def _normalize_frame_dimensions(frames: List[str]) -> List[str]:
    """
    Resize ALL frames to match the dimensions of frame 0.
    This ensures no zoom/crop differences between batches.
    """
    if len(frames) <= 1:
        return frames

    first_img = Image.open(io.BytesIO(base64.b64decode(frames[0])))
    target_w, target_h = first_img.size
    logger.info("[Normalize] Target dimensions: %dx%d (from frame 0)", target_w, target_h)

    normalized: List[str] = [frames[0]]
    resized_count = 0
    for frame_b64 in frames[1:]:
        img = Image.open(io.BytesIO(base64.b64decode(frame_b64)))
        if img.size != (target_w, target_h):
            img = img.resize((target_w, target_h), Image.LANCZOS)
            resized_count += 1
        buf = io.BytesIO()
        img.save(buf, format="PNG")
        normalized.append(base64.b64encode(buf.getvalue()).decode("utf-8"))

    if resized_count > 0:
        logger.info("[Normalize] Resized %d/%d frames to %dx%d", resized_count, len(frames) - 1, target_w, target_h)
    return normalized


def _api_call_with_retry(client, contents, batch_num: int):
    """Make a Gemini API call with retry logic and detailed logging."""
    for attempt in range(MAX_RETRIES):
        t0 = time.time()
        logger.info(
            "[Animated Portrait] Batch %d: API call starting (attempt %d/%d, timeout=%ds)...",
            batch_num, attempt + 1, MAX_RETRIES, API_TIMEOUT,
        )
        try:
            response = client.models.generate_content(
                model=GEMINI_IMAGE_MODEL,
                contents=contents,
                config=types.GenerateContentConfig(
                    response_modalities=["TEXT", "IMAGE"],
                    temperature=0.4,
                    image_config=types.ImageConfig(
                        aspect_ratio="1:1",
                    ),
                    httpOptions=types.HttpOptions(timeout=API_TIMEOUT * 1000),
                ),
            )
            elapsed = time.time() - t0
            # Count images in response
            n_images = 0
            if response.candidates:
                for part in response.candidates[0].content.parts:
                    if hasattr(part, "inline_data") and part.inline_data and part.inline_data.mime_type.startswith("image/"):
                        n_images += 1
            logger.info(
                "[Animated Portrait] Batch %d: API call returned in %.1fs — %d images in response.",
                batch_num, elapsed, n_images,
            )
            return response
        except Exception as api_error:
            elapsed = time.time() - t0
            error_str = str(api_error)
            logger.error(
                "[Animated Portrait] Batch %d: API call FAILED after %.1fs — %s",
                batch_num, elapsed, error_str[:200],
            )
            is_retryable = (
                "429" in error_str
                or "RESOURCE_EXHAUSTED" in error_str
                or "timeout" in error_str.lower()
                or "timed out" in error_str.lower()
            )
            if is_retryable:
                if attempt < MAX_RETRIES - 1:
                    wait_time = RETRY_DELAY * (2 ** attempt)
                    logger.warning(
                        "[Animated Portrait] Batch %d: %s, retrying in %ds (attempt %d/%d)...",
                        batch_num, "timeout" if "timeout" in error_str.lower() else "rate limit",
                        wait_time, attempt + 1, MAX_RETRIES,
                    )
                    time.sleep(wait_time)
                    continue
                else:
                    raise Exception("High demand — please try again in a moment.")
            elif any(kw in error_str.upper() for kw in ["BLOCKED", "SAFETY", "POLICY"]):
                raise Exception("Couldn't generate portrait frames. Please try a different photo.")
            else:
                raise


def _run_single_batch(
    client,
    batch_idx: int,
    selfie_part: types.Part,
    baseline_frame_part: types.Part,
    procedure_mod: str,
    procedure_label: str,
) -> Tuple[int, List[str], List[str]]:
    """Run a single follow-up batch (2-7). Returns (batch_idx, frames, raw_parts)."""
    batch_num = batch_idx + 1
    expressions = BATCH_EXPRESSIONS[batch_idx]
    label = BATCH_LABELS[batch_idx]

    logger.info("[Animated Portrait] Starting batch %d/%d (%s)...", batch_num, NUM_BATCHES, label)

    expression_list = "\n".join(f"{i+1}. {expr}" for i, expr in enumerate(expressions))

    prompt = f"""You are given TWO reference images:
1. IMAGE 1: The patient's original photo (for identity reference only).
2. IMAGE 2: The FINAL POST-PROCEDURE portrait (this is how the person looks NOW, after their {procedure_label}). This is the TARGET appearance you must reproduce.

CRITICAL: IMAGE 2 shows the FINAL HEALED RESULT of the {procedure_label}. You MUST reproduce the person EXACTLY as they appear in IMAGE 2 — including all post-procedure improvements. Do NOT revert to IMAGE 1's pre-procedure appearance. {procedure_mod}

Generate photorealistic portrait photographs that look EXACTLY like IMAGE 2 — same person, same hair (color, style, amount), same skin tone, same lighting, same background, same clothing, same framing, same zoom level, same square 1:1 image dimensions, same crop. Do NOT change ANYTHING about the person's appearance or the image framing.

THE ONLY THING YOU CHANGE IS THE FACIAL EXPRESSION (eyes and mouth) as described below.

OUTPUT FORMAT: Output a SINGLE image containing a 3×3 grid (3 columns, 3 rows = 9 cells).
- Each cell MUST be EXACTLY the same dimensions: exactly 1/3 of total image width × 1/3 of total image height.
- Grid lines must be perfectly straight. All 9 cells must be mathematically identical in size.
- Fill cells LEFT-TO-RIGHT, TOP-TO-BOTTOM with the 8 portraits described below.
- The 9th cell (bottom-right) should repeat frame 1.

THE 8 FRAMES + 1 REPEAT (fill the 3×3 grid, left-to-right, top-to-bottom):
{expression_list}
9. (Repeat of frame 1) {expressions[0]}

CRITICAL REQUIREMENTS:
- OUTPUT a SINGLE 3×3 GRID IMAGE — exactly 3 columns and 3 rows
- Each cell MUST be mathematically EXACTLY 1/3 of image width and 1/3 of image height — NO variation
- MUST match IMAGE 2 exactly: same hair, skin, lighting, background, clothing, framing, zoom, dimensions, crop
- ONLY the facial expression (eye openness, mouth openness, smile) changes between cells
- PHOTOREALISTIC: Professional studio photograph quality, sharp detail, even lighting
- SAME zoom level and framing as IMAGE 2 in every cell

ABSOLUTELY FORBIDDEN — DO NOT DO ANY OF THESE:
- Do NOT open the eyes wide or big — eyes must NEVER be wider than a gentle attentive look
- Do NOT close the eyes or blink — eyes must ALWAYS remain open, never shut or half-shut
- The eyes should have SUBTLE NATURAL VARIATION: sometimes slightly more open (attentive), sometimes slightly less open (soft relaxed) — but ALWAYS open, NEVER closed, NEVER wide
- Do NOT raise the eyebrows — eyebrows must stay in their natural resting position
- Do NOT wrinkle the forehead — forehead must remain smooth and relaxed
- Do NOT open the mouth too wide — mouth should only open SLIGHTLY, like quiet natural speech
- Do NOT make big smiles — only very subtle micro-smiles, barely perceptible
- Do NOT make surprise or shock expressions — no wide eyes, no raised brows, no open mouth gasps
- ALL expressions must be SUBTLE, CALM, NATURAL — like a person speaking quietly in conversation"""

    contents = [prompt, selfie_part, baseline_frame_part]

    try:
        response = _api_call_with_retry(client, contents, batch_num)
        batch_frames, raw_parts = _extract_frames_from_response(response, expected=8)
        if not batch_frames:
            logger.error("[Animated Portrait] Batch %d: no frames extracted.", batch_num)
            return (batch_idx, [], raw_parts)
        logger.info("[Animated Portrait] Batch %d complete (%s) — %d frames.", batch_num, label, len(batch_frames))
        return (batch_idx, batch_frames, raw_parts)
    except Exception as e:
        logger.error("[Animated Portrait] Batch %d failed: %s", batch_num, str(e))
        return (batch_idx, [], [])


def generate_animated_portrait(
    selfie_image_base64: str,
    patient_name: Optional[str] = None,
    procedure: Optional[str] = None,
    debug_data: Optional[dict] = None,
) -> List[str]:
    """
    Generate 56 CONSISTENT portrait frames across 7 API calls (8 per call).

    Strategy:
      - Batch 1: uses original selfie → produces baseline frames
      - Batches 2-7: sequential — use original selfie + Batch 1 frame 0
      - Output: 1:1 square images at 2K resolution
      - All frames normalized to matching dimensions at the end

    Args:
        debug_data: If provided, will be populated with raw batch images:
                    {"1": [b64, ...], "2": [b64, ...], ...}

    Returns:
        List of base64-encoded individual portrait frames (~56 frames)
    """
    client = get_gemini_client()
    selfie_bytes = base64.b64decode(selfie_image_base64)
    selfie_part = types.Part.from_bytes(data=selfie_bytes, mime_type="image/jpeg")

    procedure_mod = _get_procedure_mod(procedure)
    procedure_label = (procedure or "cosmetic procedure").replace("_", " ")

    logger.info(
        "[Animated Portrait] Generating %d batches for %s (%s) — sequential with chaining...",
        NUM_BATCHES, patient_name or "patient", procedure_label,
    )

    # ── BATCH 1 (baseline) ───────────────────────────────────────────────
    logger.info("[Animated Portrait] Starting batch 1/%d (%s)...", NUM_BATCHES, BATCH_LABELS[0])

    expression_list = "\n".join(f"{i+1}. {expr}" for i, expr in enumerate(BATCH_EXPRESSIONS[0]))

    baseline_prompt = f"""REFERENCE PHOTO: The attached image shows the FINAL HEALED RESULT of a {procedure_label} procedure. This is how the person looks AFTER their successful surgery/treatment — this is their current appearance.

CRITICAL — PRESERVE THE POST-PROCEDURE APPEARANCE EXACTLY:
- The reference image already shows the FINAL RESULT. Do NOT undo, soften, or revert any changes visible in the image.
- You MUST reproduce this person's appearance EXACTLY as shown — including all post-{procedure_label} improvements.
- {procedure_mod}
- Do NOT make the person look like they did BEFORE the procedure. The reference IS the final result.

Generate photorealistic portrait photographs of THIS EXACT person as they appear in the reference image — same face, same hair (color, style, amount), same skin tone, same post-procedure appearance. The style should be a professional studio headshot with clean, even lighting and a plain white background. Do NOT change ANYTHING about the person's appearance or the image framing between cells.

THE ONLY THING YOU CHANGE IS THE FACIAL EXPRESSION (eyes and mouth) as described below.

OUTPUT FORMAT: Output a SINGLE image containing a 3×3 grid (3 columns, 3 rows = 9 cells).
- Each cell MUST be EXACTLY the same dimensions: exactly 1/3 of total image width × 1/3 of total image height.
- Grid lines must be perfectly straight. All 9 cells must be mathematically identical in size.
- Fill cells LEFT-TO-RIGHT, TOP-TO-BOTTOM with the 8 portraits described below.
- The 9th cell (bottom-right) should repeat frame 1 (neutral expression).

THE 8 FRAMES + 1 REPEAT (fill the 3×3 grid, left-to-right, top-to-bottom):
{expression_list}
9. (Repeat of frame 1) {BATCH_EXPRESSIONS[0][0]}

CRITICAL REQUIREMENTS:
- OUTPUT a SINGLE 3×3 GRID IMAGE — exactly 3 columns and 3 rows
- Each cell MUST be mathematically EXACTLY 1/3 of image width and 1/3 of image height — NO variation
- EVERY cell must have the EXACT same dimensions, zoom level, crop, and framing — no variation whatsoever
- ONLY the facial expression (eye openness, mouth openness, smile) changes between cells
- SAME zoom level and framing in EVERY cell — head and upper shoulders, centered, square 1:1 crop
- CONSISTENCY: Person, hair color, hair style, hair amount, skin tone, lighting, background, clothing, skin texture, framing, zoom level must be PERFECTLY IDENTICAL across all 9 cells
- QUALITY: High-resolution, sharp detail, professional studio photograph — NOT cartoon, NOT illustration, NOT 3D render
- IDENTITY: Must be immediately recognizable as the person in the reference photo
- LIGHTING: Clean, professional studio lighting, soft and even, no harsh shadows
- BACKGROUND: Clean white or very light gray, no distractions

ABSOLUTELY FORBIDDEN — DO NOT DO ANY OF THESE:
- Do NOT open the eyes wide or big — eyes must NEVER be wider than a gentle attentive look
- Do NOT close the eyes or blink — eyes must ALWAYS remain open, never shut or half-shut
- The eyes should have SUBTLE NATURAL VARIATION: sometimes slightly more open (attentive), sometimes slightly less open (soft relaxed) — but ALWAYS open, NEVER closed, NEVER wide
- Do NOT raise the eyebrows — eyebrows must stay in their natural resting position
- Do NOT wrinkle the forehead — forehead must remain smooth and relaxed
- Do NOT open the mouth too wide — mouth should only open SLIGHTLY, like quiet natural speech
- Do NOT make big smiles — only very subtle micro-smiles, barely perceptible
- Do NOT make surprise or shock expressions — no wide eyes, no raised brows, no open mouth gasps
- ALL expressions must be SUBTLE, CALM, NATURAL — like a person speaking quietly in conversation"""

    contents = [baseline_prompt, selfie_part]

    response = _api_call_with_retry(client, contents, 1)
    baseline_frames, raw_parts_1 = _extract_frames_from_response(response, expected=8)
    if debug_data is not None:
        debug_data["1"] = raw_parts_1

    if not baseline_frames:
        raise Exception("Batch 1 (baseline) produced no frames.")

    first_frame_bytes = base64.b64decode(baseline_frames[0])
    baseline_frame_part = types.Part.from_bytes(data=first_frame_bytes, mime_type="image/png")
    logger.info("[Animated Portrait] Batch 1 complete — %d frames. Baseline captured.", len(baseline_frames))

    # ── BATCHES 2-7 (sequential — Gemini rate-limits per API key) ────────
    all_frames: List[str] = list(baseline_frames)

    for batch_idx in range(1, NUM_BATCHES):
        _, batch_frames, raw_parts = _run_single_batch(
            client, batch_idx, selfie_part, baseline_frame_part,
            procedure_mod, procedure_label,
        )
        if debug_data is not None:
            debug_data[str(batch_idx + 1)] = raw_parts
        if batch_frames:
            all_frames.extend(batch_frames)
        else:
            logger.warning("[Animated Portrait] Batch %d returned no frames, skipping.", batch_idx + 1)
        # Brief pause between batches
        if batch_idx < NUM_BATCHES - 1:
            time.sleep(1)

    if not all_frames:
        raise Exception("Failed to generate any portrait frames. Please try again.")

    # Normalize all frames to the same dimensions as frame 0
    all_frames = _normalize_frame_dimensions(all_frames)

    logger.info(
        "[Animated Portrait] Generated %d total frames for %s.",
        len(all_frames), patient_name or "patient",
    )
    return all_frames
