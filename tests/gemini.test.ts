import { describe, it, expect, vi, beforeEach } from 'vitest';

// Mock fetch globally
const mockFetch = vi.fn();
vi.stubGlobal('fetch', mockFetch);

// Dynamic import to pick up mocks
let gemini: typeof import('../services/gemini');

beforeEach(async () => {
  vi.resetModules();
  mockFetch.mockReset();
  gemini = await import('../services/gemini');
});

describe('analyzePatientPhoto', () => {
  it('calls the backend with gemini-3-pro-preview model', async () => {
    const mockResponse = {
      text: JSON.stringify({
        detectedLandmarks: [{ x: 0.5, y: 0.3, label: 'nose tip' }],
        confidenceScore: 0.92,
        attributes: { ageRange: '30-40', skinTone: 'medium', conditionSeverity: 'moderate' },
        summaryText: 'Patient shows moderate nasal deviation.',
      }),
      candidates: [{ content: { parts: [{ text: '{}' }] } }],
    };

    mockFetch.mockResolvedValueOnce({
      ok: true,
      json: () => Promise.resolve(mockResponse),
    });

    const result = await gemini.analyzePatientPhoto(
      ['data:image/jpeg;base64,/9j/4AAQ'],
      'rhinoplasty'
    );

    expect(mockFetch).toHaveBeenCalledTimes(1);
    const [url, options] = mockFetch.mock.calls[0];
    expect(url).toContain('/api/gemini/generate');

    const body = JSON.parse(options.body);
    expect(body.model).toBe('gemini-3-pro-preview');
    expect(body.config.responseMimeType).toBe('application/json');
    expect(result.detectedLandmarks).toHaveLength(1);
    expect(result.confidenceScore).toBe(0.92);
  });

  it('includes procedure-specific context in prompt', async () => {
    const mockResponse = {
      text: JSON.stringify({ detectedLandmarks: [], confidenceScore: 0.8, attributes: {} }),
      candidates: [],
    };
    mockFetch.mockResolvedValueOnce({ ok: true, json: () => Promise.resolve(mockResponse) });

    await gemini.analyzePatientPhoto(['data:image/jpeg;base64,abc'], 'hair_restoration');

    const body = JSON.parse(mockFetch.mock.calls[0][1].body);
    const textPart = body.contents[0].parts.find((p: any) => p.text);
    expect(textPart.text).toContain('Norwood Scale');
    expect(textPart.text).toContain('donor hair density');
  });

  it('strips data URL prefix from image data', async () => {
    const mockResponse = {
      text: JSON.stringify({ detectedLandmarks: [], confidenceScore: 0.5, attributes: {} }),
      candidates: [],
    };
    mockFetch.mockResolvedValueOnce({ ok: true, json: () => Promise.resolve(mockResponse) });

    await gemini.analyzePatientPhoto(['data:image/jpeg;base64,ABCDEF123'], 'rhinoplasty');

    const body = JSON.parse(mockFetch.mock.calls[0][1].body);
    const imagePart = body.contents[0].parts.find((p: any) => p.inlineData);
    expect(imagePart.inlineData.data).toBe('ABCDEF123');
    expect(imagePart.inlineData.mimeType).toBe('image/jpeg');
  });
});

describe('enrichWithGoogleSearch', () => {
  it('calls with googleSearch tool enabled', async () => {
    const mockResponse = {
      text: 'Rhinoplasty costs $5000-$15000...',
      candidates: [{
        content: { parts: [{ text: 'test' }] },
        groundingMetadata: {
          groundingChunks: [
            { web: { uri: 'https://example.com', title: 'Source 1' } },
          ],
        },
      }],
    };
    mockFetch.mockResolvedValueOnce({ ok: true, json: () => Promise.resolve(mockResponse) });

    const analysis = {
      detectedLandmarks: [],
      confidenceScore: 0.9,
      attributes: { ageRange: '30-40', skinTone: 'light', conditionSeverity: 'moderate' },
      summaryText: 'Test analysis',
    };

    const result = await gemini.enrichWithGoogleSearch(analysis, 'rhinoplasty');

    const body = JSON.parse(mockFetch.mock.calls[0][1].body);
    expect(body.model).toBe('gemini-3-pro-preview');
    expect(body.config.tools).toBeDefined();
    expect(body.config.tools[0].googleSearch).toBeDefined();
    expect(result.summary).toContain('Rhinoplasty');
    expect(result.sources).toHaveLength(1);
    expect(result.sources[0].url).toBe('https://example.com');
  });

  it('returns empty result on failure', async () => {
    // withRetry will retry 2 times for network errors — provide 3 rejections
    mockFetch.mockRejectedValue(new Error('Network error'));

    const analysis = {
      detectedLandmarks: [],
      confidenceScore: 0.9,
      attributes: { ageRange: '30-40', skinTone: 'light', conditionSeverity: 'moderate' },
    };

    const result = await gemini.enrichWithGoogleSearch(analysis, 'rhinoplasty');
    expect(result.summary).toBe('');
    expect(result.sources).toEqual([]);
  });
});

