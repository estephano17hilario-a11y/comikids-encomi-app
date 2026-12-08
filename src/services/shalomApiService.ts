import { Pedido, TallerConfig } from '../types/database.types';
import { extractShalomDni, extractShalomPhone, extractShalomOrigen } from '../utils/shalomExcelExporter';
import { resolveShalomAgencyDetails, isShalomOrderAereo } from '../utils/shalomAgencyResolver';
import { getApiBaseUrl } from '../config/api';
import { validateShalomPdfContent } from '../utils/shalomPdfValidator';
import { getDailyShalomPin } from '../utils/formatters';
import { Capacitor } from '@capacitor/core';
import { Filesystem, Directory } from '@capacitor/filesystem';
import { Share } from '@capacitor/share';

const SHALOM_API_KEY = import.meta.env.VITE_SHALOM_API_KEY || 'sk_qm4rm5ivepety4ausqnubkfegp4yr2lnqu3p4q55oc3v4yzw3oma';

export interface ShalomAuthCredentials {
  email: string;
  password?: string;
  sessionToken?: string;
}

export type ShalomDeclaracionJuradaCode =
  | 'ropa'
  | 'docs'
  | 'electro'
  | 'calzado'
  | 'repuestos'
  | 'juguetes'
  | 'cosmeticos'
  | 'herramientas';

export const SHALOM_DECLARACION_JURADA_OPTIONS: ReadonlyArray<{
  value: ShalomDeclaracionJuradaCode;
  label: string;
}> = [
  { value: 'ropa', label: 'Ropa (Uso personal)' },
  { value: 'docs', label: 'Documentos (Uso personal)' },
  { value: 'electro', label: 'Electrodomésticos (Uso personal)' },
  { value: 'calzado', label: 'Calzado (Uso personal)' },
  { value: 'repuestos', label: 'Repuestos (Uso personal)' },
  { value: 'juguetes', label: 'Juguetes (Uso personal)' },
  { value: 'cosmeticos', label: 'Cosméticos / Bisutería (Uso personal)' },
  { value: 'herramientas', label: 'Herramientas / Ferretería (Uso personal)' },
];

export interface ShalomOrderPayload {
  pedidoId: string;
  codigoSeguimiento: string;
  pickup_code?: string;
  aereo?: boolean;
  declaracion_jurada?: ShalomDeclaracionJuradaCode;
  destinyTerminalId?: number;
  agencyCode?: string;
  agencyOfficialName?: string;
  remitente: {
    nombre: string;
    documento: string;
    telefono: string;
    agenciaOrigen: string;
  };
  destinatario: {
    nombre: string;
    documento: string;
    telefono: string;
    agenciaDestino: string;
    direccionFisica?: string;
    destinyTerminalId?: number;
    agencyCode?: string;
  };
  paquete: {
    descripcion: string;
    cantidadBultos: number;
    tipoEnvio: 'PAGADO' | 'PAGO EN DESTINO';
  };
}

export interface ShalomDispatchResult {
  pedidoId: string;
  codigoSeguimiento: string;
  success: boolean;
  oseId?: string | number;
  guideNumber?: string;
  trackingCode?: string;
  errorMessage?: string;
  isRateLimit?: boolean;
  retryAfterSeconds?: number;
  labelPdfBase64?: string;
  pdfBase64?: string;
  customerPhone?: string;
  customerName?: string;
  agencyName?: string;
  agencyFullName?: string;
  terminalId?: number;
  pickupCode?: string;
  aereo?: boolean;
}

export function isShalomRateLimitError(errorMsg?: any): boolean {
  if (!errorMsg) return false;
  const msg = String(typeof errorMsg === 'string' ? errorMsg : JSON.stringify(errorMsg)).toLowerCase();
  return (
    msg.includes('too many') ||
    msg.includes('many calls') ||
    msg.includes('demasiadas llamadas') ||
    msg.includes('demasiadas solicitudes') ||
    msg.includes('demasiadas peticiones') ||
    msg.includes('espere') ||
    msg.includes('esperar') ||
    msg.includes('rate limit') ||
    msg.includes('límite') ||
    msg.includes('limite') ||
    msg.includes('429') ||
    msg.includes('quota') ||
    msg.includes('bloqueo de api') ||
    msg.includes('wait a moment')
  );
}


export interface ShalomTrackingMilestone {
  fecha?: string;
  completo?: boolean;
  cargueros?: string[];
  carguero?: string;
}

export interface ShalomTrackingStatusObj {
  registrado?: ShalomTrackingMilestone | null;
  origen?: ShalomTrackingMilestone | null;
  transito?: ShalomTrackingMilestone | null;
  demora?: ShalomTrackingMilestone | null;
  destino?: ShalomTrackingMilestone | null;
  entregado?: ShalomTrackingMilestone | null;
  reparto?: ShalomTrackingMilestone | null;
}

export interface ShalomTrackingResponse {
  detailed: boolean;
  degraded_reason?: string;
  order?: {
    ose_id?: number;
    numero_orden?: string;
    codigo_orden?: string;
    fecha_emision?: string;
    fecha_traslado?: string;
    tipo_pago?: string;
    estado_pago?: string;
    contenido?: string;
    monto?: string;
    entregado?: boolean;
    reparto?: boolean;
    aereo?: boolean;
    tiempo_llegada?: string;
    origen?: { id?: number; nombre?: string; abrebiatura?: string; departamento?: string; provincia?: string; distrito?: string };
    destino?: { id?: number; nombre?: string; abrebiatura?: string; departamento?: string; provincia?: string; distrito?: string };
    remitente?: { documento?: string; nombre?: string };
    destinatario?: { documento?: string; nombre?: string };
    comprobante?: { serie?: string; numero?: string; tipo?: string; tipo_pago?: string; estado_pago?: string; fecha?: string; hora?: string };
  };
  status?: ShalomTrackingStatusObj;
}

