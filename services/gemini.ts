
import { ClinicalAnalysis, IntensityLevel, ProcedureType, PatientData } from "../types";

// Backend URL — all Gemini calls are routed through the FastAPI backend
// which authenticates with Vertex AI using a GCP service account.
// @ts-ignore
const BACKEND_URL = import.meta.env.VITE_MAIN_BACKEND_URL || 'http://localhost:9000';

/**
 * Ensures image data is a base64 data URL.
 * If it's a remote URL (e.g. Supabase Storage), fetches and converts to base64.
 */
async function ensureBase64DataUrl(imageData: string): Promise<string> {
  if (imageData.startsWith('data:')) return imageData;
  if (!imageData.startsWith('http')) return imageData;

  console.log('[VitaCare] Fetching remote image to convert to base64:', imageData.substring(0, 80) + '...');
  const resp = await fetch(imageData);
  if (!resp.ok) throw new Error(`Failed to fetch image: ${resp.status} ${resp.statusText}`);
  const blob = await resp.blob();
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onloadend = () => resolve(reader.result as string);
    reader.onerror = reject;
    reader.readAsDataURL(blob);
  });
}

/**
 * Call Gemini via the FastAPI Vertex AI proxy.
 * Backend handles service account auth, token refresh, and Vertex AI routing.
 */
async function callGemini(params: {
  model: string;
  contents: any;
  config?: any;
}): Promise<{ text: string | null; candidates: any[] }> {
  console.log(`[VitaCare] Calling Vertex AI → ${params.model} via ${BACKEND_URL}`);
  let res: Response;
  try {
    res = await fetch(`${BACKEND_URL}/api/gemini/generate`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(params),
    });
  } catch (networkErr: any) {
    console.error(`[VitaCare] Backend unreachable at ${BACKEND_URL}. Is the FastAPI server running?`, networkErr);
    throw new Error(`Backend unreachable at ${BACKEND_URL}. Start it with: uvicorn services.main-backend.main:app --port 9000`);
  }
  if (!res.ok) {
    const err = await res.json().catch(() => ({ detail: `HTTP ${res.status}` }));
    const msg = err.detail || err.error || `Vertex AI error ${res.status}`;
    console.error(`[VitaCare] Vertex AI error (${params.model}):`, msg);
    throw new Error(msg);
  }
  const data = await res.json();
  console.log(`[VitaCare] ✓ ${params.model} responded (${data.candidates?.length || 0} candidates)`);
  return data;
}

/**
 * Retry wrapper with exponential backoff for transient API failures.
 * 429 RESOURCE_EXHAUSTED gets longer delays and more retries.
 */
async function withRetry<T>(
  fn: () => Promise<T>,
  { maxRetries = 5, baseDelay = 2000 }: { maxRetries?: number; baseDelay?: number } = {}
): Promise<T> {
  let lastError: Error | unknown;
  for (let attempt = 0; attempt <= maxRetries; attempt++) {
    try {
      return await fn();
    } catch (err: any) {
      lastError = err;
      // Don't retry on auth/not-found errors — those won't self-resolve
      const message = err?.message || '';
      if (
        message.includes('Requested entity was not found') ||
        message.includes('API key') ||
        message.includes('PERMISSION_DENIED') ||
        message.includes('INVALID_ARGUMENT')
      ) {
        throw err;
      }
      if (attempt < maxRetries) {
        // Use longer delays for rate limit errors (429)
        const is429 = message.includes('429') || message.includes('RESOURCE_EXHAUSTED');
        const delay = is429
          ? Math.min(baseDelay * Math.pow(2, attempt) + Math.random() * 3000, 120000)
          : baseDelay * Math.pow(2, attempt);
        console.warn(`[VitaCare] API call failed (attempt ${attempt + 1}/${maxRetries + 1})${is429 ? ' [RATE LIMITED — will retry]' : ''}, retrying in ${Math.round(delay / 1000)}s...`, message.substring(0, 200));
        await new Promise(r => setTimeout(r, delay));
      } else if (attempt === maxRetries) {
        console.error(`[VitaCare] All ${maxRetries + 1} attempts exhausted. Last error:`, message.substring(0, 300));
      }
    }
  }
  throw lastError;
}

export const analyzePatientPhoto = async (images: string[], procedure: ProcedureType, webBenchmarks?: {
  costMin?: number; costMax?: number; graftCount?: number; survivalRate?: string;
  recoveryTime?: string; surgeryDuration?: string; technique?: string; techniqueDescription?: string;
  recommendedSessions?: number; graftsPerSession?: number; anesthesiaType?: string;
}): Promise<ClinicalAnalysis> => {
  const model = 'gemini-3-pro-preview';

  const procedureContexts: Record<string, string> = {
    rhinoplasty: "Focus on nasal bridge height, tip projection, nasolabial angle, and dorsal hump prominence.",
    facelift: "Focus on jawline definition (jowls), nasolabial folds, cheek volume, and neck skin laxity.",
    hair_restoration: "Analyze Norwood Scale, donor hair density, and recipient area baldness.",
    blepharoplasty: "Analyze upper eyelid hooding, lower eyelid bags (steatoblepharon), and orbital fat distribution.",
    jaw_contour: "Analyze mandibular angle, chin projection (mentalis), and masseter volume.",
    skin_tightening: "Analyze fine lines, pore size, and overall dermal elasticity/laxity.",
    acne_scar_treatment: "Identify scar types: boxcar, rolling, or icepick. Analyze textural depth.",
    invisalign: "Analyze dental crowding, spacing, midline alignment, and bite harmony."
  };

  let prompt = `Analyze this patient photo for a ${procedure} clinical consultation.
  CONTEXT: ${procedureContexts[procedure] || 'General aesthetic analysis.'}

  1. Detect key anatomical landmarks.
  2. Estimate age range, skin tone, and severity.
  3. Provide a professional diagnostic summary.
  4. Provide DETAILED medical metrics in 'clinicalInsights'.

  For 'clinicalInsights', you MUST estimate:
  - recommendedSessions (integer)
  - technique (e.g. FUE, Open Rhinoplasty, Deep Plane Facelift)
  - techniqueDescription (short benefits)
  - survivalRate (percentage range, i.e. success rate)
  - surgeryDuration (e.g. 5-7 hours)
  - recoveryTime (e.g. 7-14 days)
  - anesthesiaType (e.g. Local, General)
  - stageAverage (average metric for this condition severity)
  - yourEstimate (metric for this specific patient)
  - comparisonNote (explanation of difference)

  IMPORTANT: Only include 'hairAnalysis' if the procedure is hair_restoration. Do NOT include it for any other procedure.
  `;

  if (procedure === 'hair_restoration') {
    prompt += `
    - Specifically for Hair: Norwood Stage, Graft Count, Cost Estimate.
    - graftsPerSession (integer)
    - Hair Analysis ('hairAnalysis'): Thickness, Texture, Color, Donor Health, Frontal Priority %.
    - Graft Distribution %: Hairline, MidScalp, Crown, Temples (sum to 100).
    `;
  }

  // Inject web-verified benchmarks into the prompt so the AI aligns with real data
  if (webBenchmarks && Object.keys(webBenchmarks).length > 0) {
    prompt += `

  IMPORTANT — WEB-VERIFIED CLINICAL BENCHMARKS:
  The following values come from verified medical sources (ISHRS, ASPS, peer-reviewed literature).
  Your analysis MUST align with these real-world benchmarks. Use them as your primary reference for all numerical estimates.
  ${webBenchmarks.costMin && webBenchmarks.costMax ? `- Verified Cost Range: $${webBenchmarks.costMin.toLocaleString()} - $${webBenchmarks.costMax.toLocaleString()} (US clinic data)` : ''}
  ${webBenchmarks.technique ? `- Recommended Technique: ${webBenchmarks.technique}` : ''}
  ${webBenchmarks.techniqueDescription ? `- Technique Details: ${webBenchmarks.techniqueDescription}` : ''}
  ${webBenchmarks.survivalRate ? `- Success/Survival Rate: ${webBenchmarks.survivalRate}` : ''}
  ${webBenchmarks.recoveryTime ? `- Recovery Time: ${webBenchmarks.recoveryTime}` : ''}
  ${webBenchmarks.surgeryDuration ? `- Surgery Duration: ${webBenchmarks.surgeryDuration}` : ''}
  ${webBenchmarks.recommendedSessions ? `- Recommended Sessions: ${webBenchmarks.recommendedSessions}` : ''}
  ${webBenchmarks.graftsPerSession ? `- Grafts Per Session: ${webBenchmarks.graftsPerSession}` : ''}
  ${webBenchmarks.graftCount ? `- Typical Graft Count: ${webBenchmarks.graftCount}` : ''}
  ${webBenchmarks.anesthesiaType ? `- Anesthesia: ${webBenchmarks.anesthesiaType}` : ''}

  Adjust your estimates to be consistent with these benchmarks. If the patient's condition warrants deviation, explain why in the summaryText.`;
  }

  // Ensure all images are base64 data URLs (fetch from Supabase Storage if needed)
  const resolvedImages = await Promise.all(images.map(ensureBase64DataUrl));
  const imageParts = resolvedImages.map(img => ({
    inlineData: { data: img.split(',')[1], mimeType: 'image/jpeg' }
  }));

  const response = await withRetry(() =>
    callGemini({
      model,
      contents: [{ parts: [...imageParts, { text: prompt }] }],
      config: {
        responseMimeType: "application/json",
        responseSchema: {
          type: "OBJECT",
          properties: {
            detectedLandmarks: {
              type: "ARRAY",
              items: { type: "OBJECT", properties: { x: { type: "NUMBER" }, y: { type: "NUMBER" }, label: { type: "STRING" } } }
            },
            attributes: {
              type: "OBJECT", properties: { ageRange: { type: "STRING" }, skinTone: { type: "STRING" }, conditionSeverity: { type: "STRING" } }
            },
            confidenceScore: { type: "NUMBER" },
            summaryText: { type: "STRING" },
            norwoodStage: { type: "STRING" },
            graftCount: { type: "NUMBER" },
            estimatedCost: { type: "OBJECT", properties: { min: { type: "NUMBER" }, max: { type: "NUMBER" } } },
            hairAnalysis: {
              type: "OBJECT",
              properties: {
                frontalPriorityPercent: { type: "NUMBER" },
                thickness: { type: "STRING" },
                texture: { type: "STRING" },
                color: { type: "STRING" },
                donorHealth: { type: "STRING" },
                graftDistribution: {
                  type: "OBJECT",
                  properties: {
                    hairline: { type: "NUMBER" },
                    midScalp: { type: "NUMBER" },
                    crown: { type: "NUMBER" },
                    temples: { type: "NUMBER" }
                  }
                }
              }
            },
            clinicalInsights: {
              type: "OBJECT",
              properties: {
                recommendedSessions: { type: "NUMBER" },
                graftsPerSession: { type: "NUMBER" },
                technique: { type: "STRING" },
                techniqueDescription: { type: "STRING" },
                survivalRate: { type: "STRING" },
                surgeryDuration: { type: "STRING" },
                recoveryTime: { type: "STRING" },
                anesthesiaType: { type: "STRING" },
                stageAverage: { type: "NUMBER" },
                yourEstimate: { type: "NUMBER" },
                comparisonNote: { type: "STRING" }
              }
            }
          }
        }
      }
    }),
    { maxRetries: 8, baseDelay: 5000 }
  );

  return JSON.parse(response.text as string);
};

