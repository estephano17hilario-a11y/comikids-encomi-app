import React, { useState, useEffect, useMemo } from 'react';
import { createPortal } from 'react-dom';
import { Pedido, TallerConfig } from '../../types/database.types';
import { downloadShalomExcel, extractShalomDni, extractShalomPhone, extractShalomOrigen } from '../../utils/shalomExcelExporter';
import { resolveShalomAgencyDetails, isShalomOrderAereo } from '../../utils/shalomAgencyResolver';
import { ShalomTransportSwitch, ShalomModalidad } from '../common/ShalomTransportSwitch';
import {
  ShalomApiService,
  ShalomDispatchResult,
  SHALOM_DECLARACION_JURADA_OPTIONS,
  ShalomDeclaracionJuradaCode,
} from '../../services/shalomApiService';
import { vpsJobsService } from '../../services/vpsJobsService';
import { getApiBaseUrl } from '../../config/api';
import { validateShalomPin, formatShalomPin, getDailyShalomPin, getNextShalomPin, saveUsedShalomPin, getLastUsedShalomPinInfo } from '../../utils/formatters';

import {
  X,
  FileSpreadsheet,
  CheckCircle2,
  AlertCircle,
  Package,
  ShieldCheck,
  Building2,
  Filter,
  Loader2,
  Send,
  Download,
  MessageSquare,
  Check,
  AlertTriangle,
  RefreshCw,
  Edit2,
  ExternalLink,
  Truck,
  KeyRound,
  Timer,
  Info
} from 'lucide-react';


import { useAuth } from '../../context/AuthContext';

interface Props {
  pedidos: Pedido[];
  totalSelectedCount: number;
  tallerConfig: TallerConfig;
  onClose: () => void;
  onRegistered: (results: Array<{ pedidoId: string; oseId?: string; guideNumber?: string; pickupCode?: string; dni?: string; phone?: string; name?: string }>) => Promise<void>;
}


