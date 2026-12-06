/**
 * Validates and normalizes an Indian 10-digit mobile phone number without silently
 * truncating arbitrary >10 digit inputs.
 */
export function parsePhoneInput(input: string): {
  cleanPhone: string;
  digitsCount: number;
  hasInvalidChars: boolean;
  isValid: boolean;
  error?: string;
} {
  const trimmed = (input || '').trim();
  const hasInvalidChars = /[^0-9\s+\-()]/.test(trimmed);
  const digits = trimmed.replace(/\D/g, '');

  if (hasInvalidChars) {
    return {
      cleanPhone: digits,
      digitsCount: digits.length,
      hasInvalidChars: true,
      isValid: false,
      error: 'Phone number can only contain digits (0-9).'
    };
  }

  let normalized = digits;
  if (digits.length === 11 && digits.startsWith('0')) {
    normalized = digits.slice(1);
  } else if (digits.length === 12 && digits.startsWith('91')) {
    normalized = digits.slice(2);
  }

  if (normalized.length !== 10) {
    return {
      cleanPhone: normalized,
      digitsCount: digits.length,
      hasInvalidChars: false,
      isValid: false,
      error: digits.length > 10
        ? `Mobile phone number must be 10 digits (entered ${digits.length} digits).`
        : `Mobile phone number must be 10 digits (currently ${digits.length} digits).`
    };
  }

  return {
    cleanPhone: normalized,
    digitsCount: 10,
    hasInvalidChars: false,
    isValid: true
  };
}
