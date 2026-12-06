/**
 * Validates and normalizes an Indian 10-digit mobile phone number without silently
 * truncating arbitrary >10 digit inputs.
 * Accepts:
 * - 10 digits (e.g. "9898783215")
 * - 11 digits with leading '0' (e.g. "09898783215")
 * - 12 digits with leading '91' (e.g. "919898783215" or "+91 98987 83215")
 */
export function normalizeIndianPhone(input: string): { valid: boolean; phone: string; error?: string } {
  const trimmed = (input || '').trim();
  if (!trimmed) {
    return { valid: false, phone: '', error: 'Phone number is required' };
  }

  // Reject letters or unexpected symbols (allow digits, spaces, hyphens, parentheses, optional leading +)
  if (/[^0-9\s+\-()]/.test(trimmed)) {
    return {
      valid: false,
      phone: '',
      error: 'Phone number can only contain digits (no letters or special characters)'
    };
  }

  const digits = trimmed.replace(/\D/g, '');
  if (digits.length === 10) {
    return { valid: true, phone: digits };
  }
  if (digits.length === 11 && digits.startsWith('0')) {
    return { valid: true, phone: digits.slice(1) };
  }
  if (digits.length === 12 && digits.startsWith('91')) {
    return { valid: true, phone: digits.slice(2) };
  }

  return {
    valid: false,
    phone: '',
    error: `Mobile phone number must be exactly 10 digits (got ${digits.length} digits).`
  };
}
