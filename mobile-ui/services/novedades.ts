// ============================================================================
// NOVEDADES PARA EL CLIENTE
// Avisa cuando una solicitud fue aprobada, rechazada o cancelada desde la última
// vez que el cliente confirmó el aviso. Sincroniza las claves leídas con el
// backend (vía appApi.ts) y mantiene el almacenamiento local como respaldo.
// ============================================================================

import { bridge } from "./bridge";

let clave = "";
let claveClaves = "";
const cacheVistas = new Map<string, Record<string, string>>();
const cacheClaves = new Map<string, Set<string>>();

function leerDesdeLocalStorage(key: string): Record<string, string> {
  try {
    const raw = localStorage.getItem(key);
    if (!raw) return {};
    const parsed = JSON.parse(raw);
    return parsed && typeof parsed === "object" && !Array.isArray(parsed) ? parsed : {};
  } catch (_) {
    return {};
  }
}

function leerClavesDesdeLocalStorage(key: string): string[] {
  try {
    const raw = localStorage.getItem(key);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? parsed.filter((x): x is string => typeof x === "string" && x.trim().length > 0) : [];
  } catch (_) {
    return [];
  }
}

export function normalizarEstadoClave(estado: string): string {
  const e = String(estado || "").trim().toUpperCase();
  if (e === "APROBADA" || e === "APROBADO" || e === "ACEPTADA") return "ACEPTADO";
  if (e === "RECHAZADA") return "RECHAZADO";
  if (e === "CANCELADO") return "CANCELADA";
  if (e === "REVERTIDA") return "PENDIENTE";
  return e;
}

export function claveDeNotificacion(solicitudId: number, estado: string): string {
  return `${solicitudId}:${normalizarEstadoClave(estado)}`;
}

export function parsearClaveNotificacion(raw: string): { id: string; estado: string } | null {
  const trimmed = String(raw || "").trim();
  if (!trimmed) return null;
  const match = trimmed.match(/(\d+)\s*[:\-|_\/]\s*([A-Za-z]+)/);
  if (!match) return null;
  return { id: match[1], estado: normalizarEstadoClave(match[2]) };
}

export function seleccionarRegistro(usuarioId: number) {
  clave = "tensado_novedades_vistas." + usuarioId;
  claveClaves = "tensado_novedades_claves." + usuarioId;
  if (!cacheVistas.has(clave)) {
    cacheVistas.set(clave, leerDesdeLocalStorage(clave));
  }
  if (!cacheClaves.has(claveClaves)) {
    cacheClaves.set(claveClaves, new Set(leerClavesDesdeLocalStorage(claveClaves)));
  }
}

