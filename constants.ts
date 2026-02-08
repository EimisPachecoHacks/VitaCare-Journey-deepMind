
import { ProcedureType } from './types';

export const PROCEDURES: { id: ProcedureType; label: string; description: string; icon: string }[] = [
  { 
    id: 'rhinoplasty', 
    label: 'Rhinoplasty', 
    description: 'Nasal reshaping and structural refinement.',
    icon: '👃'
  },
  { 
    id: 'facelift', 
    label: 'Facelift', 
    description: 'Rhytidectomy for facial rejuvenation and tightening.',
    icon: '👤'
  },
  { 
    id: 'hair_restoration', 
    label: 'Hair Restoration', 
    description: 'FUE/FUT simulation for hairline advancement.',
    icon: '💆‍♂️'
  },
  { 
    id: 'blepharoplasty', 
    label: 'Blepharoplasty', 
    description: 'Eyelid surgery for a refreshed, youthful appearance.',
    icon: '👁️'
  },
  { 
    id: 'jaw_contour', 
    label: 'Jaw/Chin Contour', 
    description: 'Mandibular defining and mentalis refinement.',
    icon: '📐'
  },
  { 
    id: 'skin_tightening', 
    label: 'Skin Tightening', 
    description: 'Non-invasive collagen induction simulation.',
    icon: '✨'
  },
  { 
    id: 'acne_scar_treatment', 
    label: 'Scar Treatment', 
    description: 'Textural resurfacing and pigment correction.',
    icon: '🩹'
  },
  { 
    id: 'invisalign', 
    label: 'Teeth Alignment', 
    description: 'Orthodontic alignment and smile design.',
    icon: '🦷'
  }
];

export const INTENSITY_LEVELS = [
  { id: 'conservative', label: 'Conservative', description: 'Subtle refinements, maintaining natural character.' },
  { id: 'balanced', label: 'Balanced', description: 'Noticeable improvement while preserving harmony.' },
  { id: 'enhanced', label: 'Enhanced', description: 'Significant aesthetic transformation.' }
];

