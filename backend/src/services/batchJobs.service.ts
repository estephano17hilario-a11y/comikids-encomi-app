import axios from 'axios';
import { env } from '../config/env.js';
import { redisClient } from '../config/redis.js';
import { supabaseAdmin } from '../config/supabase.js';
import { ShalomController } from '../controllers/shalom.controller.js';
import {
  buildShalomGuideWhatsAppCaption,
  buildCleanShalomGuideFileName,
  normalizeShalomDeclaracionJurada,
  stripShalomSeriePrefix,
} from '../utils/shalomFormatters.js';
import { TenantController } from '../controllers/tenant.controller.js';
import { EvolutionService } from './evolution.service.js';

export type BatchJobType = 'shalom_register' | 'whatsapp_delivery' | 'whatsapp_dispatch_notify';
export type BatchJobStatus = 'running' | 'completed' | 'failed' | 'cancelled';

export interface BatchJobCooldown {
  active: boolean;
  secondsRemaining: number;
  reason: 'preventive' | 'rate_limit';
  orderCodigo?: string;
  orderIndex?: number;
  attempt?: number;
  maxAttempts?: number;
  pickupCodeUsed?: string;
}

export interface ShalomRegisterJobItemResult {
  pedidoId: string;
  codigoSeguimiento: string;
  status: 'pending' | 'processing' | 'success' | 'error';
  success: boolean;
  oseId?: string;
  guideNumber?: string;
  trackingCode?: string;
  pickupCode?: string;
  aereo?: boolean;
  customerName?: string;
  customerPhone?: string;
  customerDni?: string;
  agencyName?: string;
  agencyFullName?: string;
  terminalId?: number;
  errorMessage?: string;
  isRateLimit?: boolean;
  retryAfterSeconds?: number;
}

export interface WhatsAppDeliveryJobItemResult {
  orderId: string;
  trackingCode: string;
  customerName: string;
  phone: string;
  status: 'pending' | 'sending' | 'completed' | 'error' | 'skipped';
  guideNumber?: string;
  pickupCode?: string;
  oseId?: string;
  sentWithPdf?: boolean;
  errorMsg?: string;
}

export interface BatchJobState {
  id: string;
  type: BatchJobType;
  empresaId: string;
  status: BatchJobStatus;
  title: string;
  currentStepText: string;
  total: number;
  processed: number;
  succeeded: number;
  failed: number;
  skipped: number;
  startedAt: string;
  updatedAt: string;
  finishedAt?: string;
  dismissed?: boolean;
  cooldown?: BatchJobCooldown | null;
  pinError?: {
    oldPin: string;
    suggestedPin: string;
    errorMessage: string;
    failedOrderId?: string;
  } | null;
  fatalError?: string | null;
  instanceUsed?: string;
  senderPhone?: string;
  pickupCode?: string;
  otherMovedCount?: number;
  keptCount?: number;
  results: Record<string, any>;
}

const SAFE_SHALOM_PINS = ['0808', '0707', '0505', '0303', '0606', '0404', '0202', '0909'];

function getNextShalomPin(currentPin?: string): string {
  if (!currentPin) return '0808';
  const clean = currentPin.trim();
  const idx = SAFE_SHALOM_PINS.indexOf(clean);
  if (idx === -1) return clean === '0808' ? '0707' : '0808';
  const next = SAFE_SHALOM_PINS[(idx + 1) % SAFE_SHALOM_PINS.length];
  return next === clean ? '0707' : next;
}

function getPeruTodayYmd(): string {
  try {
    return new Intl.DateTimeFormat('en-CA', {
      timeZone: 'America/Lima',
      year: 'numeric',
      month: '2-digit',
      day: '2-digit',
    }).format(new Date());
  } catch {
    return new Date().toISOString().slice(0, 10);
  }
}

function isRateLimitMessage(err?: any): boolean {
  if (!err) return false;
  const msg = String(typeof err === 'string' ? err : JSON.stringify(err)).toLowerCase();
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
    msg.includes('wait a moment')
  );
}

function folderChoiceToEstados(folder: 'almacen' | 'alistando' | 'despachando' | 'entregado') {
  if (folder === 'entregado') return { estado_envio: 'entregado', estado_produccion: 'completado' };
  if (folder === 'despachando') return { estado_envio: 'en_camino', estado_produccion: 'completado' };
  if (folder === 'alistando') return { estado_envio: 'pendiente', estado_produccion: 'bordando' };
  return { estado_envio: 'pendiente', estado_produccion: 'en_cola' };
}

export interface ShalomRegisterJobInput {
  empresaId?: string;
  pickupCode: string;
  auth?: {
    email?: string;
    password?: string;
    apiKey?: string;
  };
  orders: Array<{
    pedidoId: string;
    codigoSeguimiento: string;
    pickupCode?: string;
    aereo?: boolean;
    destinyTerminalId?: number;
    agencyCode?: string;
    agencyOfficialName?: string;
    orderPayload: any;
    customerName: string;
    customerPhone: string;
    customerDni: string;
    agencyName: string;
    currentDestinoDetalle?: string;
    currentEstadoProduccion?: string;
    currentEstadoEnvio?: string;
    usuarioId?: string;
  }>;
}

