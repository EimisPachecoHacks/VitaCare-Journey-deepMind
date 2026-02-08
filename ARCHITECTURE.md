# VitaCare Journey — Architecture

## System Overview

```mermaid
graph TB
    subgraph Frontend["Frontend — Vercel"]
        SPA["Vite + React 19 SPA<br/>vitacare-journey.vercel.app"]
    end

    subgraph CloudRun["Backend — Google Cloud Run"]
        MAIN["vitacare-main<br/>Port 8080 · 2Gi/2CPU<br/>18 REST endpoints"]
        VEO["vitacare-veo<br/>Port 8080 · 4Gi/4CPU<br/>Veo 3.1 video generation"]
        VOICE["vitacare-voice<br/>Port 8080 · 2Gi/2CPU<br/>Gemini Live WebSocket"]
    end

    subgraph AI["Google Cloud — AI Models"]
        GEMINI_PRO["Gemini 3 Pro Image<br/>Simulation & portraits"]
        GEMINI_FLASH["Gemini 3 Flash<br/>Clinical analysis"]
        GEMINI_TTS["Gemini 2.5 Flash TTS<br/>Voice narration"]
        VEO_MODEL["Veo 3.1<br/>Video generation"]
        GEMINI_LIVE["Gemini Live 2.5 Flash<br/>Real-time voice"]
    end

    subgraph Data["Data & Storage"]
        SUPABASE["Supabase<br/>PostgreSQL + Storage"]
        GCS["Google Cloud Storage<br/>Videos & media"]
        REDIS["Redis Cloud<br/>Response caching"]
    end

    subgraph External["External Services"]
        FOXIT["Foxit API<br/>PDF report generation"]
        RESEND["Resend API<br/>Email notifications"]
    end

    SPA -->|"HTTP POST /api/gemini/generate"| MAIN
    SPA -->|"HTTP POST /generate-animated-portrait"| MAIN
    SPA -->|"HTTP POST /api/report/generate"| MAIN
    SPA -->|"HTTP POST /api/tts/speak"| MAIN
    SPA -->|"WebSocket /ws/voice-agent"| VOICE
    SPA -->|"Read/write cases"| SUPABASE

    MAIN -->|"Vertex AI SDK"| GEMINI_PRO
    MAIN -->|"Vertex AI SDK"| GEMINI_FLASH
    MAIN -->|"Cloud TTS SDK"| GEMINI_TTS
    MAIN -->|"REST API"| FOXIT
    MAIN -->|"REST API"| RESEND
    MAIN -->|"Cache read/write"| REDIS
    MAIN -->|"Upload media"| GCS

    VEO -->|"Vertex AI SDK"| VEO_MODEL
    VEO -->|"Upload videos"| GCS

    VOICE -->|"Google ADK"| GEMINI_LIVE

    style Frontend fill:#dbeafe,stroke:#1d4ed8,color:#000
    style CloudRun fill:#fef3c7,stroke:#d97706,color:#000
    style AI fill:#ede9fe,stroke:#7c3aed,color:#000
    style Data fill:#d1fae5,stroke:#059669,color:#000
    style External fill:#fce7f3,stroke:#db2777,color:#000
```

---

## Frontend Views (View-State Routing)

```mermaid
stateDiagram-v2
    [*] --> landing
    landing --> procedure_selection: Select Procedure
    procedure_selection --> workspace: Choose Procedure
    workspace --> results: Run Simulation
    results --> portal: Share PIN
    results --> journey_landing: Explore Journey
    landing --> case_studies: Browse Cases
    landing --> portal: Patient Access (PIN)
    landing --> surgeon_dashboard: Surgeon Login
    journey_landing --> journey_build: Create Journey
    journey_build --> journey_player: Play Journey
```

| View | Purpose |
|------|---------|
| `landing` | Hero page, feature overview, navigation |
| `procedure_selection` | 8-procedure grid selector |
| `workspace` | Photo upload, analysis, before/after slider |
| `results` | Timeline, clinical report, animated portrait, video |
| `case_studies` | Browse public showcase cases |
| `portal` | Patient PIN access + Vita voice companion |
| `surgeon_dashboard` | Manage all patient cases |
| `journey_landing` | Journey Studio intro |
| `journey_build` | Avatar upload, journey generation |
| `journey_player` | 8-scene animated journey with voice interaction |