export interface ShalomProOrderItem {
  id: number;
  internal_id?: number;
  guia?: string;
  serie?: string;
  codigo?: string;
  pickup_code?: string;
  created_at?: string;
  updated_at?: string;
  shipping_date?: string;
  status?: number;
  payer?: string;
  aereo?: boolean;
  delivered?: boolean;
  paid?: boolean;
  origin?: { ter_id?: number; name?: string; address?: string; ubigeo?: string };
  destination?: { ter_id?: number; name?: string; address?: string; ubigeo?: string };
  sender?: { document?: string; name?: string; full_name?: string; phone?: number | string };
  receiver?: { document?: string; name?: string; last_name?: string; full_name?: string; phone?: number | string };
  items?: Array<{ id?: number; quantity?: number; weight?: number; product_name?: string; product_price?: number }>;
}

export interface ShalomTariffResponse {
  currency?: string;
  aereo?: boolean;
  breakdown?: {
    sobre?: number;
    caja_paquete_xxs?: number;
    caja_paquete_xs?: number;
    caja_paquete_s?: number;
    caja_paquete_m?: number;
    caja_paquete_l?: number;
    otra_medida?: number;
    [key: string]: number | undefined;
  };
  product?: { id: number; title: string; price: number };
}

export interface ShalomScannerNotification {
  id: string;
  pedidoId: string;
  empresaId: string;
  trackingCode: string;
  orderNumber: string;
  orderCode?: string;
  oseId?: string;
  clientName: string;
  clientDni: string;
  clientPhone: string;
  agencyName: string;
  pickupCode: string;
  arrivedAt?: string;
  notifiedAt: string;
  sentWithPhoto: boolean;
  senderInstance: string;
  brandName: string;
  status?: ShalomTrackingStatusObj;
}

export interface ShalomScannerStatus {
  empresaId: string;
  autoScanEnabled: boolean;
  intervalHours: number;
  microBatchSize: number;
  isRunning: boolean;
  nextScheduledRun: string | null;
  lastReport: any;
  recentNotifications: ShalomScannerNotification[];
}

export class ShalomApiService {
  private static buildAuthHeaders(auth?: ShalomAuthCredentials): Record<string, string> {
    const headers: Record<string, string> = {
      'X-API-Key': SHALOM_API_KEY,
    };
    if (auth?.email) headers['X-Shalom-Email'] = auth.email.trim();
    if (auth?.password) headers['X-Shalom-Password'] = auth.password;
    return headers;
  }

  /**
   * Estado de salud de la API upstream de Shalom
   */
  public static async getApiStatus(): Promise<{ status: string; overall?: string; raw?: any }> {
    try {
      const res = await fetch(`${getApiBaseUrl()}/shalom/status`);
      const data = await res.json().catch(() => ({}));
      return {
        status: data?.overall || data?.status || (res.ok ? 'operational' : 'degraded'),
        overall: data?.overall || data?.status,
        raw: data,
      };
    } catch {
      return { status: 'degraded' };
    }
  }

