/**
 * Fields that contain sensitive data and should be masked in logs
 */
const SENSITIVE_FIELDS = [
  'email',
  'phone',
  'value',
  'password',
  'secret',
  'token',
  'apiSecret',
  'apiKey',
  'authorization',
  'iban',
];

/**
 * Mask value for redacted fields
 */
const REDACTED = '[REDACTED]';

function isSensitiveKey(key: string): boolean {
  const lower = key.toLowerCase();
  return SENSITIVE_FIELDS.some((field) => lower.includes(field.toLowerCase()));
}

function redactValue(value: unknown, seen: WeakSet<object>): unknown {
  if (value === null || typeof value !== 'object') {
    return value;
  }

  if (seen.has(value)) {
    return '[Circular]';
  }
  seen.add(value);

  if (Array.isArray(value)) {
    return value.map((item) => redactValue(item, seen));
  }

  return Object.fromEntries(
    Object.entries(value as Record<string, unknown>).map(([key, entryValue]) => [
      key,
      isSensitiveKey(key) ? REDACTED : redactValue(entryValue, seen),
    ])
  );
}

/**
 * Base error class for all Shopier SDK errors.
 * All custom errors extend this class.
 */
export class ShopierError extends Error {
  readonly code: string;
  readonly details?: Record<string, unknown>;

  constructor(message: string, code: string, details?: Record<string, unknown>) {
    super(message);
    this.name = 'ShopierError';
    this.code = code;
    this.details = details;

    // Maintains proper stack trace for where error was thrown (only in V8)
    if (Error.captureStackTrace) {
      Error.captureStackTrace(this, this.constructor);
    }

    // Set the prototype explicitly for proper instanceof checks
    Object.setPrototypeOf(this, new.target.prototype);
  }

  /**
   * Returns error details with sensitive fields masked recursively.
   * Use this method for logging in production environments.
   *
   * Masked fields: email, phone, value, password, secret, token, apiSecret, apiKey, authorization
   *
   * @returns Sanitized details object or undefined if no details exist
   */
  getSafeDetails(): Record<string, unknown> | undefined {
    if (!this.details) {
      return undefined;
    }

    return redactValue(this.details, new WeakSet<object>()) as Record<string, unknown>;
  }

  /**
   * Returns a safe JSON representation for logging.
   * Includes message, code, and sanitized details.
   *
   * @returns Safe-to-log object representation
   */
  toSafeJSON(): Record<string, unknown> {
    return {
      name: this.name,
      message: this.message,
      code: this.code,
      details: this.getSafeDetails(),
    };
  }
}
