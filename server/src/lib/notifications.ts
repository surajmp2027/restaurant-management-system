/**
 * Builds WhatsApp deep links and optionally dispatches Twilio SMS/WhatsApp messages
 * when TWILIO_ACCOUNT_SID, TWILIO_AUTH_TOKEN, and TWILIO_FROM_NUMBER are configured.
 */

export function normalizeGuestPhone(phone: string): string {
  const digits = String(phone || '').replace(/[^\d+]/g, '');
  if (!digits) return '';
  if (digits.startsWith('+')) return digits.slice(1);
  if (digits.length === 10) return `91${digits}`;
  return digits;
}

export function buildWhatsAppLink(phone: string, message: string): string {
  const normalized = normalizeGuestPhone(phone);
  if (!normalized) return '';
  return `https://wa.me/${normalized}?text=${encodeURIComponent(message)}`;
}

export interface DispatchNotificationResult {
  channel: 'twilio-sms' | 'twilio-whatsapp' | 'whatsapp-link';
  sent: boolean;
  whatsappUrl: string;
  detail: string;
}

export async function dispatchGuestNotification(
  phone: string,
  message: string,
  preferChannel: 'whatsapp' | 'sms' = 'whatsapp',
): Promise<DispatchNotificationResult> {
  const normalized = normalizeGuestPhone(phone);
  const whatsappUrl = buildWhatsAppLink(phone, message);
  if (!normalized) {
    return {
      channel: 'whatsapp-link',
      sent: false,
      whatsappUrl: '',
      detail: 'Guest phone number is missing.',
    };
  }

  const sid = process.env.TWILIO_ACCOUNT_SID;
  const token = process.env.TWILIO_AUTH_TOKEN;
  const from = process.env.TWILIO_FROM_NUMBER;

  if (sid && token && from) {
    const isWhatsApp = preferChannel === 'whatsapp' && from.startsWith('whatsapp:');
    const to = isWhatsApp ? `whatsapp:+${normalized}` : `+${normalized}`;
    const body = new URLSearchParams({ To: to, From: from, Body: message });
    try {
      const response = await fetch(
        `https://api.twilio.com/2010-04-01/Accounts/${encodeURIComponent(sid)}/Messages.json`,
        {
          method: 'POST',
          headers: {
            Authorization: `Basic ${Buffer.from(`${sid}:${token}`).toString('base64')}`,
            'Content-Type': 'application/x-www-form-urlencoded',
          },
          body: body.toString(),
        },
      );
      if (response.ok) {
        return {
          channel: isWhatsApp ? 'twilio-whatsapp' : 'twilio-sms',
          sent: true,
          whatsappUrl,
          detail: `Delivered via ${isWhatsApp ? 'Twilio WhatsApp' : 'Twilio SMS'}`,
        };
      }
    } catch {
      // Fall back to WhatsApp deep link below
    }
  }

  return {
    channel: 'whatsapp-link',
    sent: false,
    whatsappUrl,
    detail: 'Ready to send via WhatsApp Web/App link.',
  };
}
