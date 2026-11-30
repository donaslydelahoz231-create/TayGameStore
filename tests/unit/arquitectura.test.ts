import { readdirSync, readFileSync } from 'node:fs';
import { dirname, join, relative, resolve, sep } from 'node:path';
import { describe, expect, it } from 'vitest';

/**
 * Reglas de dependencias de la arquitectura (docs/ARQUITECTURA.md, §4). Una prueba de «aptitud»:
 * la arquitectura no queda solo escrita, la verifica cada ejecución de las pruebas y de la CI.
 *
 * Las capas solo dependen hacia adentro: los detalles (HTTP, base de datos, integraciones)
 * dependen del dominio y nunca al revés. Las excepciones que ya existían están en DEUDA_CONOCIDA
 * con su motivo: la lista solo puede achicarse (trinquete). Si una dependencia de la lista
 * desaparece, la prueba pide quitarla; si aparece una nueva prohibida, falla.
 */

type Capa =
  | 'raiz'
  | 'cli'
  | 'config'
  | 'db'
  | 'domain'
  | 'http'
  | 'integrations'
  | 'lib'
  | 'modules'
  | 'plugins'
  | 'services'
  | 'shared'
  | 'web';

/** De qué capas puede depender cada una (además de sí misma). */
const PERMITIDAS: Record<Capa, readonly Capa[] | 'todas'> = {
  // Raíz de composición (app.ts, bootstrap.ts, index.ts…) y herramientas de operación: arman todo.
  raiz: 'todas',
  cli: 'todas',
  // Entrada HTTP: rutas que validan, llaman a servicios y responden. Reciben los adaptadores
  // inyectados, así que conocen los tipos de los puertos (integrations).
  modules: ['services', 'http', 'plugins', 'integrations', 'domain', 'config', 'lib', 'shared'],
  http: ['services', 'plugins', 'domain', 'config', 'lib', 'shared'],
  plugins: ['services', 'domain', 'config', 'lib', 'shared'],
  // Aplicación: casos de uso y transacciones. Acceden a datos con Drizzle (db) y a lo externo solo
  // por puertos (integrations). Nunca a la capa HTTP.
  services: ['domain', 'db', 'integrations', 'config', 'lib', 'shared'],
  // Adaptadores hacia afuera (Mercado Pago, Google, hoja, WhatsApp…): implementan puertos.
  integrations: ['domain', 'config', 'lib', 'shared'],
  // Persistencia: tablas y CHECK a partir del vocabulario del dominio.
  db: ['domain', 'config', 'lib', 'shared'],
  config: ['domain', 'lib', 'shared'],
  // Núcleo: reglas puras, sin base de datos, HTTP ni proveedores.
  domain: ['lib', 'shared'],
  lib: ['shared'],
  shared: [],
  // El navegador nunca importa código del servidor.
  web: ['shared'],
};

/** Paquetes externos que una capa no puede usar (aislamiento del núcleo y de la aplicación). */
const PAQUETES_PROHIBIDOS: Partial<Record<Capa, readonly string[]>> = {
  domain: ['fastify', 'drizzle-orm', 'pg', 'zod'],
  services: ['fastify'],
  web: ['fastify', 'drizzle-orm', 'pg'],
};

/**
 * Deuda conocida: dependencias que rompen las reglas y se corregirán (docs/ARQUITECTURA.md, §11).
 * Formato: «archivo -> capa o paquete». Solo se quitan entradas, nunca se agregan.
 */
const DEUDA_CONOCIDA: Record<string, string> = {
  // D1: el error de aplicación ya vive en domain/errors.ts; estos dos archivos se actualizan al
  // publicar el cambio del panel de administración (no se tocan antes para no mezclar cambios).
  'server/services/auth.ts -> plugins': 'D1',
  'server/services/social.ts -> plugins': 'D1',
  // D2: el tipo SocialProvider debe venir de domain/vocabulary.ts (mismo motivo que D1).
  'server/modules/auth/routes.ts -> db': 'D2',
  // D3: la configuración valida la URL de Green-API con la función del adaptador.
  'server/config/env.ts -> integrations': 'D3',
};

