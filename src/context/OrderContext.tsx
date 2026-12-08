import React, { createContext, useContext, useState, useEffect, useCallback, useRef, ReactNode } from 'react';
import {
  Pedido,
  MetodoEnvio,
  TallerConfig,
  EstadoProduccion,
  EstadoEnvio,
  Colaborador,
  CompanyAchievement,
  MotorizadoDistrictConfig,
  ShalomAgency
} from '../types/database.types';
import { ordersService } from '../services/ordersService';
import {
  activityLogService,
  buildOrderSnapshot,
  computeOrderChanges,
  getCarpetaLabel,
  TipoMovimiento,
} from '../services/activityLogService';
import { soundService } from '../services/soundService';
import { NativeNotificationService } from '../services/nativeNotificationService';
import { WidgetService } from '../services/widgetService';
import { supabase, isSupabaseConfigured } from '../services/supabaseClient';
import { useAuth } from './AuthContext';

interface OrderContextType {
  pedidos: Pedido[];
  shippingMethods: MetodoEnvio[];
  activeShippingMethods: MetodoEnvio[];
  tallerConfig: TallerConfig;
  colaboradores: Colaborador[];
  motorizadoDistricts: MotorizadoDistrictConfig[];
  customShalomAgencies: ShalomAgency[];
  companyAchievements: CompanyAchievement[];
  masterCode: string;
  loading: boolean;
  createPedido: (data: Omit<Pedido, 'id' | 'codigo_seguimiento' | 'created_at' | 'estado_produccion' | 'estado_envio'>) => Promise<Pedido>;
  updatePedido: (pedidoId: string, updates: Partial<Pedido>, options?: { skipLog?: boolean }) => Promise<Pedido | null>;
  deletePedido: (pedidoId: string, options?: { skipLog?: boolean }) => Promise<boolean>;
  deleteMultiplePedidos: (pedidoIds: string[], options?: { skipLog?: boolean }) => Promise<boolean>;
  restorePedido: (order: Pedido) => Promise<Pedido>;
  updateMultipleEstados: (pedidoIds: string[], estadoEnvio: EstadoEnvio, estadoProduccion?: EstadoProduccion, options?: { skipLog?: boolean }) => Promise<void>;
  updateEstadoProduccion: (pedidoId: string, nuevoEstado: EstadoProduccion, options?: { skipLog?: boolean }) => Promise<Pedido | null>;
  updateEstadoEnvio: (pedidoId: string, nuevoEstado: EstadoEnvio, options?: { skipLog?: boolean }) => Promise<Pedido | null>;
  addShippingMethod: (method: Omit<MetodoEnvio, 'id'>) => MetodoEnvio;
  updateShippingMethod: (id: string, updates: Partial<MetodoEnvio>) => void;
  deleteShippingMethod: (id: string) => void;
  saveColaborador: (colab: Omit<Colaborador, 'id' | 'created_at'> & { id?: string }) => void;
  deleteColaborador: (id: string) => void;
  saveMasterCode: (code: string) => boolean;
  saveCustomShalomAgency: (agency: ShalomAgency) => void;
  deleteCustomShalomAgency: (id: string | number) => void;
  saveMotorizadoDistrict: (district: MotorizadoDistrictConfig) => void;
  updateTallerConfig: (config: Partial<TallerConfig>) => void;
  deleteUser: (userId: string) => Promise<boolean>;
  refreshData: () => Promise<void>;
  latestNewOrder: Pedido | null;
  clearLatestOrderAlert: () => void;
}

const OrderContext = createContext<OrderContextType | undefined>(undefined);

