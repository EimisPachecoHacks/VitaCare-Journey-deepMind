"""
Unit tests for the Vertex AI Gemini Proxy helpers.
Tests camelCase→snake_case conversion, key converter, and response serialization.
"""

import sys
import os
import pytest
import importlib
from unittest.mock import patch, MagicMock

backend_root = os.path.join(os.path.dirname(__file__), "..")
sys.path.insert(0, backend_root)
sys.path.insert(0, os.path.join(backend_root, "services", "main-backend"))


def _get_module():
    """Import main.py from main-backend directory with mocked GCS."""
    with patch("google.cloud.storage.Client"):
        spec = importlib.util.spec_from_file_location(
            "main_backend_proxy",
            os.path.join(backend_root, "services", "main-backend", "main.py"),
        )
        mod = importlib.util.module_from_spec(spec)
        spec.loader.exec_module(mod)
        return mod


_mod = _get_module()
_camel_to_snake = _mod._camel_to_snake
_convert_keys = _mod._convert_keys
_serialize_response = _mod._serialize_response


# ──────────────────────────────────────────────────────────────────────
# camelCase → snake_case
# ──────────────────────────────────────────────────────────────────────


class TestCamelToSnake:
    """Tests for the camelCase → snake_case converter."""

    def test_simple_camel_case(self):
        assert _camel_to_snake("responseMimeType") == "response_mime_type"

    def test_single_word_lowercase(self):
        assert _camel_to_snake("model") == "model"

    def test_already_snake_case(self):
        assert _camel_to_snake("response_mime_type") == "response_mime_type"

    def test_consecutive_uppercase(self):
        assert _camel_to_snake("XMLParser") == "xml_parser"

    def test_all_uppercase(self):
        assert _camel_to_snake("URL") == "url"

    def test_inline_data(self):
        assert _camel_to_snake("inlineData") == "inline_data"

    def test_response_schema(self):
        assert _camel_to_snake("responseSchema") == "response_schema"

    def test_voice_config(self):
        assert _camel_to_snake("voiceConfig") == "voice_config"

    def test_prebuilt_voice_config(self):
        assert _camel_to_snake("prebuiltVoiceConfig") == "prebuilt_voice_config"

    def test_google_search(self):
        assert _camel_to_snake("googleSearch") == "google_search"

    def test_thinking_config(self):
        assert _camel_to_snake("thinkingConfig") == "thinking_config"

    def test_thinking_level(self):
        assert _camel_to_snake("thinkingLevel") == "thinking_level"

    def test_empty_string(self):
        assert _camel_to_snake("") == ""

    def test_image_config(self):
        assert _camel_to_snake("imageConfig") == "image_config"

    def test_aspect_ratio(self):
        assert _camel_to_snake("aspectRatio") == "aspect_ratio"

    def test_image_size(self):
        assert _camel_to_snake("imageSize") == "image_size"

    def test_response_modalities(self):
        assert _camel_to_snake("responseModalities") == "response_modalities"

    def test_speech_config(self):
        assert _camel_to_snake("speechConfig") == "speech_config"

    def test_mime_type(self):
        assert _camel_to_snake("mimeType") == "mime_type"


# ──────────────────────────────────────────────────────────────────────
# Recursive key converter
# ──────────────────────────────────────────────────────────────────────