export async function cargarRegistro(usuarioId: number): Promise<void> {
  seleccionarRegistro(usuarioId);
  const targetKey = clave;
  const targetClavesKey = claveClaves;

  let desdeNativo: Record<string, string> = {};
  try {
    const raw = await bridge.getItem?.(targetKey);
    if (raw) {
      const parsed = JSON.parse(raw);
      if (parsed && typeof parsed === "object" && !Array.isArray(parsed)) desdeNativo = parsed;
    }
  } catch (_) {}

  let clavesNativas: string[] = [];
  try {
    const raw = await bridge.getItem?.(targetClavesKey);
    if (raw) {
      const parsed = JSON.parse(raw);
      if (Array.isArray(parsed)) {
        clavesNativas = parsed.filter((x): x is string => typeof x === "string" && x.trim().length > 0);
      }
    }
  } catch (_) {}

  const enMemoria = cacheVistas.get(targetKey) || {};
  const merged = { ...leerDesdeLocalStorage(targetKey), ...desdeNativo, ...enMemoria };
  cacheVistas.set(targetKey, merged);
  try {
    localStorage.setItem(targetKey, JSON.stringify(merged));
  } catch (_) {}

  const clavesSet = new Set<string>([
    ...leerClavesDesdeLocalStorage(targetClavesKey),
    ...clavesNativas,
    ...(cacheClaves.get(targetClavesKey) || [])
  ]);
  cacheClaves.set(targetClavesKey, clavesSet);
  try {
    localStorage.setItem(targetClavesKey, JSON.stringify([...clavesSet]));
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

function leerClaves(): Set<string> {
  if (!claveClaves) return new Set();
  const out = new Set<string>(leerClavesDesdeLocalStorage(claveClaves));
  const mem = cacheClaves.get(claveClaves);
  if (mem) mem.forEach((c) => out.add(c));
  return out;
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

function guardarClaves(clavesSet: Set<string>) {
  if (!claveClaves) return;
  const copia = new Set<string>(clavesSet);
  cacheClaves.set(claveClaves, copia);
  const json = JSON.stringify([...copia]);
  try {
    localStorage.setItem(claveClaves, json);
  } catch (_) {}
  bridge.setItem?.(claveClaves, json)?.catch(() => {});
}

function estaVista(id: number, estado: string, vistas: Record<string, string>, clavesSet: Set<string>): boolean {
  const norm = normalizarEstadoClave(estado);
  if (clavesSet.has(`${id}:${norm}`)) return true;
  if (norm === "PENDIENTE" && clavesSet.has(`${id}:REVERTIDA`)) return true;
  const vista = vistas[String(id)];
  return Boolean(vista && normalizarEstadoClave(vista) === norm);
}

// Integra en el caché/respaldo local las claves leídas devueltas por GET /api/notificaciones/leidas
export function aplicarClavesLeidasServidor(usuarioId: number, claves: string[]): void {
  seleccionarRegistro(usuarioId);
  const vistas = leerVistas();
  const clavesSet = leerClaves();

  for (const raw of claves) {
    const trimmed = String(raw || "").trim();
    if (!trimmed) continue;
    clavesSet.add(trimmed);
    const parsed = parsearClaveNotificacion(trimmed);
    if (!parsed) continue;
    clavesSet.add(`${parsed.id}:${parsed.estado}`);
    const actual = vistas[parsed.id];
    // No sobrescribir un PENDIENTE ya visto con ACEPTADO si ambos llegan para el mismo ID
    if (parsed.estado === "ACEPTADO" && actual && normalizarEstadoClave(actual) === "PENDIENTE") {
      continue;
    }
    vistas[parsed.id] = parsed.estado;
  }

  guardarVistas(vistas);
  guardarClaves(clavesSet);
}

// Solicitudes con un estado de aviso que el cliente todavía no vio.
// Una aprobación que vuelve a PENDIENTE también genera aviso (REVERTIDA).
export function calcularNovedades(solicitudes: any[]): Novedad[] {
  const vistas = leerVistas();
  const clavesSet = leerClaves();
  const avisoDe = (s: any): string | null => {
    if (
      s.estado === "PENDIENTE" &&
      estaVista(s.id, "ACEPTADO", vistas, clavesSet) &&
      !estaVista(s.id, "PENDIENTE", vistas, clavesSet)
    ) {
      return "REVERTIDA";
    }
    if (ESTADOS_AVISO.includes(s.estado) && !estaVista(s.id, s.estado, vistas, clavesSet)) return s.estado;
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

// Marca los avisos como vistos y devuelve las claves generadas para enviarlas al backend
export function marcarNovedadesVistas(novedades: Novedad[]): string[] {
  const vistas = leerVistas();
  const clavesSet = leerClaves();
  const clavesGeneradas: string[] = [];
  novedades.forEach((n) => {
    const estadoNorm = normalizarEstadoClave(n.estadoActual);
    vistas[String(n.id)] = estadoNorm;
    const c = claveDeNotificacion(n.id, estadoNorm);
    clavesSet.add(c);
    clavesGeneradas.push(c);
  });
  guardarVistas(vistas);
  guardarClaves(clavesSet);
  return clavesGeneradas;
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
  const clavesSet = leerClaves();
  const out: Notificacion[] = [];
  for (const s of solicitudes) {
    let aviso: string | null = null;
    if (
      s.estado === "PENDIENTE" &&
      estaVista(s.id, "ACEPTADO", vistas, clavesSet) &&
      !estaVista(s.id, "PENDIENTE", vistas, clavesSet)
    ) {
      aviso = "REVERTIDA";
    } else if (ESTADOS_AVISO.includes(s.estado)) {
      aviso = s.estado;
    }
    if (!aviso) continue;
    out.push({
      id: s.id,
      mensaje: mensajeDe(aviso, s),
      leida: estaVista(s.id, s.estado, vistas, clavesSet),
      fecha_creacion: String(s.updated_at || s.created_at || "").substring(0, 16).replace("T", " "),
      orden: String(s.updated_at || s.created_at || "")
    });
  }
  return out.sort((a, b) => (a.orden < b.orden ? 1 : -1));
}

// Marca como leída la notificación de una solicitud y devuelve su clave para el backend
export function marcarNotificacionLeida(solicitud: { id: number; estado: string }): string {
  const vistas = leerVistas();
  const clavesSet = leerClaves();
  const estadoNorm = normalizarEstadoClave(solicitud.estado);
  const c = claveDeNotificacion(solicitud.id, estadoNorm);
  vistas[String(solicitud.id)] = estadoNorm;
  clavesSet.add(c);
  guardarVistas(vistas);
  guardarClaves(clavesSet);
  return c;
}
