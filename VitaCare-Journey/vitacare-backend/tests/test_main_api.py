"""Unit tests for the main backend API endpoints."""

import sys, os
import pytest
import importlib
import asyncio
from unittest.mock import patch, MagicMock

# Add paths
backend_root = os.path.join(os.path.dirname(__file__), "..")
sys.path.insert(0, backend_root)
sys.path.insert(0, os.path.join(backend_root, "services", "main-backend"))

from httpx import AsyncClient, ASGITransport


def _get_app():
    """Import the FastAPI app with mocked GCS."""
    with patch("google.cloud.storage.Client"):
        # Import main.py from main-backend directory
        spec = importlib.util.spec_from_file_location(
            "main_backend",
            os.path.join(backend_root, "services", "main-backend", "main.py"),
        )
        mod = importlib.util.module_from_spec(spec)
        spec.loader.exec_module(mod)
        return mod.app, mod


def _run_async(coro):
    """Helper to run async code in tests."""
    loop = asyncio.new_event_loop()
    try:
        return loop.run_until_complete(coro)
    finally:
        loop.close()


# Load app once
_app, _mod = _get_app()


class TestHealthEndpoint:
    """Test the health check endpoint."""

    def test_health_returns_200(self):
        async def run():
            transport = ASGITransport(app=_app)
            async with AsyncClient(transport=transport, base_url="http://test") as c:
                return await c.get("/health")

        resp = _run_async(run())
        assert resp.status_code == 200
        data = resp.json()
        assert data["status"] == "healthy"
        assert "vitacare" in data["service"]


class TestListJourneys:
    """Test the /journeys endpoint."""

    def test_returns_journeys_list(self):
        async def run():
            transport = ASGITransport(app=_app)
            async with AsyncClient(transport=transport, base_url="http://test") as c:
                return await c.get("/journeys")

        resp = _run_async(run())
        assert resp.status_code == 200
        data = resp.json()
        assert "journeys" in data
        assert isinstance(data["journeys"], list)


class TestGetJourney:
    """Test the /journeys/{id} endpoint."""

    def test_nonexistent_returns_404(self):
        async def run():
            transport = ASGITransport(app=_app)
            async with AsyncClient(transport=transport, base_url="http://test") as c:
                return await c.get("/journeys/nonexistent_12345")

        resp = _run_async(run())
        assert resp.status_code == 404

    def test_generating_journey_returns_status(self):
        # Simulate a journey in "pending" status
        _mod.JOURNEY_GENERATION_STATUS["test_pending"] = {
            "status": "pending",
            "journey_id": "test_pending",
            "created_at": 0,
            "updated_at": 0,
        }

        async def run():
            transport = ASGITransport(app=_app)
            async with AsyncClient(transport=transport, base_url="http://test") as c:
                return await c.get("/journeys/test_pending")

        resp = _run_async(run())
        assert resp.status_code == 200
        data = resp.json()
        assert data["status"] == "pending"

        # Cleanup
        del _mod.JOURNEY_GENERATION_STATUS["test_pending"]

    def test_failed_journey_returns_error(self):
        _mod.JOURNEY_GENERATION_STATUS["test_failed"] = {
            "status": "failed",
            "journey_id": "test_failed",
            "error": "Generation failed",
            "created_at": 0,
            "updated_at": 0,
        }

        async def run():
            transport = ASGITransport(app=_app)
            async with AsyncClient(transport=transport, base_url="http://test") as c:
                return await c.get("/journeys/test_failed")

        resp = _run_async(run())
        assert resp.status_code == 200
        data = resp.json()
        assert data["status"] == "failed"
        assert "error" in data

        del _mod.JOURNEY_GENERATION_STATUS["test_failed"]


class TestGenerateAvatarEndpoint:
    """Test the /generate-avatar endpoint."""

    def test_no_input_returns_error(self):
        async def run():
            transport = ASGITransport(app=_app)
            async with AsyncClient(transport=transport, base_url="http://test") as c:
                return await c.post("/generate-avatar", data={})

        resp = _run_async(run())
        assert resp.status_code == 200
        data = resp.json()
        assert data["success"] is False
        assert "error" in data


class TestGenerateJourneyEndpoint:
    """Test the /generate-journey endpoint."""

    def test_missing_procedure_returns_422(self):
        async def run():
            transport = ASGITransport(app=_app)
            async with AsyncClient(transport=transport, base_url="http://test") as c:
                return await c.post("/generate-journey", data={})

        resp = _run_async(run())
        assert resp.status_code == 422

    def test_valid_request_starts_generation(self):
        async def run():
            transport = ASGITransport(app=_app)
            async with AsyncClient(transport=transport, base_url="http://test") as c:
                return await c.post(
                    "/generate-journey",
                    data={"procedure": "rhinoplasty", "intensity": "balanced"},
                )

        with patch.object(_mod, "generate_journey_background"):
            resp = _run_async(run())

        assert resp.status_code == 200
        data = resp.json()
        assert data["success"] is True
        assert "journey" in data
        assert "journey_id" in data["journey"]