class TestConvertKeys:
    """Tests for the recursive key converter."""

    def test_flat_dict(self):
        result = _convert_keys(
            {"responseMimeType": "json", "model": "test"},
            _camel_to_snake
        )
        assert result == {"response_mime_type": "json", "model": "test"}

    def test_nested_dict(self):
        result = _convert_keys(
            {"speechConfig": {"voiceConfig": {"voiceName": "Kore"}}},
            _camel_to_snake
        )
        assert result == {
            "speech_config": {"voice_config": {"voice_name": "Kore"}}
        }

    def test_list_of_dicts(self):
        result = _convert_keys(
            [{"inlineData": {"mimeType": "image/jpeg", "data": "abc123"}}],
            _camel_to_snake
        )
        assert result == [{"inline_data": {"mime_type": "image/jpeg", "data": "abc123"}}]

    def test_mixed_structure(self):
        """Test a realistic Gemini API request structure."""
        input_data = {
            "contents": [
                {
                    "parts": [
                        {"text": "hello"},
                        {"inlineData": {"data": "abc", "mimeType": "image/jpeg"}}
                    ]
                }
            ],
            "config": {
                "responseMimeType": "application/json",
                "responseSchema": {"type": "OBJECT"},
                "tools": [{"googleSearch": {}}],
                "thinkingConfig": {"thinkingLevel": "HIGH"},
            }
        }
        result = _convert_keys(input_data, _camel_to_snake)

        assert result["config"]["response_mime_type"] == "application/json"
        assert result["config"]["response_schema"] == {"type": "OBJECT"}
        assert result["config"]["tools"] == [{"google_search": {}}]
        assert result["config"]["thinking_config"]["thinking_level"] == "HIGH"
        assert result["contents"][0]["parts"][1]["inline_data"]["mime_type"] == "image/jpeg"

    def test_schema_properties_preserved(self):
        """responseSchema property names must stay camelCase — they define
        the output field names in Gemini's structured JSON response."""
        input_data = {
            "responseMimeType": "application/json",
            "responseSchema": {
                "type": "OBJECT",
                "properties": {
                    "summaryText": {"type": "STRING"},
                    "confidenceScore": {"type": "NUMBER"},
                    "hairAnalysis": {
                        "type": "OBJECT",
                        "properties": {
                            "frontalPriorityPercent": {"type": "NUMBER"},
                            "graftDistribution": {
                                "type": "OBJECT",
                                "properties": {
                                    "hairline": {"type": "NUMBER"},
                                    "midScalp": {"type": "NUMBER"},
                                }
                            }
                        }
                    },
                    "clinicalInsights": {
                        "type": "OBJECT",
                        "properties": {
                            "recommendedSessions": {"type": "NUMBER"},
                            "techniqueDescription": {"type": "STRING"},
                        }
                    }
                }
            }
        }
        result = _convert_keys(input_data, _camel_to_snake)

        # SDK config keys are converted to snake_case
        assert "response_mime_type" in result
        assert "response_schema" in result

        # But property names inside the schema are preserved as camelCase
        props = result["response_schema"]["properties"]
        assert "summaryText" in props
        assert "confidenceScore" in props
        assert "hairAnalysis" in props
        assert "clinicalInsights" in props

        # Nested properties are also preserved
        hair_props = props["hairAnalysis"]["properties"]
        assert "frontalPriorityPercent" in hair_props
        graft_props = hair_props["graftDistribution"]["properties"]
        assert "midScalp" in graft_props

        clinical_props = props["clinicalInsights"]["properties"]
        assert "recommendedSessions" in clinical_props
        assert "techniqueDescription" in clinical_props

    def test_speech_config_conversion(self):
        """Test the TTS speech config structure."""
        input_data = {
            "config": {
                "responseModalities": ["AUDIO"],
                "speechConfig": {
                    "voiceConfig": {
                        "prebuiltVoiceConfig": {"voiceName": "Kore"}
                    }
                }
            }
        }
        result = _convert_keys(input_data, _camel_to_snake)
        voice = result["config"]["speech_config"]["voice_config"]["prebuilt_voice_config"]
        assert voice["voice_name"] == "Kore"
        assert result["config"]["response_modalities"] == ["AUDIO"]

    def test_image_config_conversion(self):
        """Test the image generation config structure."""
        input_data = {
            "config": {
                "imageConfig": {"imageSize": "1K", "aspectRatio": "3:4"}
            }
        }
        result = _convert_keys(input_data, _camel_to_snake)
        assert result["config"]["image_config"]["image_size"] == "1K"
        assert result["config"]["image_config"]["aspect_ratio"] == "3:4"

    def test_primitive_passthrough(self):
        assert _convert_keys("hello", _camel_to_snake) == "hello"
        assert _convert_keys(42, _camel_to_snake) == 42
        assert _convert_keys(True, _camel_to_snake) is True
        assert _convert_keys(None, _camel_to_snake) is None

    def test_empty_dict(self):
        assert _convert_keys({}, _camel_to_snake) == {}

    def test_empty_list(self):
        assert _convert_keys([], _camel_to_snake) == []


# ──────────────────────────────────────────────────────────────────────
# Response serialization
# ──────────────────────────────────────────────────────────────────────


