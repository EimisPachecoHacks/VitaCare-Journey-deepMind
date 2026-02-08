"""
Avatar Generator for VitaCare Journey
Uses Gemini to generate PHOTOREALISTIC enhanced portraits of the real patient.
The output preserves the patient's exact identity — no cartoons, no stylization.
"""

import os
import base64
import time
import logging
from typing import Optional
from google import genai
from google.genai import types

logger = logging.getLogger(__name__)
if not logging.getLogger().handlers:
    logging.basicConfig(level=logging.INFO)
logger.setLevel(logging.INFO)


# ------------------------------------------------------------------------------
# Configuration
# ------------------------------------------------------------------------------

GEMINI_FLASH_MODEL = "gemini-3-pro-preview"
GEMINI_IMAGE_MODEL = "gemini-3-pro-image-preview"


# ------------------------------------------------------------------------------
# Gemini Client Setup (Vertex AI)
# ------------------------------------------------------------------------------

def get_gemini_client() -> genai.Client:
    """Initialize and return Gemini client with Vertex AI authentication."""
    project_id = os.environ.get("GOOGLE_CLOUD_PROJECT", os.environ.get("VITE_GCP_PROJECT", ""))
    location = os.environ.get("GOOGLE_CLOUD_LOCATION", "global")
    return genai.Client(vertexai=True, project=project_id, location=location)


# ------------------------------------------------------------------------------
# Avatar Generation from Selfie (PHOTOREALISTIC)
# ------------------------------------------------------------------------------

def generate_avatar_from_selfie(
    selfie_base64: str,
    patient_name: Optional[str] = None,
    procedure_type: Optional[str] = None
) -> str:
    """
    Generate a photorealistic enhanced portrait from a patient selfie.

    Single-step process: send the selfie directly to Gemini image model
    with instructions to create a clean, professional portrait while
    preserving the person's EXACT identity.

    Args:
        selfie_base64: Base64-encoded patient selfie image
        patient_name: Optional name for the patient
        procedure_type: Optional procedure type for context

    Returns:
        Base64-encoded image of the generated portrait
    """

    client = get_gemini_client()

    # Decode the selfie image
    selfie_bytes = base64.b64decode(selfie_base64)

    # Load the selfie image as a Gemini Part
    selfie_image = types.Part.from_bytes(
        data=selfie_bytes,
        mime_type="image/jpeg"
    )

    logger.info("[Avatar Generation] Generating photorealistic portrait%s...",
                f" for {patient_name}" if patient_name else "")

    prompt = f"""REFERENCE PHOTO: The attached image is a REAL person's photo. You MUST preserve this person's EXACT identity.

TASK: Create a single high-quality PHOTOREALISTIC portrait of this EXACT person.

CRITICAL REQUIREMENTS:
- PHOTOREALISTIC: This must look like a real professional photograph — NOT cartoon, NOT illustration, NOT 3D render, NOT Pixar, NOT anime, NOT stylized in any way
- IDENTITY PRESERVATION: The output must be immediately recognizable as the SAME person in the reference photo
- Preserve EXACTLY: face shape, nose shape, eye shape and color, skin tone, hair style and color, facial hair, ear shape, all facial proportions and unique features
- LIGHTING: Clean, professional studio lighting — soft, bright, even illumination
- BACKGROUND: Clean white or very light gray background
- FRAMING: Head and upper shoulders visible, centered, facing forward
- EXPRESSION: Calm, confident, natural expression — like a professional headshot
- QUALITY: High resolution, sharp details, professional photography quality
- The person should look healthy, well-lit, and natural — like a premium portrait photo
- Do NOT change any facial features — this is the same person, just photographed in ideal conditions

{f"This portrait will be used as a reference for a {procedure_type.replace('_', ' ')} transformation journey." if procedure_type else ""}

Generate a single photorealistic portrait photograph of this exact person."""

    max_retries = 3
    retry_delay = 2

    for attempt in range(max_retries):
        try:
            response = client.models.generate_content(
                model=GEMINI_IMAGE_MODEL,
                contents=[selfie_image, prompt],
                config=types.GenerateContentConfig(
                    response_modalities=["image"],
                    temperature=0.3,
                )
            )
            break
        except Exception as api_error:
            error_str = str(api_error)
            if "429" in error_str or "Resource exhausted" in error_str or "RESOURCE_EXHAUSTED" in error_str:
                if attempt < max_retries - 1:
                    wait_time = retry_delay * (2 ** attempt)
                    logger.warning("[Avatar Generation] Rate limit hit, waiting %ds before retry...", wait_time)
                    time.sleep(wait_time)
                    continue
                else:
                    raise Exception(
                        "We're experiencing high demand. Please try again in a moment."
                    )
            elif any(kw in error_str.upper() for kw in ["BLOCKED", "SAFETY", "INAPPROPRIATE", "POLICY"]):
                raise Exception(
                    "We couldn't process that photo. Please try a different, clear selfie."
                )
            else:
                raise

    # Extract generated image
    generated_image = None
    if response.candidates:
        for part in response.candidates[0].content.parts:
            if hasattr(part, "inline_data") and part.inline_data and part.inline_data.mime_type.startswith("image/"):
                generated_image = part.inline_data.data
                break

    if not generated_image:
        raise Exception("Portrait generation failed. Please try a different photo.")

    logger.info("[Avatar Generation] Successfully generated photorealistic portrait!")
    return base64.b64encode(generated_image).decode("utf-8")


