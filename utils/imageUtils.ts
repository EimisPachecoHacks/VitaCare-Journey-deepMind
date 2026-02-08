
/**
 * Image utility functions for compression, validation, and processing.
 */

const MAX_FILE_SIZE_MB = 10;
const MAX_DIMENSION = 2048;
const COMPRESSION_QUALITY = 0.85;
const ALLOWED_TYPES = ['image/jpeg', 'image/png', 'image/webp'];

export interface ImageValidationResult {
  valid: boolean;
  error?: string;
}

/**
 * Validates an image file for type, size, and basic sanity.
 */
export function validateImageFile(file: File): ImageValidationResult {
  if (!ALLOWED_TYPES.includes(file.type)) {
    return {
      valid: false,
      error: `Unsupported format: ${file.type}. Please use JPEG, PNG, or WebP.`,
    };
  }

  const sizeMB = file.size / (1024 * 1024);
  if (sizeMB > MAX_FILE_SIZE_MB) {
    return {
      valid: false,
      error: `File too large (${sizeMB.toFixed(1)}MB). Maximum is ${MAX_FILE_SIZE_MB}MB.`,
    };
  }

  return { valid: true };
}

/**
 * Compresses an image file by resizing (if oversized) and re-encoding as JPEG.
 * Returns a base64 data URL.
 */
export function compressImage(file: File, maxDimension = MAX_DIMENSION, quality = COMPRESSION_QUALITY): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onerror = () => reject(new Error('Failed to read file'));

    reader.onload = () => {
      const img = new Image();
      img.onerror = () => reject(new Error('Failed to decode image'));

      img.onload = () => {
        let { width, height } = img;

        // Only resize if dimensions exceed the max
        if (width > maxDimension || height > maxDimension) {
          const ratio = Math.min(maxDimension / width, maxDimension / height);
          width = Math.round(width * ratio);
          height = Math.round(height * ratio);
        }

        const canvas = document.createElement('canvas');
        canvas.width = width;
        canvas.height = height;

        const ctx = canvas.getContext('2d');
        if (!ctx) {
          reject(new Error('Canvas context unavailable'));
          return;
        }

        ctx.drawImage(img, 0, 0, width, height);

        // Use JPEG for compression efficiency; original PNGs with alpha will lose transparency
        const compressed = canvas.toDataURL('image/jpeg', quality);
        resolve(compressed);
      };

      img.src = reader.result as string;
    };

    reader.readAsDataURL(file);
  });
}

/**
 * Validates patient age input.
 */
export function validateAge(age: number | undefined): ImageValidationResult {
  if (age === undefined || isNaN(age)) {
    return { valid: false, error: 'Age is required.' };
  }
  if (age < 16 || age > 100) {
    return { valid: false, error: 'Age must be between 16 and 100.' };
  }
  return { valid: true };
}
