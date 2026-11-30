/** Tipos de whatsapp-message.js (para las pruebas en TypeScript). */
export interface WhatsAppOrder {
  reference: string;
  customerName?: string;
  playerUid: string;
  playerServer?: string | null;
  totalCop: number;
  items?: { name: string; quantity: number }[];
}

export function orderWhatsAppText(
  order: WhatsAppOrder | null | undefined,
  payment?: { last4?: string; reference?: string },
  demo?: boolean,
): string;
export function whatsappLink(number: unknown, text: string): string;