export interface WhatsAppDeliveryJobInput {
  empresaId?: string;
  subInstance?: string;
  pickupCode?: string;
  botOrders: Array<{
    orderId: string;
    trackingCode: string;
    customerName: string;
    phone: string;
    dni?: string;
    guideNumber?: string;
    oseId?: string;
    agencyName?: string;
    pickupCode?: string;
    fileName?: string;
    pdfBase64?: string;
    isShalom?: boolean;
    verifiedInShalom?: boolean;
  }>;
  otherMoves?: Array<{
    orderId: string;
    targetFolder: 'almacen' | 'alistando' | 'despachando' | 'entregado';
    meta?: {
      guia?: string;
      pickupCode?: string;
      oseId?: string;
      verifiedInShalom?: boolean;
    };
  }>;
  keptCount?: number;
}

export interface WhatsAppDispatchNotifyJobInput {
  empresaId?: string;
  subInstance?: string;
  pickupCode?: string;
  labelName?: string;
  orders: Array<{
    pedidoId?: string;
    phone: string;
    customerName: string;
    trackingCode: string;
    guideNumber?: string;
    agencyName?: string;
    orderCode?: string;
    pickupCode?: string;
  }>;
}

const JOB_TTL_SECONDS = 12 * 60 * 60; // 12 horas en Redis

class BatchJobsManager {
  private jobs = new Map<string, BatchJobState>();
  private cancelFlags = new Map<string, boolean>();
  private skipCooldownFlags = new Map<string, boolean>();

  private generateId(prefix: string): string {
    return `${prefix}_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 7)}`;
  }

  private async persistJob(job: BatchJobState): Promise<void> {
    job.updatedAt = new Date().toISOString();
    this.jobs.set(job.id, job);
    try {
      await redisClient.set(`batch_job:${job.id}`, JSON.stringify(job), 'EX', JOB_TTL_SECONDS);
    } catch {
      // Redis fallback silencioso: la memoria del VPS sigue teniendo el estado vivo
    }
  }

  private cleanupOldMemoryJobs() {
    const cutoff = Date.now() - 4 * 60 * 60 * 1000; // mantener en RAM 4 horas
    for (const [id, j] of this.jobs.entries()) {
      if (j.status !== 'running' && new Date(j.updatedAt).getTime() < cutoff) {
        this.jobs.delete(id);
        this.cancelFlags.delete(id);
        this.skipCooldownFlags.delete(id);
      }
    }
  }

  public async getJob(jobId: string): Promise<BatchJobState | null> {
    const inMem = this.jobs.get(jobId);
    if (inMem) return inMem;
    try {
      const raw = await redisClient.get(`batch_job:${jobId}`);
      if (raw) {
        const parsed = JSON.parse(raw) as BatchJobState;
        this.jobs.set(jobId, parsed);
        return parsed;
      }
    } catch {}
    return null;
  }

  public listJobs(empresaId?: string): BatchJobState[] {
    this.cleanupOldMemoryJobs();
    const thirtyMinAgo = Date.now() - 30 * 60 * 1000;
    const list: BatchJobState[] = [];
    for (const j of this.jobs.values()) {
      if (empresaId && j.empresaId && j.empresaId !== empresaId) continue;
      if (j.dismissed && j.status !== 'running') continue;
      const finishedMs = j.finishedAt ? new Date(j.finishedAt).getTime() : Date.now();
      if (j.status === 'running' || finishedMs >= thirtyMinAgo) {
        list.push(j);
      }
    }
    list.sort((a, b) => new Date(b.startedAt).getTime() - new Date(a.startedAt).getTime());
    return list;
  }

  public cancelJob(jobId: string): boolean {
    const job = this.jobs.get(jobId);
    if (!job) return false;
    this.cancelFlags.set(jobId, true);
    this.skipCooldownFlags.set(jobId, true);
    return true;
  }

  public skipCooldown(jobId: string): boolean {
    if (!this.jobs.has(jobId)) return false;
    this.skipCooldownFlags.set(jobId, true);
    return true;
  }

  public async dismissJob(jobId: string): Promise<boolean> {
    const job = this.jobs.get(jobId);
    if (!job) return false;
    job.dismissed = true;
    await this.persistJob(job);
    return true;
  }

  private async waitInterruptible(job: BatchJobState, seconds: number, cooldownMeta?: Omit<BatchJobCooldown, 'active' | 'secondsRemaining'>): Promise<void> {
    this.skipCooldownFlags.set(job.id, false);
    for (let s = seconds; s > 0; s--) {
      if (this.cancelFlags.get(job.id) || this.skipCooldownFlags.get(job.id)) break;
      if (cooldownMeta) {
        job.cooldown = {
          active: true,
          secondsRemaining: s,
          ...cooldownMeta,
        };
        job.currentStepText =
          cooldownMeta.reason === 'preventive'
            ? `Pausa preventiva anti-bloqueo Shalom (${s}s restantes)...`
            : `Límite Shalom detectado en #${cooldownMeta.orderCodigo || ''}: esperando ${s}s (intento ${cooldownMeta.attempt}/${cooldownMeta.maxAttempts})...`;
        await this.persistJob(job);
      }
      await new Promise((r) => setTimeout(r, 1000));
    }
    job.cooldown = null;
    this.skipCooldownFlags.set(job.id, false);
    await this.persistJob(job);
  }

