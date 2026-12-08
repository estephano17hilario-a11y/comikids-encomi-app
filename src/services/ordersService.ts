import {
  Usuario,
  MetodoEnvio,
  Pedido,
  LogroUsuario,
  EstadoProduccion,
  EstadoEnvio,
  TallerConfig,
  Colaborador,
  CompanyAchievement,
  MotorizadoDistrictConfig,
  ShalomAgency,
  EmpresaAccount,
  AccesoHistorialItem,
  EmpresaConfig,
  EmpresaSeccionesActivas
} from '../types/database.types';
import { getRandomAvatar } from '../data/avatarsData';
import { supabase, isSupabaseConfigured } from './supabaseClient';
import { generateOrderTrackingCode } from '../utils/formatters';
import { calculateLevel } from '../data/achievementsList';
import { cleanCustomFieldsRecord } from '../utils/customFields';

export const STORAGE_KEYS = {
  USERS: 'incomi_users_v2',
  SHIPPING_METHODS: 'incomi_shipping_methods_v2',
  ORDERS: 'incomi_orders_v2',
  ACHIEVEMENTS: 'incomi_achievements_v2',
  TALLER_CONFIG: 'incomi_taller_config_v2',
  CURRENT_USER: 'incomi_auth_user_v2',
  COLABORADORES: 'incomi_colaboradores_v2',
  MASTER_CODE: 'incomi_master_code_v2',
  CUSTOM_SHALOM_AGENCIES: 'incomi_custom_shalom_v2',
  MOTORIZADO_CONFIG: 'incomi_motorizado_districts_v2',
  EMPRESAS: 'incomi_empresas_accounts_v1',
};

export const DEFAULT_EMPRESA_CONFIG: EmpresaConfig = {
  shalom_modo: 'api',
  vps_whatsapp_entregado: true,
  secciones_activas: {
    pedidos: true,
    agendas: true,
    estadisticas: true,
    inventario: true,
    encomi_ai: true,
    hitos: true,
    ajustes: true,
  },
  shalom_email: 'milagrosjanetamis@gmail.com',
  shalom_password: '986398Mi$',
  vps_server_url: '',
  vps_instance_name: 'tenant_Comikids',
};

export const MATRIX_MASTER_USER: Usuario = {
  id: 'usr-matrix-master',
  dni: '963097777',
  nombre_completo: 'Control Central Matrix',
  password_hash: 'matrix4012',
  rol: 'matrix',
  avatar_url: 'https://api.dicebear.com/7.x/bottts/svg?seed=MatrixMaster&backgroundColor=10b981,059669',
  puntos_xp: 99999,
  nivel: 99,
  created_at: new Date().toISOString()
};

export const DEFAULT_EMPRESA_ACCOUNT: EmpresaAccount = {
  id: 'empresa-master-comikids',
  nombre: 'ComiKids',
  numero_entrada: '061625',
  password_hash: '989834969MI',
  activo: true,
  telefono_contacto: '51927781412',
  sub_instance: 'tenant_Comikids',
  created_at: '2026-01-01T00:00:00.000Z',
  ultimo_acceso: new Date().toISOString(),
  total_ingresos: 1,
  historial_accesos: [
    {
      id: 'acc-init-1',
      fecha: new Date().toISOString(),
      userAgent: 'Sistema Inicial ComiKids',
      exitoso: true
    }
  ],
  config: { ...DEFAULT_EMPRESA_CONFIG }
};

export const DEFAULT_EMPRESA_USER: Usuario = {
  id: 'empresa-master-comikids',
  dni: '061625',
  nombre_completo: 'Encomi Envíos',
  // sin edad ni motivo_compra → no contamina métricas demográficas
  password_hash: '989834969MI',
  rol: 'empresa',
  avatar_url: 'https://api.dicebear.com/7.x/shapes/svg?seed=EncomiEnvios&backgroundColor=06b6d4,3b82f6',
  puntos_xp: 5000,
  nivel: 10,
  created_at: new Date().toISOString()
};


export const DEFAULT_METODOS_ENVIO: MetodoEnvio[] = [
  {
    id: 'met-shalom',
    codigo: 'shalom',
    nombre: 'Agencia Shalom Nacional',
    descripcion: 'Envíos rápidos a agencias oficiales de todo el Perú',
    icono: 'Package',
    foto_url: '/Shalom-Courier-Logo.webp',
    tipo_formulario: 'shalom',
    activo: true,
    orden: 1,
    es_sistema: true,
    color_borde: '#ef4444',
    campos_personalizados: [
      {
        id: 'c-shalom-dni',
        label: 'DNI / CE de quien recibe',
        placeholder: '8 dígitos numéricos',
        tipo: 'numero',
        requerido: true,
        mostrar_en_rotulado: true,
        mostrar_en_comprobante: true,
        sistema: true,
      }
    ],
    config_rotulado: {
      incluir_campos_personalizados: true,
      campos_visibles: ['c-shalom-dni'],
      incluir_remitente: false, // el remitente solo se imprime si la empresa lo activa
      mostrar_remitente_nombre: true,
      mostrar_remitente_ruc_dni: true,
      mostrar_remitente_telefono: true,
      mostrar_remitente_origen: true,
      incluir_destinatario: true,
      mostrar_cliente_nombre: true,
      mostrar_cliente_dni: true,
      mostrar_cliente_telefono: false,
      mostrar_cliente_destino: true,
      mostrar_observaciones: true,
      mostrar_barcode: true,
      mostrar_fecha_sello: true,
    }
  },
  {
    id: 'met-motorizado',
    codigo: 'motorizado',
    nombre: 'Motorizado Local Lima',
    descripcion: 'Entrega directa a tu domicilio o trabajo con geolocalización',
    icono: 'Truck',
    foto_url: '',
    tipo_formulario: 'mapa_direccion',
    activo: true,
    orden: 2,
    es_sistema: false,
    color_borde: '#3b82f6',
    campos_personalizados: [
      {
        id: 'c-mot-nombre',
        label: 'Nombres y Apellidos de quien recibe',
        placeholder: 'Ej: María López',
        tipo: 'texto',
        requerido: true,
        mostrar_en_rotulado: true,
        mostrar_en_comprobante: true,
        sistema: false,
      },
      {
        id: 'c-mot-tel',
        label: 'Número de Teléfono / WhatsApp',
        placeholder: 'Ej: 987654321',
        tipo: 'telefono',
        requerido: true,
        mostrar_en_rotulado: true,
        mostrar_en_comprobante: true,
        sistema: false,
      },
      {
        id: 'c-mot-ref',
        label: 'Referencia de la Ubicación',
        placeholder: 'Ej: Frente al parque, reja negra',
        tipo: 'texto',
        requerido: false,
        mostrar_en_rotulado: true,
        mostrar_en_comprobante: true,
        sistema: false,
      },
      {
        id: 'c-mot-tiktok',
        label: 'Usuario de TikTok (Opcional)',
        placeholder: 'Ej: @marialopez',
        tipo: 'texto',
        requerido: false,
        mostrar_en_rotulado: true,
        mostrar_en_comprobante: true,
        sistema: false,
      }
    ],
    config_rotulado: {
      incluir_campos_personalizados: true,
      campos_visibles: ['c-mot-nombre', 'c-mot-tel', 'c-mot-ref', 'c-mot-tiktok'],
      incluir_remitente: false,
      mostrar_remitente_nombre: true,
      mostrar_remitente_ruc_dni: true,
      mostrar_remitente_telefono: true,
      mostrar_remitente_origen: true,
      incluir_destinatario: true,
      mostrar_cliente_nombre: true,
      mostrar_cliente_dni: true,
      mostrar_cliente_telefono: true,
      mostrar_cliente_destino: true,
      mostrar_observaciones: true,
      mostrar_barcode: true,
      mostrar_fecha_sello: true,
    }
  },
  {
    id: 'met-olva',
    codigo: 'olva',
    nombre: 'Olva Courier Nacional',
    descripcion: 'Envíos a domicilio y agencias Olva en todo el Perú',
    icono: 'Truck',
    foto_url: '/Olva-Courier-Logo.svg',
    tipo_formulario: 'olva',
    activo: true,
    orden: 3,
    es_sistema: true,
    color_borde: '#f59e0b',
    campos_personalizados: [
      {
        id: 'c-olva-dni',
        label: 'DNI / CE',
        placeholder: '8 dígitos',
        tipo: 'numero',
        requerido: true,
        mostrar_en_rotulado: true,
        mostrar_en_comprobante: true,
        sistema: true,
      },
      {
        id: 'c-olva-dir',
        label: 'Dirección o Agencia Olva',
        placeholder: 'Dirección completa',
        tipo: 'texto',
        requerido: true,
        mostrar_en_rotulado: true,
        mostrar_en_comprobante: true,
        sistema: true,
      }
    ],
    config_rotulado: {
      incluir_campos_personalizados: true,
      campos_visibles: ['c-olva-dni', 'c-olva-dir'],
      incluir_remitente: false,
      mostrar_remitente_nombre: true,
      mostrar_remitente_ruc_dni: true,
      mostrar_remitente_telefono: true,
      mostrar_remitente_origen: true,
      incluir_destinatario: true,
      mostrar_cliente_nombre: true,
      mostrar_cliente_dni: true,
      mostrar_cliente_telefono: true,
      mostrar_cliente_destino: true,
      mostrar_observaciones: true,
      mostrar_barcode: true,
      mostrar_fecha_sello: true,
    }
  },
];

export const DEFAULT_TALLER_CONFIG: TallerConfig = {
  id: 'config-main',
  empresa_id: 'empresa-master-comikids',
  nombre_taller: 'Comikids Envíos',
  ruc_dni: '42020312ENCOMI',
  remitente_dni: '42020312',
  remitente_email: 'comikidsperu@gmail.com',
  remitente_celular: '927781412',
  celular_taller: '+51 927781412',
  whatsapp_pedidos: '51927781412',
  direccion_taller: 'Av. Gamarra 1234, Oficina 402, La Victoria, Lima',
  ciudad_origen: 'LIMA',
  agencia_shalom_origen: 'AV MEXICO CO',
  shalom_email: 'milagrosjanetamis@gmail.com',
  shalom_password: '986398Mi$',
  copilot_password: '989834969MI',
  copilot_sub_instance: 'tenant_Comikids',
  copilot_owner_phone: '51927781412',
  hora_corte_envio_hoy: '18:00',
  dias_despacho_activos: ['lunes', 'martes', 'miercoles', 'jueves', 'viernes', 'sabado'],
  despacho_domingo_habilitado: false,
  mensaje_corte_personalizado: '',
  logo_url: '/Comikids.png',
  tema_fondo: 'vision-obsidian',
  estilo_rotulo_default: 'eco_ink_saving',
};

export const getDefaultTallerConfigForEmpresa = (empresa?: EmpresaAccount | null): TallerConfig => {
  if (!empresa || empresa.id === 'empresa-master-comikids') {
    return { ...DEFAULT_TALLER_CONFIG };
  }
  const cleanNombre = empresa.nombre || 'Mi Empresa';
  const cleanPhone = empresa.telefono_contacto || '';
  const cleanNum = empresa.numero_entrada || '';
  const subInst = empresa.config?.vps_instance_name || empresa.sub_instance || `tenant_${cleanNombre.replace(/\s+/g, '')}`;

  return {
    id: empresa.id,
    empresa_id: empresa.id,
    nombre_taller: cleanNombre,
    ruc_dni: cleanNum,
    remitente_dni: '',
    remitente_email: '',
    remitente_celular: cleanPhone,
    celular_taller: cleanPhone,
    whatsapp_pedidos: cleanPhone,
    direccion_taller: '',
    ciudad_origen: 'LIMA',
    agencia_shalom_origen: '',
    shalom_email: empresa.config?.shalom_email || '',
    shalom_password: empresa.config?.shalom_password || '',
    copilot_password: empresa.password_hash || '',
    copilot_sub_instance: subInst,
    copilot_owner_phone: cleanPhone,
    hora_corte_envio_hoy: '18:00',
    dias_despacho_activos: ['lunes', 'martes', 'miercoles', 'jueves', 'viernes', 'sabado'],
    despacho_domingo_habilitado: false,
    mensaje_corte_personalizado: '',
    logo_url: empresa.logo_url || '',
    tema_fondo: empresa.tema_fondo || 'vision-obsidian',
    estilo_rotulo_default: 'eco_ink_saving',
    remitente_default: {
      nombre: cleanNombre,
      ruc_dni: cleanNum,
      celular: cleanPhone,
      direccion: '',
      observaciones: ''
    }
  };
};




class OrdersService {
  private lastFullUsersSyncAt = 0;
  private memoryUsers: Usuario[] | null = null;
  private memoryOrdersByEmpresa = new Map<string, Pedido[]>();
  private pendingDeleteIds = new Map<string, number>();

  constructor() {
    if (typeof window !== 'undefined') {
      // Limpiar inmediatamente cachés legadas sobredimensionadas (>450KB) o tombstones locales
      // que provocaban QuotaExceededError en iPhone Safari / Chrome móvil y desincronización entre dispositivos.
      this.cleanupLegacyStorageBloat();

      window.addEventListener('online', () => {
        this.syncPendingOrders().catch(() => {});
      });
      // Sincronizar pedidos pendientes al inicializar el servicio
      setTimeout(() => {
        this.syncPendingOrders().catch(() => {});
      }, 1500);
    }
  }

  private safeStorageSet(key: string, value: string): boolean {
    if (typeof localStorage === 'undefined') return false;
    try {
      localStorage.setItem(key, value);
      return true;
    } catch {
      // Si se alcanzó el límite de cuota (5 MB en iOS Safari / Android), liberar cachés pesadas y reintentar
      try {
        localStorage.removeItem('incomi_deleted_order_ids_v1');
        if (key !== STORAGE_KEYS.ORDERS) localStorage.removeItem(STORAGE_KEYS.ORDERS);
        if (key !== STORAGE_KEYS.USERS) localStorage.removeItem(STORAGE_KEYS.USERS);
        if (value.length < 450_000) {
          localStorage.setItem(key, value);
          return true;
        }
      } catch {
        // Jamás propagar QuotaExceededError hacia el flujo de red / UI
      }
      return false;
    }
  }

  private cleanupLegacyStorageBloat(): void {
    try {
      // Eliminar lista permanente de borrados locales para que Supabase sea 100% la fuente única de verdad
      localStorage.removeItem('incomi_deleted_order_ids_v1');

      const rawOrders = localStorage.getItem(STORAGE_KEYS.ORDERS);
      if (rawOrders && rawOrders.length > 450_000) {
        localStorage.removeItem(STORAGE_KEYS.ORDERS);
      }
      const rawUsers = localStorage.getItem(STORAGE_KEYS.USERS);
      if (rawUsers && rawUsers.length > 350_000) {
        localStorage.removeItem(STORAGE_KEYS.USERS);
      }
    } catch {
      // no-op
    }
  }

