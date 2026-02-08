
import { createClient, SupabaseClient } from '@supabase/supabase-js';
import { PatientData, SimulationResult } from '../types';

// Load credentials from environment variables (see .env.example)
// @ts-ignore — Vite injects import.meta.env at build time
const SUPABASE_URL: string = import.meta.env?.VITE_SUPABASE_URL || '';
// @ts-ignore
const SUPABASE_ANON_KEY: string = import.meta.env?.VITE_SUPABASE_ANON_KEY || '';

if (!SUPABASE_URL || !SUPABASE_ANON_KEY) {
  console.warn(
    '[VitaCare] Supabase credentials not configured. ' +
    'Copy .env.example to .env.local and fill in your Supabase project URL and anon key.'
  );
}

export const supabase: SupabaseClient = createClient(SUPABASE_URL, SUPABASE_ANON_KEY, {
  auth: {
    persistSession: false,
    autoRefreshToken: false,
    detectSessionInUrl: false,
  },
});

const BUCKET_NAME = 'vitacare-vault';

/**
 * Converts a base64 data URL string to a Blob for storage uploading.
 */
const base64ToBlob = (base64Data: string): Blob => {
  const parts = base64Data.split(',');
  if (parts.length < 2) return new Blob();
  const byteString = atob(parts[1]);
  const mimeString = parts[0].split(':')[1].split(';')[0];
  const ab = new ArrayBuffer(byteString.length);
  const ia = new Uint8Array(ab);
  for (let i = 0; i < byteString.length; i++) {
    ia[i] = byteString.charCodeAt(i);
  }
  return new Blob([ab], { type: mimeString });
};

/**
 * Uploads an image to Supabase Storage and returns the public URL.
 */
export const uploadClinicalImage = async (base64: string, path: string): Promise<string> => {
  try {
    const blob = base64ToBlob(base64);
    const { data, error } = await supabase.storage
      .from(BUCKET_NAME)
      .upload(path, blob, { upsert: true, contentType: blob.type });

    if (error) throw error;

    const { data: publicUrlData } = supabase.storage
      .from(BUCKET_NAME)
      .getPublicUrl(data.path);

    return publicUrlData.publicUrl;
  } catch (err: any) {
    console.error('[VitaCare] Storage upload failed:', path, err?.message || err?.statusCode || err);
    return base64;
  }
};

/**
 * Retrieves a clinical case by its secure PIN.
 */
export const fetchCaseByPin = async (pin: string): Promise<{ simulation: SimulationResult, patient: PatientData, portraitFrameUrls: string[], portraitVideoGcsUri?: string } | null> => {
  try {
    const { data, error } = await supabase
      .from('cases')
      .select('*')
      .eq('pin', pin)
      .maybeSingle();

    if (error) {
      console.error('[VitaCare] fetchCaseByPin failed:', error.code, error.message, error.details, error.hint);
      return null;
    }
    if (!data) return null;

    const portraitFrameUrls = data.portrait_data?.frameUrls
      || data.simulation_data?.portraitFrameUrls
      || [];

    const portraitVideoGcsUri = data.portrait_data?.videoGcsUri
      || data.simulation_data?.portraitVideoGcsUri
      || undefined;

    return {
      simulation: data.simulation_data,
      patient: data.patient_data,
      portraitFrameUrls,
      portraitVideoGcsUri,
    };
  } catch (err) {
    console.error('[VitaCare] fetchCaseByPin exception:', err);
    return null;
  }
};

/**
 * Fetches a clinical case by patient ID + procedure type.
 * Uses the unique index (patient_id, procedure_type) for lookup.
 */
export const fetchCaseByPatientId = async (
  patientId: string,
  procedureType: string
): Promise<{
  pin: string;
  patient: PatientData;
  simulation: SimulationResult;
  portraitData: { frameUrls?: string[]; videoGcsUri?: string };
} | null> => {
  try {
    const { data, error } = await supabase
      .from('cases')
      .select('*')
      .eq('patient_id', patientId)
      .eq('procedure_type', procedureType)
      .maybeSingle();

    if (error) {
      console.error('[VitaCare] fetchCaseByPatientId error:', error.code, error.message, error.details, error.hint);
      // If portrait_data column doesn't exist, retry without select *
      if (error.message?.includes('portrait_data') || error.code === '406') {
        console.warn('[VitaCare] portrait_data column missing, retrying with explicit columns');
        const { data: fallback } = await supabase
          .from('cases')
          .select('pin, patient_id, procedure_type, patient_data, simulation_data')
          .eq('patient_id', patientId)
          .eq('procedure_type', procedureType)
          .maybeSingle();
        if (!fallback) return null;
        return {
          pin: fallback.pin,
          patient: fallback.patient_data,
          simulation: fallback.simulation_data,
          portraitData: { frameUrls: [] },
        };
      }
      return null;
    }

    if (!data) return null;

    return {
      pin: data.pin,
      patient: data.patient_data,
      simulation: data.simulation_data,
      portraitData: data.portrait_data || { frameUrls: [] },
    };
  } catch (err) {
    console.error('[VitaCare] fetchCaseByPatientId failed:', err);
    return null;
  }
};