  // =========================================================================
  // 1. JOB AUTÓNOMO EN VPS: REGISTRO DE PEDIDOS EN SHALOM PRO API
  // =========================================================================
  public async startShalomRegisterJob(input: ShalomRegisterJobInput): Promise<BatchJobState> {
    const empresaId = input.empresaId || 'empresa-master-comikids';
    const jobId = this.generateId('shalom_reg');
    const nowIso = new Date().toISOString();

    const results: Record<string, ShalomRegisterJobItemResult> = {};
    for (const o of input.orders) {
      results[o.pedidoId] = {
        pedidoId: o.pedidoId,
        codigoSeguimiento: o.codigoSeguimiento,
        status: 'pending',
        success: false,
        customerName: o.customerName,
        customerPhone: o.customerPhone,
        customerDni: o.customerDni,
        agencyName: o.agencyName,
        pickupCode: o.pickupCode || input.pickupCode,
        aereo: Boolean(o.aereo),
      };
    }

    const job: BatchJobState = {
      id: jobId,
      type: 'shalom_register',
      empresaId,
      status: 'running',
      title: `Registro Shalom Pro (${input.orders.length} ${input.orders.length === 1 ? 'paquete' : 'paquetes'})`,
      currentStepText: `Iniciando registro en el VPS (0/${input.orders.length})...`,
      total: input.orders.length,
      processed: 0,
      succeeded: 0,
      failed: 0,
      skipped: 0,
      startedAt: nowIso,
      updatedAt: nowIso,
      cooldown: null,
      pinError: null,
      fatalError: null,
      pickupCode: input.pickupCode,
      results,
    };

    this.cancelFlags.set(jobId, false);
    this.skipCooldownFlags.set(jobId, false);
    await this.persistJob(job);

    // Ejecutar de forma 100% desacoplada del request HTTP (no se detiene aunque el usuario cierre la web)
    setImmediate(() => {
      this.runShalomRegisterWorker(job, input).catch(async (err: any) => {
        console.error(`[VPS JOB ${jobId}] Error inesperado:`, err);
        job.status = 'failed';
        job.fatalError = err?.message || 'Error interno en el trabajador VPS';
        job.currentStepText = `Error en proceso VPS: ${job.fatalError}`;
        job.finishedAt = new Date().toISOString();
        await this.persistJob(job);
      });
    });

    return job;
  }

