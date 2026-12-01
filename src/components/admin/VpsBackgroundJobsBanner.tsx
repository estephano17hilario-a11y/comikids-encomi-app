import React, { useEffect, useRef, useState } from 'react';
import {
  Cloud,
  CheckCircle2,
  AlertTriangle,
  Loader2,
  Square,
  X,
  Bot,
  Truck,
  FastForward,
} from 'lucide-react';
import { vpsJobsService, VpsBatchJobState } from '../../services/vpsJobsService';

interface VpsBackgroundJobsBannerProps {
  empresaId: string;
  onDataChanged: () => void;
}

export const VpsBackgroundJobsBanner: React.FC<VpsBackgroundJobsBannerProps> = ({
  empresaId,
  onDataChanged,
}) => {
  const [jobs, setJobs] = useState<VpsBatchJobState[]>([]);
  const [busyJobId, setBusyJobId] = useState<string | null>(null);
  const lastProgressSignatureRef = useRef<string>('');
  const onDataChangedRef = useRef(onDataChanged);
  onDataChangedRef.current = onDataChanged;

  useEffect(() => {
    let active = true;
    let timer: number | null = null;

    const fetchJobs = async () => {
      const list = await vpsJobsService.listActiveJobs(empresaId);
      if (!active) return;

      // Detectar si algún trabajo avanzó o terminó para refrescar los pedidos del tablero en vivo
      const sig = list.map(j => `${j.id}:${j.status}:${j.processed}:${j.succeeded}:${j.failed}`).join('|');
      if (lastProgressSignatureRef.current && sig !== lastProgressSignatureRef.current) {
        onDataChangedRef.current();
      }
      lastProgressSignatureRef.current = sig;
      setJobs(list);

      const hasRunning = list.some(j => j.status === 'running');
      timer = window.setTimeout(fetchJobs, hasRunning ? 2500 : 12000);
    };

    const triggerImmediate = () => {
      if (timer) window.clearTimeout(timer);
      fetchJobs();
    };

    const handleVisibility = () => {
      if (document.visibilityState === 'visible') {
        triggerImmediate();
      }
    };

    fetchJobs();
    const unsubRefresh = vpsJobsService.onUiRefresh(triggerImmediate);
    window.addEventListener('focus', triggerImmediate);
    document.addEventListener('visibilitychange', handleVisibility);

    return () => {
      active = false;
      if (timer) window.clearTimeout(timer);
      unsubRefresh();
      window.removeEventListener('focus', triggerImmediate);
      document.removeEventListener('visibilitychange', handleVisibility);
    };
  }, [empresaId]);

  if (jobs.length === 0) return null;

  const handleCancel = async (job: VpsBatchJobState) => {
    if (busyJobId) return;
    if (!window.confirm(`¿Detener "${job.title}" en el VPS? Lo ya completado queda guardado.`)) return;
    setBusyJobId(job.id);
    try {
      await vpsJobsService.cancelJob(job.id);
    } finally {
      setBusyJobId(null);
    }
  };

  const handleSkipCooldown = async (job: VpsBatchJobState) => {
    if (busyJobId) return;
    setBusyJobId(job.id);
    try {
      await vpsJobsService.skipCooldown(job.id);
    } finally {
      setBusyJobId(null);
    }
  };

  const handleDismiss = async (job: VpsBatchJobState) => {
    if (busyJobId) return;
    setBusyJobId(job.id);
    try {
      await vpsJobsService.dismissJob(job.id);
      setJobs(prev => prev.filter(j => j.id !== job.id));
    } finally {
      setBusyJobId(null);
    }
  };

  return (
    <div className="space-y-2" data-no-print="true">
      {jobs.map(job => {
        const isRunning = job.status === 'running';
        const isCompleted = job.status === 'completed';
        const isCancelled = job.status === 'cancelled';
        const pct = job.total > 0 ? Math.min(100, Math.round((job.processed / job.total) * 100)) : 0;
        const isShalom = job.type === 'shalom_register';

        return (
          <div
            key={job.id}
            className={`rounded-2xl border p-3 sm:p-3.5 backdrop-blur-xl shadow-lg transition-all ${
              isRunning
                ? 'bg-gradient-to-r from-indigo-950/90 via-slate-900/95 to-emerald-950/80 border-cyan-400/50'
                : isCompleted && job.failed === 0
                ? 'bg-emerald-950/75 border-emerald-500/45'
                : isCancelled
                ? 'bg-amber-950/75 border-amber-500/45'
                : 'bg-rose-950/75 border-rose-500/45'
            }`}
          >
            <div className="flex flex-wrap items-start justify-between gap-2">
              <div className="flex items-start gap-2.5 min-w-0 flex-1">
                <div
                  className={`w-9 h-9 rounded-xl flex items-center justify-center shrink-0 ${
                    isRunning
                      ? 'bg-cyan-500/20 text-cyan-300 border border-cyan-400/40'
                      : isCompleted && job.failed === 0
                      ? 'bg-emerald-500/20 text-emerald-300 border border-emerald-400/40'
                      : 'bg-amber-500/20 text-amber-300 border border-amber-400/40'
                  }`}
                >
                  {isRunning ? (
                    <Loader2 className="w-4 h-4 animate-spin" />
                  ) : isCompleted && job.failed === 0 ? (
                    <CheckCircle2 className="w-4 h-4" />
                  ) : (
                    <AlertTriangle className="w-4 h-4" />
                  )}
                </div>

                <div className="min-w-0 flex-1">
                  <div className="flex flex-wrap items-center gap-1.5">
                    <span className="inline-flex items-center gap-1 px-1.5 py-0.5 rounded-md bg-white/10 text-[10px] font-black text-cyan-200 uppercase tracking-wide">
                      <Cloud className="w-3 h-3" />
                      VPS Autónomo
                    </span>
                    <span className="inline-flex items-center gap-1 text-xs sm:text-sm font-black text-white">
                      {isShalom ? <Truck className="w-3.5 h-3.5 text-cyan-300" /> : <Bot className="w-3.5 h-3.5 text-emerald-300" />}
                      {job.title}
                    </span>
                  </div>

                  <p className="text-xs text-slate-200 font-medium mt-0.5 leading-snug break-words">
                    {job.currentStepText}
                  </p>

                  {isRunning && (
                    <p className="text-[10px] sm:text-[11px] text-emerald-300/90 font-semibold mt-0.5">
                      Continúa automáticamente en el servidor aunque cierres la web o bloquees tu celular.
                    </p>
                  )}

                  {job.pinError && (
                    <p className="text-[11px] text-amber-300 font-bold mt-1">
                      ⚠️ Shalom rechazó la clave {job.pinError.oldPin}: abre Registro Shalom y cambia la clave (ej. {job.pinError.suggestedPin}).
                    </p>
                  )}
                  {job.fatalError && !job.pinError && (
                    <p className="text-[11px] text-rose-300 font-bold mt-1">
                      ⚠️ {job.fatalError}
                    </p>
                  )}
                </div>
              </div>

              {/* Acciones */}
              <div className="flex items-center gap-1.5 shrink-0">
                {isRunning && job.cooldown?.active && (
                  <button
                    type="button"
                    onClick={() => handleSkipCooldown(job)}
                    disabled={busyJobId === job.id}
                    className="px-2.5 py-1.5 rounded-xl bg-amber-500/20 hover:bg-amber-500/35 border border-amber-400/40 text-amber-200 text-[11px] font-black inline-flex items-center gap-1 cursor-pointer disabled:opacity-50"
                  >
                    <FastForward className="w-3 h-3" />
                    Omitir ({job.cooldown.secondsRemaining}s)
                  </button>
                )}

                {isRunning ? (
                  <button
                    type="button"
                    onClick={() => handleCancel(job)}
                    disabled={busyJobId === job.id}
                    className="px-2.5 py-1.5 rounded-xl bg-rose-500/20 hover:bg-rose-500/35 border border-rose-400/40 text-rose-200 text-[11px] font-black inline-flex items-center gap-1 cursor-pointer disabled:opacity-50"
                  >
                    <Square className="w-3 h-3 fill-current" />
                    Detener
                  </button>
                ) : (
                  <button
                    type="button"
                    onClick={() => handleDismiss(job)}
                    disabled={busyJobId === job.id}
                    className="px-2.5 py-1.5 rounded-xl bg-white/10 hover:bg-white/20 border border-white/15 text-slate-100 text-[11px] font-black inline-flex items-center gap-1 cursor-pointer disabled:opacity-50"
                  >
                    <X className="w-3.5 h-3.5" />
                    Ocultar
                  </button>
                )}
              </div>
            </div>

            {/* Barra de progreso + métricas */}
            <div className="mt-2.5 space-y-1">
              <div className="h-2 rounded-full bg-slate-950/80 overflow-hidden border border-white/10">
                <div
                  className={`h-full transition-all duration-500 ${
                    isRunning
                      ? 'bg-gradient-to-r from-cyan-400 via-indigo-400 to-emerald-400'
                      : isCompleted && job.failed === 0
                      ? 'bg-emerald-400'
                      : 'bg-amber-400'
                  }`}
                  style={{ width: `${pct}%` }}
                />
              </div>
              <div className="flex flex-wrap items-center justify-between gap-2 text-[11px] font-bold text-slate-300">
                <span>
                  Avance: <strong className="text-white">{job.processed}/{job.total}</strong> ({pct}%)
                </span>
                <div className="flex items-center gap-2.5">
                  <span className="text-emerald-300">✓ {job.succeeded} exitosos</span>
                  {job.failed > 0 && <span className="text-rose-300">✕ {job.failed} con error</span>}
                </div>
              </div>
            </div>
          </div>
        );
      })}
    </div>
  );
};
