"""Unit tests for journey_engine module."""

import sys, os
import json
import pytest
from unittest.mock import patch, MagicMock

sys.path.insert(0, os.path.join(os.path.dirname(__file__), ".."))

from shared.journey_engine import (
    validate_journey_schema,
    generate_journey_plan,
    convert_journey_to_veo_request,
    REQUIRED_SCENE_COUNT,
    INTERACTIVE_SCENE_INDICES,
    NON_INTERACTIVE_SCENE_INDICES,
    PROCEDURE_RECOVERY_INFO,
)


# ── Fixtures ──────────────────────────────────────────────────────────

def _make_valid_journey():
    """Create a minimal valid journey JSON for testing."""
    scenes = []
    for i in range(1, 9):
        scene = {
            "scene_number": i,
            "interaction": i in INTERACTIVE_SCENE_INDICES,
            "video_url": f"gs://bucket/scene{i}.mp4",
            "prompt": f"Scene {i} prompt",
            "dialogue": f"Scene {i} dialogue",
        }
        if i in INTERACTIVE_SCENE_INDICES:
            scene.update({
                "interaction_mode": "voice",
                "task": f"Task for scene {i}",
                "expected_response": f"Expected for scene {i}",
                "correct_feedback_url": f"gs://bucket/scene{i}_correct.mp4",
                "incorrect_feedback_url": f"gs://bucket/scene{i}_incorrect.mp4",
                "idle_url": f"gs://bucket/scene{i}_idle.mp4",
            })
        scenes.append(scene)

    return {
        "journey_id": "test_journey_001",
        "title": "Test Journey",
        "description": "A test transformation journey",
        "procedure": "hair_restoration",
        "scenes": scenes,
    }


# ── Schema Validation Tests ───────────────────────────────────────────

class TestValidateJourneySchema:
    """Test the schema validation logic."""

    def test_valid_journey_passes(self):
        journey = _make_valid_journey()
        is_valid, errors = validate_journey_schema(journey)
        assert is_valid is True
        assert errors == []

    def test_missing_top_level_fields(self):
        journey = {"scenes": []}
        is_valid, errors = validate_journey_schema(journey)
        assert is_valid is False
        assert any("journey_id" in e for e in errors)
        assert any("title" in e for e in errors)

    def test_wrong_scene_count(self):
        journey = _make_valid_journey()
        journey["scenes"] = journey["scenes"][:5]  # Only 5 scenes
        is_valid, errors = validate_journey_schema(journey)
        assert is_valid is False
        assert any("Expected 8" in e for e in errors)

    def test_wrong_interaction_flag(self):
        journey = _make_valid_journey()
        # Scene 1 should NOT be interactive
        journey["scenes"][0]["interaction"] = True
        is_valid, errors = validate_journey_schema(journey)
        assert is_valid is False
        assert any("Scene 1" in e and "interaction" in e for e in errors)

    def test_missing_interactive_fields(self):
        journey = _make_valid_journey()
        # Scene 2 (interactive) missing task
        del journey["scenes"][1]["task"]
        is_valid, errors = validate_journey_schema(journey)
        assert is_valid is False
        assert any("Scene 2" in e and "task" in e for e in errors)

    def test_non_interactive_has_forbidden_fields(self):
        journey = _make_valid_journey()
        # Scene 1 (non-interactive) should NOT have task
        journey["scenes"][0]["task"] = "Some task"
        is_valid, errors = validate_journey_schema(journey)
        assert is_valid is False
        assert any("Scene 1" in e and "task" in e for e in errors)

    def test_missing_scene_fields(self):
        journey = _make_valid_journey()
        del journey["scenes"][0]["prompt"]
        is_valid, errors = validate_journey_schema(journey)
        assert is_valid is False
        assert any("prompt" in e for e in errors)


# ── Configuration Tests ───────────────────────────────────────────────

