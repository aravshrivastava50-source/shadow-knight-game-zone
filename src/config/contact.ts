export const SUPPORT_CONTACT = {
  whatsappDisplay: '+91 98765 43210',
  whatsappDigits: '919876543210',
  whatsappBaseUrl: 'https://wa.me/919876543210',
  brandName: 'Shadow Knight Game Zone',
} as const;

export function sanitizeWhatsAppDigits(phoneNumber?: string): string {
  const raw = (phoneNumber ?? '').trim();
  if (!raw) return SUPPORT_CONTACT.whatsappDigits;

  // Handle full wa.me or whatsapp URLs if provided in portal_settings/config
  const waMatch = raw.match(/wa\.me\/([0-9]+)/i);
  if (waMatch?.[1]) {
    return waMatch[1];
  }

  const digits = raw.replace(/[^0-9]/g, '');
  return digits.length >= 6 ? digits : SUPPORT_CONTACT.whatsappDigits;
}

export function buildSupportWhatsAppUrl(customMessage?: string, dynamicNumber?: string): string {
  const defaultMsg =
    'Hello Shadow Knight Game Zone Team, I would like to inquire about Shadow Knight Game Zone or submit an original game.';
  const raw = (dynamicNumber ?? '').trim();
  if (raw.startsWith('https://wa.me/') || raw.startsWith('https://api.whatsapp.com/')) {
    const separator = raw.includes('?') ? '&' : '?';
    return customMessage ? `${raw}${separator}text=${encodeURIComponent(customMessage)}` : raw;
  }
  const digits = sanitizeWhatsAppDigits(dynamicNumber);
  return `https://wa.me/${digits}?text=${encodeURIComponent(customMessage ?? defaultMsg)}`;
}