const RAIZ = resolve(import.meta.dirname, '../../src');

function archivos(dir: string): string[] {
  return readdirSync(dir, { withFileTypes: true }).flatMap((entry) => {
    const path = join(dir, entry.name);
    if (entry.isDirectory()) return archivos(path);
    return /\.(ts|js)$/.test(entry.name) && !entry.name.endsWith('.d.ts') ? [path] : [];
  });
}

function capaDe(path: string): Capa | undefined {
  const partes = relative(RAIZ, path).split(sep);
  if (partes[0] === 'shared') return 'shared';
  if (partes[0] === 'web') return 'web';
  if (partes[0] !== 'server') return undefined;
  if (partes.length === 2) return 'raiz';
  const capa = partes[1];
  return capa && capa in PERMITIDAS ? (capa as Capa) : undefined;
}

/** Importaciones estáticas, reexportaciones, solo por efecto e import() dinámicos con texto fijo. */
function importaciones(codigo: string): string[] {
  const encontradas: string[] = [];
  const patrones = [
    /(?:import|export)\s[^'"]*?from\s*['"]([^'"]+)['"]/g,
    /import\(\s*['"]([^'"]+)['"]\s*\)/g,
    // Importación solo por efecto: import './modulo.js';
    /(?:^|\n)\s*import\s+['"]([^'"]+)['"]/g,
  ];
  for (const patron of patrones) {
    for (const match of codigo.matchAll(patron)) if (match[1]) encontradas.push(match[1]);
  }
  return encontradas;
}

function paqueteDe(spec: string): string {
  const partes = spec.split('/');
  return spec.startsWith('@') ? partes.slice(0, 2).join('/') : (partes[0] ?? spec);
}

function analizar(): string[] {
  const violaciones = new Set<string>();
  const fuentes = [
    ...archivos(join(RAIZ, 'server')),
    ...archivos(join(RAIZ, 'shared')),
    ...archivos(join(RAIZ, 'web')),
  ];
  for (const archivo of fuentes) {
    const origen = capaDe(archivo);
    if (!origen) continue;
    const nombre = relative(RAIZ, archivo).split(sep).join('/');
    for (const spec of importaciones(readFileSync(archivo, 'utf8'))) {
      if (spec.startsWith('.')) {
        const destino = capaDe(resolve(dirname(archivo), spec));
        const permitidas = PERMITIDAS[origen];
        if (!destino || destino === origen || permitidas === 'todas') continue;
        if (!permitidas.includes(destino)) violaciones.add(`${nombre} -> ${destino}`);
      } else {
        const paquete = paqueteDe(spec);
        if (PAQUETES_PROHIBIDOS[origen]?.includes(paquete))
          violaciones.add(`${nombre} -> ${paquete}`);
      }
    }
  }
  return [...violaciones].sort();
}

describe('arquitectura: reglas de dependencias entre capas', () => {
  const violaciones = analizar();

  it('ninguna dependencia nueva rompe las reglas (las capas dependen hacia adentro)', () => {
    const nuevas = violaciones.filter((v) => !(v in DEUDA_CONOCIDA));
    expect(nuevas, 'Dependencia prohibida: ver docs/ARQUITECTURA.md §4').toEqual([]);
  });

  it('la deuda conocida solo se achica: lo ya corregido sale de la lista', () => {
    const corregidas = Object.keys(DEUDA_CONOCIDA).filter((v) => !violaciones.includes(v));
    expect(corregidas, 'Ya no existe: quítala de DEUDA_CONOCIDA').toEqual([]);
  });

  it('el dominio no depende de la base de datos, de HTTP ni de proveedores', () => {
    expect(violaciones.filter((v) => v.startsWith('server/domain/'))).toEqual([]);
  });

  it('el navegador no importa código del servidor', () => {
    expect(violaciones.filter((v) => v.startsWith('web/'))).toEqual([]);
  });

  it('el análisis encuentra el código (no pasa en vacío)', () => {
    const total = archivos(join(RAIZ, 'server')).length;
    expect(total).toBeGreaterThan(80);
  });
});
