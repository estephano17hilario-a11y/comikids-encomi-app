/**
 * Utilidades oficiales para formato de guías WhatsApp y declaración jurada de Shalom API Perú.
 */

export const SHALOM_DECLARACION_JURADA_VALID_CODES = [
  'docs',
  'ropa',
  'electro',
  'calzado',
  'repuestos',
  'juguetes',
  'cosmeticos',
  'herramientas',
] as const;

export type ShalomDeclaracionJuradaCode = (typeof SHALOM_DECLARACION_JURADA_VALID_CODES)[number];

export const SHALOM_DECLARACION_JURADA_LABELS: Record<ShalomDeclaracionJuradaCode, string> = {
  docs: 'Documentos (Uso personal)',
  ropa: 'Ropa (Uso personal)',
  electro: 'Electrodomésticos (Uso personal)',
  calzado: 'Calzado (Uso personal)',
  repuestos: 'Repuestos (Uso personal)',
  juguetes: 'Juguetes (Uso personal)',
  cosmeticos: 'Cosméticos / Bisutería (Uso personal)',
  herramientas: 'Herramientas / Ferretería (Uso personal)',
};

/**
 * Normaliza y valida el campo `declaracion_jurada` para Shalom API Perú.
 * Bloquea automáticamente los códigos eliminados por Shalom (`art`, `merc`) y los
 * mapea de forma segura a `ropa` (predeterminado válido) para evitar rechazos de API.
 */
export function normalizeShalomDeclaracionJurada(raw?: string | null): ShalomDeclaracionJuradaCode {
  const cleaned = String(raw || '')
    .trim()
    .toLowerCase()
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '');

  if (!cleaned) return 'ropa';

  if ((SHALOM_DECLARACION_JURADA_VALID_CODES as readonly string[]).includes(cleaned)) {
    return cleaned as ShalomDeclaracionJuradaCode;
  }

  // Soportar también envío por nombre completo (ej: "Ropa (Uso personal)", "Cosméticos / Bisutería (Uso personal)")
  if (cleaned.includes('doc')) return 'docs';
  if (cleaned.includes('ropa') || cleaned.includes('prenda') || cleaned.includes('textil') || cleaned.includes('pijama')) return 'ropa';
  if (cleaned.includes('electro')) return 'electro';
  if (cleaned.includes('calzado') || cleaned.includes('zapato') || cleaned.includes('zapatilla')) return 'calzado';
  if (cleaned.includes('repuesto')) return 'repuestos';
  if (cleaned.includes('juguete')) return 'juguetes';
  if (cleaned.includes('cosmet') || cleaned.includes('bisuteria') || cleaned.includes('maquillaje')) return 'cosmeticos';
  if (cleaned.includes('herramienta') || cleaned.includes('ferreteria')) return 'herramientas';

  // Códigos legacy eliminados por Shalom ('art', 'merc', 'articulos de uso personal', etc.) -> fallback seguro 'ropa'
  return 'ropa';
}

/**
 * Extrae una etiqueta corta y clara de la agencia Shalom para mensajes WhatsApp.
 */
export function formatShortShalomAgency(raw?: string | null): string {
  const s = String(raw || '').trim();
  if (!s) return 'Agencia Shalom';

  let clean = s
    .replace(/^Agencia Shalom:\s*/i, '')
    .replace(/\s*\(DNI\/CE[^)]*\)/gi, '')
    .replace(/\s*\(DNI[^)]*\)/gi, '')
    .replace(/\s*\(Tel:[^)]*\)/gi, '')
    .replace(/\s*\(MODALIDAD:\s*A[EÉ]REO\)/gi, '')
    .replace(/\s*\(✈️\s*Env[ií]o\s*A[eé]reo\)/gi, '')
    .trim();

  const dashIdx = clean.indexOf(' – ');
  if (dashIdx > 8) {
    clean = clean.slice(0, dashIdx).trim();
  }

  return clean.slice(0, 80) || 'Agencia Shalom';
}

/**
 * Quita el prefijo de serie interno de Shalom (ej. "V204-" o "V204_") del número de guía o nombre de archivo.
 */
export function stripShalomSeriePrefix(raw?: string | null): string {
  return String(raw || '')
    .trim()
    .replace(/\bV\d{3}[-_]\s*/gi, '')
    .replace(/^[-_\s]+|[-_\s]+$/g, '')
    .replace(/_{2,}/g, '_')
    .trim();
}

/**
 * Construye un nombre de archivo PDF limpio para la guía de Shalom sin el prefijo V204.
 */
export function buildCleanShalomGuideFileName(params: {
  fileName?: string | null;
  customerName?: string | null;
  guideNumber?: string | null;
  fallbackId?: string | null;
}): string {
  const existing = String(params.fileName || '').trim();
  if (existing) {
    const cleaned = existing
      .replace(/[_-]?V\d{3}[_-]?/gi, '_')
      .replace(/_{2,}/g, '_')
      .replace(/_\.pdf$/i, '.pdf')
      .replace(/^_/, '');
    if (cleaned && cleaned.toLowerCase().endsWith('.pdf')) {
      return cleaned;
    }
  }

  const safeName = String(params.customerName || 'Cliente')
    .trim()
    .replace(/[^a-zA-Z0-9áéíóúÁÉÍÓÚñÑ]+/g, '_')
    .replace(/^_+|_+$/g, '')
    .slice(0, 35) || 'Cliente';
  const cleanGuide = stripShalomSeriePrefix(params.guideNumber);
  const suffix = cleanGuide && cleanGuide !== 'S/G' && !cleanGuide.startsWith('SH-')
    ? cleanGuide.replace(/[^a-zA-Z0-9-]+/g, '')
    : String(params.fallbackId || '').replace(/[^a-zA-Z0-9-]+/g, '');

  return suffix ? `Guia_Shalom_${safeName}_${suffix}.pdf` : `Guia_Shalom_${safeName}.pdf`;
}

/**
 * Construye el mensaje corto, claro y estructurado para entregar la guía oficial de Shalom por WhatsApp.
 * Empieza con flechas arriba apuntando al archivo PDF adjunto, seguido del título GUÍA DE SHALOM y más flechas.
 */
export function buildShalomGuideWhatsAppCaption(params: {
  customerName?: string | null;
  guideNumber?: string | null;
  pickupCode?: string | null;
  agencyName?: string | null;
}): string {
  const name = (params.customerName || 'clienta').trim();
  const guide = stripShalomSeriePrefix(params.guideNumber) || 'Oficial';
  const pin = (params.pickupCode || '0808').trim();
  const agency = formatShortShalomAgency(params.agencyName);

  return [
    `⬆️⬆️⬆️⬆️⬆️⬆️⬆️`,
    `📄 *GUÍA DE SHALOM*`,
    `⬆️⬆️⬆️⬆️⬆️⬆️⬆️`,
    ``,
    `Hola *${name}* 👋`,
    `Tu pedido ya fue dejado en *Shalom* ✅`,
    ``,
    `🔑 *CLAVE:* *${pin}*`,
    `📋 *GUÍA:* ${guide}`,
    `📍 *AGENCIA:* ${agency}`,
    ``,
    `🔍 Rastreo: https://rastrea.shalom.pe`,
    `🪪 _Retira con DNI físico + clave._`,
  ].join('\n');
}
