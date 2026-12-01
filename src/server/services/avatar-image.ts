import sharp, { type Metadata } from 'sharp';
import { AppError } from '../domain/errors.js';

/**
 * Procesamiento de la foto de perfil (pedido del dueño, 2026-12-01): imagen, GIF, foto animada o
 * los fotogramas de un video corto que el navegador tomó (hasta 5 s, sin sonido).
 *
 * Nada se guarda tal como llega:
 * 1. Los primeros bytes deben ser de JPEG, PNG, GIF o WebP (nunca SVG, HTML ni un archivo
 *    disfrazado con otra extensión).
 * 2. `sharp` solo puede leer esos cuatro formatos (el resto de sus lectores queda bloqueado en todo
 *    el proceso: SVG, TIFF, PDF, HEIF…).
 * 3. La imagen se decodifica con límites de píxeles y de fotogramas, se recorta a un cuadrado y se
 *    vuelve a codificar como WebP: los metadatos (EXIF, ubicación GPS, XMP) no pasan y un archivo
 *    «políglota» no sobrevive.
 */

sharp.block({ operation: ['VipsForeignLoad'] });
sharp.unblock({
  operation: [
    'VipsForeignLoadJpegBuffer',
    'VipsForeignLoadPngBuffer',
    'VipsForeignLoadNsgifBuffer',
    'VipsForeignLoadWebpBuffer',
  ],
});
// Un hilo por imagen y sin caché de operaciones: el plan gratuito de Render tiene poca memoria.
sharp.concurrency(1);
sharp.cache(false);

export const AVATAR_SIZE = 256;
const FALLBACK_SIZE = 192;
/** Bytes del archivo original (GIF animado o imagen ya reducida por el navegador). */
export const AVATAR_INPUT_MAX_BYTES = 3 * 1024 * 1024;
/** Cada fotograma del video, ya reducido por el navegador. */
export const AVATAR_FRAME_MAX_BYTES = 96 * 1024;
export const AVATAR_MAX_FRAMES = 40;
/** La foto final (WebP): con más, se reintenta a 192 px y luego se rechaza. */
export const AVATAR_OUTPUT_MAX_BYTES = 900 * 1024;
/** Fotogramas de un GIF o WebP animado. */
const INPUT_MAX_PAGES = 150;
/** Píxeles de entrada (todos los fotogramas): frena las «bombas» de descompresión. */
const INPUT_MAX_PIXELS = 40_000_000;
const FRAME_MAX_PIXELS = 1_000_000;

export interface ProcessedAvatar {
  bytes: Buffer;
  animated: boolean;
  frames: number;
}

export const invalidImage = () =>
  new AppError(
    'VALIDATION_ERROR',
    400,
    'No pudimos leer ese archivo. Usa una foto JPG, PNG, WebP o GIF, o un video corto.',
  );
export const tooLarge = () =>
  new AppError(
    'PAYLOAD_TOO_LARGE',
    413,
    'La foto es demasiado pesada. Prueba con un GIF más corto o una imagen más pequeña.',
  );

/** Formato por los primeros bytes (la extensión y el tipo que dice el navegador no cuentan). */
export function sniffImage(bytes: Buffer): 'jpeg' | 'png' | 'gif' | 'webp' | null {
  if (bytes.length >= 3 && bytes[0] === 0xff && bytes[1] === 0xd8 && bytes[2] === 0xff)
    return 'jpeg';
  if (
    bytes.length >= 8 &&
    bytes.subarray(0, 8).equals(Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]))
  )
    return 'png';
  if (bytes.length >= 6 && /^GIF8[79]a$/.test(bytes.subarray(0, 6).toString('latin1')))
    return 'gif';
  if (
    bytes.length >= 12 &&
    bytes.subarray(0, 4).toString('latin1') === 'RIFF' &&
    bytes.subarray(8, 12).toString('latin1') === 'WEBP'
  )
    return 'webp';
  return null;
}

async function metadataOf(bytes: Buffer, maxPixels: number): Promise<Metadata> {
  if (!sniffImage(bytes)) throw invalidImage();
  try {
    return await sharp(bytes, { animated: true, limitInputPixels: maxPixels }).metadata();
  } catch {
    throw invalidImage();
  }
}

async function withinLimit(encodeAt: (size: number, quality: number) => Promise<Buffer>) {
  for (const [size, quality] of [
    [AVATAR_SIZE, 80],
    [FALLBACK_SIZE, 64],
  ] as const) {
    const bytes = await encodeAt(size, quality);
    if (bytes.length <= AVATAR_OUTPUT_MAX_BYTES) return bytes;
  }
  throw tooLarge();
}

/** Una imagen: JPEG o PNG (quieta) o GIF / WebP (quieta o animada). */
export async function processAvatarImage(input: Buffer): Promise<ProcessedAvatar> {
  if (input.length > AVATAR_INPUT_MAX_BYTES) throw tooLarge();
  const meta = await metadataOf(input, INPUT_MAX_PIXELS);
  const frames = meta.pages ?? 1;
  if (frames > INPUT_MAX_PAGES) throw tooLarge();
  const animated = frames > 1;
  try {
    const bytes = await withinLimit((size, quality) => {
      const base = sharp(input, { animated, limitInputPixels: INPUT_MAX_PIXELS });
      // Una foto quieta se endereza según su orientación EXIF (luego el EXIF se descarta).
      return (animated ? base : base.rotate())
        .resize(size, size, { fit: 'cover', position: 'centre' })
        .webp({ quality, effort: 4, ...(animated ? { loop: 0 } : {}) })
        .toBuffer();
    });
    return { bytes, animated, frames };
  } catch (err) {
    if (err instanceof AppError) throw err;
    throw invalidImage();
  }
}

/**
 * Fotogramas de un video (el navegador los toma, sin sonido): cada uno se recorta al cuadrado y
 * se unen en una imagen animada. Se recorta antes de unir: recortar la imagen ya unida la deja
 * quieta.
 */
export async function processAvatarFrames(
  inputs: Buffer[],
  delayMs: number,
): Promise<ProcessedAvatar> {
  if (inputs.length < 2 || inputs.length > AVATAR_MAX_FRAMES) throw invalidImage();
  for (const frame of inputs) {
    if (frame.length > AVATAR_FRAME_MAX_BYTES) throw tooLarge();
    const meta = await metadataOf(frame, FRAME_MAX_PIXELS);
    if ((meta.pages ?? 1) > 1) throw invalidImage();
  }
  try {
    const bytes = await withinLimit(async (size, quality) => {
      const squares = await Promise.all(
        inputs.map((frame) =>
          sharp(frame, { limitInputPixels: FRAME_MAX_PIXELS })
            .resize(size, size, { fit: 'cover', position: 'centre' })
            .png()
            .toBuffer(),
        ),
      );
      return sharp(squares, { join: { animated: true } })
        .webp({ quality, effort: 4, loop: 0, delay: squares.map(() => delayMs) })
        .toBuffer();
    });
    return { bytes, animated: true, frames: inputs.length };
  } catch (err) {
    if (err instanceof AppError) throw err;
    throw invalidImage();
  }
}
