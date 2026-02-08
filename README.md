# VitaCare Journey — Hackathon Submission

> **Live Demo**: [https://vitacare-journey.vercel.app](https://vitacare-journey.vercel.app)

## Inspiration

I was inspired by the anxiety and uncertainty patients face before cosmetic procedures. People spend thousands of dollars on treatments like hair restoration, rhinoplasty, or facelifts without ever seeing what their results might realistically look like over time. Existing "before and after" galleries show other patients — not *you*. I wanted to build something deeply personal: an AI-powered platform where a patient uploads their own photo, receives a clinical-grade analysis, and then watches a realistic, stage-by-stage visual simulation of their own transformation. The breakthrough moment is when the AI-generated avatar looks back at the patient and says, "This can be your future you." That emotional bridge between fear and confidence is what VitaCare Journey is all about.

## What it does

VitaCare Journey is a full-stack AI medical simulation platform for cosmetic procedures. It combines clinical photo analysis, realistic image-based transformation simulations, professional PDF clinical reports, animated video journeys, and voice-narrated consultations — all powered by Google's latest Gemini models and Foxit's document generation APIs.

Here's the full patient flow:

1. **Patient Onboarding**: The patient enters their details (name, age, gender, national ID) and uploads clinical photos (frontal and donor views for hair restoration, profile views for rhinoplasty, etc.). The platform supports **8 cosmetic procedures**: Hair Restoration, Rhinoplasty, Facelift, Blepharoplasty, Jaw/Chin Contouring, Skin Tightening, Acne Scar Treatment, and Teeth Alignment (Invisalign).

2. **AI Clinical Analysis** (Gemini 3 Pro): The platform analyzes the uploaded photos using `gemini-3-pro-preview` with a structured JSON schema. It detects anatomical landmarks, estimates condition severity (e.g., Norwood Stage for hair loss), recommends graft counts, surgical techniques, session counts, and generates a full diagnostic summary — all in seconds.

3. **Web-Grounded Research** (Gemini with Google Search): After the initial AI analysis, the platform uses Gemini with Google Search grounding to verify and correct clinical values against real-world data — cross-referencing cost ranges, success rates, recovery timelines, and technique comparisons from ISHRS, ASPS, and peer-reviewed medical literature. This ensures patients see web-verified data, not just AI estimates.

4. **8-Stage Visual Simulation** (Gemini 3 Pro Image): Using `gemini-3-pro-image-preview`, the platform generates a 4x2 grid image showing the patient's own face transforming through each recovery stage — all in a single API call for identity consistency. For hair restoration: Before, Grafting Day, Month 1 (shedding), Month 3 (early regrowth), Month 6 (noticeable density), Month 9 (maturing hair), Month 12 (near full result), and Month 15 (final result). Each procedure has its own medically accurate progression with procedure-specific clinical logic. A separate high-resolution final result image is also generated for the before/after comparison slider.

5. **Interactive Before/After Slider**: A clinical-grade comparison slider lets patients drag between their original photo and the AI-generated final result, with pixel-aligned face positioning for seamless visual comparison.

6. **Professional PDF Clinical Report** (Foxit Document Generation API): With a single click, surgeons can generate a professional, branded PDF clinical report containing all patient data, AI-generated clinical insights, cost estimates, technique recommendations, and recovery phases. The PDF is generated server-side using Foxit's Document Generation API with procedure-aware Word templates, then optionally compressed via Foxit's PDF Services API. More on this in the **Foxit Integration** section below.

7. **Animated Portrait** (Gemini 3 Pro Image): After the simulation completes, the platform generates a 56-frame animated portrait of the patient's post-surgery appearance. Using the final result image as the base, Gemini creates 7 batches of 8 frames each, showing subtle natural expressions — blinking, slight head movements, soft smiles — that bring the static result to life. The portrait auto-retries up to 3 times on failure.

8. **Recovery Timeline with AI Narration**: An interactive timeline displays all 8 stages with thumbnails. In autoplay mode, the platform generates AI-written narrations for each stage via Gemini, converts them to speech via the TTS service, and walks the patient through their recovery journey with synchronized audio and visuals.

9. **Animated Transformation Journey** (Veo 3.1): The patient's photos are transformed into an animated video journey using Veo 3.1, where an AI-generated avatar of the patient narrates the transformation. The avatar looks at the camera and says, "This can be your future you" — creating a powerful emotional connection between the patient and their potential outcome.

10. **Voice Companion — Vita** (Gemini Live 2.5 Flash): A real-time bidirectional voice companion guides the patient through their results, answering questions about recovery, techniques, and expectations using native audio generation with the Kore voice. The voice agent connects via WebSocket with real-time PCM audio streaming, handles interruptions, and provides expert-level guidance personalized to the patient's procedure and recovery stage. Vita has **19 agentic tool functions** for scene navigation, drawing evaluation, clinical guidance, and adaptive video playback — all orchestrated through Google ADK.

11. **Patient Portal & PIN Access**: Surgeons can share a unique access PIN with patients. Patients enter their PIN to access a read-only view of their complete clinical file — analysis, simulation, timeline, portrait, and recovery phases — all without creating an account.

12. **Email Notifications** (Resend): The platform sends real-time email notifications to the clinic administrator whenever a surgeon logs in or a patient accesses their file via PIN. Patient PINs can also be emailed directly to patients with branded HTML templates.

13. **Persistent Case Database** (Supabase): All analyses, simulations, portrait frames, and patient data are automatically saved to Supabase. Returning patients or surgeons reviewing past cases see instantly restored data without re-running AI generation.

---

## Foxit Integration — Professional Clinical PDF Reports

### Why Foxit?

Medical consultations produce data that needs to live beyond a screen. Patients want to take a report home, share it with family, or bring it to another doctor for a second opinion. Surgeons need to maintain clinical documentation for their records. A professional PDF report — not a browser print — is the standard in healthcare.

Foxit's Document Generation API was the perfect solution because it allows us to **separate document design from data**. Instead of programmatically drawing PDF elements pixel by pixel (fragile, hard to maintain), we design beautiful Word templates with placeholder tokens like `{{patientName}}`, `{{technique}}`, `{{costMin}}`–`{{costMax}}`, and let Foxit merge the AI-generated clinical data into the template to produce a polished PDF.

### How It Works

The Foxit integration is a multi-step pipeline in our FastAPI backend:

**Step 1 — Procedure-Aware Template Selection**: We maintain two `.docx` templates: one for hair restoration procedures (includes graft distribution tables, Norwood staging, hair analysis metrics) and one for all other procedures (general clinical structure). The backend detects the procedure type and selects the appropriate template.

**Step 2 — Data Mapping**: All AI-generated clinical data (from Gemini analysis + Google Search verification) is mapped to template tokens:
- Patient demographics: name, age, gender, national ID, case ID
- Clinical insights: recommended technique, surgery duration, recovery time, anesthesia type, survival rate, cost range
- Hair-specific data (when applicable): hair thickness, texture, color, donor health, graft distribution by region
- Recovery phases: a repeating table populated via Foxit's `{{TableStart:recoveryPhases}}`/`{{TableEnd:recoveryPhases}}` syntax

**Step 3 — Foxit Document Generation API**: The template (as base64) and the data payload are sent to `POST /document-generation/api/GenerateDocumentBase64`. Foxit fills every token, populates repeating tables, and returns a complete PDF — all in a single synchronous API call.

**Step 4 — Foxit PDF Services Compression** (optional): The raw PDF is uploaded to Foxit's PDF Services, compressed at HIGH quality, and downloaded. This reduces file size for faster downloads and email attachments. If compression fails (e.g., service unavailable), the pipeline gracefully falls back to the uncompressed PDF — the patient always gets their report.

**Step 5 — Browser Download**: The base64 PDF is sent to the frontend, decoded into a Blob, and triggers an automatic file download.

### Benefits of Using Foxit

1. **Template-driven design**: Clinicians or designers can update the report layout in Word without touching any code. Add a new section, rearrange tables, change fonts — just edit the `.docx` and redeploy.

2. **Procedure-aware reports**: By maintaining separate templates for different procedures, each report only shows relevant clinical data. A teeth alignment report doesn't confuse patients with graft distribution tables.

3. **Repeating data via table tokens**: Foxit's `{{TableStart}}`/`{{TableEnd}}` syntax elegantly handles variable-length data like recovery phases. Whether a procedure has 4 or 8 phases, the template adapts automatically.

4. **Compression pipeline**: The PDF Services API reduces file sizes significantly, making reports faster to download and email-friendly — critical for a mobile-first patient experience.

5. **Enterprise-grade reliability**: Foxit handles all the complexity of PDF rendering — fonts, layouts, tables, page breaks — so our backend stays focused on AI orchestration rather than document formatting.

6. **Graceful degradation**: The compression step is wrapped in a try/catch with fallback. If Foxit's PDF Services are unavailable, patients still receive their report instantly via the Document Generation API alone.

---

## How I built it

The platform is built as a unified Vite + React single-page application with a FastAPI microservices backend:

**Frontend (Vite + React + TypeScript)**:
- Single-page app with view-state routing across 9+ views (landing, procedure selection, workspace, results, case studies, portal, journey landing, journey builder, journey player, surgeon dashboard)
- Neumorphic design system with custom CSS classes (`neu-card-white`, `neu-button-primary`, `neu-raised`, `neu-pressed`) for soft shadows, rounded cards, and a vibrant medical blue accent palette
- Interactive components: BeforeAfterSlider for photo comparison, Timeline with autoplay and AI narration, AnimatedPortrait with 56-frame sprite sheet animation, JourneyPlayer for video playback, VoiceAgent for real-time voice consultation
- Incremental state updates during simulation — the before/after slider shows results as soon as the front view generates, before timeline and portrait complete
- Tailwind CSS via CDN with custom neumorphic extensions

**Backend (FastAPI Microservices)**:
- **Main Backend** (port 9000): Clinical analysis orchestration, Gemini Vertex AI proxy, Foxit PDF generation, Resend email notifications, portrait frame caching via Redis, TTS and timeline narration
- **Veo Service** (port 9001): Video generation pipeline using Veo 3.1 via Vertex AI
- **Voice Agent** (port 9002): Real-time voice companion using Gemini Live 2.5 Flash with WebSocket streaming and bidirectional PCM audio

**AI Models — The Core Engine**:
- **`gemini-3-pro-image-preview`**: The heart of the simulation engine. Generates photorealistic clinical transformation images that maintain patient identity across 8 stages. Also generates 56-frame animated portraits with natural expressions. Each image follows strict clinical logic with procedure-specific prompts.
- **`gemini-3-pro-preview`**: Powers the clinical analysis pipeline. Analyzes patient photos with structured JSON output — detecting landmarks, estimating severity, recommending surgical parameters. Also used for journey planning, scene generation, and visual evaluation with spatial reasoning.
- **`gemini-2.5-flash-preview-tts`**: Generates clinical narration audio with the Kore voice for the timeline autoplay and voice companion features.
- **`gemini-2.5-flash`**: Evaluates user-drawn avatars in the journey builder, providing real-time feedback on drawing quality.
- **Veo 3.1**: Generates animated transformation videos from patient simulation images, creating the "future you" avatar experience.

**Document & Email Services**:
- **Foxit Document Generation API**: Merges AI-generated clinical data into procedure-aware Word templates to produce professional PDF reports
- **Foxit PDF Services API**: Compresses generated PDFs for optimized file sizes
- **Resend**: Sends branded HTML emails for patient PIN delivery and real-time login notifications to clinic administrators

**Infrastructure**:
- Supabase for patient data, case persistence, and audit logging
- Google Cloud Storage for media assets (images, videos, audio, portrait frames)
- Redis for portrait frame caching (24-hour TTL for fast patient portal loads)
- Vertex AI for authenticated model access (service account with auto-refreshing tokens)
- All AI calls routed through the FastAPI backend as a Vertex AI proxy — the frontend never touches API keys directly
- Dockerized and deployed to **Google Cloud Run** (3 separate services):
  - `vitacare-main` — [https://vitacare-main-294722956004.us-central1.run.app](https://vitacare-main-294722956004.us-central1.run.app)
  - `vitacare-voice` — [https://vitacare-voice-294722956004.us-central1.run.app](https://vitacare-voice-294722956004.us-central1.run.app)
  - `vitacare-veo` — [https://vitacare-veo-294722956004.us-central1.run.app](https://vitacare-veo-294722956004.us-central1.run.app)
- Frontend deployed to **Vercel** — [https://vitacare-journey.vercel.app](https://vitacare-journey.vercel.app)

---

## Challenges I ran into

**Face identity across simulations**: The biggest technical challenge was ensuring that `gemini-3-pro-image-preview` maintained identical face positioning and identity across all 8 recovery stages. Early generations would shift, zoom, or completely change the person's face. I solved this by generating all 8 stages in a single 4x2 grid image (one API call), which forces the model to maintain identity consistency, combined with detailed prompts specifying exact anatomical preservation rules.

**Procedure-specific prompt engineering**: Getting the AI to show *correct* medical progression for 8 different procedures was non-trivial. A facelift needs to show jawline tightening and jowl removal — the identity preservation rules initially told the model to "preserve jawline exactly." I had to engineer an exception system where each procedure declares which body areas MUST change while all others are preserved.

**Foxit template design**: Building procedure-aware templates required a two-template approach. Foxit's `{{TableStart}}`/`{{TableEnd}}` tokens work for repeating rows but not conditional sections. My solution was to generate separate templates for hair-specific and general procedures, with the backend selecting the right one based on procedure type. This eliminated confusing "N/A" fields in non-relevant reports.

**Rate limiting with Vertex AI**: Gemini's image generation API enforces strict rate limits. Running multiple concurrent image generation calls (final result + timeline grid) would trigger 429 RESOURCE_EXHAUSTED errors. I implemented a sequential generation pipeline with aggressive retry logic — 6 attempts with exponential backoff and 429-specific longer delays with jitter — ensuring reliable generation even under rate pressure.

**Animated portrait timing**: The 56-frame portrait generation (7 batches of 8 frames) takes significant time. I implemented a polling system with per-batch timing telemetry, auto-retry on failure (3 attempts), and progressive UI feedback showing which batch is currently generating. The portrait now only starts after the simulation completes, using the post-surgery final result image.

**Multi-model orchestration**: Coordinating 5+ different Gemini models in a single user flow — with each call depending on previous results, rate limits across all calls, and incremental UI updates — required careful sequential orchestration with state management that pushes results to the UI as each phase completes rather than waiting for everything to finish.

---

## Accomplishments that I'm proud of

- **8-stage photorealistic simulations for 8 procedures**: Using `gemini-3-pro-image-preview` to generate medically accurate, identity-preserving transformation sequences from a single patient photo across hair restoration, rhinoplasty, facelift, blepharoplasty, jaw contouring, skin tightening, acne scar treatment, and teeth alignment.

- **Professional PDF clinical reports via Foxit**: One-click generation of branded, procedure-aware PDF reports that combine AI-generated clinical insights, web-verified medical data, and recovery phase tables into a document that surgeons can hand to patients or keep in clinical records.

- **"This can be your future you" moment**: The animated avatar journey where patients see a video version of themselves transforming over time — narrated by an AI that speaks directly to them — is the most emotionally powerful feature I've built.

- **End-to-end AI pipeline**: From photo upload to clinical diagnosis to visual simulation to PDF report to animated video to voice narration — every step is AI-powered, and the entire flow works in a single session without any manual clinical input.

- **Real-time voice companion**: Patients can speak naturally with Vita, the AI care companion, about their recovery, medications, and expectations — with interruption handling, real-time PCM audio streaming, and procedure-specific context.

- **Web-grounded clinical accuracy**: The platform doesn't just guess — it verifies its AI-generated cost estimates, success rates, and recovery timelines against real medical data from Google Search, ISHRS, and peer-reviewed sources.

- **Resilient architecture**: Every external API call (Gemini, Foxit, Resend) has retry logic with exponential backoff, graceful fallbacks, and non-blocking error handling. The patient always gets their results, even if individual services hiccup.

---

## What I learned

- **`gemini-3-pro-image-preview` is transformative for medical imaging**: The model's ability to edit photos while preserving identity is remarkable. With the right prompting, it can simulate surgical outcomes that are clinically plausible — something that previously required expensive specialized medical imaging software.

- **Foxit's Document Generation API bridges AI and professional documents**: AI models generate structured data beautifully, but patients and surgeons need polished PDFs. Foxit's template-based approach lets you design documents in Word and fill them with AI data programmatically — a workflow that's far more maintainable than code-generated PDFs.

- **Prompt engineering is clinical engineering**: The quality of medical simulations depends entirely on how well you encode clinical knowledge into prompts. I learned to write prompts that read like medical textbooks — specifying exact biological timelines, healing phases, and visual markers for each procedure and stage.

- **Multi-model orchestration requires careful sequencing**: Coordinating 5+ AI models with rate limits, dependencies, and incremental UI updates taught me to design pipelines where each call is sequential, retries are aggressive, and state updates are immediate — so the user sees progress, not a loading spinner.

- **The emotional power of personalization**: Generic before/after galleries don't move people. Seeing *your own face* transform — stage by stage, narrated by a voice that knows your name, documented in a professional PDF with your case ID — creates an emotional response no stock imagery can match.

---

## What's next for VitaCare Journey

- **Surgeon collaboration portal**: Allow surgeons to review AI-generated simulations, annotate them with clinical notes, and share customized treatment plans with patients — complete with Foxit-generated PDF summaries.

- **Multi-angle simulation**: Extend `gemini-3-pro-image-preview` simulations to generate consistent transformations across frontal, profile, and three-quarter views simultaneously.

- **Image-enriched PDF reports**: Integrate before/after simulation images directly into the Foxit-generated PDF reports, so the document includes visual evidence alongside clinical data.

- **Real patient outcome training**: Partner with clinics to compare AI-generated simulations against actual post-operative results, building a feedback loop that improves simulation accuracy over time.

- **AR try-on**: Use the simulation images as AR overlays so patients can see their projected results in real-time through their phone camera.

- **Insurance and cost estimation**: Integrate with insurance databases to provide real-time cost estimates and coverage information alongside clinical simulations.

- **Mobile app**: Package the platform as a native mobile app for in-clinic use, where surgeons can run simulations during consultations on a tablet.

---

## Built With

- **AI Models**: Gemini 3 Pro, Gemini 3 Pro Image Preview, Gemini Live 2.5 Flash (via Google ADK), Gemini 2.5 Flash TTS, Gemini 2.5 Flash, Veo 3.1
- **Frontend**: Vite, React 19, TypeScript, Tailwind CSS
- **Backend**: FastAPI, Python 3.13, Vertex AI SDK
- **Document Generation**: Foxit Document Generation API, Foxit PDF Services API
- **Email**: Resend API
- **Database**: Supabase (PostgreSQL), Google Cloud Storage, Redis
- **Deployment**: Google Cloud Run (3 backend services), Vercel (frontend)
- **Authentication**: GCP Service Account with Vertex AI ADC

---

## License

This project is licensed under the [MIT License](LICENSE).