// Procedure-specific 8-stage visual timelines
export const TIMELINE_STAGES_MAP: Record<string, { id: string; label: string; timeframe: string; legend: string }[]> = {
  hair_restoration: [
    { id: 't0', label: 'Before', timeframe: 'BEFORE', legend: 'Norwood 6 Baldness' },
    { id: 't1', label: 'Grafting Day', timeframe: 'GRAFTING DAY', legend: 'Scabs & Grafts' },
    { id: 't2', label: 'Month 1', timeframe: 'MONTH 1', legend: 'Shedding Phase' },
    { id: 't3', label: 'Month 3', timeframe: 'MONTH 3', legend: 'Early Regrowth' },
    { id: 't4', label: 'Month 6', timeframe: 'MONTH 6', legend: 'Noticeable Density' },
    { id: 't5', label: 'Month 9', timeframe: 'MONTH 9', legend: 'Maturing Hair' },
    { id: 't6', label: 'Month 12', timeframe: 'MONTH 12', legend: 'Near Full Result' },
    { id: 't7', label: 'Month 15', timeframe: 'MONTH 15', legend: 'Final Result' },
  ],
  rhinoplasty: [
    { id: 't0', label: 'Before', timeframe: 'BEFORE', legend: 'Pre-Op Assessment' },
    { id: 't1', label: 'Day 1', timeframe: 'DAY 1', legend: 'Cast & Splint' },
    { id: 't2', label: 'Week 1', timeframe: 'WEEK 1', legend: 'Splint Removal' },
    { id: 't3', label: 'Month 1', timeframe: 'MONTH 1', legend: 'Early Healing' },
    { id: 't4', label: 'Month 3', timeframe: 'MONTH 3', legend: 'Bridge Refinement' },
    { id: 't5', label: 'Month 6', timeframe: 'MONTH 6', legend: 'Tip Definition' },
    { id: 't6', label: 'Month 9', timeframe: 'MONTH 9', legend: 'Subtle Changes' },
    { id: 't7', label: 'Month 12', timeframe: 'MONTH 12', legend: 'Final Contours' },
  ],
  facelift: [
    { id: 't0', label: 'Before', timeframe: 'BEFORE', legend: 'Pre-Op Baseline' },
    { id: 't1', label: 'Day 1', timeframe: 'DAY 1', legend: 'Compression Phase' },
    { id: 't2', label: 'Week 2', timeframe: 'WEEK 2', legend: 'Suture Removal' },
    { id: 't3', label: 'Month 1', timeframe: 'MONTH 1', legend: 'Early Recovery' },
    { id: 't4', label: 'Month 2', timeframe: 'MONTH 2', legend: 'Softening Phase' },
    { id: 't5', label: 'Month 3', timeframe: 'MONTH 3', legend: 'Natural Setting' },
    { id: 't6', label: 'Month 4', timeframe: 'MONTH 4', legend: 'Refined Contours' },
    { id: 't7', label: 'Month 6', timeframe: 'MONTH 6', legend: 'Final Lift' },
  ],
  invisalign: [
    { id: 't0', label: 'Before', timeframe: 'BEFORE', legend: 'Initial Assessment' },
    { id: 't1', label: 'Month 1', timeframe: 'MONTH 1', legend: 'Early Movement' },
    { id: 't2', label: 'Month 3', timeframe: 'MONTH 3', legend: 'Visible Shift' },
    { id: 't3', label: 'Month 6', timeframe: 'MONTH 6', legend: 'Arch Expansion' },
    { id: 't4', label: 'Month 9', timeframe: 'MONTH 9', legend: 'Alignment Progress' },
    { id: 't5', label: 'Month 12', timeframe: 'MONTH 12', legend: 'Refinement Stage' },
    { id: 't6', label: 'Month 14', timeframe: 'MONTH 14', legend: 'Final Alignment' },
    { id: 't7', label: 'Month 15', timeframe: 'MONTH 15', legend: 'Retention Phase' },
  ],
  blepharoplasty: [
    { id: 't0', label: 'Before', timeframe: 'BEFORE', legend: 'Pre-Op Assessment' },
    { id: 't1', label: 'Day 1', timeframe: 'DAY 1', legend: 'Post-Op Swelling' },
    { id: 't2', label: 'Week 1', timeframe: 'WEEK 1', legend: 'Suture Removal' },
    { id: 't3', label: 'Week 2', timeframe: 'WEEK 2', legend: 'Bruising Fades' },
    { id: 't4', label: 'Month 1', timeframe: 'MONTH 1', legend: 'Early Healing' },
    { id: 't5', label: 'Month 3', timeframe: 'MONTH 3', legend: 'Scar Maturation' },
    { id: 't6', label: 'Month 6', timeframe: 'MONTH 6', legend: 'Tissue Settling' },
    { id: 't7', label: 'Month 12', timeframe: 'MONTH 12', legend: 'Final Result' },
  ],
  jaw_contour: [
    { id: 't0', label: 'Before', timeframe: 'BEFORE', legend: 'Pre-Op Assessment' },
    { id: 't1', label: 'Day 1', timeframe: 'DAY 1', legend: 'Post-Op Compression' },
    { id: 't2', label: 'Week 1', timeframe: 'WEEK 1', legend: 'Swelling Phase' },
    { id: 't3', label: 'Month 1', timeframe: 'MONTH 1', legend: 'Contour Emerging' },
    { id: 't4', label: 'Month 2', timeframe: 'MONTH 2', legend: 'Definition Showing' },
    { id: 't5', label: 'Month 3', timeframe: 'MONTH 3', legend: 'Jawline Sharpening' },
    { id: 't6', label: 'Month 6', timeframe: 'MONTH 6', legend: 'Refined Profile' },
    { id: 't7', label: 'Month 12', timeframe: 'MONTH 12', legend: 'Final Contour' },
  ],
  skin_tightening: [
    { id: 't0', label: 'Before', timeframe: 'BEFORE', legend: 'Pre-Treatment Baseline' },
    { id: 't1', label: 'Day 1', timeframe: 'DAY 1', legend: 'Post-Treatment Redness' },
    { id: 't2', label: 'Week 1', timeframe: 'WEEK 1', legend: 'Initial Response' },
    { id: 't3', label: 'Month 1', timeframe: 'MONTH 1', legend: 'Collagen Activation' },
    { id: 't4', label: 'Month 2', timeframe: 'MONTH 2', legend: 'Tightening Begins' },
    { id: 't5', label: 'Month 3', timeframe: 'MONTH 3', legend: 'Visible Firming' },
    { id: 't6', label: 'Month 6', timeframe: 'MONTH 6', legend: 'Continued Improvement' },
    { id: 't7', label: 'Month 12', timeframe: 'MONTH 12', legend: 'Optimal Result' },
  ],
  acne_scar_treatment: [
    { id: 't0', label: 'Before', timeframe: 'BEFORE', legend: 'Pre-Treatment Baseline' },
    { id: 't1', label: 'Day 1', timeframe: 'DAY 1', legend: 'Post-Treatment Redness' },
    { id: 't2', label: 'Week 1', timeframe: 'WEEK 1', legend: 'Peeling Phase' },
    { id: 't3', label: 'Month 1', timeframe: 'MONTH 1', legend: 'Early Remodeling' },
    { id: 't4', label: 'Month 2', timeframe: 'MONTH 2', legend: 'Texture Improvement' },
    { id: 't5', label: 'Month 3', timeframe: 'MONTH 3', legend: 'Visible Smoothing' },
    { id: 't6', label: 'Month 6', timeframe: 'MONTH 6', legend: 'Pigment Evening' },
    { id: 't7', label: 'Month 12', timeframe: 'MONTH 12', legend: 'Final Result' },
  ],
};

