import { describe, it, expect } from 'vitest';
import { validateImageFile, validateAge } from '../utils/imageUtils';

// Helper to create a mock File
function createMockFile(name: string, size: number, type: string): File {
  const buffer = new ArrayBuffer(size);
  return new File([buffer], name, { type });
}

describe('validateImageFile', () => {
  it('accepts valid JPEG files', () => {
    const file = createMockFile('photo.jpg', 1024 * 1024, 'image/jpeg');
    const result = validateImageFile(file);
    expect(result.valid).toBe(true);
    expect(result.error).toBeUndefined();
  });

  it('accepts valid PNG files', () => {
    const file = createMockFile('photo.png', 2 * 1024 * 1024, 'image/png');
    const result = validateImageFile(file);
    expect(result.valid).toBe(true);
  });

  it('accepts valid WebP files', () => {
    const file = createMockFile('photo.webp', 500 * 1024, 'image/webp');
    const result = validateImageFile(file);
    expect(result.valid).toBe(true);
  });

  it('rejects unsupported file types', () => {
    const file = createMockFile('doc.pdf', 1024, 'application/pdf');
    const result = validateImageFile(file);
    expect(result.valid).toBe(false);
    expect(result.error).toContain('Unsupported format');
    expect(result.error).toContain('application/pdf');
  });

  it('rejects GIF files', () => {
    const file = createMockFile('anim.gif', 1024, 'image/gif');
    const result = validateImageFile(file);
    expect(result.valid).toBe(false);
    expect(result.error).toContain('Unsupported format');
  });

  it('rejects files larger than 10MB', () => {
    const file = createMockFile('huge.jpg', 11 * 1024 * 1024, 'image/jpeg');
    const result = validateImageFile(file);
    expect(result.valid).toBe(false);
    expect(result.error).toContain('too large');
    expect(result.error).toContain('10MB');
  });

  it('accepts files exactly at 10MB', () => {
    const file = createMockFile('exact.jpg', 10 * 1024 * 1024, 'image/jpeg');
    const result = validateImageFile(file);
    expect(result.valid).toBe(true);
  });

  it('accepts very small files', () => {
    const file = createMockFile('tiny.jpg', 100, 'image/jpeg');
    const result = validateImageFile(file);
    expect(result.valid).toBe(true);
  });
});

describe('validateAge', () => {
  it('accepts age 16 (minimum)', () => {
    expect(validateAge(16)).toEqual({ valid: true });
  });

  it('accepts age 100 (maximum)', () => {
    expect(validateAge(100)).toEqual({ valid: true });
  });

  it('accepts age 45 (typical)', () => {
    expect(validateAge(45)).toEqual({ valid: true });
  });

  it('rejects age 15 (below minimum)', () => {
    const result = validateAge(15);
    expect(result.valid).toBe(false);
    expect(result.error).toContain('between 16 and 100');
  });

  it('rejects age 101 (above maximum)', () => {
    const result = validateAge(101);
    expect(result.valid).toBe(false);
    expect(result.error).toContain('between 16 and 100');
  });

  it('rejects age 0', () => {
    const result = validateAge(0);
    expect(result.valid).toBe(false);
  });

  it('rejects negative age', () => {
    const result = validateAge(-5);
    expect(result.valid).toBe(false);
  });

  it('rejects undefined', () => {
    const result = validateAge(undefined);
    expect(result.valid).toBe(false);
    expect(result.error).toContain('required');
  });

  it('rejects NaN', () => {
    const result = validateAge(NaN);
    expect(result.valid).toBe(false);
    expect(result.error).toContain('required');
  });
});