export const ShalomRegisterModal: React.FC<Props> = ({
  pedidos,
  totalSelectedCount,
  tallerConfig,
  onClose,
  onRegistered
}) => {
  const { empresaConfig, currentEmpresa } = useAuth();
  const isShalomExcelMode = empresaConfig?.shalom_modo === 'excel';
  const activeEmpresaId = currentEmpresa?.id || tallerConfig?.empresa_id || 'empresa-master-comikids';

  // Estado de edición de datos por pedido
  const [editedData, setEditedData] = useState<Record<string, { dni: string; phone: string; name: string; pickupCode?: string; aereo?: boolean }>>({});
  const [batchModalidad, setBatchModalidad] = useState<ShalomModalidad>('terrestre');
  const [declaracionJurada, setDeclaracionJurada] = useState<ShalomDeclaracionJuradaCode>('ropa');
  const [activeTab, setActiveTab] = useState<'audit' | 'dispatching' | 'finished'>('audit');
  
  // Estados de despacho
  const [dispatchResults, setDispatchResults] = useState<Record<string, ShalomDispatchResult>>({});
  const [isDispatching, setIsDispatching] = useState(false);
  const [progressIndex, setProgressIndex] = useState(0);
  const [currentBatchTotal, setCurrentBatchTotal] = useState(pedidos.length);
  const [retryingIds, setRetryingIds] = useState<Record<string, boolean>>({});

  // Estados de pausa inteligente anti-bloqueo Shalom (límite de ~30 pedidos)
  const [cooldownState, setCooldownState] = useState<{
    active: boolean;
    secondsRemaining: number;
    reason: 'preventive' | 'rate_limit';
    orderCodigo?: string;
    orderIndex?: number;
    attempt?: number;
    maxAttempts?: number;
    pickupCodeUsed?: string;
  } | null>(null);

  const [activeVpsJobId, setActiveVpsJobId] = useState<string | null>(null);
  const [vpsStepText, setVpsStepText] = useState<string>('');
  const isMountedRef = React.useRef(true);
  const pollTimerRef = React.useRef<number | null>(null);
  
  // Estados de WhatsApp sync
  const [isSyncingWhatsApp, setIsSyncingWhatsApp] = useState(false);
  const [whatsAppSyncDone, setWhatsAppSyncDone] = useState(false);
  const [whatsAppSyncCount, setWhatsAppSyncCount] = useState(0);

  // Estados de Descarga de PDFs
  const [downloadingPdfIds, setDownloadingPdfIds] = useState<Record<string, boolean>>({});
  const [downloadingAll, setDownloadingAll] = useState(false);

  // Clave de recojo para Shalom:
  // 1. Detecta la clave utilizada en la sesión de hoy vs ayer para evitar rechazos automáticos
  // 2. Si la última clave fue utilizada ayer, Shalom PROHÍBE reutilizarla: sugerir la siguiente clave segura
  // 3. Clave registrada en los pedidos si es válida y diferente a la de ayer
  // 4. Predeterminado oficial seguro 0808 (o 0707 si ayer se usó 0808)
  const lastPinInfo = useMemo(() => getLastUsedShalomPinInfo(), []);

  const initialPinCandidate = useMemo(() => {
    // Si hoy ya se utilizó exitosamente una clave en esta misma fecha, mantenerla
    if (lastPinInfo.isToday && lastPinInfo.pin) {
      return lastPinInfo.pin;
    }
    // Si la última clave guardada es de ayer, Shalom no permitirá reutilizarla
    if (lastPinInfo.isYesterday && lastPinInfo.pin) {
      return getNextShalomPin(lastPinInfo.pin);
    }
    const orderPin = pedidos.find(p => p.shalom_clave_recojo && p.shalom_clave_recojo.trim().length === 4)?.shalom_clave_recojo?.trim();
    if (orderPin && orderPin !== lastPinInfo.pin) return orderPin;
    return lastPinInfo.pin === '0808' ? '0707' : '0808';
  }, [pedidos, lastPinInfo]);

  const [pickupCode, setPickupCode] = useState(() => initialPinCandidate);

  // Detección preventiva de conflicto con la clave del día anterior
  const isYesterdayConflict = Boolean(
    lastPinInfo.isYesterday &&
    lastPinInfo.pin &&
    pickupCode === lastPinInfo.pin
  );
  const suggestedAlternativePin = useMemo(() => {
    return lastPinInfo.pin ? getNextShalomPin(lastPinInfo.pin) : '0707';
  }, [lastPinInfo]);

  const [pinErrorState, setPinErrorState] = useState<{
    oldPin: string;
    suggestedPin: string;
    errorMessage: string;
    failedOrderId?: string;
  } | null>(null);
  const [customPinInput, setCustomPinInput] = useState<string>('');

  // Modo tradicional Excel fallback
  const [isExportingExcel, setIsExportingExcel] = useState(false);

  // Sincronización dinámica de agencias con API (Cron 23:59 & manual)
  const [isSyncingAgencies, setIsSyncingAgencies] = useState(false);
  const [syncAgenciesReport, setSyncAgenciesReport] = useState<string | null>(null);

  const handleSyncAgenciesApi = async () => {
    setIsSyncingAgencies(true);
    setSyncAgenciesReport(null);
    try {
      const res = await fetch(`${getApiBaseUrl()}/shalom/sync-agencies`, { method: 'POST' });
      const data = await res.json();
      if (data.success && data.report) {
        setSyncAgenciesReport(`✓ Sincronizadas ${data.report.totalAgenciesFromApi} agencias (${data.report.newAgenciesCount} nuevas, ${data.report.updatedAgenciesCount} modificadas, ${data.report.updatedOrdersCount} pedidos actualizados).`);
      } else {
        setSyncAgenciesReport(`Aviso: ${data.error || 'Error al conectar con la API de Shalom'}`);
      }
    } catch {
      setSyncAgenciesReport('Error de conexión al sincronizar con la API de Shalom.');
    } finally {
      setIsSyncingAgencies(false);
    }
  };

  useEffect(() => {
    isMountedRef.current = true;
    document.body.style.overflow = 'hidden';
    return () => {
      // Cerrar la ventana o salir de la web NUNCA cancela el trabajo en el VPS:
      // solo detenemos el polling visual en este dispositivo.
      isMountedRef.current = false;
      if (pollTimerRef.current) {
        window.clearTimeout(pollTimerRef.current);
        pollTimerRef.current = null;
      }
      document.body.style.overflow = '';
    };
  }, []);

  // Inicializar mapa de edición una sola vez al abrir el modal asegurando que todos adopten pickupCode
  const initializedRef = React.useRef(false);
  useEffect(() => {
    if (!initializedRef.current && pedidos.length > 0) {
      initializedRef.current = true;
      const initial: Record<string, { dni: string; phone: string; name: string; pickupCode?: string; aereo?: boolean }> = {};
      for (const p of pedidos) {
        initial[p.id] = {
          dni: extractShalomDni(p) || '',
          phone: extractShalomPhone(p) || '',
          name: p.usuario?.nombre_completo || 'Cliente',
          // Todos los pedidos en este lote adoptan inicialmente la clave exacta del recuadro
          pickupCode: pickupCode || initialPinCandidate,
          // Predeterminado en Terrestre (false); si el pedido fue marcado como Aéreo, lo respeta
          aereo: isShalomOrderAereo(p),
        };
      }
      setEditedData(initial);
      const allAereo = pedidos.length > 0 && pedidos.every(p => isShalomOrderAereo(p));
      setBatchModalidad(allAereo ? 'aereo' : 'terrestre');
    }
  }, [pedidos, pickupCode, initialPinCandidate]);


  const origen = extractShalomOrigen(tallerConfig) || 'AV MEXICO CO';
  const totalCount = pedidos.length;
  const motorizadoFilteredOut = totalSelectedCount - pedidos.length;

  const [dismissDateWarning, setDismissDateWarning] = useState(false);

  const today = new Date();
  const todayStr = `${today.getFullYear()}-${String(today.getMonth() + 1).padStart(2, '0')}-${String(today.getDate()).padStart(2, '0')}`;

  // Pedidos con fecha programada diferente a hoy
  const differentDateOrders = useMemo(() => {
    return pedidos.filter(p => {
      if (!p.fecha_limite) return false;
      const orderDate = p.fecha_limite.split('T')[0];
      return orderDate !== todayStr;
    });
  }, [pedidos, todayStr]);

  // Validación de datos por fila con resolución canónica anti-errores
  const auditedRows = useMemo(() => {
    return pedidos.map(p => {
      const row = editedData[p.id] || {
        dni: extractShalomDni(p) || '',
        phone: extractShalomPhone(p) || '',
        name: p.usuario?.nombre_completo || 'Cliente',
        aereo: isShalomOrderAereo(p),
      };
      const agencyDetails = resolveShalomAgencyDetails(p.destino_detalle);
      const destino = agencyDetails.officialDestination;
      const cleanDni = row.dni.replace(/\D/g, '');
      const cleanPhone = row.phone.replace(/\D/g, '');
      const isDniValid = cleanDni.length >= 6 || row.dni.length >= 6;
      const isPhoneValid = cleanPhone.length >= 7 || row.phone.length >= 7;
      // Si la agencia no se pudo identificar, el resolver devuelve Lima Tingo María por defecto:
      // ese pedido NO debe enviarse a Shalom hasta corregir el destino (el paquete iría a Lima).
      const isComplete = Boolean(row.name && destino && agencyDetails.isVerified);

      return {
        pedido: p,
        data: row,
        destino,
        agencyDetails,
        isDniValid,
        isPhoneValid,
        isComplete,
      };
    });
  }, [pedidos, editedData]);


  const allValid = auditedRows.every(r => r.isComplete);

  const handleDataChange = (id: string, field: 'dni' | 'phone' | 'name' | 'pickupCode', value: string) => {
    setEditedData(prev => ({
      ...prev,
      [id]: {
        ...(prev[id] || { dni: '', phone: '', name: '' }),
        [field]: value,
      },
    }));
  };

  const handleRowModalidadChange = (id: string, next: ShalomModalidad) => {
    setEditedData(prev => ({
      ...prev,
      [id]: {
        ...(prev[id] || { dni: '', phone: '', name: '' }),
        aereo: next === 'aereo',
      },
    }));
  };

  const handleBatchModalidadChange = (next: ShalomModalidad) => {
    setBatchModalidad(next);
    const isAereo = next === 'aereo';
    setEditedData(prev => {
      const updated = { ...prev };
      for (const p of pedidos) {
        updated[p.id] = {
          ...(updated[p.id] || {
            dni: extractShalomDni(p) || '',
            phone: extractShalomPhone(p) || '',
            name: p.usuario?.nombre_completo || 'Cliente',
            pickupCode,
          }),
          aereo: isAereo,
        };
      }
      return updated;
    });
  };

  // Aplicar nueva clave personalizada o sugerida y reintentar todo en 1 clic
  const handleApplyNewPinAndRetryAll = (newPinToApply: string) => {
    const pin = formatShalomPin(newPinToApply);
    const check = validateShalomPin(pin);
    if (!check.isValid) {
      alert(`Clave inválida: ${check.error}`);
      return;
    }
    setPickupCode(pin);
    setEditedData(prev => {
      const next = { ...prev };
      for (const p of pedidos) {
        next[p.id] = {
          ...(next[p.id] || { dni: '', phone: '', name: '' }),
          pickupCode: pin,
        };
      }
      return next;
    });
    setPinErrorState(null);
    setCustomPinInput('');
    saveUsedShalomPin(pin);
    handleStartApiDispatch(pin, true);
  };

  // Reintento individual para un paquete específico con clave personalizada
  const handleRetrySingleOrder = async (pedidoId: string) => {
    const row = auditedRows.find(r => r.pedido.id === pedidoId);
    if (!row) return;

    const rowPickupCode = formatShalomPin(row.data.pickupCode || pickupCode);
    const pinCheck = validateShalomPin(rowPickupCode);
    if (!pinCheck.isValid) {
      alert(`Clave de recojo inválida para este paquete: ${pinCheck.error}`);
      return;
    }

    setRetryingIds(prev => ({ ...prev, [pedidoId]: true }));

    const auth = {
      email: tallerConfig.shalom_email || 'milagrosjanetamis@gmail.com',
      password: tallerConfig.shalom_password || '986398Mi$',
    };

    const remitenteDoc = (tallerConfig.remitente_dni || tallerConfig.ruc_dni || '42020312').replace(/\D/g, '') || '42020312';
    const remitenteTel = (tallerConfig.remitente_celular || tallerConfig.celular_taller || '927781412').replace(/\D/g, '') || '927781412';

    const payload = {
      pedidoId: row.pedido.id,
      codigoSeguimiento: row.pedido.codigo_seguimiento,
      pickup_code: rowPickupCode,
      aereo: Boolean(row.data.aereo),
      declaracion_jurada: declaracionJurada,
      destinyTerminalId: row.agencyDetails.terminalId,
      agencyCode: row.agencyDetails.code,
      agencyOfficialName: row.agencyDetails.officialDestination,
      remitente: {
        nombre: tallerConfig.nombre_taller || 'ENCOMI TALLER',
        documento: remitenteDoc,
        telefono: remitenteTel,
        agenciaOrigen: origen,
      },
      destinatario: {
        nombre: row.data.name,
        documento: row.data.dni,
        telefono: row.data.phone,
        agenciaDestino: row.destino,
        destinyTerminalId: row.agencyDetails.terminalId,
        agencyCode: row.agencyDetails.code,
        direccionFisica: row.pedido.destino_detalle,
      },
      paquete: {
        descripcion: row.pedido.detalles_bordado || 'PRENDAS DE TEXTIL / ENCOMIENDA',
        cantidadBultos: 1,
        tipoEnvio: 'PAGADO' as const,
      },
    };

    try {
      const res = await ShalomApiService.registerOrder(payload, auth);
      res.pickupCode = rowPickupCode;

      if (res.success && (res.oseId || (res.guideNumber && !res.guideNumber.startsWith('SH-') && res.guideNumber !== 'S/G'))) {
        try {
          const clientCtx = {
            dni: row.data.dni,
            phone: row.data.phone,
            name: row.data.name,
            guia: res.guideNumber,
          };
          const pdfKey = String(res.oseId || res.guideNumber || res.trackingCode || row.data.phone);
          const pdfBase64 = await ShalomApiService.fetchVoucherPdfBase64(pdfKey, auth, clientCtx);
          if (pdfBase64 && pdfBase64.length > 100) {
            res.pdfBase64 = pdfBase64;
          }
        } catch (pdfErr) {
          console.warn('[FETCH SHALOM VOUCHER PDF AFTER RETRY WARN]', pdfErr);
        }

        try {
          await onRegistered([{
            pedidoId: row.pedido.id,
            oseId: res.oseId ? String(res.oseId) : undefined,
            guideNumber: res.guideNumber,
            pickupCode: rowPickupCode,
            dni: row.data.dni,
            phone: row.data.phone,
            name: row.data.name,
          }]);
        } catch (onRegErr) {
          console.warn('[ON REGISTERED RETRY WARN]', onRegErr);
        }

        saveUsedShalomPin(rowPickupCode);
        handleDataChange(pedidoId, 'pickupCode', rowPickupCode);
      }

      setDispatchResults(prev => ({ ...prev, [pedidoId]: res }));
    } catch (err: any) {
      setDispatchResults(prev => ({
        ...prev,
        [pedidoId]: {
          pedidoId: row.pedido.id,
          codigoSeguimiento: row.pedido.codigo_seguimiento,
          success: false,
          errorMessage: err.message || 'Error de conexión',
          customerPhone: row.data.phone,
          customerName: row.data.name,
          agencyName: row.destino,
          pickupCode: rowPickupCode,
        },
      }));
    } finally {
      setRetryingIds(prev => ({ ...prev, [pedidoId]: false }));
    }
  };


  // 1. DESPACHO AUTOMÁTICO VÍA API 100% AUTÓNOMO EN EL VPS (No se detiene si el usuario sale de la web)
  const handleStartApiDispatch = async (overridePin?: string, onlyPending?: boolean) => {
    if (isDispatching) return;

    const activePin = overridePin ? formatShalomPin(overridePin) : pickupCode;
    const pinCheck = validateShalomPin(activePin);
    if (!pinCheck.isValid) {
      alert(`Clave de recojo inválida: ${pinCheck.error}`);
      return;
    }

    // Comprobación preventiva ANTES de despachar para no fallar "a mitad de camino"
    if (lastPinInfo.isYesterday && lastPinInfo.pin && activePin === lastPinInfo.pin) {
      alert(
        `⚠️ ATENCIÓN PREVIA SHALOM PRO:\n\n` +
        `La clave '${activePin}' fue utilizada el día de ayer (${lastPinInfo.dateStr}).\n\n` +
        `La política estricta de Shalom Pro prohíbe reutilizar la misma clave de recojo dos días consecutivos. ` +
        `Si intentas despachar con ella, Shalom cancelará los paquetes a mitad de camino.\n\n` +
        `Por favor cámbiala en el recuadro por otra clave de 4 dígitos (te sugerimos '${suggestedAlternativePin}').`
      );
      return;
    }

    if (overridePin) {
      setPickupCode(activePin);
    }

    const rowsToProcess = onlyPending
      ? auditedRows.filter(r => !dispatchResults[r.pedido.id]?.success)
      : auditedRows;

    if (rowsToProcess.length === 0) return;

    for (const row of rowsToProcess) {
      const rowPin = overridePin ? activePin : formatShalomPin(row.data.pickupCode || activePin);
      if (rowPin.length !== 4) {
        alert(`La clave de recojo para el pedido #${row.pedido.codigo_seguimiento} debe tener exactamente 4 dígitos.`);
        return;
      }
    }

    setPinErrorState(null);
    setCooldownState(null);
    setIsDispatching(true);
    setActiveTab('dispatching');
    setCurrentBatchTotal(rowsToProcess.length);
    setProgressIndex(0);
    setVpsStepText(`Enviando lote de ${rowsToProcess.length} paquetes al VPS...`);

    const auth = {
      email: tallerConfig.shalom_email || 'milagrosjanetamis@gmail.com',
      password: tallerConfig.shalom_password || '986398Mi$',
    };
    const remitenteDoc = (tallerConfig.remitente_dni || tallerConfig.ruc_dni || '42020312').replace(/\D/g, '') || '42020312';
    const remitenteTel = (tallerConfig.remitente_celular || tallerConfig.celular_taller || '927781412').replace(/\D/g, '') || '927781412';

    const ordersPayload = rowsToProcess.map(row => {
      const rowPin = overridePin ? activePin : formatShalomPin(row.data.pickupCode || activePin);
      const isAereo = Boolean(row.data.aereo);
      return {
        pedidoId: row.pedido.id,
        codigoSeguimiento: row.pedido.codigo_seguimiento,
        pickupCode: rowPin,
        aereo: isAereo,
        destinyTerminalId: row.agencyDetails.terminalId,
        agencyCode: row.agencyDetails.code,
        agencyOfficialName: row.agencyDetails.officialDestination,
        customerName: row.data.name,
        customerPhone: row.data.phone,
        customerDni: row.data.dni,
        agencyName: row.destino,
        currentDestinoDetalle: row.pedido.destino_detalle,
        currentEstadoProduccion: row.pedido.estado_produccion,
        currentEstadoEnvio: row.pedido.estado_envio,
        usuarioId: row.pedido.usuario_id,
        orderPayload: {
          pickup_code: rowPin,
          aereo: isAereo,
          declaracion_jurada: declaracionJurada,
          destiny_terminal_id: row.agencyDetails.terminalId,
          destination_agency: row.agencyDetails.officialDestination,
          destination_agency_code: row.agencyDetails.code,
          destination_agency_full_name: row.agencyDetails.agencyName,
          sender: {
            name: tallerConfig.nombre_taller || 'ENCOMI TALLER',
            document_number: remitenteDoc,
            phone: remitenteTel,
            origin_agency: origen,
          },
          receiver: {
            name: row.data.name,
            document_number: row.data.dni,
            phone: row.data.phone,
            destination_agency: row.agencyDetails.officialDestination,
            destination_agency_code: row.agencyDetails.code,
            destiny_terminal_id: row.agencyDetails.terminalId,
            address: row.pedido.destino_detalle,
          },
          package: {
            description: row.pedido.detalles_bordado || 'PRENDAS DE TEXTIL / ENCOMIENDA',
            pieces: 1,
            payment_type: 'PAGADO',
            internal_code: row.pedido.codigo_seguimiento,
          },
        },
      };
    });

    const startRes = await vpsJobsService.startShalomRegisterJob({
      empresaId: activeEmpresaId,
      pickupCode: activePin,
      auth,
      orders: ordersPayload,
    });

    if (!startRes.success || !startRes.jobId) {
      alert(`⚠️ ${startRes.error || 'No se pudo iniciar el despacho en el VPS.'}`);
      setIsDispatching(false);
      setActiveTab('audit');
      return;
    }

    const jobId = startRes.jobId;
    setActiveVpsJobId(jobId);

    // Mantener resultados previos si estamos reanudando solo pendientes
    const baseResultsMap: Record<string, ShalomDispatchResult> = { ...dispatchResults };

    const pollJob = async () => {
      if (!isMountedRef.current) return;
      const job = await vpsJobsService.getJob(jobId);
      if (!isMountedRef.current) return;

      if (!job) {
        pollTimerRef.current = window.setTimeout(pollJob, 2000);
        return;
      }

      setProgressIndex(Math.min(job.processed + (job.status === 'running' ? 1 : 0), job.total));
      setVpsStepText(job.currentStepText || '');
      setCooldownState(job.cooldown || null);
      if (job.pinError) {
        setPinErrorState(job.pinError);
        setCustomPinInput(job.pinError.suggestedPin);
      }

      const mergedResults: Record<string, ShalomDispatchResult> = { ...baseResultsMap };
      for (const [pedId, item] of Object.entries(job.results || {})) {
        if (!item || item.status === 'pending' || item.status === 'processing') continue;
        mergedResults[pedId] = {
          pedidoId: item.pedidoId || pedId,
          codigoSeguimiento: item.codigoSeguimiento,
          success: Boolean(item.success),
          oseId: item.oseId,
          guideNumber: item.guideNumber,
          trackingCode: item.trackingCode,
          pickupCode: item.pickupCode,
          aereo: item.aereo,
          customerPhone: item.customerPhone,
          customerName: item.customerName,
          agencyName: item.agencyName,
          agencyFullName: item.agencyFullName,
          terminalId: item.terminalId,
          errorMessage: item.errorMessage,
          isRateLimit: item.isRateLimit,
          retryAfterSeconds: item.retryAfterSeconds,
        };
      }
      setDispatchResults(mergedResults);

      if (job.status === 'running') {
        pollTimerRef.current = window.setTimeout(pollJob, 1200);
        return;
      }

      // Finalizó en el VPS
      setIsDispatching(false);
      setCooldownState(null);
      setActiveTab('finished');
      vpsJobsService.notifyUiRefresh();

      const successfulIds = Object.keys(mergedResults).filter(id => mergedResults[id]?.success);
      if (successfulIds.length > 0) {
        saveUsedShalomPin(activePin);
        try {
          const successResults = successfulIds.map(id => {
            const res = mergedResults[id];
            const row = auditedRows.find(r => r.pedido.id === id);
            const finalPin = overridePin || res?.pickupCode || row?.data.pickupCode || activePin;
            return {
              pedidoId: id,
              oseId: res?.oseId ? String(res.oseId) : undefined,
              guideNumber: res?.guideNumber,
              pickupCode: finalPin,
              dni: row?.data.dni,
              phone: row?.data.phone,
              name: row?.data.name,
            };
          });
          await onRegistered(successResults);
        } catch (err) {
          console.warn('[ON REGISTERED WARN]', err);
        }
      }
    };

    pollTimerRef.current = window.setTimeout(pollJob, 800);
  };

  // 2. SINCRONIZACIÓN DE WHATSAPP AUTÓNOMA EN VPS: NOTIFICACIÓN DE PAQUETES EN CAMINO A AGENCIA SHALOM
  const handleSyncWhatsApp = async () => {
    if (isSyncingWhatsApp) return;
    setIsSyncingWhatsApp(true);

    const successfulDispatches = Object.values(dispatchResults).filter(r => r.success);
    const ordersToSync = successfulDispatches.map(res => {
      const row = auditedRows.find(r => r.pedido.id === res.pedidoId);
      return {
        pedidoId: res.pedidoId,
        phone: res.customerPhone || '',
        customerName: res.customerName || 'Clienta',
        trackingCode: res.trackingCode || res.codigoSeguimiento,
        guideNumber: res.guideNumber || `SH-${res.oseId || ''}`,
        agencyName: res.agencyName || 'Agencia Shalom',
        orderCode: res.codigoSeguimiento,
        pickupCode: res.pickupCode || row?.data.pickupCode || pickupCode,
      };
    });

    const targetSubInstance = tallerConfig?.copilot_sub_instance || 'tenant_Comikids';

    try {
      const startRes = await vpsJobsService.startWhatsAppDispatchNotifyJob({
        empresaId: activeEmpresaId,
        subInstance: targetSubInstance,
        pickupCode,
        orders: ordersToSync,
      });

      if (!startRes.success || !startRes.jobId) {
        alert(`⚠️ ${startRes.error || 'Error enviando notificación por WhatsApp.'}`);
        setIsSyncingWhatsApp(false);
        return;
      }

      const jobId = startRes.jobId;
      const pollWa = async () => {
        if (!isMountedRef.current) return;
        const job = await vpsJobsService.getJob(jobId);
        if (!isMountedRef.current) return;
        if (!job) {
          pollTimerRef.current = window.setTimeout(pollWa, 1500);
          return;
        }
        setWhatsAppSyncCount(job.succeeded);
        if (job.status === 'running') {
          pollTimerRef.current = window.setTimeout(pollWa, 1200);
          return;
        }
        setIsSyncingWhatsApp(false);
        if (job.succeeded > 0) setWhatsAppSyncDone(true);
        vpsJobsService.notifyUiRefresh();
      };
      pollTimerRef.current = window.setTimeout(pollWa, 1000);
    } catch (err: any) {
      console.error('[WHATSAPP DISPATCH ERROR]', err);
      alert(`⚠️ Error de conexión al enviar WhatsApp: ${err?.message || 'Error desconocido'}`);
      setIsSyncingWhatsApp(false);
    }
  };




  // 4. MODO TRADICIONAL: EXPORTACIÓN A EXCEL OFICIAL SHALOM MASIVO
  const handleExportExcelFallback = async () => {
    if (isExportingExcel) return;
    setIsExportingExcel(true);
    try {
      await downloadShalomExcel(pedidos, tallerConfig);
      onClose();
    } catch (err) {
      console.error('[EXCEL FALLBACK ERROR]', err);
      alert('Ocurrió un error al generar el archivo Excel.');
    } finally {
      setIsExportingExcel(false);
    }
  };

  // Descarga directa individual de Ticket Oficial POS de Shalom con QR
  const handleDownloadSingleTicket = async (res: ShalomDispatchResult) => {
    if (downloadingPdfIds[res.pedidoId]) return;
    setDownloadingPdfIds(prev => ({ ...prev, [res.pedidoId]: true }));
    try {
      const auth = {
        email: tallerConfig.shalom_email || 'milagrosjanetamis@gmail.com',
        password: tallerConfig.shalom_password || '986398Mi$',
      };

      const row = auditedRows.find(r => r.pedido.id === res.pedidoId);
      const clientCtx = {
        dni: row?.data.dni,
        phone: res.customerPhone || row?.data.phone,
        name: res.customerName || row?.data.name,
        guia: res.guideNumber,
      };

      const safeName = (res.customerName || 'Cliente').replace(/[^a-zA-Z0-9áéíóúÁÉÍÓÚñÑ_]/g, '_');
      const fileName = `Ticket_Shalom_${safeName}_${res.guideNumber || res.oseId || res.codigoSeguimiento}.pdf`;

      if (res.pdfBase64) {
        const byteChars = atob(res.pdfBase64);
        const byteNumbers = new Array(byteChars.length);
        for (let i = 0; i < byteChars.length; i++) {
          byteNumbers[i] = byteChars.charCodeAt(i);
        }
        const byteArray = new Uint8Array(byteNumbers);
        const blob = new Blob([byteArray], { type: 'application/pdf' });
        const blobUrl = URL.createObjectURL(blob);
        const a = document.createElement('a');
        a.href = blobUrl;
        a.download = fileName;
        a.target = '_blank';
        document.body.appendChild(a);
        a.click();
        document.body.removeChild(a);
        setTimeout(() => URL.revokeObjectURL(blobUrl), 15000);
        return;
      }

      const targetKey = String(res.oseId || res.guideNumber || res.trackingCode || res.pedidoId);
      await ShalomApiService.downloadVoucherPdf(targetKey, auth, fileName, clientCtx);
    } catch (err: any) {
      console.error('Error descargando ticket Shalom:', err);
      alert(`No se pudo descargar el ticket de Shalom: ${err.message || 'Error de conexión'}`);
    } finally {
      setDownloadingPdfIds(prev => ({ ...prev, [res.pedidoId]: false }));
    }
  };

  // Descarga masiva de todos los tickets generados
  const handleDownloadAllTickets = async () => {
    if (downloadingAll) return;
    setDownloadingAll(true);
    try {
      const successfulList = Object.values(dispatchResults).filter(r => r.success);
      for (const res of successfulList) {
        await handleDownloadSingleTicket(res);
        await new Promise(r => setTimeout(r, 400));
      }
    } finally {
      setDownloadingAll(false);
    }
  };

  const successfulList = Object.values(dispatchResults).filter(r => r.success);
  const failedList = Object.values(dispatchResults).filter(r => !r.success);
  const isAllDispatchedSuccess = totalCount > 0 && successfulList.length === totalCount;

  return createPortal(
    <div className="fixed inset-0 z-9999 flex items-center justify-center p-3 sm:p-4 bg-slate-950/90 backdrop-blur-md animate-fadeIn" data-no-print="true">
      <div className="relative w-full max-w-3xl rounded-3xl bg-slate-900 border border-cyan-500/40 p-5 sm:p-6 shadow-2xl shadow-cyan-500/20 space-y-4 max-h-[92vh] flex flex-col">
        
        {/* Header */}
        <div className="flex items-center justify-between border-b border-white/10 pb-3 shrink-0">
          <div className="flex items-center gap-3">
            <div className="w-10 h-10 rounded-2xl bg-linear-to-tr from-cyan-600 to-blue-600 flex items-center justify-center text-white text-xl font-bold shadow-lg shadow-cyan-500/30">
              <Truck className="w-5 h-5 text-white" />
            </div>
            <div>
              <h3 className="text-base sm:text-lg font-black text-white leading-tight flex items-center gap-2">
                <span>Centro de Despacho Shalom API Pro</span>
                <span className="text-[10px] px-2 py-0.5 rounded-full bg-cyan-500/20 text-cyan-300 border border-cyan-500/30">
                  {totalCount} {totalCount === 1 ? 'paquete' : 'paquetes'}
                </span>
              </h3>
              <p className="text-xs text-slate-400 font-medium">
                Origen: <strong className="text-cyan-300">{origen}</strong> • Registro Automático y Notificación WhatsApp
              </p>
            </div>
          </div>
          <button
            onClick={onClose}
            className="p-2 rounded-xl text-slate-400 hover:text-white hover:bg-white/10 transition-colors cursor-pointer"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        {/* Notificación de motorizados filtrados */}
        {motorizadoFilteredOut > 0 && (
          <div className="p-2.5 rounded-xl bg-amber-500/15 border border-amber-500/30 text-amber-200 text-xs flex items-center gap-2 shrink-0">
            <Filter className="w-4 h-4 text-amber-400 shrink-0" />
            <span>
              Se excluyeron <strong>{motorizadoFilteredOut} pedidos</strong> de motorizado local.
            </span>
          </div>
        )}

        {/* ========================================================================= */}
        {/* FASE 1: AUDITORÍA Y EDICIÓN DE DATOS EN VIVO                             */}
        {/* ========================================================================= */}
        {activeTab === 'audit' && (
          <div className="space-y-4 overflow-y-auto pr-1 flex-1">
            {/* Clave de Recojo Temporal Editable */}
            <div className="p-3.5 rounded-2xl bg-slate-900/90 border border-amber-500/40 flex flex-col sm:flex-row sm:items-center justify-between gap-3 shadow-md shadow-amber-950/20">
              <div className="flex items-center gap-2.5">
                <div className="w-8 h-8 rounded-xl bg-amber-500/20 border border-amber-500/40 flex items-center justify-center text-amber-400 shrink-0">
                  <KeyRound className="w-4 h-4" />
                </div>
                <div>
                  <div className="flex items-center gap-2">
                    <span className="text-xs font-bold text-white">Clave de Recojo / PIN Shalom:</span>
                    <span className="text-[10px] text-amber-300 font-mono bg-amber-500/20 px-1.5 py-0.5 rounded border border-amber-500/30 font-bold">
                      PIN: {pickupCode}
                    </span>
                  </div>
                  <p className="text-[11px] text-slate-400">
                    Modifica esta clave solo si Shalom te pide una distinta hoy (se usará en el registro y en el mensaje de WhatsApp).
                  </p>
                </div>
              </div>

              <div className="flex flex-col sm:flex-row sm:items-center gap-2 shrink-0 self-end sm:self-center">
                <div className="flex items-center gap-2">
                  <label className="text-[11px] font-bold text-slate-300">Clave:</label>
                  <input
                    type="text"
                    maxLength={4}
                    value={pickupCode}
                    onChange={(e) => {
                      const newPin = formatShalomPin(e.target.value);
                      setPickupCode(newPin);
                      if (newPin.length === 4) {
                        saveUsedShalomPin(newPin);
                      }
                      setEditedData(prev => {
                        const next = { ...prev };
                        for (const p of pedidos) {
                          next[p.id] = {
                            ...(next[p.id] || { dni: '', phone: '', name: '' }),
                            pickupCode: newPin,
                          };
                        }
                        return next;
                      });
                    }}
                    placeholder={pickupCode || '0808'}
                    className={`w-20 px-2.5 py-1.5 rounded-xl bg-slate-950 border font-mono font-bold text-center text-sm focus:outline-none transition-all shadow-inner ${
                      validateShalomPin(pickupCode).isValid
                        ? 'border-amber-500/50 text-amber-300 focus:border-amber-400 focus:ring-1 focus:ring-amber-400'
                        : 'border-rose-500 text-rose-400 focus:border-rose-400 focus:ring-1 focus:ring-rose-400 bg-rose-950/20'
                    }`}
                  />
                </div>
                {!validateShalomPin(pickupCode).isValid && (
                  <span className="text-[10px] text-rose-400 font-bold">
                    {validateShalomPin(pickupCode).error}
                  </span>
                )}
              </div>
            </div>

            {/* Switch Global de Modalidad Shalom: Terrestre (Predeterminado) vs Aéreo */}
            {!isShalomExcelMode && (
              <div className="space-y-2.5">
                <ShalomTransportSwitch
                  value={batchModalidad}
                  onChange={handleBatchModalidadChange}
                  label="Modalidad del lote Shalom (puedes cambiar también por pedido)"
                />
                <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2 px-3 py-2.5 rounded-2xl bg-slate-900/70 border border-white/10">
                  <label htmlFor="shalom-dj-select" className="text-[11px] font-bold text-slate-300 flex items-center gap-1.5">
                    <span>📄</span>
                    <span>Declaración jurada Shalom:</span>
                  </label>
                  <select
                    id="shalom-dj-select"
                    value={declaracionJurada}
                    onChange={e => setDeclaracionJurada(e.target.value as ShalomDeclaracionJuradaCode)}
                    className="px-3 py-1.5 rounded-xl bg-slate-950 border border-cyan-500/40 text-xs font-bold text-cyan-200 focus:outline-none focus:border-cyan-400 cursor-pointer"
                  >
                    {SHALOM_DECLARACION_JURADA_OPTIONS.map(opt => (
                      <option key={opt.value} value={opt.value}>
                        {opt.label}
                      </option>
                    ))}
                  </select>
                </div>
              </div>
            )}

            {/* Aviso Preventivo Anticolisión de Clave de Ayer */}
            {isYesterdayConflict && (
              <div className="p-3 rounded-2xl bg-rose-500/15 border-2 border-rose-500/50 text-rose-200 text-xs flex flex-col sm:flex-row items-start sm:items-center justify-between gap-3 animate-fadeIn shadow-lg shadow-rose-950/30">
                <div className="flex items-start gap-2.5">
                  <AlertTriangle className="w-5 h-5 text-rose-400 shrink-0 mt-0.5" />
                  <div>
                    <h5 className="font-bold text-white text-xs">
                      ⚠️ Shalom Pro rechazará la clave '{pickupCode}' (fue usada ayer {lastPinInfo.dateStr})
                    </h5>
                    <p className="text-[11px] text-rose-300/90 mt-0.5 leading-relaxed">
                      La política estricta de Shalom Pro prohíbe reutilizar la misma clave de recojo dos días seguidos. Si despachas con ella, Shalom cancelará el registro a mitad de camino. Cambia la clave en el recuadro o aplica la sugerida: <strong>{suggestedAlternativePin}</strong>.
                    </p>
                  </div>
                </div>

                <button
                  type="button"
                  onClick={() => {
                    setPickupCode(suggestedAlternativePin);
                    saveUsedShalomPin(suggestedAlternativePin);
                    setEditedData(prev => {
                      const next = { ...prev };
                      for (const p of pedidos) {
                        next[p.id] = {
                          ...(next[p.id] || { dni: '', phone: '', name: '' }),
                          pickupCode: suggestedAlternativePin,
                        };
                      }
                      return next;
                    });
                  }}
                  className="px-3 py-1.5 rounded-xl bg-rose-600 hover:bg-rose-500 text-white font-bold text-xs shadow-md transition-all shrink-0 cursor-pointer active:scale-95 flex items-center gap-1.5"
                >
                  <KeyRound className="w-3.5 h-3.5" />
                  <span>Usar {suggestedAlternativePin}</span>
                </button>
              </div>
            )}

            {lastPinInfo.isYesterday && !isYesterdayConflict && (
              <div className="p-2.5 rounded-xl bg-cyan-950/40 border border-cyan-500/30 text-cyan-200 text-xs flex items-center justify-between gap-2">
                <div className="flex items-center gap-2">
                  <Info className="w-4 h-4 text-cyan-400 shrink-0" />
                  <span className="text-[11px]">
                    ℹ️ Política Shalom Pro: Ayer se utilizó la clave <strong>{lastPinInfo.pin}</strong>. Hoy estás usando la clave <strong>{pickupCode}</strong> (válida y autorizada para Shalom).
                  </span>
                </div>
              </div>
            )}

            <div className="p-3 rounded-2xl bg-slate-950/80 border border-slate-800 flex flex-col sm:flex-row sm:items-center justify-between gap-2.5">
              <div className="flex items-center gap-2 text-xs text-slate-300">
                <ShieldCheck className="w-4 h-4 text-cyan-400 shrink-0" />
                <span>Auditoría de Datos Requeridos para Shalom (DNI, Teléfono y Destino)</span>
              </div>
              <div className="flex items-center gap-2 shrink-0">
                <button
                  type="button"
                  onClick={handleSyncAgenciesApi}
                  disabled={isSyncingAgencies}
                  className="px-2.5 py-1 rounded-lg text-[10px] font-bold bg-cyan-950/80 hover:bg-cyan-900 border border-cyan-500/40 text-cyan-300 flex items-center gap-1.5 transition-colors cursor-pointer disabled:opacity-50"
                  title="Sincroniza el catálogo completo con Shalom Pro y propaga cambios de nombres a pedidos activos (Automático cada día a las 05:00 AM)"
                >
                  {isSyncingAgencies ? <Loader2 className="w-3 h-3 animate-spin" /> : <RefreshCw className="w-3 h-3" />}
                  <span>{isSyncingAgencies ? 'Sincronizando...' : '🔄 Sincronizar API (05:00 AM)'}</span>
                </button>
                <span className={`text-[10px] font-black px-2.5 py-1 rounded-full ${
                  allValid ? 'bg-emerald-500/20 text-emerald-300 border border-emerald-500/30' : 'bg-rose-500/20 text-rose-300 border border-rose-500/30'
                }`}>
                  {allValid ? '✓ Todo Listo' : '⚠ Campos por Corregir'}
                </span>
              </div>
            </div>

            {/* Banner de Resultado de Sincronización */}
            {syncAgenciesReport && (
              <div className="p-3 rounded-xl bg-cyan-950/50 border border-cyan-500/40 text-cyan-200 text-xs flex items-center justify-between gap-2 animate-fadeIn">
                <span>{syncAgenciesReport}</span>
                <button
                  type="button"
                  onClick={() => setSyncAgenciesReport(null)}
                  className="text-cyan-400 hover:text-white text-xs font-bold px-1.5"
                >
                  ✕
                </button>
              </div>
            )}



            {/* Advertencia de Pedidos con Fecha Programada Diferente a Hoy */}
            {differentDateOrders.length > 0 && !dismissDateWarning && (
              <div className="p-3.5 rounded-2xl bg-amber-500/15 border border-amber-500/40 text-amber-200 space-y-1.5 animate-fadeIn">
                <div className="flex items-center justify-between">
                  <div className="flex items-center gap-2 font-bold text-xs">
                    <AlertTriangle className="w-4 h-4 text-amber-400 shrink-0" />
                    <span>Aviso de Fechas de Envío:</span>
                    <span className="px-2 py-0.5 rounded-full bg-amber-500/25 text-[10px] font-mono font-bold">
                      {differentDateOrders.length} {differentDateOrders.length === 1 ? 'pedido' : 'pedidos'}
                    </span>
                  </div>
                  <button
                    type="button"
                    onClick={() => setDismissDateWarning(true)}
                    className="text-[11px] font-bold text-amber-300 hover:text-white bg-amber-500/20 hover:bg-amber-500/40 px-2.5 py-1 rounded-lg border border-amber-500/30 cursor-pointer transition-colors"
                  >
                    ✓ Despachar hoy
                  </button>
                </div>
                <p className="text-[11px] text-amber-200/90 leading-relaxed">
                  Hay {differentDateOrders.length} pedidos con fecha programada distinta a hoy ({differentDateOrders.map(p => `#${p.codigo_seguimiento}`).join(', ')}). Al procesar vía API de Shalom, se generará su registro para despacho inmediato.
                </p>
              </div>
            )}


            {/* Listado de Pedidos en Auditoría */}
            <div className="space-y-2.5">

              {auditedRows.map((row, idx) => (
                <div
                  key={row.pedido.id}
                  className={`p-3.5 rounded-2xl border transition-all ${
                    row.isComplete
                      ? 'bg-slate-950/60 border-slate-800 hover:border-cyan-500/40'
                      : 'bg-rose-950/20 border-rose-500/40'
                  }`}
                >
                  <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2 mb-2.5">
                    <div className="flex items-center gap-2">
                      <span className="w-6 h-6 rounded-lg bg-slate-800 text-cyan-300 font-mono text-xs font-bold flex items-center justify-center">
                        {idx + 1}
                      </span>
                      <span className="font-mono text-xs font-bold text-white">
                        #{row.pedido.codigo_seguimiento}
                      </span>
                      <span className="text-xs text-slate-300 font-medium truncate max-w-[200px]">
                        {row.pedido.usuario?.nombre_completo || 'Cliente'}
                      </span>
                    </div>

                    <div className="flex flex-wrap items-center gap-2">
                      {!isShalomExcelMode && (
                        <ShalomTransportSwitch
                          compact
                          value={row.data.aereo ? 'aereo' : 'terrestre'}
                          onChange={(next) => handleRowModalidadChange(row.pedido.id, next)}
                        />
                      )}
                      <div className="flex items-center gap-1.5 text-[11px] font-bold text-cyan-300 bg-cyan-950/60 px-2.5 py-1 rounded-xl border border-cyan-500/40 truncate max-w-[320px]">
                        <Building2 className="w-3.5 h-3.5 text-cyan-400 shrink-0" />
                        <span className="truncate">Destino: <strong className="text-white font-black">{row.destino}</strong></span>
                        {row.agencyDetails.code && (
                          <span className="text-[10px] font-mono text-cyan-300 bg-cyan-900/60 px-1 py-0.2 rounded border border-cyan-500/30 font-bold shrink-0">
                            {row.agencyDetails.code}
                          </span>
                        )}
                      </div>
                    </div>
                  </div>

                  {!row.agencyDetails.isVerified && (
                    <div className="mb-2.5 p-2.5 rounded-xl bg-rose-500/15 border border-rose-500/40 text-rose-200 text-xs font-semibold flex items-start gap-2">
                      <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" />
                      <span>
                        No reconocemos la agencia Shalom de destino. Edita el destino de este pedido (o quítalo de la selección) antes de registrar: si no, Shalom lo enviaría a Lima Tingo María.
                      </span>
                    </div>
                  )}

                  {/* Inputs de Edición Rápida */}
                  <div className="grid grid-cols-1 sm:grid-cols-4 gap-2">
                    <div>
                      <label className="block text-[10px] text-slate-400 mb-0.5">Nombre Destinatario</label>
                      <input
                        type="text"
                        value={row.data.name}
                        onChange={e => handleDataChange(row.pedido.id, 'name', e.target.value)}
                        className="w-full px-2.5 py-1 bg-slate-900 border border-slate-700 rounded-lg text-xs text-white focus:outline-none focus:border-cyan-500"
                      />
                    </div>

                    <div>
                      <label className="block text-[10px] text-slate-400 mb-0.5 flex items-center justify-between">
                        <span>DNI / CE (8-12 dígitos)</span>
                        {!row.isDniValid && <span className="text-rose-400 font-bold">Inválido</span>}
                      </label>
                      <input
                        type="text"
                        value={row.data.dni}
                        onChange={e => handleDataChange(row.pedido.id, 'dni', e.target.value.trim())}
                        placeholder="Ej: 72345678"
                        className={`w-full px-2.5 py-1 bg-slate-900 border rounded-lg text-xs font-mono text-white focus:outline-none ${
                          row.isDniValid ? 'border-slate-700 focus:border-cyan-500' : 'border-rose-500/80 bg-rose-950/30'
                        }`}
                      />
                    </div>

                    <div>
                      <label className="block text-[10px] text-slate-400 mb-0.5 flex items-center justify-between">
                        <span>Celular (9 dígitos)</span>
                        {!row.isPhoneValid && <span className="text-rose-400 font-bold">Inválido</span>}
                      </label>
                      <input
                        type="text"
                        value={row.data.phone}
                        onChange={e => handleDataChange(row.pedido.id, 'phone', e.target.value.trim())}
                        placeholder="Ej: 987654321"
                        className={`w-full px-2.5 py-1 bg-slate-900 border rounded-lg text-xs font-mono text-white focus:outline-none ${
                          row.isPhoneValid ? 'border-slate-700 focus:border-cyan-500' : 'border-rose-500/80 bg-rose-950/30'
                        }`}
                      />
                    </div>

                    <div>
                      <label className="block text-[10px] text-slate-400 mb-0.5 flex items-center justify-between">
                        <span>Clave PIN</span>
                        <span className="text-amber-400 text-[9px] font-mono">Indiv.</span>
                      </label>
                      <input
                        type="text"
                        maxLength={4}
                        value={row.data.pickupCode !== undefined ? row.data.pickupCode : pickupCode}
                        onChange={e => handleDataChange(row.pedido.id, 'pickupCode', formatShalomPin(e.target.value))}
                        placeholder={pickupCode}
                        className="w-full px-2.5 py-1 bg-slate-900 border border-amber-500/40 rounded-lg text-xs font-mono font-bold text-amber-300 focus:outline-none focus:border-amber-400 text-center"
                      />
                    </div>
                  </div>
                </div>
              ))}
            </div>
          </div>
        )}

        {/* ========================================================================= */}
        {/* FASE 2: PROGRESO DE DESPACHO EN VIVO                                     */}
        {/* ========================================================================= */}
        {activeTab === 'dispatching' && (
          <div className="space-y-5 py-6 flex flex-col items-center justify-center flex-1">
            {cooldownState?.active ? (
              <div className="w-full max-w-lg p-5 rounded-2xl bg-amber-500/15 border-2 border-amber-500/40 text-amber-200 shadow-xl shadow-amber-950/40 flex flex-col items-center text-center gap-3 animate-fadeIn">
                <div className="flex items-center gap-2 text-amber-300 font-bold text-sm">
                  <Timer className="w-5 h-5 animate-pulse text-amber-400" />
                  <span>
                    {cooldownState.reason === 'preventive'
                      ? '⏱️ Pausa Preventiva Anti-Bloqueo Shalom'
                      : '⏳ Límite de Shalom Alcanzado (Too Many Calls / Espere)'}
                  </span>
                </div>

                <div className="flex items-baseline gap-2 font-mono text-3xl font-black text-amber-300">
                  <span>{cooldownState.secondsRemaining}</span>
                  <span className="text-sm font-semibold text-amber-400">segundos restantes</span>
                </div>

                <p className="text-xs text-amber-200/90 leading-relaxed max-w-md">
                  {cooldownState.reason === 'preventive'
                    ? 'Lote continuo de 25 paquetes alcanzado. Pausando 45 segundos para enfriar la cuota de la API de Shalom Pro y evitar bloqueos automáticos.'
                    : `Shalom Pro solicitó una pausa temporal por límite de peticiones. Reanudando automáticamente el pedido #${cooldownState.orderCodigo} (intento ${cooldownState.attempt}/${cooldownState.maxAttempts}) respetando la clave '${cooldownState.pickupCodeUsed}'...`}
                </p>

                <div className="flex items-center gap-2 pt-1">
                  <button
                    type="button"
                    onClick={() => { if (activeVpsJobId) vpsJobsService.skipCooldown(activeVpsJobId); }}
                    className="px-3.5 py-1.5 rounded-xl bg-amber-500/25 hover:bg-amber-500/40 text-amber-200 font-bold text-xs border border-amber-500/40 transition-all cursor-pointer active:scale-95 flex items-center gap-1.5"
                  >
                    <span>⏩ Omitir espera y continuar ya</span>
                  </button>
                </div>
              </div>
            ) : (
              <div className="relative w-20 h-20 flex items-center justify-center">
                <div className="absolute inset-0 rounded-full border-4 border-cyan-500/20 animate-ping" />
                <div className="w-16 h-16 rounded-full bg-cyan-600 flex items-center justify-center shadow-lg shadow-cyan-500/50">
                  <Loader2 className="w-8 h-8 text-white animate-spin" />
                </div>
              </div>
            )}

            <div className="text-center space-y-1.5">
              <h4 className="text-base font-bold text-white">Despachando pedidos en Shalom Pro API (VPS)...</h4>
              <p className="text-xs text-cyan-300">
                {vpsStepText || `Procesando orden ${progressIndex} de ${currentBatchTotal || totalCount}`}
              </p>
              <div className="pt-1 flex flex-col items-center gap-1.5">
                <span className="inline-flex items-center gap-1.5 text-[11px] font-mono text-emerald-300 bg-emerald-950/70 px-3 py-1 rounded-full border border-emerald-500/40 font-semibold shadow-inner">
                  ☁️ Corriendo en el VPS · puedes cerrar o salir de la web y continuará solo
                </span>
              </div>
            </div>

            <div className="w-full max-w-md bg-slate-800 h-2 rounded-full overflow-hidden">
              <div
                className="bg-cyan-400 h-full transition-all duration-300 ease-out"
                style={{ width: `${(progressIndex / (currentBatchTotal || totalCount)) * 100}%` }}
              />
            </div>

            <div className="flex items-center gap-2 pt-1">
              <button
                type="button"
                onClick={onClose}
                className="px-4 py-2 rounded-xl bg-white/10 hover:bg-white/15 text-slate-200 font-bold text-xs border border-white/15 transition-all cursor-pointer"
              >
                Seguir en segundo plano (cerrar ventana)
              </button>
              {activeVpsJobId && (
                <button
                  type="button"
                  onClick={() => vpsJobsService.cancelJob(activeVpsJobId)}
                  className="px-3 py-2 rounded-xl bg-rose-500/15 hover:bg-rose-500/25 text-rose-300 font-bold text-xs border border-rose-500/30 transition-all cursor-pointer"
                >
                  Detener lote
                </button>
              )}
            </div>
          </div>
        )}

        {/* ========================================================================= */}
        {/* FASE 3 & 4: RESULTADOS, RÓTULOS PDF Y WHATSAPP CRM SYNC                   */}
        {/* ========================================================================= */}
        {activeTab === 'finished' && (
          <div className="space-y-4 overflow-y-auto pr-1 flex-1">
            
            {/* Banner Resumen */}
            <div className={`p-4 rounded-2xl border flex flex-col sm:flex-row sm:items-center justify-between gap-3 ${
              isAllDispatchedSuccess
                ? 'bg-emerald-500/10 border-emerald-500/30 text-emerald-300'
                : 'bg-amber-500/10 border-amber-500/30 text-amber-300'
            }`}>
              <div className="flex items-center gap-3">
                {isAllDispatchedSuccess ? (
                  <CheckCircle2 className="w-6 h-6 text-emerald-400 shrink-0" />
                ) : (
                  <AlertTriangle className="w-6 h-6 text-amber-400 shrink-0" />
                )}
                <div>
                  <h4 className="text-sm font-bold text-white">
                    {successfulList.length} de {totalCount} pedidos despachados con éxito
                  </h4>
                  <p className="text-xs text-slate-300">
                    {isAllDispatchedSuccess
                      ? 'Todas las órdenes fueron registradas en la plataforma de Shalom Pro.'
                      : `${totalCount - successfulList.length} ${totalCount - successfulList.length === 1 ? 'pedido tuvo error o no pudo emitirse' : 'pedidos tuvieron error o no pudieron emitirse'}. Puedes reanudar los pendientes con 1 clic manteniendo la clave sin errores.`}
                  </p>
                </div>
              </div>

              <div className="flex items-center gap-2 flex-wrap">
                {totalCount - successfulList.length > 0 && (
                  <button
                    type="button"
                    onClick={() => handleStartApiDispatch(pickupCode, true)}
                    disabled={isDispatching}
                    className="px-3.5 py-2 rounded-xl bg-gradient-to-r from-cyan-600 to-blue-600 hover:from-cyan-500 hover:to-blue-500 text-white font-bold text-xs shadow-lg shadow-cyan-900/40 transition-all flex items-center gap-1.5 cursor-pointer active:scale-95 shrink-0"
                  >
                    <RefreshCw className="w-4 h-4" />
                    <span>⚡ Reanudar {totalCount - successfulList.length} pendientes</span>
                  </button>
                )}

                {successfulList.length > 0 && (
                  <button
                    type="button"
                    onClick={handleDownloadAllTickets}
                    disabled={downloadingAll}
                    className="px-3.5 py-2 rounded-xl bg-emerald-600 hover:bg-emerald-500 text-white font-bold text-xs shadow-lg shadow-emerald-600/30 transition-all flex items-center gap-1.5 cursor-pointer disabled:opacity-50 active:scale-95 shrink-0"
                  >
                    {downloadingAll ? (
                      <>
                        <Loader2 className="w-4 h-4 animate-spin text-white" />
                        <span>Descargando todos...</span>
                      </>
                    ) : (
                      <>
                        <Download className="w-4 h-4" />
                        <span>Descargar Todos ({successfulList.length})</span>
                      </>
                    )}
                  </button>
                )}
              </div>
            </div>

            {/* Banner de Recuperación Inmediata con Nueva Clave si fue rechazada por Shalom */}
            {pinErrorState && (
              <div className="p-4 rounded-2xl bg-amber-500/15 border-2 border-amber-500/50 text-amber-200 flex flex-col gap-3 animate-fadeIn shadow-lg shadow-amber-950/40">
                <div className="flex items-start justify-between gap-3">
                  <div className="flex items-start gap-3">
                    <div className="w-10 h-10 rounded-xl bg-amber-500/20 border border-amber-500/40 flex items-center justify-center text-amber-400 shrink-0 font-bold mt-0.5">
                      <KeyRound className="w-5 h-5" />
                    </div>
                    <div>
                      <h4 className="text-sm font-bold text-white flex items-center gap-2 flex-wrap">
                        <span>Clave '{pinErrorState.oldPin}' rechazada por Shalom Pro</span>
                        <span className="text-[10px] bg-amber-500/30 px-2 py-0.5 rounded-full text-amber-200 border border-amber-500/40 font-mono font-bold">
                          Sugerida: {pinErrorState.suggestedPin}
                        </span>
                      </h4>
                      <p className="text-xs text-amber-300/90 mt-1">
                        <strong>Motivo Shalom:</strong> {pinErrorState.errorMessage}
                      </p>
                      <p className="text-[11px] text-slate-300 mt-1">
                        Elige la clave que deseas que prevalezca. Se actualizará en la base de datos, en las etiquetas y en los mensajes a clientes.
                      </p>
                    </div>
                  </div>

                  <button
                    type="button"
                    onClick={() => setPinErrorState(null)}
                    className="p-1 rounded-lg text-slate-400 hover:text-white transition-colors cursor-pointer"
                  >
                    <X className="w-4 h-4" />
                  </button>
                </div>

                <div className="pt-2 border-t border-amber-500/30 flex flex-col sm:flex-row items-stretch sm:items-center justify-between gap-3">
                  <div className="flex items-center gap-2">
                    <label className="text-xs font-bold text-white shrink-0">Nueva Clave:</label>
                    <input
                      type="text"
                      maxLength={4}
                      value={customPinInput}
                      onChange={(e) => setCustomPinInput(formatShalomPin(e.target.value))}
                      placeholder={pinErrorState.suggestedPin}
                      className="w-24 px-3 py-1.5 rounded-xl bg-slate-950 border border-amber-500/50 text-amber-300 font-mono font-bold text-center text-sm focus:outline-none focus:border-amber-400 focus:ring-1 focus:ring-amber-400"
                    />
                    <span className="text-[11px] text-slate-400">4 dígitos numéricos</span>
                  </div>

                  <div className="flex items-center gap-2 shrink-0">
                    <button
                      type="button"
                      onClick={() => handleApplyNewPinAndRetryAll(customPinInput || pinErrorState.suggestedPin)}
                      className="px-4 py-2 rounded-xl bg-gradient-to-r from-amber-500 to-orange-500 hover:from-amber-400 hover:to-orange-400 text-slate-950 font-black text-xs shadow-lg transition-all flex items-center gap-2 cursor-pointer active:scale-95"
                    >
                      <RefreshCw className="w-4 h-4" />
                      <span>⚡ Aplicar Clave {customPinInput || pinErrorState.suggestedPin} y Reintentar Todo</span>
                    </button>
                  </div>
                </div>
              </div>
            )}

            {/* Listado de Resultados y Descarga de Rótulos / Reintentos */}
            <div className="space-y-2.5">
              {auditedRows.map(row => {
                const res = dispatchResults[row.pedido.id] || {
                  pedidoId: row.pedido.id,
                  codigoSeguimiento: row.pedido.codigo_seguimiento,
                  success: false,
                  errorMessage: 'El despacho se detuvo o no se pudo autenticar con Shalom Pro API. Revisa el estado de la cuenta.',
                  customerPhone: row.data.phone,
                  customerName: row.data.name,
                  agencyName: row.destino,
                  pickupCode: row.data.pickupCode || pickupCode,
                };
                return (
                  <div
                    key={row.pedido.id}
                    className={`p-3.5 rounded-xl border flex flex-col gap-2.5 ${
                      res.success
                        ? 'bg-slate-950/70 border-emerald-500/30'
                        : 'bg-rose-950/20 border-rose-500/40'
                    }`}
                  >
                    <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2.5">
                      <div className="flex items-center gap-2.5">
                        {res.success ? (
                          <Check className="w-4 h-4 text-emerald-400 shrink-0" />
                        ) : (
                          <X className="w-4 h-4 text-rose-400 shrink-0" />
                        )}
                        <div>
                          <div className="flex items-center gap-2">
                            <span className="font-mono text-xs font-bold text-white">
                              #{res.codigoSeguimiento}
                            </span>
                            <span className="text-xs text-slate-300">
                              {res.customerName} (+{res.customerPhone})
                            </span>
                            <span className="text-[10px] text-amber-300 font-mono bg-amber-500/20 px-1.5 py-0.5 rounded border border-amber-500/30 font-bold">
                              PIN: {res.pickupCode || editedData[row.pedido.id]?.pickupCode || pickupCode}
                            </span>
                          </div>
                          {res.success ? (
                            <div className="flex items-center gap-2 flex-wrap mt-0.5">
                              <p className="text-[11px] text-cyan-300">
                                Guía Oficial: <strong>{String(res.guideNumber || 'Generada')}</strong> • OSE #{String(res.oseId || '')}
                              </p>
                              <span className="px-2 py-0.5 rounded-lg text-[10px] font-bold bg-cyan-950/80 text-cyan-200 border border-cyan-500/40 flex items-center gap-1">
                                <Building2 className="w-3 h-3 text-cyan-400 shrink-0" />
                                <span>Enviado a: <strong className="text-white">{res.agencyName || 'Agencia Shalom'}</strong></span>
                              </span>
                              {res.pdfBase64 && (
                                <span className="px-1.5 py-0.5 rounded text-[10px] font-bold bg-emerald-500/20 text-emerald-300 border border-emerald-500/30">
                                  📎 Ticket con QR Listo
                                </span>
                              )}
                            </div>
                          ) : (
                            <p className="text-[11px] text-rose-300 mt-0.5">
                              <strong>Motivo:</strong> {typeof res.errorMessage === 'string' ? res.errorMessage : JSON.stringify(res.errorMessage || 'Error en registro')}
                            </p>
                          )}
                        </div>
                      </div>

                      {res.success && (res.pdfBase64 || res.oseId || res.guideNumber) && (
                        <button
                          type="button"
                          onClick={() => handleDownloadSingleTicket(res)}
                        disabled={downloadingPdfIds[res.pedidoId]}
                        className="px-3 py-1.5 rounded-lg bg-cyan-600 hover:bg-cyan-500 text-white text-xs font-bold flex items-center gap-1.5 transition-all shadow-md shadow-cyan-950/30 cursor-pointer disabled:opacity-50 active:scale-95 shrink-0 self-end sm:self-center"
                      >
                        {downloadingPdfIds[res.pedidoId] ? (
                          <>
                            <Loader2 className="w-3.5 h-3.5 animate-spin text-white" />
                            <span>Descargando...</span>
                          </>
                        ) : (
                          <>
                            <Download className="w-3.5 h-3.5" />
                            <span>Ticket Shalom (QR) PDF</span>
                          </>
                        )}
                      </button>
                    )}
                  </div>

                  {/* Recuadro de Corrección y Reintento Individual para órdenes fallidas */}
                  {!res.success && (
                    <div className="p-3 rounded-xl bg-slate-900/90 border border-amber-500/40 flex flex-col sm:flex-row sm:items-center justify-between gap-3 shadow-inner">
                      <div className="flex items-center gap-2">
                        <KeyRound className="w-4 h-4 text-amber-400 shrink-0" />
                        <span className="text-[11px] font-bold text-amber-200">
                          Nueva Clave de Recojo para este paquete:
                        </span>
                        <input
                          type="text"
                          maxLength={4}
                          value={editedData[res.pedidoId]?.pickupCode !== undefined ? editedData[res.pedidoId]?.pickupCode : (res.pickupCode || pickupCode)}
                          onChange={(e) => handleDataChange(res.pedidoId, 'pickupCode', formatShalomPin(e.target.value))}
                          placeholder={pickupCode}
                          className="w-20 px-2 py-1 rounded-lg bg-slate-950 border border-amber-500/50 text-amber-300 font-mono font-bold text-center text-xs focus:outline-none focus:border-amber-400"
                        />
                      </div>

                      <button
                        type="button"
                        onClick={() => handleRetrySingleOrder(res.pedidoId)}
                        disabled={retryingIds[res.pedidoId]}
                        className="px-3 py-1.5 rounded-lg bg-amber-600 hover:bg-amber-500 text-white font-bold text-xs shadow-md transition-all flex items-center justify-center gap-1.5 cursor-pointer disabled:opacity-50 active:scale-95 shrink-0"
                      >
                        {retryingIds[res.pedidoId] ? (
                          <>
                            <Loader2 className="w-3.5 h-3.5 animate-spin" />
                            <span>Reintentando registro...</span>
                          </>
                        ) : (
                          <>
                            <RefreshCw className="w-3.5 h-3.5" />
                            <span>Reintentar este paquete</span>
                          </>
                        )}
                      </button>
                    </div>
                  )}
                </div>
              );
            })}
          </div>


            {/* Sincronización con WhatsApp Business */}
            {successfulList.length > 0 && (
              <div className="p-4 rounded-2xl bg-linear-to-r from-cyan-950/40 to-teal-950/40 border border-cyan-500/30 space-y-3">
                <div className="flex items-center justify-between">
                  <div className="flex items-center gap-2">
                    <MessageSquare className="w-5 h-5 text-cyan-400" />
                    <div>
                      <h4 className="text-xs font-bold text-white">Notificación de Pedido en Camino a Shalom</h4>
                      <p className="text-[11px] text-cyan-300">
                        Avisa a cada clienta por WhatsApp que su paquete va en camino a la agencia Shalom (el comprobante final con precio se envía al entregarlo en agencia).
                      </p>
                    </div>
                  </div>
                  {whatsAppSyncDone && (
                    <span className="text-[11px] font-bold text-emerald-300 bg-emerald-500/20 px-2 py-0.5 rounded-full border border-emerald-500/30">
                      ✓ {whatsAppSyncCount} Clientas Notificadas
                    </span>
                  )}
                </div>

                {!whatsAppSyncDone ? (
                  <button
                    onClick={handleSyncWhatsApp}
                    disabled={isSyncingWhatsApp}
                    className="w-full py-2.5 px-4 rounded-xl bg-cyan-600 hover:bg-cyan-500 text-white font-bold text-xs shadow-lg shadow-cyan-600/30 transition-all flex items-center justify-center gap-2 disabled:opacity-50 cursor-pointer active:scale-95"
                  >
                    {isSyncingWhatsApp ? (
                      <>
                        <Loader2 className="w-4 h-4 animate-spin" />
                        <span>Notificando pedidos en camino por WhatsApp (+51 927 781 412)...</span>
                      </>
                    ) : (
                      <>
                        <Send className="w-4 h-4" />
                        <span>Avisar que los paquetes van en camino a Shalom ({successfulList.length} clientas)</span>
                      </>
                    )}
                  </button>
                ) : (
                  <div className="p-2.5 rounded-xl bg-emerald-500/10 border border-emerald-500/30 text-emerald-300 text-xs font-bold flex items-center justify-center gap-2">
                    <CheckCircle2 className="w-4 h-4 text-emerald-400" />
                    <span>¡Todas las clientas fueron notificadas! Recuerda que al entregarlo en la agencia usarás la consola de entrega para enviar el Ticket final con precio oficial.</span>
                  </div>
                )}
              </div>
            )}


          </div>
        )}

        {/* Footer Actions */}
        <div className="pt-3 border-t border-white/10 flex items-center justify-between gap-3 shrink-0">
          <button
            onClick={onClose}
            className="px-4 py-2 rounded-xl text-xs font-semibold text-slate-400 hover:text-white hover:bg-white/5 transition-colors cursor-pointer"
          >
            {activeTab === 'finished' ? 'Cerrar' : 'Cancelar'}
          </button>

          {activeTab === 'audit' && (
            <div className="flex items-center gap-2">
              {/* Si está configurado en Solo Excel */}
              {isShalomExcelMode ? (
                <>
                  <span className="hidden sm:inline-block text-[11px] font-bold text-amber-300 bg-amber-500/15 border border-amber-500/30 px-2.5 py-1 rounded-xl">
                    📄 Modo Solo EXCEL Activo
                  </span>
                  <button
                    onClick={handleExportExcelFallback}
                    disabled={isExportingExcel}
                    className="px-5 py-2.5 rounded-xl bg-gradient-to-r from-amber-500 to-yellow-400 hover:from-amber-400 hover:to-yellow-300 text-slate-950 text-xs font-black flex items-center gap-2 shadow-lg shadow-amber-500/25 transition-all cursor-pointer active:scale-98"
                    title="Generar y descargar Excel masivo oficial para Shalom"
                  >
                    <FileSpreadsheet className="w-4 h-4 text-slate-950" />
                    <span>📥 Descargar Formato Oficial Excel</span>
                  </button>
                  <button
                    disabled
                    className="px-3 py-2 rounded-xl bg-slate-800/60 text-slate-500 text-xs font-semibold cursor-not-allowed border border-slate-700/50"
                    title="API deshabilitada para esta empresa en Matrix (Modo Solo Excel)"
                  >
                    ⚡ API Deshabilitada
                  </button>
                </>
              ) : (
                <>
                  {/* Fallback a Excel tradicional */}
                  <button
                    onClick={handleExportExcelFallback}
                    disabled={isExportingExcel}
                    className="px-3.5 py-2 rounded-xl bg-slate-800 hover:bg-slate-700 text-slate-300 text-xs font-semibold flex items-center gap-1.5 transition-colors cursor-pointer"
                    title="Generar Excel masivo si no deseas usar la API"
                  >
                    <FileSpreadsheet className="w-3.5 h-3.5 text-yellow-400" />
                    <span>Solo Excel</span>
                  </button>

                  {/* Botón Principal API Dispatch */}
                  <button
                    onClick={() => handleStartApiDispatch()}
                    disabled={isDispatching || !allValid || !validateShalomPin(pickupCode).isValid}
                    className="px-5 py-2.5 rounded-xl bg-gradient-to-r from-cyan-600 via-blue-600 to-indigo-600 hover:from-cyan-500 hover:to-indigo-500 text-white font-bold text-xs shadow-lg shadow-cyan-600/30 transition-all flex items-center gap-2 disabled:opacity-50 cursor-pointer active:scale-98"
                  >
                    {isDispatching ? (
                      <>
                        <Loader2 className="w-4 h-4 animate-spin" />
                        <span>Despachando...</span>
                      </>
                    ) : (
                      <>
                        <Truck className="w-4 h-4" />
                        <span>⚡ Registrar con 1-Clic vía API</span>
                      </>
                    )}
                  </button>
                </>
              )}
            </div>
          )}

          {activeTab === 'finished' && (
            <button
              onClick={onClose}
              className="px-5 py-2 rounded-xl bg-cyan-600 hover:bg-cyan-500 text-white font-bold text-xs shadow-lg shadow-cyan-600/30 transition-all cursor-pointer"
            >
              Completar y Finalizar
            </button>
          )}
        </div>

      </div>
    </div>,
    document.body
  );
};
