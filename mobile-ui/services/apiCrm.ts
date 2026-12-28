import { apiFetch, bridge } from "./bridge";
// ============================================================================
// CLIENTE DE CRM (puerto 8004). Base: VITE_CRM_API_URL.
// Se usa solo para listar oportunidades; la obra se crea en Tensado (8006).
// ============================================================================

import { getAuthToken } from "./apiService";

const CRM_URL = (process.env.EXPO_PUBLIC_CRM_API_URL || "").replace(/\/+$/, "").replace(/\/api$/i, "");

export interface Oportunidad {
  id: number;
  codigo_seguimiento: string;
  nombre_proyecto: string;
  fecha_inicio_proyecto: string | null;
  probabilidad_pct: number;
  estado_cierre: string | null;
  activo: boolean;
}

// Oportunidades finalizadas para Tensado (activo = true, probabilidad_pct = 100).
// La ruta del CRM no tiene límite ni paginación: no se envían skip ni limit.
export async function crmListOportunidadesTensado(): Promise<Oportunidad[]> {
  const headers: Record<string, string> = { Accept: "application/json" };
  const token = getAuthToken();
  if (token) headers["Authorization"] = `Bearer ${token}`;

  let res: Response;
  try {
    res = await apiFetch(`${CRM_URL}/api/oportunidades/finalizadas-para-tensado`, { headers });
  } catch (_) {
    throw new Error(`No se pudo conectar con el CRM (${CRM_URL || "sin VITE_CRM_API_URL"}).`);
  }
  const text = await res.text();
  let data: any = null;
  try {
    data = text ? JSON.parse(text) : null;
  } catch (_) {
    data = text;
  }
  if (!res.ok) {
    const d = data?.detail;
    throw new Error(typeof d === "string" ? d : `Error HTTP ${res.status} al consultar el CRM`);
  }
  return data as Oportunidad[];
}

// Filtro de respaldo: la ruta del CRM ya devuelve solo las válidas
export const esOportunidadTensado = (o: Oportunidad) => o.activo === true && o.probabilidad_pct === 100;
