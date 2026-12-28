// ============================================================================
// ADAPTADOR DE LA APLICACIÓN
// Expone a la interfaz las funciones que usaba antes (solicitudes, clientes),
// pero respaldadas por la API de Tensado (8006) y la de usuarios (8003).
// ============================================================================

import {
  apiLogin as authLogin,
  apiLogout,
  apiGetAdminClients as apiGetClientesBase,
  apiGetPendingUsers,
  apiActivateUser,
  apiSaveAdminClient,
  apiRegisterUser,
  apiListUsuariosTensado,
  obtenerEmpresaLocal
} from "./apiService";
import {
  tensadoListObras,
  tensadoListSolicitudes,
  tensadoCrearSolicitud,
  tensadoEditarSolicitud,
  tensadoCambiarEstadoSolicitud,
  tensadoGetSolicitud,
  tensadoListObraUsuarios,
  tensadoAsignarUsuario,
  tensadoRetirarUsuario,
  type Obra,
  type Solicitud,
  type EstadoSolicitud
} from "./apiTensado";

export {
  apiLogout,
  apiGetPendingUsers,
  apiActivateUser,
  apiSaveAdminClient,
  apiRegisterUser
};

// ---------------------------------------------------------------------------
// Caché: obras, solicitudes (para saber a qué obra pertenece cada una) y nombres
// ---------------------------------------------------------------------------
const obrasById = new Map<number, Obra>();
const solicitudObra = new Map<number, number>();
const solicitudesPrevias = new Map<number, any>();
const nombresUsuarios = new Map<number, string>();
const empresasUsuarios = new Map<number, string>();

async function listarTodo<T>(fetchPage: (skip: number, limit: number) => Promise<T[]>): Promise<T[]> {
  const LIMIT = 100;
  const out: T[] = [];
  for (let skip = 0; ; skip += LIMIT) {
    const page = await fetchPage(skip, LIMIT);
    out.push(...page);
    if (page.length < LIMIT) break;
  }
  return out;
}

async function obtenerObras(): Promise<Obra[]> {
  const obras = await listarTodo((skip, limit) => tensadoListObras(skip, limit));
  obrasById.clear();
  obras.forEach((o) => obrasById.set(o.obra_id, o));
  return obras;
}

// La interfaz usa ACEPTADO/RECHAZADO; la API usa APROBADA/RECHAZADA
const estadoParaInterfaz = (e: string) => (e === "APROBADA" ? "ACEPTADO" : e === "RECHAZADA" ? "RECHAZADO" : e);
const estadoParaApi = (e: string): EstadoSolicitud =>
  (e === "ACEPTADO" || e === "APROBADO" ? "APROBADA" : e === "RECHAZADO" ? "RECHAZADA" : e) as EstadoSolicitud;

const hhmm = (h: string) => (h || "").substring(0, 5);

// "YYYY-MM-DD HH:MM[:SS]" (formato de la interfaz) -> "YYYY-MM-DDTHH:MM:SS" (formato de la API)
const aIsoConfirmada = (v: string | null | undefined): string | null => {
  const m = (v || "").trim().match(/^(\d{4}-\d{2}-\d{2})[ T](\d{2}:\d{2})(?::(\d{2}))?/);
  return m ? `${m[1]}T${m[2]}:${m[3] ?? "00"}` : null;
};
// "YYYY-MM-DDTHH:MM:SS" (API) -> "YYYY-MM-DD HH:MM" (interfaz)
const desdeIsoConfirmada = (v: string | null): string | null => (v ? `${v.substring(0, 10)} ${v.substring(11, 16)}` : null);
const hhmmss = (h: string) => {
  const v = (h || "08:00").trim();
  return v.length === 5 ? `${v}:00` : v;
};