  /**
   * Lista órdenes en vivo desde Shalom Pro API (por estado/etapa/fechas)
   */
  public static async listLiveOrders(
    params: {
      state?: 'pending' | 'in_transit' | 'delivered';
      stage?: 'en_origen' | 'en_transito' | 'en_reparto' | 'en_destino';
      page?: number;
      per_page?: number;
      from?: string;
      to?: string;
      guia?: string;
      document_number?: string;
    },
    auth?: ShalomAuthCredentials
  ): Promise<{ success: boolean; orders: ShalomProOrderItem[]; meta?: any; error?: string }> {
    try {
      const qs = new URLSearchParams();
      if (params.state) qs.set('state', params.state);
      if (params.stage) qs.set('stage', params.stage);
      if (params.page) qs.set('page', String(params.page));
      if (params.per_page) qs.set('per_page', String(params.per_page));
      if (params.from) qs.set('from', params.from);
      if (params.to) qs.set('to', params.to);
      if (params.guia) qs.set('guia', params.guia);
      if (params.document_number) qs.set('document_number', params.document_number);

      const res = await fetch(`${getApiBaseUrl()}/shalom/orders?${qs.toString()}`, {
        headers: this.buildAuthHeaders(auth),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok || !data?.success) {
        return { success: false, orders: [], error: data?.error || 'Error listando órdenes Shalom Pro' };
      }
      return { success: true, orders: data.orders || [], meta: data.meta };
    } catch (err: any) {
      return { success: false, orders: [], error: err?.message || 'Error de red' };
    }
  }

  /**
   * Anula / borra una orden o preguía en Shalom Pro (solo si aún no fue recibida en agencia)
   */
  public static async deleteLiveOrder(
    orderId: number | string,
    auth?: ShalomAuthCredentials
  ): Promise<{ success: boolean; error?: string }> {
    try {
      const res = await fetch(`${getApiBaseUrl()}/shalom/orders/${encodeURIComponent(String(orderId))}`, {
        method: 'DELETE',
        headers: this.buildAuthHeaders(auth),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok || !data?.success) {
        return { success: false, error: data?.error || 'Shalom Pro rechazó la anulación.' };
      }
      return { success: true };
    } catch (err: any) {
      return { success: false, error: err?.message || 'Error de conexión' };
    }
  }

  /**
   * Rastreo en vivo individual por ose_id o (numero + codigo)
   */
  public static async trackOrder(
    params: { ose_id?: string | number; numero?: string; codigo?: string },
    auth?: ShalomAuthCredentials
  ): Promise<{ success: boolean; tracking?: ShalomTrackingResponse; error?: string }> {
    try {
      const qs = new URLSearchParams();
      if (params.numero && params.codigo) {
        qs.set('numero', params.numero.replace(/\D/g, ''));
        qs.set('codigo', params.codigo.trim().toUpperCase());
      } else if (params.ose_id) {
        qs.set('ose_id', String(params.ose_id));
      }
      const res = await fetch(`${getApiBaseUrl()}/shalom/tracking?${qs.toString()}`, {
        headers: this.buildAuthHeaders(auth),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok || !data?.success) {
        return { success: false, error: data?.error || 'No se pudo obtener el rastreo.' };
      }
      return { success: true, tracking: data.tracking };
    } catch (err: any) {
      return { success: false, error: err?.message || 'Error de red' };
    }
  }

  /**
   * Rastreo en lote (hasta 50 guías)
   */
  public static async trackOrdersBatch(
    items: Array<{ custom_id?: string; ose_id?: string; numero?: string; codigo?: string }>,
    auth?: ShalomAuthCredentials
  ): Promise<{ success: boolean; results?: any[]; summary?: any; error?: string }> {
    try {
      const res = await fetch(`${getApiBaseUrl()}/shalom/tracking/batch`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          ...this.buildAuthHeaders(auth),
        },
        body: JSON.stringify({ items }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok || !data?.success) {
        return { success: false, error: data?.error || 'Error en rastreo por lote' };
      }
      return { success: true, results: data.results || [], summary: data.summary };
    } catch (err: any) {
      return { success: false, error: err?.message || 'Error de conexión' };
    }
  }

  /**
   * Obtiene el enlace de Guía de Remisión Transportista (GRT)
   */
  public static async getTrackingGrt(
    oseId: string | number,
    capId: string,
    auth?: ShalomAuthCredentials
  ): Promise<{ success: boolean; enlace?: string; error?: string }> {
    try {
      const res = await fetch(
        `${getApiBaseUrl()}/shalom/tracking/${encodeURIComponent(String(oseId))}/grt?cap_id=${encodeURIComponent(capId)}`,
        { headers: this.buildAuthHeaders(auth) }
      );
      const data = await res.json().catch(() => ({}));
      if (!res.ok || !data?.success) {
        return { success: false, error: data?.error || 'GRT no disponible' };
      }
      return { success: true, enlace: data.enlace };
    } catch (err: any) {
      return { success: false, error: err?.message || 'Error de red' };
    }
  }

  /**
   * Cotizador oficial de tarifas Shalom Pro
   */
  public static async calculateTariff(
    payload: {
      origin_terminal_id: number;
      destiny_terminal_id: number;
      aereo?: boolean;
      product_id?: number;
      dimensions?: { weight_kg?: number; height_m?: number; length_m?: number; width_m?: number };
    },
    auth?: ShalomAuthCredentials
  ): Promise<{ success: boolean; tariff?: ShalomTariffResponse; error?: string }> {
    try {
      const res = await fetch(`${getApiBaseUrl()}/shalom/tariff/calculate`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          ...this.buildAuthHeaders(auth),
        },
        body: JSON.stringify(payload),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok || !data?.success) {
        return { success: false, error: data?.error || 'No se pudo cotizar esta ruta.' };
      }
      return { success: true, tariff: data.tariff };
    } catch (err: any) {
      return { success: false, error: err?.message || 'Error de conexión' };
    }
  }

  /**
   * Busca una persona registrada en Shalom Pro por DNI/RUC/CE
   */
  public static async searchPerson(
    document: string,
    type: 'DNI' | 'RUC' | 'CE' = 'DNI',
    auth?: ShalomAuthCredentials
  ): Promise<{ success: boolean; person?: any; error?: string }> {
    try {
      const qs = new URLSearchParams({ document: document.trim(), type });
      const res = await fetch(`${getApiBaseUrl()}/shalom/persons/search?${qs.toString()}`, {
        headers: this.buildAuthHeaders(auth),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok || !data?.success) {
        return { success: false, error: data?.error || 'Persona no encontrada en Shalom Pro.' };
      }
      return { success: true, person: data.person };
    } catch (err: any) {
      return { success: false, error: err?.message || 'Error de conexión' };
    }
  }

  /**
   * Busca agencias en vivo directamente en la API de Shalom
   */
  public static async searchAgenciesLive(query: string): Promise<{ success: boolean; items: any[]; error?: string }> {
    try {
      const res = await fetch(`${getApiBaseUrl()}/shalom/agencies/search?q=${encodeURIComponent(query)}&per_page=20`);
      const data = await res.json().catch(() => ({}));
      if (!res.ok || !data?.success) {
        return { success: false, items: [], error: data?.error || 'Error buscando agencias' };
      }
      return { success: true, items: data.items || [] };
    } catch (err: any) {
      return { success: false, items: [], error: err?.message || 'Error de red' };
    }
  }

  /**
   * Genera la foto PNG de constancia/prueba oficial de rastreo Shalom
   */
  public static async generateProofImage(payload: {
    brandName: string;
    clientName: string;
    clientDni?: string;
    agencyName: string;
    agencyAddress?: string;
    orderNumber: string;
    orderCode?: string;
    pickupCode?: string;
    status: ShalomTrackingStatusObj;
  }): Promise<{ success: boolean; dataUrl?: string; base64?: string; mimeType?: string; error?: string }> {
    try {
      const res = await fetch(`${getApiBaseUrl()}/shalom/proof-image`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(payload),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok || !data?.success) {
        return { success: false, error: data?.error || 'No se pudo generar la constancia.' };
      }
      return data;
    } catch (err: any) {
      return { success: false, error: err?.message || 'Error de red' };
    }
  }

  /**
   * Envía manualmente el aviso de WhatsApp "Listo para recoger" CON foto de prueba oficial
   */
  public static async sendManualPickupNotification(
    payload: {
      empresaId?: string;
      brandName?: string;
      pedidoId?: string;
      trackingCode?: string;
      orderNumber: string;
      orderCode?: string;
      oseId?: string;
      clientName: string;
      clientDni?: string;
      clientPhone: string;
      agencyName: string;
      agencyAddress?: string;
      pickupCode?: string;
      status?: ShalomTrackingStatusObj;
      preferredInstance?: string;
    },
    auth?: ShalomAuthCredentials
  ): Promise<{ success: boolean; sentWithPhoto?: boolean; senderInstance?: string; proofBase64?: string; error?: string }> {
    try {
      const res = await fetch(`${getApiBaseUrl()}/shalom/notify-pickup`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          ...this.buildAuthHeaders(auth),
        },
        body: JSON.stringify(payload),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok || !data?.success) {
        return { success: false, error: data?.error || 'No se pudo enviar el aviso por WhatsApp.' };
      }
      return data;
    } catch (err: any) {
      return { success: false, error: err?.message || 'Error de conexión' };
    }
  }

  /**
   * Consulta el estado del escáner automático cada 3 horas para una empresa API
   */
  public static async getScannerStatus(empresaId: string): Promise<{ success: boolean; scanner?: ShalomScannerStatus; error?: string }> {
    try {
      const res = await fetch(`${getApiBaseUrl()}/shalom/scanner/status?empresaId=${encodeURIComponent(empresaId)}`);
      const data = await res.json().catch(() => ({}));
      if (!res.ok || !data?.success) {
        return { success: false, error: data?.error || 'Error consultando escáner 3h' };
      }
      return { success: true, scanner: data.scanner };
    } catch (err: any) {
      return { success: false, error: err?.message || 'Error de red' };
    }
  }

  /**
   * Ejecuta un escaneo escalonado bajo demanda para una empresa API
   */
  public static async runScannerNow(empresaId: string): Promise<{ success: boolean; report?: any; error?: string }> {
    try {
      const res = await fetch(`${getApiBaseUrl()}/shalom/scanner/run`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ empresaId, forceFirstRun: true }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok || !data?.success) {
        return { success: false, error: data?.error || 'Error ejecutando escaneo' };
      }
      return { success: true, report: data.report };
    } catch (err: any) {
      return { success: false, error: err?.message || 'Error de conexión' };
    }
  }

  /**
   * Activa o pausa el escáner automático cada 3 horas para una empresa API
   */
  public static async setScannerAutoEnabled(
    empresaId: string,
    enabled: boolean
  ): Promise<{ success: boolean; scanner?: ShalomScannerStatus; error?: string }> {
    try {
      const res = await fetch(`${getApiBaseUrl()}/shalom/scanner/config`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ empresaId, enabled }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok || !data?.success) {
        return { success: false, error: data?.error || 'Error guardando configuración' };
      }
      return { success: true, scanner: data.scanner };
    } catch (err: any) {
      return { success: false, error: err?.message || 'Error de conexión' };
    }
  }
  /**
   * Prueba las credenciales de Shalom Pro a través del backend proxy (evita bloqueos de CORS en navegadores).
   */
  public static async testShalomAuth(credentials: ShalomAuthCredentials): Promise<{ valid: boolean; message: string; sessionToken?: string }> {
    if (!credentials.email || !credentials.password) {
      return { valid: false, message: 'Ingresa tu correo y contraseña de Shalom Pro.' };
    }

    try {
      const response = await fetch(`${getApiBaseUrl()}/shalom/auth/test`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({
          email: credentials.email.trim(),
          password: credentials.password,
          apiKey: SHALOM_API_KEY,
        }),
      });

      const data = await response.json().catch(() => ({}));

      if (response.ok && data?.valid) {
        return {
          valid: true,
          message: data.message || `Conexión exitosa con Shalom Pro (${credentials.email})`,
          sessionToken: data?.data?.session_token || data?.data?.token,
        };
      }

      return {
        valid: false,
        message: data?.message || 'Credenciales de Shalom Pro no válidas.',
      };
    } catch (err: any) {
      console.warn('[SHALOM PROXY AUTH WARN]', err);
      return {
        valid: false,
        message: 'No se pudo conectar con el servidor de autenticación. Verifica tu conexión.',
      };
    }
  }

  /**
   * Prepara el payload estandarizado para un pedido individual.
   */
  /**
   * Prepara el payload estandarizado para un pedido individual.
   * Resuelve de forma determinista la agencia de destino con el mismo extractor oficial de Excel.
   */
  public static buildOrderPayload(pedido: Pedido, tallerConfig: TallerConfig, pickupCode: string = getDailyShalomPin()): ShalomOrderPayload {
    const dni = extractShalomDni(pedido) || '00000000';
    const phone = extractShalomPhone(pedido) || '999999999';
    const agencyDetails = resolveShalomAgencyDetails(pedido.destino_detalle);
    const origen = extractShalomOrigen(tallerConfig);
    const clientName = pedido.usuario?.nombre_completo || 'CLIENTE';

    return {
      pedidoId: pedido.id,
      codigoSeguimiento: pedido.codigo_seguimiento,
      pickup_code: pickupCode,
      aereo: isShalomOrderAereo(pedido),
      destinyTerminalId: agencyDetails.terminalId,
      agencyCode: agencyDetails.code,
      agencyOfficialName: agencyDetails.officialDestination,
      remitente: {
        nombre: tallerConfig.nombre_taller || 'ENCOMI TALLER',
        documento: tallerConfig.ruc_dni || '20000000001',
        telefono: tallerConfig.celular_taller || '999999999',
        agenciaOrigen: origen,
      },
      destinatario: {
        nombre: clientName,
        documento: dni,
        telefono: phone,
        agenciaDestino: agencyDetails.officialDestination,
        destinyTerminalId: agencyDetails.terminalId,
        agencyCode: agencyDetails.code,
        direccionFisica: pedido.destino_detalle,
      },
      paquete: {
        descripcion: pedido.detalles_bordado || 'PRENDAS DE TEXTIL / ENCOMIENDA',
        cantidadBultos: 1,
        tipoEnvio: 'PAGADO',
      },
    };
  }

  /**
   * Registra una orden de envío en Shalom Pro vía API a través del proxy del backend (Anti-CORS).
   */
  public static async registerOrder(
    payload: ShalomOrderPayload,
    auth: ShalomAuthCredentials
  ): Promise<ShalomDispatchResult> {
    try {
      const agencyDetails = resolveShalomAgencyDetails({
        destino_detalle: payload.destinatario.direccionFisica || payload.destinatario.agenciaDestino,
        agencyCode: payload.agencyCode || payload.destinatario.agencyCode,
        agencyId: payload.destinyTerminalId || payload.destinatario.destinyTerminalId,
      });

      const isAereo = Boolean(payload.aereo);

      const orderBody = {
        pickup_code: payload.pickup_code || getDailyShalomPin(),
        aereo: isAereo,
        declaracion_jurada: payload.declaracion_jurada || 'ropa',
        destiny_terminal_id: agencyDetails.terminalId,
        destination_agency: agencyDetails.officialDestination,
        destination_agency_code: agencyDetails.code,
        destination_agency_full_name: agencyDetails.agencyName,
        sender: {
          name: payload.remitente.nombre,
          document_number: payload.remitente.documento,
          phone: payload.remitente.telefono,
          origin_agency: payload.remitente.agenciaOrigen,
        },
        receiver: {
          name: payload.destinatario.nombre,
          document_number: payload.destinatario.documento,
          phone: payload.destinatario.telefono,
          destination_agency: agencyDetails.officialDestination,
          destination_agency_code: agencyDetails.code,
          destiny_terminal_id: agencyDetails.terminalId,
          address: payload.destinatario.direccionFisica,
        },
        package: {
          description: payload.paquete.descripcion,
          pieces: payload.paquete.cantidadBultos,
          payment_type: payload.paquete.tipoEnvio,
          internal_code: payload.codigoSeguimiento,
        },
      };

      const response = await fetch(`${getApiBaseUrl()}/shalom/orders`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({
          order: orderBody,
          auth: {
            email: auth.email.trim(),
            password: auth.password,
            apiKey: SHALOM_API_KEY,
          },
        }),
      });

      const resJson = await response.json().catch(() => ({}));

      if (response.ok && resJson.success && resJson.data) {
        const rawData = resJson.data || {};
        const data = rawData.data || rawData.order || rawData;
        const oseId = data.ose_id || data.id || rawData.ose_id || rawData.id;
        const confirmedAgency = resJson.agency_official || resJson.agency_name || agencyDetails.officialDestination;
        const confirmedFullName = resJson.agency_full_name || agencyDetails.agencyName;

        if (!oseId) {
          return {
            pedidoId: payload.pedidoId,
            codigoSeguimiento: payload.codigoSeguimiento,
            success: false,
            errorMessage: 'Shalom Pro no confirmó la creación del paquete (no se recibió ID oficial). Revisa los datos de destino y remitente.',
            customerPhone: payload.destinatario.telefono,
            customerName: payload.destinatario.nombre,
            agencyName: confirmedAgency,
            agencyFullName: confirmedFullName,
            terminalId: agencyDetails.terminalId,
          };
        }

        const rawGuia = data.guia || data.guide_number || data.numero_guia || rawData.guia;
        // Solo asignar número de guía limpio sin prefijo V204- si es una guía real emitida, nunca 'SH-OK'
        const rawGuideResolved = rawGuia ? String(rawGuia) : (data.guide_number || data.numero_guia || '');
        const guideNumber = rawGuideResolved ? rawGuideResolved.replace(/\bV\d{3}[-_]\s*/gi, '').trim() : undefined;
        const trackingCode = data.codigo || data.tracking_code || data.codigo_rastreo || String(oseId);

        return {
          pedidoId: payload.pedidoId,
          codigoSeguimiento: payload.codigoSeguimiento,
          success: true,
          oseId: String(oseId),
          guideNumber,
          trackingCode,
          // CRÍTICO: La clave seleccionada en el recuadro por el usuario (payload.pickup_code) prevalece siempre
          pickupCode: (payload.pickup_code && String(payload.pickup_code).trim().replace(/\D/g, '').length === 4)
            ? String(payload.pickup_code).trim().replace(/\D/g, '').slice(0, 4)
            : ((data.pickup_code && String(data.pickup_code).trim().replace(/\D/g, '').length === 4 && String(data.pickup_code) !== String(data.codigo))
                ? String(data.pickup_code).trim().replace(/\D/g, '').slice(0, 4)
                : getDailyShalomPin()),
          customerName: payload.destinatario.nombre,
          agencyName: confirmedAgency,
          agencyFullName: confirmedFullName,
          terminalId: agencyDetails.terminalId,
          aereo: isAereo,
        };
      }

      const rawError = resJson?.error || resJson?.message || 'Error al registrar en Shalom Pro';
      const errorMsg = typeof rawError === 'string' ? rawError : (rawError?.message || JSON.stringify(rawError));
      const isRateLimit = Boolean(resJson?.is_rate_limit || isShalomRateLimitError(errorMsg));

      return {
        pedidoId: payload.pedidoId,
        codigoSeguimiento: payload.codigoSeguimiento,
        success: false,
        errorMessage: errorMsg,
        isRateLimit,
        retryAfterSeconds: resJson?.retry_after_seconds || (isRateLimit ? 55 : undefined),
        customerPhone: payload.destinatario.telefono,
        customerName: payload.destinatario.nombre,
        agencyName: agencyDetails.officialDestination,
        agencyFullName: agencyDetails.agencyName,
        terminalId: agencyDetails.terminalId,
        pickupCode: payload.pickup_code,
      };
    } catch (err: any) {
      const catchError = err?.response?.data?.message || err?.response?.data?.error || err?.message || 'Fallo de conexión al registrar con la API de Shalom';
      const safeCatchError = typeof catchError === 'string' ? catchError : JSON.stringify(catchError);
      const isRateLimit = isShalomRateLimitError(safeCatchError);

      return {
        pedidoId: payload.pedidoId,
        codigoSeguimiento: payload.codigoSeguimiento,
        success: false,
        errorMessage: safeCatchError,
        isRateLimit,
        retryAfterSeconds: isRateLimit ? 55 : undefined,
        customerPhone: payload.destinatario.telefono,
        customerName: payload.destinatario.nombre,
        agencyName: payload.destinatario.agenciaDestino,
        pickupCode: payload.pickup_code,
      };
    }
  }

  /**
   * Descarga el Rótulo Oficial con QR generado por Shalom a través del backend proxy.
   */
  public static async downloadLabelPdf(
    oseId: string | number,
    auth: ShalomAuthCredentials,
    fileName: string = `Rotulo_Shalom_${oseId}.pdf`
  ): Promise<void> {
    try {
      const response = await fetch(`${getApiBaseUrl()}/shalom/orders/${encodeURIComponent(String(oseId))}/label`, {
        method: 'GET',
        headers: {
          'X-API-Key': SHALOM_API_KEY,
          'X-Shalom-Email': auth.email.trim(),
          'X-Shalom-Password': auth.password || '',
        },
      });

      if (!response.ok) {
        throw new Error(`No se pudo obtener el PDF del ticket (HTTP ${response.status})`);
      }

      const blob = await response.blob();

      if (Capacitor.isNativePlatform()) {
        const reader = new FileReader();
        reader.readAsDataURL(blob);
        reader.onloadend = async () => {
          const base64Data = (reader.result as string).split(',')[1];
          const savedFile = await Filesystem.writeFile({
            path: fileName,
            data: base64Data,
            directory: Directory.Cache,
          });

          await Share.share({
            title: 'Ticket Oficial Shalom con QR',
            text: `Ticket de Envío Shalom Orden #${oseId}`,
            url: savedFile.uri,
            dialogTitle: 'Compartir o Imprimir Ticket Shalom',
          });
        };
      } else {
        const url = window.URL.createObjectURL(blob);
        const a = document.createElement('a');
        a.href = url;
        a.download = fileName;
        document.body.appendChild(a);
        a.click();
        window.URL.revokeObjectURL(url);
        document.body.removeChild(a);
      }
    } catch (err) {
      console.error('[SHALOM DOWNLOAD TICKET ERROR]', err);
      throw err;
    }
  }

  /**
   * Notifica a las clientas y actualiza sus etiquetas en WhatsApp Business tras el despacho.
   */
  public static async syncDispatchedWhatsApp(
    dispatchedOrders: Array<{
      phone: string;
      customerName: string;
      trackingCode: string;
      guideNumber: string;
      agencyName: string;
      orderCode: string;
      pdfBase64?: string;
      fileName?: string;
      pickupCode?: string;
    }>,
    pickupCode: string = getDailyShalomPin(),
    tenantId?: string
  ): Promise<{ success: boolean; notifiedCount: number; errors: any[]; error?: string }> {
    try {
      const response = await fetch(`${getApiBaseUrl()}/tenant/sync-dispatch-whatsapp`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({
          orders: dispatchedOrders,
          labelName: 'Despachando en Shalom',
          pickupCode,
          tenantId,
          instanceName: tenantId,
          subInstance: tenantId,
        }),
      });

      const data = await response.json().catch(() => ({}));
      if (!response.ok || !data.success) {
        return {
          success: false,
          notifiedCount: 0,
          error: data.error || 'No se pudo sincronizar por WhatsApp',
          errors: [data.error || 'Error en WhatsApp API'],
        };
      }

      return {
        success: true,
        notifiedCount: data.notifiedCount || dispatchedOrders.length,
        errors: data.errors || [],
      };
    } catch (err: any) {
      console.error('[WHATSAPP DISPATCH SYNC ERROR]', err);
      return {
        success: false,
        notifiedCount: 0,
        error: err.message,
        errors: [err.message],
      };
    }
  }

  /**
   * Envía los Tickets Oficiales POS de Shalom por WhatsApp a cada clienta al confirmar entrega.
   * Utiliza la sub-instancia Sub-QR afiliada a la cuenta de empresa actual.
   */
  public static async sendDeliveryVouchers(
    dispatchedOrders: Array<{
      phone: string;
      customerName: string;
      trackingCode: string;
      guideNumber: string;
      agencyName: string;
      orderCode?: string;
      pdfBase64?: string;
      fileName?: string;
      pickupCode?: string;
      dni?: string;
    }>,
    pickupCode: string = getDailyShalomPin(),
    tenantId?: string
  ): Promise<{ success: boolean; deliveredCount?: number; notifiedCount?: number; errors?: any[]; error?: string; results?: any[] }> {
    try {
      const response = await fetch(`${getApiBaseUrl()}/tenant/send-delivery-vouchers`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({
          orders: dispatchedOrders,
          pickupCode,
          tenantId,
          instanceName: tenantId,
          subInstance: tenantId,
        }),
      });

      const data = await response.json().catch(() => ({}));
      if (!response.ok || !data.success) {
        return {
          success: false,
          deliveredCount: 0,
          notifiedCount: 0,
          error: data.error || 'No se pudieron despachar las guías por WhatsApp',
          errors: [data.error || 'Error en WhatsApp API'],
          results: data.results || [],
        };
      }

      return {
        success: true,
        deliveredCount: data.deliveredCount || data.notifiedCount || dispatchedOrders.length,
        notifiedCount: data.deliveredCount || data.notifiedCount || dispatchedOrders.length,
        errors: data.errors || [],
        results: data.results || [],
      };
    } catch (err: any) {
      console.error('[WHATSAPP DELIVERY VOUCHERS ERROR]', err);
      return {
        success: false,
        deliveredCount: 0,
        notifiedCount: 0,
        error: err.message,
        errors: [err.message],
        results: [],
      };
    }
  }

  /**
   * Obtiene el Ticket Oficial POS (con Código QR y Precios Actualizados) en Base64.
   */
  public static async fetchLabelPdfBase64(
    oseId: number | string,
    auth?: ShalomAuthCredentials,
    clientContext?: { dni?: string; phone?: string; name?: string; guia?: string; orderDate?: string; internalCode?: string },
    onMetadata?: (meta: { pickupCode?: string; guia?: string; oseId?: string; shalomStatus?: string; docSource?: string; shalomAgency?: string; shalomCreatedAt?: string }) => void
  ): Promise<string | null> {
    return this.fetchVoucherPdfBase64(oseId, auth, clientContext, onMetadata);
  }


  /**
   * Obtiene el PDF del Ticket Oficial / Voucher (Formato Físico POS con QR) en Base64.
   * Con validación anti-guías antiguas y anti-falsos positivos.
   */
  public static async fetchVoucherPdfBase64(
    oseId: number | string,
    auth?: ShalomAuthCredentials,
    clientContext?: { dni?: string; phone?: string; name?: string; guia?: string; orderDate?: string; internalCode?: string; refresh?: boolean | string },
    onMetadata?: (meta: { pickupCode?: string; guia?: string; oseId?: string; shalomStatus?: string; docSource?: string; shalomAgency?: string; shalomCreatedAt?: string }) => void
  ): Promise<string | null> {
    try {
      const headers: Record<string, string> = {
        'X-API-Key': SHALOM_API_KEY,
      };
      if (auth?.email) headers['X-Shalom-Email'] = auth.email.trim();
      if (auth?.password) headers['X-Shalom-Password'] = auth.password;

      const qParams = new URLSearchParams();
      if (clientContext?.dni) qParams.set('dni', clientContext.dni);
      if (clientContext?.phone) qParams.set('phone', clientContext.phone);
      if (clientContext?.name) qParams.set('name', clientContext.name);
      if (clientContext?.guia) qParams.set('guia', clientContext.guia);
      if (clientContext?.orderDate) qParams.set('orderDate', clientContext.orderDate);
      if (clientContext?.internalCode) qParams.set('internalCode', clientContext.internalCode);
      if (clientContext?.refresh) qParams.set('refresh', '1');
      const qStr = qParams.toString() ? `?${qParams.toString()}` : '';

      const response = await fetch(`${getApiBaseUrl()}/shalom/orders/${encodeURIComponent(String(oseId))}/voucher${qStr}`, {
        headers,
      });


      if (!response.ok) return null;

      const contentType = response.headers.get('content-type') || '';
      if (!contentType.includes('application/pdf') && !contentType.includes('image/') && !contentType.includes('octet-stream')) {
        return null;
      }

      const livePin = response.headers.get('x-shalom-pickup-code') || response.headers.get('X-Shalom-Pickup-Code');
      const liveGuia = response.headers.get('x-shalom-guia') || response.headers.get('X-Shalom-Guia');
      const liveOseId = response.headers.get('x-shalom-ose-id') || response.headers.get('X-Shalom-Ose-Id');
      const returnedDni = response.headers.get('x-shalom-receiver-dni') || response.headers.get('X-Shalom-Receiver-Dni');
      const returnedNameRaw = response.headers.get('x-shalom-receiver-name') || response.headers.get('X-Shalom-Receiver-Name');
      const returnedName = returnedNameRaw ? decodeURIComponent(returnedNameRaw).toLowerCase() : '';
      const rawShalomStatus = response.headers.get('x-shalom-order-status') || response.headers.get('X-Shalom-Order-Status');
      const liveShalomStatus = rawShalomStatus ? decodeURIComponent(rawShalomStatus) : undefined;
      const liveDocSource = response.headers.get('x-shalom-doc-source') || response.headers.get('X-Shalom-Doc-Source') || undefined;
      const rawShalomAgency = response.headers.get('x-shalom-agency') || response.headers.get('X-Shalom-Agency');
      const liveShalomAgency = rawShalomAgency ? decodeURIComponent(rawShalomAgency) : undefined;
      const rawShalomCreatedAt = response.headers.get('x-shalom-created-at') || response.headers.get('X-Shalom-Created-At');
      const liveShalomCreatedAt = rawShalomCreatedAt ? decodeURIComponent(rawShalomCreatedAt) : undefined;

      // 1. Validar DNI con header de seguridad
      let dniMatchesOk = false;
      if (clientContext?.dni && clientContext.dni.length >= 6 && returnedDni && returnedDni !== 'DNI') {
        const cleanReqDni = clientContext.dni.replace(/\D/g, '');
        const cleanDoc = returnedDni.replace(/\D/g, '');
        if (cleanReqDni && cleanDoc) {
          if (cleanReqDni !== cleanDoc) {
            console.warn(`[SHALOM SECURITY LOCK] Rechazado comprobante de otra clienta. DNI Solicitado: ${cleanReqDni} vs DNI Comprobante: ${cleanDoc}`);
            return null;
          } else {
            dniMatchesOk = true;
          }
        }
      }

      // 2. Validar Nombre con header de seguridad (SOLO si NO hubo coincidencia exacta de DNI)
      if (!dniMatchesOk && clientContext?.name && returnedName) {
        const clientTokens = clientContext.name
          .toLowerCase()
          .replace(/[^a-zñáéíóú\s]/gi, '')
          .split(/\s+/)
          .filter(w => w.length >= 3 && !['clienta', 'cliente', 'destinatario', 'usuario', 'lima', 'peru'].includes(w));
        if (clientTokens.length > 0) {
          const hasMatchingToken = clientTokens.some(tok => returnedName.includes(tok));
          if (!hasMatchingToken) {
            console.warn(`[SHALOM SECURITY LOCK] Rechazado comprobante de otra clienta. Nombre solicitado: "${clientContext.name}" vs Nombre Comprobante: "${returnedName}"`);
            return null;
          }
        }
      }

      if (onMetadata && (livePin || liveGuia || liveOseId || liveShalomStatus || liveDocSource || liveShalomAgency)) {
        onMetadata({
          pickupCode: livePin || undefined,
          guia: liveGuia || undefined,
          oseId: liveOseId || undefined,
          shalomStatus: liveShalomStatus,
          docSource: liveDocSource,
          shalomAgency: liveShalomAgency,
          shalomCreatedAt: liveShalomCreatedAt,
        });
      }


      const blob = await response.blob();
      if (!blob || blob.size < 200) return null;

      const base64Data = await new Promise<string>((resolve) => {
        const reader = new FileReader();
        reader.onloadend = () => {
          const result = reader.result as string;
          const data = result.includes('base64,') ? result.split('base64,')[1] : result;
          if (data && (data.startsWith('JVBERi') || data.startsWith('/9j/') || data.startsWith('iVBOR') || data.startsWith('UklGR'))) {
            resolve(data);
          } else {
            resolve('');
          }
        };
        reader.onerror = () => resolve('');
        reader.readAsDataURL(blob);
      });

      if (!base64Data) return null;

      // Validación de contenido de stream PDF a nivel bancario
      if (clientContext) {
        const validation = validateShalomPdfContent(base64Data, clientContext);
        if (!validation.isValid) {
          console.warn(`[SHALOM SECURITY LOCK] Validación de stream fallida: ${validation.reason}`);
          return null;
        }
      }

      return base64Data;
    } catch {
      return null;
    }
  }


  /**
   * Descarga el PDF del Ticket Shalom Oficial (formato físico de agencia con QR).
   */
  public static async downloadVoucherPdf(
    oseId: number | string,
    auth: ShalomAuthCredentials,
    fileName: string = `Ticket_Shalom_${oseId}.pdf`,
    clientContext?: { dni?: string; phone?: string; name?: string; guia?: string }
  ): Promise<void> {
    try {
      const headers: Record<string, string> = {
        'X-API-Key': SHALOM_API_KEY,
      };
      if (auth?.email) headers['X-Shalom-Email'] = auth.email.trim();
      if (auth?.password) headers['X-Shalom-Password'] = auth.password;

      const qParams = new URLSearchParams();
      if (clientContext?.dni) qParams.set('dni', clientContext.dni);
      if (clientContext?.phone) qParams.set('phone', clientContext.phone);
      if (clientContext?.name) qParams.set('name', clientContext.name);
      if (clientContext?.guia) qParams.set('guia', clientContext.guia);
      const qStr = qParams.toString() ? `?${qParams.toString()}` : '';

      const response = await fetch(`${getApiBaseUrl()}/shalom/orders/${encodeURIComponent(String(oseId))}/voucher${qStr}`, {
        headers,
      });

      if (!response.ok) {
        throw new Error(`No se pudo obtener el PDF del ticket (HTTP ${response.status})`);
      }

      const blob = await response.blob();
      if (!blob || blob.size < 100) {
        throw new Error('El PDF recibido desde Shalom está vacío o no se generó aún.');
      }

      if (Capacitor.isNativePlatform()) {
        const reader = new FileReader();
        reader.readAsDataURL(blob);
        reader.onloadend = async () => {
          const base64Data = (reader.result as string).split(',')[1];
          const savedFile = await Filesystem.writeFile({
            path: fileName,
            data: base64Data,
            directory: Directory.Cache,
          });

          await Share.share({
            title: 'Ticket Oficial Shalom con QR',
            text: `Ticket de Envío Shalom`,
            url: savedFile.uri,
            dialogTitle: 'Compartir o Imprimir Ticket Shalom',
          });
        };
      } else {
        const blobUrl = URL.createObjectURL(blob);
        const link = document.createElement('a');
        link.href = blobUrl;
        link.download = fileName;
        link.target = '_blank';
        document.body.appendChild(link);
        link.click();
        document.body.removeChild(link);
        setTimeout(() => URL.revokeObjectURL(blobUrl), 15000);
      }
    } catch (err) {
      console.error('[SHALOM DOWNLOAD VOUCHER ERROR]', err);
      throw err;
    }
  }
}