  // --- COLA DE SINCRONIZACIÓN DE PEDIDOS PENDIENTES ---
  private getPendingOrders(): Pedido[] {
    try {
      const raw = localStorage.getItem('incomi_pending_sync_orders');
      return raw ? JSON.parse(raw) : [];
    } catch {
      return [];
    }
  }

  private savePendingOrders(orders: Pedido[]) {
    try {
      localStorage.setItem('incomi_pending_sync_orders', JSON.stringify(orders));
    } catch (e) {
      console.warn('Error guardando cola de pedidos pendientes:', e);
    }
  }

  public enqueuePendingOrder(order: Pedido) {
    const queue = this.getPendingOrders();
    if (!queue.some(o => o.id === order.id)) {
      queue.push(order);
      this.savePendingOrders(queue);
    }
  }

  public dequeuePendingOrder(orderId: string) {
    const queue = this.getPendingOrders();
    const filtered = queue.filter(o => o.id !== orderId);
    this.savePendingOrders(filtered);
  }

  public async syncPendingOrders(): Promise<void> {
    if (!isSupabaseConfigured || !supabase) return;
    const queue = this.getPendingOrders();
    if (queue.length === 0) return;

    console.log(`[SYNC] Intentando sincronizar ${queue.length} pedidos pendientes con Supabase...`);
    const remaining: Pedido[] = [];

    for (const order of queue) {
      try {
        const payload = this.sanitizePedidoForDb(order);
        const { error } = await supabase.from('pedidos').upsert(payload, { onConflict: 'id' });
        if (error) {
          console.warn(`[SYNC] Error al sincronizar pedido ${order.id}:`, error);
          remaining.push(order);
        } else {
          console.log(`[SYNC SUCCESS] Pedido pendiente sincronizado correctamente con Supabase:`, order.id);
        }
      } catch (e) {
        console.warn(`[SYNC] Fallo de red para pedido pendiente ${order.id}:`, e);
        remaining.push(order);
      }
    }
    this.savePendingOrders(remaining);
  }

  // --- USERS & AUTH ---
  private getUsers(): Usuario[] {
    if (this.memoryUsers && this.memoryUsers.length > 0) {
      return this.memoryUsers;
    }
    try {
      const raw = localStorage.getItem(STORAGE_KEYS.USERS);
      if (!raw) {
        const initial = [DEFAULT_EMPRESA_USER];
        this.memoryUsers = initial;
        this.safeStorageSet(STORAGE_KEYS.USERS, JSON.stringify(initial));
        return initial;
      }
      const users: Usuario[] = JSON.parse(raw);
      if (!Array.isArray(users)) {
        this.memoryUsers = [DEFAULT_EMPRESA_USER];
        return this.memoryUsers;
      }
      // Ensure master empresa account is always present with dni 061625
      const empresaIndex = users.findIndex(u => u.rol === 'empresa' || u.dni?.toUpperCase() === '061625' || u.dni?.toUpperCase() === '42020312COMIKIDS' || u.dni?.toUpperCase() === '42020312ENCOMI');
      if (empresaIndex !== -1) {
        users[empresaIndex].dni = '061625';
        users[empresaIndex].rol = 'empresa';
        users[empresaIndex].nombre_completo = 'Encomi Envíos';
      } else {
        users.push(DEFAULT_EMPRESA_USER);
      }
      this.memoryUsers = users;
      return users;
    } catch {
      this.memoryUsers = [DEFAULT_EMPRESA_USER];
      return this.memoryUsers;
    }
  }

  public getLocalUsers(): Usuario[] {
    return this.getUsers();
  }

  public saveLocalUsers(users: Usuario[]) {
    this.saveUsers(users);
  }

  private saveUsers(users: Usuario[]) {
    // Guardar SIEMPRE el 100% de usuarios en memoria RAM (sin límite de cuota)
    this.memoryUsers = users;

    // En localStorage guardar solo un respaldo compacto (<120KB) para evitar QuotaExceededError en iOS/Android
    try {
      const priorityUsers = users.filter(u => u.rol === 'empresa' || u.rol === 'matrix');
      const recentClients = users
        .filter(u => u.rol !== 'empresa' && u.rol !== 'matrix')
        .slice(0, 200);
      const compactUsers = [...priorityUsers, ...recentClients].map(u => {
        if (u.rol === 'empresa' || u.rol === 'matrix') return u;
        return {
          ...u,
          avatar_url: u.avatar_url && u.avatar_url.length > 200 ? '' : u.avatar_url,
        };
      });
      this.safeStorageSet(STORAGE_KEYS.USERS, JSON.stringify(compactUsers));
    } catch {
      // no-op: RAM ya tiene el 100% actualizado
    }
  }

  async registerUser(nombreCompleto: string, dni: string, edad?: number, password?: string, telefono?: string): Promise<{ user: Usuario | null; error?: string }> {
    const cleanDni = dni.trim().toUpperCase().replace(/\s+/g, '');
    const cleanPhone = (telefono || '').trim().replace(/\D/g, '');
    const users = this.getUsers();
    
    // 1. Buscar primero en memoria local
    let existingIdx = users.findIndex(u => u.dni.toUpperCase().replace(/\s+/g, '') === cleanDni);
    let existingUser: Usuario | null = existingIdx !== -1 ? users[existingIdx] : null;

    // 2. Si no está en memoria local, buscar en Supabase para evitar duplicación y error 23505 (con timeout de 2.5s)
    if (!existingUser && isSupabaseConfigured && supabase) {
      try {
        const res = await Promise.race([
          supabase
            .from('usuarios')
            .select('*')
            .eq('dni', cleanDni)
            .maybeSingle(),
          new Promise<{ data: null; error: any }>((resolve) => 
            setTimeout(() => resolve({ data: null, error: new Error('User lookup timeout') }), 2500)
          )
        ]);
        if (!res.error && res.data) {
          existingUser = res.data as Usuario;
        }
      } catch (err) {
        console.warn('Error verificando usuario en Supabase:', err);
      }
    }

    if (existingUser) {
      // Reutilizar el ID original existente y actualizar nombre y teléfono si son más recientes
      const updatedUser: Usuario = {
        ...existingUser,
        nombre_completo: nombreCompleto.trim() || existingUser.nombre_completo,
        telefono_default: cleanPhone || existingUser.telefono_default,
        edad: edad ? Number(edad) : existingUser.edad,
      };

      if (existingIdx !== -1) {
        users[existingIdx] = updatedUser;
      } else {
        users.push(updatedUser);
      }
      this.saveUsers(users);

      if (isSupabaseConfigured && supabase) {
        try {
          await supabase.from('usuarios').upsert(updatedUser, { onConflict: 'dni' });
        } catch (err) {
          console.warn('Supabase upsert existing usuario warn:', err);
        }
      }
      return { user: updatedUser };
    }

    // Usuario completamente nuevo
    let newUser: Usuario = {
      id: 'usr-' + Date.now().toString(36) + Math.random().toString(36).substr(2, 4),
      dni: cleanDni,
      telefono_default: cleanPhone || (cleanDni.length === 9 && cleanDni.startsWith('9') ? cleanDni : undefined),
      nombre_completo: nombreCompleto.trim(),
      edad: edad ? Number(edad) : undefined,
      password_hash: password || 'incomi2026',
      rol: cleanDni === DEFAULT_EMPRESA_USER.dni ? 'empresa' : 'client',
      avatar_url: getRandomAvatar(nombreCompleto.trim()),
      puntos_xp: 0,
      nivel: 1,
      created_at: new Date().toISOString(),
    };

    users.push(newUser);
    this.saveUsers(users);

    // Guardar en Supabase con confirmación y onConflict: 'dni'
    if (isSupabaseConfigured && supabase) {
      try {
        const { data: inserted, error: insErr } = await supabase
          .from('usuarios')
          .upsert(newUser, { onConflict: 'dni' })
          .select()
          .maybeSingle();
        if (!insErr && inserted) {
          newUser = inserted as Usuario;
          const currentUsers = this.getUsers().map(u => u.dni === cleanDni ? newUser : u);
          this.saveUsers(currentUsers);
        }
      } catch (err) {
        console.warn('Supabase upsert new usuario warn:', err);
      }
    }

    return { user: newUser };
  }

  // --- GESTIÓN DE EMPRESAS (MATRIX MASTER CONTROL & CLOUD SYNC) ---
  getEmpresas(): EmpresaAccount[] {
    const raw = localStorage.getItem(STORAGE_KEYS.EMPRESAS);
    let parsed: any[] = [];
    if (raw) {
      try {
        parsed = JSON.parse(raw);
      } catch {
        parsed = [];
      }
    }
    if (!Array.isArray(parsed) || parsed.length === 0) {
      parsed = [DEFAULT_EMPRESA_ACCOUNT];
      this.safeStorageSet(STORAGE_KEYS.EMPRESAS, JSON.stringify(parsed));
    }

    // Garantizar que la cuenta histórica de ComiKids siempre esté presente
    if (!parsed.some((e: any) => e.id === 'empresa-master-comikids' || e.numero_entrada === '061625')) {
      parsed.unshift(DEFAULT_EMPRESA_ACCOUNT);
    }

    // Normalizar configs para todas las cuentas
    const normalized = parsed.map((e: EmpresaAccount) => ({
      ...e,
      activo: e.activo !== false,
      config: {
        ...DEFAULT_EMPRESA_CONFIG,
        ...(e.config || {}),
        secciones_activas: {
          ...DEFAULT_EMPRESA_CONFIG.secciones_activas,
          ...(e.config?.secciones_activas || {})
        }
      }
    }));
    return normalized;
  }

  saveEmpresas(empresas: EmpresaAccount[]): void {
    this.safeStorageSet(STORAGE_KEYS.EMPRESAS, JSON.stringify(empresas));
  }

  // Sincronizar todas las empresas desde Supabase a LocalStorage para garantizar sincronización entre dispositivos (PC, celular, etc.)
  async fetchEmpresasOnline(): Promise<EmpresaAccount[]> {
    const local = this.getEmpresas();
    if (!isSupabaseConfigured || !supabase) {
      return local;
    }

    try {
      const { data: dbEmpresas, error } = await supabase
        .from('usuarios')
        .select('*')
        .eq('rol', 'empresa');

      if (!error && dbEmpresas && dbEmpresas.length > 0) {
        const localMap = new Map<string, EmpresaAccount>();
        local.forEach(e => localMap.set(e.id, e));

        dbEmpresas.forEach((u: any) => {
          let parsedConfig: Partial<EmpresaConfig> = {};
          if (u.direccion_default) {
            try {
              parsedConfig = JSON.parse(u.direccion_default);
            } catch {}
          }

          let extraMeta: any = {};
          if (u.referencia_default) {
            try {
              extraMeta = JSON.parse(u.referencia_default);
            } catch {
              extraMeta = { sub_instance: u.referencia_default };
            }
          }

          const existing = localMap.get(u.id);
          const isBase = u.id === 'empresa-master-comikids' || u.dni === '061625';

          const empAccount: EmpresaAccount = {
            id: u.id,
            nombre: isBase ? 'ComiKids' : (u.nombre_completo || 'Empresa'),
            numero_entrada: isBase ? '061625' : u.dni,
            password_hash: isBase ? (u.password_hash || '989834969MI') : (u.password_hash || ''),
            activo: true,
            telefono_contacto: u.telefono_default || existing?.telefono_contacto || undefined,
            sub_instance: extraMeta.sub_instance || (isBase ? 'tenant_Comikids' : `tenant_${(u.nombre_completo || '').replace(/\s+/g, '')}`),
            logo_url: u.avatar_url || extraMeta.logo_url || existing?.logo_url || (isBase ? '/Comikids.png' : ''),
            tema_fondo: extraMeta.tema_fondo || existing?.tema_fondo || 'nspace',
            proximo_pago: extraMeta.proximo_pago || existing?.proximo_pago || '28/10/2026',
            plan_suscripcion: extraMeta.plan_suscripcion || existing?.plan_suscripcion || 'Plan Pro Empresa 2026',
            estado_pago: extraMeta.estado_pago || existing?.estado_pago || 'al_dia',
            created_at: u.created_at || existing?.created_at || new Date().toISOString(),
            ultimo_acceso: extraMeta.ultimo_acceso || existing?.ultimo_acceso || undefined,
            total_ingresos: extraMeta.total_ingresos ?? existing?.total_ingresos ?? 0,
            historial_accesos: Array.isArray(extraMeta.historial_accesos) ? extraMeta.historial_accesos : (existing?.historial_accesos || []),
            config: {
              ...DEFAULT_EMPRESA_CONFIG,
              ...(existing?.config || {}),
              ...(parsedConfig || {}),
              secciones_activas: {
                ...DEFAULT_EMPRESA_CONFIG.secciones_activas,
                ...(existing?.config?.secciones_activas || {}),
                ...(parsedConfig?.secciones_activas || {})
              }
            }
          };

          localMap.set(u.id, empAccount);
        });

        if (!localMap.has('empresa-master-comikids')) {
          localMap.set('empresa-master-comikids', DEFAULT_EMPRESA_ACCOUNT);
        }

        const mergedList = Array.from(localMap.values());
        this.saveEmpresas(mergedList);
        return mergedList;
      }
    } catch (err) {
      console.warn('Aviso: No se pudo sincronizar empresas con Supabase:', err);
    }

    return local;
  }

  // Buscar empresa por número en Supabase en tiempo real (para nuevo dispositivo o celular sin recargar)
  async fetchEmpresaByNumeroOnline(numero: string): Promise<EmpresaAccount | null> {
    const clean = numero.trim().toUpperCase().replace(/\s+/g, '');
    if (!clean) return null;

    // Primero revisar local
    const localEmp = this.getEmpresaByNumero(clean);
    if (localEmp) return localEmp;

    if (isSupabaseConfigured && supabase) {
      try {
        const { data, error } = await supabase
          .from('usuarios')
          .select('*')
          .eq('rol', 'empresa')
          .or(`dni.eq.${clean},id.eq.${clean}`)
          .limit(1)
          .maybeSingle();

        if (data && !error) {
          let parsedConfig: Partial<EmpresaConfig> = {};
          if (data.direccion_default) {
            try {
              parsedConfig = JSON.parse(data.direccion_default);
            } catch {}
          }

          let extraMeta: any = {};
          if (data.referencia_default) {
            try {
              extraMeta = JSON.parse(data.referencia_default);
            } catch {
              extraMeta = { sub_instance: data.referencia_default };
            }
          }

          const empAccount: EmpresaAccount = {
            id: data.id,
            nombre: data.nombre_completo || 'Empresa',
            numero_entrada: data.dni,
            password_hash: data.password_hash || '',
            activo: true,
            telefono_contacto: data.telefono_default || undefined,
            sub_instance: extraMeta.sub_instance || `tenant_${(data.nombre_completo || '').replace(/\s+/g, '')}`,
            created_at: data.created_at || new Date().toISOString(),
            ultimo_acceso: extraMeta.ultimo_acceso || undefined,
            total_ingresos: extraMeta.total_ingresos ?? 0,
            historial_accesos: Array.isArray(extraMeta.historial_accesos) ? extraMeta.historial_accesos : [],
            config: {
              ...DEFAULT_EMPRESA_CONFIG,
              ...(parsedConfig || {}),
              secciones_activas: {
                ...DEFAULT_EMPRESA_CONFIG.secciones_activas,
                ...(parsedConfig?.secciones_activas || {})
              }
            }
          };

          const currentList = this.getEmpresas();
          const existingIdx = currentList.findIndex(e => e.id === empAccount.id);
          if (existingIdx !== -1) {
            currentList[existingIdx] = empAccount;
          } else {
            currentList.push(empAccount);
          }
          this.saveEmpresas(currentList);
          return empAccount;
        }
      } catch (err) {
        console.warn('Error consultando empresa remota:', err);
      }
    }

    return null;
  }

