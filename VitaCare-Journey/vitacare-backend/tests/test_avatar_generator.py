"""Unit tests for avatar_generator module."""

import sys, os
import base64
import pytest
from unittest.mock import patch, MagicMock

sys.path.insert(0, os.path.join(os.path.dirname(__file__), ".."))

from shared.avatar_generator import (
    generate_avatar_from_selfie,
    generate_avatar_from_description,
    get_gemini_client,
    GEMINI_FLASH_MODEL,
    GEMINI_IMAGE_MODEL,
    PROJECT_ID,
    LOCATION,
)


class TestAvatarGeneratorConfig:
    """Test configuration constants."""

    def test_project_id_is_set(self):
        assert PROJECT_ID == "crafty-cairn-469222-a8"

    def test_location_is_set(self):
        assert LOCATION == "global"

    def test_flash_model_name(self):
        assert "flash" in GEMINI_FLASH_MODEL.lower()

    def test_image_model_name(self):
        assert "image" in GEMINI_IMAGE_MODEL.lower() or "flash" in GEMINI_IMAGE_MODEL.lower()


class TestGenerateAvatarFromSelfie:
    """Test avatar generation from selfie with mocked Gemini calls."""

    @patch("shared.avatar_generator.get_gemini_client")
    def test_successful_generation(self, mock_get_client):
        """Test that a valid selfie produces a base64 avatar."""
        # Mock the Gemini client
        mock_client = MagicMock()
        mock_get_client.return_value = mock_client

        # Mock Step 1: analysis returns a text prompt
        mock_analysis_response = MagicMock()
        mock_analysis_response.text = "A professional 3D animated avatar with brown hair and blue eyes"

        # Mock Step 2: image generation returns image data
        fake_image_data = b"\x89PNG\r\n\x1a\n" + b"\x00" * 100  # fake PNG
        mock_image_part = MagicMock()
        mock_image_part.inline_data = MagicMock()
        mock_image_part.inline_data.mime_type = "image/png"
        mock_image_part.inline_data.data = fake_image_data

        mock_image_response = MagicMock()
        mock_image_response.parts = [mock_image_part]

        # Set up the generate_content to return different results per call
        mock_client.models.generate_content.side_effect = [
            mock_analysis_response,  # Step 1
            mock_image_response,     # Step 2
        ]

        # Create a fake selfie
        fake_selfie = base64.b64encode(b"\xff\xd8\xff" + b"\x00" * 50).decode("utf-8")

        result = generate_avatar_from_selfie(
            selfie_base64=fake_selfie,
            patient_name="John",
            procedure_type="rhinoplasty",
        )

        # Verify result is valid base64
        assert isinstance(result, str)
        decoded = base64.b64decode(result)
        assert len(decoded) > 0

        # Verify Gemini was called twice (analysis + generation)
        assert mock_client.models.generate_content.call_count == 2

    @patch("shared.avatar_generator.get_gemini_client")
    def test_empty_selfie_raises(self, mock_get_client):
        """Test that an empty/invalid base64 raises an error."""
        mock_client = MagicMock()
        mock_get_client.return_value = mock_client
        mock_client.models.generate_content.side_effect = Exception("Invalid image")

        with pytest.raises(Exception):
            generate_avatar_from_selfie(selfie_base64="", patient_name="Test")

    @patch("shared.avatar_generator.get_gemini_client")
    def test_no_image_in_response_raises(self, mock_get_client):
        """Test that missing image data in response raises an error."""
        mock_client = MagicMock()
        mock_get_client.return_value = mock_client

        mock_analysis = MagicMock()
        mock_analysis.text = "Generate an avatar"

        mock_empty_response = MagicMock()
        mock_empty_response.parts = []  # No image parts

        mock_client.models.generate_content.side_effect = [
            mock_analysis,
            mock_empty_response,
        ]

        fake_selfie = base64.b64encode(b"\xff\xd8\xff" + b"\x00" * 50).decode("utf-8")

        with pytest.raises(Exception, match="generation failed|try a different"):
            generate_avatar_from_selfie(selfie_base64=fake_selfie, patient_name="Test")

    @patch("shared.avatar_generator.get_gemini_client")
    def test_rate_limit_retry(self, mock_get_client):
        """Test that 429 rate limit triggers retries."""
        mock_client = MagicMock()
        mock_get_client.return_value = mock_client

        # First call: rate limit, second call: success
        rate_limit_error = Exception("429 Resource exhausted")
        mock_analysis = MagicMock()
        mock_analysis.text = "Avatar prompt"

        fake_image_data = b"\x89PNG" + b"\x00" * 50
        mock_img_part = MagicMock()
        mock_img_part.inline_data = MagicMock()
        mock_img_part.inline_data.mime_type = "image/png"
        mock_img_part.inline_data.data = fake_image_data
        mock_img_response = MagicMock()
        mock_img_response.parts = [mock_img_part]

        mock_client.models.generate_content.side_effect = [
            rate_limit_error,    # Step 1 attempt 1: fail
            mock_analysis,       # Step 1 attempt 2: success
            mock_img_response,   # Step 2: success
        ]

        fake_selfie = base64.b64encode(b"\xff\xd8\xff" + b"\x00" * 50).decode("utf-8")

        with patch("shared.avatar_generator.time.sleep"):  # Skip actual sleep
            result = generate_avatar_from_selfie(selfie_base64=fake_selfie, patient_name="Test")

        assert isinstance(result, str)
        assert mock_client.models.generate_content.call_count == 3


class TestGenerateAvatarFromDescription:
    """Test avatar generation from text description."""

    @patch("shared.avatar_generator.get_gemini_client")
    def test_successful_generation(self, mock_get_client):
        mock_client = MagicMock()
        mock_get_client.return_value = mock_client

        fake_image_data = b"\x89PNG" + b"\x00" * 50
        mock_img_part = MagicMock()
        mock_img_part.inline_data = MagicMock()
        mock_img_part.inline_data.mime_type = "image/png"
        mock_img_part.inline_data.data = fake_image_data
        mock_response = MagicMock()
        mock_response.parts = [mock_img_part]
        mock_client.models.generate_content.return_value = mock_response

        result = generate_avatar_from_description(
            patient_name="Jane",
            description="A woman with red hair and green eyes",
        )

        assert isinstance(result, str)
        decoded = base64.b64decode(result)
        assert len(decoded) > 0