class TestJourneyEngineConfig:
    """Test configuration constants."""

    def test_required_scene_count(self):
        assert REQUIRED_SCENE_COUNT == 8

    def test_interactive_scenes(self):
        assert INTERACTIVE_SCENE_INDICES == {2, 4, 6}

    def test_non_interactive_scenes(self):
        assert NON_INTERACTIVE_SCENE_INDICES == {1, 3, 5, 7, 8}

    def test_all_scenes_covered(self):
        all_scenes = INTERACTIVE_SCENE_INDICES | NON_INTERACTIVE_SCENE_INDICES
        assert all_scenes == set(range(1, 9))

    def test_procedure_recovery_info_has_all_procedures(self):
        expected = [
            "rhinoplasty", "facelift", "hair_restoration",
            "blepharoplasty", "jaw_contour", "skin_tightening", "invisalign",
        ]
        for proc in expected:
            assert proc in PROCEDURE_RECOVERY_INFO
            info = PROCEDURE_RECOVERY_INFO[proc]
            assert "timeline" in info
            assert "stages" in info
            assert "key_milestones" in info


# ── Veo Request Conversion Tests ──────────────────────────────────────

class TestConvertJourneyToVeoRequest:
    """Test the Veo request format conversion."""

    def test_basic_conversion(self):
        journey = _make_valid_journey()
        request = convert_journey_to_veo_request(journey)

        assert "scenes" in request
        assert len(request["scenes"]) == 8
        assert request["duration_seconds"] == 8
        assert request["aspect_ratio"] == "16:9"
        assert request["generate_audio"] is True

    def test_interactive_scenes_have_task(self):
        journey = _make_valid_journey()
        request = convert_journey_to_veo_request(journey)

        # Scene index 1 = scene_number 2 (interactive)
        scene_2 = request["scenes"][1]
        assert scene_2["interaction"] is True
        assert "task" in scene_2
        assert "expected_response" in scene_2
        assert "interaction_mode" in scene_2

    def test_non_interactive_scenes_no_task(self):
        journey = _make_valid_journey()
        request = convert_journey_to_veo_request(journey)

        # Scene index 0 = scene_number 1 (non-interactive)
        scene_1 = request["scenes"][0]
        assert scene_1["interaction"] is False
        assert "task" not in scene_1

    def test_avatar_reference_included(self):
        journey = _make_valid_journey()
        fake_b64 = "AAAA"
        request = convert_journey_to_veo_request(journey, avatar_image_base64=fake_b64)
        assert request["style_reference_image_base64"] == fake_b64

    def test_no_avatar_reference(self):
        journey = _make_valid_journey()
        request = convert_journey_to_veo_request(journey)
        assert "style_reference_image_base64" not in request


# ── Journey Plan Generation Tests (mocked) ────────────────────────────

class TestGenerateJourneyPlan:
    """Test journey plan generation with mocked Gemini."""

    @patch("shared.journey_engine.get_gemini_client")
    def test_plan_generation_returns_json(self, mock_get_client):
        mock_client = MagicMock()
        mock_get_client.return_value = mock_client

        valid_journey = _make_valid_journey()
        mock_response = MagicMock()
        mock_response.text = json.dumps(valid_journey)
        mock_client.models.generate_content.return_value = mock_response

        result = generate_journey_plan(
            client=mock_client,
            procedure="hair_restoration",
            intensity="balanced",
            patient_name="Test",
        )

        assert isinstance(result, dict)
        assert "scenes" in result
        assert result["journey_id"] == "test_journey_001"

    @patch("shared.journey_engine.get_gemini_client")
    def test_plan_uses_high_thinking(self, mock_get_client):
        mock_client = MagicMock()
        mock_get_client.return_value = mock_client

        mock_response = MagicMock()
        mock_response.text = json.dumps(_make_valid_journey())
        mock_client.models.generate_content.return_value = mock_response

        generate_journey_plan(
            client=mock_client,
            procedure="rhinoplasty",
            intensity="conservative",
        )

        # Verify generate_content was called
        call_args = mock_client.models.generate_content.call_args
        config = call_args.kwargs.get("config") or call_args[1].get("config")
        assert config is not None
