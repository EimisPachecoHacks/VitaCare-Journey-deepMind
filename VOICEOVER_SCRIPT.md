# VitaCare Journey — Voiceover Script (~1 minute)

---

Imagine seeing your future self — before you ever step into a surgeon's office.

VitaCare Journey is an AI-powered medical simulation platform that transforms how patients experience cosmetic procedures. Upload a single photo, and within seconds, our platform delivers a full clinical analysis, an eight-stage visual simulation of your transformation, an animated portrait that brings your future result to life, and a real-time voice companion that answers your questions — all personalized to you.

Under the hood, we orchestrate five Google Gemini models working in harmony. Gemini 3 Pro generates photorealistic, identity-preserving transformation images. Gemini 3 Flash powers clinical photo analysis with structured diagnostics. Gemini 2.5 Flash delivers text-to-speech narration and real-time voice consultations. And Veo 3.1 creates animated video journeys where your AI avatar speaks directly to you.

But clinical simulations need to live beyond a screen. That's where Foxit comes in. With Foxit's Document Generation API, we designed professional Word templates with placeholder tokens for every clinical data point — patient demographics, surgical techniques, cost estimates, recovery phases. When a surgeon clicks "Export PDF," our backend sends the AI-generated data to Foxit, which merges it into a beautifully formatted clinical report in a single API call. We then run that PDF through Foxit's PDF Services API for compression, reducing file size for easy sharing. If compression ever fails, we gracefully fall back to the uncompressed report — the patient always gets their document. Foxit lets us separate design from data, so clinicians can update report layouts in Word without touching a single line of code.

VitaCare Journey — because every patient deserves to see their future before they decide.