describe('generateSimulation', () => {
  it('calls with gemini-3-pro-image-preview model', async () => {
    // Mock window.Image as a proper constructor
    class MockImage {
      onload: (() => void) | null = null;
      onerror: (() => void) | null = null;
      width = 400;
      height = 600;
      set src(_: string) {
        setTimeout(() => this.onload?.(), 0);
      }
    }
    vi.stubGlobal('Image', MockImage);
    (globalThis as any).window = { ...globalThis.window, Image: MockImage };

    const mockResponse = {
      text: null,
      candidates: [{
        content: {
          parts: [{ inlineData: { data: 'base64imagedata', mimeType: 'image/png' } }],
        },
      }],
    };
    mockFetch.mockResolvedValueOnce({ ok: true, json: () => Promise.resolve(mockResponse) });

    const result = await gemini.generateSimulation(
      'data:image/jpeg;base64,testdata',
      'rhinoplasty',
      'balanced',
      'Month 3',
      'front'
    );

    expect(result).toBe('data:image/png;base64,base64imagedata');
    const body = JSON.parse(mockFetch.mock.calls[0][1].body);
    expect(body.model).toBe('gemini-3-pro-image-preview');
  });

  it('throws when no image data in response', async () => {
    class MockImage {
      onload: (() => void) | null = null;
      onerror: (() => void) | null = null;
      width = 400;
      height = 600;
      set src(_: string) {
        setTimeout(() => this.onload?.(), 0);
      }
    }
    vi.stubGlobal('Image', MockImage);
    (globalThis as any).window = { ...globalThis.window, Image: MockImage };

    mockFetch.mockResolvedValueOnce({
      ok: true,
      json: () => Promise.resolve({ text: 'no image', candidates: [{ content: { parts: [{ text: 'oops' }] } }] }),
    });

    await expect(
      gemini.generateSimulation('data:image/jpeg;base64,test', 'rhinoplasty', 'balanced')
    ).rejects.toThrow('Simulation image generation failed');
  });
});

describe('generateClinicalNarration', () => {
  it('calls the TTS model and returns audio data', async () => {
    const mockResponse = {
      text: null,
      candidates: [{
        content: {
          parts: [{ inlineData: { data: 'audiobase64data', mimeType: 'audio/wav' } }],
        },
      }],
    };
    mockFetch.mockResolvedValueOnce({ ok: true, json: () => Promise.resolve(mockResponse) });

    const patient = { id: 'P001', firstName: 'John', images: [] };
    const analysis = {
      detectedLandmarks: [],
      confidenceScore: 0.9,
      attributes: { ageRange: '30-40', skinTone: 'light', conditionSeverity: 'moderate' },
      summaryText: 'Moderate nasal deviation',
    };

    const result = await gemini.generateClinicalNarration(patient, analysis, 'Rhinoplasty');

    expect(result).toBe('audiobase64data');
    const body = JSON.parse(mockFetch.mock.calls[0][1].body);
    expect(body.model).toBe('gemini-2.5-flash-preview-tts');
    expect(body.config.responseModalities).toContain('AUDIO');
    expect(body.config.speechConfig.voiceConfig.prebuiltVoiceConfig.voiceName).toBe('Kore');
  });

  it('throws when no audio data in response', async () => {
    mockFetch.mockResolvedValueOnce({
      ok: true,
      json: () => Promise.resolve({ text: null, candidates: [{ content: { parts: [] } }] }),
    });

    const patient = { id: 'P001', images: [] };
    const analysis = { detectedLandmarks: [], confidenceScore: 0.9, attributes: {} };

    await expect(
      gemini.generateClinicalNarration(patient as any, analysis as any, 'Test')
    ).rejects.toThrow('No audio content');
  });
});

describe('callGemini error handling', () => {
  it('throws descriptive error when backend is unreachable', async () => {
    // withRetry retries 2 times for network errors — need to reject all attempts
    mockFetch.mockRejectedValue(new TypeError('Failed to fetch'));

    await expect(
      gemini.analyzePatientPhoto(['data:image/jpeg;base64,abc'], 'rhinoplasty')
    ).rejects.toThrow('Backend unreachable');
  });

  it('throws on HTTP error with detail message (no retry for 4xx-style errors)', async () => {
    // PERMISSION_DENIED triggers immediate throw (no retry)
    mockFetch.mockResolvedValueOnce({
      ok: false,
      status: 403,
      json: () => Promise.resolve({ detail: 'PERMISSION_DENIED: quota exceeded' }),
    });

    await expect(
      gemini.analyzePatientPhoto(['data:image/jpeg;base64,abc'], 'rhinoplasty')
    ).rejects.toThrow('PERMISSION_DENIED');
  });
});
