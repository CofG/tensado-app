import { apiFetch, bridge } from "./bridge";
// ============================================================================
// CLIENTE DE LA API DE TENSADO (obras, solicitudes, auditoría)
// Base: VITE_TENSADO_API_URL. Usa el token de Gestión de Usuarios.
// Todas las rutas (excepto / y /docs) requieren acceso al sistema TENSADO.
// ============================================================================

import { getAuthToken } from "./apiService";

const TENSADO_URL = (process.env.EXPO_PUBLIC_TENSADO_API_URL || "").replace(/\/+$/, "").replace(/\/api$/i, "");

// ---------------------------------------------------------------------------
// Tipos (según el OpenAPI de la API de Tensado)
// ---------------------------------------------------------------------------
export type EstadoObra = "ACTIVA" | "INACTIVA" | "FINALIZADA";
export type EstadoSolicitud = "PENDIENTE" | "APROBADA" | "RECHAZADA" | "CANCELADA" | "EJECUTADA";

export interface Obra {
  obra_id: number;
  oportunidad_id: number;
  codigo_seguimiento: string;
  nombre_obra: string;
  fecha_inicio_proyecto: string | null;
  estado: EstadoObra | string;
  created_by_usuario_id: number;
  created_at: string;
  updated_at: string;
}

export interface ObraUsuario {
  obra_usuario_id: number;
  obra_id: number;
  usuario_id: number;
  asignado_por_usuario_id: number;
  activo: boolean;
  empresa?: string | null;
  assigned_at: string;
  unassigned_at: string | null;
  created_at: string;
  updated_at: string;
}

export interface Solicitud {
  solicitud_id: number;
  obra_id: number;
  solicitado_por_usuario_id: number;
  fecha_solicitada: string;
  hora_solicitada: string;
  cantidad_tensados: number;
  cantidad_arrioste: number;
  cantidad_pernos: number;
  estado: EstadoSolicitud | string;
  observaciones_solicitante: string | null;
  observaciones_administrador: string | null;
  revisado_por_usuario_id: number | null;
  revisado_at: string | null;
  motivo_rechazo: string | null;
  fecha_hora_confirmada: string | null;
  nomenclaturas: string[] | null;
  empresa?: string | null;
  empresa_cliente?: string | null;
  tipo_elemento?: string | null;
  tipos_elemento?: string[] | null;
  resumen_elementos?:
    | string
    | Record<string, number>
    | Array<{
        tipo?: string;
        tipo_elemento?: string;
        nombre?: string;
        label?: string;
        cantidad?: number;
        total?: number;
        puntos?: number;
      }>
    | null;
  created_at: string;
  updated_at: string;
}

export interface LogAuditoria {
  log_id: number;
  entidad: string;
  entidad_id: number;
  obra_id: number | null;
  solicitud_id: number | null;
  usuario_id: number;
  accion: string;
  estado_anterior: string | null;
  estado_nuevo: string | null;
  detalle: string | null;
  datos_adicionales: unknown;
  created_at: string;
}

export interface PerfilUsuario {
  usuario_id: number;
  username: string;
  nombre: string;
  email: string;
  empresa?: string | null;
  activo: boolean;
}

export interface ClienteEmpresa {
  usuario_id: number;
  empresa: string | null;
}

export interface NotificacionesLeidasResponse {
  claves: string[];
}

export type MarcarNotificacionesLeidasInput =
  | { claves: string[] }
  | { clave_notificacion: string };

export interface CrearSolicitudInput {
  fecha_solicitada: string; // YYYY-MM-DD
  hora_solicitada: string; // HH:MM:SS
  cantidad_tensados?: number;
  cantidad_arrioste?: number;
  cantidad_pernos?: number;
  observaciones_solicitante?: string | null;
  nomenclaturas?: string[] | null;
}

export interface EditarSolicitudInput {
  fecha_solicitada?: string;
  hora_solicitada?: string;
  cantidad_tensados?: number;
  cantidad_arrioste?: number;
  cantidad_pernos?: number;
  nomenclaturas?: string[];
  observaciones_solicitante?: string | null;
}

export type CambiarEstadoSolicitudInput =
  | { estado: "APROBADA"; fecha_hora_confirmada: string; observaciones_administrador?: string | null }
  | { estado: "CANCELADA" | "EJECUTADA"; observaciones_administrador?: string | null }
  | { estado: "PENDIENTE"; observaciones_administrador?: string | null }
  | { estado: "RECHAZADA"; motivo_rechazo: string; observaciones_administrador?: string | null };

// ---------------------------------------------------------------------------
// Petición base
// ---------------------------------------------------------------------------
function extractErrorMessage(data: any, status: number): string {
  if (data && typeof data === "object") {
    const d = data.detail;
    if (typeof d === "string") return d;
    if (Array.isArray(d)) return d.map((x: any) => x?.msg || JSON.stringify(x)).join("; ");
    if (data.error || data.message) return data.error || data.message;
  }
  return `Error HTTP ${status}`;
}