class TestSerializeResponse:
    """Tests for the Python SDK response → JS-compatible JSON serializer."""

    def test_text_response(self):
        response = MagicMock()
        response.text = "Hello world"
        response.candidates = []
        result = _serialize_response(response)
        assert result["text"] == "Hello world"
        assert result["candidates"] == []

    def test_text_exception_handled(self):
        """When response.text raises (e.g., no text parts), should return None."""
        response = MagicMock()
        type(response).text = property(lambda self: (_ for _ in ()).throw(ValueError("No text")))
        response.candidates = []
        result = _serialize_response(response)
        assert result["text"] is None

    def test_single_text_candidate(self):
        part = MagicMock()
        part.text = "Generated text"
        part.inline_data = None

        content = MagicMock()
        content.parts = [part]

        candidate = MagicMock()
        candidate.content = content
        candidate.finish_reason = "STOP"

        response = MagicMock()
        response.text = "Generated text"
        response.candidates = [candidate]

        # No grounding metadata
        candidate.grounding_metadata = None

        result = _serialize_response(response)
        assert result["text"] == "Generated text"
        assert len(result["candidates"]) == 1
        assert result["candidates"][0]["content"]["role"] == "model"
        assert result["candidates"][0]["content"]["parts"][0]["text"] == "Generated text"
        assert result["candidates"][0]["finishReason"] == "STOP"

    def test_image_response(self):
        """Simulation responses contain inline image data."""
        part = MagicMock()
        part.text = None
        part.inline_data = MagicMock()
        part.inline_data.data = "base64imagedata"
        part.inline_data.mime_type = "image/png"

        content = MagicMock()
        content.parts = [part]

        candidate = MagicMock()
        candidate.content = content
        candidate.finish_reason = "STOP"
        candidate.grounding_metadata = None

        response = MagicMock()
        response.text = None
        response.candidates = [candidate]

        result = _serialize_response(response)
        assert len(result["candidates"]) == 1
        inline = result["candidates"][0]["content"]["parts"][0]["inlineData"]
        assert inline["data"] == "base64imagedata"
        assert inline["mimeType"] == "image/png"

    def test_grounding_metadata(self):
        """Google Search enrichment includes grounding chunks."""
        part = MagicMock()
        part.text = "Search results..."
        part.inline_data = None

        content = MagicMock()
        content.parts = [part]

        web1 = MagicMock()
        web1.uri = "https://example.com/article"
        web1.title = "Medical Article"

        chunk1 = MagicMock()
        chunk1.web = web1

        grounding = MagicMock()
        grounding.grounding_chunks = [chunk1]

        candidate = MagicMock()
        candidate.content = content
        candidate.finish_reason = "STOP"
        candidate.grounding_metadata = grounding

        response = MagicMock()
        response.text = "Search results..."
        response.candidates = [candidate]

        result = _serialize_response(response)
        gm = result["candidates"][0]["groundingMetadata"]
        assert "groundingChunks" in gm
        assert gm["groundingChunks"][0]["web"]["uri"] == "https://example.com/article"
        assert gm["groundingChunks"][0]["web"]["title"] == "Medical Article"

    def test_no_candidates(self):
        response = MagicMock()
        response.text = None
        response.candidates = None
        result = _serialize_response(response)
        assert result["text"] is None
        assert result["candidates"] == []

    def test_empty_parts(self):
        content = MagicMock()
        content.parts = []

        candidate = MagicMock()
        candidate.content = content
        candidate.finish_reason = None
        candidate.grounding_metadata = None

        response = MagicMock()
        response.text = None
        response.candidates = [candidate]

        result = _serialize_response(response)
        assert result["candidates"][0]["content"]["parts"] == []
        assert result["candidates"][0]["finishReason"] is None


# ──────────────────────────────────────────────────────────────────────
# Validation constants
# ──────────────────────────────────────────────────────────────────────


class TestValidationConstants:
    """Tests for input validation constants."""

    def test_allowed_procedures_count(self):
        assert len(_mod.ALLOWED_PROCEDURES) == 8

    def test_all_procedures_present(self):
        expected = {
            "rhinoplasty", "facelift", "hair_restoration", "blepharoplasty",
            "jaw_contour", "skin_tightening", "invisalign", "acne_scar_treatment",
        }
        assert _mod.ALLOWED_PROCEDURES == expected

    def test_allowed_intensities(self):
        assert _mod.ALLOWED_INTENSITIES == {"conservative", "balanced", "enhanced"}

    def test_max_avatar_file_size(self):
        assert _mod.MAX_AVATAR_FILE_SIZE == 10 * 1024 * 1024