// Default 8-stage timeline for procedures without a specific map
export const DEFAULT_TIMELINE_STAGES = [
  { id: 't0', label: 'Before', timeframe: 'BEFORE', legend: 'Pre-Op Baseline' },
  { id: 't1', label: 'Day 1', timeframe: 'DAY 1', legend: 'Post-Op' },
  { id: 't2', label: 'Week 1', timeframe: 'WEEK 1', legend: 'Early Healing' },
  { id: 't3', label: 'Month 1', timeframe: 'MONTH 1', legend: 'Recovery' },
  { id: 't4', label: 'Month 3', timeframe: 'MONTH 3', legend: 'Progression' },
  { id: 't5', label: 'Month 6', timeframe: 'MONTH 6', legend: 'Refinement' },
  { id: 't6', label: 'Month 9', timeframe: 'MONTH 9', legend: 'Maturation' },
  { id: 't7', label: 'Month 12', timeframe: 'MONTH 12', legend: 'Final Result' },
];

// Helper to get the right timeline stages for a procedure
export const getTimelineStages = (procedure: string) =>
  TIMELINE_STAGES_MAP[procedure] || DEFAULT_TIMELINE_STAGES;

// Backward-compatible export
export const TIMELINE_STAGES = DEFAULT_TIMELINE_STAGES;

export type RecoveryPhase = {
  label: string;
  phaseName: string;
  description: string;
  color: 'red' | 'amber' | 'blue' | 'cyan' | 'green';
};

