
import { useState, useCallback } from 'react';
import { PatientData, SimulationResult } from '../types';
import { uploadClinicalImage, uploadPortraitFrames, upsertCaseByPatient } from '../services/supabase';

interface UseCloudUploadResult {
  isUploading: boolean;
  uploadCase: (patient: PatientData, simulation: SimulationResult, portraitFrames?: string[], veoVideoGcsUri?: string) => Promise<{ success: boolean; pin: string; patientId: string; error?: string }>;
}

export function useCloudUpload(): UseCloudUploadResult {
  const [isUploading, setIsUploading] = useState(false);

  const uploadCase = useCallback(
    async (patient: PatientData, simulation: SimulationResult, portraitFrames?: string[], veoVideoGcsUri?: string) => {
      setIsUploading(true);
      const pin = simulation.patientAccessPin || `VC-${Date.now().toString(36).toUpperCase()}-${Math.floor(Math.random() * 1000).toString().padStart(3, '0')}`;

      try {
        const cloudPatient = { ...patient, images: [...patient.images] };
        const cloudSimulation = JSON.parse(JSON.stringify(simulation)) as SimulationResult;

        // Upload baseline images
        for (const img of cloudPatient.images) {
          if (img.data.startsWith('data:')) {
            const storagePath = `cases/${pin}/baseline/${img.view}.png`;
            img.data = await uploadClinicalImage(img.data, storagePath);
          }
        }

        // Upload view images and timeline milestones
        for (const view of Object.values(cloudSimulation.viewData)) {
          if (view.beforeImage.startsWith('data:')) {
            view.beforeImage = await uploadClinicalImage(view.beforeImage, `cases/${pin}/views/${view.view}_before.png`);
          }
          if (view.afterImage.startsWith('data:')) {
            view.afterImage = await uploadClinicalImage(view.afterImage, `cases/${pin}/views/${view.view}_after.png`);
          }
          for (const milestone of view.timeline) {
            if (milestone.image.startsWith('data:')) {
              const milestonePath = `cases/${pin}/timeline/${view.view}_${milestone.id}.png`;
              milestone.image = await uploadClinicalImage(milestone.image, milestonePath);
            }
          }
        }

        // Upload portrait frames if available
        let portraitData: { frameUrls?: string[]; videoGcsUri?: string } | undefined;
        if (portraitFrames && portraitFrames.length > 0) {
          const frameUrls = await uploadPortraitFrames(patient.id, simulation.procedure, portraitFrames);
          portraitData = { frameUrls };
          cloudSimulation.portraitFrameUrls = frameUrls;
        }

        // Persist Veo video GCS URI if available
        if (veoVideoGcsUri) {
          portraitData = portraitData || {};
          portraitData.videoGcsUri = veoVideoGcsUri;
          cloudSimulation.portraitVideoGcsUri = veoVideoGcsUri;
        }

        await upsertCaseByPatient(pin, cloudPatient, cloudSimulation, portraitData);

        return { success: true, pin, patientId: cloudPatient.id };
      } catch (err: any) {
        console.error('[VitaCare] Cloud upload error:', err);
        return { success: false, pin, patientId: patient.id, error: err.message || 'Unknown error' };
      } finally {
        setIsUploading(false);
      }
    },
    []
  );

  return { isUploading, uploadCase };
}