/**
 * Saves or updates a clinical case using patient_id + procedure_type as key.
 * Upserts on the unique index (patient_id, procedure_type).
 */
export const upsertCaseByPatient = async (
  pin: string,
  patient: PatientData,
  simulation: SimulationResult,
  portraitData?: { frameUrls?: string[]; videoGcsUri?: string }
) => {
  const row: Record<string, any> = {
    pin,
    patient_id: patient.id,
    procedure_type: simulation.procedure,
    patient_data: patient,
    simulation_data: simulation,
    updated_at: new Date().toISOString(),
  };

  // Only include portrait_data if the column exists (avoids 400 on older schemas)
  if (portraitData) {
    row.portrait_data = portraitData;
  }

  // Try upsert on unique index first
  const { error } = await supabase
    .from('cases')
    .upsert(row, { onConflict: 'patient_id,procedure_type' });

  if (!error) return;

  console.warn('[VitaCare] upsert failed, code:', error.code, 'message:', error.message, 'details:', error.details, 'hint:', error.hint);

  // Fallback: if unique index doesn't exist (42P10) or RLS blocks upsert (42501), do select → update/insert
  if (error.code === '42P10' || error.code === 'PGRST204' || error.code === '42501') {
    console.warn('[VitaCare] Falling back to select+insert/update (code:', error.code, ')');

    const { data: existing, error: selectErr } = await supabase
      .from('cases')
      .select('id, pin')
      .eq('patient_id', patient.id)
      .eq('procedure_type', simulation.procedure)
      .maybeSingle();

    if (selectErr) {
      console.error('[VitaCare] select fallback failed:', selectErr.code, selectErr.message, selectErr.details, selectErr.hint);
    }

    if (existing) {
      // When updating an existing row, don't change the pin — use the existing one
      // to avoid RLS policy violations on the unique pin column
      const { pin: _omitPin, ...updateFields } = row;
      const { error: updateErr } = await supabase
        .from('cases')
        .update(updateFields)
        .eq('id', existing.id);
      if (updateErr) {
        console.error('[VitaCare] update fallback failed:', updateErr.code, updateErr.message, updateErr.details, updateErr.hint);
        throw updateErr;
      }
    } else {
      const { error: insertErr } = await supabase
        .from('cases')
        .insert(row);
      if (insertErr) {
        // If portrait_data column doesn't exist, retry without it
        if (insertErr.message?.includes('portrait_data')) {
          delete row.portrait_data;
          const { error: retryErr } = await supabase.from('cases').insert(row);
          if (retryErr) {
            console.error('[VitaCare] insert retry failed:', retryErr.code, retryErr.message, retryErr.details, retryErr.hint);
            throw retryErr;
          }
        } else {
          console.error('[VitaCare] insert fallback failed:', insertErr.code, insertErr.message, insertErr.details, insertErr.hint);
          throw insertErr;
        }
      }
    }
    return;
  }

  // If column doesn't exist, retry without it
  if (error.message?.includes('portrait_data')) {
    delete row.portrait_data;
    const { error: retryErr } = await supabase
      .from('cases')
      .upsert(row, { onConflict: 'patient_id,procedure_type' });
    if (retryErr && retryErr.code !== '42P10') {
      console.error('[VitaCare] upsert retry failed:', retryErr.code, retryErr.message, retryErr.details, retryErr.hint);
      throw retryErr;
    }
    return;
  }

  console.error('[VitaCare] upsertCaseByPatient failed:', error.code, error.message, error.details, error.hint);
  throw error;
};

/**
 * Uploads portrait frames to Supabase Storage and returns public URLs.
 */
export const uploadPortraitFrames = async (
  patientId: string,
  procedure: string,
  frames: string[]
): Promise<string[]> => {
  const urls: string[] = [];

  for (let i = 0; i < frames.length; i++) {
    const b64 = frames[i];
    const dataUrl = b64.startsWith('data:') ? b64 : `data:image/png;base64,${b64}`;
    const path = `cases/${patientId}/${procedure}/portrait/frame_${i}.png`;
    const url = await uploadClinicalImage(dataUrl, path);
    urls.push(url);
  }

  return urls;
};

/**
 * Downloads portrait frames from their public URLs back to base64.
 * Returns an array of base64 strings (without the data: prefix).
 */
export const downloadPortraitFrames = async (urls: string[]): Promise<string[]> => {
  const frames: string[] = [];

  for (const url of urls) {
    try {
      const resp = await fetch(url);
      const blob = await resp.blob();
      const base64 = await new Promise<string>((resolve) => {
        const reader = new FileReader();
        reader.onloadend = () => {
          const dataUrl = reader.result as string;
          // Strip the data:image/...;base64, prefix — component expects raw base64
          const raw = dataUrl.split(',')[1] || dataUrl;
          resolve(raw);
        };
        reader.readAsDataURL(blob);
      });
      frames.push(base64);
    } catch (err) {
      console.error('[VitaCare] Failed to download portrait frame:', url, err);
    }
  }

  return frames;
};

