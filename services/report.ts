/**
 * Clinical Report PDF generation service.
 * Calls the backend which uses Foxit Document Generation + PDF Services APIs.
 */

import { SimulationResult, PatientData } from '../types';
import { PROCEDURES, CLINICAL_DISCLAIMER } from '../constants';

// @ts-ignore
const BACKEND_URL = import.meta.env.VITE_MAIN_BACKEND_URL || 'http://localhost:9000';

/**
 * Build the report payload from existing app state.
 */
function buildReportPayload(patient: PatientData, simulation: SimulationResult) {
  const procedure = PROCEDURES.find(p => p.id === simulation.procedure);
  const mainViewKey = 'front' in simulation.viewData
    ? 'front'
    : Object.keys(simulation.viewData)[0];
  const mainViewData = simulation.viewData[mainViewKey];

  return {
    caseId: patient.id,
    patientName: `${patient.firstName || ''} ${patient.lastName || ''}`.trim() || 'N/A',
    nationalId: patient.nationalId || 'N/A',
    patientAge: patient.age,
    patientGender: patient.gender || 'N/A',
    procedureLabel: procedure?.label || simulation.procedure,
    patientAccessPin: simulation.patientAccessPin || 'N/A',
    clinicalDisclaimer: CLINICAL_DISCLAIMER,
    analysis: simulation.analysis as Record<string, any>,
    recoveryPhases: (simulation.recoveryPhases || []).map(p => ({
      label: p.label,
      phaseName: p.phaseName,
      description: p.description,
    })),
    beforeImage: mainViewData?.beforeImage || '',
    afterImage: mainViewData?.afterImage || '',
  };
}

/**
 * Call the backend to generate a PDF report via Foxit APIs.
 * Returns the base64-encoded PDF string.
 */
export async function generateReportPdf(
  patient: PatientData,
  simulation: SimulationResult
): Promise<string> {
  const payload = buildReportPayload(patient, simulation);

  console.log('[VitaCare] Generating PDF report via Foxit APIs...');
  const res = await fetch(`${BACKEND_URL}/api/report/generate`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(payload),
  });

  if (!res.ok) {
    const err = await res.json().catch(() => ({ detail: `HTTP ${res.status}` }));
    throw new Error(err.detail || `Report generation failed (${res.status})`);
  }

  const data = await res.json();
  if (!data.success || !data.pdfBase64) {
    throw new Error('Report generation returned no PDF data.');
  }

  console.log('[VitaCare] PDF report generated successfully');
  return data.pdfBase64;
}

/**
 * Trigger a browser download of a base64-encoded PDF.
 */
export function downloadPdfFromBase64(base64: string, filename: string): void {
  const byteCharacters = atob(base64);
  const byteNumbers = new Uint8Array(byteCharacters.length);
  for (let i = 0; i < byteCharacters.length; i++) {
    byteNumbers[i] = byteCharacters.charCodeAt(i);
  }
  const blob = new Blob([byteNumbers], { type: 'application/pdf' });
  const url = URL.createObjectURL(blob);

  const link = document.createElement('a');
  link.href = url;
  link.download = filename;
  document.body.appendChild(link);
  link.click();
  document.body.removeChild(link);
  URL.revokeObjectURL(url);
}