# ------------------------------------------------------------------------------
# Avatar Generation from Description (fallback)
# ------------------------------------------------------------------------------

def generate_avatar_from_description(
    patient_name: str,
    description: str
) -> str:
    """
    Generate a photorealistic portrait from text description only (no selfie).

    Args:
        patient_name: Name of the patient
        description: Text description of the patient's appearance

    Returns:
        Base64-encoded image of the generated portrait
    """

    client = get_gemini_client()

    prompt = f"""Generate a single PHOTOREALISTIC portrait photograph of a person matching this description.

PERSON: {patient_name}
DESCRIPTION: {description}

CRITICAL REQUIREMENTS:
- PHOTOREALISTIC: Must look like a real professional photograph — NOT cartoon, NOT illustration, NOT 3D render, NOT stylized
- Clean, professional studio lighting — soft, bright, even
- Clean white or very light gray background
- Head and upper shoulders visible, centered, facing forward
- Calm, confident, natural expression — like a professional headshot
- High resolution, sharp details, professional photography quality
- The person should look healthy, well-lit, and natural

Generate a single photorealistic portrait photograph."""

    logger.info("[Avatar Generation] Generating portrait for '%s' from description...", patient_name)

    max_retries = 3
    retry_delay = 2
    for attempt in range(max_retries):
        try:
            response = client.models.generate_content(
                model=GEMINI_IMAGE_MODEL,
                contents=prompt,
                config=types.GenerateContentConfig(
                    response_modalities=["image"],
                    temperature=0.3,
                )
            )
            break
        except Exception as api_error:
            error_str = str(api_error)
            if "429" in error_str or "Resource exhausted" in error_str or "RESOURCE_EXHAUSTED" in error_str:
                if attempt < max_retries - 1:
                    wait_time = retry_delay * (2 ** attempt)
                    logger.warning("[Avatar Generation] Rate limit hit, waiting %ds...", wait_time)
                    time.sleep(wait_time)
                    continue
                else:
                    raise Exception("We're experiencing high demand. Please try again in a moment.")
            elif any(kw in error_str.upper() for kw in ["BLOCKED", "SAFETY", "INAPPROPRIATE", "POLICY"]):
                raise Exception("We couldn't generate that portrait. Please try a different description.")
            else:
                raise

    generated_image = None
    if response.candidates:
        for part in response.candidates[0].content.parts:
            if hasattr(part, "inline_data") and part.inline_data and part.inline_data.mime_type.startswith("image/"):
                generated_image = part.inline_data.data
                break

    if not generated_image:
        raise ValueError("Portrait generation from description failed.")

    logger.info("[Avatar Generation] Successfully generated portrait from description!")
    return base64.b64encode(generated_image).decode("utf-8")