  private async persistSingleShalomRegistrationToSupabase(
    item: ShalomRegisterJobInput['orders'][number],
    res: { oseId?: string; guideNumber?: string; pickupCode?: string }
  ): Promise<void> {
    try {
      const { data: dbOrder } = await supabaseAdmin
        .from('pedidos')
        .select('id, usuario_id, destino_detalle, estado_produccion, estado_envio')
        .eq('id', item.pedidoId)
        .maybeSingle();

      let newDestino = dbOrder?.destino_detalle || item.currentDestinoDetalle || '';
      const cleanDni = String(item.customerDni || '').replace(/\D/g, '').trim();
      if (cleanDni.length >= 6 && !newDestino.includes(cleanDni)) {
        if (newDestino.includes('(DNI')) {
          newDestino = newDestino.replace(/\(DNI[^)]*\)/gi, `(DNI: ${cleanDni})`);
        } else if (newDestino) {
          newDestino = `${newDestino} (DNI: ${cleanDni})`.trim();
        }
      }

      const prodState = dbOrder?.estado_produccion || item.currentEstadoProduccion;
      const envState = dbOrder?.estado_envio || item.currentEstadoEnvio || 'pendiente';
      const nextEnvio = prodState === 'completado' && envState !== 'entregado' ? 'en_camino' : envState;

      const updatePayload: Record<string, any> = {
        registrado_shalom: true,
        rotulado: true,
        estado_envio: nextEnvio,
        shalom_ose_id: res.oseId ? String(res.oseId) : null,
        shalom_numero_guia: res.guideNumber || null,
        shalom_clave_recojo: res.pickupCode || null,
        updated_at: new Date().toISOString(),
      };
      if (newDestino) {
        updatePayload.destino_detalle = newDestino;
      }

      const { error: pedErr } = await supabaseAdmin
        .from('pedidos')
        .update(updatePayload)
        .eq('id', item.pedidoId);

      if (pedErr) {
        console.warn(`[VPS JOB SHALOM DB UPDATE WARN ${item.pedidoId}]`, pedErr.message);
      }

      const targetUserId = dbOrder?.usuario_id || item.usuarioId;
      if (targetUserId) {
        const userPatch: Record<string, any> = {};
        if (item.customerName && item.customerName.trim()) userPatch.nombre_completo = item.customerName.trim();
        if (item.customerPhone && item.customerPhone.replace(/\D/g, '').length >= 7) {
          userPatch.telefono_default = item.customerPhone.replace(/\D/g, '');
        }
        if (Object.keys(userPatch).length > 0) {
          await supabaseAdmin.from('usuarios').update(userPatch).eq('id', targetUserId);
        }
      }
    } catch (err: any) {
      console.warn(`[VPS JOB SHALOM DB EXCEPTION ${item.pedidoId}]`, err?.message);
    }
  }

  private async runShalomRegisterWorker(job: BatchJobState, input: ShalomRegisterJobInput): Promise<void> {
    console.log(`🚀 [VPS JOB ${job.id}] Iniciando registro autónomo en Shalom Pro de ${input.orders.length} paquetes...`);
    let ordersInBurst = 0;
    let shouldHalt = false;

    for (let i = 0; i < input.orders.length; i++) {
      if (this.cancelFlags.get(job.id) || shouldHalt) break;

      const item = input.orders[i];
      const rowPin = String(item.pickupCode || input.pickupCode || '0808').replace(/\D/g, '').slice(0, 4) || '0808';

      // Pausa preventiva anti-bloqueo cada 25 pedidos continuos
      if (ordersInBurst >= 25) {
        console.log(`[VPS JOB ${job.id}] Ráfaga de 25 alcanzada (${i}/${input.orders.length}). Pausa preventiva de 45s.`);
        await this.waitInterruptible(job, 45, {
          reason: 'preventive',
          orderCodigo: item.codigoSeguimiento,
          orderIndex: i + 1,
          pickupCodeUsed: rowPin,
        });
        ordersInBurst = 0;
        if (this.cancelFlags.get(job.id)) break;
      }

      job.results[item.pedidoId] = {
        ...job.results[item.pedidoId],
        status: 'processing',
        pickupCode: rowPin,
      };
      job.currentStepText = `Registrando #${item.codigoSeguimiento} (${item.customerName}) — ${i + 1}/${input.orders.length}...`;
      await this.persistJob(job);

      let orderFinished = false;
      let rateLimitAttempts = 0;
      const maxRateLimitAttempts = 3;

      while (!orderFinished && rateLimitAttempts <= maxRateLimitAttempts) {
        if (this.cancelFlags.get(job.id) || shouldHalt) break;

        if (i > 0 && rateLimitAttempts === 0) {
          const delayMs = Math.floor(3500 + Math.random() * 700);
          await new Promise((r) => setTimeout(r, delayMs));
        }

        if (this.cancelFlags.get(job.id)) break;

        const apiRes = await ShalomController.createOrderDirect({
          order: {
            ...item.orderPayload,
            pickup_code: rowPin,
            declaracion_jurada: normalizeShalomDeclaracionJurada(
              item.orderPayload?.declaracion_jurada || item.orderPayload?.package?.declaracion_jurada
            ),
          },
          auth: input.auth,
        });

        const rawData = apiRes.data || {};
        const oseId = rawData.ose_id || rawData.id;
        const rawGuia = rawData.guide_number || rawData.numero_guia || rawData.guia;
        const fullGuia = rawGuia ? stripShalomSeriePrefix(String(rawGuia)) : undefined;
        const trackingCode = rawData.tracking_code || rawData.codigo || (oseId ? String(oseId) : undefined);

        if (apiRes.success && (oseId || (fullGuia && !fullGuia.startsWith('SH-') && fullGuia !== 'S/G'))) {
          // Persistir INMEDIATAMENTE en Supabase (no esperar al final del lote)
          await this.persistSingleShalomRegistrationToSupabase(item, {
            oseId: oseId ? String(oseId) : undefined,
            guideNumber: fullGuia,
            pickupCode: rowPin,
          });

          job.results[item.pedidoId] = {
            pedidoId: item.pedidoId,
            codigoSeguimiento: item.codigoSeguimiento,
            status: 'success',
            success: true,
            oseId: oseId ? String(oseId) : undefined,
            guideNumber: fullGuia,
            trackingCode,
            pickupCode: rowPin,
            aereo: Boolean(apiRes.aereo ?? item.aereo),
            customerName: item.customerName,
            customerPhone: item.customerPhone,
            customerDni: item.customerDni,
            agencyName: apiRes.agency_official || apiRes.agency_name || item.agencyName,
            agencyFullName: apiRes.agency_full_name || item.agencyName,
            terminalId: apiRes.terminal_id || item.destinyTerminalId,
          };
          job.succeeded++;
          job.processed++;
          ordersInBurst++;
          orderFinished = true;
          await this.persistJob(job);
          break;
        }

        const errMsg = String(apiRes.error || 'Error registrando en Shalom Pro');
        const isRateLimit = Boolean(apiRes.is_rate_limit || isRateLimitMessage(errMsg));

        if (isRateLimit) {
          rateLimitAttempts++;
          if (rateLimitAttempts <= maxRateLimitAttempts) {
            const waitSec = apiRes.retry_after_seconds || 55;
            console.warn(`[VPS JOB ${job.id}] Rate limit en #${item.codigoSeguimiento}. Esperando ${waitSec}s (intento ${rateLimitAttempts}/${maxRateLimitAttempts}).`);
            await this.waitInterruptible(job, waitSec, {
              reason: 'rate_limit',
              orderCodigo: item.codigoSeguimiento,
              orderIndex: i + 1,
              attempt: rateLimitAttempts,
              maxAttempts: maxRateLimitAttempts,
              pickupCodeUsed: rowPin,
            });
            ordersInBurst = 0;
            continue;
          }
        }

        const errLower = errMsg.toLowerCase();
        const isPinError =
          !isRateLimit &&
          (Boolean(apiRes.pickup_code_rejected) ||
            errLower.includes('clave del d') ||
            errLower.includes('clave de ayer') ||
            errLower.includes('dia anterior') ||
            errLower.includes('día anterior') ||
            errLower.includes('reutilizar claves') ||
            (errLower.includes('clave') && errLower.includes('inválid')));

        const isAuthError =
          !isRateLimit &&
          (errLower.includes('autenticar') ||
            errLower.includes('shalom_login_unavailable') ||
            errLower.includes('credenciales') ||
            errLower.includes('unauthorized'));

        job.results[item.pedidoId] = {
          pedidoId: item.pedidoId,
          codigoSeguimiento: item.codigoSeguimiento,
          status: 'error',
          success: false,
          errorMessage: errMsg,
          isRateLimit,
          customerName: item.customerName,
          customerPhone: item.customerPhone,
          customerDni: item.customerDni,
          agencyName: item.agencyName,
          pickupCode: rowPin,
        };
        job.failed++;
        job.processed++;

        if (isPinError || isAuthError) {
          if (isPinError) {
            job.pinError = {
              oldPin: rowPin,
              suggestedPin: getNextShalomPin(rowPin),
              errorMessage: errMsg,
              failedOrderId: item.pedidoId,
            };
          } else {
            job.fatalError = errMsg;
          }
          for (let j = i + 1; j < input.orders.length; j++) {
            const rem = input.orders[j];
            job.results[rem.pedidoId] = {
              pedidoId: rem.pedidoId,
              codigoSeguimiento: rem.codigoSeguimiento,
              status: 'error',
              success: false,
              errorMessage: isPinError
                ? `Shalom Pro rechazó la clave '${rowPin}'. Cambia la clave y reintenta.`
                : 'Despacho detenido para proteger la cuenta por fallo de inicio de sesión en Shalom Pro.',
              customerName: rem.customerName,
              customerPhone: rem.customerPhone,
              customerDni: rem.customerDni,
              agencyName: rem.agencyName,
              pickupCode: rowPin,
            };
            job.failed++;
            job.processed++;
          }
          shouldHalt = true;
        }

        orderFinished = true;
        await this.persistJob(job);
        break;
      }
    }

    job.cooldown = null;
    if (this.cancelFlags.get(job.id)) {
      job.status = 'cancelled';
      job.currentStepText = `Detenido por el usuario (${job.succeeded} registrados, ${job.failed} errores).`;
    } else {
      job.status = 'completed';
      job.currentStepText = `Completado en VPS: ${job.succeeded} registrados${job.failed > 0 ? ` · ${job.failed} con error` : ''}.`;
    }
    job.finishedAt = new Date().toISOString();
    await this.persistJob(job);
    console.log(`✅ [VPS JOB ${job.id}] Finalizado: ${job.succeeded}/${job.total} registrados en Shalom Pro y guardados en Supabase.`);
  }

  // =========================================================================
  // 2. JOB AUTÓNOMO EN VPS: ENTREGA POR BOT DE WHATSAPP + MOVIMIENTO EN BD
  // =========================================================================
  public async startWhatsAppDeliveryJob(input: WhatsAppDeliveryJobInput): Promise<{ job?: BatchJobState; error?: string }> {
    const empresaId = input.empresaId || 'empresa-master-comikids';
    const botOrders = Array.isArray(input.botOrders) ? input.botOrders : [];
    const otherMoves = Array.isArray(input.otherMoves) ? input.otherMoves : [];

    // Pre-validar línea de WhatsApp de la empresa si hay pedidos para enviar por bot
    let senderInstance = '';
    let senderPhone = '';
    if (botOrders.length > 0) {
      const resolution = await TenantController.resolveEmpresaSenderInstance(input.subInstance || 'tenant_Comikids');
      if (resolution.error || !resolution.instanceName) {
        return {
          error:
            resolution.error ||
            'La línea de WhatsApp de tu empresa (Sub-QR) no está conectada. Escanea el código QR de tu empresa antes de iniciar.',
        };
      }
      senderInstance = resolution.instanceName;
      senderPhone = resolution.ownerPhone || '51927781412';
    }

    const jobId = this.generateId('wa_delivery');
    const nowIso = new Date().toISOString();

    const results: Record<string, WhatsAppDeliveryJobItemResult> = {};
    for (const o of botOrders) {
      results[o.orderId] = {
        orderId: o.orderId,
        trackingCode: o.trackingCode,
        customerName: o.customerName,
        phone: o.phone,
        status: 'pending',
        guideNumber: o.guideNumber,
        pickupCode: o.pickupCode || input.pickupCode,
        oseId: o.oseId,
      };
    }

    const job: BatchJobState = {
      id: jobId,
      type: 'whatsapp_delivery',
      empresaId,
      status: 'running',
      title: `Bot WhatsApp Entregados (${botOrders.length} ${botOrders.length === 1 ? 'envío' : 'envíos'})`,
      currentStepText:
        botOrders.length > 0
          ? `Iniciando envíos por Bot en el VPS (0/${botOrders.length})...`
          : `Aplicando movimientos de carpeta en el VPS...`,
      total: botOrders.length,
      processed: 0,
      succeeded: 0,
      failed: 0,
      skipped: otherMoves.length + (input.keptCount || 0),
      startedAt: nowIso,
      updatedAt: nowIso,
      instanceUsed: senderInstance || undefined,
      senderPhone: senderPhone || undefined,
      pickupCode: input.pickupCode,
      otherMovedCount: otherMoves.length,
      keptCount: input.keptCount || 0,
      results,
    };

    this.cancelFlags.set(jobId, false);
    await this.persistJob(job);

    setImmediate(() => {
      this.runWhatsAppDeliveryWorker(job, input, senderInstance, senderPhone).catch(async (err: any) => {
        console.error(`[VPS JOB ${jobId}] Error inesperado:`, err);
        job.status = 'failed';
        job.fatalError = err?.message || 'Error interno en worker de entrega WhatsApp';
        job.currentStepText = `Error en proceso VPS: ${job.fatalError}`;
        job.finishedAt = new Date().toISOString();
        await this.persistJob(job);
      });
    });

    return { job };
  }

  private async runWhatsAppDeliveryWorker(
    job: BatchJobState,
    input: WhatsAppDeliveryJobInput,
    userSenderInstance: string,
    userSenderPhone: string
  ): Promise<void> {
    const todayPeru = getPeruTodayYmd();
    const otherMoves = Array.isArray(input.otherMoves) ? input.otherMoves : [];
    const botOrders = Array.isArray(input.botOrders) ? input.botOrders : [];

    console.log(
      `🚀 [VPS JOB ${job.id}] Iniciando entrega autónoma: ${botOrders.length} envíos Bot WA (${userSenderInstance || 'sin bot'}) + ${otherMoves.length} movimientos sin bot.`
    );

    // 1. Aplicar primero los movimientos de carpeta sin bot directamente en Supabase
    for (const move of otherMoves) {
      try {
        const { estado_envio, estado_produccion } = folderChoiceToEstados(move.targetFolder);
        const { data: orig } = await supabaseAdmin
          .from('pedidos')
          .select('id, campos_personalizados')
          .eq('id', move.orderId)
          .maybeSingle();

        const isRealGuia = Boolean(move.meta?.guia && move.meta.guia !== 'S/G' && !move.meta.guia.startsWith('SH-'));
        const updatePayload: Record<string, any> = {
          estado_envio,
          estado_produccion,
          updated_at: new Date().toISOString(),
          ...(move.meta?.verifiedInShalom || isRealGuia ? { registrado_shalom: true } : {}),
          ...(isRealGuia ? { shalom_numero_guia: move.meta!.guia } : {}),
          ...(move.meta?.pickupCode ? { shalom_clave_recojo: move.meta.pickupCode } : {}),
          ...(move.meta?.oseId ? { shalom_ose_id: String(move.meta.oseId) } : {}),
        };
        if (estado_envio === 'entregado') {
          updatePayload.campos_personalizados = {
            ...((orig?.campos_personalizados as Record<string, any>) || {}),
            fecha_entrega: todayPeru,
          };
        }
        await supabaseAdmin.from('pedidos').update(updatePayload).eq('id', move.orderId);
      } catch (mvErr: any) {
        console.warn(`[VPS JOB ${job.id}] Error moviendo pedido ${move.orderId}:`, mvErr?.message);
      }
    }

    // 2. Enviar por Bot de WhatsApp uno por uno con protección anti-ban + actualizar Supabase de inmediato
    const displayPhone = userSenderPhone ? `(+${userSenderPhone.replace(/^51/, '')})` : '';

    for (let i = 0; i < botOrders.length; i++) {
      if (this.cancelFlags.get(job.id)) break;

      const order = botOrders[i];
      job.results[order.orderId] = {
        ...job.results[order.orderId],
        status: 'sending',
        errorMsg: undefined,
      };

      if (i > 0) {
        const antiBanDelay = Math.floor(Math.random() * 1700) + 2800; // 2.8s - 4.5s
        job.currentStepText = `Anti-Ban VPS: esperando ${(antiBanDelay / 1000).toFixed(1)}s antes de enviar a ${order.customerName} (${i + 1}/${botOrders.length})...`;
        await this.persistJob(job);
        await new Promise((r) => setTimeout(r, antiBanDelay));
        if (this.cancelFlags.get(job.id)) break;
      }

      job.currentStepText = `Enviando (${i + 1}/${botOrders.length}) a ${order.customerName} ${displayPhone}...`;
      await this.persistJob(job);

      let phoneClean = String(order.phone || '').replace(/[^0-9]/g, '');
      if (phoneClean.length === 9) phoneClean = `51${phoneClean}`;

      if (!phoneClean || phoneClean.length < 9) {
        job.results[order.orderId] = {
          ...job.results[order.orderId],
          status: 'error',
          errorMsg: 'Teléfono inválido',
        };
        job.failed++;
        job.processed++;
        await this.persistJob(job);
        continue;
      }

      const rawCode = String(order.trackingCode || '').trim();
      const numbersOnly = rawCode.replace(/^[^\d]*/, '').replace(/\D/g, '') || rawCode;
      const clientDni = String(order.dni || '').replace(/\D/g, '').trim();
      const safeClientName = (order.customerName || 'Clienta').replace(/[^a-zA-Z0-9áéíóúÁÉÍÓÚñÑ_]/g, '_');
      let formattedFileName = order.fileName || `Ticket_Shalom_${safeClientName}_${clientDni || phoneClean.slice(-9)}.pdf`;

      let pdfToSend = order.pdfBase64;
      let guideNumber = order.guideNumber;
      let oseId = order.oseId;
      let individualPickupCode = String(order.pickupCode || '').trim();

      // Si es Shalom y falta PDF / guía / clave, consultar directo en el VPS (reutilizando caché reciente)
      if (order.isShalom !== false) {
        const hasRealGuide = Boolean(guideNumber && guideNumber !== 'S/G' && !guideNumber.startsWith('SH-'));
        const searchKey =
          clientDni ||
          (hasRealGuide ? guideNumber! : '') ||
          oseId ||
          numbersOnly ||
          order.trackingCode ||
          phoneClean.slice(-9);

        if ((!pdfToSend || pdfToSend.length <= 100) || !individualPickupCode || !hasRealGuide) {
          try {
            const officialDoc = await ShalomController.fetchOfficialOrderPdfDirect({
              searchKey,
              dni: clientDni,
              name: order.customerName,
              phone: phoneClean,
              guia: hasRealGuide ? guideNumber : undefined,
              internalCode: numbersOnly,
              forceRefresh: false,
            });
            if (officialDoc && officialDoc.pdfBase64) {
              pdfToSend = officialDoc.pdfBase64;
              if (officialDoc.filename) formattedFileName = officialDoc.filename;
              if (!individualPickupCode && officialDoc.pickupCode) individualPickupCode = officialDoc.pickupCode;
              if (officialDoc.guia) guideNumber = officialDoc.guia;
              if (officialDoc.oseId) oseId = String(officialDoc.oseId);
            }
          } catch (docErr: any) {
            console.warn(`[VPS JOB ${job.id}] PDF fetch warn para ${order.orderId}:`, docErr?.message);
          }
        }
      }

      // Buscar PIN en Supabase si todavía falta
      if (!individualPickupCode) {
        try {
          const { data: dbRow } = await supabaseAdmin
            .from('pedidos')
            .select('shalom_clave_recojo')
            .eq('id', order.orderId)
            .maybeSingle();
          if (dbRow?.shalom_clave_recojo) {
            individualPickupCode = dbRow.shalom_clave_recojo.trim();
          }
        } catch {}
      }
      if (!individualPickupCode) {
        individualPickupCode = input.pickupCode || '0808';
      }

      const cleanGuideNumber = stripShalomSeriePrefix(guideNumber) || guideNumber;
      const finalFileName = buildCleanShalomGuideFileName({
        fileName: formattedFileName,
        customerName: order.customerName,
        guideNumber: cleanGuideNumber,
        fallbackId: clientDni || phoneClean.slice(-9),
      });

      const messageCaption = buildShalomGuideWhatsAppCaption({
        customerName: order.customerName,
        guideNumber: cleanGuideNumber || 'Oficial',
        pickupCode: individualPickupCode,
        agencyName: order.agencyName,
      });

      try {
        try {
          await axios.post(
            `${env.EVOLUTION_API_URL}/chat/setChatLabels/${userSenderInstance}`,
            { number: phoneClean, label: 'Entregado en Shalom' },
            {
              headers: { 'Content-Type': 'application/json', apikey: env.EVOLUTION_API_KEY },
              timeout: 5000,
            }
          );
        } catch {}

        const sentWithPdf = Boolean(pdfToSend && pdfToSend.length > 100);
        if (sentWithPdf && pdfToSend) {
          await EvolutionService.sendWhatsAppMedia(userSenderInstance, phoneClean, pdfToSend, {
            caption: messageCaption,
            fileName: finalFileName,
            mediaType: 'document',
            mimeType: 'application/pdf',
          });
        } else {
          await EvolutionService.sendWhatsAppMessage(userSenderInstance, phoneClean, messageCaption);
        }

        // Persistir estado ENTREGADO + fecha_entrega + metadatos Shalom en Supabase INMEDIATAMENTE
        try {
          const { data: orig } = await supabaseAdmin
            .from('pedidos')
            .select('id, campos_personalizados')
            .eq('id', order.orderId)
            .maybeSingle();

          const isRealGuia = Boolean(guideNumber && guideNumber !== 'S/G' && !guideNumber.startsWith('SH-'));
          const updatePayload: Record<string, any> = {
            estado_envio: 'entregado',
            estado_produccion: 'completado',
            updated_at: new Date().toISOString(),
            ...(order.isShalom !== false || order.verifiedInShalom || isRealGuia ? { registrado_shalom: true } : {}),
            ...(isRealGuia ? { shalom_numero_guia: guideNumber } : {}),
            ...(individualPickupCode ? { shalom_clave_recojo: individualPickupCode } : {}),
            ...(oseId ? { shalom_ose_id: String(oseId) } : {}),
            campos_personalizados: {
              ...((orig?.campos_personalizados as Record<string, any>) || {}),
              fecha_entrega: todayPeru,
            },
          };

          await supabaseAdmin.from('pedidos').update(updatePayload).eq('id', order.orderId);
        } catch (supErr: any) {
          console.warn(`[VPS JOB ${job.id}] Supabase update warn ${order.orderId}:`, supErr?.message);
        }

        job.results[order.orderId] = {
          ...job.results[order.orderId],
          status: 'completed',
          guideNumber,
          pickupCode: individualPickupCode,
          oseId,
          sentWithPdf,
        };
        job.succeeded++;
        job.processed++;
        await this.persistJob(job);
      } catch (sendErr: any) {
        const errMsg = sendErr?.response?.data?.message || sendErr?.message || 'Error al enviar por WhatsApp';
        console.error(`[VPS JOB ${job.id}] Error enviando a ${phoneClean}:`, errMsg);
        job.results[order.orderId] = {
          ...job.results[order.orderId],
          status: 'error',
          errorMsg: String(errMsg),
        };
        job.failed++;
        job.processed++;
        await this.persistJob(job);

        if (String(errMsg).toLowerCase().includes('no está conectada') || String(errMsg).toLowerCase().includes('connection closed')) {
          job.fatalError = String(errMsg);
          for (let j = i + 1; j < botOrders.length; j++) {
            const rem = botOrders[j];
            job.results[rem.orderId] = {
              ...job.results[rem.orderId],
              status: 'error',
              errorMsg: String(errMsg),
            };
            job.failed++;
            job.processed++;
          }
          await this.persistJob(job);
          break;
        }
      }
    }

    if (this.cancelFlags.get(job.id)) {
      job.status = 'cancelled';
      job.currentStepText = `Detenido (${job.succeeded} enviados a Entregados, ${job.failed} errores).`;
    } else {
      job.status = 'completed';
      job.currentStepText = `Completado en VPS: ${job.succeeded} enviados por Bot → Entregados${otherMoves.length > 0 ? ` · ${otherMoves.length} movidos` : ''}${job.failed > 0 ? ` · ${job.failed} con error` : ''}.`;
    }
    job.finishedAt = new Date().toISOString();
    await this.persistJob(job);
    console.log(`✅ [VPS JOB ${job.id}] Entrega Bot finalizada: ${job.succeeded}/${botOrders.length} enviados.`);
  }

  // =========================================================================
  // 3. JOB AUTÓNOMO EN VPS: NOTIFICAR "EN CAMINO A SHALOM" POR WHATSAPP
  // =========================================================================
  public async startWhatsAppDispatchNotifyJob(input: WhatsAppDispatchNotifyJobInput): Promise<{ job?: BatchJobState; error?: string }> {
    const empresaId = input.empresaId || 'empresa-master-comikids';
    const orders = Array.isArray(input.orders) ? input.orders : [];
    if (orders.length === 0) {
      return { error: 'No se enviaron pedidos para notificar.' };
    }

    const resolution = await TenantController.resolveEmpresaSenderInstance(input.subInstance || 'tenant_Comikids');
    if (resolution.error || !resolution.instanceName) {
      return {
        error:
          resolution.error ||
          'La línea de WhatsApp de tu empresa (Sub-QR) no está conectada. Escanea el código QR de la empresa primero.',
      };
    }

    const jobId = this.generateId('wa_dispatch');
    const nowIso = new Date().toISOString();
    const job: BatchJobState = {
      id: jobId,
      type: 'whatsapp_dispatch_notify',
      empresaId,
      status: 'running',
      title: `Aviso En Camino WhatsApp (${orders.length} ${orders.length === 1 ? 'clienta' : 'clientas'})`,
      currentStepText: `Enviando avisos desde el VPS (0/${orders.length})...`,
      total: orders.length,
      processed: 0,
      succeeded: 0,
      failed: 0,
      skipped: 0,
      startedAt: nowIso,
      updatedAt: nowIso,
      instanceUsed: resolution.instanceName,
      senderPhone: resolution.ownerPhone,
      results: {},
    };

    this.cancelFlags.set(jobId, false);
    await this.persistJob(job);

    setImmediate(() => {
      this.runWhatsAppDispatchNotifyWorker(job, input, resolution.instanceName).catch(async (err: any) => {
        job.status = 'failed';
        job.fatalError = err?.message || 'Error enviando avisos por WhatsApp';
        job.currentStepText = `Error en proceso VPS: ${job.fatalError}`;
        job.finishedAt = new Date().toISOString();
        await this.persistJob(job);
      });
    });

    return { job };
  }

  private async runWhatsAppDispatchNotifyWorker(
    job: BatchJobState,
    input: WhatsAppDispatchNotifyJobInput,
    userSenderInstance: string
  ): Promise<void> {
    const labelName = input.labelName || 'Despachando en Shalom';
    for (let i = 0; i < input.orders.length; i++) {
      if (this.cancelFlags.get(job.id)) break;
      const order = input.orders[i];
      const key = order.pedidoId || order.trackingCode || String(i);

      if (i > 0) {
        const delayMs = Math.floor(Math.random() * 2000) + 3000;
        await new Promise((r) => setTimeout(r, delayMs));
        if (this.cancelFlags.get(job.id)) break;
      }

      let phoneClean = String(order.phone || '').replace(/[^0-9]/g, '');
      if (phoneClean.length === 9) phoneClean = `51${phoneClean}`;
      if (!phoneClean || phoneClean.length < 9) {
        job.results[key] = { phone: order.phone, status: 'error', error: 'Teléfono inválido' };
        job.failed++;
        job.processed++;
        await this.persistJob(job);
        continue;
      }

      job.currentStepText = `Notificando a ${order.customerName} (${i + 1}/${input.orders.length})...`;
      await this.persistJob(job);

      const rawCode = String(order.orderCode || order.trackingCode || '').trim();
      const numbersOnly = rawCode.replace(/^[^\d]*/, '').replace(/\D/g, '') || rawCode;
      const messageText = `¡Hola ${order.customerName || 'estimada clienta'}! 👋✨\n\nTu pedido *#${numbersOnly}* ya fue registrado con éxito y se encuentra en camino hacia la *Agencia Shalom (${order.agencyName || 'Destino'})* 📦🚚💨\n\n🔍 *Código de Seguimiento:* ${order.trackingCode || numbersOnly}\n\nEn cuanto sea entregado y pesado en la agencia, te enviaremos tu comprobante oficial con su clave de recojo. 🔐\n\n🌐 *Rastreo en tiempo real:* https://rastrea.shalom.pe\n\n¡Muchas gracias por tu preferencia en Comikids! ❤️`;

      try {
        try {
          await axios.post(
            `${env.EVOLUTION_API_URL}/chat/setChatLabels/${userSenderInstance}`,
            { number: phoneClean, label: labelName },
            { headers: { 'Content-Type': 'application/json', apikey: env.EVOLUTION_API_KEY }, timeout: 5000 }
          );
        } catch {}

        await EvolutionService.sendWhatsAppMessage(userSenderInstance, phoneClean, messageText);
        job.results[key] = { phone: phoneClean, status: 'success' };
        job.succeeded++;
      } catch (err: any) {
        job.results[key] = { phone: phoneClean, status: 'error', error: err?.message };
        job.failed++;
      }
      job.processed++;
      await this.persistJob(job);
    }

    job.status = this.cancelFlags.get(job.id) ? 'cancelled' : 'completed';
    job.currentStepText = `Completado en VPS: ${job.succeeded}/${job.total} clientas notificadas.`;
    job.finishedAt = new Date().toISOString();
    await this.persistJob(job);
  }
}

export const batchJobsService = new BatchJobsManager();