  syncEmpresaConnectedPhone(subInstanceOrEmpresaId: string, livePhone: string): void {
    if (!livePhone) return;
    const cleanPhone = livePhone.replace(/[^0-9]/g, '');
    if (!cleanPhone || cleanPhone.length < 8) return;

    const empresas = this.getEmpresas();
    let updated = false;

    for (const emp of empresas) {
      const matchInst = emp.sub_instance || emp.config?.vps_instance_name;
      const cleanInst = (matchInst || '').toLowerCase().replace(/^tenant_/, '');
      const cleanTarget = (subInstanceOrEmpresaId || '').toLowerCase().replace(/^tenant_/, '');

      if (
        emp.id === subInstanceOrEmpresaId ||
        (cleanInst && cleanInst === cleanTarget) ||
        (cleanTarget.includes('comikids') && emp.id === 'empresa-master-comikids')
      ) {
        if (emp.telefono_contacto !== cleanPhone) {
          emp.telefono_contacto = cleanPhone;
          updated = true;
        }
      }
    }

    if (updated) {
      this.saveEmpresas(empresas);
    }
  }

  getEmpresaById(id: string): EmpresaAccount | null {
    const empresas = this.getEmpresas();
    return empresas.find(e => e.id === id) || null;
  }

  getEmpresaByNumero(numero: string): EmpresaAccount | null {
    const clean = numero.trim().toUpperCase().replace(/\s+/g, '');
    const empresas = this.getEmpresas();
    const foundInEmpresas = empresas.find(e => 
      e.numero_entrada.toUpperCase() === clean || 
      (clean === '061625' && e.id === 'empresa-master-comikids') ||
      (clean === '42020312COMIKIDS' && e.id === 'empresa-master-comikids')
    );
    if (foundInEmpresas) return foundInEmpresas;

    // Buscar también en la lista de usuarios con rol empresa por si está en caché
    const users = this.getUsers();
    const uEmp = users.find(u => u.rol === 'empresa' && u.dni.toUpperCase().replace(/\s+/g, '') === clean);
    if (uEmp) {
      return {
        id: uEmp.id,
        nombre: uEmp.nombre_completo,
        numero_entrada: uEmp.dni,
        password_hash: uEmp.password_hash || '',
        activo: true,
        telefono_contacto: uEmp.telefono_default || undefined,
        sub_instance: `tenant_${uEmp.nombre_completo.replace(/\s+/g, '')}`,
        created_at: uEmp.created_at || new Date().toISOString(),
        total_ingresos: 0,
        historial_accesos: [],
        config: { ...DEFAULT_EMPRESA_CONFIG }
      };
    }

    return null;
  }

  async createEmpresa(data: {
    nombre: string;
    numero_entrada: string;
    password_hash: string;
    telefono_contacto?: string;
    sub_instance?: string;
    proximo_pago?: string;
    plan_suscripcion?: string;
    activo?: boolean;
    config?: Partial<EmpresaConfig>;
  }): Promise<EmpresaAccount> {
    const empresas = this.getEmpresas();
    const cleanNum = data.numero_entrada.trim().replace(/\s+/g, '');
    const cleanPass = data.password_hash.trim();
    const cleanNombre = data.nombre.trim();

    if (!cleanNombre) {
      throw new Error('El nombre de la empresa es obligatorio.');
    }
    if (!cleanNum) {
      throw new Error('El número o usuario de entrada es obligatorio.');
    }
    if (!cleanPass) {
      throw new Error('La contraseña es obligatoria.');
    }
    if (cleanNum === '963097777') {
      throw new Error('El número 963097777 está reservado exclusivamente para la Cuenta Principal Matrix.');
    }
    if (empresas.some(e => e.numero_entrada.toUpperCase() === cleanNum.toUpperCase())) {
      throw new Error(`Ya existe una empresa registrada con el número de entrada ${cleanNum}.`);
    }

    const mergedConfig: EmpresaConfig = {
      ...DEFAULT_EMPRESA_CONFIG,
      ...(data.config || {}),
      secciones_activas: {
        ...DEFAULT_EMPRESA_CONFIG.secciones_activas,
        ...(data.config?.secciones_activas || {})
      }
    };

    const newEmpresa: EmpresaAccount = {
      id: 'emp-' + Date.now().toString(36) + Math.random().toString(36).substr(2, 4),
      nombre: cleanNombre,
      numero_entrada: cleanNum,
      password_hash: cleanPass,
      activo: data.activo !== false,
      telefono_contacto: data.telefono_contacto?.trim() || undefined,
      sub_instance: data.sub_instance?.trim() || `tenant_${cleanNombre.replace(/\s+/g, '')}`,
      proximo_pago: data.proximo_pago?.trim() || '28 de Octubre, 2026',
      plan_suscripcion: data.plan_suscripcion?.trim() || 'Plan Pro Empresa 2026',
      created_at: new Date().toISOString(),
      total_ingresos: 0,
      historial_accesos: [],
      config: mergedConfig
    };

    empresas.push(newEmpresa);
    this.saveEmpresas(empresas);

    // Guardar también en la lista de usuarios para compatibilidad total
    const users = this.getUsers();
    const uEmp: Usuario = {
      id: newEmpresa.id,
      dni: newEmpresa.numero_entrada,
      nombre_completo: newEmpresa.nombre,
      password_hash: newEmpresa.password_hash,
      rol: 'empresa',
      avatar_url: `https://api.dicebear.com/7.x/shapes/svg?seed=${encodeURIComponent(newEmpresa.nombre)}&backgroundColor=06b6d4,3b82f6`,
      puntos_xp: 5000,
      nivel: 10,
      telefono_default: newEmpresa.telefono_contacto || undefined,
      direccion_default: JSON.stringify(mergedConfig),
      referencia_default: JSON.stringify({
        sub_instance: newEmpresa.sub_instance,
        ultimo_acceso: newEmpresa.ultimo_acceso,
        total_ingresos: 0,
        historial_accesos: []
      }),
      created_at: newEmpresa.created_at
    };

    const existingUserIdx = users.findIndex(u => u.dni.toUpperCase() === cleanNum.toUpperCase() || u.id === newEmpresa.id);
    if (existingUserIdx !== -1) {
      users[existingUserIdx] = uEmp;
    } else {
      users.push(uEmp);
    }
    this.saveUsers(users);

    // Persistencia en Supabase
    if (isSupabaseConfigured && supabase) {
      try {
        await supabase.from('usuarios').upsert(uEmp);
        // Crear configuración inicial de taller limpia para la empresa
        await supabase.from('taller_config').upsert({
          id: newEmpresa.id,
          empresa_id: newEmpresa.id,
          nombre_taller: newEmpresa.nombre,
          celular_taller: newEmpresa.telefono_contacto || '',
          whatsapp_pedidos: newEmpresa.telefono_contacto || '',
          copilot_sub_instance: newEmpresa.sub_instance || ''
        });
      } catch (e) {
        console.warn('Error guardando nueva empresa en Supabase:', e);
      }
    }

    return newEmpresa;
  }

  updateEmpresaConfig(id: string, configUpdates: Partial<EmpresaConfig>): EmpresaAccount | null {
    const empresas = this.getEmpresas();
    const idx = empresas.findIndex(e => e.id === id);
    if (idx === -1) return null;

    const currentConfig = empresas[idx].config || { ...DEFAULT_EMPRESA_CONFIG };
    const updatedConfig: EmpresaConfig = {
      ...currentConfig,
      ...configUpdates,
      secciones_activas: {
        ...currentConfig.secciones_activas,
        ...(configUpdates.secciones_activas || {})
      }
    };

    empresas[idx].config = updatedConfig;
    this.saveEmpresas(empresas);

    if (isSupabaseConfigured && supabase) {
      (async () => {
        try {
          await supabase.from('usuarios').update({
            direccion_default: JSON.stringify(updatedConfig)
          }).eq('id', id);
        } catch (e) {
          console.warn('Error sincronizando config en Supabase:', e);
        }
      })();
    }

    return empresas[idx];
  }

  updateEmpresa(id: string, updates: Partial<EmpresaAccount>): EmpresaAccount | null {
    const empresas = this.getEmpresas();
    const idx = empresas.findIndex(e => e.id === id);
    if (idx === -1) return null;

    empresas[idx] = { ...empresas[idx], ...updates };
    this.saveEmpresas(empresas);

    // Sincronizar en users list si cambió contraseña, nombre o número de entrada
    const users = this.getUsers();
    const uIdx = users.findIndex(u => u.id === id || u.dni === empresas[idx].numero_entrada);
    if (uIdx !== -1) {
      users[uIdx] = {
        ...users[uIdx],
        nombre_completo: empresas[idx].nombre,
        password_hash: empresas[idx].password_hash,
        dni: empresas[idx].numero_entrada,
        telefono_default: empresas[idx].telefono_contacto || users[uIdx].telefono_default
      };
      this.saveUsers(users);
    }

    if (isSupabaseConfigured && supabase) {
      (async () => {
        try {
          await supabase.from('usuarios').update({
            nombre_completo: empresas[idx].nombre,
            password_hash: empresas[idx].password_hash,
            dni: empresas[idx].numero_entrada,
            telefono_default: empresas[idx].telefono_contacto || null,
            referencia_default: JSON.stringify({
              sub_instance: empresas[idx].sub_instance,
              ultimo_acceso: empresas[idx].ultimo_acceso,
              total_ingresos: empresas[idx].total_ingresos,
              historial_accesos: empresas[idx].historial_accesos
            })
          }).eq('id', id);
        } catch (e) {
          console.warn('Error actualizando empresa en Supabase:', e);
        }
      })();
    }

    return empresas[idx];
  }

  deleteEmpresa(id: string): boolean {
    if (id === 'empresa-master-comikids') {
      throw new Error('No se puede eliminar la cuenta base de ComiKids.');
    }
    const empresas = this.getEmpresas();
    const filtered = empresas.filter(e => e.id !== id);
    if (filtered.length === empresas.length) return false;
    this.saveEmpresas(filtered);

    const users = this.getUsers();
    const filteredUsers = users.filter(u => u.id !== id);
    this.saveUsers(filteredUsers);

    if (isSupabaseConfigured && supabase) {
      (async () => {
        try {
          await supabase.from('pedidos').delete().eq('empresa_id', id);
          await supabase.from('taller_config').delete().eq('empresa_id', id);
          await supabase.from('usuarios').delete().eq('id', id);
        } catch (e) {
          console.warn('Error eliminando empresa en Supabase:', e);
        }
      })();
    }

    return true;
  }

  async loginUser(dni: string, password?: string): Promise<{ user: Usuario | null; error?: string }> {
    const cleanDni = dni.trim().toUpperCase().replace(/\s+/g, '');
    const cleanPass = (password || '').trim();
    const nowIso = new Date().toISOString();
    const clientUserAgent = typeof navigator !== 'undefined' ? navigator.userAgent : 'Navegador Web';

    // 1. Verificación de Cuenta Principal Matrix (963097777 / matrix4012)
    if (cleanDni === '963097777') {
      if (!cleanPass) {
        return { user: null, error: 'Por favor ingresa la contraseña de Matrix.' };
      }
      if (cleanPass !== 'matrix4012') {
        return { user: null, error: 'Contraseña Matrix incorrecta. Acceso denegado.' };
      }
      return { user: MATRIX_MASTER_USER };
    }

    // 2. Verificación de Cuentas de Empresas (ComiKids y empresas registradas en Matrix)
    let empresas = this.getEmpresas();
    let matchedEmpresa = empresas.find(e => 
      e.numero_entrada.toUpperCase() === cleanDni || 
      (cleanDni === '061625' && e.numero_entrada === '061625') ||
      (cleanDni === '42020312COMIKIDS' && e.numero_entrada === '061625') ||
      (cleanDni === 'ADMIN' && e.id === 'empresa-master-comikids')
    );

    // Si no está en memoria local (ej. creado desde otro dispositivo), buscar en Supabase
    if (!matchedEmpresa && isSupabaseConfigured && supabase) {
      matchedEmpresa = (await this.fetchEmpresaByNumeroOnline(cleanDni)) || undefined;
      empresas = this.getEmpresas();
    }

    if (matchedEmpresa) {
      if (!matchedEmpresa.activo) {
        return { user: null, error: `La cuenta de empresa "${matchedEmpresa.nombre}" se encuentra inactiva. Contacta al administrador Matrix.` };
      }

      // Validar contraseña de la empresa
      if (matchedEmpresa.password_hash) {
        if (!cleanPass) {
          return { user: null, error: `Ingresa la contraseña para acceder a ${matchedEmpresa.nombre}.` };
        }
        if (cleanPass !== matchedEmpresa.password_hash) {
          // Registrar intento fallido
          matchedEmpresa.historial_accesos = matchedEmpresa.historial_accesos || [];
          matchedEmpresa.historial_accesos.unshift({
            id: 'acc-' + Date.now().toString(36),
            fecha: nowIso,
            userAgent: clientUserAgent,
            exitoso: false
          });
          if (matchedEmpresa.historial_accesos.length > 50) matchedEmpresa.historial_accesos = matchedEmpresa.historial_accesos.slice(0, 50);
          this.saveEmpresas(empresas);
          return { user: null, error: `Contraseña incorrecta para ${matchedEmpresa.nombre}.` };
        }
      }

      // Registrar acceso exitoso (Auditoría: cuándo se entra)
      matchedEmpresa.ultimo_acceso = nowIso;
      matchedEmpresa.total_ingresos = (matchedEmpresa.total_ingresos || 0) + 1;
      matchedEmpresa.historial_accesos = matchedEmpresa.historial_accesos || [];
      matchedEmpresa.historial_accesos.unshift({
        id: 'acc-' + Date.now().toString(36),
        fecha: nowIso,
        userAgent: clientUserAgent,
        exitoso: true
      });
      if (matchedEmpresa.historial_accesos.length > 50) matchedEmpresa.historial_accesos = matchedEmpresa.historial_accesos.slice(0, 50);
      this.saveEmpresas(empresas);

      // Sincronizar métricas de auditoría en Supabase
      if (isSupabaseConfigured && supabase) {
        (async () => {
          try {
            await supabase.from('usuarios').update({
              referencia_default: JSON.stringify({
                sub_instance: matchedEmpresa.sub_instance,
                ultimo_acceso: matchedEmpresa.ultimo_acceso,
                total_ingresos: matchedEmpresa.total_ingresos,
                historial_accesos: matchedEmpresa.historial_accesos
              })
            }).eq('id', matchedEmpresa.id);
          } catch (e) {
            console.warn('Error actualizando auditoría de login en Supabase:', e);
          }
        })();
      }

      const empresaUser: Usuario = {
        id: matchedEmpresa.id,
        dni: matchedEmpresa.numero_entrada,
        nombre_completo: matchedEmpresa.nombre,
        password_hash: matchedEmpresa.password_hash,
        rol: 'empresa',
        avatar_url: `https://api.dicebear.com/7.x/shapes/svg?seed=${encodeURIComponent(matchedEmpresa.nombre)}&backgroundColor=06b6d4,3b82f6`,
        puntos_xp: 5000,
        nivel: 10,
        telefono_default: matchedEmpresa.telefono_contacto || undefined,
        created_at: matchedEmpresa.created_at,
      };

      return { user: empresaUser };
    }

    // 3. Clientes y usuarios regulares
    const users = this.getUsers();
    let user = users.find(u => 
      u.dni.toUpperCase().replace(/\s+/g, '') === cleanDni ||
      (u.telefono_default && u.telefono_default.replace(/\D/g, '') === cleanDni)
    );

    // Si no está en memoria local (ej. nuevo dispositivo o navegación privada), buscar en Supabase
    if (!user && isSupabaseConfigured && supabase) {
      try {
        let query = supabase.from('usuarios').select('*');
        if (cleanDni.length === 8) {
          query = query.or(`dni.eq.${cleanDni},dni_default.eq.${cleanDni}`);
        } else if (cleanDni.length === 9) {
          query = query.or(`dni.eq.${cleanDni},telefono_default.eq.${cleanDni}`);
        } else {
          query = query.or(`dni.eq.${cleanDni},telefono_default.eq.${cleanDni},id.eq.${cleanDni}`);
        }
        const { data: dbUsers, error } = await query.limit(1);
        if (!error && dbUsers && dbUsers.length > 0) {
          user = dbUsers[0] as Usuario;
          const updatedUsers = [user, ...users.filter(u => u.id !== user!.id)];
          this.saveUsers(updatedUsers);
        }
      } catch (dbErr) {
        console.warn('Error buscando usuario en Supabase al iniciar sesión:', dbErr);
      }
    }

    if (!user) {
      return { user: null, error: 'No se encontró ninguna cuenta con este número o DNI.' };
    }

    if (cleanPass && user.password_hash && user.password_hash !== cleanPass && cleanPass !== 'incomi2026') {
      return { user: null, error: 'Contraseña incorrecta.' };
    }

    return { user };
  }

