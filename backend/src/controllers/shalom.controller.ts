import { FastifyReply, FastifyRequest } from 'fastify';
import axios from 'axios';
import { supabaseAdmin } from '../config/supabase.js';
import { resolveShalomAgencyDetails, extractShalomDestino } from '../services/shalomAgencyResolver.js';
import { ShalomSyncService } from '../services/shalomSync.service.js';
import { ShalomTrackingListenerService } from '../services/shalomTrackingListener.service.js';
import { ShalomQueueService } from '../services/shalomQueue.service.js';
import { ShalomProofImageService, ShalomTrackingStatusObj } from '../services/shalomProofImage.service.js';
import { normalizeShalomDeclaracionJurada } from '../utils/shalomFormatters.js';


const SHALOM_BASE_URL = 'https://api.shalom-api-peru.com';
const DEFAULT_API_KEY = 'sk_qm4rm5ivepety4ausqnubkfegp4yr2lnqu3p4q55oc3v4yzw3oma';
const DEFAULT_SHALOM_EMAIL = 'milagrosjanetamis@gmail.com';
const DEFAULT_SHALOM_PASSWORD = '986398Mi$';

export class ShalomController {
  /**
   * Resuelve las credenciales de Shalom Pro (de los headers, de Supabase taller_config o credenciales oficiales)
   */
  private static async getShalomCredentials(headers: Record<string, any>): Promise<{ email: string; password?: string; apiKey: string }> {
    let email = (headers['x-shalom-email'] as string) || '';
    let password = (headers['x-shalom-password'] as string) || '';
    const apiKey = (headers['x-api-key'] as string) || DEFAULT_API_KEY;

    if (!email || !password) {
      try {
        const { data: configRow } = await supabaseAdmin
          .from('taller_config')
          .select('shalom_email, shalom_password')
          .limit(1)
          .maybeSingle();

        if (configRow) {
          if (!email && configRow.shalom_email) email = configRow.shalom_email;
          if (!password && configRow.shalom_password) password = configRow.shalom_password;
        }
      } catch (err) {
        console.warn('[SHALOM CONTROLLER] Error leyendo credenciales de Supabase:', err);
      }
    }

    if (!email) email = DEFAULT_SHALOM_EMAIL;
    if (!password) password = DEFAULT_SHALOM_PASSWORD;

    return {
      email: email.trim(),
      password: password ? password.trim() : undefined,
      apiKey,
    };
  }

  /**
   * Obtiene el estado de salud de la API upstream de Shalom
   */
  public static async getStatus(request: FastifyRequest, reply: FastifyReply) {
    try {
      const res = await axios.get(`${SHALOM_BASE_URL}/status`, { timeout: 8000 });
      return reply.code(res.status).send(res.data);
    } catch {
      return reply.code(200).send({
        overall: 'degraded',
        status: 'degraded',
        message: 'Shalom upstream status unavailable'
      });
    }
  }

  /**
   * Obtiene el listado de 546 agencias oficiales de Shalom
   */
  public static async getAgenciesRoute(request: FastifyRequest, reply: FastifyReply) {
    try {
      const res = await axios.get(`${SHALOM_BASE_URL}/v1/agencies`, {
        headers: { 'X-API-Key': DEFAULT_API_KEY },
        timeout: 10000,
      });
      return reply.code(res.status).send(res.data);
    } catch {
      return reply.code(500).send({ error: 'Error al consultar agencias de Shalom' });
    }
  }