async function tensadoRequest<T>(
  method: "GET" | "POST" | "PUT" | "PATCH" | "DELETE",
  path: string,
  body?: unknown
): Promise<T> {
  const headers: Record<string, string> = { Accept: "application/json" };
  if (body !== undefined) headers["Content-Type"] = "application/json";
  const token = getAuthToken();
  if (token) headers["Authorization"] = `Bearer ${token}`;

  let res: Response;
  try {
    res = await apiFetch(`${TENSADO_URL}${path}`, {
      method,
      headers,
      body: body !== undefined ? JSON.stringify(body) : undefined
    });
  } catch (err: any) {
    throw new Error(`No se pudo conectar con la API de Tensado (${TENSADO_URL || "sin VITE_TENSADO_API_URL"}).`);
  }

  const text = await res.text();
  let data: any = null;
  if (text) {
    try {
      data = JSON.parse(text);
    } catch (_) {
      data = text;
    }
  }
  if (!res.ok) throw new Error(extractErrorMessage(data, res.status));
  return data as T;
}

const q = (params: Record<string, string | number | undefined>) => {
  const s = Object.entries(params)
    .filter(([, v]) => v !== undefined)
    .map(([k, v]) => `${encodeURIComponent(k)}=${encodeURIComponent(String(v))}`)
    .join("&");
  return s ? `?${s}` : "";
};

// ---------------------------------------------------------------------------
// Endpoints
// ---------------------------------------------------------------------------

// Valida sesión y acceso a Tensado


// Obras a las que el usuario tiene acceso
export const tensadoListObras = (skip = 0, limit = 100) =>
  tensadoRequest<Obra[]>("GET", `/api/obras${q({ skip, limit })}`);

// Crea obra desde una oportunidad CRM (código, nombre y fecha se toman del CRM)
export const tensadoCrearObra = (oportunidad_id: number) =>
  tensadoRequest<Obra>("POST", "/api/obras", { oportunidad_id });

export const tensadoGetObra = (obraId: number) =>
  tensadoRequest<Obra>("GET", `/api/obras/${obraId}`);

export const tensadoActualizarEstadoObra = (obraId: number, estado: EstadoObra) =>
  tensadoRequest<Obra>("PATCH", `/api/obras/${obraId}`, { estado });

export const tensadoListObraUsuarios = (obraId: number) =>
  tensadoRequest<ObraUsuario[]>("GET", `/api/obras/${obraId}/usuarios`);

export const tensadoAsignarUsuario = (obraId: number, usuario_id: number) =>
  tensadoRequest<ObraUsuario>("POST", `/api/obras/${obraId}/usuarios`, { usuario_id });

export const tensadoRetirarUsuario = (obraId: number, obraUsuarioId: number) =>
  tensadoRequest<unknown>("DELETE", `/api/obras/${obraId}/usuarios/${obraUsuarioId}`);

export const tensadoListSolicitudes = (obraId: number, skip = 0, limit = 100) =>
  tensadoRequest<Solicitud[]>("GET", `/api/obras/${obraId}/solicitudes${q({ skip, limit })}`);

export const tensadoCrearSolicitud = (obraId: number, data: CrearSolicitudInput) =>
  tensadoRequest<Solicitud>("POST", `/api/obras/${obraId}/solicitudes`, data);

export const tensadoGetSolicitud = (obraId: number, solicitudId: number) =>
  tensadoRequest<Solicitud>("GET", `/api/obras/${obraId}/solicitudes/${solicitudId}`);

// Transiciones válidas: PENDIENTE → APROBADA|RECHAZADA|CANCELADA; APROBADA → EJECUTADA|CANCELADA
export const tensadoCambiarEstadoSolicitud = (
  obraId: number,
  solicitudId: number,
  data: CambiarEstadoSolicitudInput
) => tensadoRequest<Solicitud>("PATCH", `/api/obras/${obraId}/solicitudes/${solicitudId}/estado`, data);



// Edita una solicitud PENDIENTE (fecha, hora, cantidades y códigos)
export const tensadoEditarSolicitud = (obraId: number, solicitudId: number, data: EditarSolicitudInput) =>
  tensadoRequest<Solicitud>("PATCH", `/api/obras/${obraId}/solicitudes/${solicitudId}`, data);

// Perfil autenticado en Tensado (incluye empresa sincronizada con la Web)
export const tensadoGetYo = () =>
  tensadoRequest<PerfilUsuario>("GET", "/api/autenticacion/yo");

// Empresas de clientes en Gestión de Clientes
export const tensadoListEmpresasClientes = () =>
  tensadoRequest<ClienteEmpresa[] | Record<string, string | null> | { empresas?: unknown; items?: unknown; clientes?: unknown }>(
    "GET",
    "/api/clientes/empresas"
  );

export const tensadoGuardarEmpresaCliente = (usuarioId: number, empresa: string) =>
  tensadoRequest<ClienteEmpresa>("PUT", `/api/clientes/${usuarioId}/empresa`, { empresa });

// Notificaciones leídas sincronizadas con la Web
export const tensadoGetNotificacionesLeidas = () =>
  tensadoRequest<NotificacionesLeidasResponse | string[]>("GET", "/api/notificaciones/leidas");

export const tensadoMarcarNotificacionesLeidas = (data: MarcarNotificacionesLeidasInput) =>
  tensadoRequest<NotificacionesLeidasResponse | unknown>("POST", "/api/notificaciones/leidas", data);