/**
 * Uploads all simulation images (baseline, before/after, timeline) to storage
 * and returns a new SimulationResult with URLs replacing data: URIs.
 */
export const uploadSimulationImages = async (
  patientId: string,
  patient: PatientData,
  simulation: SimulationResult
): Promise<{ patient: PatientData; simulation: SimulationResult }> => {
  const pin = simulation.patientAccessPin || patientId;
  const cloudPatient = { ...patient, images: [...patient.images] };
  const cloudSimulation = JSON.parse(JSON.stringify(simulation)) as SimulationResult;

  // Upload baseline images
  for (const img of cloudPatient.images) {
    if (img.data.startsWith('data:')) {
      const path = `cases/${patientId}/${simulation.procedure}/baseline/${img.view}.png`;
      img.data = await uploadClinicalImage(img.data, path);
    }
  }

  // Upload view images and timeline milestones
  for (const view of Object.values(cloudSimulation.viewData)) {
    if (view.beforeImage.startsWith('data:')) {
      view.beforeImage = await uploadClinicalImage(
        view.beforeImage,
        `cases/${patientId}/${simulation.procedure}/views/${view.view}_before.png`
      );
    }
    if (view.afterImage.startsWith('data:')) {
      view.afterImage = await uploadClinicalImage(
        view.afterImage,
        `cases/${patientId}/${simulation.procedure}/views/${view.view}_after.png`
      );
    }
    for (const milestone of view.timeline) {
      if (milestone.image.startsWith('data:')) {
        milestone.image = await uploadClinicalImage(
          milestone.image,
          `cases/${patientId}/${simulation.procedure}/timeline/${view.view}_${milestone.id}.png`
        );
      }
    }
  }

  return { patient: cloudPatient, simulation: cloudSimulation };
};

/**
 * Demo surgeon credentials for hackathon judges.
 */
export const DEMO_SURGEON = {
  email: 'demo@vitacare.ai',
  password: 'demo2025',
  name: 'Dr. Sarah Mitchell',
  specialty: 'Plastic & Reconstructive Surgery',
};

/**
 * Authenticates a surgeon with demo credentials.
 */
export const authenticateSurgeon = (email: string, password: string): { success: boolean; surgeon?: typeof DEMO_SURGEON } => {
  if (email.toLowerCase() === DEMO_SURGEON.email && password === DEMO_SURGEON.password) {
    return { success: true, surgeon: DEMO_SURGEON };
  }
  return { success: false };
};

/**
 * Inserts an audit log entry. Fire-and-forget — never blocks the UI.
 */
export const logAuditEvent = async (event: {
  event_type: 'surgeon_login' | 'patient_access';
  actor_email?: string;
  actor_name?: string;
  patient_pin?: string;
  patient_id?: string;
  metadata?: Record<string, any>;
}): Promise<void> => {
  try {
    const { error } = await supabase
      .from('audit_logs')
      .insert({
        event_type: event.event_type,
        actor_email: event.actor_email || null,
        actor_name: event.actor_name || null,
        patient_pin: event.patient_pin || null,
        patient_id: event.patient_id || null,
        metadata: event.metadata || {},
      });

    if (error) {
      console.warn('[VitaCare] Audit log insert failed:', error.code, error.message);
    }
  } catch (err) {
    console.warn('[VitaCare] Audit log exception:', err);
  }
};

/**
 * Fetches all clinical cases from the database (for surgeon dashboard).
 */
export const fetchAllCases = async (): Promise<Array<{
  id: string;
  pin: string;
  patient_id: string;
  procedure_type: string;
  patient_data: PatientData;
  simulation_data: SimulationResult;
  portrait_data?: { frameUrls?: string[]; videoGcsUri?: string };
  created_at: string;
}>> => {
  try {
    const { data, error } = await supabase
      .from('cases')
      .select('*')
      .order('created_at', { ascending: false });

    if (error) {
      console.error('[VitaCare] fetchAllCases failed:', error.code, error.message, error.details, error.hint);
      return [];
    }
    if (!data) return [];
    return data;
  } catch (err) {
    console.error('[VitaCare] fetchAllCases exception:', err);
    return [];
  }
};

/**
 * Deletes a single clinical case by ID.
 * Requires DELETE RLS policy on cases table.
 */
export const deleteCase = async (caseId: string): Promise<{ success: boolean; error?: string }> => {
  try {
    const { error } = await supabase
      .from('cases')
      .delete()
      .eq('id', caseId);

    if (error) {
      console.error('[VitaCare] deleteCase failed:', error.code, error.message);
      return { success: false, error: error.message };
    }
    return { success: true };
  } catch (err: any) {
    console.error('[VitaCare] deleteCase exception:', err);
    return { success: false, error: err.message };
  }
};
