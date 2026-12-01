import sharp from 'sharp';
import { describe, expect, it } from 'vitest';
import {
  AVATAR_SIZE,
  processAvatarFrames,
  processAvatarImage,
  sniffImage,
} from '../../src/server/services/avatar-image.js';

/**
 * Foto de perfil: nada se guarda tal como llega. Solo JPEG, PNG, GIF o WebP por su contenido,
 * recortada a 256 px y vuelta a codificar como WebP sin metadatos.
 */

const solid = (width: number, height: number, background: string) =>
  sharp({ create: { width, height, channels: 3, background } });

describe('foto de perfil: formato por contenido', () => {
  it('reconoce JPEG, PNG, GIF y WebP por sus primeros bytes', async () => {
    expect(sniffImage(await solid(8, 8, '#f00').jpeg().toBuffer())).toBe('jpeg');
    expect(sniffImage(await solid(8, 8, '#f00').png().toBuffer())).toBe('png');
    expect(sniffImage(await solid(8, 8, '#f00').gif().toBuffer())).toBe('gif');
    expect(sniffImage(await solid(8, 8, '#f00').webp().toBuffer())).toBe('webp');
  });

  it('rechaza SVG, HTML, texto, TIFF y archivos vacíos aunque digan ser imagen', async () => {
    const svg = Buffer.from(
      '<svg xmlns="http://www.w3.org/2000/svg" width="8" height="8"><script>alert(1)</script></svg>',
    );
    const html = Buffer.from('<!doctype html><script>alert(1)</script>');
    const tiff = await solid(8, 8, '#000').tiff().toBuffer();
    for (const bytes of [svg, html, Buffer.from('hola'), tiff, Buffer.alloc(0)]) {
      expect(sniffImage(bytes)).toBeNull();
      await expect(processAvatarImage(bytes)).rejects.toMatchObject({ statusCode: 400 });
    }
  });

  it('un archivo con cabecera PNG y contenido basura no pasa', async () => {
    const fake = Buffer.concat([
      Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]),
      Buffer.from('<script>alert(1)</script>'.repeat(20)),
    ]);
    await expect(processAvatarImage(fake)).rejects.toMatchObject({ statusCode: 400 });
  });
});

describe('foto de perfil: se vuelve a codificar', () => {
  it('una foto quieta sale como WebP de 256 × 256 y sin EXIF', async () => {
    const jpeg = await solid(800, 600, '#3a7')
      .jpeg()
      .withMetadata({ exif: { IFD0: { Artist: 'Nombre Ficticio', Copyright: 'privado' } } })
      .toBuffer();
    expect((await sharp(jpeg).metadata()).exif).toBeDefined();
    const out = await processAvatarImage(jpeg);
    const meta = await sharp(out.bytes).metadata();
    expect(out.animated).toBe(false);
    expect(meta.format).toBe('webp');
    expect([meta.width, meta.height]).toEqual([AVATAR_SIZE, AVATAR_SIZE]);
    expect(meta.exif).toBeUndefined();
    expect(meta.xmp).toBeUndefined();
  });

  it('un GIF animado sigue animado (mismos fotogramas y tiempos)', async () => {
    const frames = await Promise.all(
      ['#f00', '#0f0', '#00f'].map((c) => solid(320, 200, c).png().toBuffer()),
    );
    const gif = await sharp(frames, { join: { animated: true } })
      .gif({ delay: [200, 200, 200], loop: 0 })
      .toBuffer();
    const out = await processAvatarImage(gif);
    const meta = await sharp(out.bytes, { animated: true }).metadata();
    expect(out.animated).toBe(true);
    expect(meta.format).toBe('webp');
    expect(meta.pages).toBe(3);
    expect(meta.width).toBe(AVATAR_SIZE);
    expect(meta.pageHeight).toBe(AVATAR_SIZE);
    expect(meta.delay).toEqual([200, 200, 200]);
  });

  it('los fotogramas de un video se unen en una imagen animada', async () => {
    const frames = await Promise.all(
      ['#f00', '#ff0', '#0ff', '#f0f'].map((c) => solid(640, 360, c).jpeg().toBuffer()),
    );
    const out = await processAvatarFrames(frames, 150);
    const meta = await sharp(out.bytes, { animated: true }).metadata();
    expect(out.animated).toBe(true);
    expect(meta.pages).toBe(4);
    expect(meta.pageHeight).toBe(AVATAR_SIZE);
    expect(meta.delay).toEqual([150, 150, 150, 150]);
  });

  it('un fotograma que no es imagen o que ya es animado invalida el video', async () => {
    const ok = await solid(64, 64, '#123').jpeg().toBuffer();
    const gif = await sharp(
      [await solid(8, 8, '#f00').png().toBuffer(), await solid(8, 8, '#0f0').png().toBuffer()],
      { join: { animated: true } },
    )
      .gif()
      .toBuffer();
    await expect(processAvatarFrames([ok, Buffer.from('<svg/>')], 100)).rejects.toMatchObject({
      statusCode: 400,
    });
    await expect(processAvatarFrames([ok, gif], 100)).rejects.toMatchObject({ statusCode: 400 });
    await expect(processAvatarFrames([ok], 100)).rejects.toMatchObject({ statusCode: 400 });
  });

  it('una imagen gigante (bomba de descompresión) se rechaza', async () => {
    const huge = await sharp({
      create: { width: 9000, height: 9000, channels: 3, background: '#000' },
    })
      .png({ compressionLevel: 9 })
      .toBuffer();
    await expect(processAvatarImage(huge)).rejects.toMatchObject({ statusCode: 400 });
  });
});
