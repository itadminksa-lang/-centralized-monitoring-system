/**
 * QR Delivery Sign-Off URL & Image Generator Helpers
 *
 * Generates cryptographic public branch receipt URLs (`?deliver_token=<token>`)
 * and rasterizes scannable QR codes using the `qrcode` library.
 */

import QRCode from 'qrcode';

export function buildDeliverySignOffUrl(
  deliveryToken?: string | null,
  originOverride?: string
): string | null {
  const token = typeof deliveryToken === 'string' ? deliveryToken.trim() : '';
  if (!token) return null;

  const base =
    originOverride ||
    (typeof window !== 'undefined' && window.location?.origin
      ? window.location.origin
      : 'https://ops-console.local');

  return `${base}/?deliver_token=${encodeURIComponent(token)}`;
}

export async function generateDeliveryQrDataUrl(
  signOffUrl: string | null
): Promise<string | null> {
  if (!signOffUrl) return null;
  try {
    return await QRCode.toDataURL(signOffUrl, {
      width: 240,
      margin: 1,
      errorCorrectionLevel: 'M',
      color: {
        dark: '#0f172a',
        light: '#ffffff',
      },
    });
  } catch {
    return null;
  }
}
