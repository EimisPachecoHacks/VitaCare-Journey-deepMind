"""Unit tests for the Voice Design Companion service."""

import sys, os
import pytest
from unittest.mock import patch, MagicMock

import importlib.util

_voice_agent_dir = os.path.join(os.path.dirname(__file__), "..", "services", "voice-agent")
sys.path.insert(0, _voice_agent_dir)

# Must set location before importing to avoid the ValueError
with patch.dict(os.environ, {
    "GOOGLE_CLOUD_LOCATION": "us-central1",
    "GOOGLE_CLOUD_PROJECT": "test-project",
}):
    # Force fresh import from the correct file path
    spec = importlib.util.spec_from_file_location(
        "voice_agent_main",
        os.path.join(_voice_agent_dir, "main.py"),
    )
    voice_main = importlib.util.module_from_spec(spec)
    spec.loader.exec_module(voice_main)


class TestVoiceAgentConfig:
    """Test voice agent configuration."""

    def test_app_exists(self):
        assert voice_main.app is not None

    def test_app_title(self):
        assert "VitaCare" in voice_main.app.title or "Voice" in voice_main.app.title

    def test_location_is_regional(self):
        assert voice_main.LOCATION != "global"
        assert voice_main.LOCATION == "us-central1"


class TestToolDefinitions:
    """Test that all 18 tool functions are defined and return correct shapes."""

    def test_evaluate_spoken_answer(self):
        result = voice_main.evaluate_spoken_answer("correct", "Great job!")
        assert result["action"] == "evaluate_spoken_answer"
        assert result["branch"] == "correct"
        assert result["feedback_sentence"] == "Great job!"

    def test_navigate_to_scene(self):
        result = voice_main.navigate_to_scene(5, "Show month 3")
        assert result["action"] == "navigate_to_scene"
        assert result["scene_number"] == 5
        assert result["reason"] == "Show month 3"

    def test_play_video(self):
        result = voice_main.play_video()
        assert result["action"] == "play_video"

    def test_pause_video(self):
        result = voice_main.pause_video()
        assert result["action"] == "pause_video"

    def test_skip_to_next_scene(self):
        result = voice_main.skip_to_next_scene()
        assert result["action"] == "skip_to_next_scene"

    def test_go_to_previous_scene(self):
        result = voice_main.go_to_previous_scene()
        assert result["action"] == "go_to_previous_scene"

    def test_restart_journey(self):
        result = voice_main.restart_journey()
        assert result["action"] == "restart_journey"

    def test_trigger_visual_evaluation(self):
        result = voice_main.trigger_visual_evaluation()
        assert result["action"] == "trigger_visual_evaluation"

    def test_open_drawing_tools(self):
        result = voice_main.open_drawing_tools()
        assert result["action"] == "open_drawing_tools"

    def test_close_drawing_tools(self):
        result = voice_main.close_drawing_tools()
        assert result["action"] == "close_drawing_tools"

    def test_finish_interaction(self):
        result = voice_main.finish_interaction()
        assert result["action"] == "finish_interaction"

    def test_retry_interaction(self):
        result = voice_main.retry_interaction()
        assert result["action"] == "retry_interaction"

    def test_trigger_avatar_generation(self):
        result = voice_main.trigger_avatar_generation("John")
        assert result["action"] == "trigger_avatar_generation"
        assert result["patient_name"] == "John"

    def test_trigger_journey_generation(self):
        result = voice_main.trigger_journey_generation("rhinoplasty", "balanced")
        assert result["action"] == "trigger_journey_generation"
        assert result["procedure"] == "rhinoplasty"
        assert result["intensity"] == "balanced"

    def test_select_procedure(self):
        result = voice_main.select_procedure("facelift")
        assert result["action"] == "select_procedure"
        assert result["procedure"] == "facelift"

    def test_select_intensity(self):
        result = voice_main.select_intensity("enhanced")
        assert result["action"] == "select_intensity"
        assert result["intensity"] == "enhanced"

    def test_provide_clinical_info(self):
        result = voice_main.provide_clinical_info("Recovery", "Rest for 2 weeks")
        assert result["action"] == "provide_clinical_info"
        assert result["topic"] == "Recovery"
        assert result["information"] == "Rest for 2 weeks"

    def test_show_scene_details(self):
        result = voice_main.show_scene_details(3)
        assert result["action"] == "show_scene_details"
        assert result["scene_number"] == 3


class TestAllToolsRegistered:
    """Verify all tools are in the ALL_TOOLS list."""

    def test_tool_count(self):
        assert len(voice_main.ALL_TOOLS) == 18

    def test_all_tools_are_callable(self):
        for tool in voice_main.ALL_TOOLS:
            assert callable(tool)

    def test_tool_names_unique(self):
        names = [t.__name__ for t in voice_main.ALL_TOOLS]
        assert len(names) == len(set(names))


class TestCompanionInstruction:
    """Test the companion instruction builder."""

    def test_journey_player_context(self):
        instruction = voice_main._build_companion_instruction(
            context="journey_player",
            scene_prompt="A consultation room",
            scene_dialogue="Welcome to your journey",
            current_scene=1,
            total_scenes=8,
            procedure="hair_restoration",
            intensity="balanced",
            patient_name="John",
        )
        assert "Vita" in instruction
        assert "John" in instruction
        assert "journey_player" in instruction.lower() or "JOURNEY PLAYER" in instruction
        assert "hair_restoration" in instruction
        assert "play_video" in instruction

    def test_build_page_context(self):
        instruction = voice_main._build_companion_instruction(
            context="build_page",
            patient_name="Jane",
            procedure="rhinoplasty",
        )
        assert "BUILD PAGE" in instruction
        assert "trigger_avatar_generation" in instruction
        assert "Jane" in instruction

    def test_interactive_checkpoint_context(self):
        instruction = voice_main._build_companion_instruction(
            context="journey_player",
            scene_dialogue="What is most important during week 1?",
            task="Answer about recovery care",
            expected_response="Rest and avoid touching grafts",
            is_interactive=True,
            current_scene=2,
        )
        assert "INTERACTIVE CHECKPOINT" in instruction
        assert "TASK DEFINITION" in instruction
        assert "EXPECTED RESPONSE" in instruction
        assert "evaluate_spoken_answer" in instruction

    def test_instruction_includes_all_tool_categories(self):
        instruction = voice_main._build_companion_instruction()
        assert "Playback Control" in instruction
        assert "Interactive Checkpoints" in instruction
        assert "Journey Creation" in instruction
        assert "Information Display" in instruction

    def test_instruction_has_behavioral_rules(self):
        instruction = voice_main._build_companion_instruction()
        assert "Be proactive" in instruction
        assert "Execute actions immediately" in instruction
        assert "Chain actions" in instruction


class TestAgentDefinition:
    """Test the ADK agent is properly configured."""

    def test_agent_exists(self):
        assert voice_main.agent is not None

    def test_agent_name(self):
        assert voice_main.agent.name == "vita_design_companion"

    def test_agent_has_tools(self):
        assert len(voice_main.agent.tools) == 18

    def test_agent_model(self):
        assert "live" in voice_main.agent.model.lower() or "flash" in voice_main.agent.model.lower()