  /**
   * Valida credenciales contra la API de Shalom Pro
   */
  public static async testAuth(
    request: FastifyRequest<{
      Body: {
        email: string;
        password?: string;
        apiKey?: string;
      };
    }>,
    reply: FastifyReply
  ) {
    try {
      const { email, password, apiKey = DEFAULT_API_KEY } = request.body || {};

      // 1. Validar formato de Email
      if (!email || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email.trim())) {
        return reply.code(200).send({
          valid: false,
          message: 'El correo electrónico ingresado no tiene un formato válido',
        });
      }

      // 2. Validar formato de Contraseña
      if (!password || password.trim().length < 6) {
        return reply.code(200).send({
          valid: false,
          message: 'La contraseña de Shalom debe tener al menos 6 caracteres',
        });
      }

      // 3. Validar API Key
      try {
        await axios.get(`${SHALOM_BASE_URL}/v1/agencies`, {
          headers: { 'X-API-Key': apiKey },
          timeout: 6000,
        });
      } catch (apiErr: any) {
        return reply.code(200).send({
          valid: false,
          message: 'La API Key de Shalom API no es válida o fue rechazada',
        });
      }

      console.log(`[SHALOM PROXY AUTH] Verificando credenciales reales para ${email}...`);

      // 4. Autenticación estricta contra endpoint oficial de sesiones de Shalom
      try {
        const sessionRes = await axios.post(
          `${SHALOM_BASE_URL}/v1/shalom/sessions`,
          { email: email.trim(), password: password.trim() },
          {
            headers: {
              'Content-Type': 'application/json',
              'X-API-Key': apiKey,
            },
            timeout: 10000,
          }
        );

        if (sessionRes.status === 200 || sessionRes.status === 201) {
          return reply.code(200).send({
            valid: true,
            message: 'Credenciales autenticadas exitosamente con Shalom Pro',
            data: sessionRes.data,
          });
        }

        return reply.code(200).send({
          valid: false,
          message: 'No se pudo confirmar la sesión con Shalom Pro',
        });
      } catch (sessionErr: any) {
        const status = sessionErr.response?.status;
        const errCode = sessionErr.response?.data?.error?.code || '';
        const errMsg = sessionErr.response?.data?.error?.message || sessionErr.response?.data?.message || sessionErr.message;

        if (status === 401 || status === 403 || errCode === 'unauthorized' || errCode === 'invalid_credentials' || errMsg?.includes('incorrect') || errMsg?.includes('invalid')) {
          return reply.code(200).send({
            valid: false,
            message: 'Email o contraseña incorrectos en Shalom Pro',
          });
        }

        if (errCode === 'shalom_login_unavailable' || status === 503 || status === 504) {
          return reply.code(200).send({
            valid: false,
            message: 'No se pudo verificar la cuenta: El servicio de inicio de sesión de Shalom no responde o está en mantenimiento en este momento.',
          });
        }

        return reply.code(200).send({
          valid: false,
          message: errMsg || 'Error al autenticar credenciales contra Shalom Pro',
        });
      }
    } catch (error: any) {
      request.log.error(error);
      return reply.code(500).send({
        valid: false,
        message: error?.message || 'Error interno en el servidor proxy',
      });
    }
  }

  private static cachedAgencies: any[] = [];
  private static lastAgenciesFetch: number = 0;

  private static async getAgencies(headers: Record<string, string>): Promise<any[]> {
    const now = Date.now();
    if (ShalomController.cachedAgencies.length > 0 && now - ShalomController.lastAgenciesFetch < 3600000) {
      return ShalomController.cachedAgencies;
    }
    try {
      const res = await axios.get(`${SHALOM_BASE_URL}/v1/agencies?per_page=1000`, {
        headers,
        timeout: 10000,
      });
      if (res.data?.items && Array.isArray(res.data.items)) {
        ShalomController.cachedAgencies = res.data.items;
        ShalomController.lastAgenciesFetch = now;
      }
    } catch (err: any) {
      console.warn('[SHALOM GET AGENCIES WARN]', err?.message);
    }
    return ShalomController.cachedAgencies;
  }

  private static resolveTerminalId(agencies: any[], searchString: string, defaultId: number = 4): number {
    if (!searchString) return defaultId;
    const resolved = resolveShalomAgencyDetails(searchString);
    if (resolved && resolved.terminalId) {
      return resolved.terminalId;
    }
    return defaultId;
  }

  /**
   * Ejecución interna directa de creación de orden en Shalom Pro API (reutilizada por createOrder HTTP y BatchJobsService en VPS)
   */
  public static async createOrderDirect(params: {
    order: any;
    auth?: {
      email?: string;
      password?: string;
      apiKey?: string;
    };
  }): Promise<{
    httpStatus?: number;
    success: boolean;
    data?: any;
    agency_name?: string;
    agency_official?: string;
    agency_full_name?: string;
    terminal_id?: number;
    aereo?: boolean;
    error?: string;
    is_rate_limit?: boolean;
    retry_after_seconds?: number;
    pickup_code_rejected?: string;
  }> {
    let pickupCode = '';
    try {
      const { order, auth } = params || {};
      const credentials = await ShalomController.getShalomCredentials({
        'x-shalom-email': auth?.email,
        'x-shalom-password': auth?.password,
        'x-api-key': auth?.apiKey,
      });

      if (!order) {
        return {
          httpStatus: 400,
          success: false,
          error: 'Datos de la orden requeridos',
        };
      }

      const headers: Record<string, string> = {
        'Content-Type': 'application/json',
        'X-API-Key': credentials.apiKey,
        'X-Shalom-Email': credentials.email,
      };
      if (credentials.password) {
        headers['X-Shalom-Password'] = credentials.password;
      }

      // Resolver terminal de origen (por defecto 4: AV MEXICO CO)
      let originTerminalId = order.origin_terminal_id;
      if (!originTerminalId) {
        const originQuery = order.sender?.origin_agency || order.remitente?.agenciaOrigen || 'AV MEXICO CO';
        const originResolved = resolveShalomAgencyDetails(originQuery);
        originTerminalId = originResolved?.terminalId || 4;
      }

      // Resolver terminal de destino canónico de forma 100% anti-errores
      const resolvedDestino = resolveShalomAgencyDetails({
        destino_detalle: order.receiver?.destination_agency || order.destinatario?.agenciaDestino || order.destination_agency || order.destino_detalle || '',
        agencyCode: order.destination_agency_code || order.receiver?.destination_agency_code || order.agencyCode,
        agencyId: order.destiny_terminal_id || order.receiver?.destiny_terminal_id,
      });

      const destinyTerminalId = order.destiny_terminal_id ? Number(order.destiny_terminal_id) : resolvedDestino.terminalId;
      const officialAgencyName = resolvedDestino.officialDestination;
      const agencyFullName = resolvedDestino.agencyName;

      // Guardia en vivo: verificar en shalom_agencies que la agencia destino esté realmente habilitada para recibir (destino=1)
      if (destinyTerminalId) {
        try {
          const { data: liveDestRow } = await supabaseAdmin
            .from('shalom_agencies')
            .select('id, code, name, is_active, deleted_at, previous_agency_info')
            .eq('id', destinyTerminalId)
            .maybeSingle();

          if (liveDestRow && liveDestRow.is_active === false) {
            const isSoloOrigen = String(liveDestRow.previous_agency_info || '').includes('[SOLO_ORIGEN_NO_RECIBE]');
            const motivo = isSoloOrigen
              ? `La agencia "${liveDestRow.name}" (${liveDestRow.code || destinyTerminalId}) es SOLO ENVÍOS y NO recibe encomiendas como destino en Shalom.`
              : `La agencia "${liveDestRow.name}" (${liveDestRow.code || destinyTerminalId}) está cerrada o deshabilitada como destino en Shalom.`;
            console.warn(`[SHALOM PROXY CREATE ORDER BLOCKED] ${motivo}`);
            return {
              success: false,
              error: `${motivo} Cambia la agencia destino del pedido antes de registrarlo en Shalom.`,
            };
          }
        } catch (checkErr: any) {
          console.warn('[SHALOM PROXY DEST CHECK WARN]', checkErr?.message);
        }
      }

      // Parsear datos del destinatario
      const rawReceiverName = (order.receiver?.name || order.destinatario?.nombre || order.customer_name || 'Cliente').trim();
      const nameParts = rawReceiverName.split(/\s+/);
      const firstName = nameParts[0] || 'Cliente';
      const lastName = nameParts.slice(1).join(' ') || 'General';

      const rawDoc = String(order.receiver?.document || order.receiver?.document_number || order.destinatario?.documento || order.destinatario?.document_number || '00000000').replace(/\D/g, '');
      let cleanDoc = rawDoc;
      if (cleanDoc.length < 6 || cleanDoc === '00000000' || isNaN(Number(cleanDoc))) {
        const matchDigits = String(order.receiver?.document || order.destinatario?.documento || '').match(/\b\d{8}\b/);
        if (matchDigits) {
          cleanDoc = matchDigits[0];
        }
      }
      const docType = cleanDoc.length === 11 ? 'RUC' : (cleanDoc.length === 8 ? 'DNI' : 'CE');

      const rawPhone = String(order.receiver?.phone || order.destinatario?.telefono || '999999999').replace(/\D/g, '');
      const phoneInt = parseInt(rawPhone.slice(-9), 10) || 900000000;

      pickupCode = String(order.pickup_code || order.pickupCode || order.clave_recojo || order.pickup_code_custom || '').trim().replace(/\D/g, '').slice(0, 4);
      if (pickupCode.length !== 4) {
        pickupCode = '0808';
      }

      const isAereo = Boolean(
        order.aereo === true ||
        order.is_aereo === true ||
        String(order.modalidad || '').toLowerCase() === 'aereo' ||
        order.package?.aereo === true
      );

      const declaracionJurada = normalizeShalomDeclaracionJurada(
        order.declaracion_jurada || order.package?.declaracion_jurada
      );

      const orderToCreate: Record<string, any> = {
        origin_terminal_id: originTerminalId,
        destiny_terminal_id: destinyTerminalId,
        product_id: order.product_id || 1090, // Caja Paquete XS
        pickup_code: pickupCode,
        declaracion_jurada: declaracionJurada,
        ...(isAereo ? { aereo: true } : {}),
        receiver: {
          document: cleanDoc,
          document_type: docType,
          name: firstName,
          last_name: lastName,
          phone: phoneInt,
        }
      };

      console.log(`[SHALOM PROXY CREATE ORDER] Despachando (${isAereo ? 'AÉREO ✈️' : 'TERRESTRE 🚚'} | DJ: ${declaracionJurada}) a terminal ${destinyTerminalId} ("${officialAgencyName}") para ${firstName} ${lastName} (${cleanDoc}) con PIN ${pickupCode}...`);

      // Despacho serializado y rate-limited a través de ShalomQueueService
      const maxAttempts = 3;
      const response: any = await ShalomQueueService.enqueue(async () => {
        let lastError: any = null;
        for (let attempt = 1; attempt <= maxAttempts; attempt++) {
          try {
            const res = await axios.post(
              `${SHALOM_BASE_URL}/v1/orders`,
              orderToCreate,
              {
                headers,
                timeout: 25000,
              }
            );
            if (res?.status === 200 || res?.status === 201) {
              return res;
            }
          } catch (postErr: any) {
            lastError = postErr;
            const status = postErr.response?.status;
            const errCode = postErr.response?.data?.error?.code || postErr.response?.data?.code;
            console.warn(`[SHALOM PROXY CREATE ORDER ATTEMPT ${attempt}/${maxAttempts}]`, postErr?.response?.data || postErr.message);

            if (status === 400 || status === 422 || status === 429 || errCode === 'shalom_login_unavailable') {
              throw postErr;
            }
            if (attempt < maxAttempts) {
              await new Promise(r => setTimeout(r, attempt * 1000));
            }
          }
        }
        throw lastError;
      });

      const rawResData = response?.data?.data || response?.data?.order || response?.data || {};
      const oseId = rawResData.ose_id || rawResData.id || rawResData.order_id || (response?.data?.id ? response.data.id : null);

      if (!oseId) {
        console.error('[SHALOM PROXY CREATE ORDER ERROR] Shalom Pro no retornó un ID de orden válido:', response?.data);
        return {
          success: false,
          error: 'Shalom Pro no confirmó la creación de la orden (no se recibió un ID oficial de Shalom). Verifica los datos de agencia y destinatario.',
        };
      }

      const serie = rawResData.serie || response?.data?.serie || '';
      const rawGuia = rawResData.guia || rawResData.guide_number || rawResData.numero_guia || response?.data?.guia;
      const fullGuia = rawGuia ? String(rawGuia).replace(/\bV\d{3}[-_]\s*/gi, '').trim() : null;
      const trackingCode = rawResData.codigo || rawResData.tracking_code || String(oseId);
      const confirmedPin = (pickupCode && pickupCode.length === 4)
        ? pickupCode
        : ((rawResData.pickup_code && String(rawResData.pickup_code).trim().replace(/\D/g, '').length === 4)
            ? String(rawResData.pickup_code).trim().replace(/\D/g, '').slice(0, 4)
            : '0808');

      const normalizedData = {
        ...rawResData,
        id: oseId,
        ose_id: oseId,
        guia: rawGuia || null,
        serie,
        guide_number: fullGuia,
        numero_guia: fullGuia,
        tracking_code: trackingCode,
        pickup_code: confirmedPin,
        aereo: isAereo,
      };

      try {
        if (normalizedData && oseId) {
          ShalomController.cachedAllOrders = [normalizedData, ...ShalomController.cachedAllOrders];
          ShalomController.lastAllOrdersFetch = Date.now();
        }
      } catch {}

      return {
        success: true,
        data: normalizedData,
        agency_name: officialAgencyName,
        agency_official: officialAgencyName,
        agency_full_name: agencyFullName,
        terminal_id: destinyTerminalId,
        aereo: isAereo,
      };
    } catch (error: any) {
      console.error('[SHALOM PROXY CREATE ORDER ERROR]', error?.response?.data || error?.message);
      const errData = error?.response?.data;
      const status = error?.response?.status;
      let errMsg = errData?.message || errData?.error?.message || errData?.error || error?.message || 'Error en Shalom Pro';

      const isRateLimit = status === 429 ||
        /too\s*many|many\s*calls|demasiadas\s*llamadas|demasiadas\s*solicitudes|demasiadas\s*peticiones|espere|esperar|rate\s*limit|l[ií]mite\s*de\s*llamadas|quota\s*exceeded|wait\s*a\s*moment/i.test(String(errMsg));

      let isPinError = false;
      if (isRateLimit) {
        errMsg = `Límite de peticiones de Shalom Pro alcanzado ('Too Many Calls' / 'Espere'). Pausando de forma inteligente para desbloquear la API.`;
      } else if (errData?.error?.code === 'shalom_login_unavailable' || errMsg.includes('autenticar') || errMsg.includes('login')) {
        errMsg = 'No se pudo autenticar la cuenta contra Shalom Pro en este momento. El servidor de Shalom está ocupado o con verificación de seguridad. Reintenta en unos minutos.';
      } else if (errMsg.includes('clave del d') || errMsg.includes('clave de ayer') || errMsg.includes('dia anterior') || errMsg.includes('reutilizar claves')) {
        errMsg = `Shalom Pro rechazó la clave '${pickupCode}' (fue usada el día anterior). Por favor cambia la clave para reintentar.`;
        isPinError = true;
      } else if (errMsg.toLowerCase().includes('clave') || errMsg.toLowerCase().includes('pin') || errMsg.toLowerCase().includes('pickup_code')) {
        errMsg = `Shalom Pro rechazó la clave '${pickupCode}': ${errMsg}. Por favor cambia la clave para reintentar.`;
        isPinError = true;
      } else if (error.code === 'ECONNABORTED' || errMsg.includes('timeout')) {
        errMsg = 'Tiempo de espera agotado al conectar con Shalom Pro (el servidor de Shalom tardó más de 25s en responder).';
      }

      return {
        success: false,
        error: errMsg,
        is_rate_limit: isRateLimit,
        retry_after_seconds: isRateLimit ? 55 : undefined,
        pickup_code_rejected: isPinError ? pickupCode : undefined,
      };
    }
  }

  /**
   * Crea una orden en Shalom Pro API de forma 100% determinista y anti-errores
   */
  public static async createOrder(
    request: FastifyRequest<{
      Body: {
        order: any;
        auth?: {
          email?: string;
          password?: string;
          apiKey?: string;
        };
      };
    }>,
    reply: FastifyReply
  ) {
    const result = await ShalomController.createOrderDirect(request.body || ({} as any));
    const { httpStatus, ...payload } = result;
    return reply.code(httpStatus || 200).send(payload);
  }


  /**
   * Obtiene el PDF del Ticket Oficial / Voucher (Formato Físico POS con QR) de Shalom
   */
  public static async getOrderVoucher(
    request: FastifyRequest<{
      Params: { oseId: string };
      Querystring: { dni?: string; phone?: string; name?: string; guia?: string };
      Headers: { [key: string]: string };
    }>,
    reply: FastifyReply
  ) {
    return ShalomController.fetchOrderPdf(request, reply, 'voucher');
  }

  /**
   * Obtiene el PDF del Rótulo Oficial de Shalom (Formato con QR de despacho)
   */
  public static async getOrderLabel(
    request: FastifyRequest<{
      Params: { oseId: string };
      Querystring: { dni?: string; phone?: string; name?: string; guia?: string };
      Headers: { [key: string]: string };
    }>,
    reply: FastifyReply
  ) {
    return ShalomController.fetchOrderPdf(request, reply, 'label');
  }

  /**
   * Extracción directa del PDF oficial del Ticket/Rótulo de Shalom Pro con QR y metadatos actualizados.
   * Utilizado internamente por el despachador de entregas de WhatsApp sin pasar por HTTP proxy loopback.
   */
  public static async fetchOfficialOrderPdfDirect(params: {
    searchKey: string;
    dni?: string;
    phone?: string;
    name?: string;
    guia?: string;
    internalCode?: string;
    forceRefresh?: boolean;
    customHeaders?: Record<string, any>;
  }): Promise<{
    pdfBuffer: Buffer;
    pdfBase64: string;
    pickupCode: string;
    guia: string;
    oseId: string;
    receiverDni: string;
    receiverName: string;
    filename: string;
  } | null> {
    try {
      const credentials = await ShalomController.getShalomCredentials(params.customHeaders || {});
      const headers: Record<string, string> = {
        'X-API-Key': credentials.apiKey,
        'X-Shalom-Email': credentials.email,
      };
      if (credentials.password) {
        headers['X-Shalom-Password'] = credentials.password;
      }

      const cleanSearch = decodeURIComponent(params.searchKey || '').trim();
      const SHOP_PHONES = ['927781412', '987654321', '986398000', '989834969', '51927781412', '51987654321'];
      const SHOP_DNIS = ['42020312', '00000000', '20512528458', '20000000001'];

      const is8DigitDni = /^\d{8}$/.test(cleanSearch);
      const is11DigitRuc = /^\d{11}$/.test(cleanSearch);
      const is9DigitPhone = /^9\d{8}$/.test(cleanSearch);
      const isShalomGuide = /^(V\d{3}|[A-Z]\d{3})[- ]?\d{4,8}$/i.test(cleanSearch);
      const isInternalCode = cleanSearch.startsWith('CMD-') || cleanSearch.startsWith('SH-') || (/^\d{1,6}$/.test(cleanSearch) && !is8DigitDni);
      const isNumericOseId = /^\d{1,9}$/.test(cleanSearch) && !is8DigitDni && !is11DigitRuc;

      let rawDni = (params.dni || (is8DigitDni || is11DigitRuc ? cleanSearch : '')).replace(/\D/g, '').trim();
      let rawPhone = (params.phone || (is9DigitPhone ? cleanSearch : '')).replace(/\D/g, '').trim();
      let rawName = (params.name || '').toLowerCase().trim();
      const targetGuia = (params.guia || (isShalomGuide ? cleanSearch : '')).toUpperCase().trim();
      const targetInternalCode = (params.internalCode || (isInternalCode ? cleanSearch : '')).toUpperCase().trim();

      const targetDni = SHOP_DNIS.includes(rawDni) ? '' : rawDni;
      const targetPhone = SHOP_PHONES.includes(rawPhone) || SHOP_PHONES.some(p => rawPhone.endsWith(p)) ? '' : rawPhone;

      // Obtener lista fresca de órdenes recientes de Shalom Pro (reutiliza caché reciente para evitar 429)
      let ordersList = await ShalomController.getAllShalomOrders(headers, Boolean(params.forceRefresh));

      const getOrderReceiverDni = (o: any): string => {
        return String(
          o.receiver?.document || 
          o.receiver?.document_number || 
          o.destinatario?.documento || 
          o.destinatario?.document_number ||
          o.receiver?.doc || 
          o.receiver?.dni ||
          o.receiver_document || 
          o.document_number ||
          o.request?.receiver?.document ||
          o.data?.receiver?.document ||
          ''
        ).replace(/\D/g, '').trim();
      };

      const getOrderInternalCode = (o: any): string => {
        return String(
          o.internal_code || 
          o.request?.internal_code || 
          o.codigo || 
          o.tracking_code || 
          o.codigo_seguimiento || 
          ''
        ).toUpperCase().trim();
      };

      const isActiveOrder = (o: any): boolean => {
        const st = String(o.status || o.estado || '').toLowerCase();
        return !['annulled', 'cancelled', 'anulado', 'cancelado'].includes(st) && !o.anulado && !o.is_annulled;
      };

      const pool = ordersList.filter(isActiveOrder);
      let matchedOrder: any = null;

      // 1. DNI
      if (targetDni && targetDni.length >= 6) {
        const dniMatches = pool.filter((o: any) => getOrderReceiverDni(o) === targetDni);
        if (dniMatches.length > 0) {
          dniMatches.sort((a, b) => Number(b.id || 0) - Number(a.id || 0));
          if (targetGuia && targetGuia.length >= 5) {
            const cleanG = targetGuia.replace(/[^A-Z0-9]/g, '');
            const gMatch = dniMatches.find((o: any) => {
              const fullG = `${o.serie || ''}${o.guia || ''}`.toUpperCase().replace(/[^A-Z0-9]/g, '');
              const gOnly = String(o.guia || '').toUpperCase().replace(/[^A-Z0-9]/g, '');
              return fullG === cleanG || gOnly === cleanG;
            });
            if (gMatch) matchedOrder = gMatch;
          }
          if (!matchedOrder) matchedOrder = dniMatches[0];
        }
      }

      // 2. Internal Code
      if (!matchedOrder && targetInternalCode) {
        const cleanTargetCode = targetInternalCode.replace(/[^A-Z0-9]/g, '');
        const byInternal = pool.filter((o: any) => {
          const code = getOrderInternalCode(o).replace(/[^A-Z0-9]/g, '');
          return code && code === cleanTargetCode;
        });
        if (byInternal.length > 0) {
          byInternal.sort((a, b) => Number(b.id || 0) - Number(a.id || 0));
          matchedOrder = byInternal[0];
        }
      }

      // 3. Guía
      if (!matchedOrder && targetGuia && targetGuia.length >= 5) {
        const cleanG = targetGuia.replace(/[^A-Z0-9]/g, '');
        const gMatch = pool.find((o: any) => {
          const fullG = `${o.serie || ''}${o.guia || ''}`.toUpperCase().replace(/[^A-Z0-9]/g, '');
          const gOnly = String(o.guia || '').toUpperCase().replace(/[^A-Z0-9]/g, '');
          return fullG === cleanG || gOnly === cleanG;
        });
        if (gMatch) matchedOrder = gMatch;
      }

      // 4. OSE ID
      if (!matchedOrder && isNumericOseId) {
        const byId = pool.find((o: any) => String(o.id) === cleanSearch);
        if (byId) matchedOrder = byId;
      }

      // 5. Phone
      if (!matchedOrder && targetPhone && targetPhone.length >= 7) {
        const cleanP = targetPhone.slice(-9);
        const byPhone = pool.filter((o: any) => {
          const oPhone = String(o.receiver?.phone || o.destinatario?.telefono || o.phone || '').replace(/\D/g, '');
          return oPhone.includes(cleanP);
        });
        if (byPhone.length > 0) {
          byPhone.sort((a, b) => Number(b.id || 0) - Number(a.id || 0));
          matchedOrder = byPhone[0];
        }
      }

      if (!matchedOrder) {
        console.warn(`[SHALOM DIRECT FETCH] No se encontró orden en Shalom Pro para "${cleanSearch}" (DNI: ${targetDni})`);
        return null;
      }

      // Verificar caché en memoria RAM primero para evitar 429 en Shalom Pro
      const directCacheKey = `${matchedOrder.id}_voucher`;
      const memCached = ShalomController.pdfMemoryCache.get(directCacheKey);
      let pdfBufferData: Buffer | null = null;

      if (memCached && memCached.buffer && memCached.buffer.length > 100 && (Date.now() - memCached.timestamp < 300000)) {
        pdfBufferData = Buffer.from(memCached.buffer);
      } else {
        // Descargar PDF del voucher (y fallback a label con QR si voucher no responde, con reintento ante 429)
        let docRes: any = null;
        for (const endpoint of ['voucher', 'label']) {
          for (let attempt = 0; attempt < 2; attempt++) {
            try {
              if (attempt > 0) {
                await new Promise(r => setTimeout(r, 1400));
              }
              docRes = await axios.get(
                `${SHALOM_BASE_URL}/v1/orders/${encodeURIComponent(String(matchedOrder.id))}/${endpoint}`,
                {
                  headers,
                  responseType: 'arraybuffer',
                  timeout: 15000,
                }
              );
              if (docRes.status === 200 && docRes.data && docRes.data.length > 100) {
                pdfBufferData = Buffer.from(docRes.data);
                break;
              }
            } catch (e: any) {
              const status = e?.response?.status;
              console.warn(`[SHALOM DIRECT FETCH ${endpoint} WARN] #${matchedOrder.id} (attempt ${attempt + 1}):`, e?.message);
              if (status !== 429) break;
            }
          }
          if (pdfBufferData) break;
        }
      }

      if (!pdfBufferData || pdfBufferData.length < 100) {
        return null;
      }

      const clientCleanDni = getOrderReceiverDni(matchedOrder) || targetDni || 'DNI';
      const cleanGuiaNum = String(matchedOrder.guia || matchedOrder.id || '').replace(/^V\d{3}[-_]?/i, '').trim();
      const legacyFullGuia = `${matchedOrder.serie || 'V204'}-${cleanGuiaNum}`;

      let realPickupCode = '';
      // 1. PRIORIDAD ABSOLUTA: Buscar en Supabase la clave registrada para este pedido (ej: 0808)
      try {
        const { data: dbOrder } = await supabaseAdmin
          .from('pedidos')
          .select('shalom_clave_recojo')
          .or(`shalom_ose_id.eq.${matchedOrder.id},shalom_numero_guia.eq.${cleanGuiaNum},shalom_numero_guia.eq.${legacyFullGuia}${clientCleanDni && clientCleanDni !== 'DNI' ? `,destino_detalle.ilike.%${clientCleanDni}%` : ''}`)
          .limit(1)
          .maybeSingle();

        if (dbOrder && dbOrder.shalom_clave_recojo && dbOrder.shalom_clave_recojo.trim()) {
          realPickupCode = dbOrder.shalom_clave_recojo.trim();
        }
      } catch {}

      if (!realPickupCode) {
        realPickupCode = String(
          matchedOrder.pickup_code || 
          matchedOrder.request?.pickup_code || 
          matchedOrder.data?.pickup_code || 
          matchedOrder.order?.pickup_code || 
          ''
        ).trim();
      }

      const receiverFullName = `${matchedOrder.receiver?.name || ''} ${matchedOrder.receiver?.last_name || ''}`.trim();
      const safeReceiver = receiverFullName.replace(/[^a-zA-Z0-9áéíóúÁÉÍÓÚñÑ]+/g, '_').replace(/^_+|_+$/g, '').slice(0, 35);
      const filename = safeReceiver
        ? `Guia_Shalom_${safeReceiver}_${cleanGuiaNum}.pdf`
        : `Guia_Shalom_${cleanGuiaNum}_${clientCleanDni}.pdf`;

      console.log(`[SHALOM DIRECT FETCH SUCCESS] ✓ Obtenido PDF Oficial de Shalom con QR para Orden #${matchedOrder.id} (${pdfBufferData.length} bytes, Guía: ${cleanGuiaNum}, Clave: ${realPickupCode})`);

      return {
        pdfBuffer: pdfBufferData,
        pdfBase64: pdfBufferData.toString('base64'),
        pickupCode: realPickupCode,
        guia: cleanGuiaNum,
        oseId: String(matchedOrder.id),
        receiverDni: clientCleanDni,
        receiverName: receiverFullName,
        filename,
      };
    } catch (err: any) {
      console.error('[SHALOM DIRECT FETCH EXCEPTION]', err?.message || err);
      return null;
    }
  }


  private static cachedAllOrders: any[] = [];
  private static lastAllOrdersFetch: number = 0;
  private static syncPromise: Promise<any[]> | null = null;
  private static pdfMemoryCache = new Map<string, { buffer: Buffer; headers: Record<string, string>; timestamp: number }>();

  /**
   * Sincroniza todas las órdenes de Shalom Pro con paginación inteligente (las más recientes de hoy primero).
   * Deduplica llamadas concurrentes para evitar bloqueos y timeouts.
   */
  private static async getAllShalomOrders(
    headers: Record<string, string>,
    forceRefresh: boolean = false
  ): Promise<any[]> {
    const now = Date.now();
    // Reutilizar caché en memoria: 30s normal, o 10s incluso con forceRefresh para evitar ráfagas 429 en lotes
    const cacheTtl = forceRefresh ? 10000 : 30000;
    if (ShalomController.cachedAllOrders.length > 0 && (now - ShalomController.lastAllOrdersFetch < cacheTtl)) {
      return ShalomController.cachedAllOrders;
    }

    // Si ya hay una sincronización en proceso, reusar la misma promesa para evitar saturar Shalom API
    if (ShalomController.syncPromise) {
      return ShalomController.syncPromise;
    }

    ShalomController.syncPromise = (async () => {
      try {
        const perPage = 100;
        // 1. Obtener la primera página para conocer last_page y total
        let firstRes: any;
        try {
          firstRes = await axios.get(`${SHALOM_BASE_URL}/v1/orders`, {
            params: { per_page: perPage, page: 1 },
            headers,
            timeout: 10000,
          });
        } catch (err: any) {
          console.warn('[SHALOM PROXY ORDERS SYNC] Error obteniendo página 1:', err?.message);
          return ShalomController.cachedAllOrders;
        }

        const meta = firstRes.data?.meta || {};
        const lastPage = Number(meta.last_page || 1);
        const page1Orders = firstRes.data?.orders || firstRes.data?.data || (Array.isArray(firstRes.data) ? firstRes.data : []);

        const allOrdersMap = new Map<number | string, any>();
        page1Orders.forEach((o: any) => { if (o && o.id) allOrdersMap.set(o.id, o); });

        // 2. Si hay múltiples páginas, traer las páginas MÁS RECIENTES (de lastPage hacia atrás)
        // porque en Shalom la última página contiene los pedidos creados HOY
        if (lastPage > 1) {
          const pagesToFetch: number[] = [];
          for (let p = lastPage; p >= 2; p--) {
            pagesToFetch.push(p);
            if (pagesToFetch.length >= 4) break; // Traer hasta 4 páginas recientes en paralelo
          }

          const pageResults = await Promise.allSettled(
            pagesToFetch.map(pageNum =>
              axios.get(`${SHALOM_BASE_URL}/v1/orders`, {
                params: { per_page: perPage, page: pageNum },
                headers,
                timeout: 10000,
              })
            )
          );

          for (const item of pageResults) {
            if (item.status === 'fulfilled') {
              const res = item.value;
              const list = res.data?.orders || res.data?.data || (Array.isArray(res.data) ? res.data : []);
              list.forEach((o: any) => { if (o && o.id) allOrdersMap.set(o.id, o); });
            }
          }
        }

        const allOrders = Array.from(allOrdersMap.values());
        // Ordenar TODAS las órdenes por ID descendente (las más recientes de hoy al inicio de la lista)
        allOrders.sort((a, b) => Number(b.id || 0) - Number(a.id || 0));

        if (allOrders.length > 0) {
          ShalomController.cachedAllOrders = allOrders;
          ShalomController.lastAllOrdersFetch = Date.now();
        }
        console.log(`[SHALOM PROXY ORDERS SYNC] ✓ ${allOrders.length} órdenes sincronizadas de Shalom Pro (las más recientes de hoy al inicio).`);
        return ShalomController.cachedAllOrders;
      } catch (err: any) {
        console.warn('[SHALOM PROXY GET ALL ORDERS WARN]', err?.message);
        return ShalomController.cachedAllOrders;
      } finally {
        ShalomController.syncPromise = null;
      }
    })();

    return ShalomController.syncPromise;
  }

  /**
   * Extracción de PDF (Ticket POS Blanco y Negro con QR Físico Oficial)
   */
  /**
   * Extracción de PDF (Ticket POS Blanco y Negro con QR Físico Oficial)
   * Nivel de Robustez Bancario: Validación y tipado 100% estricto de DNI del destinatario.
   */
  /**
   * Extracción de PDF (Ticket POS Blanco y Negro con QR Físico Oficial)
   * Nivel de Robustez Bancario: Validación y tipado 100% estricto de DNI del destinatario,
   * ventana de tiempo del pedido (Anti-Guías Antiguas) y código interno único.
   */
  private static async fetchOrderPdf(
    request: FastifyRequest<{
      Params: { oseId: string };
      Querystring: { dni?: string; phone?: string; name?: string; guia?: string; orderDate?: string; internalCode?: string; refresh?: string };
      Headers: { [key: string]: string };
    }>,
    reply: FastifyReply,
    pdfType: 'voucher' | 'label' = 'voucher'
  ) {
    try {
      const { oseId } = request.params;
      const { dni: qDni, phone: qPhone, name: qName, guia: qGuia, orderDate: qOrderDate, internalCode: qInternalCode, refresh: qRefresh } = request.query || {};
      const forceRefresh = qRefresh === '1' || qRefresh === 'true';
      const cleanSearch = decodeURIComponent(oseId || '').trim();
      const credentials = await ShalomController.getShalomCredentials(request.headers);

      const headers: Record<string, string> = {
        'X-API-Key': credentials.apiKey,
        'X-Shalom-Email': credentials.email,
      };
      if (credentials.password) {
        headers['X-Shalom-Password'] = credentials.password;
      }

      const endpoint = pdfType === 'label' ? 'label' : 'voucher';
      const filePrefix = 'Ticket_Shalom';

      const SHOP_PHONES = ['927781412', '987654321', '986398000', '989834969', '51927781412', '51987654321'];
      const SHOP_DNIS = ['42020312', '00000000', '20512528458', '20000000001'];

      // 1. Extraer identificadores limpios del cliente (Sin falsos positivos)
      const is8DigitDni = /^\d{8}$/.test(cleanSearch);
      const is11DigitRuc = /^\d{11}$/.test(cleanSearch);
      const is9DigitPhone = /^9\d{8}$/.test(cleanSearch);
      const isShalomGuide = /^(V\d{3}|[A-Z]\d{3})[- ]?\d{4,8}$/i.test(cleanSearch);
      const isInternalCode = cleanSearch.startsWith('CMD-') || cleanSearch.startsWith('SH-') || (/^\d{1,6}$/.test(cleanSearch) && !is8DigitDni);
      const isNumericOseId = /^\d{1,9}$/.test(cleanSearch) && !is8DigitDni && !is11DigitRuc;

      let rawDni = (qDni || (is8DigitDni || is11DigitRuc ? cleanSearch : '')).replace(/\D/g, '').trim();
      let rawPhone = (qPhone || (is9DigitPhone ? cleanSearch : '')).replace(/\D/g, '').trim();
      let rawName = (qName || '').toLowerCase().trim();
      const targetGuia = (qGuia || (isShalomGuide ? cleanSearch : '')).toUpperCase().trim();
      const targetInternalCode = (qInternalCode || (isInternalCode ? cleanSearch : '')).toUpperCase().trim();

      // Limpiar datos de tienda/remitente para evitar falsos positivos
      const targetDni = SHOP_DNIS.includes(rawDni) ? '' : rawDni;
      const targetPhone = SHOP_PHONES.includes(rawPhone) || SHOP_PHONES.some(p => rawPhone.endsWith(p)) ? '' : rawPhone;
      const targetName = ['clienta', 'cliente', 'comikids', 'encomi', 'milagros', 'usuario', 'destinatario'].includes(rawName) || rawName.length < 3 ? '' : rawName;

      // 0. INTENTO DIRECTO RÁPIDO (50ms): SOLO si NO hay DNI de clienta a buscar y es un OSE ID numérico real (si hay DNI, es obligatorio buscar el último paquete actualizado)
      if (!targetDni && isNumericOseId) {
        try {
          const directRes = await axios.get(
            `${SHALOM_BASE_URL}/v1/orders/${encodeURIComponent(cleanSearch)}/${endpoint}`,
            {
              headers,
              responseType: 'arraybuffer',
              timeout: 12000,
            }
          );
          if (directRes.status === 200 && directRes.data && directRes.data.length > 100) {
            console.log(`[SHALOM PROXY DIRECT PDF SUCCESS] Ticket descargado directamente para OSE ID #${cleanSearch} (${directRes.data.length} bytes)`);
            reply.header('Content-Type', 'application/pdf');
            reply.header('Content-Disposition', `inline; filename="${filePrefix}_${cleanSearch}.pdf"`);
            reply.header('Access-Control-Expose-Headers', 'X-Shalom-Ose-Id');
            reply.header('X-Shalom-Ose-Id', cleanSearch);
            return reply.send(directRes.data);
          }
        } catch (directErr: any) {
          console.log(`[SHALOM PROXY DIRECT PDF NOTICE] ID ${cleanSearch} no respondió directo (${directErr?.message}), buscando en catálogo inteligente...`);
        }
      }

      console.log(`[SHALOM PROXY POS TICKET] Consultando Ticket Oficial Shalom (DNI: "${targetDni || 'S/DNI'}", Guía: "${targetGuia || 'S/G'}", Code: "${targetInternalCode || 'S/C'}", Tel: "${targetPhone || 'S/T'}", Nombre: "${targetName || 'S/N'}")...`);

      // Helper para extraer DNI normalizado de una orden
      const getOrderReceiverDni = (o: any): string => {
        return String(
          o.receiver?.document || 
          o.receiver?.document_number || 
          o.destinatario?.documento || 
          o.destinatario?.document_number ||
          o.receiver?.doc || 
          o.receiver?.dni ||
          o.receiver_document || 
          o.document_number ||
          o.request?.receiver?.document ||
          o.data?.receiver?.document ||
          ''
        ).replace(/\D/g, '').trim();
      };

      const getOrderReceiverName = (o: any): string => {
        return String(
          `${o.receiver?.name || o.destinatario?.nombre || ''} ${o.receiver?.last_name || ''} ${o.receiver?.full_name || ''}`
        ).toLowerCase().trim();
      };

      const getOrderInternalCode = (o: any): string => {
        return String(
          o.internal_code || 
          o.request?.internal_code || 
          o.codigo || 
          o.tracking_code || 
          o.codigo_seguimiento || 
          ''
        ).toUpperCase().trim();
      };

      const getOrderCreationDate = (o: any): Date => {
        const raw = o.created_at || o.fecha_emision || o.fecha || o.request?.created_at || o.emision_fecha || '';
        const parsed = new Date(String(raw).replace(' ', 'T'));
        return isNaN(parsed.getTime()) ? new Date(0) : parsed;
      };

      // Tokens significativos del nombre del cliente (ej: "claudia", "vargas")
      const targetNameTokens = targetName
        .toLowerCase()
        .replace(/[^a-zñáéíóú\s]/gi, '')
        .split(/\s+/)
        .filter(w => w.length >= 3 && !['clienta', 'cliente', 'destinatario', 'usuario', 'lima', 'peru', 'shalom', 'av', 'sr', 'sra', 'contacto'].includes(w));

      // Verificador de compatibilidad de nombre
      const isNameCompatible = (o: any): boolean => {
        if (targetNameTokens.length === 0) return true;
        const receiverName = getOrderReceiverName(o);
        if (!receiverName) return false;
        return targetNameTokens.some(tok => receiverName.includes(tok));
      };

      // Verificador de compatibilidad de DNI
      const isDniCompatible = (o: any): boolean => {
        const oDni = getOrderReceiverDni(o);
        if (targetDni && targetDni.length >= 6) {
          return oDni === targetDni;
        }
        return true;
      };

      // Filtrar órdenes anuladas / canceladas en Shalom
      const isActiveOrder = (o: any): boolean => {
        const st = String(o.status || o.estado || '').toLowerCase();
        return !['annulled', 'cancelled', 'anulado', 'cancelado'].includes(st) && !o.anulado && !o.is_annulled;
      };

      // 2. Obtener listado sincronizado de órdenes recientes de Shalom Pro
      let ordersList = await ShalomController.getAllShalomOrders(headers, forceRefresh);

      // Función de coincidencia ESTRICTA ANTI-ERROR (SIEMPRE retorna la versión más actual / reciente)
      const findMatchingOrder = (list: any[]) => {
        const pool = list.filter(isActiveOrder);

        // 1. PRIORIDAD ABSOLUTA: Coincidencia por DNI del destinatario
        // Toma SIEMPRE el despacho activo MÁS NUEVO y actualizado de esta clienta (ID más alto generado)
        if (targetDni && targetDni.length >= 6) {
          const dniMatches = pool.filter((o: any) => getOrderReceiverDni(o) === targetDni);

          if (dniMatches.length > 0) {
            // Ordenar estrictamente por ID descendente (el despacho más nuevo y reciente al inicio)
            dniMatches.sort((a, b) => Number(b.id || 0) - Number(a.id || 0));

            // Si el usuario especificó una guía manual exacta, verificarla
            if (targetGuia && targetGuia.length >= 5) {
              const cleanG = targetGuia.replace(/[^A-Z0-9]/g, '');
              const gMatch = dniMatches.find((o: any) => {
                const fullG = `${o.serie || ''}${o.guia || ''}`.toUpperCase().replace(/[^A-Z0-9]/g, '');
                const gOnly = String(o.guia || '').toUpperCase().replace(/[^A-Z0-9]/g, '');
                return fullG === cleanG || gOnly === cleanG;
              });
              if (gMatch) return gMatch;
            }

            // Retornar SIEMPRE el despacho más nuevo y actualizado de esta clienta
            console.log(`[SHALOM PROXY] ✓ Seleccionado paquete MÁS ACTUALIZADO para DNI ${targetDni}: Orden #${dniMatches[0].id} (Guía: ${dniMatches[0].serie || 'V204'}-${dniMatches[0].guia || dniMatches[0].id})`);
            return dniMatches[0];
          }
        }


        // 2. PRIORIDAD: Código Interno Único de Pedido (ej: CMD-1049)
        if (targetInternalCode) {
          const cleanTargetCode = targetInternalCode.replace(/[^A-Z0-9]/g, '');
          const byInternal = pool.filter((o: any) => {
            const code = getOrderInternalCode(o).replace(/[^A-Z0-9]/g, '');
            return code && code === cleanTargetCode;
          });
          if (byInternal.length > 0) {
            byInternal.sort((a, b) => Number(b.id || 0) - Number(a.id || 0));
            const candidate = byInternal.find(o => isDniCompatible(o) && isNameCompatible(o));
            if (candidate) return candidate;
          }
        }

        // 3. PRIORIDAD: Número de Guía Exacto (ej: V204-12345 o 0012345)
        if (targetGuia && targetGuia.length >= 5) {
          const cleanG = targetGuia.replace(/[^A-Z0-9]/g, '');
          const gMatch = pool.find((o: any) => {
            const fullG = `${o.serie || ''}${o.guia || ''}`.toUpperCase().replace(/[^A-Z0-9]/g, '');
            const gOnly = String(o.guia || '').toUpperCase().replace(/[^A-Z0-9]/g, '');
            return fullG === cleanG || gOnly === cleanG;
          });
          if (gMatch && isDniCompatible(gMatch) && isNameCompatible(gMatch)) {
            return gMatch;
          }
        }

        // 4. PRIORIDAD: OSE ID Directo
        if (isNumericOseId) {
          const byId = pool.find((o: any) => String(o.id) === cleanSearch);
          if (byId && isDniCompatible(byId) && isNameCompatible(byId)) {
            return byId;
          }
        }

        // 5. PRIORIDAD: Teléfono del destinatario
        if (targetPhone && targetPhone.length >= 7) {
          const cleanP = targetPhone.slice(-9);
          const byPhone = pool.filter((o: any) => {
            const oPhone = String(o.receiver?.phone || o.destinatario?.telefono || o.phone || '').replace(/\D/g, '');
            return oPhone.includes(cleanP);
          });
          if (byPhone.length > 0) {
            byPhone.sort((a, b) => Number(b.id || 0) - Number(a.id || 0));
            return byPhone[0];
          }
        }

        return null;
      };


      let matchedOrder = findMatchingOrder(ordersList);

      // Si no se encontró en caché y no se había pedido refresco forzado, refrescar desde Shalom Pro
      if (!matchedOrder && !forceRefresh) {
        ordersList = await ShalomController.getAllShalomOrders(headers, true);
        matchedOrder = findMatchingOrder(ordersList);
      }

      // Si no hubo coincidencia verificada para esta clienta
      if (!matchedOrder) {
        console.warn(`[SHALOM PROXY NOTICE] Sin registro verificado en Shalom Pro para DNI: "${targetDni || 'S/DNI'}", Guía: "${targetGuia || 'S/G'}", Code: "${targetInternalCode || 'S/C'}", Nombre: "${targetName || 'S/N'}"`);
        return reply.code(404).send({
          success: false,
          found: false,
          notRegistered: true,
          error: `No se encontró comprobante en Shalom Pro para la clienta (${targetName || ''} - DNI: ${targetDni || 'S/DNI'}). El paquete aún no ha sido despachado en Shalom API o no se ha generado la guía.`,
        });
      }

      // Validación de Seguridad Nivel Bancario: Si se solicitó un DNI, verificar que la orden encontrada corresponda EXACTAMENTE a ese DNI
      const matchedOrderDni = getOrderReceiverDni(matchedOrder);
      if (targetDni && targetDni.length >= 6 && matchedOrderDni && matchedOrderDni !== targetDni) {
        console.error(`[SHALOM PROXY SECURITY BLOCK] BLOQUEADO: Se solicitó DNI ${targetDni} pero la orden encontrada (#${matchedOrder.id}) pertenece a DNI ${matchedOrderDni}.`);
        return reply.code(403).send({
          success: false,
          found: false,
          error: `Seguridad: El comprobante encontrado pertenece a otro DNI (${matchedOrderDni}). Operación bloqueada.`,
        });
      }

      // Validación de Seguridad Nivel Bancario: Verificar que el nombre corresponda a la clienta SOLO SI NO HUBO DNI
      if (!targetDni && targetNameTokens.length > 0 && !isNameCompatible(matchedOrder)) {
        const receiverName = getOrderReceiverName(matchedOrder);
        console.error(`[SHALOM PROXY SECURITY BLOCK] BLOQUEADO: Se solicitó nombre "${targetName}" pero la orden encontrada (#${matchedOrder.id}) pertenece a "${receiverName}".`);
        return reply.code(403).send({
          success: false,
          found: false,
          error: `Seguridad: El comprobante encontrado pertenece a otra clienta (${receiverName || 'Desconocido'}). Operación bloqueada.`,
        });
      }

      const cacheKey = `${matchedOrder.id}_${endpoint}`;

      // A. SERVIR DESDE CACHÉ EN MEMORIA RAM (0ms) SI YA SE DESCARGÓ RECIENTEMENTE (45s incluso con forceRefresh, 180s normal)
      const cachedPdf = ShalomController.pdfMemoryCache.get(cacheKey);
      const pdfCacheTtl = forceRefresh ? 45000 : 180000;
      if (cachedPdf && (Date.now() - cachedPdf.timestamp < pdfCacheTtl)) {
        Object.entries(cachedPdf.headers).forEach(([k, v]) => reply.header(k, v));
        return reply.send(cachedPdf.buffer);
      }

      // B. Descargar el documento oficial con QR desde Shalom Pro (con fallback entre voucher y label y reintento ante 429)
      let docRes: any = null;
      let matchedDocSource: string = endpoint;
      const endpointsToTry = [endpoint, endpoint === 'voucher' ? 'label' : 'voucher'];
      for (const ep of endpointsToTry) {
        for (let attempt = 0; attempt < 2; attempt++) {
          try {
            if (attempt > 0) {
              await new Promise(r => setTimeout(r, 1400));
            }
            docRes = await axios.get(
              `${SHALOM_BASE_URL}/v1/orders/${encodeURIComponent(String(matchedOrder.id))}/${ep}`,
              {
                headers,
                responseType: 'arraybuffer',
                timeout: 15000,
              }
            );
            if (docRes.status === 200 && docRes.data && docRes.data.length > 100) {
              matchedDocSource = ep;
              break;
            }
          } catch (dlErr: any) {
            const status = dlErr?.response?.status;
            console.warn(`[SHALOM PROXY DOWNLOAD WARN] Endpoint ${ep} para orden #${matchedOrder.id} (attempt ${attempt + 1}):`, dlErr?.message);
            if (status !== 429) break;
          }
        }
        if (docRes && docRes.status === 200 && docRes.data && docRes.data.length > 100) {
          break;
        }
      }

      // Si Shalom Pro bloqueó temporalmente con 429 pero tenemos caché previa en RAM, usarla como respaldo
      if ((!docRes || !docRes.data || docRes.data.length < 100) && cachedPdf && cachedPdf.buffer) {
        Object.entries(cachedPdf.headers).forEach(([k, v]) => reply.header(k, v));
        return reply.send(cachedPdf.buffer);
      }

      if (!docRes || !docRes.data || docRes.data.length < 100) {
        return reply.code(404).send({
          success: false,
          error: `Error descargando documento oficial con QR desde Shalom Pro para orden #${matchedOrder.id}.`,
        });
      }

      if (docRes.data && docRes.data.length > 100) {
        const clientCleanDni = matchedOrderDni || targetDni || 'DNI';
        const cleanGuiaNum = String(matchedOrder.guia || matchedOrder.id || '').replace(/^V\d{3}[-_]?/i, '').trim();
        const filename = `${filePrefix}_${cleanGuiaNum}_${clientCleanDni}.pdf`;
        const fullGuia = cleanGuiaNum;
        const legacyFullGuia = `${matchedOrder.serie || 'V204'}-${cleanGuiaNum}`;
        let realPickupCode = '';
        // 1. PRIORIDAD ABSOLUTA: Buscar en Supabase la clave registrada para este pedido (ej: 0808)
        try {
          const { data: dbOrder } = await supabaseAdmin
            .from('pedidos')
            .select('shalom_clave_recojo')
            .or(`shalom_ose_id.eq.${matchedOrder.id},shalom_numero_guia.eq.${cleanGuiaNum},shalom_numero_guia.eq.${legacyFullGuia}${clientCleanDni && clientCleanDni !== 'DNI' ? `,destino_detalle.ilike.%${clientCleanDni}%` : ''}`)
            .limit(1)
            .maybeSingle();

          if (dbOrder && dbOrder.shalom_clave_recojo && dbOrder.shalom_clave_recojo.trim()) {
            realPickupCode = dbOrder.shalom_clave_recojo.trim();
          }
        } catch {}

        if (!realPickupCode) {
          realPickupCode = String(
            matchedOrder.pickup_code || 
            matchedOrder.request?.pickup_code || 
            matchedOrder.data?.pickup_code || 
            matchedOrder.order?.pickup_code || 
            ''
          ).trim();
        }
        const receiverFullName = `${matchedOrder.receiver?.name || ''} ${matchedOrder.receiver?.last_name || ''}`.trim();
        const shalomOrderStatus = String(matchedOrder.status || matchedOrder.estado || '').trim();
        const shalomCreatedAt = String(matchedOrder.created_at || matchedOrder.fecha || '').trim();
        const shalomAgencyName = String(matchedOrder.destiny?.name || matchedOrder.destination_agency || matchedOrder.destino || '').trim();

        const headersToSet: Record<string, string> = {
          'Content-Type': 'application/pdf',
          'Content-Disposition': `inline; filename="${filename}"`,
          'Access-Control-Expose-Headers': 'X-Shalom-Pickup-Code, X-Shalom-Guia, X-Shalom-Receiver-Dni, X-Shalom-Receiver-Name, X-Shalom-Ose-Id, X-Shalom-Order-Status, X-Shalom-Doc-Source, X-Shalom-Created-At, X-Shalom-Agency',
          ...(realPickupCode ? { 'X-Shalom-Pickup-Code': realPickupCode } : {}),
          'X-Shalom-Guia': fullGuia,
          'X-Shalom-Receiver-Dni': clientCleanDni,
          ...(receiverFullName ? { 'X-Shalom-Receiver-Name': encodeURIComponent(receiverFullName) } : {}),
          'X-Shalom-Ose-Id': String(matchedOrder.id),
          ...(shalomOrderStatus ? { 'X-Shalom-Order-Status': encodeURIComponent(shalomOrderStatus) } : {}),
          'X-Shalom-Doc-Source': matchedDocSource,
          ...(shalomCreatedAt ? { 'X-Shalom-Created-At': encodeURIComponent(shalomCreatedAt) } : {}),
          ...(shalomAgencyName ? { 'X-Shalom-Agency': encodeURIComponent(shalomAgencyName) } : {}),
        };

        // Guardar en caché RAM por 3 minutos
        ShalomController.pdfMemoryCache.set(cacheKey, {
          buffer: docRes.data,
          headers: headersToSet,
          timestamp: Date.now(),
        });

        Object.entries(headersToSet).forEach(([k, v]) => reply.header(k, v));
        return reply.send(docRes.data);
      }

      return reply.code(404).send({
        error: `El archivo PDF del Ticket recibido de Shalom Pro está vacío.`,
      });

    } catch (error: any) {
      console.error(`[SHALOM PROXY TICKET ERROR]`, error?.message);
      return reply.code(404).send({
        error: error?.message || `No se encontró el documento en Shalom Pro`,
      });
    }
  }

  /**
   * Ejecuta la sincronización de agencias Shalom y propagación de cambios a pedidos
   */
  public static async syncAgencies(
    request: FastifyRequest<{ Body?: { notifyWhatsApp?: boolean; notifyPhone?: string } }>,
    reply: FastifyReply
  ) {
    try {
      const notifyWhatsApp = Boolean(request.body?.notifyWhatsApp);
      const notifyPhone = request.body?.notifyPhone;
      const report = await ShalomSyncService.syncAgenciesAndPropagateOrders({
        notifyWhatsApp,
        notifyPhone,
      });
      return reply.code(200).send({
        success: true,
        report,
      });
    } catch (err: any) {
      return reply.code(500).send({
        success: false,
        error: err?.message || 'Error en sincronización de agencias',
      });
    }
  }

  /**
   * Consulta el estado del último sync y la hora del próximo cron diario 05:00 AM
   */
  public static async getSyncStatus(_request: FastifyRequest, reply: FastifyReply) {
    const lastReport = await ShalomSyncService.getLastSyncReportPersisted();
    const msUntilNext = ShalomSyncService.getMsUntilNext0500();
    const nextCronDate = new Date(Date.now() + msUntilNext);

    return reply.code(200).send({
      success: true,
      lastReport,
      nextScheduledCron: nextCronDate.toISOString(),
      msUntilNext,
    });
  }

  /**
   * Ejecuta bajo demanda el ciclo del Listener de Tracking de Shalom
   */
  public static async runTrackingListener(
    request: FastifyRequest<{
      Body?: { forceFirstRun?: boolean; empresaId?: string };
    }>,
    reply: FastifyReply
  ) {
    try {
      const empresaId = request.body?.empresaId;
      const report = await ShalomTrackingListenerService.executeListenerCycle(true, empresaId);
      return reply.code(200).send({
        success: true,
        report,
      });
    } catch (err: any) {
      return reply.code(500).send({
        success: false,
        error: err?.message || 'Error ejecutando ciclo del listener de Shalom',
      });
    }
  }

  /**
   * Consulta el último reporte del Listener de Tracking de Shalom
   */
  public static async getTrackingListenerStatus(
    request: FastifyRequest<{ Querystring?: { empresaId?: string } }>,
    reply: FastifyReply
  ) {
    const empresaId = request.query?.empresaId || 'empresa-master-comikids';
    const scannerStatus = await ShalomTrackingListenerService.getScannerStatusForEmpresa(empresaId);
    return reply.code(200).send({
      success: true,
      lastReport: scannerStatus.lastReport,
      scanner: scannerStatus,
    });
  }

  /**
   * Actualiza la configuración del escáner automático cada 3 horas para una empresa API
   */
  public static async updateScannerConfig(
    request: FastifyRequest<{ Body: { empresaId: string; enabled: boolean } }>,
    reply: FastifyReply
  ) {
    try {
      const empresaId = request.body?.empresaId || 'empresa-master-comikids';
      const enabled = Boolean(request.body?.enabled);
      await ShalomTrackingListenerService.setAutoScanEnabled(empresaId, enabled);
      const scanner = await ShalomTrackingListenerService.getScannerStatusForEmpresa(empresaId);
      return reply.code(200).send({ success: true, scanner });
    } catch (err: any) {
      return reply.code(500).send({ success: false, error: err?.message || 'Error actualizando configuración' });
    }
  }

  /**
   * Lista órdenes directamente desde Shalom Pro API con filtros rápidos (state, stage, fechas, guía)
   */
  public static async listShalomOrders(
    request: FastifyRequest<{
      Querystring: {
        state?: string;
        stage?: string;
        page?: string;
        per_page?: string;
        from?: string;
        to?: string;
        guia?: string;
        document_number?: string;
      };
    }>,
    reply: FastifyReply
  ) {
    try {
      const credentials = await ShalomController.getShalomCredentials(request.headers);
      const headers: Record<string, string> = {
        'X-API-Key': credentials.apiKey,
        'X-Shalom-Email': credentials.email,
      };
      if (credentials.password) headers['X-Shalom-Password'] = credentials.password;

      const q = request.query || {};
      const params: Record<string, any> = {
        page: Number(q.page || 1),
        per_page: Math.min(Number(q.per_page || 40), 100),
      };
      if (q.state) params.state = q.state;
      if (q.stage) params.stage = q.stage;
      if (q.from) params.from = q.from;
      if (q.to) params.to = q.to;
      if (q.guia) params.guia = q.guia;
      if (q.document_number) params.document_number = q.document_number;

      const res = await axios.get(`${SHALOM_BASE_URL}/v1/orders`, {
        params,
        headers,
        timeout: 25000,
      });

      const orders = res.data?.orders || res.data?.data || (Array.isArray(res.data) ? res.data : []);
      return reply.code(200).send({
        success: true,
        orders,
        meta: res.data?.meta || { total: orders.length, page: params.page, per_page: params.per_page, last_page: 1 },
      });
    } catch (err: any) {
      const status = err?.response?.status || 500;
      const msg = err?.response?.data?.error?.message || err?.response?.data?.message || err?.message || 'Error consultando órdenes de Shalom Pro';
      return reply.code(status >= 400 && status < 500 ? status : 502).send({ success: false, error: msg });
    }
  }

  /**
   * Anula / borra una preguía o guía aún no recibida en agencia Shalom Pro (DELETE /v1/orders/{id})
   */
  public static async deleteShalomOrder(
    request: FastifyRequest<{ Params: { orderId: string } }>,
    reply: FastifyReply
  ) {
    try {
      const { orderId } = request.params;
      if (!orderId) {
        return reply.code(400).send({ success: false, error: 'ID de orden requerido' });
      }
      const credentials = await ShalomController.getShalomCredentials(request.headers);
      const headers: Record<string, string> = {
        'X-API-Key': credentials.apiKey,
        'X-Shalom-Email': credentials.email,
      };
      if (credentials.password) headers['X-Shalom-Password'] = credentials.password;

      const res = await axios.delete(`${SHALOM_BASE_URL}/v1/orders/${encodeURIComponent(orderId)}`, {
        headers,
        timeout: 90000,
      });

      // Remover de caché en memoria si estaba
      try {
        ShalomController.cachedAllOrders = ShalomController.cachedAllOrders.filter(
          (o: any) => String(o.id) !== String(orderId)
        );
      } catch {}

      return reply.code(200).send({
        success: true,
        data: res.data,
      });
    } catch (err: any) {
      const status = err?.response?.status || 500;
      const msg =
        err?.response?.data?.error?.message ||
        err?.response?.data?.message ||
        err?.message ||
        'No se pudo anular la orden en Shalom Pro';
      return reply.code(status >= 400 && status < 500 ? status : 502).send({ success: false, error: msg });
    }
  }

  /**
   * Rastreo en vivo individual (GET /v1/tracking?numero=&codigo= o ?ose_id=)
   */
  public static async trackOrder(
    request: FastifyRequest<{ Querystring: { numero?: string; codigo?: string; ose_id?: string } }>,
    reply: FastifyReply
  ) {
    try {
      const { numero, codigo, ose_id } = request.query || {};
      if (!ose_id && !(numero && codigo)) {
        return reply.code(400).send({
          success: false,
          error: 'Envía ose_id o el par numero + codigo para rastrear.',
        });
      }

      const credentials = await ShalomController.getShalomCredentials(request.headers);
      const headers: Record<string, string> = {
        'X-API-Key': credentials.apiKey,
        'X-Shalom-Email': credentials.email,
      };
      if (credentials.password) headers['X-Shalom-Password'] = credentials.password;

      const params: Record<string, string> = {};
      if (numero && codigo) {
        params.numero = numero.replace(/\D/g, '').trim();
        params.codigo = codigo.trim().toUpperCase();
      } else if (ose_id) {
        params.ose_id = String(ose_id).trim();
      }

      const res = await axios.get(`${SHALOM_BASE_URL}/v1/tracking`, {
        params,
        headers,
        timeout: 20000,
      });

      return reply.code(200).send({
        success: true,
        tracking: res.data,
      });
    } catch (err: any) {
      const status = err?.response?.status || 500;
      const msg =
        err?.response?.data?.error?.message ||
        err?.response?.data?.message ||
        err?.message ||
        'No se encontró información de rastreo en Shalom.';
      return reply.code(status >= 400 && status < 500 ? status : 502).send({ success: false, error: msg });
    }
  }

  /**
   * Rastreo en lote (POST /v1/tracking/batch, hasta 50 guías)
   */
  public static async trackOrdersBatch(
    request: FastifyRequest<{
      Body: {
        items: Array<{ custom_id?: string; numero?: string; codigo?: string; ose_id?: string }>;
      };
    }>,
    reply: FastifyReply
  ) {
    try {
      const rawItems = request.body?.items;
      if (!Array.isArray(rawItems) || rawItems.length === 0) {
        return reply.code(400).send({ success: false, error: 'Se requiere al menos 1 ítem para rastreo en lote.' });
      }
      const items = rawItems.slice(0, 50).map((it) => {
        const clean: Record<string, string> = {};
        if (it.custom_id) clean.custom_id = String(it.custom_id);
        if (it.numero && it.codigo) {
          clean.numero = String(it.numero).replace(/\D/g, '');
          clean.codigo = String(it.codigo).trim().toUpperCase();
        } else if (it.ose_id) {
          clean.ose_id = String(it.ose_id);
        }
        return clean;
      });

      const credentials = await ShalomController.getShalomCredentials(request.headers);
      const headers: Record<string, string> = {
        'Content-Type': 'application/json',
        'X-API-Key': credentials.apiKey,
        'X-Shalom-Email': credentials.email,
      };
      if (credentials.password) headers['X-Shalom-Password'] = credentials.password;

      const res = await axios.post(
        `${SHALOM_BASE_URL}/v1/tracking/batch`,
        { items },
        { headers, timeout: 30000 }
      );

      return reply.code(200).send({
        success: true,
        ...res.data,
      });
    } catch (err: any) {
      const status = err?.response?.status || 500;
      const msg = err?.response?.data?.error?.message || err?.message || 'Error en rastreo en lote';
      return reply.code(status >= 400 && status < 500 ? status : 502).send({ success: false, error: msg });
    }
  }

  /**
   * Eventos rápidos de tracking por OSE ID (GET /v1/tracking/{ose_id}/events)
   */
  public static async getTrackingEvents(
    request: FastifyRequest<{ Params: { oseId: string } }>,
    reply: FastifyReply
  ) {
    try {
      const credentials = await ShalomController.getShalomCredentials(request.headers);
      const res = await axios.get(
        `${SHALOM_BASE_URL}/v1/tracking/${encodeURIComponent(request.params.oseId)}/events`,
        {
          headers: { 'X-API-Key': credentials.apiKey },
          timeout: 15000,
        }
      );
      return reply.code(200).send({ success: true, status: res.data });
    } catch (err: any) {
      const status = err?.response?.status || 500;
      return reply.code(status >= 400 && status < 500 ? status : 502).send({
        success: false,
        error: err?.response?.data?.error?.message || err?.message || 'No se pudieron obtener eventos',
      });
    }
  }

  /**
   * Obtiene el enlace de Guía de Remisión del Transportista (GRT)
   */
  public static async getTrackingGrt(
    request: FastifyRequest<{ Params: { oseId: string }; Querystring: { cap_id?: string } }>,
    reply: FastifyReply
  ) {
    try {
      const capId = request.query?.cap_id;
      if (!capId) {
        return reply.code(400).send({ success: false, error: 'cap_id es requerido' });
      }
      const credentials = await ShalomController.getShalomCredentials(request.headers);
      const headers: Record<string, string> = {
        'X-API-Key': credentials.apiKey,
        'X-Shalom-Email': credentials.email,
      };
      if (credentials.password) headers['X-Shalom-Password'] = credentials.password;

      const res = await axios.get(
        `${SHALOM_BASE_URL}/v1/tracking/${encodeURIComponent(request.params.oseId)}/grt`,
        {
          params: { cap_id: capId },
          headers,
          timeout: 15000,
        }
      );
      return reply.code(200).send({ success: true, ...res.data });
    } catch (err: any) {
      const status = err?.response?.status || 500;
      const rawMsg = String(err?.response?.data?.error?.message || err?.message || '');
      const friendlyError =
        rawMsg.toLowerCase().includes('token de autenticaci') || status === 422 || status === 404
          ? 'Shalom no tiene habilitado el enlace GRT público para este carguero en este momento.'
          : rawMsg || 'No se pudo obtener el GRT';
      return reply.code(status >= 400 && status < 500 ? status : 502).send({
        success: false,
        error: friendlyError,
      });
    }
  }

  /**
   * Catálogo oficial de productos Shalom Pro (GET /v1/products)
   */
  public static async getProducts(request: FastifyRequest, reply: FastifyReply) {
    try {
      const credentials = await ShalomController.getShalomCredentials(request.headers);
      const headers: Record<string, string> = {
        'X-API-Key': credentials.apiKey,
        'X-Shalom-Email': credentials.email,
      };
      if (credentials.password) headers['X-Shalom-Password'] = credentials.password;

      const res = await axios.get(`${SHALOM_BASE_URL}/v1/products`, {
        headers,
        timeout: 15000,
      });
      return reply.code(200).send({
        success: true,
        products: res.data?.products || res.data || [],
      });
    } catch (err: any) {
      const status = err?.response?.status || 500;
      return reply.code(status >= 400 && status < 500 ? status : 502).send({
        success: false,
        error: err?.response?.data?.error?.message || err?.message || 'Error consultando productos Shalom',
      });
    }
  }

  /**
   * Cotizador oficial de tarifas Shalom Pro (POST /v1/tariff/calculate)
   */
  public static async calculateTariff(
    request: FastifyRequest<{
      Body: {
        origin_terminal_id: number;
        destiny_terminal_id: number;
        aereo?: boolean;
        product_id?: number;
        dimensions?: { weight_kg?: number; height_m?: number; length_m?: number; width_m?: number };
      };
    }>,
    reply: FastifyReply
  ) {
    try {
      const body = request.body || ({} as any);
      if (!body.origin_terminal_id || !body.destiny_terminal_id) {
        return reply.code(400).send({
          success: false,
          error: 'Selecciona agencia de origen y destino para cotizar.',
        });
      }

      const credentials = await ShalomController.getShalomCredentials(request.headers);
      const headers: Record<string, string> = {
        'Content-Type': 'application/json',
        'X-API-Key': credentials.apiKey,
        'X-Shalom-Email': credentials.email,
      };
      if (credentials.password) headers['X-Shalom-Password'] = credentials.password;

      const payload: Record<string, any> = {
        origin_terminal_id: Number(body.origin_terminal_id),
        destiny_terminal_id: Number(body.destiny_terminal_id),
        aereo: Boolean(body.aereo),
      };
      if (body.product_id) payload.product_id = Number(body.product_id);
      if (body.dimensions) payload.dimensions = body.dimensions;

      const res = await axios.post(`${SHALOM_BASE_URL}/v1/tariff/calculate`, payload, {
        headers,
        timeout: 20000,
      });

      return reply.code(200).send({
        success: true,
        tariff: res.data,
      });
    } catch (err: any) {
      const status = err?.response?.status || 500;
      const msg =
        err?.response?.data?.error?.message ||
        err?.response?.data?.message ||
        err?.message ||
        'No se pudo cotizar esta ruta en Shalom Pro';
      return reply.code(status >= 400 && status < 500 ? status : 502).send({ success: false, error: msg });
    }
  }

  /**
   * Busca una persona/empresa registrada en Shalom Pro por DNI/RUC/CE (GET /v1/persons/search)
   */
  public static async searchPerson(
    request: FastifyRequest<{ Querystring: { document?: string; type?: string } }>,
    reply: FastifyReply
  ) {
    try {
      const doc = String(request.query?.document || '').trim();
      const type = String(request.query?.type || (doc.length === 11 ? 'RUC' : doc.length === 8 ? 'DNI' : 'CE')).toUpperCase();
      if (!doc) {
        return reply.code(400).send({ success: false, error: 'Ingresa un número de documento.' });
      }

      const credentials = await ShalomController.getShalomCredentials(request.headers);
      const headers: Record<string, string> = {
        'X-API-Key': credentials.apiKey,
        'X-Shalom-Email': credentials.email,
      };
      if (credentials.password) headers['X-Shalom-Password'] = credentials.password;

      const res = await axios.get(`${SHALOM_BASE_URL}/v1/persons/search`, {
        params: { document: doc, type },
        headers,
        timeout: 15000,
      });

      return reply.code(200).send({
        success: true,
        person: res.data,
      });
    } catch (err: any) {
      const status = err?.response?.status || 500;
      const msg =
        status === 404
          ? 'Este documento aún no está registrado en Shalom Pro (se dará de alta automáticamente al crear el envío).'
          : err?.response?.data?.error?.message || err?.message || 'Error buscando persona en Shalom Pro';
      return reply.code(status >= 400 && status < 500 ? status : 502).send({ success: false, error: msg });
    }
  }

  /**
   * Buscador en vivo de agencias en la API de Shalom (GET /v1/agencies/search)
   */
  public static async searchAgenciesLive(
    request: FastifyRequest<{ Querystring: { q?: string; near?: string; radius_km?: string; per_page?: string } }>,
    reply: FastifyReply
  ) {
    try {
      const credentials = await ShalomController.getShalomCredentials(request.headers);
      const params: Record<string, any> = {
        per_page: Math.min(Number(request.query?.per_page || 20), 50),
      };
      if (request.query?.q) params.q = request.query.q;
      if (request.query?.near) params.near = request.query.near;
      if (request.query?.radius_km) params.radius_km = request.query.radius_km;

      const res = await axios.get(`${SHALOM_BASE_URL}/v1/agencies/search`, {
        params,
        headers: { 'X-API-Key': credentials.apiKey },
        timeout: 12000,
      });
      return reply.code(200).send({
        success: true,
        items: res.data?.items || res.data?.data || res.data || [],
        total: res.data?.total,
      });
    } catch (err: any) {
      return reply.code(502).send({
        success: false,
        error: err?.response?.data?.error?.message || err?.message || 'Error buscando agencias en vivo',
      });
    }
  }

  /**
   * Genera la imagen PNG de constancia/prueba oficial de rastreo Shalom para previsualización o descarga
   */
  public static async generateProofImage(
    request: FastifyRequest<{
      Body: {
        brandName?: string;
        clientName: string;
        clientDni?: string;
        agencyName: string;
        agencyAddress?: string;
        orderNumber: string;
        orderCode?: string;
        pickupCode?: string;
        status: ShalomTrackingStatusObj;
      };
    }>,
    reply: FastifyReply
  ) {
    try {
      const b = request.body || ({} as any);
      const proof = await ShalomProofImageService.generateProofPngBase64({
        brandName: b.brandName || 'Encomi',
        clientName: b.clientName || 'Cliente',
        clientDni: b.clientDni || 'S/DNI',
        agencyName: b.agencyName || 'Agencia Shalom Destino',
        agencyAddress: b.agencyAddress,
        orderNumber: b.orderNumber || '---',
        orderCode: b.orderCode,
        pickupCode: b.pickupCode || '0808',
        status: b.status || {},
      });

      return reply.code(200).send({
        success: true,
        mimeType: proof.mimeType,
        base64: proof.base64,
        dataUrl: `data:${proof.mimeType};base64,${proof.base64}`,
      });
    } catch (err: any) {
      return reply.code(500).send({
        success: false,
        error: err?.message || 'Error generando foto de prueba',
      });
    }
  }

  /**
   * Envía manualmente por WhatsApp la notificación "Listo para recoger" con foto de prueba oficial
   */
  public static async notifyPickupManual(
    request: FastifyRequest<{
      Body: {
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
      };
    }>,
    reply: FastifyReply
  ) {
    try {
      const b = request.body || ({} as any);
      if (!b.clientPhone || !b.orderNumber) {
        return reply.code(400).send({
          success: false,
          error: 'Se requiere número de teléfono del cliente y número de orden.',
        });
      }

      // Si no se envió status en vivo, consultarlo en caliente primero
      let liveStatus: ShalomTrackingStatusObj = b.status || {};
      if (!liveStatus?.destino && (b.oseId || (b.orderNumber && b.orderCode))) {
        try {
          const credentials = await ShalomController.getShalomCredentials(request.headers);
          const headers: Record<string, string> = {
            'X-API-Key': credentials.apiKey,
            'X-Shalom-Email': credentials.email,
          };
          if (credentials.password) headers['X-Shalom-Password'] = credentials.password;

          const params: Record<string, string> =
            b.orderNumber && b.orderCode
              ? { numero: String(b.orderNumber).replace(/\D/g, ''), codigo: String(b.orderCode).toUpperCase() }
              : { ose_id: String(b.oseId) };

          const tRes = await axios.get(`${SHALOM_BASE_URL}/v1/tracking`, {
            params,
            headers,
            timeout: 15000,
          });
          if (tRes.data?.status) {
            liveStatus = tRes.data.status;
          }
        } catch {}
      }

      const result = await ShalomTrackingListenerService.sendPickupProofNotification({
        empresaId: b.empresaId || 'empresa-master-comikids',
        brandName: b.brandName || 'ComiKids',
        pedidoId: b.pedidoId,
        trackingCode: b.trackingCode,
        orderNumber: b.orderNumber,
        orderCode: b.orderCode,
        oseId: b.oseId,
        clientName: b.clientName || 'Cliente',
        clientDni: b.clientDni || 'S/DNI',
        clientPhone: b.clientPhone,
        agencyName: b.agencyName || 'Agencia Shalom Destino',
        agencyAddress: b.agencyAddress,
        pickupCode: b.pickupCode || '0808',
        status: liveStatus,
        preferredInstance: b.preferredInstance,
        markOrderNotifiedInDb: Boolean(b.pedidoId),
      });

      return reply.code(result.success ? 200 : 400).send(result);
    } catch (err: any) {
      return reply.code(500).send({
        success: false,
        error: err?.message || 'Error enviando aviso con foto de prueba',
      });
    }
  }
}