/**
 * Search for real-world clinical benchmarks for a procedure BEFORE running AI analysis.
 * Uses Google Search grounding to get verified costs, techniques, recovery times, etc.
 * The returned benchmarks are then fed into analyzePatientPhoto() so the AI aligns its output.
 */
export const searchProcedureBenchmarks = async (
  procedure: ProcedureType
): Promise<{
  summary: string;
  sources: { title: string; url: string }[];
  benchmarks?: {
    costMin?: number;
    costMax?: number;
    graftCount?: number;
    survivalRate?: string;
    recoveryTime?: string;
    surgeryDuration?: string;
    technique?: string;
    techniqueDescription?: string;
    recommendedSessions?: number;
    graftsPerSession?: number;
    anesthesiaType?: string;
  };
}> => {
  const model = 'gemini-3-pro-preview';

  const procedureLabels: Record<string, string> = {
    rhinoplasty: 'Rhinoplasty (nose reshaping surgery)',
    facelift: 'Facelift (rhytidectomy)',
    hair_restoration: 'Hair Transplant (FUE/FUT)',
    blepharoplasty: 'Blepharoplasty (eyelid surgery)',
    jaw_contour: 'Jaw/Chin Contouring (mandibular surgery)',
    skin_tightening: 'Skin Tightening (non-invasive collagen induction)',
    acne_scar_treatment: 'Acne Scar Treatment (textural resurfacing)',
    invisalign: 'Invisalign / Clear Aligner Orthodontics',
  };

  const label = procedureLabels[procedure] || procedure;

  const prompt = `You are a medical research assistant. Using Google Search, find the latest real-world clinical data about "${label}".

YOUR TASK — do TWO things:

**PART 1: CLINICAL BENCHMARKS (JSON)**
Search the web for verified clinical data and output a JSON block with real-world values. Use this exact format:
\`\`\`json
{
  "costMin": <number — minimum cost in USD from US clinics>,
  "costMax": <number — maximum cost in USD from US clinics>,
  "graftCount": <number or null — typical graft count if applicable>,
  "survivalRate": "<string — success/survival rate percentage range>",
  "recoveryTime": "<string — typical recovery timeline>",
  "surgeryDuration": "<string — typical procedure duration>",
  "technique": "<string — most recommended technique>",
  "techniqueDescription": "<string — short description with benefits>",
  "recommendedSessions": <number — typical number of sessions>,
  "graftsPerSession": <number or null — if applicable>,
  "anesthesiaType": "<string — typical anesthesia used>"
}
\`\`\`

**PART 2: RESEARCH BRIEFING**
After the JSON block, provide a detailed medical briefing covering:
1. **Current average cost range** from real US clinic data (2024-2025)
2. **Latest success/survival rates** from ISHRS, ASPS, or peer-reviewed literature
3. **Recovery timeline** based on medical guidelines
4. **Technique comparison** — pros/cons vs alternatives
5. **Recent innovations** or best practices (2024-2025)
6. **Risk factors** and contraindications

Use bullet points. Cite statistics. Be professional and factual.`;

  try {
    const response = await withRetry(() =>
      callGemini({
        model,
        contents: [{ parts: [{ text: prompt }] }],
        config: {
          tools: [{ googleSearch: {} }],
          thinkingConfig: { thinkingLevel: 'HIGH' },
        },
      }),
      { maxRetries: 8, baseDelay: 5000 }
    );

    const text = response.text || '';

    // Extract grounding sources
    const sources: { title: string; url: string }[] = [];
    const groundingMeta = response.candidates?.[0]?.groundingMetadata;
    if (groundingMeta?.groundingChunks) {
      for (const chunk of groundingMeta.groundingChunks) {
        if (chunk.web?.uri && chunk.web?.title) {
          sources.push({ title: chunk.web.title, url: chunk.web.uri });
        }
      }
    }

    // Extract benchmarks from JSON block
    let benchmarks: any = undefined;
    const jsonMatch = text.match(/```json\s*([\s\S]*?)```/);
    if (jsonMatch) {
      try {
        const parsed = JSON.parse(jsonMatch[1]);
        benchmarks = {};
        if (parsed.costMin) benchmarks.costMin = parsed.costMin;
        if (parsed.costMax) benchmarks.costMax = parsed.costMax;
        if (parsed.graftCount) benchmarks.graftCount = parsed.graftCount;
        if (parsed.survivalRate) benchmarks.survivalRate = parsed.survivalRate;
        if (parsed.recoveryTime) benchmarks.recoveryTime = parsed.recoveryTime;
        if (parsed.surgeryDuration) benchmarks.surgeryDuration = parsed.surgeryDuration;
        if (parsed.technique) benchmarks.technique = parsed.technique;
        if (parsed.techniqueDescription) benchmarks.techniqueDescription = parsed.techniqueDescription;
        if (parsed.recommendedSessions) benchmarks.recommendedSessions = parsed.recommendedSessions;
        if (parsed.graftsPerSession) benchmarks.graftsPerSession = parsed.graftsPerSession;
        if (parsed.anesthesiaType) benchmarks.anesthesiaType = parsed.anesthesiaType;
        console.log('[VitaCare] Web benchmarks retrieved:', benchmarks);
      } catch (parseErr) {
        console.warn('[VitaCare] Could not parse benchmarks JSON:', parseErr);
      }
    }

    // Extract PART 2 research briefing
    let summary = text.replace(/```json[\s\S]*?```\s*/g, '').trim();
    const part2Match = summary.match(/\*?\*?PART\s*2[:\s]*RESEARCH\s+BRIEFING\*?\*?\s*([\s\S]*)/i);
    if (part2Match) {
      summary = part2Match[1].trim();
    } else {
      summary = summary.replace(/\*?\*?PART\s*1[:\s]*CLINICAL\s+BENCHMARKS.*?\n/gi, '');
    }
    summary = summary
      .replace(/\*{2,3}(.*?)\*{2,3}/g, '$1')
      .replace(/^\*{3,}$/gm, '')
      .replace(/^#{1,4}\s*/gm, '')
      .replace(/\n{3,}/g, '\n\n')
      .trim();

    return { summary, sources, benchmarks };
  } catch (err: any) {
    const msg = err?.message || String(err);
    console.error('[VitaCare] Web benchmark search failed:', msg.substring(0, 500));
    return { summary: '', sources: [] };
  }
};

/**
 * Enrich AND correct the analysis with Google Search grounding via Gemini 3 Pro.
 * Uses the googleSearch tool to fetch real-world medical data and eliminate hallucinations.
 * Returns both a text summary AND corrected analysis values to override the AI-only estimates.
 */
export const enrichWithGoogleSearch = async (
  analysis: ClinicalAnalysis,
  procedure: ProcedureType
): Promise<{
  summary: string;
  sources: { title: string; url: string }[];
  correctedValues?: {
    summaryText?: string;
    estimatedCost?: { min: number; max: number };
    graftCount?: number;
    survivalRate?: string;
    recoveryTime?: string;
    surgeryDuration?: string;
    technique?: string;
    techniqueDescription?: string;
    recommendedSessions?: number;
    graftsPerSession?: number;
    anesthesiaType?: string;
  };
}> => {
  const model = 'gemini-3-pro-preview';

  const procedureLabels: Record<string, string> = {
    rhinoplasty: 'Rhinoplasty (nose reshaping surgery)',
    facelift: 'Facelift (rhytidectomy)',
    hair_restoration: 'Hair Transplant (FUE/FUT)',
    blepharoplasty: 'Blepharoplasty (eyelid surgery)',
    jaw_contour: 'Jaw/Chin Contouring (mandibular surgery)',
    skin_tightening: 'Skin Tightening (non-invasive collagen induction)',
    acne_scar_treatment: 'Acne Scar Treatment (textural resurfacing)',
    invisalign: 'Invisalign / Clear Aligner Orthodontics',
  };

  const label = procedureLabels[procedure] || procedure;
  const severity = analysis.attributes?.conditionSeverity || 'moderate';
  const technique = analysis.clinicalInsights?.technique || '';
  const costMin = analysis.estimatedCost?.min;
  const costMax = analysis.estimatedCost?.max;
  const norwoodInfo = analysis.norwoodStage ? `Norwood Stage: ${analysis.norwoodStage}` : '';

  const prompt = `You are a medical research assistant. Using Google Search, find the latest real-world data about "${label}" to VERIFY and CORRECT the following AI-generated clinical analysis.

PATIENT CONDITION:
${norwoodInfo}
Condition Severity: ${severity}
AI Summary: ${analysis.summaryText || 'N/A'}
${technique ? `AI Recommended Technique: ${technique}` : ''}
${costMin && costMax ? `AI Estimated Cost: $${costMin.toLocaleString()} - $${costMax.toLocaleString()}` : ''}
${analysis.graftCount ? `AI Graft Count: ${analysis.graftCount}` : ''}
${analysis.clinicalInsights?.survivalRate ? `AI Success Rate: ${analysis.clinicalInsights.survivalRate}` : ''}
${analysis.clinicalInsights?.recoveryTime ? `AI Recovery Time: ${analysis.clinicalInsights.recoveryTime}` : ''}
${analysis.clinicalInsights?.surgeryDuration ? `AI Surgery Duration: ${analysis.clinicalInsights.surgeryDuration}` : ''}
${analysis.clinicalInsights?.recommendedSessions ? `AI Sessions: ${analysis.clinicalInsights.recommendedSessions}` : ''}

YOUR TASK — do TWO things:

**PART 1: CORRECTED VALUES (JSON)**
Search the web for real clinical data and output a JSON block with web-verified values.
ONLY include values you found evidence for online. Use this exact format:
\`\`\`json
{
  "costMin": <number>,
  "costMax": <number>,
  "graftCount": <number or null>,
  "survivalRate": "<string>",
  "recoveryTime": "<string>",
  "surgeryDuration": "<string>",
  "technique": "<string>",
  "techniqueDescription": "<string with benefits>",
  "recommendedSessions": <number>,
  "graftsPerSession": <number or null>,
  "anesthesiaType": "<string>",
  "summaryText": "<1-2 sentence corrected clinical summary based on web data>"
}
\`\`\`

**PART 2: RESEARCH BRIEFING**
After the JSON block, provide a detailed medical briefing covering:
1. **Current average cost range** from real US clinic data (2024-2025)
2. **Latest success/survival rates** from ISHRS, ASPS, or peer-reviewed literature
3. **Recovery timeline** based on medical guidelines
4. **Technique comparison** — pros/cons vs alternatives
5. **Recent innovations** or best practices (2024-2025)
6. **Risk factors** and contraindications

Use bullet points. Cite statistics. Be professional and factual.`;

  try {
    // Google Search calls are more prone to RESOURCE_EXHAUSTED — use aggressive retry settings
    const response = await withRetry(() =>
      callGemini({
        model,
        contents: [{ parts: [{ text: prompt }] }],
        config: {
          tools: [{ googleSearch: {} }],
          thinkingConfig: { thinkingLevel: 'HIGH' },
        },
      }),
      { maxRetries: 8, baseDelay: 5000 }
    );

    const text = response.text || '';

    // Extract grounding sources
    const sources: { title: string; url: string }[] = [];
    const groundingMeta = response.candidates?.[0]?.groundingMetadata;
    if (groundingMeta?.groundingChunks) {
      for (const chunk of groundingMeta.groundingChunks) {
        if (chunk.web?.uri && chunk.web?.title) {
          sources.push({ title: chunk.web.title, url: chunk.web.uri });
        }
      }
    }

    // Extract corrected values from JSON block
    let correctedValues: any = undefined;
    const jsonMatch = text.match(/```json\s*([\s\S]*?)```/);
    if (jsonMatch) {
      try {
        const parsed = JSON.parse(jsonMatch[1]);
        correctedValues = {};
        if (parsed.summaryText) correctedValues.summaryText = parsed.summaryText;
        if (parsed.costMin && parsed.costMax) correctedValues.estimatedCost = { min: parsed.costMin, max: parsed.costMax };
        if (parsed.graftCount) correctedValues.graftCount = parsed.graftCount;
        if (parsed.survivalRate) correctedValues.survivalRate = parsed.survivalRate;
        if (parsed.recoveryTime) correctedValues.recoveryTime = parsed.recoveryTime;
        if (parsed.surgeryDuration) correctedValues.surgeryDuration = parsed.surgeryDuration;
        if (parsed.technique) correctedValues.technique = parsed.technique;
        if (parsed.techniqueDescription) correctedValues.techniqueDescription = parsed.techniqueDescription;
        if (parsed.recommendedSessions) correctedValues.recommendedSessions = parsed.recommendedSessions;
        if (parsed.graftsPerSession) correctedValues.graftsPerSession = parsed.graftsPerSession;
        if (parsed.anesthesiaType) correctedValues.anesthesiaType = parsed.anesthesiaType;
        console.log('[VitaCare] Google Search corrected values:', correctedValues);
      } catch (parseErr) {
        console.warn('[VitaCare] Could not parse corrected values JSON:', parseErr);
      }
    }

    // Remove the JSON block and extract only the PART 2 research briefing
    let summary = text.replace(/```json[\s\S]*?```\s*/g, '').trim();

    // Remove PART 1 header and any content before PART 2
    const part2Match = summary.match(/\*?\*?PART\s*2[:\s]*RESEARCH\s+BRIEFING\*?\*?\s*([\s\S]*)/i);
    if (part2Match) {
      summary = part2Match[1].trim();
    } else {
      // If no PART 2 marker, remove PART 1 header at minimum
      summary = summary.replace(/\*?\*?PART\s*1[:\s]*CORRECTED\s+VALUES.*?\n/gi, '');
    }

    // Strip all markdown formatting: **, ***, ##, etc.
    summary = summary
      .replace(/\*{2,3}(.*?)\*{2,3}/g, '$1')  // **bold** or ***bold***
      .replace(/^\*{3,}$/gm, '')                // standalone *** separators
      .replace(/^#{1,4}\s*/gm, '')               // ## headers
      .replace(/\n{3,}/g, '\n\n')                // collapse multiple blank lines
      .trim();

    return { summary, sources, correctedValues };
  } catch (err: any) {
    const msg = err?.message || String(err);
    const is429 = msg.includes('429') || msg.includes('RESOURCE_EXHAUSTED');
    console.error(`[VitaCare] Google Search enrichment failed after all retries:`, msg.substring(0, 500));
    if (is429) {
      console.warn('[VitaCare] ⚠️ Google Search exhausted all 9 retry attempts due to rate limiting. The data will load without web verification.');
    }
    return { summary: '', sources: [] };
  }
};

export const generateSimulation = async (
  imageData: string,
  procedure: ProcedureType,
  intensity: IntensityLevel,
  stage: string = 'Final Result',
  view: string = 'front'
): Promise<string> => {
  const model = 'gemini-3-pro-image-preview';

  let clinicalLogic = "";

  switch(procedure) {
    case 'rhinoplasty':
      clinicalLogic = `
        Rhinoplasty recovery follows a strict timeline:
        - Pre-Op Assessment (Before): Original nose, no change.
        - Cast & Splint (Day 1): Blue nasal splint taped on nose. Significant bruising under both eyes. Swollen upper lip.
        - Splint Removal (Week 1): Splint removed. Very swollen nose, upturned appearance. Bruising fading to yellow/green.
        - Early Healing (Month 1): Still swollen, especially the tip. Bridge straighter but tip looks bulbous. Bruising gone.
        - Bridge Refinement (Month 3): Bridge swelling resolving. Profile improving. Tip still thick and stiff.
        - Tip Definition (Month 6): Nasal tip starting to show definition. Bridge refined. Most swelling gone.
        - Subtle Changes (Month 9): Very close to final. Subtle refinement in tip continuing.
        - Final Contours (Month 12): Final result. Refined tip, straight dorsal line. 100% natural appearance.
        IMPORTANT: Each stage MUST show clear progression.
      `;
      break;
    case 'facelift':
      clinicalLogic = `
        YOU MUST VISIBLY LIFT AND TIGHTEN THIS PERSON'S FACE. This is a facelift simulation.

        THE CURRENT STAGE IS: "${stage}". Apply ONLY this stage's appearance:

        - "Before" → No change. Original face as-is.
        - "Compression Phase" → Head wrapped in white compression bandage. Significant swelling in cheeks, jawline, and neck.
        - "Suture Removal" → Bandage removed. Visible suture lines near ears. Purple/yellow bruising. Swelling present.
        - "Early Recovery" → Bruising fading. Lifted jawline emerging. Skin tight and shiny. Residual puffiness.
        - "Softening Phase" → Jawline clearly LIFTED and DEFINED. Neck smoother. Jowls reduced. Natural expression returning.
        - "Natural Setting" → Jowls GONE. Clean jaw-to-neck angle. Cheekbones more prominent. Nasolabial folds softer.
        - "Refined Contours" → Clearly rejuvenated. Neck contour smooth and tight. Youthful jawline. Dramatic improvement visible.
        - "Final Result" → DRAMATICALLY LIFTED jawline with NO jowls or sagging. Cheeks fuller and higher. Neck smooth and tight. Nasolabial folds significantly reduced. Skin looks firm and youthful. The person should look 10+ years younger.

        CRITICAL: The changes MUST be CLEARLY VISIBLE. The jawline must be visibly sharper, jowls must be gone, neck must be tighter, skin must look firmer. Do NOT return an identical image.
      `;
      break;
    case 'invisalign':
      clinicalLogic = `
        YOU MUST VISIBLY STRAIGHTEN THIS PERSON'S TEETH. This is an orthodontic alignment simulation.

        THE CURRENT STAGE IS: "${stage}". Apply ONLY this stage's appearance:

        - "Before" → No change. Original teeth as-is. Show the person smiling.
        - "Tray Fitting" → Person smiling with clear plastic aligners visible on teeth. Teeth still crooked.
        - "Month 2" → Smiling. Front teeth starting to shift. Minor crowding reducing.
        - "Month 4" → Smiling. Noticeable tooth movement. Front teeth straighter. Gaps closing.
        - "Month 8" → Smiling. Teeth significantly straighter. Good arch form developing.
        - "Month 12" → Smiling. Teeth nearly perfectly aligned. Clean bite.
        - "Refinement" → Smiling with retainer. Perfectly straight teeth.
        - "Final Result" → PERFECT HOLLYWOOD SMILE. Perfectly straight, white, beautifully aligned teeth. Confident broad smile. No aligners. Teeth look flawless.

        CRITICAL: The person MUST be shown SMILING with teeth visible. The teeth must be visibly straighter/more aligned than the original. Do NOT return a closed-mouth image.
      `;
      break;
    case 'blepharoplasty':
      clinicalLogic = `
        YOU MUST VISIBLY REJUVENATE THIS PERSON'S EYE AREA. This is an eyelid surgery simulation.

        THE CURRENT STAGE IS: "${stage}". Apply ONLY this stage's appearance:

        - "Before" → No change. Original eyes as-is with droopy/hooded lids and bags.
        - "Post-Op Day 1" → Eyes swollen, dark purple bruising around both eyes. Steri-strips on eyelids.
        - "Week 1" → Bruising turning yellow. Suture lines visible. Swollen but eyes more open.
        - "Week 2" → Sutures removed. Bruising fading. Swelling reducing. Eyes wider.
        - "Month 1" → Bruising gone. Eyes look wider and more awake. Mild residual swelling.
        - "Month 2" → Eyes bright and refreshed. Upper lid crease clean. Scars fading.
        - "Month 3" → Wide-open refreshed eyes. No hooding. Smooth under-eyes.
        - "Final Result" → DRAMATICALLY REFRESHED EYES. No drooping upper lids, no under-eye bags or puffiness. Wide-open, bright, youthful eye area. Clean eyelid creases. The person looks more awake and energized.

        CRITICAL: The changes to the EYE AREA must be CLEARLY VISIBLE. Upper lids must be less hooded, under-eye bags must be reduced/gone, eyes must appear wider and more open. Do NOT return identical eyes.
      `;
      break;
    case 'hair_restoration':
      clinicalLogic = `
        YOU MUST ADD HAIR TO THIS BALD HEAD. This is a hair transplant simulation.
        The patient is currently bald. You MUST draw/paint new hair onto the scalp to show the transplant result.

        THE CURRENT STAGE IS: "${stage}". Apply ONLY this stage's appearance:

        - "Norwood 6 Baldness" → No change. Keep bald.
        - "Scabs & Grafts" → Add thousands of tiny RED DOTS/SCABS across the top of the scalp. Visible redness. Scalp looks irritated. Still bald but covered in red micro-scabs.
        - "Shedding Phase" → Scabs gone. Scalp is pink/healed. A few tiny stubble hairs barely visible. Mostly bald.
        - "Early Regrowth" → Add SHORT THIN HAIRS (like 5 o'clock shadow) growing on top of head. Very sparse, ~20% coverage. Clearly visible new growth pattern.
        - "Noticeable Density" → Add VISIBLE HAIR covering ~40-50% of scalp. Short hair (1-2cm), thin but clearly growing. A defined hairline is forming.
        - "Maturing Hair" → Add THICK SHORT HAIR covering ~65-70% of scalp. Hair is ~3-4cm long. Clearly a head with growing hair, not bald.
        - "Near Full Result" → Add FULL HAIR ~85-90% density. Hair looks natural, ~5-8cm long. Styled. Dramatic change from original bald photo.
        - "Final Result" → FULL HEAD OF HAIR. 100% natural thick hair. Complete transformation from bald to full hair. The patient should look like they have a full natural head of hair.

        CRITICAL: The difference between stages MUST be DRAMATICALLY VISIBLE. Each stage must look clearly different from the previous one.
        DO NOT return the same bald image. You MUST physically add hair pixels to the scalp.
      `;
      break;
    case 'jaw_contour':
      clinicalLogic = `
        YOU MUST VISIBLY SCULPT AND DEFINE THIS PERSON'S JAWLINE AND CHIN. This is a jaw contouring simulation.

        THE CURRENT STAGE IS: "${stage}". Apply ONLY this stage's appearance:

        - "Before" → No change. Original jawline as-is.
        - "Post-Op" → Compression chin strap/garment worn. Significant swelling around jaw and chin.
        - "Early Healing" → Strap removed. Bruising on jaw/neck. Jaw structure starting to emerge.
        - "Week 3" → Bruising gone. Jawline angle becoming visible. Chin projection improving.
        - "Month 1" → Jaw definition clearly visible. Chin more projected. Face shape changing.
        - "Month 2" → Clean jawline from ear to chin. Defined mandibular angle. Minimal swelling.
        - "Month 3" → Sharp jaw contour. Strong chin. V-line or angular shape visible.
        - "Final Result" → DRAMATICALLY DEFINED JAWLINE. Sharp, sculpted jaw from ear to chin. Strong chin projection. V-shaped or angular face. Balanced facial proportions. The jawline and chin must look significantly more defined than the original.

        CRITICAL: The JAWLINE must be VISIBLY sharper and more defined. The chin must be more projected. Do NOT return the same soft/undefined jawline.
      `;
      break;
    case 'skin_tightening':
      clinicalLogic = `
        YOU MUST VISIBLY TIGHTEN AND REJUVENATE THIS PERSON'S SKIN. This is a skin tightening simulation.

        THE CURRENT STAGE IS: "${stage}". Apply ONLY this stage's appearance:

        - "Before" → No change. Original skin with laxity, fine lines, dull texture.
        - "Post-Treatment" → Skin slightly pink/red. Mild swelling. Looks like a sunburn.
        - "Week 1" → Redness fading. Skin peeling. Texture rough as old skin sheds.
        - "Month 1" → Skin smoother. Pores tighter. Fine lines softening. Complexion brighter.
        - "Month 2" → Noticeable tightening. Fewer fine lines. Improved texture and tone.
        - "Month 3" → Firmer skin. Jawline tighter. Reduced wrinkles. Glowing complexion.
        - "Month 4" → Firm, lifted skin. Minimal fine lines. Even skin tone.
        - "Final Result" → DRAMATICALLY TIGHTER, FIRMER, RADIANT SKIN. Wrinkles and fine lines significantly reduced. Pores minimized. Skin glows with health. Jawline tighter. The person looks refreshed and years younger.

        CRITICAL: The SKIN TEXTURE must be VISIBLY smoother and tighter. Wrinkles must be reduced, skin must glow. Do NOT return the same dull/aged skin.
      `;
      break;
    case 'acne_scar_treatment':
      clinicalLogic = `
        YOU MUST VISIBLY SMOOTH THIS PERSON'S SKIN TEXTURE. This is an acne scar treatment simulation.

        THE CURRENT STAGE IS: "${stage}". Apply ONLY this stage's appearance:

        - "Before" → No change. Original skin with visible acne scars and uneven texture.
        - "Post-Treatment" → Face red/inflamed. Grid pattern or pinpoint marks visible. Looks raw.
        - "Week 1" → Redness calming. Skin peeling and flaking. Scabs forming. Rough texture.
        - "Week 3" → Peeling complete. New pink skin. Scars softening at edges.
        - "Month 1" → Texture improving. Shallow scars filling in. Skin tone evening out.
        - "Month 2" → Significant texture improvement. Most shallow scars smoothed. Pigmentation fading.
        - "Month 3" → Smooth texture. Deep scars dramatically reduced. Even tone. Healthy glow.
        - "Final Result" → DRAMATICALLY SMOOTHER SKIN. Acne scars greatly reduced or invisible. Even, healthy complexion. Smooth texture. Clear, glowing skin. The person's skin looks transformed.

        CRITICAL: The SKIN TEXTURE must be VISIBLY smoother. Acne scars must be dramatically reduced. Skin tone must be more even. Do NOT return the same scarred/uneven skin.
      `;
      break;
    default:
      clinicalLogic = `Apply realistic, CLEARLY VISIBLE clinical ${(procedure as string).replace('_', ' ')} improvements for stage "${stage}". The changes must be dramatic enough to see at a glance when comparing before and after images side by side. Do NOT return an identical-looking image.`;
  }

  const prompt = `You are a clinical medical imaging specialist. Your task is to EDIT this patient's photo IN-PLACE to simulate a ${procedure} result.

  INTENSITY: ${intensity}.
  CURRENT STAGE: "${stage}".
  VIEW: ${view}.

  ${clinicalLogic}

  === IDENTITY PRESERVATION RULES ===

  You are EDITING the input photo, NOT generating a new person. The output MUST be the SAME PERSON as the input.

  1. FACE IDENTITY — NON-NEGOTIABLE:
     - The output must be IMMEDIATELY recognizable as the EXACT same person.
     - Preserve EXACTLY: eye color, eye spacing, eyebrow shape and thickness.
     - Preserve EXACTLY: ear shape, ear size, ear position.
     - Preserve EXACTLY: lip shape, lip thickness, mouth width (unless invisalign procedure).
     - Preserve EXACTLY: nose shape, nose size, nostril shape (unless rhinoplasty procedure).
     - Preserve EXACTLY: shoulder width, clothing.
     - Do NOT change weight, skin color, ethnicity.
     - If the person has facial hair, keep it. If they don't, don't add any.
     - EXCEPTION: You MUST change the specific body area targeted by the procedure. For facelift: jawline/neck/cheek MUST change. For blepharoplasty: eyelids MUST change. For jaw_contour: jawline/chin MUST change. For skin_tightening/acne_scar_treatment: skin texture MUST change. For invisalign: teeth MUST change.

  2. PIXEL-PERFECT SPATIAL ALIGNMENT — CRITICAL FOR BEFORE/AFTER SLIDER:
     - The output image MUST have the EXACT SAME DIMENSIONS, SCALE, and ASPECT RATIO as the input image.
     - The face MUST remain at the EXACT same position, size, and angle within the frame.
     - Eyes, nose, chin, ears, and shoulders must be at the SAME pixel coordinates as the input.
     - Same zoom level, same crop, same framing, same background, same margins.
     - Same lighting direction, same color temperature, same exposure.
     - Do NOT zoom in, zoom out, recrop, resize, or reframe the image in any way.
     - The output must overlay perfectly on top of the input — like a Photoshop layer edit on the SAME photo.

  3. OUTPUT FORMAT — DIMENSION MATCHING IS MANDATORY:
     - Output a SINGLE portrait image. No grids, collages, side-by-side, or multiple images.
     - The output MUST preserve the EXACT same resolution, dimensions, and aspect ratio as the input photo.
     - If the input is a tall portrait photo, the output must be the same tall portrait photo.
     - If the input is a wide landscape photo, the output must be the same wide landscape photo.
     - DO NOT change the image dimensions or aspect ratio under any circumstances.

  4. PROCEDURE CHANGES — THIS IS THE MOST IMPORTANT RULE:
     - You MUST apply clearly visible, dramatic changes to the targeted area for stage "${stage}".
     - The before and after images will be shown side-by-side — the difference MUST be immediately obvious.
     - If a user cannot see ANY difference at a glance, you have FAILED the task.
     - Do NOT be subtle. Make the changes realistic but CLEARLY VISIBLE.
     - The changes must be dramatic enough to notice even at thumbnail size.
  `;

  // Detect input image aspect ratio to match output
  const getImageAspectRatio = (dataUrl: string): Promise<string> => {
    return new Promise((resolve) => {
      const img = new window.Image();
      img.onload = () => {
        const ratio = img.width / img.height;
        // Map to closest Gemini-supported aspect ratio
        if (ratio > 1.6) resolve("16:9");
        else if (ratio > 1.1) resolve("4:3");
        else if (ratio > 0.85) resolve("1:1");
        else if (ratio > 0.6) resolve("3:4");
        else resolve("9:16");
      };
      img.onerror = () => resolve("3:4"); // fallback
      img.src = dataUrl;
    });
  };

  // Ensure we have a base64 data URL (fetch from Supabase Storage if needed)
  const dataUrl = await ensureBase64DataUrl(imageData);
  const detectedRatio = await getImageAspectRatio(dataUrl);

  // Extract raw base64 from data URL
  const rawBase64 = dataUrl.includes(',') ? dataUrl.split(',')[1] : dataUrl;
  if (!rawBase64) {
    console.error('[VitaCare] generateSimulation: empty image data after base64 extraction');
    throw new Error('Image data is empty — cannot generate simulation.');
  }

  console.log(`%c[VitaCare] 🎯 GENERATING FINAL RESULT — ${view.toUpperCase()} VIEW — ${procedure.replace('_', ' ').toUpperCase()} — Stage: "${stage}"`, 'color: #0066ff; font-size: 16px; font-weight: bold;');

  const response = await withRetry(() =>
    callGemini({
      model,
      contents: {
        parts: [
          { inlineData: { data: rawBase64, mimeType: 'image/jpeg' } },
          { text: prompt }
        ]
      },
      config: {
        temperature: 0.2,
        imageConfig: { imageSize: "1K", aspectRatio: detectedRatio }
      }
    }),
    { maxRetries: 8, baseDelay: 5000 }
  );

  if (response.candidates && response.candidates[0].content.parts) {
    for (const part of response.candidates[0].content.parts) {
      if (part.inlineData) {
        console.log(`%c[VitaCare] ✅ FINAL RESULT READY — ${view.toUpperCase()} VIEW`, 'color: #00cc44; font-size: 14px; font-weight: bold;');
        return `data:image/png;base64,${part.inlineData.data}`;
      }
    }
  }

  throw new Error("Simulation image generation failed.");
};

/**
 * Split a grid image into individual cell images using canvas.
 * Returns an array of base64 data URLs, one per cell (row-major order) at natural cell size.
 */
function splitGridImage(gridDataUrl: string, cols: number, rows: number): Promise<string[]> {
  return new Promise((resolve, reject) => {
    const img = new window.Image();
    img.onload = () => {
      const cellW = Math.floor(img.width / cols);
      const cellH = Math.floor(img.height / rows);
      const cells: string[] = [];

      for (let row = 0; row < rows; row++) {
        for (let col = 0; col < cols; col++) {
          const canvas = document.createElement('canvas');
          canvas.width = cellW;
          canvas.height = cellH;
          const ctx = canvas.getContext('2d')!;
          ctx.drawImage(img, col * cellW, row * cellH, cellW, cellH, 0, 0, cellW, cellH);
          cells.push(canvas.toDataURL('image/png'));
        }
      }
      resolve(cells);
    };
    img.onerror = () => reject(new Error('Failed to load grid image for splitting'));
    img.src = gridDataUrl;
  });
}

/**
 * Generate ALL simulation stages in a single API call as a 4x2 grid.
 * This ensures identity consistency across all stages and reduces API costs (1 call instead of 7).
 * Returns an array of 7 base64 data URLs (stages 1-7, excluding the "Before" stage).
 */
export const generateSimulationGrid = async (
  imageData: string,
  procedure: ProcedureType,
  intensity: IntensityLevel,
  stages: { legend: string; timeframe: string }[],
  view: string = 'front'
): Promise<string[]> => {
  const model = 'gemini-3-pro-image-preview';

  // Procedure-specific clinical logic for ALL stages at once
  let clinicalProgression = '';
  switch (procedure) {
    case 'hair_restoration':
      clinicalProgression = `
Hair transplant recovery progression — each cell must show CLEAR visual differences:
- Cell 1 (Before): The ORIGINAL patient photo with NO changes. Bald head as-is.
- Cell 2 (Scabs & Grafts): Add thousands of tiny RED DOTS/SCABS across the scalp. Visible redness and irritation. Still bald but covered in red micro-scabs.
- Cell 3 (Shedding Phase): Scabs healed, scalp is pink. A few tiny stubble hairs barely visible. Mostly bald.
- Cell 4 (Early Regrowth): SHORT THIN HAIRS like 5 o'clock shadow growing on top. Very sparse, ~20% coverage.
- Cell 5 (Noticeable Density): VISIBLE HAIR covering ~40-50% of scalp. Short hair (1-2cm), thin but clearly growing. Hairline forming.
- Cell 6 (Maturing Hair): THICK SHORT HAIR covering ~65-70% of scalp. Hair ~3-4cm long. Clearly growing hair, not bald.
- Cell 7 (Near Full Result): FULL HAIR ~85-90% density. Natural-looking, ~5-8cm. Styled. Dramatic change from bald.
- Cell 8 (Final Result): FULL HEAD OF HAIR. 100% natural thick hair. Complete transformation. The patient looks like they always had a full head of hair.`;
      break;
    case 'rhinoplasty':
      clinicalProgression = `
Rhinoplasty recovery progression — each cell must show CLEAR visual differences:
- Cell 1 (Before): The ORIGINAL patient photo with NO changes.
- Cell 2 (Cast & Splint): Blue nasal splint taped on nose. Significant bruising under both eyes. Swollen upper lip.
- Cell 3 (Splint Removal): Splint removed. Very swollen nose, upturned appearance. Bruising fading to yellow/green.
- Cell 4 (Early Healing): Still swollen, especially the tip. Bridge straighter but tip looks bulbous. Bruising gone.
- Cell 5 (Bridge Refinement): Bridge swelling resolving. Profile improving. Tip still thick and stiff.
- Cell 6 (Tip Definition): Nasal tip starting to show definition. Bridge refined. Most swelling gone.
- Cell 7 (Subtle Changes): Very close to final. Subtle refinement in tip continuing.
- Cell 8 (Final Contours): Final result. Refined tip, straight dorsal line. 100% natural appearance.`;
      break;
    case 'facelift':
      clinicalProgression = `
Facelift recovery progression — each cell must show CLEAR visual differences:
- Cell 1 (Before): The ORIGINAL patient photo with NO changes.
- Cell 2 (Compression Phase): Head wrapped in white compression bandage. Significant swelling in cheeks, jawline, and neck. Face looks puffy and round.
- Cell 3 (Suture Removal): Bandage removed. Visible thin suture lines near ears. Purple/yellow bruising on cheeks. Swelling still present but reduced.
- Cell 4 (Early Recovery): Bruising fading. Lifted jawline starting to show. Skin still tight/shiny. Some residual puffiness around ears.
- Cell 5 (Softening Phase): Skin texture normalizing. Jawline clearly lifted and defined. Neck smoother. Natural expression returning.
- Cell 6 (Natural Setting): Looking natural. Jowls gone. Clean jaw-to-neck angle. Cheekbones more defined. Skin settled.
- Cell 7 (Refined Contours): Rejuvenated appearance. Nasolabial folds softened. Youthful neck contour. Subtle but clear improvement.
- Cell 8 (Final Result): Final result. Sharp defined jawline, no jowls or sagging. Restored cheek volume. Smooth neck. Looks 10 years younger but completely natural.`;
      break;
    case 'blepharoplasty':
      clinicalProgression = `
Blepharoplasty (eyelid surgery) recovery progression — each cell must show CLEAR visual differences:
- Cell 1 (Before): The ORIGINAL patient photo with NO changes. Droopy/hooded upper eyelids, puffy under-eye bags.
- Cell 2 (Post-Op Day 1): Eyes swollen shut or nearly shut. Dark purple bruising around both eyes. Thin steri-strips on eyelids. Very puffy.
- Cell 3 (Week 1): Eyes can open. Significant bruising turning purple/yellow. Suture lines visible on eyelid creases. Still quite swollen.
- Cell 4 (Week 2): Sutures removed. Bruising fading to yellow/green. Swelling reducing. Eyes more open than before surgery.
- Cell 5 (Month 1): Bruising gone. Mild residual swelling. Eyes look wider and more awake. Incision lines still pink.
- Cell 6 (Month 2): Swelling almost gone. Eyes bright and refreshed. Upper lid crease visible and clean. Scars fading.
- Cell 7 (Month 3): Near-final result. Wide-open refreshed eyes. No hooding. Smooth under-eyes. Scars barely visible.
- Cell 8 (Final Result): Final result. Bright, youthful, wide-open eyes. No drooping, no bags. Clean eyelid creases. Natural and refreshed appearance.`;
      break;
    case 'jaw_contour':
      clinicalProgression = `
Jaw/Chin contouring recovery progression — each cell must show CLEAR visual differences:
- Cell 1 (Before): The ORIGINAL patient photo with NO changes. Undefined or weak jawline/chin.
- Cell 2 (Post-Op): Compression chin strap/garment worn. Significant swelling around jaw and chin. Face looks wider than normal.
- Cell 3 (Early Healing): Strap removed. Bruising on jaw/neck area. Swollen but jaw structure starting to emerge. Chin still puffy.
- Cell 4 (Week 3): Bruising gone. Swelling reducing. Jawline angle becoming visible. Chin projection improving.
- Cell 5 (Month 1): Jaw definition clearly visible. Chin more projected. Some residual swelling along jawline. Face shape changing.
- Cell 6 (Month 2): Clean jawline from ear to chin. Defined mandibular angle. Chin proportional. Minimal swelling remains.
- Cell 7 (Month 3): Sharp jaw contour. Strong chin projection. V-line or angular jaw shape visible. Nearly final.
- Cell 8 (Final Result): Final result. Perfectly defined jawline, strong chin, balanced facial proportions. Dramatic improvement in facial structure.`;
      break;
    case 'skin_tightening':
      clinicalProgression = `
Skin tightening treatment progression — each cell must show CLEAR visual differences:
- Cell 1 (Before): The ORIGINAL patient photo with NO changes. Visible skin laxity, fine lines, dull texture.
- Cell 2 (Post-Treatment): Skin slightly red/pink. Mild swelling. Looks like a sunburn. Skin feels tight.
- Cell 3 (Week 1): Redness fading. Skin peeling slightly. Texture rough as old skin sheds. Tightening effect beginning.
- Cell 4 (Month 1): Skin smoother. Pores tighter. Mild improvement in firmness. Complexion brighter. Fine lines softening.
- Cell 5 (Month 2): Noticeable skin tightening. Fewer fine lines. Improved skin texture and tone. Collagen building visible.
- Cell 6 (Month 3): Firmer skin. Jawline tighter. Reduced wrinkles. Glowing complexion. Smoother forehead.
- Cell 7 (Month 4): Near-final results. Firm, lifted skin. Minimal fine lines. Even skin tone. Youthful glow.
- Cell 8 (Final Result): Final result. Tight, firm, radiant skin. Wrinkles dramatically reduced. Lifted appearance. Looks refreshed and years younger.`;
      break;
    case 'acne_scar_treatment':
      clinicalProgression = `
Acne scar treatment progression — each cell must show CLEAR visual differences:
- Cell 1 (Before): The ORIGINAL patient photo with NO changes. Visible acne scars — ice pick, boxcar, or rolling scars. Uneven texture, possible hyperpigmentation.
- Cell 2 (Post-Treatment): Face very red/inflamed. Grid pattern or pinpoint bleeding marks visible. Looks raw. Significant redness.
- Cell 3 (Week 1): Redness calming. Skin peeling and flaking. Scabs forming over treated areas. Texture very rough.
- Cell 4 (Week 3): Peeling complete. New pink skin visible. Scars still present but edges softening. Skin healing.
- Cell 5 (Month 1): Texture improving. Shallow scars filling in. Skin tone evening out. Deep scars still visible but softer.
- Cell 6 (Month 2): Significant improvement in skin texture. Most shallow scars smoothed. Pigmentation fading. Skin looks healthier.
- Cell 7 (Month 3): Near-final result. Smooth skin texture. Deep scars dramatically reduced. Even skin tone. Healthy glow.
- Cell 8 (Final Result): Final result. Smooth, even-textured skin. Scars dramatically reduced or invisible. Clear, healthy complexion. Confident appearance.`;
      break;
    case 'invisalign':
      clinicalProgression = `
Teeth alignment (Invisalign) progression — each cell must show CLEAR visual differences in the SMILE:
- Cell 1 (Before): The ORIGINAL patient photo SMILING with NO changes. Crooked, crowded, or gapped teeth visible.
- Cell 2 (Tray Fitting): Patient smiling with clear aligners visible on teeth. Slight sheen of plastic trays. Teeth still crooked but trays visible.
- Cell 3 (Month 2): Smiling. Front teeth starting to shift. Slight gaps appearing as teeth move. Minor crowding reducing. Aligners on.
- Cell 4 (Month 4): Smiling. Noticeable movement. Front teeth straighter. Gaps closing. Bite improving. Aligners on.
- Cell 5 (Month 8): Smiling. Teeth significantly straighter. Arch form improving. Almost aligned. Minor adjustments needed.
- Cell 6 (Month 12): Smiling. Teeth nearly straight. Good arch form. Bite aligned. Final refinement trays.
- Cell 7 (Month 16): Smiling with retainer. Perfectly straight teeth. Beautiful arch. Clean bite alignment.
- Cell 8 (Final Result): Final result. PERFECT SMILE. Straight, white, beautifully aligned teeth. Confident broad smile. No aligners — just perfect teeth.`;
      break;
    default:
      clinicalProgression = `
${(procedure as string).replace('_', ' ')} recovery progression — each cell must show CLEAR visual differences:
- Cell 1 (Before): The ORIGINAL patient photo with NO changes.
${stages.slice(1).map((s, i) => `- Cell ${i + 2} (${s.legend}): Apply realistic ${s.legend.toLowerCase()} changes for ${s.timeframe}. Show clear visual progression.`).join('\n')}`;
  }

  const prompt = `You are a clinical medical imaging specialist. Generate a 4×2 GRID IMAGE (4 columns, 2 rows) showing this patient's complete ${procedure.replace('_', ' ')} recovery timeline.

The grid contains 8 cells, read left-to-right, top-to-bottom:
Row 1: Cell 1 | Cell 2 | Cell 3 | Cell 4
Row 2: Cell 5 | Cell 6 | Cell 7 | Cell 8

${clinicalProgression}

=== CRITICAL RULES ===

1. OUTPUT: Generate a SINGLE image containing a 4×2 GRID (4 columns, 2 rows = 8 cells total). Each cell is a CLOSE-UP FACE portrait of the SAME person at a different recovery stage. All cells must be the same size.

2. CLOSE-UP FRAMING — CRITICAL:
   - Each cell must show the face from forehead to chin, filling 80-90% of the cell area.
   - Match the EXACT same zoom level and framing as the reference photo.
   - Do NOT zoom out. Do NOT show the full body or torso. ONLY the face and a small amount of neck/shoulders.
   - The face must be LARGE within each cell — not a tiny face in a large background.

3. IDENTITY — THE MOST IMPORTANT RULE:
   - EVERY cell must show the EXACT SAME PERSON as in the reference photo.
   - Preserve: face shape, eye shape, eye color, eye spacing, eyebrows, ears, skin tone, moles, freckles.
   - Do NOT change age, weight, skin color, ethnicity, or any facial proportions between cells.
   - The person must be immediately recognizable as the same individual across ALL 8 cells.
   - EXCEPTION: You MUST change the body area targeted by the procedure (e.g., jawline for facelift, nose for rhinoplasty, eyes for blepharoplasty, scalp/hair for hair restoration).

4. CONSISTENCY:
   - Same lighting, background, camera angle, zoom level, and framing in every cell.
   - Same clothing/shoulders visible.

5. CLEAR PROGRESSION:
   - Each cell must look VISIBLY different from its neighbors.
   - The progression from Cell 1 to Cell 8 must tell a clear visual story of recovery.
   - INTENSITY: ${intensity}.

6. VIEW: ${view === 'back' ? 'Show the back/donor area of the head.' : 'Frontal portrait view, same angle as reference photo.'}`;

  // Ensure we have base64 data
  const dataUrl = await ensureBase64DataUrl(imageData);
  const rawBase64 = dataUrl.includes(',') ? dataUrl.split(',')[1] : dataUrl;
  if (!rawBase64) throw new Error('Image data is empty — cannot generate simulation grid.');

  console.log(`%c[VitaCare] 📸 GENERATING TIMELINE GRID — ${view.toUpperCase()} VIEW — ${procedure.replace('_', ' ').toUpperCase()}`, 'color: #ff6600; font-size: 16px; font-weight: bold;');

  const response = await withRetry(() =>
    callGemini({
      model,
      contents: {
        parts: [
          { inlineData: { data: rawBase64, mimeType: 'image/jpeg' } },
          { text: prompt }
        ]
      },
      config: {
        temperature: 1.0,
        imageConfig: { imageSize: "2K", aspectRatio: "16:9", personGeneration: "ALLOW_ALL" }
      }
    }),
    { maxRetries: 8, baseDelay: 5000 }
  );

  // Extract the grid image
  let gridBase64: string | null = null;
  if (response.candidates && response.candidates[0]?.content?.parts) {
    for (const part of response.candidates[0].content.parts) {
      if (part.inlineData) {
        gridBase64 = part.inlineData.data;
        break;
      }
    }
  }

  if (!gridBase64) throw new Error('Simulation grid generation failed — no image returned.');

  const gridDataUrl = `data:image/png;base64,${gridBase64}`;
  console.log(`%c[VitaCare] ✅ TIMELINE GRID RECEIVED — ${view.toUpperCase()} — splitting into 8 cells...`, 'color: #00cc44; font-size: 14px; font-weight: bold;');

  // Split the 4×2 grid into 8 individual images
  const cells = await splitGridImage(gridDataUrl, 4, 2);

  if (cells.length < 8) {
    console.warn(`[VitaCare] Expected 8 cells but got ${cells.length}. Padding with last cell.`);
    while (cells.length < 8) cells.push(cells[cells.length - 1]);
  }

  // Return cells 1-7 (skip cell 0 which is "Before" — we use the original photo for that)
  const stageImages = cells.slice(1, 8);
  console.log(`%c[VitaCare] ✅ TIMELINE SPLIT COMPLETE — ${view.toUpperCase()} — ${stageImages.length} stage images`, 'color: #00cc44; font-size: 14px; font-weight: bold;');
  return stageImages;
};

export const generateClinicalNarration = async (
  patient: PatientData,
  analysis: ClinicalAnalysis,
  procedureLabel: string
): Promise<string> => {
  const model = "gemini-2.5-flash-preview-tts";

  const patientName = patient.firstName || 'there';
  const hasInsights = analysis.clinicalInsights;
  const technique = hasInsights?.technique || '';
  const recoveryTime = hasInsights?.recoveryTime || '';
  const survivalRate = hasInsights?.survivalRate || '';
  const costRange = analysis.estimatedCost
    ? `$${analysis.estimatedCost.min?.toLocaleString()} to $${analysis.estimatedCost.max?.toLocaleString()}`
    : '';

  const textPrompt = `
You are Vita — a warm, caring, and knowledgeable clinical recovery companion. You speak like a trusted friend who happens to be a medical expert. You NEVER say "the AI", "as an AI", or refer to yourself in the third person. You ARE Vita — first person, always.

Your personality:
- Warm and empathetic, like a reassuring nurse who genuinely cares
- Confident but never cold or clinical-sounding
- Use conversational language, contractions, and natural pauses
- Gently encouraging — you make patients feel safe and understood
- You occasionally use phrases like "I'm here for you", "don't worry", "that's completely normal"

Now speak directly to the patient. This is a spoken conversation, NOT a written report. Keep it natural, flowing, and under 45 seconds when read aloud.

Patient's name: ${patientName}
Procedure: ${procedureLabel}
Clinical summary: ${analysis.summaryText || 'General consultation'}
${technique ? `Recommended technique: ${technique}` : ''}
${recoveryTime ? `Expected recovery: ${recoveryTime}` : ''}
${survivalRate ? `Success rate: ${survivalRate}` : ''}
${costRange ? `Cost estimate: ${costRange}` : ''}
${analysis.norwoodStage ? `Classification: ${analysis.norwoodStage}` : ''}
${analysis.graftCount ? `Grafts needed: ${analysis.graftCount}` : ''}

Instructions:
1. Greet ${patientName} warmly by name
2. Briefly explain what the analysis found — in simple, human terms (no medical jargon overload)
3. Mention the recommended approach and why it's a good fit for them
4. Reassure them about the recovery — mention the timeline naturally
5. End with something encouraging and personal — let them know Vita is always here to help

Do NOT use bullet points, headers, or structured formatting. This must sound like a real person talking naturally.
  `;

  const response = await withRetry(() =>
    callGemini({
      model,
      contents: [{ parts: [{ text: textPrompt }] }],
      config: {
        responseModalities: ["AUDIO"],
        speechConfig: { voiceConfig: { prebuiltVoiceConfig: { voiceName: 'Kore' } } },
      },
    }),
    { maxRetries: 8, baseDelay: 5000 }
  );

  const audioData = response.candidates?.[0]?.content?.parts?.[0]?.inlineData?.data;
  if (!audioData) throw new Error("No audio content generated.");
  return audioData;
};
