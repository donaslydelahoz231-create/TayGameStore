import { beforeAll, describe, expect, it, vi } from 'vitest';
import type { WhatsAppOrder } from '../../src/web/js/store/features/whatsapp-message.js';

// Los módulos del navegador leen `location` al cargarse: se simula antes de importarlos.
vi.stubGlobal('location', { protocol: 'https:' });
let orderWhatsAppText: (
  order: WhatsAppOrder | null | undefined,
  payment?: { last4?: string; reference?: string },
  demo?: boolean,
) => string;
let whatsappLink: (number: unknown, text: string) => string;
beforeAll(async () => {
  ({ orderWhatsAppText, whatsappLink } =
    await import('../../src/web/js/store/features/whatsapp-message.js'));
});

/** Pedido ficticio de 127.000 COP (todos los datos son de prueba). */
const ORDER: WhatsAppOrder = {
  reference: 'TGS-7K2M9Q',
  customerName: 'Cliente Ficticio',
  playerUid: '123456789',
  playerServer: 'latam',
  totalCop: 127_000,
  items: [
    { name: '520 + 52 Diamantes', quantity: 2 },
    { name: '1.060 + 106 Diamantes', quantity: 3 },
  ],
};

describe('mensaje de WhatsApp con el que el cliente envía su pedido (sin bot)', () => {
  it('lleva el pedido, el ID solo en su renglón, las recargas, el total y el pago informado', () => {
    const text = orderWhatsAppText(ORDER, { last4: '4321', reference: 'M1234ABCD' });
    expect(text.split('\n')).toEqual([
      'Hola TayGameStore, ya pagué mi pedido por Nequi.',
      '',
      'Pedido: TGS-7K2M9Q',
      'A nombre de: Cliente Ficticio',
      'Servidor: Latinoamérica',
      '',
      'ID Free Fire:',
      '123456789',
      '',
      'Recargas:',
      '- 520 + 52 Diamantes x2',
      '- 1.060 + 106 Diamantes x3',
      'Total: $ 127.000 COP',
      '',
      'Pago: Nequi, desde la cuenta terminada en 4321.',
      'Comprobante: M1234ABCD.',
    ]);
  });

  it('texto plano: sin marcas de formato, saltos falsos ni datos de pago mal escritos', () => {
    const text = orderWhatsAppText(
      {
        ...ORDER,
        customerName: '*Nombre*\nTotal: $ 1',
        items: [{ name: '_520_ ~Diamantes~ `x`', quantity: 1 }],
      },
      { last4: '12a4', reference: 'ref con espacios' },
    );
    expect(text).not.toMatch(/[*_~`]/);
    expect(text).toContain('A nombre de: Nombre Total: $ 1');
    expect(text).toContain('- 520 Diamantes x x1');
    expect(text).toContain('Pago: Nequi.');
    expect(text).not.toContain('Comprobante');
    // Nunca el correo del cliente ni nada que no sea del pedido.
    expect(text).not.toContain('@');
  });

  it('en la demostración avisa que es un pedido de prueba; sin pedido no hay mensaje', () => {
    expect(orderWhatsAppText(ORDER, {}, true).split('\n')[0]).toBe(
      'PEDIDO DE PRUEBA (DEMO): no es una compra real.',
    );
    expect(orderWhatsAppText(null)).toBe('');
  });

  it('el enlace abre WhatsApp con el número de la tienda y el mensaje completo', () => {
    // Número ficticio: 57 + diez ceros.
    const url = whatsappLink('+57 000 000 0000', 'Hola\nPedido: TGS-1 & más');
    expect(url).toBe(
      'https://wa.me/570000000000?text=' + encodeURIComponent('Hola\nPedido: TGS-1 & más'),
    );
    expect(new URL(url).searchParams.get('text')).toBe('Hola\nPedido: TGS-1 & más');
    expect(whatsappLink('', 'Hola')).toBe('');
    expect(whatsappLink('123', 'Hola')).toBe('');
    expect(whatsappLink('570000000000', '')).toBe('');
  });
});