---

## Backend Services

### Main Backend (vitacare-main)

```mermaid
graph LR
    subgraph Routes["18 REST Endpoints"]
        direction TB
        A1["/api/gemini/generate — Vertex AI proxy"]
        A2["/generate-animated-portrait — Portrait start"]
        A3["/animated-portrait/:id — Portrait poll"]
        A4["/generate-veo-portrait — Veo video start"]
        A5["/api/tts/speak — Text-to-speech"]
        A6["/api/report/generate — Foxit PDF"]
        A7["/api/timeline/narrate — Stage narrations"]
        A8["/api/send-pin — Email PIN"]
        A9["/api/notify-login — Login alerts"]
        A10["/api/portrait-frames — Cached frames"]
        A11["/api/sign-url — GCS signed URLs"]
        A12["/generate-journey — Journey start"]
        A13["/journeys — List journeys"]
        A14["/journeys/:id — Get journey"]
        A15["/generate-avatar — Avatar from selfie"]
        A16["/evaluate-visual — Drawing eval"]
        A17["/debug/portraits — Debug list"]
        A18["/health — Health check"]
    end
```

### Veo Service (vitacare-veo)

| Endpoint | Method | Purpose |
|----------|--------|---------|
| `/generate-journey` | POST | Multi-scene Veo 3.1 video generation |
| `/ws/voice-agent/{session_id}` | WebSocket | Voice agent relay proxy |
| `/health` | GET | Health check |

### Voice Agent (vitacare-voice)

| Endpoint | Method | Purpose |
|----------|--------|---------|
| `/ws/voice-agent/{session_id}` | WebSocket | Gemini Live 2.5 Flash bidirectional audio |
| `/health` | GET | Health check |

**18 Tool Functions** available to Vita voice companion:

```
navigate_to_scene    skip_to_next_scene     go_to_previous_scene   restart_journey
start_walkthrough    play_video             pause_video            evaluate_answer
trigger_visual_eval  open_drawing_tools     close_drawing_tools    finish_interaction
retry_interaction    trigger_avatar_gen     trigger_journey_gen    select_procedure
select_intensity     show_scene_details
```

---

## AI Communication Flow

```mermaid
sequenceDiagram
    participant Browser
    participant Vercel as Vercel (SPA)
    participant Main as vitacare-main
    participant Vertex as Vertex AI
    participant Redis

    Browser->>Vercel: User action
    Vercel->>Main: POST /api/gemini/generate<br/>(camelCase JSON)
    Main->>Redis: Check cache
    alt Cache hit
        Redis-->>Main: Cached response
    else Cache miss
        Main->>Main: camelCase → snake_case
        Main->>Vertex: google-genai SDK<br/>(vertexai=True, ADC)
        Vertex-->>Main: AI response
        Main->>Redis: Store in cache
    end
    Main->>Main: snake_case → camelCase
    Main-->>Vercel: JS-SDK-compatible JSON
    Vercel-->>Browser: Render results
```

---

## Data Pipelines

### Clinical Analysis Pipeline

```mermaid
graph LR
    A["Upload Photo"] --> B["Gemini 3 Flash<br/>Clinical Analysis"]
    B --> C["Google Search<br/>Web Grounding"]
    C --> D["Verified<br/>Clinical Data"]
    D --> E["Save to<br/>Supabase"]
```

### Simulation Pipeline

```mermaid
graph LR
    A["Patient Photo +<br/>Clinical Data"] --> B["Gemini 3 Pro Image<br/>4x2 Grid · 2K · 16:9"]
    B --> C["Split into<br/>8 Stage Images"]
    C --> D["Upload to<br/>Supabase Storage"]
    D --> E["Before/After<br/>Slider + Timeline"]
    E -->|"Doctor: Regenerate Timeline"| B
```