function toInterfaz(s: Solicitud): any {
  const obra = obrasById.get(s.obra_id);
  // La solicitud puede incluir anclajes, arriostres y pernos: la cantidad es el total enviado
  const total = (s.cantidad_tensados || 0) + (s.cantidad_arrioste || 0) + (s.cantidad_pernos || 0);
  const resumenTipos = `Anclajes ${s.cantidad_tensados || 0} · Arriostres ${s.cantidad_arrioste || 0} · Pernos ${s.cantidad_pernos || 0}`;
  const item = {
    id: s.solicitud_id,
    cliente_id: s.solicitado_por_usuario_id,
    nombre_cliente: nombresUsuarios.get(s.solicitado_por_usuario_id) || `Cliente #${s.solicitado_por_usuario_id}`,
    empresa_cliente: empresasUsuarios.get(s.solicitado_por_usuario_id) || "",
    obra_id: s.obra_id,
    nombre_obra: obra?.nombre_obra || `Obra #${s.obra_id}`,
    fecha_tentativa: s.fecha_solicitada,
    hora_tentativa: hhmm(s.hora_solicitada),
    cantidad_tensados: total,
    resumen_tipos: resumenTipos,
    anclajes: s.cantidad_tensados || 0,
    cantidad_arrioste: s.cantidad_arrioste,
    cantidad_pernos: s.cantidad_pernos,
    nomenclaturas: s.nomenclaturas?.length ? s.nomenclaturas.join(", ") : s.observaciones_solicitante || "",
    tipo_elemento: [["Anclajes",s.cantidad_tensados],["Arriostres",s.cantidad_arrioste],["Pernos",s.cantidad_pernos]].filter(([,n]) => Number(n)>0).map(([tipo,n]) => tipo+" × "+n).join(" · "),
    tipo_programacion: "Día Único",
    estado: estadoParaInterfaz(s.estado),
    fecha_hora_definitiva: desdeIsoConfirmada(s.fecha_hora_confirmada),
    notas_admin: s.observaciones_administrador,
    motivo_rechazo: s.motivo_rechazo,
    created_at: s.created_at,
    updated_at: s.updated_at
  };
  solicitudObra.set(s.solicitud_id, s.obra_id);
  solicitudesPrevias.set(s.solicitud_id, item);
  return item;
}

// Carga las solicitudes de todas las obras accesibles
async function cargarSolicitudes(): Promise<any[]> {
  const obras = await obtenerObras();
  try {
    const usuarios = await apiListUsuariosTensado();
    usuarios.forEach((u) => {
      nombresUsuarios.set(u.usuario_id, u.nombre);
      const emp = String(u.empresa || "").trim() || obtenerEmpresaLocal(u.email, u.usuario_id);
      if (emp) empresasUsuarios.set(u.usuario_id, emp);
    });
  } catch (_) {
    // Un cliente puede no tener acceso al listado de usuarios
  }
  const listas = await Promise.all(
    obras.map((o) => listarTodo((skip, limit) => tensadoListSolicitudes(o.obra_id, skip, limit)))
  );
  return listas.flat().map(toInterfaz).sort((a, b) => Number(b.id) - Number(a.id));
}

// ---------------------------------------------------------------------------
// Login: además de la sesión, carga las obras del usuario para el formulario
// ---------------------------------------------------------------------------
export async function apiLogin(identificador: string, password: string) {
  const data = await authLogin(identificador, password);
  try {
    const obras = await obtenerObras();
    data.usuario.obras_asignadas = obras.map((o) => o.nombre_obra);
  } catch (_) {
    data.usuario.obras_asignadas = [];
  }
  return data;
}

// ---------------------------------------------------------------------------
// Solicitudes
// ---------------------------------------------------------------------------
export async function apiGetAdminSolicitudesAll() {
  return cargarSolicitudes();
}

export async function apiGetClientSolicitudes(clienteId: number) {
  const todas = await cargarSolicitudes();
  return todas.filter((s) => Number(s.cliente_id) === Number(clienteId));
}

// "ANC-1, ARR-1" -> ["ANC-1", "ARR-1"]
// "ANC-0.12" y "ANC-1,5" (coma decimal) se conservan completos: la coma solo separa
// cuando no va seguida de un dígito.
const listaCodigos = (texto: string | string[] | null | undefined): string[] => {
  if (Array.isArray(texto)) {
    return texto.map((c) => String(c).trim()).filter((c) => c.length > 0);
  }
  return (texto || "")
    .split(/\n|,(?!\d)/)
    .map((c) => c.trim())
    .filter((c) => c.length > 0);
};

// Crea una solicitud simple en la obra indicada por nombre
export async function apiCreateSolicitud(data: any) {
  if (data.tipo_programacion === "Semana Completa") {
    throw new Error("La programación semanal no está disponible con la API de Tensado.");
  }
  const nombre = (data.nombre_obra || "").trim();
  let obra = [...obrasById.values()].find((o) => o.nombre_obra === nombre);
  if (!obra) {
    await obtenerObras();
    obra = [...obrasById.values()].find((o) => o.nombre_obra === nombre);
  }
  if (!obra) throw new Error(`La obra "${nombre}" no está disponible para tu usuario.`);

  const cant = Number(data.cantidad_tensados) || 0;
  const tipo = String(data.tipo_elemento || "").toLowerCase();
  const esArrioste = tipo.includes("arr");
  const esPerno = tipo.includes("perno");

  // Puntos por tipo: una solicitud puede incluir anclajes, arriostres y pernos
  const porTipo = data.puntos_anclaje !== undefined;
  const anclajes = porTipo ? Number(data.puntos_anclaje) || 0 : esArrioste || esPerno ? 0 : cant;
  const arriostres = porTipo ? Number(data.puntos_arrioste) || 0 : esArrioste ? cant : 0;
  const pernos = porTipo ? Number(data.puntos_perno) || 0 : esPerno ? cant : 0;
  if (anclajes + arriostres + pernos <= 0) {
    throw new Error("Indica la cantidad de puntos de al menos un tipo de elemento.");
  }

  const creada = await tensadoCrearSolicitud(obra.obra_id, {
    fecha_solicitada: data.fecha_tentativa,
    hora_solicitada: hhmmss(data.hora_tentativa),
    cantidad_tensados: anclajes,
    cantidad_arrioste: arriostres,
    cantidad_pernos: pernos,
    nomenclaturas: listaCodigos(data.nomenclaturas),
    observaciones_solicitante: null
  });
  return toInterfaz(creada);
}