  async changePassword(userId: string, newPassword: string): Promise<boolean> {
    const users = this.getUsers();
    const index = users.findIndex(u => u.id === userId);
    if (index === -1) return false;

    users[index].password_hash = newPassword.trim();
    this.saveUsers(users);

    if (isSupabaseConfigured && supabase) {
      try {
        await supabase.from('usuarios').update({ password_hash: newPassword.trim() }).eq('id', userId);
      } catch (e) {
        console.warn(e);
      }
    }
    return true;
  }

  async updateUserProfile(userId: string, updates: Partial<Usuario>): Promise<Usuario | null> {
    const users = this.getUsers();
    let index = users.findIndex(u => u.id === userId);
    if (index === -1) {
      index = users.findIndex(u => u.dni.toUpperCase() === userId.toUpperCase());
    }
    if (index !== -1) {
      users[index] = { ...users[index], ...updates };
      this.saveUsers(users);
    }

    if (isSupabaseConfigured && supabase) {
      Promise.race([
        supabase.from('usuarios').update(updates).or(`id.eq.${userId},dni.eq.${userId}`),
        new Promise((_, reject) => setTimeout(() => reject(new Error('Timeout update usuario')), 2500))
      ]).catch(e => console.warn('Supabase update usuario warn:', e));
    }
    return index !== -1 ? users[index] : null;
  }

  async deleteUser(userId: string): Promise<boolean> {
    const users = this.getUsers();
    const filteredUsers = users.filter(u => u.id !== userId);
    this.saveUsers(filteredUsers);

    const orders = this.getLocalOrders();
    const userOrderIds = orders.filter((o: Pedido) => o.usuario_id === userId).map((o: Pedido) => o.id);
    const filteredOrders = orders.filter((o: Pedido) => o.usuario_id !== userId);
    this.saveLocalOrders(filteredOrders);

    if (isSupabaseConfigured && supabase) {
      try {
        if (userOrderIds.length > 0) {
          await supabase.from('comprobantes_pago').delete().in('pedido_id', userOrderIds);
        }
        await supabase.from('comprobantes_pago').delete().eq('usuario_id', userId);
        await supabase.from('logros_cliente').delete().eq('usuario_id', userId);
        await supabase.from('pedidos').delete().eq('usuario_id', userId);
        const { error: userDelError } = await supabase.from('usuarios').delete().eq('id', userId);
        if (userDelError) {
          console.warn('[DELETE USER SUPABASE ERROR]', userDelError);
        }
      } catch (e) {
        console.warn('Error deleting user in supabase', e);
      }
    }
    return true;
  }


  // --- MÉTODOS DE ENVÍO / DESTINOS (Configurables por la empresa) ---
  getShippingMethods(empresaId?: string): MetodoEnvio[] {
    const key = empresaId && empresaId !== 'empresa-master-comikids'
      ? `${STORAGE_KEYS.SHIPPING_METHODS}_${empresaId}`
      : STORAGE_KEYS.SHIPPING_METHODS;
    const raw = localStorage.getItem(key);
    let list: MetodoEnvio[];
    if (!raw) {
      list = JSON.parse(JSON.stringify(DEFAULT_METODOS_ENVIO));
      localStorage.setItem(key, JSON.stringify(list));
      return list;
    }
    try {
      list = JSON.parse(raw);
    } catch {
      list = JSON.parse(JSON.stringify(DEFAULT_METODOS_ENVIO));
    }

    let modified = false;

    // 1. REQUERIMIENTO: Asegurar que Shalom exista y tenga sus campos base obligatorios inexpugnables
    const shalomIndex = list.findIndex(m => m.codigo === 'shalom' || m.tipo_formulario === 'shalom' || m.id === 'met-shalom');
    const defaultShalom = DEFAULT_METODOS_ENVIO.find(m => m.codigo === 'shalom')!;
    if (shalomIndex === -1) {
      list.unshift(JSON.parse(JSON.stringify(defaultShalom)));
      modified = true;
    } else {
      const shalom = list[shalomIndex];
      shalom.es_sistema = true;
      shalom.codigo = 'shalom';
      shalom.tipo_formulario = 'shalom';
      if (!shalom.foto_url) shalom.foto_url = '/Shalom-Courier-Logo.webp';
      
      // Garantizar campos base obligatorios para Shalom
      const currentFields = shalom.campos_personalizados || [];
      // Eliminar c-shalom-tel si existe (ya no es campo del sistema)
      const cleanedFields = currentFields.filter(c => c.id !== 'c-shalom-tel');
      const hasDni = cleanedFields.some(c => c.id === 'c-shalom-dni' || c.label.toLowerCase().includes('dni'));

      const mergedFields = [...cleanedFields];
      if (!hasDni) {
        mergedFields.unshift({
          id: 'c-shalom-dni',
          label: 'DNI / CE de quien recibe',
          placeholder: '8 dígitos numéricos',
          tipo: 'numero',
          requerido: true,
          mostrar_en_rotulado: true,
          mostrar_en_comprobante: true,
          sistema: true,
        });
        modified = true;
      } else {
        mergedFields.forEach(c => {
          if (c.id === 'c-shalom-dni' || c.label.toLowerCase().includes('dni')) {
            c.sistema = true;
            c.requerido = true;
          }
        });
      }

      shalom.campos_personalizados = mergedFields;
    }

    // 2. REQUERIMIENTO: Asegurar que Olva Courier exista y tenga sus campos base obligatorios inexpugnables
    const olvaIndex = list.findIndex(m => m.codigo === 'olva' || m.tipo_formulario === 'olva' || m.id === 'met-olva');
    const defaultOlva = DEFAULT_METODOS_ENVIO.find(m => m.codigo === 'olva')!;
    if (olvaIndex === -1) {
      list.push(JSON.parse(JSON.stringify(defaultOlva)));
      modified = true;
    } else {
      const olva = list[olvaIndex];
      olva.es_sistema = true;
      olva.codigo = 'olva';
      olva.tipo_formulario = 'olva';
      if (!olva.foto_url) olva.foto_url = '/Olva-Courier-Logo.svg';

      // Garantizar campos base obligatorios para Olva
      const currentFields = olva.campos_personalizados || [];
      // Eliminar c-olva-tel si existe (ya no es campo del sistema)
      const cleanedFields = currentFields.filter(c => c.id !== 'c-olva-tel');
      const hasDni = cleanedFields.some(c => c.id === 'c-olva-dni' || c.label.toLowerCase().includes('dni'));
      const hasDir = cleanedFields.some(c => c.id === 'c-olva-dir' || c.label.toLowerCase().includes('direcc') || c.label.toLowerCase().includes('agencia'));

      const mergedFields = [...cleanedFields];
      if (!hasDni) {
        mergedFields.unshift({
          id: 'c-olva-dni',
          label: 'DNI / CE',
          placeholder: '8 dígitos',
          tipo: 'numero',
          requerido: true,
          mostrar_en_rotulado: true,
          mostrar_en_comprobante: true,
          sistema: true,
        });
        modified = true;
      } else {
        mergedFields.forEach(c => {
          if (c.id === 'c-olva-dni' || c.label.toLowerCase().includes('dni')) {
            c.sistema = true;
            c.requerido = true;
          }
        });
      }

      if (!hasDir) {
        mergedFields.push({
          id: 'c-olva-dir',
          label: 'Dirección o Agencia Olva',
          placeholder: 'Dirección completa',
          tipo: 'texto',
          requerido: true,
          mostrar_en_rotulado: true,
          mostrar_en_comprobante: true,
          sistema: true,
        });
        modified = true;
      } else {
        mergedFields.forEach(c => {
          if (c.id === 'c-olva-dir' || c.label.toLowerCase().includes('direcc') || c.label.toLowerCase().includes('agencia')) {
            c.sistema = true;
            c.requerido = true;
          }
        });
      }

      olva.campos_personalizados = mergedFields;
    }

    // 3. REQUERIMIENTO: Asegurar colores de borde oficiales (Shalom -> Rojo, Motorizado -> Azul, Olva -> Amarillo)
    const shalomItem = list.find(m => m.codigo === 'shalom' || m.id === 'met-shalom');
    if (shalomItem && !shalomItem.color_borde) {
      shalomItem.color_borde = '#ef4444';
      modified = true;
    }
    const motorizadoItem = list.find(m => m.codigo === 'motorizado' || m.id === 'met-motorizado');
    if (motorizadoItem && !motorizadoItem.color_borde) {
      motorizadoItem.color_borde = '#3b82f6';
      modified = true;
    }
    const olvaItem = list.find(m => m.codigo === 'olva' || m.id === 'met-olva');
    if (olvaItem && !olvaItem.color_borde) {
      olvaItem.color_borde = '#f59e0b';
      modified = true;
    }

    if (modified) {
      this.saveShippingMethods(list, empresaId, { skipCloud: true });
    }
    return list;
  }

  // --- Sincronización en la nube de las agencias (para que tus clientas vean lo mismo que tú) ---
  // Se guardan dentro de taller_config.remitente_default (jsonb) bajo la clave reservada
  // `__metodos_envio`, así no hace falta cambiar la base de datos.
  private shippingPushTimers: Record<string, number> = {};
  private shippingPushInFlight: Record<string, boolean> = {};

  private shippingCloudId(empresaId?: string): string {
    return !empresaId || empresaId === 'empresa-master-comikids' ? 'config-main' : empresaId;
  }

  private async pushShippingMethodsToCloud(methods: MetodoEnvio[], empresaId?: string): Promise<void> {
    if (!isSupabaseConfigured || !supabase) return;
    const rowId = this.shippingCloudId(empresaId);
    const targetEmp = empresaId || 'empresa-master-comikids';
    this.shippingPushInFlight[rowId] = true;
    try {
      const { data: row } = await supabase.from('taller_config').select('remitente_default').eq('id', rowId).maybeSingle();
      const merged = { ...((row as any)?.remitente_default || {}), __metodos_envio: methods };
      if (row) {
        const { error } = await supabase.from('taller_config').update({ remitente_default: merged }).eq('id', rowId);
        if (error) throw error;
      } else {
        // La empresa aún no tiene fila de configuración: se crea con lo que ya conocemos
        await this.saveTallerConfig({ remitente_default: merged as any }, targetEmp);
      }
    } catch (e) {
      console.warn('[AGENCIAS] No se pudo sincronizar en la nube (se queda guardado en este equipo):', e);
    } finally {
      this.shippingPushInFlight[rowId] = false;
    }
  }

  /** Aplica las agencias que vienen de la nube. Devuelve true si cambió algo. */
  applyCloudShippingMethods(cloud: unknown, empresaId?: string): boolean {
    const rowId = this.shippingCloudId(empresaId);
    if (this.shippingPushTimers[rowId] || this.shippingPushInFlight[rowId]) return false; // hay cambios locales sin subir
    if (!Array.isArray(cloud) || cloud.length === 0) return false;
    const valid = (cloud as any[]).filter(m => m && typeof m.id === 'string' && typeof m.nombre === 'string');
    if (valid.length === 0) return false;
    const key = empresaId && empresaId !== 'empresa-master-comikids'
      ? `${STORAGE_KEYS.SHIPPING_METHODS}_${empresaId}`
      : STORAGE_KEYS.SHIPPING_METHODS;
    const next = JSON.stringify(valid);
    if (localStorage.getItem(key) === next) return false;
    this.saveShippingMethods(valid as MetodoEnvio[], empresaId, { skipCloud: true });
    // Re-normaliza (por si falta Shalom/Olva) sin subir nada
    this.getShippingMethods(empresaId);
    return true;
  }

  /** Si la nube está vacía y este equipo ya tiene agencias propias, las sube (migración de una sola vez) */
  maybeSeedShippingCloud(cloud: unknown, empresaId?: string): void {
    if (Array.isArray(cloud) && cloud.length > 0) return;
    const local = this.getShippingMethods(empresaId);
    const hasCustom = local.some(m => !m.es_sistema && m.codigo !== 'motorizado');
    const hasEdits = local.some(m => m.es_sistema && (m.disponibilidad || m.mensaje_inicio_comprobante || (m.config_rotulado?.bloques_personalizados || []).length));
    if (hasCustom || hasEdits) {
      this.pushShippingMethodsToCloud(local, empresaId).catch(() => {});
    }
  }

