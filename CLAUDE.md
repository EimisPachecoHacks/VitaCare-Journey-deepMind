# CLAUDE.md

This file provides guidance to Claude Code (claude.ai/code) when working with code in this repository.

## IMPORTANT — Strict Rules

YOU MUST follow these rules with zero exceptions:

1. **NEVER modify files or code that wasn't explicitly mentioned in the request.** If asked to fix feature X, do NOT touch features Y and Z "for consistency" or "improvement".
2. **NEVER change working code.** If something is already working, leave it alone. Do not refactor, restructure, or "improve" code that wasn't part of the request.
3. **ALWAYS ask before modifying any file not directly related to the task.** If the fix requires touching an unexpected file, explain why and wait for approval.
4. **ALWAYS show the proposed change first, then wait for confirmation** before editing. Never silently modify code.
5. **Limit your scope strictly to what was requested.** No bonus improvements, no "while we're here" changes, no preemptive fixes.
6. **If a prompt mentions one procedure/feature, do NOT modify other procedures/features.** Each procedure's prompt/logic is independent — fixing facelift does NOT mean touching hair_restoration.
7. **When reverting or fixing a mistake, revert ONLY the broken part.** Do not rewrite surrounding working code.

## Project Overview

VitaCare Journey is an AI-powered medical simulation platform for cosmetic procedures. Patients upload photos, receive clinical analysis, and view stage-by-stage visual simulations using Google's Gemini models via Vertex AI.

**Stack**: Vite + React 19 (unified SPA), FastAPI (3 microservices), Tailwind via CDN, Supabase, Google Cloud Storage, Vertex AI (Gemini 3 Pro/Flash, Veo 3.1, Gemini Live 2.5 Flash).

## Commands

### Frontend
```bash
npm install              # Install dependencies
npm run dev              # Dev server on port 3000
npm run build            # Production build
npm test                 # Run tests once (vitest run)
npm run test:watch       # Watch mode (vitest)
npx tsc --noEmit         # Type-check without emitting
```

### Backend
```bash
cd VitaCare-Journey/vitacare-backend
source .venv/bin/activate
pip install -r requirements.txt

# Each service in its own terminal (set env vars first):
# export GOOGLE_APPLICATION_CREDENTIALS=/path/to/claude-code-setup-bot.json
# export GOOGLE_CLOUD_PROJECT=project-ca52e7fa-d4e3-47fa-9df
# export GOOGLE_CLOUD_LOCATION=us-central1
uvicorn services.main-backend.main:app --host 0.0.0.0 --port 9000  # Main backend
uvicorn services.veo-service.main:app --host 0.0.0.0 --port 9001   # Veo video service
uvicorn services.voice-agent.main:app --host 0.0.0.0 --port 9002   # Voice agent
```

### Testing
- **Frontend**: Vitest with jsdom. Tests live in `tests/`. Setup file: `tests/setup.ts`.
- **Backend**: pytest. Run from `VitaCare-Journey/vitacare-backend/`.

## Architecture

### Frontend (Root directory)

Single-page app with view-state routing (no React Router):
```
App.tsx → useState<View> switches between 10 views:
  landing | procedure_selection | workspace | results | case_studies |
  portal | journey_landing | journey_build | journey_player | surgeon_dashboard
```

- **Entry**: `index.html` → `index.tsx` → `App.tsx`
- **State**: `hooks/useSimulation.ts` (patient data + simulation flow), `hooks/useCloudUpload.ts` (Supabase persistence), `hooks/useDraftPersistence.ts` (localStorage autosave)
- **AI calls**: `services/gemini.ts` — all Gemini calls proxy through FastAPI backend (`callGemini()` → `POST /api/gemini/generate`)
- **DB**: `services/supabase.ts` — Supabase Storage + DB operations
- **Types**: `types.ts` (ProcedureType, SimulationResult, etc.), `constants.ts` (procedures, timeline stages)

### Backend (`VitaCare-Journey/vitacare-backend/`)

Three FastAPI microservices under `services/`:

| Service | Port | Purpose |
|---------|------|---------|
| `main-backend` | 9000 | Gemini proxy (`/api/gemini/generate`), journey orchestration, avatar generation, animated portraits, clinical reports |
| `veo-service` | 9001 | Veo 3.1 video generation + frame stitching |
| `voice-agent` | 9002 | Gemini Live 2.5 Flash WebSocket via Google ADK |

Shared logic in `shared/`: `journey_engine.py`, `avatar_generator.py`, `animated_portrait.py`, `foxit_report.py`.

### AI Communication Flow

```
Browser → services/gemini.ts (callGemini)
       → POST http://localhost:9000/api/gemini/generate
       → FastAPI converts camelCase→snake_case
       → Vertex AI (google-genai SDK, vertexai=True, service account ADC)
       → Response serialized back to JS-SDK-compatible format
```

The JS SDK's `vertexai:true` option is blocked in browsers, so all AI calls must route through the backend proxy.

### Styling

Neumorphic design system defined in `index.html` `<style>` block. Tailwind loaded via CDN (no build step).

Key CSS classes: `neu-card-white`, `neu-button-primary`, `neu-raised`, `neu-pressed`, `glass-panel`.

Color palette: primary blue `#1D4ED8`/`#3B82F6`, accent purple `#7C3AED`, accent green `#059669`, background `#F3F6F9`.

## Key Conventions

- Frontend env vars use `VITE_` prefix in `.env.local`; access via `import.meta.env` (needs `// @ts-ignore`)
- Path alias: `@/*` maps to project root
- Python venv at `VitaCare-Journey/vitacare-backend/.venv`
- Backend loads `.env.local` from project root automatically (4 levels up from service file)
- Remote image URLs are converted to base64 data URLs before sending to Gemini
- API retry logic uses exponential backoff with special handling for 429/RESOURCE_EXHAUSTED errors
- Vertex AI requires `role: "user"` on content items — the backend auto-adds this