### Animated Portrait Pipeline

```mermaid
graph LR
    A["Final Result Image"] --> B["7 Batches x 8 Frames<br/>Gemini 3 Pro Image"]
    B --> C["56 Sprite Frames"]
    C --> D["Redis Cache<br/>(24h TTL)"]
    D --> E["Animated Portrait<br/>in Browser"]
```

### Video Journey Pipeline

```mermaid
graph LR
    A["Patient Avatar +<br/>Procedure Data"] --> B["Veo 3.1<br/>8-Scene Generation"]
    B --> C["Upload to GCS"]
    C --> D["Signed URL"]
    D --> E["Journey Player<br/>with Voice Interaction"]
```

### PDF Report Pipeline

```mermaid
graph LR
    A["Clinical Data +<br/>Procedure Type"] --> B["Select .docx<br/>Template"]
    B --> C["Foxit DocGen API<br/>Token Merging"]
    C --> D["Foxit PDF Services<br/>Compression"]
    D --> E["Base64 PDF<br/>→ Browser Download"]
```

---

## Caching Strategy (Redis)

| Key Pattern | TTL | Content |
|-------------|-----|---------|
| `vitacare:gemini:{hash}` | 1 hour | General Gemini responses (no images) |
| `vitacare:search:{hash}` | 24 hours | Google Search grounded results |
| `vitacare:portrait:{patient_id}` | 24 hours | Portrait frame URL arrays |
| `vitacare:tts:{key}:{gender}:{hash}` | 7 days | TTS audio (base64) |

Skipped for: requests with inline images, live tool evaluation calls.

---

## Deployment

```mermaid
graph TB
    subgraph Vercel
        FE["Frontend SPA<br/>vitacare-journey.vercel.app<br/>Vite build → static assets"]
    end

    subgraph GCP["Google Cloud Run — us-central1"]
        M["vitacare-main<br/>2Gi / 2CPU / min 1 instance<br/>timeout 300s"]
        V["vitacare-veo<br/>4Gi / 4CPU / min 0 instances<br/>timeout 3600s"]
        W["vitacare-voice<br/>2Gi / 2CPU / min 1 instance<br/>timeout 3600s"]
    end

    subgraph Storage
        SB["Supabase<br/>PostgreSQL + Storage"]
        GCS["Google Cloud Storage<br/>vitacare-journey bucket"]
        RD["Redis Cloud<br/>us-east-1"]
    end

    FE -->|HTTPS| M
    FE -->|WSS| W
    FE -->|HTTPS| SB
    M -->|Internal| GCS
    M -->|Internal| RD
    V -->|Internal| GCS

    style Vercel fill:#000,stroke:#fff,color:#fff
    style GCP fill:#4285f4,stroke:#fff,color:#fff
    style Storage fill:#34a853,stroke:#fff,color:#fff
```

| Service | URL | Warm |
|---------|-----|------|
| Frontend | `https://vitacare-journey.vercel.app` | Always (CDN) |
| Main Backend | `https://vitacare-main-294722956004.us-central1.run.app` | Yes (min 1) |
| Voice Agent | `https://vitacare-voice-294722956004.us-central1.run.app` | Yes (min 1) |
| Veo Service | `https://vitacare-veo-294722956004.us-central1.run.app` | No (scales to 0) |

---

## Tech Stack

| Layer | Technology |
|-------|-----------|
| Frontend | Vite, React 19, TypeScript, Tailwind CSS |
| Backend | FastAPI, Python 3.13, Uvicorn |
| AI Models | Gemini 3 Pro/Flash, Gemini 2.5 Flash, Veo 3.1, Gemini Live 2.5 Flash |
| Database | Supabase (PostgreSQL), Google Cloud Storage, Redis |
| Documents | Foxit Document Generation API, Foxit PDF Services API |
| Email | Resend API |
| Voice | Google ADK, Google Cloud TTS |
| Auth | GCP Service Account (Vertex AI ADC) |
| Deployment | Google Cloud Run, Vercel, Docker |