  saveShippingMethods(methods: MetodoEnvio[], empresaId?: string, opts?: { skipCloud?: boolean }) {
    const key = empresaId && empresaId !== 'empresa-master-comikids'
      ? `${STORAGE_KEYS.SHIPPING_METHODS}_${empresaId}`
      : STORAGE_KEYS.SHIPPING_METHODS;
    try {
      localStorage.setItem(key, JSON.stringify(methods));
    } catch (e) {
      console.warn('[AGENCIAS] No hay espacio para guardar en este equipo (¿logo muy pesado?):', e);
    }
    if (typeof window !== 'undefined') {
      window.dispatchEvent(new CustomEvent('incomi_shipping_methods_updated', { detail: methods }));
    }
    if (!opts?.skipCloud && typeof window !== 'undefined') {
      const rowId = this.shippingCloudId(empresaId);
      if (this.shippingPushTimers[rowId]) window.clearTimeout(this.shippingPushTimers[rowId]);
      this.shippingPushTimers[rowId] = window.setTimeout(() => {
        delete this.shippingPushTimers[rowId];
        this.pushShippingMethodsToCloud(methods, empresaId).catch(() => {});
      }, 700);
    }
  }

  addShippingMethod(method: Omit<MetodoEnvio, 'id'>, empresaId?: string): MetodoEnvio {
    const methods = this.getShippingMethods(empresaId);
    const newMethod: MetodoEnvio = {
      ...method,
      id: 'met-' + Date.now().toString(36),
    };
    methods.push(newMethod);
    this.saveShippingMethods(methods, empresaId);
    return newMethod;
  }

  updateShippingMethod(id: string, updates: Partial<MetodoEnvio>, empresaId?: string): MetodoEnvio | null {
    const methods = this.getShippingMethods(empresaId);
    const idx = methods.findIndex(m => m.id === id);
    if (idx === -1) return null;

    const existing = methods[idx];
    // Protección estricta de Shalom y Olva: No se puede cambiar su código base, tipo de formulario ni eliminar sus campos base
    if (existing.es_sistema || existing.codigo === 'shalom' || existing.codigo === 'olva') {
      delete updates.codigo;
      delete updates.tipo_formulario;
      updates.es_sistema = true;

      // Asegurar que los campos del sistema se mantengan
      if (updates.campos_personalizados) {
        const baseSystemFieldIds = existing.codigo === 'shalom' 
          ? ['c-shalom-dni']
          : ['c-olva-dni', 'c-olva-dir'];
        
        const existingSystemFields = (existing.campos_personalizados || []).filter(c => c.sistema || baseSystemFieldIds.includes(c.id));
        const updatedFields = updates.campos_personalizados;

        // Si faltaba algún campo base en updatedFields, se reinserta
        existingSystemFields.forEach(sysField => {
          const found = updatedFields.find(u => u.id === sysField.id);
          if (!found) {
            updatedFields.unshift(sysField);
          } else {
            found.sistema = true;
            found.requerido = true;
          }
        });
        updates.campos_personalizados = updatedFields;
      }
    }

    methods[idx] = { ...existing, ...updates };
    this.saveShippingMethods(methods, empresaId);
    return methods[idx];
  }

  deleteShippingMethod(id: string, empresaId?: string): boolean {
    let methods = this.getShippingMethods(empresaId);
    const target = methods.find(m => m.id === id);
    if (!target) return false;

    // Protección estricta: Shalom y Olva NO se pueden borrar
    if (target.es_sistema || target.codigo === 'shalom' || target.codigo === 'olva' || target.id === 'met-shalom' || target.id === 'met-olva') {
      console.warn('[SEGURIDAD] No se puede eliminar una agencia oficial del sistema (Shalom / Olva).');
      return false;
    }

    methods = methods.filter(m => m.id !== id);
    this.saveShippingMethods(methods, empresaId);
    return true;
  }

  // --- PEDIDOS (Multitenant con aislamiento por empresa y sincronización total con Supabase) ---
  private getDeletedOrderIds(): Set<string> {
    const now = Date.now();
    const active = new Set<string>();
    for (const [id, expiresAt] of this.pendingDeleteIds.entries()) {
      if (expiresAt > now) active.add(id);
      else this.pendingDeleteIds.delete(id);
    }
    return active;
  }

  private addDeletedOrderIds(ids: string[]): void {
    const expiresAt = Date.now() + 60_000;
    ids.forEach(id => this.pendingDeleteIds.set(id, expiresAt));
  }

  private removeDeletedOrderIds(ids: string[]): void {
    ids.forEach(id => this.pendingDeleteIds.delete(id));
  }

  public getLocalOrders(empresaId?: string): Pedido[] {
    const cacheKey = empresaId || '__all__';
    const deletedIds = this.getDeletedOrderIds();

    const applyFilterAndClean = (list: Pedido[]): Pedido[] => {
      const nonDeleted = list.filter(o => !deletedIds.has(o.id));
      const filtered = empresaId
        ? (empresaId === 'empresa-master-comikids'
            ? nonDeleted.filter(o => !o.empresa_id || o.empresa_id === 'empresa-master-comikids' || o.empresa_id.toLowerCase().includes('comikids'))
            : nonDeleted.filter(o => o.empresa_id === empresaId))
        : nonDeleted;

      return filtered.map(o => {
        if (!o.campos_personalizados || Object.keys(o.campos_personalizados).length === 0) return o;
        return {
          ...o,
          campos_personalizados: cleanCustomFieldsRecord(o.campos_personalizados, {
            dni: o.usuario?.dni,
            phone: o.usuario?.telefono_default,
            name: o.usuario?.nombre_completo,
          }),
        };
      });
    };

    const inMem = this.memoryOrdersByEmpresa.get(cacheKey);
    if (inMem) {
      return applyFilterAndClean(inMem);
    }
    if (!empresaId && this.memoryOrdersByEmpresa.size > 0) {
      const mergedMem: Pedido[] = [];
      const seen = new Set<string>();
      for (const arr of this.memoryOrdersByEmpresa.values()) {
        for (const o of arr) {
          if (!seen.has(o.id)) {
            seen.add(o.id);
            mergedMem.push(o);
          }
        }
      }
      return applyFilterAndClean(mergedMem);
    }

    const raw = localStorage.getItem(STORAGE_KEYS.ORDERS);
    if (!raw) return [];
    try {
      const parsed: Pedido[] = JSON.parse(raw);
      return applyFilterAndClean(parsed);
    } catch {
      return [];
    }
  }

  public saveLocalOrders(orders: Pedido[], empresaId?: string) {
    const deletedIds = this.getDeletedOrderIds();
    const clean = orders.filter(o => !deletedIds.has(o.id));
    const cacheKey = empresaId || '__all__';

    // 1. Guardar SIEMPRE el 100% de pedidos en memoria RAM (sin límite de cuota)
    this.memoryOrdersByEmpresa.set(cacheKey, clean);
    if (empresaId) {
      const prevAll = this.memoryOrdersByEmpresa.get('__all__') || [];
      const otherMem = prevAll.filter(o => {
        if (empresaId === 'empresa-master-comikids') {
          return o.empresa_id && o.empresa_id !== 'empresa-master-comikids' && !o.empresa_id.toLowerCase().includes('comikids');
        }
        return o.empresa_id !== empresaId;
      });
      this.memoryOrdersByEmpresa.set('__all__', [...clean, ...otherMem]);
    }

    // 2. Guardar en localStorage solo un respaldo compacto (<200KB: todos los activos + últimos 60 entregados)
    //    para que iPhone Safari / Android Chrome NUNCA sufran QuotaExceededError.
    try {
      const activeOrders = clean.filter(o => o.estado_envio !== 'entregado');
      const recentDelivered = clean.filter(o => o.estado_envio === 'entregado').slice(0, 60);
      const compactList = [...activeOrders, ...recentDelivered].map(o => ({
        ...o,
        foto_referencia_url: o.foto_referencia_url && o.foto_referencia_url.length > 300 ? null : o.foto_referencia_url,
        usuario: o.usuario
          ? {
              id: o.usuario.id,
              dni: o.usuario.dni,
              nombre_completo: o.usuario.nombre_completo,
              telefono_default: o.usuario.telefono_default,
              dni_default: o.usuario.dni_default,
              rol: o.usuario.rol,
              created_at: o.usuario.created_at,
            }
          : undefined,
      }));
      this.safeStorageSet(STORAGE_KEYS.ORDERS, JSON.stringify(compactList));
    } catch {
      // no-op: RAM ya tiene el 100% actualizado
    }
  }

  // Sincronizar usuarios locales a Supabase (los pedidos son administrados por Supabase como fuente única)
  async syncLocalDataToSupabase(): Promise<void> {
    if (!isSupabaseConfigured || !supabase) return;
    try {
      const localUsers = this.getUsers();
      for (const u of localUsers) {
        if (u.id && u.dni) {
          const cleanU = {
            id: u.id,
            dni: u.dni,
            nombre_completo: u.nombre_completo,
            edad: u.edad ? Number(u.edad) : null,
            genero: u.genero || null,
            motivo_compra: u.motivo_compra || null,
            password_hash: u.password_hash || 'incomi2026',
            rol: u.rol || 'client',
            avatar_url: u.avatar_url || '',
            puntos_xp: u.puntos_xp || 0,
            nivel: u.nivel || 1,
            telefono_default: u.telefono_default || null,
            created_at: u.created_at || new Date().toISOString()
          };
          await supabase.from('usuarios').upsert(cleanU);
        }
      }
    } catch (e) {
      console.warn('Sync local data to Supabase notice:', e);
    }
  }

  private sanitizePedidoForDb(pedido: Partial<Pedido>): Record<string, any> {
    const payload: Record<string, any> = {};
    if (pedido.id !== undefined) payload.id = pedido.id;
    if (pedido.empresa_id && typeof pedido.empresa_id === 'string' && pedido.empresa_id.trim()) {
      payload.empresa_id = pedido.empresa_id.trim();
    } else {
      payload.empresa_id = 'empresa-master-comikids';
    }
    if (pedido.codigo_seguimiento !== undefined) payload.codigo_seguimiento = pedido.codigo_seguimiento;
    if (pedido.usuario_id !== undefined) payload.usuario_id = pedido.usuario_id;
    if (pedido.detalles_bordado !== undefined) payload.detalles_bordado = pedido.detalles_bordado;
    if (pedido.foto_referencia_url !== undefined) payload.foto_referencia_url = pedido.foto_referencia_url || null;
    if (pedido.metodo_envio_codigo !== undefined) payload.metodo_envio_codigo = pedido.metodo_envio_codigo;
    if (pedido.metodo_envio_nombre !== undefined) {
      payload.metodo_envio_nombre = pedido.metodo_envio_nombre;
    } else if (pedido.metodo_envio_codigo) {
      payload.metodo_envio_nombre = pedido.metodo_envio_codigo === 'shalom' ? 'Agencia Shalom Nacional' : 'Motorizado Local Lima';
    }
    if (pedido.destino_detalle !== undefined) payload.destino_detalle = pedido.destino_detalle;
    if (pedido.latitud !== undefined) payload.latitud = pedido.latitud ?? null;
    if (pedido.longitud !== undefined) payload.longitud = pedido.longitud ?? null;
    if (pedido.estado_produccion !== undefined) payload.estado_produccion = pedido.estado_produccion;
    if (pedido.estado_envio !== undefined) payload.estado_envio = pedido.estado_envio;
    if (pedido.observaciones_cliente !== undefined) payload.observaciones_cliente = pedido.observaciones_cliente || null;
    if (pedido.fecha_limite !== undefined) {
      const fClean = String(pedido.fecha_limite || '').trim();
      if (fClean && /^\d{4}-\d{2}-\d{2}/.test(fClean)) {
        payload.fecha_limite = fClean.slice(0, 10);
      } else {
        payload.fecha_limite = null;
      }
    }
    if (pedido.rotulado !== undefined) payload.rotulado = Boolean(pedido.rotulado);
    if (pedido.registrado_shalom !== undefined) payload.registrado_shalom = Boolean(pedido.registrado_shalom);
    if (pedido.shalom_ose_id !== undefined) payload.shalom_ose_id = pedido.shalom_ose_id || null;
    if (pedido.shalom_numero_guia !== undefined) payload.shalom_numero_guia = pedido.shalom_numero_guia || null;
    if (pedido.shalom_clave_recojo !== undefined) payload.shalom_clave_recojo = pedido.shalom_clave_recojo || null;
    if ((pedido as any).campos_personalizados !== undefined) {
      payload.campos_personalizados = (pedido as any).campos_personalizados || {};
    }
    if (pedido.created_at !== undefined) payload.created_at = pedido.created_at;
    if (pedido.updated_at !== undefined) payload.updated_at = pedido.updated_at;
    return payload;
  }


