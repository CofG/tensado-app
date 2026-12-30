// ============================================================================
// ADAPTADOR DE LA APLICACIÓN
// Expone a la interfaz las funciones que usaba antes (solicitudes, clientes),
// pero respaldadas por la API de Tensado (8006) y la de usuarios (8003).
// ============================================================================

import {
  apiLogin as authLogin,
  apiLogout,
  apiGetAdminClients as apiGetClientesBase,
  apiGetPendingUsers as apiGetPendingUsersBase,
  apiActivateUser,
  apiSaveAdminClient as apiSaveAdminClientBase,
  apiRegisterUser as apiRegisterUserBase,
  apiListUsuariosTensado,
  obtenerEmpresaLocal,
  guardarEmpresaLocal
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
  tensadoGetYo,
  tensadoListEmpresasClientes,
  tensadoGuardarEmpresaCliente,
  tensadoGetNotificacionesLeidas,
  tensadoMarcarNotificacionesLeidas,
  type Obra,
  type Solicitud,
  type EstadoSolicitud
} from "./apiTensado";
import {
  cargarRegistro,
  aplicarClavesLeidasServidor,
  marcarNovedadesVistas,
  marcarNotificacionLeida,
  type Novedad
} from "./novedades";

export {
  apiLogout,
  apiActivateUser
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

// ---------------------------------------------------------------------------
// Empresas de clientes (sincronizadas con Sistema_Tensado, respaldo local)
// ---------------------------------------------------------------------------
function extraerMapaEmpresas(data: unknown): Map<number, string> {
  const mapa = new Map<number, string>();
  const registrar = (idRaw: unknown, empRaw: unknown) => {
    const id = Number(idRaw);
    const emp = typeof empRaw === "string" ? empRaw.trim() : "";
    if (Number.isFinite(id) && id > 0 && emp) {
      mapa.set(id, emp);
    }
  };
  const leerLista = (lista: unknown[]) => {
    for (const item of lista) {
      if (!item || typeof item !== "object") continue;
      const obj = item as Record<string, unknown>;
      registrar(obj.usuario_id ?? obj.id, obj.empresa);
    }
  };
  const leerDiccionario = (dict: Record<string, unknown>) => {
    for (const [k, v] of Object.entries(dict)) {
      if (typeof v === "string") registrar(k, v);
      else if (v && typeof v === "object") {
        const obj = v as Record<string, unknown>;
        registrar(obj.usuario_id ?? obj.id ?? k, obj.empresa);
      }
    }
  };

  if (Array.isArray(data)) {
    leerLista(data);
    return mapa;
  }
  if (data && typeof data === "object") {
    const obj = data as Record<string, unknown>;
    for (const key of ["empresas", "items", "clientes"]) {
      const val = obj[key];
      if (Array.isArray(val)) {
        leerLista(val);
        return mapa;
      }
      if (val && typeof val === "object") {
        leerDiccionario(val as Record<string, unknown>);
        return mapa;
      }
    }
    leerDiccionario(obj);
  }
  return mapa;
}

async function cargarEmpresasClientesBackend(): Promise<Map<number, string>> {
  try {
    const resp = await tensadoListEmpresasClientes();
    const mapa = extraerMapaEmpresas(resp);
    mapa.forEach((emp, id) => {
      empresasUsuarios.set(id, emp);
      guardarEmpresaLocal(undefined, emp, id);
    });
    return mapa;
  } catch (_) {
    return new Map<number, string>();
  }
}

// ---------------------------------------------------------------------------
// Tipos de elemento y resumen (prioridad backend, prefijos solo como fallback)
// ---------------------------------------------------------------------------
function formatearResumenElementosBackend(resumen: Solicitud["resumen_elementos"]): string {
  if (!resumen) return "";
  if (typeof resumen === "string") return resumen.trim();
  if (Array.isArray(resumen)) {
    return resumen
      .map((item: unknown) => {
        if (typeof item === "string") return item.trim();
        if (!item || typeof item !== "object") return "";
        const obj = item as {
          tipo?: string;
          tipo_elemento?: string;
          nombre?: string;
          label?: string;
          cantidad?: number;
          total?: number;
          puntos?: number;
        };
        const label = String(obj.tipo || obj.tipo_elemento || obj.nombre || obj.label || "").trim();
        const cant = Number(obj.cantidad ?? obj.total ?? obj.puntos ?? 0);
        if (label && cant > 0) return `${label} × ${cant}`;
        return label;
      })
      .filter(Boolean)
      .join(" · ");
  }
  if (typeof resumen === "object") {
    return Object.entries(resumen)
      .filter(([, n]) => Number(n) > 0)
      .map(([k, n]) => `${k} × ${Number(n)}`)
      .join(" · ");
  }
  return "";
}

function deducirElementosPorPrefijos(nomenclaturas: string[] | null | undefined): {
  tipos: string[];
  resumen: string;
} {
  if (!Array.isArray(nomenclaturas) || nomenclaturas.length === 0) {
    return { tipos: [], resumen: "" };
  }
  let anclajes = 0;
  let arriostres = 0;
  let pernos = 0;
  for (const raw of nomenclaturas) {
    const upper = String(raw || "").trim().toUpperCase();
    if (upper.startsWith("ARR-") || upper.startsWith("ARR")) arriostres++;
    else if (upper.startsWith("PER-") || upper.startsWith("PER")) pernos++;
    else if (upper.startsWith("ANC-") || upper.startsWith("ANC")) anclajes++;
  }
  const pares: [string, number][] = [
    ["Anclajes", anclajes],
    ["Arriostres", arriostres],
    ["Pernos", pernos]
  ];
  const activos = pares.filter(([, n]) => n > 0);
  return {
    tipos: activos.map(([t]) => t),
    resumen: activos.map(([t, n]) => `${t} × ${n}`).join(" · ")
  };
}

function resolverElementosSolicitud(s: Solicitud): {
  tipo_elemento: string;
  tipos_elemento: string[];
  resumen_elementos: string;
} {
  const tipoBackend = typeof s.tipo_elemento === "string" ? s.tipo_elemento.trim() : "";
  const tiposBackend = Array.isArray(s.tipos_elemento)
    ? s.tipos_elemento.map((t) => String(t || "").trim()).filter(Boolean)
    : [];
  const resumenBackend = formatearResumenElementosBackend(s.resumen_elementos);

  if (tipoBackend || tiposBackend.length > 0 || resumenBackend) {
    return {
      tipo_elemento: resumenBackend || tipoBackend || tiposBackend.join(" · "),
      tipos_elemento: tiposBackend.length > 0 ? tiposBackend : tipoBackend ? [tipoBackend] : [],
      resumen_elementos: resumenBackend || tipoBackend || tiposBackend.join(" · ")
    };
  }

  const paresCantidad: [string, number][] = [
    ["Anclajes", Number(s.cantidad_tensados) || 0],
    ["Arriostres", Number(s.cantidad_arrioste) || 0],
    ["Pernos", Number(s.cantidad_pernos) || 0]
  ];
  const activosCantidad = paresCantidad.filter(([, n]) => n > 0);
  const soloTensadosLegacy =
    (Number(s.cantidad_tensados) || 0) > 0 &&
    (Number(s.cantidad_arrioste) || 0) === 0 &&
    (Number(s.cantidad_pernos) || 0) === 0;

  if (soloTensadosLegacy && Array.isArray(s.nomenclaturas) && s.nomenclaturas.length > 0) {
    const porPrefijo = deducirElementosPorPrefijos(s.nomenclaturas);
    const tieneOtroTipo = porPrefijo.tipos.some((t) => t !== "Anclajes");
    if (tieneOtroTipo) {
      return {
        tipo_elemento: porPrefijo.resumen,
        tipos_elemento: porPrefijo.tipos,
        resumen_elementos: porPrefijo.resumen
      };
    }
  }

  if (activosCantidad.length > 0) {
    const resumen = activosCantidad.map(([t, n]) => `${t} × ${n}`).join(" · ");
    return {
      tipo_elemento: resumen,
      tipos_elemento: activosCantidad.map(([t]) => t),
      resumen_elementos: resumen
    };
  }

  const fallback = deducirElementosPorPrefijos(s.nomenclaturas);
  return {
    tipo_elemento: fallback.resumen,
    tipos_elemento: fallback.tipos,
    resumen_elementos: fallback.resumen
  };
}

function toInterfaz(s: Solicitud): any {
  const obra = obrasById.get(s.obra_id);
  const empresaSolicitud = String(s.empresa ?? s.empresa_cliente ?? "").trim();
  if (empresaSolicitud) {
    empresasUsuarios.set(s.solicitado_por_usuario_id, empresaSolicitud);
    guardarEmpresaLocal(undefined, empresaSolicitud, s.solicitado_por_usuario_id);
  }
  const empresaCliente =
    empresaSolicitud ||
    empresasUsuarios.get(s.solicitado_por_usuario_id) ||
    obtenerEmpresaLocal(undefined, s.solicitado_por_usuario_id) ||
    "";

  // La solicitud puede incluir anclajes, arriostres y pernos: la cantidad es el total enviado
  const total = (s.cantidad_tensados || 0) + (s.cantidad_arrioste || 0) + (s.cantidad_pernos || 0);
  const elementos = resolverElementosSolicitud(s);
  const resumenTipos =
    elementos.resumen_elementos ||
    `Anclajes ${s.cantidad_tensados || 0} · Arriostres ${s.cantidad_arrioste || 0} · Pernos ${s.cantidad_pernos || 0}`;

  const item = {
    id: s.solicitud_id,
    cliente_id: s.solicitado_por_usuario_id,
    nombre_cliente: nombresUsuarios.get(s.solicitado_por_usuario_id) || `Cliente #${s.solicitado_por_usuario_id}`,
    empresa_cliente: empresaCliente,
    obra_id: s.obra_id,
    nombre_obra: obra?.nombre_obra || `Obra #${s.obra_id}`,
    fecha_tentativa: s.fecha_solicitada,
    hora_tentativa: hhmm(s.hora_solicitada),
    cantidad_tensados: total,
    resumen_tipos: resumenTipos,
    resumen_elementos: elementos.resumen_elementos,
    tipos_elemento: elementos.tipos_elemento,
    anclajes: s.cantidad_tensados || 0,
    cantidad_arrioste: s.cantidad_arrioste,
    cantidad_pernos: s.cantidad_pernos,
    nomenclaturas: s.nomenclaturas?.length ? s.nomenclaturas.join(", ") : s.observaciones_solicitante || "",
    tipo_elemento: elementos.tipo_elemento,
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
  await Promise.all([
    (async () => {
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
    })(),
    cargarEmpresasClientesBackend()
  ]);
  const listas = await Promise.all(
    obras.map((o) => listarTodo((skip, limit) => tensadoListSolicitudes(o.obra_id, skip, limit)))
  );
  return listas.flat().map(toInterfaz).sort((a, b) => Number(b.id) - Number(a.id));
}

// ---------------------------------------------------------------------------
// Notificaciones leídas sincronizadas con Sistema_Tensado (respaldo local)
// ---------------------------------------------------------------------------
export async function apiSincronizarNotificacionesLeidas(usuarioId: number): Promise<void> {
  await cargarRegistro(usuarioId);
  try {
    const resp = await tensadoGetNotificacionesLeidas();
    const claves = Array.isArray(resp)
      ? resp
      : resp && Array.isArray(resp.claves)
      ? resp.claves
      : [];
    aplicarClavesLeidasServidor(
      usuarioId,
      claves.filter((c): c is string => typeof c === "string" && c.trim().length > 0)
    );
  } catch (e) {
    console.warn("No se pudieron sincronizar notificaciones leídas desde el servidor:", e);
  }
}

export async function apiMarcarNovedadesLeidas(novedades: Novedad[]): Promise<void> {
  const claves = marcarNovedadesVistas(novedades);
  if (claves.length === 0) return;
  try {
    await tensadoMarcarNotificacionesLeidas({ claves });
  } catch (e) {
    console.warn("No se pudieron guardar notificaciones leídas en el servidor:", e);
  }
}

export async function apiMarcarNotificacionLeida(solicitud: { id: number; estado: string }): Promise<void> {
  const clave = marcarNotificacionLeida(solicitud);
  if (!clave) return;
  try {
    await tensadoMarcarNotificacionesLeidas({ clave_notificacion: clave });
  } catch (e) {
    console.warn("No se pudo guardar notificación leída en el servidor:", e);
  }
}

// ---------------------------------------------------------------------------
// Login: además de la sesión, carga obras, perfil (empresa) y notificaciones leídas
// ---------------------------------------------------------------------------
export async function apiLogin(identificador: string, password: string) {
  const data = await authLogin(identificador, password);
  const esCliente = data.usuario.rol === "CLIENTE";

  const [obrasRes, yoRes] = await Promise.allSettled([
    obtenerObras(),
    tensadoGetYo(),
    esCliente ? apiSincronizarNotificacionesLeidas(data.usuario.id) : Promise.resolve()
  ]);

  if (obrasRes.status === "fulfilled") {
    data.usuario.obras_asignadas = obrasRes.value.map((o) => o.nombre_obra);
  } else {
    data.usuario.obras_asignadas = [];
  }

  if (yoRes.status === "fulfilled") {
    const empresaYo = String(yoRes.value?.empresa || "").trim();
    if (empresaYo) {
      data.usuario.empresa = empresaYo;
      empresasUsuarios.set(data.usuario.id, empresaYo);
      guardarEmpresaLocal(data.usuario.correo, empresaYo, data.usuario.id);
    }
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
      for (const a of asign) {
        const emp = String(a.empresa || "").trim();
        if (emp) {
          empresasUsuarios.set(a.usuario_id, emp);
          guardarEmpresaLocal(undefined, emp, a.usuario_id);
        }
      }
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

export async function apiGetPendingUsers() {
  const [pendientes, empresasBackend] = await Promise.all([
    apiGetPendingUsersBase(),
    cargarEmpresasClientesBackend()
  ]);
  return pendientes.map((u) => {
    const empBackend = empresasBackend.get(u.id);
    if (empBackend) guardarEmpresaLocal(u.correo, empBackend, u.id);
    return {
      ...u,
      empresa: empBackend || u.empresa || ""
    };
  });
}

export async function apiSaveAdminClient(payload: any, editingId?: number | null) {
  const guardado = await apiSaveAdminClientBase(payload, editingId);
  if (payload?.empresa !== undefined) {
    const empresa = String(payload.empresa || "").trim();
    try {
      const resp = await tensadoGuardarEmpresaCliente(guardado.id, empresa);
      const empGuardada = String(resp?.empresa ?? empresa).trim();
      if (empGuardada) {
        empresasUsuarios.set(guardado.id, empGuardada);
        guardarEmpresaLocal(guardado.correo, empGuardada, guardado.id);
      } else {
        empresasUsuarios.delete(guardado.id);
      }
      return { ...guardado, empresa: empGuardada };
    } catch (e) {
      console.warn("No se pudo guardar la empresa del cliente en Sistema_Tensado:", e);
    }
  }
  return guardado;
}

export async function apiRegisterUser(data: { nombre: string; correo: string; empresa: string; contrasena: string }) {
  const creado = await apiRegisterUserBase(data);
  const empresa = String(data.empresa || "").trim();
  if (empresa) {
    try {
      await tensadoGuardarEmpresaCliente(creado.id, empresa);
      empresasUsuarios.set(creado.id, empresa);
      guardarEmpresaLocal(creado.correo, empresa, creado.id);
    } catch (e) {
      console.warn("No se pudo registrar la empresa en Sistema_Tensado (se mantiene respaldo local):", e);
    }
  }
  return creado;
}

// Listado de clientes con los nombres de las obras a las que tienen acceso (una sola pasada por las obras)
export async function apiGetAdminClients() {
  const [clientes, obras, empresasBackend] = await Promise.all([
    apiGetClientesBase(),
    obtenerObras(),
    cargarEmpresasClientesBackend()
  ]);
  const asignaciones = await Promise.all(
    obras.map(async (o) => ({ obra: o, asign: await tensadoListObraUsuarios(o.obra_id) }))
  );
  const porUsuario = new Map<number, string[]>();
  const empresasDeObras = new Map<number, string>();
  for (const { obra, asign } of asignaciones) {
    for (const a of asign) {
      const emp = String(a.empresa || "").trim();
      if (emp) {
        empresasDeObras.set(a.usuario_id, emp);
        empresasUsuarios.set(a.usuario_id, emp);
      }
      if (!a.activo) continue;
      const lista = porUsuario.get(a.usuario_id) ?? [];
      lista.push(obra.nombre_obra);
      porUsuario.set(a.usuario_id, lista);
    }
  }
  return clientes.map((c) => {
    const empDesdeBackend = empresasBackend.get(c.id) || empresasDeObras.get(c.id) || "";
    if (empDesdeBackend) guardarEmpresaLocal(c.correo, empDesdeBackend, c.id);
    return {
      ...c,
      empresa: empDesdeBackend || c.empresa || "",
      obras_asignadas: porUsuario.get(c.id) ?? []
    };
  });
}