export const RECOVERY_PHASES_MAP: Record<string, RecoveryPhase[]> = {
  rhinoplasty: [
    { label: 'Day 1-3', phaseName: 'Immediate Post-Op', description: 'Nasal packing in place. Significant swelling, bruising under eyes. Mouth breathing required. Cold compresses applied.', color: 'red' },
    { label: 'Day 4-7', phaseName: 'Splint Phase', description: 'External splint protects the nose. Bruising starts fading. Gentle cleaning around nostrils. Rest and elevation.', color: 'red' },
    { label: 'Week 2', phaseName: 'Cast Removal', description: 'Splint removed. Nose looks swollen and "upturned" — this is normal. Return to light activities.', color: 'amber' },
    { label: 'Week 3-4', phaseName: 'Social Recovery', description: 'Most visible bruising gone. Swelling reduces noticeably. Most patients feel comfortable in public.', color: 'amber' },
    { label: 'Month 1-2', phaseName: 'Bridge Refinement', description: 'Bridge swelling subsides. Nasal tip remains firm and slightly elevated. Breathing improves.', color: 'blue' },
    { label: 'Month 3-4', phaseName: 'Contour Emergence', description: 'Structural definition becomes visible. Tip starts softening. Profile improvements clear.', color: 'cyan' },
    { label: 'Month 6-9', phaseName: 'Definition Phase', description: 'Nasal tip shows refined shape. Most swelling resolved. Near-final appearance emerges.', color: 'cyan' },
    { label: 'Month 12+', phaseName: 'Final Result', description: 'Last 5-10% of tip swelling resolves. Internal tissue fully healed. Permanent results achieved.', color: 'green' }
  ],
  facelift: [
    { label: 'Day 1-3', phaseName: 'Initial Compression', description: 'Head wrap and drain tubes may be present. Maximum swelling and bruising around ears/neck.', color: 'red' },
    { label: 'Day 4-7', phaseName: 'Drain Removal', description: 'Drains removed. Swelling peaks then begins subsiding. Keep head elevated. Limited jaw movement.', color: 'red' },
    { label: 'Week 2', phaseName: 'Suture Removal', description: 'Stitches removed. Swelling starts to migrate downward. Numbness is common. Light walking allowed.', color: 'amber' },
    { label: 'Week 3-4', phaseName: 'Social Recovery', description: 'Bruising fades significantly. Compression garment may still be worn at night. Most patients return to work.', color: 'amber' },
    { label: 'Month 1-2', phaseName: 'Softening Phase', description: 'Facial features begin to look natural. Incision lines fade from pink to lighter tones. Sensation returns.', color: 'blue' },
    { label: 'Month 3-4', phaseName: 'Tissue Settling', description: 'Deep tissues stabilize over new contours. Skin regains elasticity and natural drape. Exercise resumes.', color: 'cyan' },
    { label: 'Month 6-9', phaseName: 'Rejuvenation Visible', description: 'Full facial rejuvenation apparent. Scars blend with natural skin creases. Confidence returns.', color: 'cyan' },
    { label: 'Month 12+', phaseName: 'Final Result', description: 'Tissue fully settled over structural contours. Scars nearly invisible. Results last 7-10 years.', color: 'green' }
  ],
  hair_restoration: [
    { label: 'Day 1-3', phaseName: 'Initial Recovery', description: 'Swelling, redness, mild discomfort. Keep head elevated, avoid touching grafts. Sleep at 45 degrees.', color: 'red' },
    { label: 'Day 4-7', phaseName: 'Healing Phase', description: 'Scabs form around grafts. Swelling subsides. Gentle washing allowed. Return to light activities.', color: 'red' },
    { label: 'Week 2-3', phaseName: 'Scab Shedding', description: 'Scabs fall off naturally. Donor area heals. Redness fades. Resume normal daily routines.', color: 'amber' },
    { label: 'Week 4-6', phaseName: 'Shock Loss', description: 'Transplanted hairs shed — this is completely normal. Follicles enter dormant phase beneath the scalp.', color: 'amber' },
    { label: 'Month 3-4', phaseName: 'New Growth', description: 'New hair begins emerging from grafts. Fine texture initially, thickness develops gradually over weeks.', color: 'blue' },
    { label: 'Month 5-6', phaseName: 'Growth Acceleration', description: 'Hair growth rate increases. New hairs thicken and darken. Coverage improvements become noticeable.', color: 'cyan' },
    { label: 'Month 8-10', phaseName: 'Visible Results', description: '60-70% of final growth visible. Hair blends naturally with existing hair. Styling becomes easier.', color: 'cyan' },
    { label: 'Month 12-18', phaseName: 'Final Results', description: '90-100% growth achieved. Full density and natural appearance. Results are permanent.', color: 'green' }
  ],
  invisalign: [
    { label: 'Week 1-2', phaseName: 'Tray Adjustment', description: 'Initial discomfort as teeth begin shifting. Slight lisp while speaking. Wearing trays 22 hours/day.', color: 'red' },
    { label: 'Month 1', phaseName: 'Early Movement', description: 'First visible tooth movement. Gums adapt to pressure. Speech normalizes. Routine established.', color: 'red' },
    { label: 'Month 2-3', phaseName: 'Active Alignment', description: 'Noticeable improvement in crowding or spacing. Tray changes every 1-2 weeks. Bone remodeling active.', color: 'amber' },
    { label: 'Month 4-6', phaseName: 'Mid-Treatment', description: 'Significant straightening achieved. Bite begins improving. Attachments may be adjusted.', color: 'amber' },
    { label: 'Month 7-9', phaseName: 'Arch Expansion', description: 'Smile widens noticeably. Gaps closing. Teeth approaching final positions. Confidence growing.', color: 'blue' },
    { label: 'Month 10-12', phaseName: 'Fine-Tuning', description: 'Major movements complete. Focus shifts to bite alignment and minor rotational corrections.', color: 'cyan' },
    { label: 'Month 13-15', phaseName: 'Refinement', description: 'Final refinement trays for perfect positioning. Any remaining micro-adjustments addressed.', color: 'cyan' },
    { label: 'Month 16+', phaseName: 'Retention', description: 'Treatment complete. Switch to nighttime retainers. Beautiful smile is permanent with proper retention.', color: 'green' }
  ],
  blepharoplasty: [
    { label: 'Day 1-3', phaseName: 'Immediate Post-Op', description: 'Eye area swelling and bruising. Cold compresses applied. Lubricating eye drops used. Eyes may feel tight.', color: 'red' },
    { label: 'Day 4-7', phaseName: 'Suture Phase', description: 'Swelling peaks then subsides. Stitches in place. Avoid reading and screens. Rest with head elevated.', color: 'red' },
    { label: 'Week 2', phaseName: 'Suture Removal', description: 'Stitches removed. Bruising transitions from purple to yellow-green. Light activities resume.', color: 'amber' },
    { label: 'Week 3-4', phaseName: 'Social Recovery', description: 'Most bruising resolved. Makeup can cover residual discoloration. Return to work and social activities.', color: 'amber' },
    { label: 'Month 1-2', phaseName: 'Scar Maturation', description: 'Incision lines fade from pink to lighter tones. Eyelid contour refines. Sensation normalizes.', color: 'blue' },
    { label: 'Month 3-4', phaseName: 'Tissue Settling', description: 'Upper lids settle into natural fold. Lower lid smooth and tight. Eye appearance refreshed.', color: 'cyan' },
    { label: 'Month 6', phaseName: 'Refinement', description: 'Scars blend into natural eyelid creases. Final contour visible. Eyes look rested and youthful.', color: 'cyan' },
    { label: 'Month 12+', phaseName: 'Final Result', description: 'Scars nearly invisible. Eyelids fully healed with natural appearance. Results last 5-7 years.', color: 'green' }
  ],
  jaw_contour: [
    { label: 'Day 1-3', phaseName: 'Immediate Post-Op', description: 'Significant swelling in jaw and chin area. Compression garment worn. Soft diet required. Pain managed with medication.', color: 'red' },
    { label: 'Day 4-7', phaseName: 'Early Healing', description: 'Swelling peaks. Bruising may extend to neck. Compression garment continues. Limited jaw movement.', color: 'red' },
    { label: 'Week 2-3', phaseName: 'Visible Recovery', description: 'Swelling reduces noticeably. Sutures dissolve or are removed. Soft foods still recommended.', color: 'amber' },
    { label: 'Week 4-6', phaseName: 'Social Recovery', description: 'Most visible swelling gone. Return to work. Jawline shape becoming apparent. Normal diet resumes gradually.', color: 'amber' },
    { label: 'Month 2-3', phaseName: 'Contour Emergence', description: 'Deep swelling subsides. Jawline definition sharpens. Implant or bone contour settles into final position.', color: 'blue' },
    { label: 'Month 4-5', phaseName: 'Definition Phase', description: 'Profile refinement clear. Chin projection or jaw angle improvements visible from all angles.', color: 'cyan' },
    { label: 'Month 6-9', phaseName: 'Maturation', description: 'Tissue fully adapts to structural changes. Sensation returns. Near-final appearance achieved.', color: 'cyan' },
    { label: 'Month 12+', phaseName: 'Final Result', description: 'Complete healing with permanent contour. Results are structural and long-lasting.', color: 'green' }
  ],
  skin_tightening: [
    { label: 'Day 1', phaseName: 'Post-Treatment', description: 'Mild redness and warmth in treated area. Feels like a mild sunburn. No downtime required for most patients.', color: 'red' },
    { label: 'Day 2-5', phaseName: 'Initial Response', description: 'Redness subsides. Slight swelling possible. Skin feels smoother. Normal activities continue.', color: 'red' },
    { label: 'Week 2-3', phaseName: 'Collagen Activation', description: 'Collagen synthesis begins deep in the skin. Surface looks normal. Hydration and sunscreen essential.', color: 'amber' },
    { label: 'Month 1', phaseName: 'Early Tightening', description: 'Subtle firmness noticed. Collagen remodeling accelerates. Skin texture starts improving.', color: 'amber' },
    { label: 'Month 2-3', phaseName: 'Visible Firming', description: 'Noticeable skin tightening. Fine lines reduce. Skin appears more elastic and youthful.', color: 'blue' },
    { label: 'Month 4-5', phaseName: 'Progressive Results', description: 'Continued improvement as collagen matures. Jawline and neck show enhanced definition.', color: 'cyan' },
    { label: 'Month 6-9', phaseName: 'Peak Results', description: 'Maximum collagen production reached. Best results visible. Additional sessions may enhance outcomes.', color: 'cyan' },
    { label: 'Month 12+', phaseName: 'Maintenance', description: 'Results stabilize. Annual maintenance treatments recommended. Ongoing skincare preserves outcomes.', color: 'green' }
  ],
  acne_scar_treatment: [
    { label: 'Day 1-3', phaseName: 'Post-Treatment', description: 'Redness and sensitivity in treated areas. Micro-wounds healing. Avoid sun exposure and harsh products.', color: 'red' },
    { label: 'Day 4-7', phaseName: 'Peeling Phase', description: 'Skin may flake or peel. New skin emerges underneath. Gentle cleansing and moisturizing only.', color: 'red' },
    { label: 'Week 2-3', phaseName: 'Remodeling Begins', description: 'Surface healed. Collagen remodeling begins in scar tissue. Skin tone may be slightly uneven.', color: 'amber' },
    { label: 'Month 1', phaseName: 'Early Improvement', description: 'Shallow scars show improvement. Skin texture smoother. Deep scars beginning to fill from below.', color: 'amber' },
    { label: 'Month 2-3', phaseName: 'Visible Progress', description: 'Noticeable reduction in scar depth. Pigmentation evening out. Skin gaining more uniform appearance.', color: 'blue' },
    { label: 'Month 4-5', phaseName: 'Continued Healing', description: 'Progressive smoothing of ice pick and boxcar scars. Rolling scars lifting. Second treatment may be scheduled.', color: 'cyan' },
    { label: 'Month 6-9', phaseName: 'Maturation', description: 'Collagen maturation near complete. Significant improvement from baseline. Makeup applies smoothly.', color: 'cyan' },
    { label: 'Month 12+', phaseName: 'Final Result', description: '50-80% improvement in scar appearance typical. Maintenance treatments available for further refinement.', color: 'green' }
  ]
};