  async getPedidos(empresaId?: string, userId?: string, userDni?: string): Promise<Pedido[]> {
    this.syncPendingOrders().catch(() => {});
    const targetEmpresaId = empresaId || (userId ? undefined : 'empresa-master-comikids');

    if (isSupabaseConfigured && supabase) {
      try {
        let query = supabase.from('pedidos').select('*').order('created_at', { ascending: false });
        if (userId) {
          const cleanDni = (userDni || '').trim().toUpperCase();
          if (cleanDni.length >= 8) {
            query = query.or(`usuario_id.eq.${userId},destino_detalle.ilike.%${cleanDni}%`);
          } else {
            query = query.eq('usuario_id', userId);
          }
        } else if (targetEmpresaId) {
          if (targetEmpresaId === 'empresa-master-comikids' || targetEmpresaId?.toLowerCase()?.includes('comikids')) {
            query = query.or('empresa_id.eq.empresa-master-comikids,empresa_id.eq.empresa-Comikids,empresa_id.is.null');
          } else {
            query = query.eq('empresa_id', targetEmpresaId);
          }
        }
        const PAGE_SIZE = 1000;
        const dbOrders: any[] = [];
        let ordersError: any = null;
        for (let from = 0; ; from += PAGE_SIZE) {
          let pageData: any[] | null = null;
          let pageError: any = null;
          for (let attempt = 1; attempt <= 2; attempt++) {
            const res = await query.range(from, from + PAGE_SIZE - 1);
            pageData = res.data;
            pageError = res.error;
            if (!pageError) break;
            if (attempt < 2) {
              await new Promise(r => setTimeout(r, 450));
            }
          }
          if (pageError) {
            ordersError = pageError;
            break;
          }
          if (!pageData || pageData.length === 0) break;
          dbOrders.push(...pageData);
          if (pageData.length < PAGE_SIZE) break;
        }
        
        // Sincronizar usuarios de Supabase en memoria RAM con caché TTL (3 min).
        // Aislado en try/catch propio para que un fallo en usuarios JAMÁS descarte los pedidos ya descargados.
        const dbUsers: any[] = [];
        try {
          if (userId) {
            const { data: singleUser } = await supabase.from('usuarios').select('*').eq('id', userId);
            if (singleUser) dbUsers.push(...singleUser);
          } else {
            const localCachedUsers = this.getUsers();
            const hasFullMemoryUsers = Boolean(this.memoryUsers && this.memoryUsers.length > 50);
            const shouldFullSyncUsers =
              !hasFullMemoryUsers || localCachedUsers.length <= 1 || Date.now() - this.lastFullUsersSyncAt > 180_000;

            if (shouldFullSyncUsers) {
              let usersSyncFailed = false;
              for (let from = 0; ; from += PAGE_SIZE) {
                const { data: usersPage, error: usersErr } = await supabase
                  .from('usuarios')
                  .select('*')
                  .order('created_at', { ascending: false, nullsFirst: false })
                  .order('id', { ascending: true })
                  .range(from, from + PAGE_SIZE - 1);
                if (usersErr) {
                  usersSyncFailed = true;
                  break;
                }
                if (!usersPage || usersPage.length === 0) break;
                dbUsers.push(...usersPage);
                if (usersPage.length < PAGE_SIZE) break;
              }
              if (!usersSyncFailed && dbUsers.length > 0) {
                this.lastFullUsersSyncAt = Date.now();
              }
            }

            // Salvaguarda adicional: si algún pedido referencia un usuario_id aún no cargado en caché, traerlo al instante
            if (dbOrders.length > 0) {
              const loadedUserIds = new Set<string>([
                ...localCachedUsers.map(u => u.id),
                ...dbUsers.map((u: any) => u.id),
              ]);
              const missingUserIds = Array.from(
                new Set(
                  dbOrders
                    .map((o: any) => o.usuario_id)
                    .filter((uid: any) => typeof uid === 'string' && uid.trim() !== '' && !loadedUserIds.has(uid))
                )
              );
              for (let i = 0; i < missingUserIds.length; i += 100) {
                const chunk = missingUserIds.slice(i, i + 100);
                const { data: extraUsers } = await supabase.from('usuarios').select('*').in('id', chunk);
                if (extraUsers) dbUsers.push(...extraUsers);
              }
            }
          }
          if (dbUsers && dbUsers.length > 0) {
            const localUsers = this.getUsers();
            const mergedMap = new Map<string, Usuario>();
            localUsers.forEach(u => mergedMap.set(u.id, u));
            dbUsers.forEach((u: any) => mergedMap.set(u.id, u));
            const mergedList = Array.from(mergedMap.values());
            this.saveUsers(mergedList);
          }
        } catch (uSyncErr) {
          console.warn('Aviso sincronizando usuarios (pedidos continúan intactos):', uSyncErr);
        }

        if (!ordersError && dbOrders) {
          const deletedIds = this.getDeletedOrderIds();
          const allKnownUsers: Usuario[] = [...(dbUsers || []), ...this.getUsers()];
          
          // Mapas de indexación rápida para enlazar la clienta con su pedido
          const userById = new Map<string, Usuario>();
          const userByDni = new Map<string, Usuario>();
          const userByPhone = new Map<string, Usuario>();

          allKnownUsers.forEach(u => {
            if (u.id) userById.set(u.id, u);
            if (u.dni && !u.dni.startsWith('usr-')) {
              userByDni.set(u.dni.trim().toLowerCase(), u);
            }
            if (u.telefono_default) {
              const pDigits = u.telefono_default.replace(/\D/g, '').slice(-9);
              if (pDigits) userByPhone.set(pDigits, u);
            }
          });

          const syncedOrders: Pedido[] = dbOrders
            .filter((p: any) => !deletedIds.has(p.id))
            .map((p: any) => {
              // 1. Extracción de DNI del texto del destino (ej: Shalom DNI/CE Recojo: 75864041)
              let extractedDni = '';
              const matchDoc = String(p.destino_detalle || '').match(/DNI(?:\/CE)?(?:\s*Recojo)?:\s*([0-9A-Za-z]+)/i);
              if (matchDoc && matchDoc[1] && !matchDoc[1].startsWith('usr-')) {
                extractedDni = matchDoc[1].trim().toLowerCase();
              }

              // 2. Extracción de Teléfono del texto del destino
              let extractedPhone = '';
              const matchPhone = String(p.destino_detalle || '').match(/(?:Tel|Cel|WhatsApp|Telefono|Celular)[\s:]*([0-9]{9})/i);
              if (matchPhone && matchPhone[1]) {
                extractedPhone = matchPhone[1].trim();
              }

              // 3. Enlazar usuario
              let matchedUser = 
                userById.get(p.usuario_id) ||
                (extractedDni ? userByDni.get(extractedDni) : undefined) ||
                (extractedPhone ? userByPhone.get(extractedPhone) : undefined) ||
                userByDni.get(String(p.usuario_id || '').toLowerCase()) ||
                p.usuario;

              // 4. Extraer el nombre real de la clienta
              let clientName = matchedUser?.nombre_completo;
              if (!clientName || clientName === 'Encomi Envíos' || clientName === 'ComiKids' || clientName.trim() === '' || clientName === 'Cliente') {
                if (p.campos_personalizados?.cliente_nombre && String(p.campos_personalizados.cliente_nombre).trim()) {
                  clientName = String(p.campos_personalizados.cliente_nombre).trim();
                } else if (p.campos_personalizados?.['c-shalom-nombre'] && String(p.campos_personalizados['c-shalom-nombre']).trim()) {
                  clientName = String(p.campos_personalizados['c-shalom-nombre']).trim();
                } else if (p.campos_personalizados?.['c-mot-nombre'] && String(p.campos_personalizados['c-mot-nombre']).trim()) {
                  clientName = String(p.campos_personalizados['c-mot-nombre']).trim();
                } else if (p.detalles_bordado && p.detalles_bordado.includes('Envío de Mercadería para ')) {
                  clientName = p.detalles_bordado.replace(/^.*Envío de Mercadería para\s+/i, '').trim();
                } else if (p.detalles_bordado && p.detalles_bordado.includes('Venta directa a ')) {
                  clientName = p.detalles_bordado.replace(/^.*Venta directa a\s+/i, '').trim();
                } else if (p.detalles_bordado && p.detalles_bordado.includes('Pedido de ')) {
                  clientName = p.detalles_bordado.replace(/^.*Pedido de\s+/i, '').trim();
                } else if (p.detalles_bordado && p.detalles_bordado.includes('Cliente: ')) {
                  const mCl = p.detalles_bordado.match(/Cliente:\s*([^)]+)/i);
                  if (mCl) clientName = mCl[1].trim();
                }
              }

              // 5. Normalizar DNI
              let realDni = matchedUser?.dni;
              if (!realDni || realDni.startsWith('usr-') || realDni === '00000000') {
                realDni =
                  (p.campos_personalizados?.cliente_dni ? String(p.campos_personalizados.cliente_dni).trim() : null) ||
                  (p.campos_personalizados?.['c-shalom-dni'] ? String(p.campos_personalizados['c-shalom-dni']).trim() : null) ||
                  (p.campos_personalizados?.['c-mot-dni'] ? String(p.campos_personalizados['c-mot-dni']).trim() : null) ||
                  extractedDni ||
                  matchedUser?.dni_default ||
                  '';
              }

              // 6. Normalizar Teléfono
              let realPhone = matchedUser?.telefono_default;
              if (!realPhone || realPhone === '-' || realPhone.trim() === '') {
                realPhone =
                  (p.campos_personalizados?.cliente_telefono ? String(p.campos_personalizados.cliente_telefono).trim() : null) ||
                  (p.campos_personalizados?.['c-shalom-celular'] ? String(p.campos_personalizados['c-shalom-celular']).trim() : null) ||
                  (p.campos_personalizados?.['c-mot-celular'] ? String(p.campos_personalizados['c-mot-celular']).trim() : null) ||
                  extractedPhone ||
                  '';
              }

              if (matchedUser) {
                matchedUser = {
                  ...matchedUser,
                  dni: realDni || (matchedUser.dni && !matchedUser.dni.startsWith('usr-') ? matchedUser.dni : ''),
                  telefono_default: realPhone || matchedUser.telefono_default || '',
                  nombre_completo: clientName || matchedUser.nombre_completo || 'Cliente',
                };
              } else {
                matchedUser = {
                  id: p.usuario_id || ('usr-' + (realDni || Date.now())),
                  dni: realDni || '',
                  telefono_default: realPhone || '',
                  nombre_completo: clientName || 'Cliente',
                  rol: 'client',
                  created_at: p.created_at || new Date().toISOString()
                };
              }

              const cleanedCampos = cleanCustomFieldsRecord(p.campos_personalizados, {
                dni: realDni,
                phone: realPhone,
                name: clientName,
              });

              return {
                ...p,
                campos_personalizados: cleanedCampos,
                empresa_id: p.empresa_id || 'empresa-master-comikids',
                usuario: matchedUser
              };
            });
          
          if (!userId) {
            this.saveLocalOrders(syncedOrders, targetEmpresaId);
          }
          return syncedOrders;
        }
      } catch (err) {
        console.warn('Usando pedidos locales por error de red:', err);
      }
    }
    const all = this.getLocalOrders(targetEmpresaId);
    if (userId) {
      const cleanDni = (userDni || '').trim().toUpperCase();
      return all.filter(p => 
        p.usuario_id === userId || 
        (cleanDni && (p.usuario?.dni?.toUpperCase() === cleanDni || p.destino_detalle?.toUpperCase().includes(cleanDni)))
      );
    }
    return all;
  }

  async createPedido(pedidoData: Omit<Pedido, 'id' | 'codigo_seguimiento' | 'created_at' | 'estado_produccion' | 'estado_envio'>): Promise<Pedido> {
    const trackingCode = generateOrderTrackingCode();
    const newId = 'ped-' + Date.now().toString(36) + Math.random().toString(36).substr(2, 4);
    const now = new Date().toISOString();
    const targetEmpresaId = pedidoData.empresa_id || 'empresa-master-comikids';

    const newPedido: Pedido = {
      ...pedidoData,
      id: newId,
      empresa_id: targetEmpresaId,
      codigo_seguimiento: trackingCode,
      metodo_envio_nombre: pedidoData.metodo_envio_nombre || (pedidoData.metodo_envio_codigo === 'shalom' ? 'Agencia Shalom Nacional' : 'Motorizado Local Lima'),
      estado_produccion: 'en_cola',
      estado_envio: 'pendiente',
      created_at: now,
      updated_at: now,
    };

    // PERSISTENCIA REAL Y DIRECTA EN SUPABASE (AWAITED Y VERIFICADA):
    // Garantiza que el pedido esté 100% guardado y confirmado en el servidor antes de mostrar éxito o abrir WhatsApp.
    const client = supabase;
    if (isSupabaseConfigured && client) {
      // 1. Sincronizar usuario si existe (sin provocar conflicto de PK en usuarios de Motorizado)
      if (pedidoData.usuario) {
        const rawDni = (pedidoData.usuario.dni || '').trim().toUpperCase().replace(/\s+/g, '');
        const rawPhone = (pedidoData.usuario.telefono_default || '').replace(/\D/g, '');
        const canonicalUserId = pedidoData.usuario.id;
        const resolvedDni = rawDni || rawPhone || canonicalUserId;

        const cleanUser = {
          id: canonicalUserId,
          dni: resolvedDni,
          nombre_completo: pedidoData.usuario.nombre_completo || 'Cliente',
          edad: pedidoData.usuario.edad ? Number(pedidoData.usuario.edad) : null,
          genero: pedidoData.usuario.genero || null,
          motivo_compra: pedidoData.usuario.motivo_compra || null,
          password_hash: pedidoData.usuario.password_hash || 'incomi2026',
          rol: pedidoData.usuario.rol || 'client',
          avatar_url: pedidoData.usuario.avatar_url || `https://api.dicebear.com/7.x/bottts/svg?seed=${resolvedDni}`,
          puntos_xp: pedidoData.usuario.puntos_xp || 0,
          nivel: pedidoData.usuario.nivel || 1,
          telefono_default: rawPhone || pedidoData.usuario.telefono_default || null,
          dni_default: pedidoData.usuario.dni_default || (rawDni.length === 8 ? rawDni : null),
          distrito_default: pedidoData.usuario.distrito_default || null,
          direccion_default: pedidoData.usuario.direccion_default || null,
          referencia_default: pedidoData.usuario.referencia_default || null,
          email: pedidoData.usuario.email || pedidoData.usuario.email_default || null,
          email_default: pedidoData.usuario.email_default || null,
          olva_modalidad_default: pedidoData.usuario.olva_modalidad_default || null,
          datos_adicionales_completados: Boolean(pedidoData.usuario.datos_adicionales_completados),
          created_at: pedidoData.usuario.created_at || now,
        };

        try {
          const { data: existingById } = await Promise.race([
            client.from('usuarios').select('id').eq('id', canonicalUserId).maybeSingle(),
            new Promise<{ data: null }>((resolve) => setTimeout(() => resolve({ data: null }), 7000))
          ]);
          if (existingById?.id) {
            await Promise.race([
              client.from('usuarios').update({
                nombre_completo: cleanUser.nombre_completo,
                telefono_default: cleanUser.telefono_default,
                dni_default: cleanUser.dni_default,
                distrito_default: cleanUser.distrito_default,
                direccion_default: cleanUser.direccion_default,
                referencia_default: cleanUser.referencia_default,
                email: cleanUser.email,
                email_default: cleanUser.email_default,
                olva_modalidad_default: cleanUser.olva_modalidad_default,
              }).eq('id', canonicalUserId),
              new Promise((_, r) => setTimeout(() => r(new Error('User update timeout')), 7000))
            ]);
          } else {
            await Promise.race([
              client.from('usuarios').upsert(cleanUser, { onConflict: 'dni' }),
              new Promise((_, r) => setTimeout(() => r(new Error('User upsert timeout')), 7000))
            ]);
          }
        } catch (uErr) {
          console.warn('[SUPABASE USUARIO NOTICE]:', uErr);
        }
      }

      // 2. Guardar el pedido en Supabase con reintentos y confirmación obligatoria (.select().single())
      const dbPayload = this.sanitizePedidoForDb(newPedido);
      let savedInSupabase = false;
      let lastErrorMsg = '';

      for (let attempt = 1; attempt <= 3; attempt++) {
        try {
          const { data: confirmedRow, error: insErr } = await Promise.race([
            client
              .from('pedidos')
              .upsert(dbPayload, { onConflict: 'id' })
              .select('id, codigo_seguimiento')
              .single(),
            new Promise<{ data: null; error: any }>((resolve) =>
              setTimeout(() => resolve({ data: null, error: new Error('Tiempo de espera agotado al conectar con el servidor') }), 12000)
            )
          ]);

          if (!insErr && confirmedRow?.id) {
            savedInSupabase = true;
            console.log(`[SUPABASE SUCCESS] Pedido ${newPedido.codigo_seguimiento} confirmado en la nube (intento ${attempt})`);
            this.dequeuePendingOrder(newPedido.id);
            break;
          } else {
            lastErrorMsg = insErr?.message || 'Sin confirmación del servidor';
            console.warn(`[SUPABASE RETRY ${attempt}] Error guardando pedido:`, insErr);
          }
        } catch (attErr: any) {
          lastErrorMsg = attErr?.message || 'Fallo de red';
          console.warn(`[SUPABASE RETRY EXCEPTION ${attempt}]:`, attErr);
        }
        if (attempt < 3) {
          await new Promise(r => setTimeout(r, attempt * 800));
        }
      }

      if (!savedInSupabase) {
        console.error('[SUPABASE ERROR] Pedido NO confirmado en Supabase tras 3 intentos:', newPedido.id, lastErrorMsg);
        throw new Error(
          'No pudimos confirmar tu registro en el servidor por un problema de conexión. Tus datos siguen completos: presiona "Confirmar" nuevamente.'
        );
      }
    }

    // Guardar en localStorage solo una vez confirmado en la nube (o en modo offline sin Supabase)
    const orders = this.getLocalOrders(targetEmpresaId);
    const updated = [newPedido, ...orders];
    this.saveLocalOrders(updated, targetEmpresaId);

    // Contar pedidos previos del usuario para dar XP
    const allOrders = this.getLocalOrders(targetEmpresaId);
    const userOrderCount = allOrders.filter(o => o.usuario_id === pedidoData.usuario_id).length;

    // Tareas secundarias asíncronas (XP y Logros) ejecutadas en segundo plano
    setTimeout(async () => {
      try {
        this.awardXp(pedidoData.usuario_id, 50).catch(() => {});
        const { ACHIEVEMENTS_CATALOG } = await import('../data/achievementsList');
        for (const ach of ACHIEVEMENTS_CATALOG) {
          if (ach.reqCount && userOrderCount >= ach.reqCount) {
            const existing = this.getLocalAchievements();
            if (!existing.some(a => a.usuario_id === pedidoData.usuario_id && a.codigo_logro === ach.codigo)) {
              this.awardXp(pedidoData.usuario_id, ach.puntosXp, ach.codigo, ach.titulo, ach.descripcion).catch(() => {});
            }
          }
        }
      } catch (e) {
        console.warn('Background XP warn:', e);
      }
    }, 0);

    return newPedido;
  }

  async updateEstadoProduccion(pedidoId: string, nuevoEstado: EstadoProduccion): Promise<Pedido | null> {
    const orders = this.getLocalOrders();
    const idx = orders.findIndex(o => o.id === pedidoId);
    if (idx === -1) return null;

    orders[idx].estado_produccion = nuevoEstado;
    orders[idx].updated_at = new Date().toISOString();
    this.saveLocalOrders(orders);

    if (isSupabaseConfigured && supabase) {
      try {
        await supabase.from('pedidos').update({ estado_produccion: nuevoEstado }).eq('id', pedidoId);
      } catch (e) {
        console.warn(e);
      }
    }

    return orders[idx];
  }

  async updateEstadoEnvio(pedidoId: string, nuevoEstado: EstadoEnvio): Promise<Pedido | null> {
    const orders = this.getLocalOrders();
    const idx = orders.findIndex(o => o.id === pedidoId);
    if (idx === -1) return null;

    const previous = orders[idx].estado_envio;
    orders[idx].estado_envio = nuevoEstado;
    orders[idx].updated_at = new Date().toISOString();
    this.saveLocalOrders(orders);

    if (nuevoEstado === 'entregado' && previous !== 'entregado') {
      await this.awardXp(orders[idx].usuario_id, 100);
    }

    if (isSupabaseConfigured && supabase) {
      try {
        await supabase.from('pedidos').update({ estado_envio: nuevoEstado }).eq('id', pedidoId);
      } catch (e) {
        console.warn(e);
      }
    }

    return orders[idx];
  }

  // --- LOGROS & GAMIFICACIÓN ---
  private getLocalAchievements(): LogroUsuario[] {
    const raw = localStorage.getItem(STORAGE_KEYS.ACHIEVEMENTS);
    if (!raw) return [];
    try {
      return JSON.parse(raw);
    } catch {
      return [];
    }
  }

  private saveLocalAchievements(achievements: LogroUsuario[]) {
    localStorage.setItem(STORAGE_KEYS.ACHIEVEMENTS, JSON.stringify(achievements));
  }

  getAchievements(userId: string): LogroUsuario[] {
    const all = this.getLocalAchievements();
    return all.filter(a => a.usuario_id === userId);
  }

  async awardXp(userId: string, amount: number, unlockCode?: string, logroTitulo?: string, logroDesc?: string): Promise<void> {
    const users = this.getUsers();
    const user = users.find(u => u.id === userId);
    if (!user) return;

    user.puntos_xp = (user.puntos_xp || 0) + amount;
    const tierInfo = calculateLevel(user.puntos_xp);
    user.nivel = tierInfo.nivel;
    this.saveUsers(users);

    // Update active session
    const active = localStorage.getItem(STORAGE_KEYS.CURRENT_USER);
    if (active) {
      try {
        const parsed = JSON.parse(active);
        if (parsed.id === userId) {
          localStorage.setItem(STORAGE_KEYS.CURRENT_USER, JSON.stringify({ ...parsed, puntos_xp: user.puntos_xp, nivel: user.nivel }));
        }
      } catch {}
    }

    // Sync XP to Supabase
    if (isSupabaseConfigured && supabase) {
      try {
        await supabase.from('usuarios').update({ puntos_xp: user.puntos_xp, nivel: user.nivel }).eq('id', userId);
      } catch (e) {
        console.warn('XP Supabase sync failed:', e);
      }
    }

    if (unlockCode && logroTitulo) {
      const achievements = this.getLocalAchievements();
      if (!achievements.some(a => a.usuario_id === userId && a.codigo_logro === unlockCode)) {
        const newAch: LogroUsuario = {
          id: 'log-' + Date.now().toString(36),
          usuario_id: userId,
          codigo_logro: unlockCode,
          titulo: logroTitulo,
          descripcion: logroDesc || 'Logro desbloqueado.',
          icono: 'Sparkles',
          puntos_xp_ganados: amount,
          unlocked_at: new Date().toISOString(),
        };
        achievements.push(newAch);
        this.saveLocalAchievements(achievements);
      }
    }
  }


  // --- ACCIONES MASIVAS Y EDICIÓN DE PEDIDOS ---
  async updatePedido(pedidoId: string, updates: Partial<Pedido>): Promise<Pedido | null> {
    const orders = this.getLocalOrders();
    const idx = orders.findIndex(o => o.id === pedidoId);
    if (idx === -1) return null;

    const oldOrder = orders[idx];
    const mergedUser = updates.usuario ? { ...oldOrder.usuario, ...updates.usuario } : oldOrder.usuario;

    orders[idx] = {
      ...oldOrder,
      ...updates,
      usuario: mergedUser,
      updated_at: new Date().toISOString(),
    };
    this.saveLocalOrders(orders);

    if (isSupabaseConfigured && supabase) {
      try {
        const dbUpdates = this.sanitizePedidoForDb(updates);
        delete dbUpdates.id; // Don't modify primary key
        dbUpdates.updated_at = new Date().toISOString();

        if (Object.keys(dbUpdates).length > 0) {
          const { error: updErr } = await supabase.from('pedidos').update(dbUpdates).eq('id', pedidoId);
          if (updErr) {
            console.error('Error actualizando pedido en Supabase:', updErr);
          }
        }

        // Si se actualizó el nombre o teléfono del usuario, actualizar en Supabase usuarios
        if (updates.usuario && (updates.usuario.id || oldOrder.usuario_id)) {
          const uId = updates.usuario.id || oldOrder.usuario_id;
          const userPayload: Record<string, any> = {};
          if (updates.usuario.nombre_completo) userPayload.nombre_completo = updates.usuario.nombre_completo.trim();
          if (updates.usuario.telefono_default) userPayload.telefono_default = updates.usuario.telefono_default.trim();
          if (updates.usuario.dni) userPayload.dni = updates.usuario.dni.trim();

          if (Object.keys(userPayload).length > 0) {
            await supabase.from('usuarios').update(userPayload).eq('id', uId);
            // Actualizar también en la memoria de usuarios locales
            const allUsers = this.getUsers();
            const uIdx = allUsers.findIndex(u => u.id === uId || u.dni === uId);
            if (uIdx !== -1) {
              allUsers[uIdx] = { ...allUsers[uIdx], ...userPayload };
              this.saveUsers(allUsers);
            }
          }
        }
      } catch (e) {
        console.error('Error actualizando pedido en Supabase:', e);
      }
    }

    return orders[idx];
  }


  async deletePedido(pedidoId: string): Promise<boolean> {
    this.addDeletedOrderIds([pedidoId]);
    const orders = this.getLocalOrders();
    const filtered = orders.filter(o => o.id !== pedidoId);
    this.saveLocalOrders(filtered);

    if (isSupabaseConfigured && supabase) {
      try {
        await supabase.from('comprobantes_pago').delete().eq('pedido_id', pedidoId);
      } catch (e) {
        // ignore if not present
      }

      try {
        const { error } = await supabase.from('pedidos').delete().eq('id', pedidoId);
        if (error) {
          console.error('[DELETE PEDIDO SUPABASE ERROR]', error);
        }
      } catch (e) {
        console.warn('Error eliminando pedido en Supabase:', e);
      }
    }

    return true;
  }

  async deleteMultiplePedidos(pedidoIds: string[]): Promise<boolean> {
    this.addDeletedOrderIds(pedidoIds);
    const setIds = new Set(pedidoIds);
    const orders = this.getLocalOrders();
    const filtered = orders.filter(o => !setIds.has(o.id));
    this.saveLocalOrders(filtered);

    if (isSupabaseConfigured && supabase) {
      try {
        await supabase.from('comprobantes_pago').delete().in('pedido_id', pedidoIds);
      } catch (e) {
        // ignore
      }

      try {
        const { error } = await supabase.from('pedidos').delete().in('id', pedidoIds);
        if (error) {
          console.error('[DELETE MULTIPLE PEDIDOS SUPABASE ERROR]', error);
        }
      } catch (e) {
        console.warn('Error eliminando pedidos en Supabase:', e);
      }
    }

    return true;
  }

  async restorePedido(order: Pedido): Promise<Pedido> {
    this.removeDeletedOrderIds([order.id]);
    const targetEmpresaId = order.empresa_id || 'empresa-master-comikids';
    const restored: Pedido = {
      ...order,
      empresa_id: targetEmpresaId,
      updated_at: new Date().toISOString(),
    };

    const existing = this.getLocalOrders(targetEmpresaId);
    const merged = [restored, ...existing.filter(o => o.id !== restored.id)];
    this.saveLocalOrders(merged, targetEmpresaId);

    if (isSupabaseConfigured && supabase) {
      try {
        const dbPayload = this.sanitizePedidoForDb(restored);
        const { error } = await supabase.from('pedidos').upsert(dbPayload, { onConflict: 'id' });
        if (error) {
          console.error('[RESTORE PEDIDO SUPABASE ERROR]', error);
        }
      } catch (e) {
        console.warn('Error restaurando pedido en Supabase:', e);
      }
    }

    return restored;
  }

  async updateMultipleEstados(pedidoIds: string[], estadoEnvio: EstadoEnvio, estadoProduccion?: EstadoProduccion): Promise<void> {
    const setIds = new Set(pedidoIds);
    const orders = this.getLocalOrders();
    const updated = orders.map(order => {
      if (setIds.has(order.id)) {
        return {
          ...order,
          estado_envio: estadoEnvio,
          estado_produccion: estadoProduccion || order.estado_produccion,
          updated_at: new Date().toISOString(),
        };
      }
      return order;
    });

    this.saveLocalOrders(updated);

    if (isSupabaseConfigured && supabase) {
      try {
        const updatePayload: Record<string, any> = { estado_envio: estadoEnvio };
        if (estadoProduccion) updatePayload.estado_produccion = estadoProduccion;
        await supabase.from('pedidos').update(updatePayload).in('id', pedidoIds);
      } catch (e) {
        console.warn(e);
      }
    }
  }

  // --- COLABORADORES DE LA EMPRESA ---
  getColaboradores(empresaId?: string): Colaborador[] {
    const key = empresaId && empresaId !== 'empresa-master-comikids'
      ? `${STORAGE_KEYS.COLABORADORES}_${empresaId}`
      : STORAGE_KEYS.COLABORADORES;
    const raw = localStorage.getItem(key);
    if (!raw) {
      if (empresaId && empresaId !== 'empresa-master-comikids') {
        return [];
      }
      const initial: Colaborador[] = [
        {
          id: 'colab-1',
          nombre: 'María Ramos (Taller Principal)',
          rol: 'administrador',
          telefono: '987 654 321',
          email: 'maria@comikids.pe',
          activo: true,
          created_at: new Date().toISOString(),
        },
        {
          id: 'colab-2',
          nombre: 'Jorge Soto (Embalaje y Despacho)',
          rol: 'embalaje',
          telefono: '912 345 678',
          activo: true,
          created_at: new Date().toISOString(),
        },
        {
          id: 'colab-3',
          nombre: 'Carlos Motorizado Lima',
          rol: 'motorizado',
          telefono: '998 776 554',
          activo: true,
          created_at: new Date().toISOString(),
        },
      ];
      localStorage.setItem(key, JSON.stringify(initial));
      return initial;
    }
    try {
      return JSON.parse(raw);
    } catch {
      return [];
    }
  }

  saveColaborador(colab: Omit<Colaborador, 'id' | 'created_at'> & { id?: string }, empresaId?: string): Colaborador {
    const current = this.getColaboradores(empresaId);
    const key = empresaId && empresaId !== 'empresa-master-comikids'
      ? `${STORAGE_KEYS.COLABORADORES}_${empresaId}`
      : STORAGE_KEYS.COLABORADORES;

    if (colab.id) {
      const idx = current.findIndex(c => c.id === colab.id);
      if (idx !== -1) {
        current[idx] = {
          ...current[idx],
          ...colab,
        };
        localStorage.setItem(key, JSON.stringify(current));
        return current[idx];
      }
    }

    const newColab: Colaborador = {
      id: 'colab-' + Date.now().toString(36),
      nombre: colab.nombre.trim(),
      rol: colab.rol,
      telefono: colab.telefono?.trim(),
      email: colab.email?.trim(),
      activo: colab.activo !== undefined ? colab.activo : true,
      created_at: new Date().toISOString(),
    };

    const updated = [newColab, ...current];
    localStorage.setItem(key, JSON.stringify(updated));
    return newColab;
  }

  deleteColaborador(id: string, empresaId?: string): boolean {
    const current = this.getColaboradores(empresaId);
    const key = empresaId && empresaId !== 'empresa-master-comikids'
      ? `${STORAGE_KEYS.COLABORADORES}_${empresaId}`
      : STORAGE_KEYS.COLABORADORES;
    const filtered = current.filter(c => c.id !== id);
    localStorage.setItem(key, JSON.stringify(filtered));
    return true;
  }

  // --- CÓDIGO MAESTRO DE ACCESO EMPRESA ---
  getMasterCode(): string {
    return localStorage.getItem(STORAGE_KEYS.MASTER_CODE) || '061625';
  }

  setMasterCode(newCode: string): boolean {
    const clean = newCode.trim();
    if (!clean) return false;
    localStorage.setItem(STORAGE_KEYS.MASTER_CODE, clean);
    
    // Sincronizar en el usuario master
    const users = this.getUsers();
    const masterIdx = users.findIndex(u => u.rol === 'empresa');
    if (masterIdx !== -1) {
      users[masterIdx].dni = clean;
      this.saveUsers(users);
    }
    return true;
  }

  // --- LOGROS DE EMPRESA COMIKIDS (HASTA 10,000 PEDIDOS) ---
  getCompanyAchievements(deliveredOrdersCount: number): CompanyAchievement[] {
    const milestones: Array<{
      codigo: string;
      titulo: string;
      descripcion: string;
      meta_pedidos: number;
      icono: string;
      recompensa_xp: number;
    }> = [
      { codigo: 'emp_1', titulo: 'Primer Despacho 📦', descripcion: 'Realizaste el primer envío oficial de la marca.', meta_pedidos: 1, icono: 'Package', recompensa_xp: 100 },
      { codigo: 'emp_10', titulo: 'Taller en Marcha ⚡', descripcion: '10 paquetes enviados exitosamente.', meta_pedidos: 10, icono: 'Sparkles', recompensa_xp: 250 },
      { codigo: 'emp_50', titulo: 'Crecimiento Imparable 🚀', descripcion: '50 clientas felices recibiendo sus pedidos.', meta_pedidos: 50, icono: 'TrendingUp', recompensa_xp: 500 },
      { codigo: 'emp_100', titulo: 'Centenario de Estilo 👑', descripcion: '100 paquetes despachados con excelencia.', meta_pedidos: 100, icono: 'Crown', recompensa_xp: 1000 },
      { codigo: 'emp_250', titulo: 'Gran Proveedor Textil 🏆', descripcion: '250 despachos completados a nivel regional.', meta_pedidos: 250, icono: 'Award', recompensa_xp: 2000 },
      { codigo: 'emp_500', titulo: 'Líder en Confección 🌟', descripcion: '500 paquetes enviados por Shalom y Motorizado.', meta_pedidos: 500, icono: 'Star', recompensa_xp: 3500 },
      { codigo: 'emp_1000', titulo: 'Imperio ComiKids 💎', descripcion: '1,000 pedidos entregados en todo el Perú.', meta_pedidos: 1000, icono: 'Gem', recompensa_xp: 5000 },
      { codigo: 'emp_2500', titulo: 'Marca Mayorista VIP 🔥', descripcion: '2,500 despachos completados y clientes fieles.', meta_pedidos: 2500, icono: 'Flame', recompensa_xp: 10000 },
      { codigo: 'emp_5000', titulo: 'Titán de Envíos 🦁', descripcion: '5,000 pedidos completados. Gigante del sector.', meta_pedidos: 5000, icono: 'Shield', recompensa_xp: 20000 },
      { codigo: 'emp_10000', titulo: 'Leyenda Absoluta 10K 🏛️', descripcion: '10,000 pedidos. La cúspide de la logística textil.', meta_pedidos: 10000, icono: 'Trophy', recompensa_xp: 50000 },
    ];

    return milestones.map(m => ({
      id: 'com_ach_' + m.codigo,
      ...m,
      unlocked: deliveredOrdersCount >= m.meta_pedidos,
      unlocked_at: deliveredOrdersCount >= m.meta_pedidos ? new Date().toISOString() : undefined,
    }));
  }

  // --- GESTOR DE AGENCIAS PERSONALIZADAS Y MOTORIZADO ---
  getCustomShalomAgencies(empresaId?: string): ShalomAgency[] {
    const key = empresaId && empresaId !== 'empresa-master-comikids'
      ? `${STORAGE_KEYS.CUSTOM_SHALOM_AGENCIES}_${empresaId}`
      : STORAGE_KEYS.CUSTOM_SHALOM_AGENCIES;
    const raw = localStorage.getItem(key);
    if (!raw) return [];
    try {
      return JSON.parse(raw);
    } catch {
      return [];
    }
  }

  saveCustomShalomAgency(agency: ShalomAgency, empresaId?: string): ShalomAgency {
    const list = this.getCustomShalomAgencies(empresaId);
    const key = empresaId && empresaId !== 'empresa-master-comikids'
      ? `${STORAGE_KEYS.CUSTOM_SHALOM_AGENCIES}_${empresaId}`
      : STORAGE_KEYS.CUSTOM_SHALOM_AGENCIES;
    const idx = list.findIndex(a => a.id === agency.id);
    if (idx !== -1) {
      list[idx] = { ...list[idx], ...agency };
    } else {
      list.unshift(agency);
    }
    localStorage.setItem(key, JSON.stringify(list));
    return agency;
  }

  deleteCustomShalomAgency(id: string | number, empresaId?: string): boolean {
    const list = this.getCustomShalomAgencies(empresaId);
    const key = empresaId && empresaId !== 'empresa-master-comikids'
      ? `${STORAGE_KEYS.CUSTOM_SHALOM_AGENCIES}_${empresaId}`
      : STORAGE_KEYS.CUSTOM_SHALOM_AGENCIES;
    const filtered = list.filter(a => a.id !== id);
    localStorage.setItem(key, JSON.stringify(filtered));
    return true;
  }

  getMotorizadoDistricts(empresaId?: string): MotorizadoDistrictConfig[] {
    const key = empresaId && empresaId !== 'empresa-master-comikids'
      ? `${STORAGE_KEYS.MOTORIZADO_CONFIG}_${empresaId}`
      : STORAGE_KEYS.MOTORIZADO_CONFIG;
    const raw = localStorage.getItem(key);
    if (!raw) {
      const defaultDistricts: MotorizadoDistrictConfig[] = [
        { id: 'mot-1', distrito: 'La Victoria', zona: 'lima_centro', tiempo_estimado_horas: 2, tarifa_sugerida: 10, activo: true },
        { id: 'mot-2', distrito: 'Miraflores', zona: 'lima_centro', tiempo_estimado_horas: 3, tarifa_sugerida: 15, activo: true },
        { id: 'mot-3', distrito: 'San Isidro', zona: 'lima_centro', tiempo_estimado_horas: 3, tarifa_sugerida: 15, activo: true },
        { id: 'mot-4', distrito: 'Surco', zona: 'lima_sur', tiempo_estimado_horas: 4, tarifa_sugerida: 18, activo: true },
        { id: 'mot-5', distrito: 'Los Olivos', zona: 'lima_norte', tiempo_estimado_horas: 4, tarifa_sugerida: 18, activo: true },
        { id: 'mot-6', distrito: 'San Juan de Lurigancho', zona: 'lima_este', tiempo_estimado_horas: 4, tarifa_sugerida: 18, activo: true },
        { id: 'mot-7', distrito: 'Callao', zona: 'callao', tiempo_estimado_horas: 5, tarifa_sugerida: 20, activo: true },
      ];
      localStorage.setItem(key, JSON.stringify(defaultDistricts));
      return defaultDistricts;
    }
    try {
      return JSON.parse(raw);
    } catch {
      return [];
    }
  }

  saveMotorizadoDistrict(district: MotorizadoDistrictConfig, empresaId?: string): void {
    const list = this.getMotorizadoDistricts(empresaId);
    const key = empresaId && empresaId !== 'empresa-master-comikids'
      ? `${STORAGE_KEYS.MOTORIZADO_CONFIG}_${empresaId}`
      : STORAGE_KEYS.MOTORIZADO_CONFIG;
    const idx = list.findIndex(d => d.id === district.id);
    if (idx !== -1) {
      list[idx] = district;
    } else {
      list.push(district);
    }
    localStorage.setItem(key, JSON.stringify(list));
  }

  // --- TALLER CONFIG (Multitenant por Empresa) ---
  getTallerConfig(empresaId?: string, empresaAccount?: EmpresaAccount | null): TallerConfig {
    const targetEmpId = empresaId || empresaAccount?.id || 'empresa-master-comikids';
    const key = targetEmpId !== 'empresa-master-comikids'
      ? `${STORAGE_KEYS.TALLER_CONFIG}_${targetEmpId}`
      : STORAGE_KEYS.TALLER_CONFIG;
    const empAcc = empresaAccount || (targetEmpId !== 'empresa-master-comikids' ? this.getEmpresaById(targetEmpId) : null);
    const defaultConfig = getDefaultTallerConfigForEmpresa(empAcc);
    const raw = localStorage.getItem(key);
    if (!raw) return defaultConfig;
    try {
      return { ...defaultConfig, ...JSON.parse(raw) };
    } catch {
      return defaultConfig;
    }
  }

  async fetchTallerConfig(empresaId?: string, empresaAccount?: EmpresaAccount | null): Promise<TallerConfig> {
    const targetEmpId = empresaId || empresaAccount?.id || 'empresa-master-comikids';
    const key = targetEmpId !== 'empresa-master-comikids'
      ? `${STORAGE_KEYS.TALLER_CONFIG}_${targetEmpId}`
      : STORAGE_KEYS.TALLER_CONFIG;
    const empAcc = empresaAccount || (targetEmpId !== 'empresa-master-comikids' ? this.getEmpresaById(targetEmpId) : null);
    const defaultConfig = getDefaultTallerConfigForEmpresa(empAcc);

    if (isSupabaseConfigured && supabase) {
      try {
        let query = supabase.from('taller_config').select('*');
        if (targetEmpId === 'empresa-master-comikids') {
          query = query.or('id.eq.config-main,empresa_id.eq.empresa-master-comikids,empresa_id.is.null');
        } else {
          query = query.or(`id.eq.${targetEmpId},empresa_id.eq.${targetEmpId}`);
        }
        const { data, error } = await query.limit(1).maybeSingle();
        if (data && !error) {
          const merged: TallerConfig = {
            ...defaultConfig,
            ...data,
          };
          this.safeStorageSet(key, JSON.stringify(merged));
          const cloudMethods = (data as any).remitente_default?.__metodos_envio;
          if (!this.applyCloudShippingMethods(cloudMethods, targetEmpId)) {
            this.maybeSeedShippingCloud(cloudMethods, targetEmpId);
          }
          return merged;
        }
      } catch (err) {
        console.warn('Error fetching taller_config from Supabase:', err);
      }
    }
    return this.getTallerConfig(targetEmpId, empAcc);
  }

  async saveTallerConfig(config: Partial<TallerConfig>, empresaId?: string): Promise<TallerConfig> {
    const targetEmpId = empresaId || config.empresa_id || 'empresa-master-comikids';
    const current = this.getTallerConfig(targetEmpId);
    // La clave reservada con las agencias nunca se pierde al editar el remitente
    if (config.remitente_default && current.remitente_default?.__metodos_envio && !config.remitente_default.__metodos_envio) {
      config = { ...config, remitente_default: { ...config.remitente_default, __metodos_envio: current.remitente_default.__metodos_envio } };
    }
    const updated: TallerConfig = {
      ...current,
      ...config,
      empresa_id: targetEmpId,
      id: targetEmpId === 'empresa-master-comikids' ? 'config-main' : targetEmpId
    };
    const key = targetEmpId !== 'empresa-master-comikids'
      ? `${STORAGE_KEYS.TALLER_CONFIG}_${targetEmpId}`
      : STORAGE_KEYS.TALLER_CONFIG;
    this.safeStorageSet(key, JSON.stringify(updated));

    // Sincronizar en cache de empresas
    try {
      const empresas = this.getEmpresas();
      const empIdx = empresas.findIndex(e => e.id === targetEmpId || (targetEmpId === 'empresa-master-comikids' && e.numero_entrada === '061625'));
      if (empIdx !== -1) {
        if (config.logo_url !== undefined) empresas[empIdx].logo_url = config.logo_url;
        if (config.tema_fondo !== undefined) empresas[empIdx].tema_fondo = config.tema_fondo;
        if (config.nombre_taller !== undefined) empresas[empIdx].nombre = config.nombre_taller;
        if (config.celular_taller !== undefined) empresas[empIdx].telefono_contacto = config.celular_taller;
        this.saveEmpresas(empresas);
      }
    } catch (e) {
      console.warn('Error sincronizando cache empresa:', e);
    }

    if (isSupabaseConfigured && supabase) {
      try {
        const validColumns = [
          'id', 'empresa_id', 'nombre_taller', 'ruc_dni', 'celular_taller', 'whatsapp_pedidos',
          'direccion_taller', 'ciudad_origen', 'remitente_email', 'remitente_dni', 'remitente_celular',
          'agencia_shalom_origen', 'anuncio_publico_clientes', 'shalom_email', 'shalom_password',
          'copilot_password', 'copilot_sub_instance', 'copilot_owner_phone', 'hora_corte_envio_hoy',
          'dias_despacho_activos', 'despacho_domingo_habilitado', 'mensaje_corte_personalizado',
          'horarios_por_dia', 'logo_url', 'tema_fondo', 'estilo_rotulo_default', 'remitente_default'
        ];
        const payloadToSupabase: any = {};
        for (const col of validColumns) {
          if ((updated as any)[col] !== undefined) {
            payloadToSupabase[col] = (updated as any)[col];
          }
        }
        payloadToSupabase.id = targetEmpId === 'empresa-master-comikids' ? 'config-main' : targetEmpId;
        payloadToSupabase.empresa_id = targetEmpId;
        // Las agencias viajan junto al remitente: siempre la versión más reciente de este equipo
        payloadToSupabase.remitente_default = { ...(updated.remitente_default || {}), __metodos_envio: this.getShippingMethods(targetEmpId) };

        const { error } = await supabase.from('taller_config').upsert(payloadToSupabase);
        if (error) {
          console.error('[SUPABASE TALLER CONFIG UPSERT ERROR]', error);
        }

        // Si se actualizó el logo o nombre, persistir también en usuarios (avatar_url)
        if (config.logo_url !== undefined || config.nombre_taller !== undefined) {
          const userUpdates: any = {};
          if (config.logo_url !== undefined) userUpdates.avatar_url = config.logo_url;
          if (config.nombre_taller !== undefined) userUpdates.nombre_completo = config.nombre_taller;
          await supabase.from('usuarios').update(userUpdates).eq('id', targetEmpId);
        }
      } catch (e) {
        console.warn('Error en upsert taller_config / usuarios:', e);
      }
    }

    return updated;
  }

}

export const ordersService = new OrdersService();
