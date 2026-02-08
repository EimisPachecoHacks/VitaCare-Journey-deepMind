"""Unit tests for the Veo video generation service."""

import sys, os
import pytest
from unittest.mock import patch, MagicMock

sys.path.insert(0, os.path.join(os.path.dirname(__file__), "..", "services", "veo-service"))

# We need to mock heavy imports before loading the module
with patch.dict(os.environ, {"GOOGLE_CLOUD_PROJECT": "test-project"}):
    import importlib
    import main as veo_main


class TestVeoServiceConfig:
    """Test Veo service configuration."""

    def test_app_exists(self):
        assert veo_main.app is not None

    def test_app_title(self):
        assert "VitaCare" in veo_main.app.title or "Veo" in veo_main.app.title

    def test_default_negative_prompt(self):
        assert "logos" in veo_main.DEFAULT_NEGATIVE_PROMPT
        assert "violence" in veo_main.DEFAULT_NEGATIVE_PROMPT
        assert "blood" in veo_main.DEFAULT_NEGATIVE_PROMPT

    def test_global_voice_prompt(self):
        assert "warm" in veo_main.GLOBAL_VOICE_PROMPT.lower()
        assert "same voice" in veo_main.GLOBAL_VOICE_PROMPT.lower()

    def test_global_style_prompt(self):
        assert "character consistency" in veo_main.GLOBAL_STYLE_PROMPT.lower()


class TestBuildPrompt:
    """Test the prompt builder."""

    def test_includes_scene_prompt(self):
        result = veo_main.build_prompt("A warm consultation room", None)
        assert "warm consultation room" in result

    def test_includes_dialogue(self):
        result = veo_main.build_prompt("Scene desc", "Hello patient")
        assert "Hello patient" in result

    def test_includes_global_style(self):
        result = veo_main.build_prompt("Test", None)
        assert "Global style rules" in result

    def test_includes_voice_rules(self):
        result = veo_main.build_prompt("Test", "Some dialogue")
        assert "Voice style rules" in result


class TestDataModels:
    """Test Pydantic data models."""

    def test_scene_model_defaults(self):
        scene = veo_main.Scene(prompt="Test prompt")
        assert scene.prompt == "Test prompt"
        assert scene.interaction is False
        assert scene.interaction_mode == "voice"
        assert scene.dialogue is None

    def test_scene_model_interactive(self):
        scene = veo_main.Scene(
            prompt="Interactive prompt",
            dialogue="What do you think?",
            interaction=True,
            task="Answer the question",
            expected_response="A thoughtful answer",
            interaction_mode="voice",
        )
        assert scene.interaction is True
        assert scene.task == "Answer the question"

    def test_generate_journey_request_defaults(self):
        req = veo_main.GenerateJourneyRequest(
            scenes=[veo_main.Scene(prompt="Test")]
        )
        assert req.duration_seconds == 8
        assert req.aspect_ratio == "16:9"
        assert req.generate_audio is True
        assert req.style_reference_image_base64 is None

    def test_scene_metadata_model(self):
        meta = veo_main.SceneMetadata(
            scene_number=1,
            interaction=False,
        )
        assert meta.scene_number == 1
        assert meta.interaction_mode == "voice"


class TestUtilityFunctions:
    """Test GCS utility functions."""

    def test_gcs_object_name_from_gs_uri(self):
        bucket = veo_main.BUCKET_NAME
        uri = f"gs://{bucket}/journeys/test/scene1.mp4"
        result = veo_main.gcs_object_name_from_uri(uri)
        assert result == "journeys/test/scene1.mp4"

    def test_gcs_object_name_from_https_uri(self):
        bucket = veo_main.BUCKET_NAME
        uri = f"https://storage.googleapis.com/{bucket}/journeys/test/scene1.mp4?token=abc"
        result = veo_main.gcs_object_name_from_uri(uri)
        assert result == "journeys/test/scene1.mp4"

    def test_gcs_object_name_invalid_uri_raises(self):
        with pytest.raises(ValueError):
            veo_main.gcs_object_name_from_uri("http://example.com/file.mp4")
