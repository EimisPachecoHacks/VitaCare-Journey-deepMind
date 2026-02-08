
export type ProcedureType = 
  | 'rhinoplasty' 
  | 'facelift' 
  | 'blepharoplasty' 
  | 'hair_restoration' 
  | 'jaw_contour' 
  | 'skin_tightening' 
  | 'acne_scar_treatment'
  | 'invisalign';

export type IntensityLevel = 'conservative' | 'balanced' | 'enhanced';

export interface PatientImage {
  id: string;
  view: 'front' | 'back' | 'side_left' | 'side_right' | 'general';
  data: string;
}

export interface PatientData {
  id: string;
  nationalId?: string;
  firstName?: string;
  lastName?: string;
  age?: number;
  gender?: string;
  images: PatientImage[];
  notes?: string;
}

export interface HairAnalysis {
  thickness: string;
  texture: string;
  color: string;
  contrast: string;
  baldArea: string;
  donorHealth: string;
  frontalPriorityPercent: number;
  graftDistribution: {
    hairline: number;
    midScalp: number;
    crown: number;
    temples: number;
  }
}

export interface ClinicalInsights {
  recommendedSessions: number;
  graftsPerSession: number;
  sessionNote?: string;
  technique: string;
  techniqueDescription: string;
  survivalRate: string;
  surgeryDuration: string;
  recoveryTime: string;
  anesthesiaType?: string;
  stageAverage: number;
  yourEstimate: number;
  comparisonNote: string;
}

export interface ClinicalAnalysis {
  detectedLandmarks: { x: number; y: number; label: string }[];
  clinicalGrade?: string;
  confidenceScore: number;
  attributes: {
    ageRange: string;
    skinTone: string;
    conditionSeverity: string;
  };
  norwoodStage?: string;
  graftCount?: number;
  estimatedCost?: { min: number; max: number };
  summaryText?: string;
  hairAnalysis?: HairAnalysis;
  clinicalInsights?: ClinicalInsights;
  searchEnrichedSummary?: string;
  searchSources?: { title: string; url: string }[];
}

export interface JourneyMilestone {
  id: string;
  label: string;
  timeframe: string;
  image: string;
  description: string;
  clinicalNotes: string;
  legend?: string;
}

export interface SimulationViewData {
  view: 'front' | 'back' | 'side_left' | 'side_right' | 'general';
  beforeImage: string;
  afterImage: string;
  timeline: JourneyMilestone[];
}

export interface SimulationResult {
  intensity: IntensityLevel;
  procedure: ProcedureType;
  viewData: Record<string, SimulationViewData>;
  recoveryPhases?: {
    label: string;
    phaseName: string;
    description: string;
    color: 'red' | 'amber' | 'blue' | 'cyan' | 'green';
  }[];
  analysis: ClinicalAnalysis;
  patientAccessPin?: string;
  portraitFrameUrls?: string[];
  portraitVideoGcsUri?: string;
}

export interface AppState {
  currentPatient: PatientData | null;
  currentSimulation: SimulationResult | null;
  isAnalyzing: boolean;
  isGenerating: boolean;
  error: string | null;
  loadingStep?: number;
}
