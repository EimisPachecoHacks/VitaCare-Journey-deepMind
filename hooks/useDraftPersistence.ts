
import { useEffect, useCallback } from 'react';
import { PatientData, ProcedureType, IntensityLevel } from '../types';

const DRAFT_KEY = 'vitacare_draft';
const DRAFT_EXPIRY_MS = 24 * 60 * 60 * 1000; // 24 hours

interface DraftData {
  patient: PatientData;
  procedure: ProcedureType;
  intensity: IntensityLevel;
  savedAt: number;
}

export function useDraftPersistence() {
  const saveDraft = useCallback(
    (patient: PatientData, procedure: ProcedureType, intensity: IntensityLevel) => {
      try {
        // Don't save base64 images to localStorage (too large) — save metadata only
        const slimPatient: PatientData = {
          ...patient,
          images: patient.images.map(img => ({
            ...img,
            data: img.data.length > 1000 ? '[image-data-omitted]' : img.data,
          })),
        };

        const draft: DraftData = {
          patient: slimPatient,
          procedure,
          intensity,
          savedAt: Date.now(),
        };

        localStorage.setItem(DRAFT_KEY, JSON.stringify(draft));
      } catch (err) {
        // localStorage may be full or unavailable — fail silently
        console.warn('[VitaCare] Could not save draft:', err);
      }
    },
    []
  );

  const loadDraft = useCallback((): DraftData | null => {
    try {
      const raw = localStorage.getItem(DRAFT_KEY);
      if (!raw) return null;

      const draft: DraftData = JSON.parse(raw);

      // Check expiry
      if (Date.now() - draft.savedAt > DRAFT_EXPIRY_MS) {
        localStorage.removeItem(DRAFT_KEY);
        return null;
      }

      return draft;
    } catch {
      return null;
    }
  }, []);

  const clearDraft = useCallback(() => {
    localStorage.removeItem(DRAFT_KEY);
  }, []);

  return { saveDraft, loadDraft, clearDraft };
}
