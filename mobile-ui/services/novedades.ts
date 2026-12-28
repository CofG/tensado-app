// ============================================================================
// NOVEDADES PARA EL CLIENTE
// Avisa cuando una solicitud fue aprobada, rechazada o cancelada desde la última
// vez que el cliente confirmó el aviso. Guarda en el navegador el último estado visto.
// ============================================================================

import { bridge } from "./bridge";

let clave = "";
const cacheVistas = new Map<string, Record<string, string>>();

function leerDesdeLocalStorage(key: string): Record<string, string> {
  try {
    const raw = localStorage.getItem(key);
    if (!raw) return {};
    const parsed = JSON.parse(raw);
    return parsed && typeof parsed === "object" ? parsed : {};
  } catch (_) {
    return {};
  }
}

export function seleccionarRegistro(usuarioId: number) {
  clave = "tensado_novedades_vistas." + usuarioId;
  if (!cacheVistas.has(clave)) {
    cacheVistas.set(clave, leerDesdeLocalStorage(clave));
  }
}

export async function cargarRegistro(usuarioId: number): Promise<void> {
  seleccionarRegistro(usuarioId);
  const targetKey = clave;
  let desdeNativo: Record<string, string> = {};
  try {
    const raw = await bridge.getItem?.(targetKey);
    if (raw) {
      const parsed = JSON.parse(raw);
      if (parsed && typeof parsed === "object") desdeNativo = parsed;
    }
  } catch (_) {}
  const enMemoria = cacheVistas.get(targetKey) || {};
  const merged = { ...leerDesdeLocalStorage(targetKey), ...desdeNativo, ...enMemoria };
  cacheVistas.set(targetKey, merged);
  try {
    localStorage.setItem(targetKey, JSON.stringify(merged));
  } catch (_) {}
}
// Estados (en la forma que usa la interfaz) que generan aviso
const ESTADOS_AVISO = ["ACEPTADO", "RECHAZADO", "CANCELADA"];

export interface Novedad {
  id: number;
  estado: string; // ACEPTADO | RECHAZADO | CANCELADA | REVERTIDA
  estadoActual: string;
  nombre_obra: string;
  fecha_confirmada: string;
  motivo: string | null;
}

function leerVistas(): Record<string, string> {
  if (!clave) return {};
  return { ...leerDesdeLocalStorage(clave), ...(cacheVistas.get(clave) || {}) };
}

function guardarVistas(vistas: Record<string, string>) {
  if (!clave) return;
  const copia = { ...vistas };
  cacheVistas.set(clave, copia);
  const json = JSON.stringify(copia);
  try {
    localStorage.setItem(clave, json);
  } catch (_) {}
  bridge.setItem?.(clave, json)?.catch(() => {});
}

// Solicitudes con un estado de aviso que el cliente todavía no vio.
// Una aprobación que vuelve a PENDIENTE también genera aviso (REVERTIDA).
export function calcularNovedades(solicitudes: any[]): Novedad[] {
  const vistas = leerVistas();
  const avisoDe = (s: any): string | null => {
    if (s.estado === "PENDIENTE" && vistas[String(s.id)] === "ACEPTADO") return "REVERTIDA";
    if (ESTADOS_AVISO.includes(s.estado) && vistas[String(s.id)] !== s.estado) return s.estado;
    return null;
  };
  return solicitudes
    .map((s) => ({ s, aviso: avisoDe(s) }))
    .filter((x) => x.aviso !== null)
    .map(({ s, aviso }) => ({
      id: s.id,
      estado: aviso as string,
      estadoActual: s.estado,
      nombre_obra: s.nombre_obra,
      fecha_confirmada: s.fecha_hora_definitiva || `${s.fecha_tentativa} ${s.hora_tentativa}`,
      motivo: s.motivo_rechazo || s.notas_admin || null
    }));
}

// Marca los avisos como vistos
export function marcarNovedadesVistas(novedades: Novedad[]) {
  const vistas = leerVistas();
  novedades.forEach((n) => {
    vistas[String(n.id)] = n.estadoActual;
  });
  guardarVistas(vistas);
}

// ---------------------------------------------------------------------------
// Pestaña de Notificaciones: una notificación por solicitud, con su estado actual
// ---------------------------------------------------------------------------
export interface Notificacion {
  id: number; // id de la solicitud
  mensaje: string;
  leida: boolean;
  fecha_creacion: string;
  orden: string;
}

const mensajeDe = (estado: string, s: any): string => {
  const fecha = s.fecha_hora_definitiva || `${s.fecha_tentativa} ${s.hora_tentativa}`;
  if (estado === "ACEPTADO") return `✅ Tu solicitud #${s.id} (${s.nombre_obra}) fue APROBADA para ${fecha}.`;
  if (estado === "RECHAZADO")
    return `❌ Tu solicitud #${s.id} (${s.nombre_obra}) fue RECHAZADA. Motivo: ${s.motivo_rechazo || s.notas_admin || "Sin motivo indicado"}.`;
  if (estado === "CANCELADA") return `⚠️ Tu solicitud #${s.id} (${s.nombre_obra}) fue CANCELADA.`;
  return `↩️ La aprobación de tu solicitud #${s.id} (${s.nombre_obra}) fue revertida y queda PENDIENTE de una nueva revisión.`;
};

export function construirNotificaciones(solicitudes: any[]): Notificacion[] {
  const vistas = leerVistas();
  const out: Notificacion[] = [];
  for (const s of solicitudes) {
    let aviso: string | null = null;
    if (s.estado === "PENDIENTE" && vistas[String(s.id)] === "ACEPTADO") aviso = "REVERTIDA";
    else if (ESTADOS_AVISO.includes(s.estado)) aviso = s.estado;
    if (!aviso) continue;
    out.push({
      id: s.id,
      mensaje: mensajeDe(aviso, s),
      leida: vistas[String(s.id)] === s.estado,
      fecha_creacion: String(s.updated_at || s.created_at || "").substring(0, 16).replace("T", " "),
      orden: String(s.updated_at || s.created_at || "")
    });
  }
  return out.sort((a, b) => (a.orden < b.orden ? 1 : -1));
}

// Marca como leída la notificación de una solicitud (guarda su estado actual)
export function marcarNotificacionLeida(solicitud: { id: number; estado: string }) {
  const vistas = leerVistas();
  vistas[String(solicitud.id)] = solicitud.estado;
  guardarVistas(vistas);
}
