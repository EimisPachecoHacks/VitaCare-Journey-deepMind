import { describe, it, expect } from 'vitest';
import { authenticateSurgeon, DEMO_SURGEON } from '../services/supabase';

describe('authenticateSurgeon', () => {
  it('authenticates with correct demo credentials', () => {
    const result = authenticateSurgeon('demo@vitacare.ai', 'demo2025');
    expect(result.success).toBe(true);
    expect(result.surgeon).toBeDefined();
    expect(result.surgeon?.name).toBe('Dr. Sarah Mitchell');
    expect(result.surgeon?.specialty).toBe('Plastic & Reconstructive Surgery');
  });

  it('is case-insensitive for email', () => {
    const result = authenticateSurgeon('DEMO@VITACARE.AI', 'demo2025');
    expect(result.success).toBe(true);
    expect(result.surgeon).toBeDefined();
  });

  it('rejects wrong password', () => {
    const result = authenticateSurgeon('demo@vitacare.ai', 'wrongpass');
    expect(result.success).toBe(false);
    expect(result.surgeon).toBeUndefined();
  });

  it('rejects wrong email', () => {
    const result = authenticateSurgeon('admin@vitacare.ai', 'demo2025');
    expect(result.success).toBe(false);
    expect(result.surgeon).toBeUndefined();
  });

  it('rejects empty credentials', () => {
    const result = authenticateSurgeon('', '');
    expect(result.success).toBe(false);
  });

  it('password is case-sensitive', () => {
    const result = authenticateSurgeon('demo@vitacare.ai', 'Demo2025');
    expect(result.success).toBe(false);
  });
});

describe('DEMO_SURGEON', () => {
  it('has all required fields', () => {
    expect(DEMO_SURGEON.email).toBe('demo@vitacare.ai');
    expect(DEMO_SURGEON.password).toBe('demo2025');
    expect(DEMO_SURGEON.name).toBeTruthy();
    expect(DEMO_SURGEON.specialty).toBeTruthy();
  });
});
