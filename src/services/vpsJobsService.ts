import { getApiBaseUrl } from '../config/api';

export type VpsBatchJobType = 'shalom_register' | 'whatsapp_delivery' | 'whatsapp_dispatch_notify';
export type VpsBatchJobStatus = 'running' | 'completed' | 'failed' | 'cancelled';

export interface VpsBatchJobCooldown {
  active: boolean;
  secondsRemaining: number;
  reason: 'preventive' | 'rate_limit';
  orderCodigo?: string;
  orderIndex?: number;
  attempt?: number;
  maxAttempts?: number;
  pickupCodeUsed?: string;
}

export interface VpsBatchJobState {
  id: string;
  type: VpsBatchJobType;
  empresaId: string;
  status: VpsBatchJobStatus;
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
  cooldown?: VpsBatchJobCooldown | null;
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

const ACTIVE_JOBS_EVENT = 'incomi_vps_jobs_updated';

export const vpsJobsService = {
  notifyUiRefresh() {
    if (typeof window !== 'undefined') {
      window.dispatchEvent(new CustomEvent(ACTIVE_JOBS_EVENT));
    }
  },

  onUiRefresh(cb: () => void): () => void {
    if (typeof window === 'undefined') return () => {};
    window.addEventListener(ACTIVE_JOBS_EVENT, cb);
    return () => window.removeEventListener(ACTIVE_JOBS_EVENT, cb);
  },

  async startShalomRegisterJob(payload: {
    empresaId?: string;
    pickupCode: string;
    auth?: { email?: string; password?: string; apiKey?: string };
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
  }): Promise<{ success: boolean; jobId?: string; job?: VpsBatchJobState; error?: string }> {
    try {
      const res = await fetch(`${getApiBaseUrl()}/jobs/shalom-register`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(payload),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok || !data?.success) {
        return { success: false, error: data?.error || 'No se pudo iniciar el registro en el VPS.' };
      }
      this.notifyUiRefresh();
      return { success: true, jobId: data.jobId, job: data.job };
    } catch (err: any) {
      return { success: false, error: err?.message || 'Error de conexión con el VPS' };
    }
  },

  async startWhatsAppDeliveryJob(payload: {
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
  }): Promise<{ success: boolean; jobId?: string; job?: VpsBatchJobState; error?: string }> {
    try {
      const res = await fetch(`${getApiBaseUrl()}/jobs/whatsapp-delivery`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(payload),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok || !data?.success) {
        return { success: false, error: data?.error || 'No se pudo iniciar el envío por Bot en el VPS.' };
      }
      this.notifyUiRefresh();
      return { success: true, jobId: data.jobId, job: data.job };
    } catch (err: any) {
      return { success: false, error: err?.message || 'Error de conexión con el VPS' };
    }
  },

  async startWhatsAppDispatchNotifyJob(payload: {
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
  }): Promise<{ success: boolean; jobId?: string; job?: VpsBatchJobState; error?: string }> {
    try {
      const res = await fetch(`${getApiBaseUrl()}/jobs/whatsapp-dispatch-notify`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(payload),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok || !data?.success) {
        return { success: false, error: data?.error || 'No se pudo iniciar la notificación por WhatsApp en el VPS.' };
      }
      this.notifyUiRefresh();
      return { success: true, jobId: data.jobId, job: data.job };
    } catch (err: any) {
      return { success: false, error: err?.message || 'Error de conexión con el VPS' };
    }
  },

  async getJob(jobId: string): Promise<VpsBatchJobState | null> {
    try {
      const res = await fetch(`${getApiBaseUrl()}/jobs/${encodeURIComponent(jobId)}`);
      if (!res.ok) return null;
      const data = await res.json().catch(() => ({}));
      return data?.job || null;
    } catch {
      return null;
    }
  },

  async listActiveJobs(empresaId?: string): Promise<VpsBatchJobState[]> {
    try {
      const qs = empresaId ? `?empresaId=${encodeURIComponent(empresaId)}` : '';
      const res = await fetch(`${getApiBaseUrl()}/jobs/active${qs}`);
      if (!res.ok) return [];
      const data = await res.json().catch(() => ({}));
      return Array.isArray(data?.jobs) ? data.jobs : [];
    } catch {
      return [];
    }
  },

  async cancelJob(jobId: string): Promise<boolean> {
    try {
      const res = await fetch(`${getApiBaseUrl()}/jobs/${encodeURIComponent(jobId)}/cancel`, { method: 'POST' });
      this.notifyUiRefresh();
      return res.ok;
    } catch {
      return false;
    }
  },

  async skipCooldown(jobId: string): Promise<boolean> {
    try {
      const res = await fetch(`${getApiBaseUrl()}/jobs/${encodeURIComponent(jobId)}/skip-cooldown`, { method: 'POST' });
      return res.ok;
    } catch {
      return false;
    }
  },

  async dismissJob(jobId: string): Promise<boolean> {
    try {
      const res = await fetch(`${getApiBaseUrl()}/jobs/${encodeURIComponent(jobId)}/dismiss`, { method: 'POST' });
      this.notifyUiRefresh();
      return res.ok;
    } catch {
      return false;
    }
  },
};