// Cambia el estado (PENDIENTE → APROBADA|RECHAZADA|CANCELADA; APROBADA → EJECUTADA|CANCELADA)
// Al aprobar se envía la fecha y hora confirmadas; si el admin no indicó una, se usa la solicitada.
export async function apiResponderSolicitud(
  id: number,
  params: { estado: string; fecha_hora_definitiva?: string | null; notas_admin?: string | null; nomenclaturas?: string | null }
) {
  const obraId = solicitudObra.get(id) ?? (await localizarObra(id));
  const estado = estadoParaApi(params.estado);
  let actualizada: Solicitud;

  if (estado === "APROBADA") {
    let confirmada = aIsoConfirmada(params.fecha_hora_definitiva);
    if (!confirmada) {
      const actual = await tensadoGetSolicitud(obraId, id);
      confirmada = `${actual.fecha_solicitada}T${hhmmss(actual.hora_solicitada)}`;
    }
    actualizada = await tensadoCambiarEstadoSolicitud(obraId, id, {
      estado: "APROBADA",
      fecha_hora_confirmada: confirmada,
      observaciones_administrador: params.notas_admin || null
    });
  } else if (estado === "RECHAZADA") {
    actualizada = await tensadoCambiarEstadoSolicitud(obraId, id, {
      estado: "RECHAZADA",
      motivo_rechazo: params.notas_admin?.trim() || "Sin motivo indicado",
      observaciones_administrador: params.notas_admin || null
    });
  } else {
    actualizada = await tensadoCambiarEstadoSolicitud(obraId, id, {
      estado: estado as "CANCELADA" | "EJECUTADA",
      observaciones_administrador: params.notas_admin || null
    });
  }
  return toInterfaz(actualizada);
}

// Corrige una aprobación equivocada: vuelve la solicitud a PENDIENTE para nueva revisión.
// Requiere que la API de Tensado permita la transición APROBADA → PENDIENTE.
export async function apiRevertirAprobacion(id: number, notas?: string | null) {
  const obraId = solicitudObra.get(id) ?? (await localizarObra(id));
  const actualizada = await tensadoCambiarEstadoSolicitud(obraId, id, {
    estado: "PENDIENTE",
    observaciones_administrador: notas || null
  });
  return toInterfaz(actualizada);
}

