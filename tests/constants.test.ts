import { describe, it, expect } from 'vitest';
import {
  PROCEDURES,
  INTENSITY_LEVELS,
  TIMELINE_STAGES_MAP,
  DEFAULT_TIMELINE_STAGES,
  getTimelineStages,
  RECOVERY_PHASES_MAP,
  DEFAULT_RECOVERY,
  CLINICAL_DISCLAIMER,
} from '../constants';

describe('PROCEDURES', () => {
  it('contains exactly 8 procedures', () => {
    expect(PROCEDURES).toHaveLength(8);
  });

  it('has all required procedure IDs', () => {
    const ids = PROCEDURES.map(p => p.id);
    expect(ids).toContain('rhinoplasty');
    expect(ids).toContain('facelift');
    expect(ids).toContain('hair_restoration');
    expect(ids).toContain('blepharoplasty');
    expect(ids).toContain('jaw_contour');
    expect(ids).toContain('skin_tightening');
    expect(ids).toContain('acne_scar_treatment');
    expect(ids).toContain('invisalign');
  });

  it('each procedure has label, description, and icon', () => {
    for (const proc of PROCEDURES) {
      expect(proc.label).toBeTruthy();
      expect(proc.description).toBeTruthy();
      expect(proc.icon).toBeTruthy();
    }
  });

  it('has unique procedure IDs', () => {
    const ids = PROCEDURES.map(p => p.id);
    expect(new Set(ids).size).toBe(ids.length);
  });
});

describe('INTENSITY_LEVELS', () => {
  it('contains 3 levels', () => {
    expect(INTENSITY_LEVELS).toHaveLength(3);
  });

  it('has conservative, balanced, enhanced', () => {
    const ids = INTENSITY_LEVELS.map(l => l.id);
    expect(ids).toEqual(['conservative', 'balanced', 'enhanced']);
  });

  it('each level has label and description', () => {
    for (const level of INTENSITY_LEVELS) {
      expect(level.label).toBeTruthy();
      expect(level.description).toBeTruthy();
    }
  });
});

describe('TIMELINE_STAGES_MAP', () => {
  const mappedProcedures = ['hair_restoration', 'rhinoplasty', 'facelift', 'invisalign'];

  it('has entries for 4 procedures', () => {
    expect(Object.keys(TIMELINE_STAGES_MAP)).toHaveLength(4);
  });

  for (const proc of mappedProcedures) {
    describe(`${proc}`, () => {
      it('has exactly 8 stages', () => {
        expect(TIMELINE_STAGES_MAP[proc]).toHaveLength(8);
      });

      it('starts with "Before"', () => {
        expect(TIMELINE_STAGES_MAP[proc][0].label).toBe('Before');
      });

      it('each stage has id, label, timeframe, legend', () => {
        for (const stage of TIMELINE_STAGES_MAP[proc]) {
          expect(stage.id).toBeTruthy();
          expect(stage.label).toBeTruthy();
          expect(stage.timeframe).toBeTruthy();
          expect(stage.legend).toBeTruthy();
        }
      });

      it('has unique stage IDs', () => {
        const ids = TIMELINE_STAGES_MAP[proc].map(s => s.id);
        expect(new Set(ids).size).toBe(ids.length);
      });
    });
  }
});

describe('DEFAULT_TIMELINE_STAGES', () => {
  it('has exactly 8 stages', () => {
    expect(DEFAULT_TIMELINE_STAGES).toHaveLength(8);
  });

  it('starts with Before and ends with Final Result', () => {
    expect(DEFAULT_TIMELINE_STAGES[0].label).toBe('Before');
    expect(DEFAULT_TIMELINE_STAGES[7].label).toBe('Month 12');
  });
});

describe('getTimelineStages', () => {
  it('returns procedure-specific stages for mapped procedures', () => {
    const stages = getTimelineStages('rhinoplasty');
    expect(stages).toBe(TIMELINE_STAGES_MAP['rhinoplasty']);
  });

  it('returns default stages for unmapped procedures', () => {
    const stages = getTimelineStages('jaw_contour');
    expect(stages).toBe(DEFAULT_TIMELINE_STAGES);
  });

  it('returns default stages for unknown procedure', () => {
    const stages = getTimelineStages('nonexistent');
    expect(stages).toBe(DEFAULT_TIMELINE_STAGES);
  });
});

describe('RECOVERY_PHASES_MAP', () => {
  const mappedProcedures = ['rhinoplasty', 'facelift', 'hair_restoration', 'invisalign'];

  for (const proc of mappedProcedures) {
    it(`${proc} has exactly 8 phases`, () => {
      expect(RECOVERY_PHASES_MAP[proc]).toHaveLength(8);
    });

    it(`${proc} phases have label, phaseName, description, color`, () => {
      for (const phase of RECOVERY_PHASES_MAP[proc]) {
        expect(phase.label).toBeTruthy();
        expect(phase.phaseName).toBeTruthy();
        expect(phase.description).toBeTruthy();
        expect(['red', 'amber', 'blue', 'cyan', 'green']).toContain(phase.color);
      }
    });

    it(`${proc} recovery ends with green (Final Result)`, () => {
      const lastPhase = RECOVERY_PHASES_MAP[proc][RECOVERY_PHASES_MAP[proc].length - 1];
      expect(lastPhase.color).toBe('green');
    });

    it(`${proc} recovery starts with red (Immediate Post-Op)`, () => {
      expect(RECOVERY_PHASES_MAP[proc][0].color).toBe('red');
    });
  }
});

describe('DEFAULT_RECOVERY', () => {
  it('has exactly 8 phases', () => {
    expect(DEFAULT_RECOVERY).toHaveLength(8);
  });

  it('starts with red and ends with green', () => {
    expect(DEFAULT_RECOVERY[0].color).toBe('red');
    expect(DEFAULT_RECOVERY[DEFAULT_RECOVERY.length - 1].color).toBe('green');
  });
});

describe('CLINICAL_DISCLAIMER', () => {
  it('is a non-empty string', () => {
    expect(CLINICAL_DISCLAIMER).toBeTruthy();
    expect(typeof CLINICAL_DISCLAIMER).toBe('string');
  });

  it('mentions AI-generated', () => {
    expect(CLINICAL_DISCLAIMER).toContain('AI-generated');
  });

  it('mentions not a guarantee', () => {
    expect(CLINICAL_DISCLAIMER).toContain('not a guarantee');
  });
});
