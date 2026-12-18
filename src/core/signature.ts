import { createHmac, timingSafeEqual } from 'crypto';

/**
 * Generates an HMAC-SHA256 signature encoded in base64.
 * @param secret - The API secret key
 * @param data - The data to sign
 * @returns Base64-encoded HMAC-SHA256 signature
 */
export function generateSignature(secret: string, data: string): string {
  const hmac = createHmac('sha256', secret);
  hmac.update(data);
  return hmac.digest('base64');
}

/**
 * Verifies if a signature matches the expected signature for the given data.
 * Uses constant-time comparison to prevent timing attacks.
 * @param secret - The API secret key
 * @param data - The data that was signed
 * @param signature - The signature to verify
 * @returns True if the signature is valid, false otherwise
 */
export function verifySignature(secret: string, data: string, signature: string): boolean {
  const expectedSignature = generateSignature(secret, data);

  // Use constant-time comparison to prevent timing attacks
  try {
    const expectedBuffer = Buffer.from(expectedSignature, 'utf8');
    const signatureBuffer = Buffer.from(signature, 'utf8');

    // Lengths must match for timingSafeEqual
    if (expectedBuffer.length !== signatureBuffer.length) {
      return false;
    }

    return timingSafeEqual(expectedBuffer, signatureBuffer);
  } catch {
    return false;
  }
}