export const DEFAULT_RECOVERY: RecoveryPhase[] = [
  { label: 'Day 1-3', phaseName: 'Immediate Post-Op', description: 'Initial swelling and redness. Body begins healing response. Rest and follow care instructions.', color: 'red' },
  { label: 'Day 4-7', phaseName: 'Early Healing', description: 'Swelling peaks then starts subsiding. Bruising may appear. Light activities resume.', color: 'red' },
  { label: 'Week 2-3', phaseName: 'Active Recovery', description: 'Visible healing progresses. Most bruising fades. Return to daily routines with care.', color: 'amber' },
  { label: 'Month 1', phaseName: 'Tissue Repair', description: 'Deep tissue layers stabilize. Surface healing well advanced. Most restrictions lifted.', color: 'amber' },
  { label: 'Month 2-3', phaseName: 'Remodeling', description: 'Collagen production increases. Structural changes solidify. Results become clearer.', color: 'blue' },
  { label: 'Month 4-5', phaseName: 'Refinement', description: 'Remaining swelling subsides. Fine details of the result emerge. Near-final appearance.', color: 'cyan' },
  { label: 'Month 6-9', phaseName: 'Maturation', description: 'Tissue fully matures. Final contours settle. Full activities and exercise resume.', color: 'cyan' },
  { label: 'Month 12+', phaseName: 'Final Result', description: 'Target aesthetic result achieved. Maintenance protocols begin. Results are long-lasting.', color: 'green' }
];

export const CLINICAL_DISCLAIMER = "This simulation is an AI-generated estimate intended for clinical consultation only. It is not a guarantee of surgical results. Individual healing and outcomes may vary significantly based on patient physiology and surgical technique.";