// Guarda cambios de una solicitud:
// - Fecha, hora, cantidades y códigos: solo si la solicitud está PENDIENTE.
// - Estado: por el endpoint de estado (dictamen).
export async function apiUpdateSolicitud(id: number, data: any) {
  const previa = solicitudesPrevias.get(id);
  if (previa && data.nombre_obra && data.nombre_obra.trim() !== previa.nombre_obra) {
    throw new Error("No se puede cambiar la obra de una solicitud.");
  }

  const anclajes = data.puntos_anclaje ?? previa?.anclajes ?? 0;
  const arriostres = data.puntos_arrioste ?? previa?.cantidad_arrioste ?? 0;
  const pernos = data.puntos_perno ?? previa?.cantidad_pernos ?? 0;
  // Las planillas (Semana Completa) envían JSON en nomenclaturas: no son códigos, se conservan los actuales
  const nomStr = typeof data.nomenclaturas === "string" ? data.nomenclaturas : undefined;
  const esPlanilla = nomStr !== undefined && /^\s*[\[{]/.test(nomStr);
  const codigos = listaCodigos(nomStr !== undefined && !esPlanilla ? nomStr : previa?.nomenclaturas);
  const fecha = data.fecha_tentativa ?? previa?.fecha_tentativa;
  const hora = data.hora_tentativa ?? previa?.hora_tentativa;

  const cambioEdicion =
    !previa ||
    fecha !== previa.fecha_tentativa ||
    hhmm(hora) !== previa.hora_tentativa ||
    anclajes !== previa.anclajes ||
    arriostres !== previa.cantidad_arrioste ||
    pernos !== previa.cantidad_pernos ||
    codigos.join(",") !== listaCodigos(previa.nomenclaturas).join(",");

  let resultado: any = previa ?? null;
  if (cambioEdicion) {
    if (!previa || previa.estado !== "PENDIENTE") {
      throw new Error("Solo se puede editar una solicitud PENDIENTE. Si ya fue aprobada, primero revierte la aprobación.");
    }
    const obraId = solicitudObra.get(id) ?? (await localizarObra(id));
    const editada = await tensadoEditarSolicitud(obraId, id, {
      fecha_solicitada: fecha,
      hora_solicitada: hhmmss(hora),
      cantidad_tensados: anclajes,
      cantidad_arrioste: arriostres,
      cantidad_pernos: pernos,
      nomenclaturas: codigos
    });
    resultado = toInterfaz(editada);
  }

  if (data.estado && previa && estadoParaInterfaz(estadoParaApi(data.estado)) !== previa.estado) {
    resultado = await apiResponderSolicitud(id, {
      estado: data.estado,
      fecha_hora_definitiva: data.fecha_hora_definitiva,
      notas_admin: data.notas_admin
    });
  }
  return resultado;
}

async function localizarObra(solicitudId: number): Promise<number> {
  const obras = await obtenerObras();
  for (const obra of obras) {
    try {
      const s = await tensadoGetSolicitud(obra.obra_id, solicitudId);
      solicitudObra.set(solicitudId, s.obra_id);
      return s.obra_id;
    } catch (_) {}
  }
  throw new Error(`No se encontró la solicitud #${solicitudId} en tus obras.`);
}

// ---------------------------------------------------------------------------
// Funciones sin equivalente en la API actual (la interfaz las tiene ocultas)
// ---------------------------------------------------------------------------
const noDisponible = async (..._args: any[]): Promise<never> => {
  throw new Error("Esta función no está disponible con la API actual.");
};
export const apiGetDbState = noDisponible;
export const apiGetDbDiagnostics = noDisponible;
export const apiGetClientNotificaciones = async (_clienteId: number) => [] as any[];
export const apiMarkNotificationAsRead = noDisponible;

// ---------------------------------------------------------------------------
// Obras de un cliente (asignaciones en Tensado)
// ---------------------------------------------------------------------------
// Todas las obras creadas en Tensado (para elegirlas al dar de alta un cliente)
export async function apiGetObrasDisponibles(): Promise<Obra[]> {
  return obtenerObras();
}

// IDs de las obras a las que el cliente tiene acceso activo
export async function apiGetObrasDeCliente(usuarioId: number): Promise<number[]> {
  const obras = await obtenerObras();
  const listas = await Promise.all(
    obras.map(async (o) => {
      const asign = await tensadoListObraUsuarios(o.obra_id);
      return asign.some((a) => a.activo && a.usuario_id === usuarioId) ? [o.obra_id] : [];
    })
  );
  return listas.flat();
}

// Deja al cliente asignado exactamente a las obras indicadas (asigna las nuevas y retira las quitadas)
export async function apiSyncObrasCliente(usuarioId: number, obraIds: number[]) {
  const obras = await obtenerObras();
  const deseadas = new Set(obraIds);
  for (const o of obras) {
    const asign = (await tensadoListObraUsuarios(o.obra_id)).filter((a) => a.activo && a.usuario_id === usuarioId);
    const debe = deseadas.has(o.obra_id);
    if (debe && asign.length === 0) {
      await tensadoAsignarUsuario(o.obra_id, usuarioId);
    } else if (!debe) {
      for (const a of asign) await tensadoRetirarUsuario(o.obra_id, a.obra_usuario_id);
    }
  }
}

// Listado de clientes con los nombres de las obras a las que tienen acceso (una sola pasada por las obras)
export async function apiGetAdminClients() {
  const clientes = await apiGetClientesBase();
  const obras = await obtenerObras();
  const asignaciones = await Promise.all(
    obras.map(async (o) => ({ obra: o, asign: await tensadoListObraUsuarios(o.obra_id) }))
  );
  const porUsuario = new Map<number, string[]>();
  for (const { obra, asign } of asignaciones) {
    for (const a of asign) {
      if (!a.activo) continue;
      const lista = porUsuario.get(a.usuario_id) ?? [];
      lista.push(obra.nombre_obra);
      porUsuario.set(a.usuario_id, lista);
    }
  }
  return clientes.map((c) => ({ ...c, obras_asignadas: porUsuario.get(c.id) ?? [] }));
}