export const OrderProvider: React.FC<{ children: ReactNode }> = ({ children }) => {
  const { currentUser, role, currentEmpresa, impersonatedEmpresa } = useAuth();
  const activeEmpresaId = currentEmpresa?.id || (role === 'empresa' ? currentUser?.id : 'empresa-master-comikids');

  const [pedidos, setPedidos] = useState<Pedido[]>([]);
  const [shippingMethods, setShippingMethods] = useState<MetodoEnvio[]>(() => ordersService.getShippingMethods(activeEmpresaId));
  const [tallerConfig, setTallerConfig] = useState<TallerConfig>(() => ordersService.getTallerConfig(activeEmpresaId, currentEmpresa));
  const [colaboradores, setColaboradores] = useState<Colaborador[]>(() => ordersService.getColaboradores(activeEmpresaId));
  const [motorizadoDistricts, setMotorizadoDistricts] = useState<MotorizadoDistrictConfig[]>(() => ordersService.getMotorizadoDistricts(activeEmpresaId));
  const [customShalomAgencies, setCustomShalomAgencies] = useState<ShalomAgency[]>(() => ordersService.getCustomShalomAgencies(activeEmpresaId));
  const [masterCode, setMasterCodeState] = useState<string>(ordersService.getMasterCode());
  const [loading, setLoading] = useState<boolean>(true);
  const [latestNewOrder, setLatestNewOrder] = useState<Pedido | null>(null);

  const knownOrderIdsRef = useRef<Set<string>>(new Set());
  const isInitialLoadRef = useRef<boolean>(true);

  // currentEmpresa se recrea en cada render de AuthProvider; se guarda en un ref para que
  // refreshData no cambie de identidad (eso re-suscribía el canal realtime y disparaba descargas en cadena).
  const currentEmpresaRef = useRef(currentEmpresa);
  currentEmpresaRef.current = currentEmpresa;

  // Control de concurrencia: si ya hay una descarga en curso, se agenda UNA sola más al terminar.
  const refreshInFlightRef = useRef<Promise<void> | null>(null);
  const refreshQueuedRef = useRef(false);
  const debounceTimerRef = useRef<number | null>(null);
  const lastTallerConfigFetchRef = useRef<{ empresaId: string; at: number }>({ empresaId: '', at: 0 });

  const deliveredCount = pedidos.filter(p => p.estado_envio === 'entregado').length;
  const companyAchievements = ordersService.getCompanyAchievements(deliveredCount);

  const fetchAll = useCallback(async () => {
    const currentEmpresa = currentEmpresaRef.current;
    try {
      // If empresa, get orders for that specific empresa. If client, get only their personal orders
      const isEmpresaRole = role === 'empresa' || Boolean(impersonatedEmpresa);
      const userId = isEmpresaRole ? undefined : currentUser?.id;
      const userDni = isEmpresaRole ? undefined : currentUser?.dni;
      const empresaFilterId = isEmpresaRole ? activeEmpresaId : undefined;

      const fetched = await ordersService.getPedidos(empresaFilterId, userId, userDni);
      setPedidos(fetched);
      setShippingMethods(ordersService.getShippingMethods(activeEmpresaId));
      setTallerConfig(ordersService.getTallerConfig(activeEmpresaId, currentEmpresa));
      setColaboradores(ordersService.getColaboradores(activeEmpresaId));
      setMotorizadoDistricts(ordersService.getMotorizadoDistricts(activeEmpresaId));
      setCustomShalomAgencies(ordersService.getCustomShalomAgencies(activeEmpresaId));
      setMasterCodeState(ordersService.getMasterCode());

      // Sincronizar Widget Nativo de Android con contadores y tarjetas de pedidos
      const almacenCount = fetched.filter(p => p.estado_produccion === 'en_cola' && p.estado_envio === 'pendiente').length;
      const alistandoCount = fetched.filter(p => p.estado_produccion === 'bordando' && p.estado_envio === 'pendiente').length;
      const rutaCount = fetched.filter(p => p.estado_envio === 'en_camino' || (p.estado_produccion === 'completado' && p.estado_envio === 'pendiente')).length;

      const activePendingOrders = fetched
        .filter(p => p.estado_envio !== 'entregado')
        .slice(0, 5)
        .map(p => ({
          codigo: p.codigo_seguimiento,
          nombre: p.usuario?.nombre_completo || 'Cliente',
          telefono: p.usuario?.telefono_default || (p.usuario as any)?.telefono || '',
          destino: p.destino_detalle || 'Destino',
          estado: p.estado_envio === 'en_camino' || (p.estado_produccion === 'completado' && p.estado_envio === 'pendiente')
            ? 'En Ruta'
            : p.estado_produccion === 'bordando'
            ? 'Alistando'
            : 'Almacén'
        }));

      WidgetService.updateCounts(almacenCount, alistandoCount, rutaCount, activePendingOrders);

      // Detectar nuevos pedidos que llegaron desde otro dispositivo
      if (!isInitialLoadRef.current) {
        const nowMs = Date.now();
        const newOrders = fetched.filter(p => 
          !knownOrderIdsRef.current.has(p.id) &&
          (p.created_at ? (nowMs - new Date(p.created_at).getTime() < 120000) : false)
        );
        if (newOrders.length > 0) {
          soundService.playNewOrderAlert();
          for (const newP of newOrders) {
            setLatestNewOrder(newP);
            NativeNotificationService.notifyNewOrder(
              newP.codigo_seguimiento,
              newP.usuario?.nombre_completo || 'Cliente',
              newP.destino_detalle || 'Destino'
            );
          }
        }
      } else {
        isInitialLoadRef.current = false;
      }

      knownOrderIdsRef.current = new Set(fetched.map(p => p.id));

      // Sincronizar configuración del taller en la nube con caché de 2 min (Realtime la actualiza al instante si cambia)
      const configEmpresaKey = activeEmpresaId || 'empresa-master-comikids';
      const shouldFetchTallerConfig =
        lastTallerConfigFetchRef.current.empresaId !== configEmpresaKey ||
        Date.now() - lastTallerConfigFetchRef.current.at > 120_000;
      if (shouldFetchTallerConfig) {
        try {
          const remoteTallerConfig = await ordersService.fetchTallerConfig(activeEmpresaId, currentEmpresa);
          if (remoteTallerConfig) {
            setTallerConfig(remoteTallerConfig);
            lastTallerConfigFetchRef.current = { empresaId: configEmpresaKey, at: Date.now() };
          }
        } catch (cfgErr) {
          console.warn('Aviso cargando taller_config:', cfgErr);
        }
      }
    } finally {
      setLoading(false);
    }
  }, [currentUser?.id, currentUser?.dni, role, activeEmpresaId, impersonatedEmpresa]);

  const refreshData = useCallback(async (): Promise<void> => {
    if (refreshInFlightRef.current) {
      refreshQueuedRef.current = true;
      return refreshInFlightRef.current;
    }
    const run = (async () => {
      try {
        await fetchAll();
        while (refreshQueuedRef.current) {
          refreshQueuedRef.current = false;
          await fetchAll();
        }
      } finally {
        refreshInFlightRef.current = null;
      }
    })();
    refreshInFlightRef.current = run;
    return run;
  }, [fetchAll]);

  // Cuando las agencias cambian (por la empresa o por la nube) se refrescan al instante
  useEffect(() => {
    const onMethods = () => setShippingMethods(ordersService.getShippingMethods(activeEmpresaId));
    window.addEventListener('incomi_shipping_methods_updated', onMethods);
    return () => window.removeEventListener('incomi_shipping_methods_updated', onMethods);
  }, [activeEmpresaId]);

  // Agrupa ráfagas de eventos (p. ej. 20 pedidos actualizados en masa) en una sola descarga
  const scheduleRefresh = useCallback((delayMs = 600) => {
    if (debounceTimerRef.current) window.clearTimeout(debounceTimerRef.current);
    debounceTimerRef.current = window.setTimeout(() => {
      debounceTimerRef.current = null;
      refreshData().catch(e => console.warn('scheduleRefresh warn:', e));
    }, delayMs);
  }, [refreshData]);

  useEffect(() => {
    NativeNotificationService.requestPermissions();
    refreshData();

    // Eventos de entrada/salida de la app (cambio de visibilidad, focus y reconexión de red)
    const handleVisibilityChange = () => {
      if (document.visibilityState === 'visible') {
        scheduleRefresh(150);
      }
    };
    const handleOnline = () => {
      scheduleRefresh(200);
    };
    window.addEventListener('focus', handleVisibilityChange);
    window.addEventListener('online', handleOnline);
    document.addEventListener('visibilitychange', handleVisibilityChange);

    // BroadcastChannel para sincronización instantánea (0ms) entre pestañas y dispositivos
    let broadcastChannel: BroadcastChannel | null = null;
    try {
      if (typeof window !== 'undefined' && 'BroadcastChannel' in window) {
        broadcastChannel = new BroadcastChannel('incomi_orders_sync_channel');
        broadcastChannel.onmessage = async (event) => {
          if (event.data?.type === 'NEW_ORDER') {
            const incomingOrder = event.data?.pedido;
            // Solo alertar si el pedido pertenece a la empresa activa
            if (!incomingOrder?.empresa_id || incomingOrder.empresa_id === activeEmpresaId) {
              soundService.playNewOrderAlert();
              scheduleRefresh(100);
              if (incomingOrder) {
                setLatestNewOrder(incomingOrder);
              }
            }
          } else if (event.data?.type === 'UPDATE_ORDER') {
            scheduleRefresh();
          }
        };
      }
    } catch (e) {
      console.warn('BroadcastChannel fallback:', e);
    }

    // Polling de respaldo: con realtime activo basta cada 30 s; sin él, cada 12 s.
    // No se descarga nada mientras la pestaña/app está en segundo plano (ahorra datos y batería).
    const pollMs = isSupabaseConfigured && supabase ? 30000 : 12000;
    const fastSyncInterval = setInterval(() => {
      if (document.visibilityState === 'visible') {
        refreshData();
      }
    }, pollMs);

    const belongsToActiveEmpresa = (row: any) =>
      !row?.empresa_id ||
      !activeEmpresaId ||
      row.empresa_id === activeEmpresaId ||
      (activeEmpresaId === 'empresa-master-comikids' && String(row.empresa_id).toLowerCase().includes('comikids')) ||
      role !== 'empresa';

    // Supabase Realtime Channel
    let activeChannel: any = null;
    if (isSupabaseConfigured && supabase) {
      const activeSupabase = supabase;
      activeChannel = activeSupabase
        .channel('incomi_realtime_orders_v5')
        .on(
          'postgres_changes',
          { event: 'INSERT', schema: 'public', table: 'pedidos' },
          async (payload) => {
            const newP = payload.new as Pedido;
            if (newP && belongsToActiveEmpresa(newP)) {
              knownOrderIdsRef.current.add(newP.id);
              setPedidos(prev => [newP, ...prev.filter(p => p.id !== newP.id)]);
              soundService.playNewOrderAlert();
              setLatestNewOrder(newP);
              NativeNotificationService.notifyNewOrder(
                newP.codigo_seguimiento,
                newP.usuario?.nombre_completo || 'Cliente',
                newP.destino_detalle || 'Destino'
              );
              scheduleRefresh(150);
            }
          }
        )
        .on(
          'postgres_changes',
          { event: 'UPDATE', schema: 'public', table: 'pedidos' },
          (payload) => {
            if (belongsToActiveEmpresa(payload.new)) scheduleRefresh();
          }
        )
        .on(
          'postgres_changes',
          { event: 'DELETE', schema: 'public', table: 'pedidos' },
          () => {
            scheduleRefresh();
          }
        )
        .on(
          'postgres_changes',
          { event: '*', schema: 'public', table: 'taller_config' },
          async () => {
            const remoteConfig = await ordersService.fetchTallerConfig(activeEmpresaId, currentEmpresaRef.current);
            if (remoteConfig) {
              setTallerConfig(remoteConfig);
            }
          }
        )
        .subscribe();

    }

    return () => {
      window.removeEventListener('focus', handleVisibilityChange);
      window.removeEventListener('online', handleOnline);
      document.removeEventListener('visibilitychange', handleVisibilityChange);
      clearInterval(fastSyncInterval);
      if (debounceTimerRef.current) window.clearTimeout(debounceTimerRef.current);
      if (broadcastChannel) broadcastChannel.close();
      if (activeChannel && supabase) {
        supabase.removeChannel(activeChannel);
      }
    };
  }, [refreshData, scheduleRefresh, activeEmpresaId, role]);

  // Actualización optimista: la pantalla cambia al instante y la nube se sincroniza detrás.
  const applyLocalPatch = useCallback((ids: string[], patch: Partial<Pedido>) => {
    const setIds = new Set(ids);
    const now = new Date().toISOString();
    setPedidos(prev => prev.map(p => {
      if (!setIds.has(p.id)) return p;
      const mergedUser = patch.usuario ? { ...p.usuario, ...patch.usuario } as Pedido['usuario'] : p.usuario;
      return { ...p, ...patch, usuario: mergedUser, updated_at: now };
    }));
  }, []);

  const pedidosRef = useRef<Pedido[]>(pedidos);
  pedidosRef.current = pedidos;

  const handleCreatePedido = async (data: Omit<Pedido, 'id' | 'codigo_seguimiento' | 'created_at' | 'estado_produccion' | 'estado_envio'>) => {
    const payloadWithEmpresa = {
      ...data,
      empresa_id: data.empresa_id || activeEmpresaId || 'empresa-master-comikids',
    };
    const created = await ordersService.createPedido(payloadWithEmpresa);
    soundService.playNewOrderAlert();
    NativeNotificationService.notifyNewOrder(
      created.codigo_seguimiento,
      created.usuario?.nombre_completo || 'Cliente',
      created.destino_detalle || 'Destino'
    );

    // Registrar en historial de movimientos
    const snapAfter = buildOrderSnapshot(created);
    activityLogService.recordMovimiento(payloadWithEmpresa.empresa_id, {
      tipo: 'nuevo_pedido',
      titulo: `Nuevo pedido #${created.codigo_seguimiento}`,
      detalle: `${snapAfter.cliente_nombre} • ${created.metodo_envio_nombre || created.metodo_envio_codigo || 'Envío'}`,
      origen: role === 'empresa' ? 'admin' : 'cliente',
      puede_revertir: false,
      pedidos_afectados: [
        {
          pedido_id: created.id,
          codigo_seguimiento: created.codigo_seguimiento,
          cliente_nombre: snapAfter.cliente_nombre,
          metodo_envio: created.metodo_envio_nombre || created.metodo_envio_codigo,
          despues: snapAfter,
          cambios_legibles: [
            `Entró en ${getCarpetaLabel(created.estado_envio, created.estado_produccion)}`,
            created.fecha_limite ? `Envío: ${created.fecha_limite}` : 'Sin fecha programada',
          ],
        },
      ],
    });

    // Notificar instantáneamente a todas las pestañas abiertas
    try {
      if (typeof window !== 'undefined' && 'BroadcastChannel' in window) {
        const bc = new BroadcastChannel('incomi_orders_sync_channel');
        bc.postMessage({ type: 'NEW_ORDER', pedido: created });
        bc.close();
      }
    } catch {}

    setPedidos(prev => [created, ...prev.filter(p => p.id !== created.id)]);
    setLatestNewOrder(created);
    // Sincronizar en segundo plano sin demorar la respuesta inmediata al usuario
    refreshData().catch(e => console.warn('Background refreshData warn:', e));
    return created;
  };

  const handleUpdatePedido = async (
    pedidoId: string,
    updates: Partial<Pedido>,
    options?: { skipLog?: boolean }
  ) => {
    const prevOrder = pedidosRef.current.find(p => p.id === pedidoId);
    const snapBefore = prevOrder ? buildOrderSnapshot(prevOrder) : undefined;

    applyLocalPatch([pedidoId], updates);
    const updated = await ordersService.updatePedido(pedidoId, updates);
    if (updated) {
      soundService.playStatusChangeSuccess();
      setPedidos(prev => prev.map(p => (p.id === pedidoId ? { ...p, ...updated } : p)));
    }

    if (!options?.skipLog && prevOrder && snapBefore) {
      const mergedAfterOrder: Pedido = {
        ...prevOrder,
        ...updates,
        ...(updated || {}),
        usuario: updates.usuario
          ? ({ ...prevOrder.usuario, ...updates.usuario } as Pedido['usuario'])
          : prevOrder.usuario,
      };
      const snapAfter = buildOrderSnapshot(mergedAfterOrder);
      const changes = computeOrderChanges(snapBefore, snapAfter);

      if (changes.length > 0) {
        let tipo: TipoMovimiento = 'edicion';
        let titulo = `Editaste pedido #${prevOrder.codigo_seguimiento}`;

        const onlyRotulado =
          updates.rotulado !== undefined &&
          Object.keys(updates).every(k => k === 'rotulado');
        const isShalomChange =
          updates.registrado_shalom !== undefined ||
          updates.shalom_numero_guia !== undefined ||
          updates.shalom_ose_id !== undefined;
        const carpetaChanged =
          getCarpetaLabel(snapBefore.estado_envio, snapBefore.estado_produccion) !==
          getCarpetaLabel(snapAfter.estado_envio, snapAfter.estado_produccion);

        if (onlyRotulado) {
          tipo = 'rotulado';
          titulo = updates.rotulado
            ? `Rotulaste #${prevOrder.codigo_seguimiento}`
            : `Quitaste rótulo a #${prevOrder.codigo_seguimiento}`;
        } else if (isShalomChange) {
          tipo = 'registro_shalom';
          titulo = updates.registrado_shalom === false
            ? `Desvinculaste Shalom de #${prevOrder.codigo_seguimiento}`
            : `Actualizaste Shalom en #${prevOrder.codigo_seguimiento}`;
        } else if (carpetaChanged && Object.keys(updates).length <= 3) {
          tipo = 'mover_carpeta';
          titulo = `Moviste #${prevOrder.codigo_seguimiento} a ${getCarpetaLabel(snapAfter.estado_envio, snapAfter.estado_produccion)}`;
        }

        activityLogService.recordMovimiento(activeEmpresaId, {
          tipo,
          titulo,
          detalle: `${snapAfter.cliente_nombre} • ${changes.join(' · ')}`,
          origen: 'admin',
          puede_revertir: true,
          pedidos_afectados: [
            {
              pedido_id: prevOrder.id,
              codigo_seguimiento: prevOrder.codigo_seguimiento,
              cliente_nombre: snapAfter.cliente_nombre,
              metodo_envio: prevOrder.metodo_envio_nombre || prevOrder.metodo_envio_codigo,
              antes: snapBefore,
              despues: snapAfter,
              cambios_legibles: changes,
            },
          ],
        });
      }
    }

    scheduleRefresh();
    return updated;
  };

  const handleDeletePedido = async (pedidoId: string, options?: { skipLog?: boolean }) => {
    const prevOrder = pedidosRef.current.find(p => p.id === pedidoId);
    setPedidos(prev => prev.filter(p => p.id !== pedidoId));
    const ok = await ordersService.deletePedido(pedidoId);
    if (ok) {
      soundService.playStatusChangeSuccess();
      if (!options?.skipLog && prevOrder) {
        const snap = buildOrderSnapshot(prevOrder, true);
        activityLogService.recordMovimiento(activeEmpresaId, {
          tipo: 'eliminacion',
          titulo: `Eliminaste pedido #${prevOrder.codigo_seguimiento}`,
          detalle: `${snap.cliente_nombre} • Puedes restaurarlo con Revertir`,
          origen: 'admin',
          puede_revertir: true,
          pedidos_afectados: [
            {
              pedido_id: prevOrder.id,
              codigo_seguimiento: prevOrder.codigo_seguimiento,
              cliente_nombre: snap.cliente_nombre,
              metodo_envio: prevOrder.metodo_envio_nombre || prevOrder.metodo_envio_codigo,
              antes: snap,
              cambios_legibles: [
                `Eliminado (estaba en ${getCarpetaLabel(prevOrder.estado_envio, prevOrder.estado_produccion)})`,
              ],
            },
          ],
        });
      }
    }
    scheduleRefresh();
    return ok;
  };

  const handleDeleteMultiplePedidos = async (pedidoIds: string[], options?: { skipLog?: boolean }) => {
    const setIds = new Set(pedidoIds);
    const affected = pedidosRef.current.filter(p => setIds.has(p.id));
    setPedidos(prev => prev.filter(p => !setIds.has(p.id)));
    const ok = await ordersService.deleteMultiplePedidos(pedidoIds);
    if (ok) {
      soundService.playStatusChangeSuccess();
      if (!options?.skipLog && affected.length > 0) {
        activityLogService.recordMovimiento(activeEmpresaId, {
          tipo: 'eliminacion',
          titulo:
            affected.length === 1
              ? `Eliminaste pedido #${affected[0].codigo_seguimiento}`
              : `Eliminaste ${affected.length} pedidos`,
          detalle: 'Puedes restaurarlos cuando quieras con Revertir',
          origen: 'admin',
          puede_revertir: true,
          pedidos_afectados: affected.map(o => {
            const snap = buildOrderSnapshot(o, true);
            return {
              pedido_id: o.id,
              codigo_seguimiento: o.codigo_seguimiento,
              cliente_nombre: snap.cliente_nombre,
              metodo_envio: o.metodo_envio_nombre || o.metodo_envio_codigo,
              antes: snap,
              cambios_legibles: [`Eliminado (estaba en ${getCarpetaLabel(o.estado_envio, o.estado_produccion)})`],
            };
          }),
        });
      }
    }
    scheduleRefresh();
    return ok;
  };

  const handleRestorePedido = async (order: Pedido): Promise<Pedido> => {
    const restored = await ordersService.restorePedido(order);
    setPedidos(prev => [restored, ...prev.filter(p => p.id !== restored.id)]);
    soundService.playStatusChangeSuccess();
    scheduleRefresh();
    return restored;
  };

  const handleUpdateMultipleEstados = async (
    pedidoIds: string[],
    estadoEnvio: EstadoEnvio,
    estadoProduccion?: EstadoProduccion,
    options?: { skipLog?: boolean }
  ) => {
    const setIds = new Set(pedidoIds);
    const affected = pedidosRef.current.filter(p => setIds.has(p.id));

    applyLocalPatch(pedidoIds, {
      estado_envio: estadoEnvio,
      ...(estadoProduccion ? { estado_produccion: estadoProduccion } : {}),
    });
    await ordersService.updateMultipleEstados(pedidoIds, estadoEnvio, estadoProduccion);
    soundService.playStatusChangeSuccess();

    if (!options?.skipLog && affected.length > 0) {
      const targetFolder = getCarpetaLabel(estadoEnvio, estadoProduccion);
      activityLogService.recordMovimiento(activeEmpresaId, {
        tipo: 'mover_carpeta',
        titulo:
          affected.length === 1
            ? `Moviste #${affected[0].codigo_seguimiento} a ${targetFolder}`
            : `Moviste ${affected.length} pedidos a ${targetFolder}`,
        detalle: affected.length === 1
          ? `${affected[0].usuario?.nombre_completo || 'Cliente'} • ${getCarpetaLabel(affected[0].estado_envio, affected[0].estado_produccion)} → ${targetFolder}`
          : `Destino: ${targetFolder}`,
        origen: 'admin',
        puede_revertir: true,
        pedidos_afectados: affected.map(o => {
          const antes = buildOrderSnapshot(o);
          const despues = {
            ...antes,
            estado_envio: estadoEnvio,
            estado_produccion: estadoProduccion || o.estado_produccion,
          };
          return {
            pedido_id: o.id,
            codigo_seguimiento: o.codigo_seguimiento,
            cliente_nombre: antes.cliente_nombre,
            metodo_envio: o.metodo_envio_nombre || o.metodo_envio_codigo,
            antes,
            despues,
            cambios_legibles: [
              `Carpeta: ${getCarpetaLabel(o.estado_envio, o.estado_produccion)} → ${targetFolder}`,
            ],
          };
        }),
      });
    }

    scheduleRefresh();
  };

  const handleUpdateEstadoProduccion = async (
    pedidoId: string,
    nuevoEstado: EstadoProduccion,
    options?: { skipLog?: boolean }
  ) => {
    const prevOrder = pedidosRef.current.find(p => p.id === pedidoId);
    applyLocalPatch([pedidoId], { estado_produccion: nuevoEstado });
    const updated = await ordersService.updateEstadoProduccion(pedidoId, nuevoEstado);
    if (updated) {
      soundService.playStatusChangeSuccess();
    }
    if (!options?.skipLog && prevOrder) {
      const antes = buildOrderSnapshot(prevOrder);
      const despues = { ...antes, estado_produccion: nuevoEstado };
      const toLabel = getCarpetaLabel(despues.estado_envio, despues.estado_produccion);
      activityLogService.recordMovimiento(activeEmpresaId, {
        tipo: 'mover_carpeta',
        titulo: `Moviste #${prevOrder.codigo_seguimiento} a ${toLabel}`,
        detalle: `${antes.cliente_nombre} • ${getCarpetaLabel(prevOrder.estado_envio, prevOrder.estado_produccion)} → ${toLabel}`,
        origen: 'admin',
        puede_revertir: true,
        pedidos_afectados: [
          {
            pedido_id: prevOrder.id,
            codigo_seguimiento: prevOrder.codigo_seguimiento,
            cliente_nombre: antes.cliente_nombre,
            metodo_envio: prevOrder.metodo_envio_nombre || prevOrder.metodo_envio_codigo,
            antes,
            despues,
            cambios_legibles: [
              `Carpeta: ${getCarpetaLabel(prevOrder.estado_envio, prevOrder.estado_produccion)} → ${toLabel}`,
            ],
          },
        ],
      });
    }
    scheduleRefresh();
    return updated;
  };

  const handleUpdateEstadoEnvio = async (
    pedidoId: string,
    nuevoEstado: EstadoEnvio,
    options?: { skipLog?: boolean }
  ) => {
    const prevOrder = pedidosRef.current.find(p => p.id === pedidoId);
    applyLocalPatch([pedidoId], { estado_envio: nuevoEstado });
    const updated = await ordersService.updateEstadoEnvio(pedidoId, nuevoEstado);
    if (updated) {
      soundService.playStatusChangeSuccess();
    }
    if (!options?.skipLog && prevOrder) {
      const antes = buildOrderSnapshot(prevOrder);
      const despues = { ...antes, estado_envio: nuevoEstado };
      const toLabel = getCarpetaLabel(despues.estado_envio, despues.estado_produccion);
      activityLogService.recordMovimiento(activeEmpresaId, {
        tipo: 'mover_carpeta',
        titulo: `Moviste #${prevOrder.codigo_seguimiento} a ${toLabel}`,
        detalle: `${antes.cliente_nombre} • ${getCarpetaLabel(prevOrder.estado_envio, prevOrder.estado_produccion)} → ${toLabel}`,
        origen: 'admin',
        puede_revertir: true,
        pedidos_afectados: [
          {
            pedido_id: prevOrder.id,
            codigo_seguimiento: prevOrder.codigo_seguimiento,
            cliente_nombre: antes.cliente_nombre,
            metodo_envio: prevOrder.metodo_envio_nombre || prevOrder.metodo_envio_codigo,
            antes,
            despues,
            cambios_legibles: [
              `Carpeta: ${getCarpetaLabel(prevOrder.estado_envio, prevOrder.estado_produccion)} → ${toLabel}`,
            ],
          },
        ],
      });
    }
    scheduleRefresh();
    return updated;
  };

  const handleAddShippingMethod = (method: Omit<MetodoEnvio, 'id'>) => {
    const newM = ordersService.addShippingMethod(method, activeEmpresaId);
    setShippingMethods(ordersService.getShippingMethods(activeEmpresaId));
    return newM;
  };

  const handleUpdateShippingMethod = (id: string, updates: Partial<MetodoEnvio>) => {
    ordersService.updateShippingMethod(id, updates, activeEmpresaId);
    setShippingMethods(ordersService.getShippingMethods(activeEmpresaId));
  };

  const handleDeleteShippingMethod = (id: string) => {
    ordersService.deleteShippingMethod(id, activeEmpresaId);
    setShippingMethods(ordersService.getShippingMethods(activeEmpresaId));
  };

  const handleSaveColaborador = (colab: Omit<Colaborador, 'id' | 'created_at'> & { id?: string }) => {
    ordersService.saveColaborador(colab, activeEmpresaId);
    setColaboradores(ordersService.getColaboradores(activeEmpresaId));
  };

  const handleDeleteColaborador = (id: string) => {
    ordersService.deleteColaborador(id, activeEmpresaId);
    setColaboradores(ordersService.getColaboradores(activeEmpresaId));
  };

  const handleSaveMasterCode = (code: string) => {
    const ok = ordersService.setMasterCode(code);
    if (ok) setMasterCodeState(code);
    return ok;
  };

  const handleSaveCustomShalomAgency = (agency: ShalomAgency) => {
    ordersService.saveCustomShalomAgency(agency, activeEmpresaId);
    setCustomShalomAgencies(ordersService.getCustomShalomAgencies(activeEmpresaId));
  };

  const handleDeleteCustomShalomAgency = (id: string | number) => {
    ordersService.deleteCustomShalomAgency(id, activeEmpresaId);
    setCustomShalomAgencies(ordersService.getCustomShalomAgencies(activeEmpresaId));
  };

  const handleSaveMotorizadoDistrict = (district: MotorizadoDistrictConfig) => {
    ordersService.saveMotorizadoDistrict(district, activeEmpresaId);
    setMotorizadoDistricts(ordersService.getMotorizadoDistricts(activeEmpresaId));
  };

  const handleUpdateTallerConfig = async (config: Partial<TallerConfig>) => {
    const updated = await ordersService.saveTallerConfig(config, activeEmpresaId);
    setTallerConfig(updated);
    await refreshData();
  };


  const handleDeleteUser = async (userId: string): Promise<boolean> => {
    const success = await ordersService.deleteUser(userId);
    if (success) {
      await refreshData();
    }
    return success;
  };

  const clearLatestOrderAlert = () => {
    setLatestNewOrder(null);
  };

  const activeShippingMethods = shippingMethods.filter(m => m.activo);

  return (
    <OrderContext.Provider
      value={{
        pedidos,
        shippingMethods,
        activeShippingMethods,
        tallerConfig,
        colaboradores,
        motorizadoDistricts,
        customShalomAgencies,
        companyAchievements,
        masterCode,
        loading,
        createPedido: handleCreatePedido,
        updatePedido: handleUpdatePedido,
        deletePedido: handleDeletePedido,
        deleteMultiplePedidos: handleDeleteMultiplePedidos,
        restorePedido: handleRestorePedido,
        updateMultipleEstados: handleUpdateMultipleEstados,
        updateEstadoProduccion: handleUpdateEstadoProduccion,
        updateEstadoEnvio: handleUpdateEstadoEnvio,
        addShippingMethod: handleAddShippingMethod,
        updateShippingMethod: handleUpdateShippingMethod,
        deleteShippingMethod: handleDeleteShippingMethod,
        saveColaborador: handleSaveColaborador,
        deleteColaborador: handleDeleteColaborador,
        saveMasterCode: handleSaveMasterCode,
        saveCustomShalomAgency: handleSaveCustomShalomAgency,
        deleteCustomShalomAgency: handleDeleteCustomShalomAgency,
        saveMotorizadoDistrict: handleSaveMotorizadoDistrict,
        updateTallerConfig: handleUpdateTallerConfig,
        deleteUser: handleDeleteUser,
        refreshData,
        latestNewOrder,
        clearLatestOrderAlert
      }}
    >
      {children}
    </OrderContext.Provider>
  );
};

export const useOrders = (): OrderContextType => {
  const context = useContext(OrderContext);
  if (!context) {
    throw new Error('useOrders debe utilizarse dentro de OrderProvider');
  }
  return context;
};
