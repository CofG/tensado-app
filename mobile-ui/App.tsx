import React, { useState, useEffect } from "react";
import { descargarXlsx, type Celda } from "./utils/xlsx";
import {
  MODULOS,
  puede,
  puedeCrearSolicitud,
  puedeDictaminar,
  puedeEditarDesde,
  pestanasPermitidas
} from "./services/permisos";
import {
  Server,
  Database,
  Smartphone,
  Plus,
  Send,
  CheckCircle2,
  AlertTriangle,
  XCircle,
  LogOut,
  RefreshCw,
  FileText,
  Key,
  ShieldAlert,
  Sliders,
  Play,
  HelpCircle,
  Info,
  Terminal,
  Clock,
  ExternalLink,
  ChevronRight,
  User,
  Check,
  Building2,
  Phone,
  Calendar,
  Filter,
  Download,
  Edit,
  Users,
  Bell,
  CheckSquare,
  ArrowRight,
  LayoutDashboard,
  Inbox,
  Menu,
  Trash2,
  CalendarRange
} from "lucide-react";
import {
  apiLogin,
  apiGetDbState,
  apiGetDbDiagnostics,
  apiGetPendingUsers,
  apiActivateUser,
  apiRegisterUser,
  apiGetClientSolicitudes,
  apiGetClientNotificaciones,
  apiMarkNotificationAsRead,
  apiGetAdminClients,
  apiSaveAdminClient,
  apiGetAdminSolicitudesAll,
  apiCreateSolicitud,
  apiResponderSolicitud,
  apiUpdateSolicitud,
  apiLogout,
  apiSincronizarNotificacionesLeidas,
  apiMarcarNovedadesLeidas,
  apiMarcarNotificacionLeida
} from "./services/appApi";
import {
  apiRevertirAprobacion,
  apiGetObrasDisponibles,
  apiGetObrasDeCliente,
  apiSyncObrasCliente
} from "./services/appApi";
import type { Obra } from "./services/apiTensado";
import {
  calcularNovedades,
  construirNotificaciones,
  type Novedad
} from "./services/novedades";
import { GestionObras } from "./components/GestionObras";
import { AlertBanner } from "./components/AlertBanner";

// Diagnóstico y notificaciones de la API anterior: ocultos (sin equivalente en la API actual)
const MOSTRAR_FUNCIONES_LEGACY = false;
// Programación semanal (Semana Completa): oculta, la API de Tensado solo maneja solicitudes simples
const MOSTRAR_SEMANA_COMPLETA = false;
const API_URL_LABEL = process.env.EXPO_PUBLIC_TENSADO_API_URL;

// ============================================================================
// AUXILIARES Y RENDERIZADORES DE PROGRAMACIÓN DE SEMANA COMPLETA
// ============================================================================
export const getLocalDateOfSelectedDay = (baseDateStr: string, dayOffset: number) => {
  if (!baseDateStr) return "";
  try {
    const normalizedStr = baseDateStr.substring(0, 10);
    const date = new Date(normalizedStr + "T00:00:00");
    if (isNaN(date.getTime())) return "";
    date.setDate(date.getDate() + dayOffset);
    const yyyy = date.getFullYear();
    const mm = String(date.getMonth() + 1).padStart(2, "0");
    const dd = String(date.getDate()).padStart(2, "0");
    return `${yyyy}-${mm}-${dd}`;
  } catch (e) {
    return "";
  }
};

export const formatLocalDateToDisplay = (dateStr: string) => {
  if (!dateStr) return "";
  const parts = dateStr.split("-");
  if (parts.length !== 3) return dateStr;
  return `${parts[2]}/${parts[1]}/${parts[0]}`;
};

export const parseWeeklySchedule = (nomenclaturas: string) => {
  if (!nomenclaturas) return null;
  const trimmed = nomenclaturas.trim();
  if (trimmed.startsWith("{") && trimmed.endsWith("}")) {
    try {
      const obj = JSON.parse(trimmed);
      if (obj.Lunes || obj.Martes || obj.Miércoles || obj.Jueves || obj.Viernes || obj.Sábado) {
        return obj;
      }
    } catch (e) {
      // ignore
    }
  }
  return null;
};

export interface FlatUnitItem {
  id: string;
  parentId: number;
  nombre_obra: string;
  nombre_cliente: string;
  empresa_cliente: string;
  cliente_id: number;
  tipo_elemento: string;
  tipos_elemento?: string[];
  resumen_elementos?: string;
  cantidad_tensados: number;
  fecha_tentativa: string;
  hora_tentativa: string;
  nomenclaturas: string;
  estado: string;
  tipo_programacion: string;
  dayName?: string;
  parentRequest: any;
}

export const getIndividualItemsForDate = (requests: any[], targetDateStr: string): FlatUnitItem[] => {
  const result: FlatUnitItem[] = [];
  const days = ["Lunes", "Martes", "Miércoles", "Jueves", "Viernes", "Sábado", "Domingo"];
  const daysOffset: { [key: string]: number } = {
    Lunes: 0,
    Martes: 1,
    Miércoles: 2,
    Jueves: 3,
    Viernes: 4,
    Sábado: 5,
    Domingo: 6
  };

  requests.forEach((req) => {
    const reqFechaTentativa = req.fecha_tentativa ? req.fecha_tentativa.substring(0, 10) : "";
    if (req.tipo_programacion !== "Semana Completa") {
      if (reqFechaTentativa === targetDateStr) {
        result.push({
          id: `single_${req.id}`,
          parentId: req.id,
          nombre_obra: req.nombre_obra,
          nombre_cliente: req.nombre_cliente || "Cliente",
          empresa_cliente: req.empresa_cliente || "Sin empresa registrada", // MODIFICADO: muestra la empresa real del cliente
          cliente_id: req.cliente_id,
          tipo_elemento: req.tipo_elemento || "Elementos",
          tipos_elemento: req.tipos_elemento,
          resumen_elementos: req.resumen_elementos,
          cantidad_tensados: req.cantidad_tensados || 0,
          fecha_tentativa: reqFechaTentativa,
          hora_tentativa: req.hora_tentativa || "08:00",
          nomenclaturas: req.nomenclaturas || "",
          estado: req.estado,
          tipo_programacion: "Día Único",
          parentRequest: req
        });
      }
    } else {
      const trimmedNoms = (req.nomenclaturas || "").trim();
      if (trimmedNoms.startsWith("[")) {
        // Formato nuevo: lista plana de elementos con sus propias fechas y horas
        try {
          const list = JSON.parse(trimmedNoms);
          if (Array.isArray(list)) {
            list.forEach((el: any, idx: number) => {
              const itemRawDate = el.fecha || reqFechaTentativa;
              const itemDate = itemRawDate ? itemRawDate.substring(0, 10) : "";
              if (itemDate === targetDateStr) {
                result.push({
                  id: `weekly_${req.id}_custom_${el.id || idx}`,
                  parentId: req.id,
                  nombre_obra: req.nombre_obra,
                  nombre_cliente: req.nombre_cliente || "Cliente",
                  empresa_cliente: req.empresa_cliente || "Sin empresa registrada", // MODIFICADO: muestra la empresa real del cliente
                  cliente_id: req.cliente_id,
                  tipo_elemento: el.tipo || "Tensado",
                  cantidad_tensados: el.puntos || 0,
                  fecha_tentativa: itemDate,
                  hora_tentativa: el.hora || "08:00",
                  nomenclaturas: el.nomenclaturas || "",
                  estado: el.estado || req.estado || "PENDIENTE",
                  tipo_programacion: "Semana Completa",
                  parentRequest: req
                });
              }
            });
          }
        } catch (e) {
          // ignore
        }
      } else {
        // Formato anterior: diccionario agrupado por día de la semana
        const schedule = parseWeeklySchedule(req.nomenclaturas);
        if (schedule) {
          days.forEach((day) => {
            const offset = daysOffset[day];
            const calculatedDayDate = reqFechaTentativa ? getLocalDateOfSelectedDay(reqFechaTentativa, offset) : "";
            if (calculatedDayDate === targetDateStr) {
              const list = schedule[day] || [];
              list.forEach((el: any, idx: number) => {
                result.push({
                  id: `weekly_${req.id}_${day}_${el.id || idx}`,
                  parentId: req.id,
                  nombre_obra: req.nombre_obra,
                  nombre_cliente: req.nombre_cliente || "Cliente",
                  empresa_cliente: req.empresa_cliente || "Sin empresa registrada", // MODIFICADO: muestra la empresa real del cliente
                  cliente_id: req.cliente_id,
                  tipo_elemento: el.tipo || "Tensado",
                  cantidad_tensados: el.puntos || 0,
                  fecha_tentativa: calculatedDayDate,
                  hora_tentativa: el.hora || "08:00",
                  nomenclaturas: el.nomenclaturas || "",
                  estado: el.estado || req.estado || "PENDIENTE",
                  tipo_programacion: "Semana Completa",
                  dayName: day,
                  parentRequest: req
                });
              });
            }
          });
        }
      }
    }
  });

  return result;
};

export const getAllIndividualItems = (requests: any[]): FlatUnitItem[] => {
  const result: FlatUnitItem[] = [];
  const days = ["Lunes", "Martes", "Miércoles", "Jueves", "Viernes", "Sábado", "Domingo"];
  const daysOffset: { [key: string]: number } = {
    Lunes: 0,
    Martes: 1,
    Miércoles: 2,
    Jueves: 3,
    Viernes: 4,
    Sábado: 5,
    Domingo: 6
  };

  requests.forEach((req) => {
    const reqFechaTentativa = req.fecha_tentativa ? req.fecha_tentativa.substring(0, 10) : "";
    if (req.tipo_programacion !== "Semana Completa") {
      result.push({
        id: `single_${req.id}`,
        parentId: req.id,
        nombre_obra: req.nombre_obra,
        nombre_cliente: req.nombre_cliente || "Cliente",
        empresa_cliente: req.empresa_cliente || "Sin empresa registrada", // MODIFICADO: muestra la empresa real del cliente
        cliente_id: req.cliente_id,
        tipo_elemento: req.tipo_elemento || "Elementos",
        tipos_elemento: req.tipos_elemento,
        resumen_elementos: req.resumen_elementos,
        cantidad_tensados: req.cantidad_tensados || 0,
        fecha_tentativa: reqFechaTentativa,
        hora_tentativa: req.hora_tentativa || "08:00",
        nomenclaturas: req.nomenclaturas || "",
        estado: req.estado,
        tipo_programacion: "Día Único",
        parentRequest: req
      });
    } else {
      const trimmedNoms = (req.nomenclaturas || "").trim();
      if (trimmedNoms.startsWith("[")) {
        // Formato nuevo: lista plana de elementos con sus propias fechas y horas
        try {
          const list = JSON.parse(trimmedNoms);
          if (Array.isArray(list)) {
            list.forEach((el: any, idx: number) => {
              const itemRawDate = el.fecha || reqFechaTentativa;
              const itemDate = itemRawDate ? itemRawDate.substring(0, 10) : "";
              result.push({
                id: `weekly_${req.id}_custom_${el.id || idx}`,
                parentId: req.id,
                nombre_obra: req.nombre_obra,
                nombre_cliente: req.nombre_cliente || "Cliente",
                empresa_cliente: req.empresa_cliente || "Sin empresa registrada", // MODIFICADO: muestra la empresa real del cliente
                cliente_id: req.cliente_id,
                tipo_elemento: el.tipo || "Tensado",
                cantidad_tensados: el.puntos || 0,
                fecha_tentativa: itemDate,
                hora_tentativa: el.hora || "08:00",
                nomenclaturas: el.nomenclaturas || "",
                estado: el.estado || req.estado || "PENDIENTE",
                tipo_programacion: "Semana Completa",
                parentRequest: req
              });
            });
          }
        } catch (e) {
          // ignore
        }
      } else {
        // Formato anterior: diccionario agrupado por día de la semana
        const schedule = parseWeeklySchedule(req.nomenclaturas);
        if (schedule) {
          days.forEach((day) => {
            const offset = daysOffset[day];
            const calculatedDayDate = reqFechaTentativa ? getLocalDateOfSelectedDay(reqFechaTentativa, offset) : "";
            const list = schedule[day] || [];
            list.forEach((el: any, idx: number) => {
              result.push({
                id: `weekly_${req.id}_${day}_${el.id || idx}`,
                parentId: req.id,
                nombre_obra: req.nombre_obra,
                nombre_cliente: req.nombre_cliente || "Cliente",
                empresa_cliente: req.empresa_cliente || "Sin empresa registrada", // MODIFICADO: muestra la empresa real del cliente
                cliente_id: req.cliente_id,
                tipo_elemento: el.tipo || "Tensado",
                cantidad_tensados: el.puntos || 0,
                fecha_tentativa: calculatedDayDate || reqFechaTentativa,
                hora_tentativa: el.hora || "08:00",
                nomenclaturas: el.nomenclaturas || "",
                estado: el.estado || req.estado || "PENDIENTE",
                tipo_programacion: "Semana Completa",
                dayName: day,
                parentRequest: req
              });
            });
          });
        }
      }
    }
  });

  return result;
};

export const getTipoElementoLabel = (tipo: string, tipos?: string[] | null): string => {
  if (Array.isArray(tipos) && tipos.length > 0) {
    const limpios = tipos.map((t) => String(t || "").trim()).filter(Boolean);
    if (limpios.length > 1) return "Elementos";
    if (limpios.length === 1) {
      return /^tensado$/i.test(limpios[0]) ? "Anclajes" : limpios[0];
    }
  }
  const raw = (tipo || "").trim();
  if (!raw) return "Elementos";
  const partes = raw
    .split(" · ")
    .map((p) => p.replace(/\s*[×x]\s*\d+$/i, "").trim())
    .filter(Boolean);
  if (partes.length > 1) return "Elementos";
  const unico = partes[0] || raw;
  if (/^tensado$/i.test(unico)) return "Anclajes";
  return unico;
};

export const getElementBadge = (tipo: string, resumen?: string | null, tipos?: string[] | null) => {
  const resumenTrim = (resumen || "").trim();
  const tiposLimpios = Array.isArray(tipos) ? tipos.map((t) => String(t || "").trim()).filter(Boolean) : [];
  const texto = resumenTrim || (tipo || "").trim() || tiposLimpios.join(" · ");

  if (texto.includes(" × ") || texto.includes(" · ") || tiposLimpios.length > 1) {
    return <span>{texto}</span>;
  }

  const label = texto || "Elemento";
  const norm = label.toLowerCase();
  if (norm.includes("tensado") || norm.includes("anclaje") || norm.includes("anc")) {
    return (
      <span className="px-2 py-0.5 bg-emerald-500/10 text-emerald-400 border border-emerald-500/20 rounded font-mono text-[10px] font-bold uppercase tracking-wide inline-flex items-center gap-1">
        🔗 {label}
      </span>
    );
  } else if (norm.includes("perno")) {
    return (
      <span className="px-2 py-0.5 bg-sky-500/10 text-sky-400 border border-sky-500/20 rounded font-mono text-[10px] font-bold uppercase tracking-wide inline-flex items-center gap-1">
        🔩 {label}
      </span>
    );
  } else if (norm.includes("arriostre") || norm.includes("arrioste") || norm.includes("arr")) {
    return (
      <span className="px-2 py-0.5 bg-amber-500/10 text-amber-400 border border-amber-500/20 rounded font-mono text-[10px] font-bold uppercase tracking-wide inline-flex items-center gap-1">
        📐 {label}
      </span>
    );
  } else {
    return (
      <span className="px-2 py-0.5 bg-slate-500/10 text-slate-400 border border-slate-500/20 rounded font-mono text-[10px] font-bold uppercase tracking-wide inline-flex items-center gap-1">
        📦 {label}
      </span>
    );
  }
};

export const getCleanNomenclaturasList = (nomenclaturasStr: string): string => {
  if (!nomenclaturasStr) return "";
  const trimmed = nomenclaturasStr.trim();
  if (trimmed.startsWith("{") || trimmed.startsWith("[")) {
    try {
      const parsed = JSON.parse(trimmed);
      if (Array.isArray(parsed)) {
        if (parsed.length > 0 && typeof parsed[0] === "string") {
          return parsed.join(", ");
        }
        // Array de elementos personalizados: [{tipo, puntos, fecha, hora, nomenclaturas}]
        return parsed.map((el: any) => `${el.tipo || "Elemento"}: [${el.nomenclaturas || ""}] (${el.fecha} ${el.hora})`).join(" | ");
      }
      // If it is a weekly schedule object
      const days = ["Lunes", "Martes", "Miércoles", "Jueves", "Viernes", "Sábado"];
      const parts: string[] = [];
      days.forEach(day => {
        const list = parsed[day] || [];
        if (list.length > 0) {
          const dayPts = list.map((el: any) => `${el.tipo || "Anclaje"}: ${el.nomenclaturas || el.puntos}`).join("; ");
          parts.push(`${day}: [${dayPts}]`);
        }
      });
      return parts.join(" | ");
    } catch (e) {
      return trimmed;
    }
  }
  return trimmed;
};

export const getElementPrefix = (tipo: string): string => {
  const norm = (tipo || "").toLowerCase();
  if (norm.includes("tensado") || norm.includes("anclaje") || norm.includes("anc")) {
    return "ANC";
  }
  if (norm.includes("perno") || norm.includes("per")) {
    return "PER";
  }
  if (norm.includes("arriostre") || norm.includes("arrioste") || norm.includes("arr")) {
    return "ARR";
  }
  return "ANC"; // Default fallback
};

// Códigos técnicos generados según el tipo y la cantidad (ANC-1, ANC-2, ...)
export const codigosPara = (tipo: string, cantidad: number): string[] => {
  if (!Number.isFinite(cantidad) || cantidad <= 0 || cantidad > 100) return [];
  const prefijo = getElementPrefix(tipo);
  return Array.from({ length: cantidad }, (_, i) => `${prefijo}-${i + 1}`);
};

// Códigos de un tipo con los valores que el usuario editó (por posición); lo no editado usa el generado
export const codigosEditablesPara = (tipo: string, cantidad: number, editados?: string[]): string[] =>
  codigosPara(tipo, cantidad).map((generado, i) => editados?.[i] ?? generado);

export const isKnownPrefix = (s: string): boolean => {
  const upper = (s || "").toUpperCase().trim();
  return upper.startsWith("ANC-") || upper.startsWith("PER-") || upper.startsWith("ARR-");
};

export const renderPuntosDetalle = (item: any) => {
  if (item.tipo_programacion === "Semana Completa") {
    const trimmedNoms = (item.nomenclaturas || "").trim();
    if (trimmedNoms.startsWith("[")) {
      try {
        const list = JSON.parse(trimmedNoms);
        if (Array.isArray(list)) {
          return (
            <div className="space-y-1.5">
              <div className="font-extrabold text-amber-400">{item.cantidad_tensados} pts (Planilla Personalizada)</div>
              <div className="flex flex-wrap gap-1.5">
                {list.map((el: any, idx: number) => (
                  <div
                    key={idx}
                    className="bg-slate-900/90 border border-slate-800 px-2.5 py-1 rounded text-[10px] text-slate-300 font-mono space-y-0.5"
                  >
                    <div className="text-[9px] text-amber-400 font-bold border-b border-slate-800 pb-0.5 mb-1 flex justify-between items-center gap-2">
                      <span>{el.tipo || "Elemento"}</span>
                      <span className="bg-amber-400/10 text-amber-400 px-1 rounded text-[8px] font-bold">{el.puntos || 0} pts</span>
                    </div>
                    <div className="text-[9px] text-slate-400 leading-tight">
                      <div className="text-white font-sans text-[8px]">📅 {el.fecha || "S/F"} <span className="text-sky-400">({el.hora || "S/H"})</span></div>
                      {el.nomenclaturas && (
                        <div className="text-[8px] text-slate-500 italic truncate max-w-[140px]" title={el.nomenclaturas}>
                          IDs: {el.nomenclaturas}
                        </div>
                      )}
                    </div>
                  </div>
                ))}
              </div>
            </div>
          );
        }
      } catch (e) {
        // fallback
      }
    }

    const schedule = parseWeeklySchedule(item.nomenclaturas);
    if (schedule) {
      const days = ["Lunes", "Martes", "Miércoles", "Jueves", "Viernes", "Sábado"];
      const daysAbbr: { [key: string]: string } = {
        Lunes: "Lun",
        Martes: "Mar",
        Miércoles: "Mié",
        Jueves: "Jue",
        Viernes: "Vie",
        Sábado: "Sáb",
        Domingo: "Dom"
      };

      return (
        <div className="space-y-1.5">
          <div className="font-extrabold text-amber-400">{item.cantidad_tensados} pts (Programación Semanal)</div>
          <div className="flex flex-wrap gap-1.5">
            {days.map((d) => {
              const list = schedule[d] || [];
              const sum = list.reduce((acc: number, el: any) => acc + Number(el.puntos || el.puntos_cantidad || 0), 0);
              if (sum === 0) return null;
              return (
                <div
                  key={d}
                  className="bg-slate-900/90 border border-slate-800 px-2 py-1 rounded text-[10px] text-slate-300 font-mono space-y-0.5"
                >
                  <div className="text-[9px] text-amber-400 font-bold border-b border-slate-800 pb-0.5 mb-1 flex justify-between items-center gap-2">
                    <span>{daysAbbr[d]}</span>
                    <span className="bg-amber-400/10 text-amber-400 px-1 rounded text-[8px] font-bold">{sum} pts</span>
                  </div>
                  <div className="space-y-1">
                    {list.map((el: any, idx: number) => (
                      <div key={idx} className="text-[9px] text-slate-400 leading-tight">
                        <span className="text-white font-sans">{el.tipo}</span> 
                        {el.hora && <span className="text-sky-400 ml-1">({el.hora})</span>}
                        {el.nomenclaturas && (
                          <div className="text-[8px] text-slate-500 italic truncate max-w-[140px]" title={el.nomenclaturas}>
                            IDs: {getCleanNomenclaturasList(el.nomenclaturas)}
                          </div>
                        )}
                      </div>
                    ))}
                  </div>
                </div>
              );
            })}
          </div>
        </div>
      );
    }
  }

  return (
    <div>
      <span className="font-bold text-amber-400">{item.cantidad_tensados} pts</span>
      {item.nomenclaturas && (
        <span className="block text-[10px] text-slate-500 truncate max-w-[150px] font-mono" title={item.nomenclaturas}>
          {getCleanNomenclaturasList(item.nomenclaturas)}
        </span>
      )}
    </div>
  );
};

interface WeeklyScheduleViewProps {
  nomenclaturas: string;
  baseDate?: string;
  adminMode?: boolean;
  onStatusChange?: (day: string, itemId: string, newStatus: string) => void;
}

export const WeeklyScheduleView: React.FC<WeeklyScheduleViewProps> = ({ 
  nomenclaturas, 
  baseDate,
  adminMode = false,
  onStatusChange
}) => {
  const schedule = parseWeeklySchedule(nomenclaturas);
  if (!schedule) {
    return (
      <span className="text-sm font-mono text-slate-300 break-all bg-slate-950/60 p-2 rounded block">{nomenclaturas}</span>
    );
  }

  const days = ["Lunes", "Martes", "Miércoles", "Jueves", "Viernes", "Sábado", "Domingo"];
  const daysOffset: { [key: string]: number } = {
    Lunes: 0,
    Martes: 1,
    Miércoles: 2,
    Jueves: 3,
    Viernes: 4,
    Sábado: 5,
    Domingo: 6
  };

  return (
    <div className="mt-3.5 space-y-3 bg-slate-950/50 p-4 rounded-xl border border-slate-800">
      <p className="text-sm font-bold text-amber-400 font-mono uppercase tracking-wider flex items-center gap-2">
        <CalendarRange className="w-4 h-4" /> Desglose de Programación Semanal Completa:
      </p>
      <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-3 gap-4 mt-2">
        {days.map((day) => {
          const list = schedule[day] || [];
          const daySum = list.reduce((acc: number, el: any) => acc + Number(el.puntos || 0), 0);
          const isSunday = day === "Domingo";
          const offset = daysOffset[day];
          const calculatedDayDate = baseDate ? getLocalDateOfSelectedDay(baseDate, offset) : "";
          const displayDate = calculatedDayDate ? formatLocalDateToDisplay(calculatedDayDate) : "";

          return (
            <div
              key={day}
              className={`p-4 rounded-xl border text-left flex flex-col justify-between space-y-3 transition ${
                isSunday
                  ? "bg-rose-950/10 border-rose-900/30 opacity-50"
                  : daySum > 0
                  ? "bg-[#111c33]/70 border-[#1e2f52] shadow-sm shadow-sky-500/5"
                  : "bg-slate-900/30 border-slate-800/60 opacity-60"
              }`}
            >
              <div>
                <div className="flex flex-col pb-2 border-b border-slate-800 mb-2">
                  <div className="flex justify-between items-center">
                    <span className="font-extrabold text-slate-100 text-sm uppercase font-mono tracking-wide">{day}</span>
                    {!isSunday && (
                      <span
                        className={`px-2 py-0.5 rounded text-xs font-bold font-mono ${
                          daySum > 0 ? "bg-amber-400 text-slate-950" : "bg-slate-800 text-slate-500"
                        }`}
                      >
                        {daySum} pts
                      </span>
                    )}
                  </div>
                  {displayDate && (
                    <span className="text-xs text-amber-400/80 font-mono mt-1 font-bold">📅 {displayDate}</span>
                  )}
                </div>
                {isSunday ? (
                  <p className="text-xs text-rose-400 italic mt-1 font-sans">🚫 No laborable</p>
                ) : list.length > 0 ? (
                  <div className="space-y-2.5">
                    {list.map((el: any, i: number) => {
                      const itemStatus = el.estado || "PENDIENTE";
                      const statusColor = 
                        itemStatus === "ACEPTADO" || itemStatus === "APROBADO"
                          ? "border-emerald-500/30 bg-emerald-950/20 text-emerald-400"
                          : itemStatus === "RECHAZADO"
                          ? "border-rose-500/30 bg-rose-950/20 text-rose-400"
                          : "border-slate-800 bg-slate-950/40 text-slate-300";

                      return (
                        <div key={i} className={`flex flex-col text-xs p-3 rounded-lg border space-y-1.5 transition ${statusColor}`}>
                          <div className="flex justify-between items-start gap-1">
                            <span className="text-slate-100 font-sans font-bold text-sm" title={el.tipo}>
                              {el.tipo}
                            </span>
                            {el.hora && (
                              <span className="text-xs font-mono font-bold text-sky-400 bg-sky-950/50 px-1.5 py-0.5 rounded shrink-0">⏰ {el.hora}</span>
                            )}
                          </div>
                          
                          <div className="flex justify-between items-center text-xs">
                            <span className="text-slate-400 font-mono">Puntos:</span>
                            <span className="font-mono font-bold text-amber-400 bg-amber-400/10 px-1.5 py-0.2 rounded">{el.puntos} pts</span>
                          </div>

                          {el.nomenclaturas && (
                            <div className="text-xs text-slate-300 bg-slate-950/60 p-2 rounded font-mono mt-1 border border-slate-900 leading-normal break-words">
                              <span className="text-slate-500 block text-[10px] uppercase font-bold tracking-wider mb-0.5">Identificadores:</span>
                              {el.nomenclaturas}
                            </div>
                          )}

                          {/* Indicador de Estado del Item */}
                          <div className="flex justify-between items-center text-xs pt-1">
                            <span className="text-slate-500 font-mono">Estado:</span>
                            <span className={`px-2 py-0.5 rounded-full text-[10px] font-bold tracking-wider uppercase ${
                              itemStatus === "ACEPTADO" || itemStatus === "APROBADO"
                                ? "bg-emerald-500/10 text-emerald-400 border border-emerald-400/20"
                                : itemStatus === "RECHAZADO"
                                ? "bg-rose-500/10 text-rose-400 border border-rose-400/20"
                                : "bg-slate-800 text-slate-400 border border-slate-700"
                            }`}>
                              {itemStatus === "ACEPTADO" || itemStatus === "APROBADO" ? "🟢 APROBADO" : itemStatus === "RECHAZADO" ? "🔴 RECHAZADO" : "🟡 PENDIENTE"}
                            </span>
                          </div>

                          {/* Controles de dictamen por elemento (Solo Admin en Modo de Resolución) */}
                          {adminMode && onStatusChange && (
                            <div className="flex gap-1.5 mt-2 pt-2 border-t border-slate-800/80 justify-end">
                              <button
                                type="button"
                                onClick={() => onStatusChange(day, el.id, "ACEPTADO")}
                                className={`px-2.5 py-1 rounded text-xs font-mono font-bold uppercase cursor-pointer transition flex items-center gap-1 ${
                                  itemStatus === "ACEPTADO" || itemStatus === "APROBADO"
                                    ? "bg-emerald-500 text-slate-950 font-black"
                                    : "bg-slate-900 text-emerald-400 hover:bg-emerald-950/40 border border-emerald-500/20"
                                }`}
                                title="Aprobar elemento"
                              >
                                <span>🟢</span> APROBAR
                              </button>
                              <button
                                type="button"
                                onClick={() => onStatusChange(day, el.id, "RECHAZADO")}
                                className={`px-2.5 py-1 rounded text-xs font-mono font-bold uppercase cursor-pointer transition flex items-center gap-1 ${
                                  itemStatus === "RECHAZADO"
                                    ? "bg-rose-500 text-white font-black"
                                    : "bg-slate-900 text-rose-400 hover:bg-rose-950/40 border border-rose-500/20"
                                }`}
                                title="Rechazar elemento"
                              >
                                <span>🔴</span> RECHAZAR
                              </button>
                            </div>
                          )}
                        </div>
                      );
                    })}
                  </div>
                ) : (
                  <p className="text-xs text-slate-500 italic mt-1 font-sans">Sin actividades</p>
                )}
              </div>
            </div>
          );
        })}
      </div>
    </div>
  );
};

const MONTHS_ES = [
  "Enero", "Febrero", "Marzo", "Abril", "Mayo", "Junio",
  "Julio", "Agosto", "Septiembre", "Octubre", "Noviembre", "Diciembre"
];

export default function App() {
  // Estado para el usuario de sesión actual
  const [currentUser, setCurrentUser] = useState<any>(null);
  const [token, setToken] = useState<string>("");
  const [activeScreen, setActiveScreen] = useState<"login" | "cliente" | "admin" | "registro">("login");

  // Custom toast notifications instead of native alerts
  const [toast, setToast] = useState<{ message: string; type: "success" | "error" | "info" | "warning"; id: number } | null>(null);

  const showToast = (message: string, type: "success" | "error" | "info" | "warning" = "success") => {
    const id = Date.now();
    setToast({ message, type, id });
  };

  const getToastType = (msg: string): "success" | "error" | "warning" | "info" => {
    const lower = msg.toLowerCase();
    if (
      lower.includes("éxito") ||
      lower.includes("exitosamente") ||
      lower.includes("correcto") ||
      lower.includes("correctamente") ||
      lower.includes("creado") ||
      lower.includes("activado")
    ) {
      return "success";
    }
    if (
      lower.includes("error") ||
      lower.includes("falló") ||
      lower.includes("fallo") ||
      lower.includes("conexión") ||
      lower.includes("no se pudo")
    ) {
      return "error";
    }
    if (
      lower.includes("por favor") ||
      lower.includes("debe") ||
      lower.includes("debes") ||
      lower.includes("obligatorias") ||
      lower.includes("ya se encuentra")
    ) {
      return "warning";
    }
    return "info";
  };

  useEffect(() => {
    const originalAlert = window.alert;
    window.alert = (msg: string) => {
      // Si el mensaje es nulo o vacío, lo ignoramos
      if (!msg) return;
      const type = getToastType(msg);
      showToast(msg, type);
    };
    return () => {
      window.alert = originalAlert;
    };
  }, []);

  useEffect(() => {
    if (!toast) return;
    const timer = setTimeout(() => {
      setToast((prev) => (prev?.id === toast.id ? null : prev));
    }, 4500);
    return () => clearTimeout(timer);
  }, [toast]);

  // --- NUEVAS VARIABLES DE NAVEGACIÓN Y COMPONENTES ---
  const [activeTab, setActiveTab] = useState<string>("");
  const [sidebarOpen, setSidebarOpen] = useState(false);

  // Filtros de fecha para la Planilla General
  const [filterGeneralDesde, setFilterGeneralDesde] = useState("");
  const [filterGeneralHasta, setFilterGeneralHasta] = useState("");

  // Gestión de Usuarios/Clientes (Solo Admin)
  const [adminClients, setAdminClients] = useState<any[]>([]);
  const [clientsLoading, setClientsLoading] = useState(false);
  const [editingClient, setEditingClient] = useState<any | null>(null);

  // Formulario de Creación de Cliente Manual (Solo Admin)
  const [clientNombre, setClientNombre] = useState("");
  const [clientEmpresa, setClientEmpresa] = useState("");
  const [clientCorreo, setClientCorreo] = useState("");
  const [clientContrasena, setClientContrasena] = useState("");
  const [clientObras, setClientObras] = useState<number[]>([]);
  const [obrasDisponibles, setObrasDisponibles] = useState<Obra[]>([]);

  // Diversificación de tipos (Formulario Cliente)
  const [tipoElemento, setTipoElemento] = useState("Tensado"); // Tensado, Arriostre, Perno
  const [tipoProgramacion, setTipoProgramacion] = useState("Día Único"); // Día Único, Semana Completa

  const [weeklySchedule, setWeeklySchedule] = useState<{
    Lunes: { id: string; tipo: string; puntos: number; hora?: string; nomenclaturas?: string; estado?: string }[];
    Martes: { id: string; tipo: string; puntos: number; hora?: string; nomenclaturas?: string; estado?: string }[];
    Miércoles: { id: string; tipo: string; puntos: number; hora?: string; nomenclaturas?: string; estado?: string }[];
    Jueves: { id: string; tipo: string; puntos: number; hora?: string; nomenclaturas?: string; estado?: string }[];
    Viernes: { id: string; tipo: string; puntos: number; hora?: string; nomenclaturas?: string; estado?: string }[];
    Sábado: { id: string; tipo: string; puntos: number; hora?: string; nomenclaturas?: string; estado?: string }[];
    Domingo: { id: string; tipo: string; puntos: number; hora?: string; nomenclaturas?: string; estado?: string }[];
  }>({
    Lunes: [],
    Martes: [],
    Miércoles: [],
    Jueves: [],
    Viernes: [],
    Sábado: [],
    Domingo: [],
  });

  // Drafts para la creación del cronograma semanal (con puntos dinámicos)
  const [dayDrafts, setDayDrafts] = useState<{
    [day: string]: {
      tipo: string;
      puntos: number;
      hora: string;
      nomenclaturas: string[];
    }
  }>({});

  // Nuevos estados para lote personalizado de elementos individuales
  const [customElementsList, setCustomElementsList] = useState<{
    id: string;
    tipo: string;
    puntos: number;
    fecha: string;
    hora: string;
    nomenclaturas: string;
    estado: string;
    conteo?: Record<string, number>;
  }[]>([]);

  const [customElementDraft, setCustomElementDraft] = useState<{
    tipo: string;
    puntos: number;
    fecha: string;
    hora: string;
    nomenclaturas: string[];
    // Igual que en Día Único: cantidad y códigos editados por tipo (se conservan al cambiar de tipo)
    conteo: Record<string, number>;
    codigos: Record<string, string[]>;
  }>({
    tipo: "Tensado",
    puntos: 4,
    fecha: new Date().toISOString().split("T")[0],
    hora: "08:00",
    nomenclaturas: ["ANC-1", "ANC-2", "ANC-3", "ANC-4"],
    conteo: { Tensado: 0, Arriostre: 0, Perno: 0 },
    codigos: {}
  });

  // Edición del tipo en modal
  const [editTipoElemento, setEditTipoElemento] = useState("Tensado");
  const [editTipoProgramacion, setEditTipoProgramacion] = useState("Día Único");
  const [editWeeklySchedule, setEditWeeklySchedule] = useState<any>(null);
  const [editDayDrafts, setEditDayDrafts] = useState<{
    [day: string]: {
      tipo: string;
      puntos: number;
      hora: string;
      nomenclaturas: string[];
    }
  }>({});
  const [editCustomElementDraft, setEditCustomElementDraft] = useState<any>({
    tipo: "Tensado",
    puntos: 4,
    fecha: "",
    hora: "08:00",
    nomenclaturas: ["ANC-1", "ANC-2", "ANC-3", "ANC-4"]
  });

  // Notificaciones en tiempo real (Solo Cliente)
  const [notificaciones, setNotificaciones] = useState<any[]>([]);
  const [unreadNotifCount, setUnreadNotifCount] = useState(0);
  const [notifVersion, setNotifVersion] = useState(0);
  
  // Formulario de Inicio de Sesión
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [loginError, setLoginError] = useState("");
  const [loginLoading, setLoginLoading] = useState(false);

  // Formulario de Registro
  const [regNombre, setRegNombre] = useState("");
  const [regEmpresa, setRegEmpresa] = useState("");
  const [regCorreo, setRegCorreo] = useState("");
  const [regContrasena, setRegContrasena] = useState("");
  const [regCargando, setRegCargando] = useState(false);
  const [regSuccess, setRegSuccess] = useState("");
  const [regError, setRegError] = useState("");

  // Aprobación de Usuarios Pendientes (Admin Only)
  const [pendingUsers, setPendingUsers] = useState<any[]>([]);
  const [pendingUsersLoading, setPendingUsersLoading] = useState(false);
  const [activatingUserId, setActivatingUserId] = useState<number | null>(null);

  // Formulario Cliente de nueva solicitud
  const [nombreObra, setNombreObra] = useState("Torre Mirador - Losa Nivel 4");
  const [fechaTentativa, setFechaTentativa] = useState(() => {
    const d = new Date();
    const y = d.getFullYear();
    const m = String(d.getMonth() + 1).padStart(2, '0');
    const day = String(d.getDate()).padStart(2, '0');
    return `${y}-${m}-${day}`;
  });
  const [horaTentativa, setHoraTentativa] = useState("09:30");
  const [cantidadTensados, setCantidadTensados] = useState("4");
  // Cantidad de puntos del tipo activo (al cambiar o actualizar se resetean los otros dos tipos)
  const [cantidadesPorTipo, setCantidadesPorTipo] = useState<Record<string, number>>({
    Tensado: 0,
    Arriostre: 0,
    Perno: 0
  });
  // -------------------------------------
  // MODIFICADO
  // Soluciona: al crear, solo un tipo de elemento por solicitud.
  // -------------------------------------
  const setCantidadPorTipo = (tipo: string, valor: number) =>
    setCantidadesPorTipo({ Tensado: 0, Arriostre: 0, Perno: 0, [tipo]: valor });
  // Códigos editados del tipo activo en la creación (posición -> texto)
  const [codigosEditados, setCodigosEditados] = useState<Record<string, string[]>>({});
  const handleSelectTipoElemento = (nuevoTipo: string) => {
    setTipoElemento(nuevoTipo);
    setCantidadesPorTipo({ Tensado: 0, Arriostre: 0, Perno: 0 });
    setCodigosEditados({});
  };
  // ------------------- FIN MODIFICACION -------------------


  
  // Listados de Solicitudes
  const [clientHistory, setClientHistory] = useState<any[]>([]);
  const [clientHistLoading, setClientHistLoading] = useState(false);
  const [sendingSchedule, setSendingSchedule] = useState(false);

  const [adminRequests, setAdminRequests] = useState<any[]>([]);
  const [adminSelected, setAdminSelected] = useState<any>(null);
  const [adminStatus, setAdminStatus] = useState<string>("APROBADO");
  const [adminDateTime, setAdminDateTime] = useState("");
  const [adminDateDefinitiva, setAdminDateDefinitiva] = useState("");
  const [adminTimeDefinitiva, setAdminTimeDefinitiva] = useState("");
  const [adminNotas, setAdminNotas] = useState("");
  const [adminLoading, setAdminLoading] = useState(false);
  const [submittingDictum, setSubmittingDictum] = useState(false);

  // Telemetría & Base de Datos
  const [backendState, setBackendState] = useState<any>(null);
  const [refreshStateLoading, setRefreshStateLoading] = useState(false);
  const [dbDiagnostics, setDbDiagnostics] = useState<any>(null);
  const [diagnosticsLoading, setDiagnosticsLoading] = useState(false);
  const [showDiagnosticsModal, setShowDiagnosticsModal] = useState(false);

  // --- FILTROS COMPLEMENTARIOS Y ESTADO DE EDICIÓN ---
  // El dashboard arranca en la fecha de hoy (zona horaria local)
  const hoy = new Date();
  const [filterDate, setFilterDate] = useState(
    `${hoy.getFullYear()}-${String(hoy.getMonth() + 1).padStart(2, "0")}-${String(hoy.getDate()).padStart(2, "0")}`
  );
  const [calendarYear, setCalendarYear] = useState(hoy.getFullYear());
  const [calendarMonth, setCalendarMonth] = useState(hoy.getMonth()); // 0-indexed
  const [clientFilterDate, setClientFilterDate] = useState("");
  const [clientStatusFilter, setClientStatusFilter] = useState("TODAS");
  const [adminStatusFilter, setAdminStatusFilter] = useState("TODAS");
  const [adminSearchTerm, setAdminSearchTerm] = useState("");

  const handlePrevMonth = () => {
    setCalendarMonth((prev) => {
      if (prev === 0) {
        setCalendarYear((y) => y - 1);
        return 11;
      }
      return prev - 1;
    });
  };

  const handleNextMonth = () => {
    setCalendarMonth((prev) => {
      if (prev === 11) {
        setCalendarYear((y) => y + 1);
        return 0;
      }
      return prev + 1;
    });
  };

  const calendarDays = React.useMemo(() => {
    const daysInMonth = new Date(calendarYear, calendarMonth + 1, 0).getDate();
    const firstDayIndex = new Date(calendarYear, calendarMonth, 1).getDay(); // 0 = Dom, 1 = Lun, etc.
    const daysArray: { day: number | null; dateStr: string }[] = [];

    // Rellenar días vacíos antes del primer día del mes
    for (let i = 0; i < firstDayIndex; i++) {
      daysArray.push({ day: null, dateStr: "" });
    }

    // Rellenar los días del mes
    for (let d = 1; d <= daysInMonth; d++) {
      const monthStr = String(calendarMonth + 1).padStart(2, "0");
      const dayStr = String(d).padStart(2, "0");
      daysArray.push({
        day: d,
        dateStr: `${calendarYear}-${monthStr}-${dayStr}`,
      });
    }

    return daysArray;
  }, [calendarYear, calendarMonth]);

  const [editingRequest, setEditingRequest] = useState<any | null>(null);
  const [editingFlatItem, setEditingFlatItem] = useState<any | null>(null);
  const [editNombreObra, setEditNombreObra] = useState("");
  const [editFechaTentativa, setEditFechaTentativa] = useState("");
  const [editHoraTentativa, setEditHoraTentativa] = useState("");
  const [editCantidadTensados, setEditCantidadTensados] = useState("1");
  const [editConteo, setEditConteo] = useState<Record<string, number>>({ Tensado: 0, Arriostre: 0, Perno: 0 });
  const [editTipoVacio, setEditTipoVacio] = useState("Tensado"); // Tipo elegido mientras la cantidad es 0
  const [editNomenclaturas, setEditNomenclaturas] = useState("");
  const [editNomenclaturasInputs, setEditNomenclaturasInputs] = useState<string[]>([]);
  const [editEstado, setEditEstado] = useState("PENDIENTE");
  const [editFechaHoraDefinitiva, setEditFechaHoraDefinitiva] = useState("");
  const [editNotasAdmin, setEditNotasAdmin] = useState("");
  const [editingLoading, setEditingLoading] = useState(false);

  // Controladores de Edición
  const handleEditQuantityChange = (valStr: string) => {
    setEditCantidadTensados(valStr);
    setEditNomenclaturasInputs(codigosPara(editTipoElemento, parseInt(valStr, 10)));
  };

  // -------------------------------------
  // MODIFICADO
  // Soluciona: al editar solo se permite un tipo de elemento por solicitud.
  // -------------------------------------
  const tiposConPuntos = ["Tensado", "Arriostre", "Perno"].filter((t) => (editConteo[t] ?? 0) > 0);
  // Vacío cuando la solicitud se guardó antes con varios tipos: hay que elegir uno
  const editTipoActivo = tiposConPuntos.length > 1 ? "" : tiposConPuntos[0] ?? editTipoVacio;

  const handleEditConteo = (tipo: string, valor: string) => {
    const n = Math.min(100, Math.max(0, parseInt(valor, 10) || 0));
    setEditTipoVacio(tipo);
    setEditTipoElemento(tipo);
    setEditConteo({ Tensado: 0, Arriostre: 0, Perno: 0, [tipo]: n });
    setEditCantidadTensados(String(n));
    setEditNomenclaturasInputs(codigosPara(tipo, n));
  };
  // ------------------- FIN MODIFICACION -------------------

  const handleStartEdit = (reqItem: any) => {
    const isFlatItem = !!reqItem.parentRequest;
    const targetItem = reqItem.parentRequest || reqItem;
    
    setEditingFlatItem(reqItem);
    setEditingRequest(targetItem);
    setEditNombreObra(targetItem.nombre_obra || "");
    setEditNotasAdmin(targetItem.notas_admin || "");
    setEditFechaHoraDefinitiva(targetItem.fecha_hora_definitiva || "");

    if (isFlatItem && targetItem.tipo_programacion === "Semana Completa") {
      // Treat this sub-item as "como si fuera unico" (force single day UI)
      setEditFechaTentativa(reqItem.fecha_tentativa ? reqItem.fecha_tentativa.substring(0, 10) : "");
      setEditHoraTentativa(reqItem.hora_tentativa || "");
      setEditCantidadTensados(String(reqItem.cantidad_tensados || "1"));
      setEditEstado(reqItem.estado || targetItem.estado || "PENDIENTE");
      setEditTipoElemento(reqItem.tipo_elemento || "Tensado");
      setEditTipoProgramacion("Día Único");
      
      const nomStr = reqItem.nomenclaturas || "";
      let nomArr = nomStr.split(",").map((s: string) => s.trim()).filter((s: string) => s.length > 0);
      const num = Number(reqItem.cantidad_tensados) || 1;
      const subPrefix = getElementPrefix(reqItem.tipo_elemento);
      if (nomArr.length < num) {
        while (nomArr.length < num) {
          nomArr.push(`${subPrefix}-${nomArr.length + 1}`);
        }
      } else if (nomArr.length > num) {
        nomArr = nomArr.slice(0, num);
      }
      setEditNomenclaturasInputs(nomArr);
      setEditWeeklySchedule(null);
      setEditDayDrafts({});
    } else {
      setEditFechaTentativa(targetItem.fecha_tentativa ? targetItem.fecha_tentativa.substring(0, 10) : "");
      setEditHoraTentativa(targetItem.hora_tentativa || "");
      setEditCantidadTensados(String(targetItem.cantidad_tensados || "1"));
      setEditConteo({
        Tensado: Number(targetItem.anclajes) || 0,
        Arriostre: Number(targetItem.cantidad_arrioste) || 0,
        Perno: Number(targetItem.cantidad_pernos) || 0
      });
      setEditEstado(targetItem.estado || "PENDIENTE");
      setEditTipoElemento(targetItem.tipo_elemento || "Tensado");
      setEditTipoProgramacion(targetItem.tipo_programacion || "Día Único");
      
      if (targetItem.tipo_programacion === "Semana Completa") {
        const trimmed = (targetItem.nomenclaturas || "").trim();
        let list: any[] = [];
        if (trimmed.startsWith("[")) {
          try {
            list = JSON.parse(trimmed);
          } catch (e) {
            list = [];
          }
        } else {
          const schedule = parseWeeklySchedule(targetItem.nomenclaturas);
          if (schedule) {
            const days = ["Lunes", "Martes", "Miércoles", "Jueves", "Viernes", "Sábado", "Domingo"];
            const daysOffset: { [key: string]: number } = { Lunes: 0, Martes: 1, Miércoles: 2, Jueves: 3, Viernes: 4, Sábado: 5, Domingo: 6 };
            days.forEach((day) => {
              const dayList = schedule[day] || [];
              dayList.forEach((el: any) => {
                const offset = daysOffset[day];
                const calcDate = targetItem.fecha_tentativa ? getLocalDateOfSelectedDay(targetItem.fecha_tentativa, offset) : "";
                list.push({
                  id: el.id || Math.random().toString(36).substring(2, 9),
                  tipo: el.tipo || "Tensado",
                  puntos: el.puntos || el.puntos_cantidad || 4,
                  fecha: calcDate || targetItem.fecha_tentativa || new Date().toISOString().split("T")[0],
                  hora: el.hora || targetItem.hora_tentativa || "08:00",
                  nomenclaturas: el.nomenclaturas || "",
                  estado: el.estado || "PENDIENTE"
                });
              });
            });
          }
        }
        setEditWeeklySchedule(list);
        setEditDayDrafts({});
      } else {
        setEditWeeklySchedule(null);
        setEditDayDrafts({});
      }

      // Parsear las nomenclaturas existentes separadas por coma
      const nomStr = targetItem.nomenclaturas || "";
      let nomArr = nomStr.split(",").map((s: string) => s.trim()).filter((s: string) => s.length > 0);
      const num = Number(targetItem.cantidad_tensados) || 1;
      const subPrefix = getElementPrefix(targetItem.tipo_elemento);
      if (nomArr.length < num) {
        while (nomArr.length < num) {
          nomArr.push(`${subPrefix}-${nomArr.length + 1}`);
        }
      } else if (nomArr.length > num) {
        nomArr = nomArr.slice(0, num);
      }
      setEditNomenclaturasInputs(nomArr);
    }
  };

  const handleSaveEdit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!editingRequest) return;
    if (!puedeEditarDesde(currentUser?.permisos, activeTab)) {
      alert("No tienes permiso para editar solicitudes en este módulo.");
      return;
    }
    if (editEstado !== editingRequest.estado && (currentUser?.rol !== "ADMINISTRADOR" || !puedeDictaminar(currentUser.permisos, editEstado))) return alert("Sin permiso para cambiar el estado.");
    setEditingLoading(true);

    let finalNomenclaturas = "";
    let finalCantidad = 0;
    let finalEstado = editEstado;
    let finalTipoProgramacion = editTipoProgramacion;

    const isWeeklySubItem = editingFlatItem && 
                            editingFlatItem.parentRequest && 
                            editingFlatItem.parentRequest.tipo_programacion === "Semana Completa";

    if (isWeeklySubItem) {
      // We are editing a single item from a weekly schedule
      const parentNomsStr = (editingFlatItem.parentRequest.nomenclaturas || "").trim();
      let list: any[] = [];
      if (parentNomsStr.startsWith("[")) {
        try {
          list = JSON.parse(parentNomsStr);
        } catch (e) {
          list = [];
        }
      } else {
        // If it was in the old weekly format, let's build the list
        const schedule = parseWeeklySchedule(parentNomsStr);
        if (schedule) {
          const days = ["Lunes", "Martes", "Miércoles", "Jueves", "Viernes", "Sábado", "Domingo"];
          const daysOffset: { [key: string]: number } = { Lunes: 0, Martes: 1, Miércoles: 2, Jueves: 3, Viernes: 4, Sábado: 5, Domingo: 6 };
          days.forEach((day) => {
            const dayList = schedule[day] || [];
            dayList.forEach((el: any) => {
              const offset = daysOffset[day];
              const calcDate = editingFlatItem.parentRequest.fecha_tentativa ? getLocalDateOfSelectedDay(editingFlatItem.parentRequest.fecha_tentativa, offset) : "";
              list.push({
                id: el.id || Math.random().toString(36).substring(2, 9),
                tipo: el.tipo || "Tensado",
                puntos: el.puntos || el.puntos_cantidad || 4,
                fecha: calcDate || editingFlatItem.parentRequest.fecha_tentativa || new Date().toISOString().split("T")[0],
                hora: el.hora || editingFlatItem.parentRequest.hora_tentativa || "08:00",
                nomenclaturas: el.nomenclaturas || "",
                estado: el.estado || "PENDIENTE"
              });
            });
          });
        }
      }
      
      const subPrefixForWeekly = getElementPrefix(editTipoElemento);
      const updatedNomsForSubItem = editNomenclaturasInputs
        .map((s) => s.trim())
        .map((s, idx) => {
          if (s) {
            if (isKnownPrefix(s)) {
              return s;
            }
            return `${subPrefixForWeekly}-${s}`;
          }
          return `${subPrefixForWeekly}-${idx + 1}`;
        })
        .join(", ");

      const updatedList = list.map((el: any, idx: number) => {
        const targetSuffix = `_custom_${el.id || idx}`;
        const matchById = editingFlatItem.id.endsWith(targetSuffix) || editingFlatItem.id.includes(`_custom_${el.id}`) || editingFlatItem.id.includes(`_${el.id}`);
        const matchByProps = el.tipo === editingFlatItem.tipo_elemento &&
                             el.hora === editingFlatItem.hora_tentativa &&
                             el.fecha === editingFlatItem.fecha_tentativa &&
                             el.nomenclaturas === editingFlatItem.nomenclaturas;
        if (matchById || matchByProps) {
          return {
            ...el,
            tipo: editTipoElemento,
            puntos: Number(editCantidadTensados) || 1,
            fecha: editFechaTentativa,
            hora: editHoraTentativa,
            nomenclaturas: updatedNomsForSubItem,
            estado: editEstado
          };
        }
        return el;
      });

      finalCantidad = updatedList.reduce((acc, el) => acc + Number(el.puntos || 0), 0);
      finalNomenclaturas = JSON.stringify(updatedList);
      finalEstado = editingFlatItem.parentRequest.estado; // Keep parent's state
      finalTipoProgramacion = "Semana Completa";
    } else {
      if (editTipoProgramacion === "Semana Completa") {
        if (!editWeeklySchedule || !Array.isArray(editWeeklySchedule)) {
          alert("La planilla personalizada de elementos no está cargada correctamente.");
          setEditingLoading(false);
          return;
        }
        finalCantidad = editWeeklySchedule.reduce((acc, el) => acc + Number(el.puntos || 0), 0);
        
        if (finalCantidad === 0) {
          alert("La planilla debe contener al menos un elemento.");
          setEditingLoading(false);
          return;
        }
        finalNomenclaturas = JSON.stringify(editWeeklySchedule);
      } else {
        // Un solo tipo por solicitud; el administrador puede dictaminar las antiguas con varios tipos
        if (tiposConPuntos.length === 0 || (tiposConPuntos.length > 1 && currentUser?.rol !== "ADMINISTRADOR")) {
          alert(tiposConPuntos.length === 0 ? "Indica la cantidad de puntos del tipo de elemento seleccionado." : "Elige un solo tipo de elemento para la solicitud.");
          setEditingLoading(false);
          return;
        }
        finalCantidad = Number(editCantidadTensados) || 1;
        // Vacío -> código generado para esa posición (ANC/ARR/PER según el tipo de la fila)
        const porDefecto = [
          ...codigosPara("Tensado", editConteo.Tensado ?? 0),
          ...codigosPara("Arriostre", editConteo.Arriostre ?? 0),
          ...codigosPara("Perno", editConteo.Perno ?? 0)
        ];
        const prefix = getElementPrefix(editTipoElemento);
        finalNomenclaturas = editNomenclaturasInputs
          .map((s) => s.trim())
          .map((s, idx) => {
            if (s) {
              if (isKnownPrefix(s)) {
                return s;
              }
              return `${prefix}-${s}`;
            }
            return porDefecto[idx] ?? `${prefix}-${idx + 1}`;
          })
          .join(", ");
      }
    }

    try {
      await apiUpdateSolicitud(editingRequest.id, {
        nombre_obra: editNombreObra.trim(),
        fecha_tentativa: isWeeklySubItem ? editingFlatItem.parentRequest.fecha_tentativa : editFechaTentativa.trim(),
        hora_tentativa: isWeeklySubItem ? editingFlatItem.parentRequest.hora_tentativa : editHoraTentativa.trim(),
        cantidad_tensados: finalCantidad,
        puntos_anclaje: editConteo.Tensado ?? 0,
        puntos_arrioste: editConteo.Arriostre ?? 0,
        puntos_perno: editConteo.Perno ?? 0,
        nomenclaturas: finalNomenclaturas,
        fecha_hora_definitiva: editFechaHoraDefinitiva ? editFechaHoraDefinitiva.trim() : null,
        notas_admin: editNotasAdmin ? editNotasAdmin.trim() : null,
        estado: finalEstado,
        tipo_elemento: isWeeklySubItem ? editingFlatItem.parentRequest.tipo_elemento : editTipoElemento,
        tipo_programacion: finalTipoProgramacion,
      });

      alert("¡Programación de tensado actualizada exitosamente!");
      setEditingRequest(null);
      setEditingFlatItem(null);
      if (currentUser?.rol === "CLIENTE") {
        fetchClientHistory();
      } else {
        fetchAdminRequests();
      }
      fetchBackendState();
    } catch (err: any) {
      alert("Error al actualizar la programación: " + err.message);
    } finally {
      setEditingLoading(false);
    }
  };

  // Función para exportar a Excel (.xlsx) con desglose por punto de tensado en filas individuales
  const handleExportToCSV = async (requestsToExport: any[]) => {
    if (!puede(currentUser?.permisos, MODULOS.PLANILLA, "EXPORTAR")) return alert("Sin permiso para exportar.");
    const headers = [
      "ID Solicitud",
      "Cliente/Representante",
      "Empresa Constructora",
      "Proyecto/Obra",
      "Fecha Planificada",
      "Hora Planificada",
      "Punto Nro",
      "Código Nomenclatura",
      "Estado Técnico",
      "Fecha/Hora Asistencia ITO",
      "Notas del Inspector"
    ];
    
    const filas: Celda[][] = [];
    
    requestsToExport.forEach(item => {
      const nomenclaturasStr = (item.nomenclaturas || "").trim();
      
      // Si la programación es semanal (Semana Completa) y contiene JSON
      if (item.tipo_programacion === "Semana Completa" && (nomenclaturasStr.startsWith("[") || nomenclaturasStr.startsWith("{"))) {
        try {
          const parsed = JSON.parse(nomenclaturasStr);
          if (Array.isArray(parsed)) {
            // Nuevo formato de lista plana
            parsed.forEach((el: any) => {
              const elNomsStr = el.nomenclaturas || "";
              let elPuntosArray = elNomsStr.split(",").map((p: string) => p.trim()).filter((p: string) => p.length > 0);
              const totalElPuntos = Number(el.puntos) || 1;
              if (elPuntosArray.length === 0) {
                for (let i = 1; i <= totalElPuntos; i++) {
                  elPuntosArray.push(`${el.tipo || "Anclaje"} #${i}`);
                }
              } else if (elPuntosArray.length < totalElPuntos) {
                const diff = totalElPuntos - elPuntosArray.length;
                const startLen = elPuntosArray.length;
                for (let i = 1; i <= diff; i++) {
                  elPuntosArray.push(`${el.tipo || "Anclaje"} #${startLen + i}`);
                }
              }
              
              elPuntosArray.forEach((puntoNom: string, index: number) => {
                const row = [
                  item.id,
                  (item.nombre_cliente || currentUser?.nombre || ""),
                  (item.empresa_cliente || ""), // MODIFICADO: el Excel lleva la empresa de cada cliente
                  (item.nombre_obra || ""),
                  el.fecha || item.fecha_tentativa,
                  el.hora || item.hora_tentativa,
                  index + 1,
                  puntoNom,
                  el.estado || item.estado,
                  item.fecha_hora_definitiva ? item.fecha_hora_definitiva : "Pendiente de dictamen",
                  (item.notas_admin || "")
                ];
                filas.push(row);
              });
            });
            return;
          } else {
            // Formato antiguo de objeto por día
            const days = ["Lunes", "Martes", "Miércoles", "Jueves", "Viernes", "Sábado", "Domingo"];
            days.forEach(day => {
              const list = parsed[day] || [];
              list.forEach((el: any) => {
                const elNomsStr = el.nomenclaturas || "";
                let elPuntosArray = elNomsStr.split(",").map((p: string) => p.trim()).filter((p: string) => p.length > 0);
                const totalElPuntos = Number(el.puntos) || 1;
                if (elPuntosArray.length === 0) {
                  for (let i = 1; i <= totalElPuntos; i++) {
                    elPuntosArray.push(`${el.tipo || "Anclaje"} #${i}`);
                  }
                } else if (elPuntosArray.length < totalElPuntos) {
                  const diff = totalElPuntos - elPuntosArray.length;
                  const startLen = elPuntosArray.length;
                  for (let i = 1; i <= diff; i++) {
                    elPuntosArray.push(`${el.tipo || "Anclaje"} #${startLen + i}`);
                  }
                }
                
                elPuntosArray.forEach((puntoNom: string, index: number) => {
                  const row = [
                    item.id,
                    (item.nombre_cliente || currentUser?.nombre || ""),
                    (item.empresa_cliente || ""), // MODIFICADO: el Excel lleva la empresa de cada cliente
                    (item.nombre_obra || ""),
                    item.fecha_tentativa,
                    `${day} - ${el.hora || "08:00"}`,
                    index + 1,
                    puntoNom,
                    el.estado || item.estado,
                    item.fecha_hora_definitiva ? item.fecha_hora_definitiva : "Pendiente de dictamen",
                    (item.notas_admin || "")
                  ];
                  filas.push(row);
                });
              });
            });
            return;
          }
        } catch (e) {
          console.error("Error parsing weekly schedule for Excel export", e);
        }
      }

      // Comportamiento por defecto / Día único
      let puntosArray = nomenclaturasStr
        .split(",")
        .map((p: string) => p.trim())
        .filter((p: string) => p.length > 0);
      
      const totalPuntos = Number(item.cantidad_tensados) || 1;
      
      // Si la cantidad declarada es mayor que las nomenclaturas escritas, rellenamos con etiquetas secuenciales
      if (puntosArray.length === 0) {
        for (let i = 1; i <= totalPuntos; i++) {
          puntosArray.push(`Punto #${i}`);
        }
      } else if (puntosArray.length < totalPuntos) {
        const diff = totalPuntos - puntosArray.length;
        const startLen = puntosArray.length;
        for (let i = 1; i <= diff; i++) {
          puntosArray.push(`Punto #${startLen + i}`);
        }
      }
      
      // Escribir una fila para cada punto de tensión individual
      puntosArray.forEach((puntoNom: string, index: number) => {
        const row = [
          item.id,
          (item.nombre_cliente || currentUser?.nombre || ""),
          (item.empresa_cliente || ""), // MODIFICADO: el Excel lleva la empresa de cada cliente
          (item.nombre_obra || ""),
          item.fecha_tentativa,
          item.hora_tentativa,
          index + 1,
          puntoNom,
          item.estado,
          item.fecha_hora_definitiva ? item.fecha_hora_definitiva : "Pendiente de dictamen",
          (item.notas_admin || "")
        ];
        filas.push(row);
      });
    });
    
    descargarXlsx(`desglose_tensados_${new Date().toISOString().slice(0, 10)}.xlsx`, "Tensados", headers, filas);
  };

  // Helper para verificar la cercanía de fechas (Cercanía de 48 horas / Día hoy simulado = 2026-06-25)
  const getHoursToScheduled = (fecha: string, hora: string) => {
    try {
      const referenceDate = new Date(); // Momento actual
      const itemDate = new Date(`${fecha}T${hora}`);
      const diffMs = itemDate.getTime() - referenceDate.getTime();
      return diffMs / (1000 * 60 * 60);
    } catch (e) {
      return 999;
    }
  };

  // Cargar estado de backend al iniciar
  useEffect(() => {
    fetchBackendState();
  }, [currentUser]);

  // Sincronizar por defecto el tab seleccionado de acuerdo al rol
  useEffect(() => {
    if (currentUser) {
      // Primera pestaña permitida por sus módulos ("" si no tiene ninguna)
      setActiveTab(pestanasPermitidas(currentUser.permisos)[0] ?? "");
      if (currentUser?.rol === "CLIENTE") {
        fetchClientHistory();
        fetchNotificaciones();
        
        // Inicializar nombreObra con la primera obra asignada si existe
        if (currentUser?.obras_asignadas && currentUser.obras_asignadas.length > 0) {
          setNombreObra(currentUser.obras_asignadas[0]);
        }
      } else {
        fetchAdminRequests();
        fetchPendingUsers();
        fetchAdminClients();
      }
    } else {
      setActiveTab("");
    }
  }, [currentUser]);

  // Nunca mostrar una pestaña sin permiso VER (por ejemplo, tras una acción que cambia de pestaña)
  useEffect(() => {
    if (!currentUser || !activeTab) return;
    const permitidas = pestanasPermitidas(currentUser.permisos);
    if (!permitidas.includes(activeTab)) setActiveTab(permitidas[0] ?? "");
  }, [activeTab, currentUser]);

  // Obras disponibles para asignar a clientes (al abrir la pestaña de clientes)
  useEffect(() => {
    if (currentUser?.rol === "ADMINISTRADOR" && activeTab === "clientes") {
      fetchObrasDisponibles();
    }
  }, [activeTab, currentUser]);

  // Habilitar sincronización en tiempo real mediante sondeo (polling de fondo cada 8s)
  useEffect(() => {
    if (!currentUser) return;
    
    const refresh = () => {
      if (document.hidden) return;
      if (currentUser?.rol === "CLIENTE") {
        fetchClientHistory();
        fetchNotificaciones();
      } else {
        fetchAdminRequests();
        fetchPendingUsers();
        fetchAdminClients();
      }
    };
    const interval = setInterval(refresh, 8000);
    document.addEventListener("visibilitychange", refresh);
    window.addEventListener("refresh-mobile",refresh);
    return () => { clearInterval(interval); document.removeEventListener("visibilitychange", refresh); window.removeEventListener("refresh-mobile",refresh); };
  }, [currentUser,activeTab]);

  const fetchBackendState = async () => {
    if (!MOSTRAR_FUNCIONES_LEGACY) return;
    setRefreshStateLoading(true);
    try {
      const data = await apiGetDbState();
      setBackendState(data);
    } catch (e) {
      console.warn("No se pudo conectar con la API:", e);
    } finally {
      setRefreshStateLoading(false);
    }
  };

  const runDiagnostics = async () => {
    if (!MOSTRAR_FUNCIONES_LEGACY) return;
    setDiagnosticsLoading(true);
    setShowDiagnosticsModal(true);
    try {
      const data = await apiGetDbDiagnostics();
      setDbDiagnostics(data);
    } catch (e: any) {
      setDbDiagnostics({
        configured: false,
        diagnosis: `Error al ejecutar diagnóstico de la API: ${e.message}`
      });
    } finally {
      setDiagnosticsLoading(false);
    }
  };

  const fetchPendingUsers = async () => {
    setPendingUsersLoading(true);
    try {
      const data = await apiGetPendingUsers();
      setPendingUsers(data);
    } catch (e) {
      console.error("Error al buscar usuarios pendientes :", e);
    } finally {
      setPendingUsersLoading(false);
    }
  };

  const handleApproveUser = async (userId: number, nombre: string) => {
    if (!puede(currentUser?.permisos, MODULOS.CLIENTES, "EDITAR")) {
      alert("No tienes permiso para activar clientes (Gestión de Clientes: EDITAR).");
      return;
    }
    setActivatingUserId(userId);
    try {
      await apiActivateUser(userId);
      alert(`¡Cliente "${nombre}" activado con éxito!`);
      fetchPendingUsers();
      fetchBackendState();
    } catch (e: any) {
      alert(e.message || "No se pudo activar al usuario.");
    } finally {
      setActivatingUserId(null);
    }
  };

  const handleRegisterSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!regNombre.trim() || !regEmpresa.trim() || !regCorreo.trim() || !regContrasena.trim()) {
      setRegError("Completar todos los campos.");
      return;
    }
    setRegCargando(true);
    setRegError("");
    setRegSuccess("");
    try {
      await apiRegisterUser({
        nombre: regNombre.trim(),
        empresa: regEmpresa.trim(),
        correo: regCorreo.trim(),
        contrasena: regContrasena,
      });
      setRegSuccess("¡Registro exitoso! Tu cuenta está en estado PENDIENTE de aprobación por el inspector de obra.");
      setRegNombre("");
      setRegEmpresa("");
      setRegCorreo("");
      setRegContrasena("");
            // Rellenar login
      setEmail(regCorreo);
      setPassword(regContrasena);
    } catch (err: any) {
      setRegError(err.message || "No se pudo realizar el registro.");
    } finally {
      setRegCargando(false);
    }
  };

  const fetchClientHistory = async () => {
    if (!currentUser) return;
    setClientHistLoading(true);
    try {
      const [data] = await Promise.all([
        apiGetClientSolicitudes(currentUser.id),
        apiSincronizarNotificacionesLeidas(currentUser.id)
      ]);
      const normalized = data.map((item: any) => ({
        ...item,
        fecha_tentativa: item.fecha_tentativa ? item.fecha_tentativa.substring(0, 10) : ""
      }));
      setClientHistory(normalized);
      const notifs = construirNotificaciones(normalized);
      setNotificaciones(notifs);
      setUnreadNotifCount(notifs.filter((n) => !n.leida).length);
      setNotifVersion((v) => v + 1);
    } catch (e) {
      console.error(e);
    } finally {
      setClientHistLoading(false);
    }
  };

  const fetchNotificaciones = async () => {
    if (!MOSTRAR_FUNCIONES_LEGACY) return;
    if (!currentUser) return;
    try {
      const data = await apiGetClientNotificaciones(currentUser.id);
      setNotificaciones(data);
      const unread = data.filter((n: any) => !n.leida).length;
      setUnreadNotifCount(unread);
    } catch (e) {
      console.error("Error al obtener notificaciones:", e);
    }
  };

  const syncNotificacionesFromHistory = () => {
    const notifs = construirNotificaciones(clientHistory);
    setNotificaciones(notifs);
    setUnreadNotifCount(notifs.filter((n) => !n.leida).length);
    setNotifVersion((v) => v + 1);
  };

  // Las notificaciones salen de las solicitudes: marcar como leída guarda en servidor y respaldo local
  const markNotificationAsRead = (notifId: number) => {
    const solicitud = clientHistory.find((s) => s.id === notifId);
    if (!solicitud) return;
    void apiMarcarNotificacionLeida(solicitud);
    syncNotificacionesFromHistory();
  };

  const fetchAdminClients = async () => {
    try {
      setClientsLoading(true);
      const data = await apiGetAdminClients();
      setAdminClients(data);
    } catch (e) {
      console.error("Error al obtener clientes para el admin:", e);
    } finally {
      setClientsLoading(false);
    }
  };

  const handleCreateOrUpdateClient = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!clientNombre.trim() || !clientEmpresa.trim() || !clientCorreo.trim()) {
      alert("Por favor completa los campos requeridos: Nombre, Empresa y Correo.");
      return;
    }
    
    const isEditing = editingClient !== null;

    if (!puede(currentUser?.permisos, MODULOS.CLIENTES, isEditing ? "EDITAR" : "CREAR")) {
      alert(`No tienes permiso para ${isEditing ? "editar" : "crear"} clientes.`);
      return;
    }

    if (!isEditing && !clientContrasena.trim()) {
      alert("Por favor proporciona una contraseña para el nuevo cliente.");
      return;
    }

    try {
      const payload: any = {
        nombre: clientNombre.trim(),
        empresa: clientEmpresa.trim(),
        correo: clientCorreo.trim(),
        obras_asignadas: clientObras
      };
      if (clientContrasena.trim()) {
        payload.contrasena = clientContrasena;
      }

      const guardado = await apiSaveAdminClient(payload, isEditing ? editingClient.id : null);
      await apiSyncObrasCliente(guardado.id, clientObras);

      alert(isEditing ? "¡Cliente actualizado correctamente!" : "¡Cliente creado de forma manual correctamente!");
      setClientNombre("");
      setClientEmpresa("");
      setClientCorreo("");
      setClientContrasena("");
            setClientObras([]);
      setEditingClient(null);
      fetchAdminClients();
    } catch (e: any) {
      alert("Error: " + e.message);
    }
  };

  const handleStartEditClient = (client: any) => {
    setEditingClient(client);
    setClientNombre(client.nombre || "");
    setClientEmpresa(client.empresa || "");
    setClientCorreo(client.correo || "");
    setClientContrasena("");
    
    setClientObras([]);
    apiGetObrasDeCliente(client.id)
      .then((ids) => setClientObras(ids))
      .catch((e) => alert("No se pudieron cargar las obras del cliente: " + e.message));
  };

  const fetchObrasDisponibles = async () => {
    try {
      setObrasDisponibles(await apiGetObrasDisponibles());
    } catch (e: any) {
      console.error("No se pudieron cargar las obras:", e);
    }
  };

  const toggleObraCliente = (obraId: number) => {
    setClientObras((prev) => (prev.includes(obraId) ? prev.filter((id) => id !== obraId) : [...prev, obraId]));
  };

  const fetchAdminRequests = async () => {
    setAdminLoading(true);
    try {
      const data = await apiGetAdminSolicitudesAll();
      const normalized = data.map((item: any) => ({
        ...item,
        fecha_tentativa: item.fecha_tentativa ? item.fecha_tentativa.substring(0, 10) : ""
      }));
      setAdminRequests(normalized);
    } catch (e) {
      console.error("Error al obtener solicitudes para admin :", e);
    } finally {
      setAdminLoading(false);
    }
  };

  // Inicio de Sesión
  const handleLoginSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setLoginLoading(true);
    setLoginError("");
    try {
      const data = await apiLogin(email, password);
      setToken(data.token);
      setCurrentUser(data.usuario);
      setSidebarOpen(false);
      if (data?.usuario?.rol === "ADMINISTRADOR") {
        setActiveScreen("admin");
      } else {
        setActiveScreen("cliente");
      }
    } catch (err: any) {
      setLoginError(err.message || "Error al autenticar.");
    } finally {
      setLoginLoading(false);
    }
  };

  useEffect(() => {
    window.addEventListener("session-expired", handleLogout);
    return () => window.removeEventListener("session-expired", handleLogout);
  }, []);

  const handleLogout = () => {
    apiLogout();
    setSidebarOpen(false);
    setCurrentUser(null);
    setToken("");
    setAdminSelected(null);
    setActiveScreen("login");
  };

  // Enviar el lote agrupado por hora al backend
  const handleSendGroupedSchedule = async () => {
    if (!puedeCrearSolicitud(currentUser?.permisos)) {
      alert("No tienes permiso para crear solicitudes.");
      return;
    }
    if (!nombreObra.trim()) {
      alert("Por favor ingresa un nombre para la obra.");
      return;
    }

    let cant = 0;
    let nomConcat: string | string[] = "";

    if (tipoProgramacion === "Semana Completa") {
      // Calcular puntos totales de la planilla personalizada
      const totalPoints = customElementsList.reduce((acc, el) => acc + Number(el.puntos || 0), 0);

      if (totalPoints <= 0) {
        alert("Debes añadir al menos un elemento a tu planilla de programación personalizada.");
        return;
      }

      cant = totalPoints;
      nomConcat = JSON.stringify(customElementsList);
    } else {
      const nActivo = cantidadesPorTipo[tipoElemento] ?? 0;
      cant = nActivo;
      if (cant <= 0) {
        alert("Indica la cantidad de puntos del tipo de elemento seleccionado.");
        return;
      }
      // Arreglo de textos solo para el tipo seleccionado: lo editado o el código generado si quedó vacío
      nomConcat = codigosEditablesPara(tipoElemento, nActivo, codigosEditados[tipoElemento]).map(
        (c, i) => c.trim() || `${getElementPrefix(tipoElemento)}-${i + 1}`
      );
    }

    setSendingSchedule(true);

    // Planilla: cada elemento (tipo, puntos, fecha, hora, códigos) se registra como una solicitud propia
    if (tipoProgramacion === "Semana Completa") {
      const enviados: string[] = [];
      try {
        for (const el of customElementsList) {
          await apiCreateSolicitud({
            cliente_id: currentUser.id,
            nombre_obra: nombreObra.trim(),
            fecha_tentativa: el.fecha,
            hora_tentativa: el.hora,
            cantidad_tensados: Number(el.puntos) || 0,
            // Cantidades por tipo (anclajes, arriostres, pernos) cuando el elemento las tiene
            ...(el.conteo
              ? {
                  puntos_anclaje: el.conteo.Tensado ?? 0,
                  puntos_arrioste: el.conteo.Arriostre ?? 0,
                  puntos_perno: el.conteo.Perno ?? 0
                }
              : {}),
            tipo_elemento: el.tipo,
            nomenclaturas: el.nomenclaturas || "",
            tipo_programacion: "Día Único"
          });
          enviados.push(el.id);
        }
        alert(`¡Planilla registrada con éxito!\n${enviados.length} solicitudes, ${cant} puntos en total.`);
        setCustomElementsList([]);
        fetchClientHistory();
        fetchBackendState();
      } catch (e: any) {
        // Se quitan de la planilla los que ya se registraron, para no duplicarlos al reintentar
        setCustomElementsList((prev: any[]) => prev.filter((el) => !enviados.includes(el.id)));
        if (enviados.length > 0) {
          fetchClientHistory();
          fetchBackendState();
        }
        alert(
          `Error al registrar la planilla: ${e.message}` +
            (enviados.length > 0 ? `\nSe registraron ${enviados.length} elemento(s); en la planilla quedan los pendientes.` : "")
        );
      } finally {
        setSendingSchedule(false);
      }
      return;
    }

    try {
      const nActivo = cantidadesPorTipo[tipoElemento] ?? 0;
      await apiCreateSolicitud({
        cliente_id: currentUser.id,
        nombre_obra: nombreObra.trim(),
        fecha_tentativa: fechaTentativa.trim(),
        hora_tentativa: horaTentativa.trim(),
        cantidad_tensados: cant,
        puntos_anclaje: tipoElemento === "Tensado" ? nActivo : 0,
        puntos_arrioste: tipoElemento === "Arriostre" ? nActivo : 0,
        puntos_perno: tipoElemento === "Perno" ? nActivo : 0,
        nomenclaturas: nomConcat,
        tipo_elemento: tipoProgramacion === "Semana Completa" ? "Varios (Planilla)" : tipoElemento,
        tipo_programacion: tipoProgramacion,
      });

      if (tipoProgramacion === "Semana Completa") {
        alert(`¡Planilla de programación personalizada registrada con éxito!\nTotal puntos programados: ${cant} pts.`);
        // Resetear borrador
        setCustomElementsList([]);
      } else {
        alert(`¡Bloque de programación registrado con éxito!\nNomenclaturas: "${Array.isArray(nomConcat) ? nomConcat.join(", ") : nomConcat}".`);
      }

      setNombreObra(currentUser?.obras_asignadas?.[0] || "Torre Mirador - Losa Nivel 4");
      setCantidadesPorTipo({ Tensado: 0, Arriostre: 0, Perno: 0 });
      setCodigosEditados({});
      fetchClientHistory();
      fetchBackendState();
    } catch (e: any) {
      alert("Error al registrar solicitud: " + e.message);
    } finally {
      setSendingSchedule(false);
    }
  };

  // Seleccionar bloque para dictamen
  const handleAdminSelect = (reqItem: any) => {
    setAdminSelected(reqItem);
    setAdminStatus(reqItem.estado === "PENDIENTE" ? "APROBADO" : reqItem.estado);
    
    // Por defecto, inicializar con la fecha y hora tentativas del cliente
    let defaultDate = reqItem.fecha_tentativa ? reqItem.fecha_tentativa.substring(0, 10) : "";
    let defaultTime = reqItem.hora_tentativa || "08:00";
    
    // Si ya existe un dictamen definitivo guardado, usarlo con prioridad
    const savedDefDateTime = reqItem.parentRequest?.fecha_hora_definitiva || reqItem.fecha_hora_definitiva;
    if (savedDefDateTime) {
      if (savedDefDateTime.includes(" ")) {
        const parts = savedDefDateTime.split(" ");
        if (parts[0]) defaultDate = parts[0].substring(0, 10);
        if (parts[1]) defaultTime = parts[1].substring(0, 5); // HH:MM
      } else if (savedDefDateTime.includes("T")) {
        const parts = savedDefDateTime.split("T");
        if (parts[0]) defaultDate = parts[0].substring(0, 10);
        if (parts[1]) defaultTime = parts[1].substring(0, 5);
      }
    }

    setAdminDateDefinitiva(defaultDate);
    setAdminTimeDefinitiva(defaultTime);
    setAdminDateTime(savedDefDateTime || `${defaultDate} ${defaultTime}:00`);
    setAdminNotas(reqItem.parentRequest?.notas_admin || reqItem.notas_admin || "");
  };

  // Guardar dictamen técnico del bloque completo (o elemento individual)
  const handleRevertirAprobacion = async () => {
    if (!adminSelected) return;
    if (!puede(currentUser?.permisos, MODULOS.BANDEJA, "EDITAR")) {
      alert("No tienes permiso para revertir aprobaciones (Bandeja Recibidos: EDITAR).");
      return;
    }
    if (!window.confirm("¿Revertir la aprobación? La solicitud volverá a PENDIENTE y el cliente recibirá un aviso.")) return;
    setSubmittingDictum(true);
    try {
      await apiRevertirAprobacion(adminSelected.parentId ?? adminSelected.id, adminNotas);
      alert("La aprobación fue revertida. La solicitud quedó PENDIENTE.");
      setAdminSelected(null);
      fetchAdminRequests();
    } catch (e: any) {
      alert("Error al revertir la aprobación: " + e.message);
    } finally {
      setSubmittingDictum(false);
    }
  };

  const handleAdminSubmitDictum = async () => {
    if (!adminSelected) return;
    if (!puedeDictaminar(currentUser?.permisos, adminStatus)) {
      alert(`No tienes permiso para dejar la solicitud como ${adminStatus}.`);
      return;
    }

    setSubmittingDictum(true);
    try {
      let url = "";
      let payload: any = {};

      const combinedDateTime = `${adminDateDefinitiva || adminSelected.fecha_tentativa || ""} ${adminTimeDefinitiva || adminSelected.hora_tentativa || "08:00"}:00`;

      if (adminSelected.id && String(adminSelected.id).startsWith("weekly_")) {
        // Elemento individual de una programación semanal
        const parentReq = adminSelected.parentRequest;
        let updatedNomenclaturas = "";
        let finalParentStatus = parentReq.estado;

        const trimmedNoms = (parentReq.nomenclaturas || "").trim();
        if (trimmedNoms.startsWith("[")) {
          try {
            const list = JSON.parse(trimmedNoms);
            if (Array.isArray(list)) {
              const updatedList = list.map((el: any, idx: number) => {
                const targetSuffix = `_custom_${el.id || idx}`;
                const matchById = adminSelected.id.endsWith(targetSuffix);
                const matchByProps = el.tipo === adminSelected.tipo_elemento &&
                                     el.hora === adminSelected.hora_tentativa &&
                                     el.fecha === adminSelected.fecha_tentativa &&
                                     el.nomenclaturas === adminSelected.nomenclaturas;
                if (matchById || matchByProps) {
                  return { 
                    ...el, 
                    estado: adminStatus === "APROBADO" ? "APROBADO" : adminStatus === "RECHAZADO" ? "RECHAZADO" : adminStatus 
                  };
                }
                return el;
              });
              updatedNomenclaturas = JSON.stringify(updatedList);
              if (adminStatus === "APROBADO") {
                finalParentStatus = "ACEPTADO";
              }
            }
          } catch (e) {
            console.error("Error parsing new format list in dictamen", e);
            alert("Error al procesar la programación semanal.");
            setSubmittingDictum(false);
            return;
          }
        } else {
          const schedule = parseWeeklySchedule(parentReq.nomenclaturas);
          if (schedule && adminSelected.dayName) {
            schedule[adminSelected.dayName] = (schedule[adminSelected.dayName] || []).map((el: any) => {
              if (
                el.tipo === adminSelected.tipo_elemento &&
                el.hora === adminSelected.hora_tentativa &&
                el.nomenclaturas === adminSelected.nomenclaturas
              ) {
                return { 
                  ...el, 
                  estado: adminStatus === "APROBADO" ? "APROBADO" : adminStatus === "RECHAZADO" ? "RECHAZADO" : adminStatus 
                };
              }
              return el;
            });
            updatedNomenclaturas = JSON.stringify(schedule);
            
            if (adminStatus === "APROBADO") {
              finalParentStatus = "ACEPTADO";
            }
          } else {
            alert("Error al procesar la programación semanal.");
            setSubmittingDictum(false);
            return;
          }
        }

        await apiUpdateSolicitud(adminSelected.parentId, {
          nombre_obra: parentReq.nombre_obra,
          fecha_tentativa: parentReq.fecha_tentativa,
          hora_tentativa: parentReq.hora_tentativa,
          cantidad_tensados: parentReq.cantidad_tensados,
          nomenclaturas: updatedNomenclaturas,
          fecha_hora_definitiva: combinedDateTime || parentReq.fecha_hora_definitiva || `${adminSelected.fecha_tentativa} ${adminSelected.hora_tentativa}:00`,
          notas_admin: adminNotas || parentReq.notas_admin || "Dictamen desde la bandeja.",
          estado: finalParentStatus,
          tipo_elemento: parentReq.tipo_elemento,
          tipo_programacion: parentReq.tipo_programacion
        });
      } else {
        // Es una solicitud estándar de día único
        const reqId = adminSelected.parentId || adminSelected.id;
        await apiResponderSolicitud(reqId, {
          estado: adminStatus,
          fecha_hora_definitiva: combinedDateTime,
          notas_admin: adminNotas,
          nomenclaturas: adminSelected.nomenclaturas,
        });
      }

      alert("¡Dictamen del elemento individual aplicado perfectamente!");
      setAdminSelected(null);
      fetchAdminRequests();
      fetchBackendState();
    } catch (e: any) {
      alert("Error: " + e.message);
    } finally {
      setSubmittingDictum(false);
    }
  };

  // Colores de badges geométricos técnicos
  const renderBadgeHTML = (est: string) => {
    switch (est) {
      case "PENDIENTE":
        return (
          <span className="px-2 py-0.5 text-[10px] font-bold bg-amber-500/15 text-amber-400 border border-amber-500/30 rounded uppercase tracking-wider">
            PENDIENTE
          </span>
        );
      case "APROBADO":
      case "ACEPTADO":
        return (
          <span className="px-2 py-0.5 text-[10px] font-bold bg-emerald-500/15 text-emerald-400 border border-emerald-500/30 rounded uppercase tracking-wider">
            APROBADO
          </span>
        );
      case "RECHAZADO":
        return (
          <span className="px-2 py-0.5 text-[10px] font-bold bg-rose-500/15 text-rose-400 border border-rose-500/30 rounded uppercase tracking-wider">
            RECHAZADO
          </span>
        );
      case "PROPUESTA_ALTERNATIVA":
        return (
          <span className="px-2 py-0.5 text-[10px] font-bold bg-sky-500/15 text-sky-400 border border-sky-500/30 rounded uppercase tracking-wider">
            PROPUESTA ALT.
          </span>
        );
      default:
        return (
          <span className="px-2 py-0.5 text-[10px] font-bold bg-slate-500/15 text-slate-400 border border-slate-500/30 rounded uppercase tracking-wider">
            {est}
          </span>
        );
    }
  };

  // --- RENDERIZACIÓN DE COMPONENTES DE INTERFAZ WEB ---

  // 1. LOGIN / ACCESO UNIFICADO DE LOGÍSTICA
  const renderLogin = () => {
    return (
      <div className="w-full max-w-md bg-[#0d1527] border border-slate-800 rounded-2xl shadow-2xl p-6 md:p-8 space-y-6 text-left mx-auto my-auto">
        <div className="text-center space-y-2">
          <div className="w-12 h-12 bg-red-50 border border-red-200 text-red-600 rounded-2xl flex items-center justify-center text-xl font-black font-mono mx-auto shadow-sm">
            BJ
          </div>
          <h2 className="text-xl font-extrabold tracking-tight text-white font-mono uppercase">
            Ingreso al Sistema Web
          </h2>
          <p className="text-xs text-slate-400">
            Plataforma Profesional de Programación y Tensado de Anclajes
          </p>
        </div>

        {activeScreen === "registro" ? (
          // Vista de registro
          <form onSubmit={handleRegisterSubmit} className="space-y-4">
            <h3 className="text-xs font-bold text-amber-400 uppercase tracking-widest border-b border-slate-800 pb-1.5 font-mono">
              Formulario de Autoregistro de Constructoras
            </h3>

            {regSuccess && (
              <AlertBanner variant="success">✅ {regSuccess}</AlertBanner>
            )}

            {regError && (
              <AlertBanner variant="error">⚠️ {regError}</AlertBanner>
            )}

            <div className="space-y-1">
              <label className="text-[10px] font-bold text-slate-400 uppercase tracking-wider block">Nombre del Solicitante</label>
              <input
                type="text"
                required
                value={regNombre}
                onChange={(e) => setRegNombre(e.target.value)}
                className="w-full text-xs px-3 py-2 bg-[#090d16] border border-slate-700 text-white rounded-lg focus:outline-none focus:border-amber-400"
                placeholder="Ing. Carlos Mendoza"
              />
            </div>

            <div className="space-y-1">
              <label className="text-[10px] font-bold text-slate-400 uppercase tracking-wider block">Empresa</label>
              <input
                type="text"
                required
                value={regEmpresa}
                onChange={(e) => setRegEmpresa(e.target.value)}
                className="w-full text-xs px-3 py-2 bg-[#090d16] border border-slate-700 text-white rounded-lg focus:outline-none focus:border-amber-400"
                placeholder="Nombre de la empresa / constructora"
              />
            </div>

            <div className="space-y-1">
              <label className="text-[10px] font-bold text-slate-400 uppercase tracking-wider block">Correo Electrónico Corporativo</label>
              <input
                type="email"
                required
                value={regCorreo}
                onChange={(e) => setRegCorreo(e.target.value)}
                className="w-full text-xs px-3 py-2 bg-[#090d16] border border-slate-700 text-white rounded-lg focus:outline-none focus:border-amber-400 font-mono"
                placeholder="cmendoza@obrasciviles.cl"
              />
            </div>

            <div className="space-y-1">
              <label className="text-[10px] font-bold text-slate-400 uppercase tracking-wider block">Contraseña de Seguridad</label>
              <input
                type="password"
                required
                value={regContrasena}
                onChange={(e) => setRegContrasena(e.target.value)}
                className="w-full text-xs px-3 py-2 bg-[#090d16] border border-slate-700 text-white rounded-lg focus:outline-none focus:border-amber-400 font-mono"
                placeholder="Crea una contraseña fuerte"
              />
            </div>

            <button
              type="submit"
              disabled={regCargando}
              className="w-full py-2.5 bg-amber-400 hover:bg-amber-500 text-slate-950 font-black rounded-lg text-xs uppercase tracking-wider transition duration-150 cursor-pointer"
            >
              {regCargando ? "PROCESANDO SOLICITUD DE REGISTRO..." : "ENVIAR SOLICITUD DE CUENTA"}
            </button>

            <button
              type="button"
              onClick={() => {
                setActiveScreen("login");
                setRegError("");
                setRegSuccess("");
              }}
              className="w-full text-center text-xs text-slate-400 hover:text-white underline"
            >
              ➔ ¿Ya tienes una cuenta aprobada? Ingresa aquí
            </button>
          </form>
        ) : (
          // Vista de login normal
          <form onSubmit={handleLoginSubmit} className="space-y-4">
            {loginError && (
              <AlertBanner variant="error">⚠️ {loginError}</AlertBanner>
            )}

            <div className="space-y-1">
              <label className="text-[10px] font-bold text-slate-400 uppercase tracking-wider block">Usuario o Correo</label>
              <input
                type="text"
                autoComplete="username"
                required
                value={email}
                onChange={(e) => setEmail(e.target.value)}
                className="w-full text-xs px-3 py-2 bg-[#090d16] border border-slate-700 text-white rounded-lg focus:outline-none focus:border-amber-400 font-mono"
                placeholder="usuario o correo@empresa.com"
              />
            </div>

            <div className="space-y-1">
              <label className="text-[10px] font-bold text-slate-400 uppercase tracking-wider block">Contraseña</label>
              <input
                type="password"
                autoComplete="current-password"
                required
                value={password}
                onChange={(e) => setPassword(e.target.value)}
                className="w-full text-xs px-3 py-2 bg-[#090d16] border border-slate-700 text-white rounded-lg focus:outline-none focus:border-amber-400 font-mono"
                placeholder="******"
              />
            </div>

            <button
              type="submit"
              disabled={loginLoading}
              className="w-full py-2.5 bg-amber-400 hover:bg-amber-500 text-slate-950 font-black rounded-lg text-xs uppercase tracking-wider transition duration-150 cursor-pointer"
            >
              {loginLoading ? "VERIFICANDO CREDENCIALES..." : "INICIAR SESIÓN"}
            </button>

            <div className="border-t border-slate-800/80 pt-4 text-center space-y-3">
              <button
                type="button"
                onClick={() => {
                  setActiveScreen("registro");
                  setRegError("");
                  setRegSuccess("");
                }}
                className="text-xs text-amber-400 hover:text-amber-300 font-bold underline"
              >
                No tengo cuenta. Solicitar Autoregistro Técnico ➔
              </button>

              <div>
                <button
                  type="button"
                  onClick={runDiagnostics}
                  className="w-full py-2 bg-slate-900 hover:bg-slate-800 border border-slate-700 text-slate-300 font-mono rounded-lg text-[11px] flex items-center justify-center gap-1.5 transition cursor-pointer"
                >
                  <Database className="w-3.5 h-3.5 text-amber-400" />
                  Estado de Conexión con la API
                </button>
              </div>
            </div>
          </form>
        )}
      </div>
    );
  };

  // 2. PORTAL WEB DEL CLIENTE (Estructura Centrada y Elegante para Registro de Solicitudes)
  const renderClientWeb = () => {
    return (
      <ClientContent
        activeTab={activeTab}
        currentUser={currentUser!}
        nombreObra={nombreObra}
        setNombreObra={setNombreObra}
        tipoElemento={tipoElemento}
        setTipoElemento={handleSelectTipoElemento}
        cantidadTensados={cantidadTensados}
        setCantidadTensados={setCantidadTensados}
        cantidadesPorTipo={cantidadesPorTipo}
        setCantidadPorTipo={setCantidadPorTipo}
        codigosEditados={codigosEditados}
        setCodigosEditados={setCodigosEditados}
        fechaTentativa={fechaTentativa}
        setFechaTentativa={setFechaTentativa}
        horaTentativa={horaTentativa}
        setHoraTentativa={setHoraTentativa}
        tipoProgramacion={tipoProgramacion}
        setTipoProgramacion={setTipoProgramacion}
        handleSendGroupedSchedule={handleSendGroupedSchedule}
        sendingSchedule={sendingSchedule}
        clientHistory={clientHistory}
        clientHistLoading={clientHistLoading}
        fetchClientHistory={fetchClientHistory}
        handleStartEdit={handleStartEdit}
        notificaciones={notificaciones}
        unreadNotifCount={unreadNotifCount}
        markNotificationAsRead={markNotificationAsRead}
        notifVersion={notifVersion}
        onNovedadesDescartadas={syncNotificacionesFromHistory}
        weeklySchedule={weeklySchedule}
        setWeeklySchedule={setWeeklySchedule}
        dayDrafts={dayDrafts}
        setDayDrafts={setDayDrafts}
        customElementsList={customElementsList}
        setCustomElementsList={setCustomElementsList}
        customElementDraft={customElementDraft}
        setCustomElementDraft={setCustomElementDraft}
      />
    );
  };

  // 3. PORTAL CONTROL CENTRAL DEL ADMINISTRADOR (INSPECTOR DE TENSADOS)
  const renderAdminWeb = () => {
    if (activeTab === "obras") {
      return (
        <div className="w-full max-w-6xl min-w-0 mx-auto">
          <GestionObras permisos={currentUser?.permisos} />
        </div>
      );
    }
    return (
      <AdminContent
        activeTab={activeTab}
        adminRequests={adminRequests}
        filterDate={filterDate}
        setFilterDate={setFilterDate}
        calendarMonth={calendarMonth}
        calendarYear={calendarYear}
        calendarDays={calendarDays}
        handlePrevMonth={handlePrevMonth}
        handleNextMonth={handleNextMonth}
        getHoursToScheduled={getHoursToScheduled}
        adminSearchTerm={adminSearchTerm}
        setAdminSearchTerm={setAdminSearchTerm}
        adminStatusFilter={adminStatusFilter}
        setAdminStatusFilter={setAdminStatusFilter}
        adminSelected={adminSelected}
        setAdminSelected={setAdminSelected}
        handleAdminSelect={handleAdminSelect}
        adminStatus={adminStatus}
        setAdminStatus={setAdminStatus}
        adminDateTime={adminDateTime}
        setAdminDateTime={setAdminDateTime}
        adminDateDefinitiva={adminDateDefinitiva}
        setAdminDateDefinitiva={setAdminDateDefinitiva}
        adminTimeDefinitiva={adminTimeDefinitiva}
        setAdminTimeDefinitiva={setAdminTimeDefinitiva}
        adminNotas={adminNotas}
        setAdminNotas={setAdminNotas}
        handleAdminSubmitDictum={handleAdminSubmitDictum}
        handleRevertirAprobacion={handleRevertirAprobacion}
        submittingDictum={submittingDictum}
        filterGeneralDesde={filterGeneralDesde}
        setFilterGeneralDesde={setFilterGeneralDesde}
        filterGeneralHasta={filterGeneralHasta}
        setFilterGeneralHasta={setFilterGeneralHasta}
        handleExportToCSV={handleExportToCSV}
        pendingUsers={pendingUsers}
        activatingUserId={activatingUserId}
        handleApproveUser={handleApproveUser}
        adminClients={adminClients}
        clientNombre={clientNombre}
        setClientNombre={setClientNombre}
        clientEmpresa={clientEmpresa}
        setClientEmpresa={setClientEmpresa}
        clientCorreo={clientCorreo}
        setClientCorreo={setClientCorreo}
        clientContrasena={clientContrasena}
        setClientContrasena={setClientContrasena}
        clientObras={clientObras}
        setClientObras={setClientObras}
        obrasDisponibles={obrasDisponibles}
        toggleObraCliente={toggleObraCliente}
        handleCreateOrUpdateClient={handleCreateOrUpdateClient}
        editingClient={editingClient}
        setEditingClient={setEditingClient}
        handleStartEditClient={handleStartEditClient}
        handleStartEdit={handleStartEdit}
        currentUser={currentUser}
        fetchAdminRequests={fetchAdminRequests}
        fetchBackendState={fetchBackendState}
      />
    );
  };

  // 4. DIÁLOGO / MODAL DE EDICIÓN DE PROGRAMACIÓN (UNIVERSAL CON COMPORTAMIENTO BASADO EN ROL)
  const renderEditModal = () => {
    if (!editingRequest) return null;
    const isAdmin = currentUser?.rol === "ADMINISTRADOR";

    return (
      <div className="fixed inset-0 z-50 overflow-y-auto bg-black/80 flex items-center justify-center p-4 backdrop-blur-xs">
        <div className="w-full max-w-6xl bg-[#0d1527] border border-slate-700 rounded-2xl shadow-2xl p-6 text-left space-y-4">
          
          <div className="flex justify-between items-center border-b border-slate-800 pb-3">
            <div>
              <p className="text-[10px] font-mono text-amber-400 uppercase tracking-widest font-bold">EDICIÓN DE PROGRAMACIÓN DE TENSADO</p>
              <h3 className="text-base font-bold text-white font-mono">
                Modificar Registro ID No. {editingRequest.id}
              </h3>
            </div>
            <button
              type="button"
              onClick={() => { setEditingRequest(null); setEditingFlatItem(null); }}
              className="text-slate-400 hover:text-white font-bold text-lg p-1.5 hover:bg-slate-800 rounded-lg transition"
            >
              ✕
            </button>
          </div>

          <form onSubmit={handleSaveEdit} className="grid grid-cols-1 lg:grid-cols-12 gap-3 items-start text-xs">
            
            {/* Datos generales: una franja compacta */}
            <div className="grid grid-cols-1 md:grid-cols-4 gap-3 lg:col-span-12 p-4 bg-slate-900/60 rounded-xl border border-slate-800">
              <div className="md:col-span-2">
                <label className="text-[10px] font-bold text-slate-400 uppercase tracking-wider block mb-1">Proyecto u Obra</label>
                <input
                  type="text"
                  required
                  value={editNombreObra}
                  onChange={(e) => setEditNombreObra(e.target.value)}
                  className="w-full px-3 py-2 bg-[#090d16] border border-slate-700 text-white rounded-lg focus:outline-none focus:border-amber-400 font-sans"
                />
              </div>

              {/* -------------------------------------
                  MODIFICADO
                  Soluciona: se elige un tipo y su cantidad, en lugar de llenar los tres.
                  ------------------------------------- */}
              <div>
                <label className="text-[10px] font-bold text-slate-400 uppercase tracking-wider block mb-1">Tipo de Elemento</label>
                <select
                  disabled={editTipoProgramacion === "Semana Completa"}
                  value={editTipoActivo}
                  onChange={(e) => handleEditConteo(e.target.value, String(editConteo[e.target.value] ?? 0))}
                  className="w-full px-3 py-2 bg-[#090d16] border border-slate-700 text-white rounded-lg focus:outline-none focus:border-amber-400 font-mono font-bold disabled:opacity-50"
                >
                  {editTipoActivo === "" && <option value="" disabled>Varios tipos: elige uno</option>}
                  <option value="Tensado">Tensado de Anclajes</option>
                  <option value="Arriostre">Arriostre Estructural</option>
                  <option value="Perno">Perno de Anclaje</option>
                </select>
              </div>
              <div>
                <label className="text-[10px] font-bold text-slate-400 uppercase tracking-wider block mb-1">Cantidad</label>
                <input
                  type="number"
                  min="0"
                  max="100"
                  disabled={editTipoProgramacion === "Semana Completa" || editTipoActivo === ""}
                  value={String(editTipoActivo === "" ? tiposConPuntos.reduce((acc, t) => acc + editConteo[t], 0) : editConteo[editTipoActivo] ?? 0)}
                  onChange={(e) => handleEditConteo(editTipoActivo, e.target.value)}
                  className="w-full px-3 py-2 bg-[#090d16] border border-slate-700 text-white rounded-lg focus:outline-none focus:border-amber-400 font-mono font-bold disabled:opacity-50"
                />
              </div>
              {/* ------------------- FIN MODIFICACION ------------------- */}

              <div className="md:col-span-2">
                <label className="text-[10px] font-bold text-slate-400 uppercase tracking-wider block mb-1">Rango de Programación</label>
                <select
                  value={editTipoProgramacion}
                  onChange={(e) => setEditTipoProgramacion(e.target.value)}
                  className="w-full px-3 py-2 bg-[#090d16] border border-slate-700 text-white rounded-lg focus:outline-none focus:border-amber-400 font-mono font-bold"
                >
                  <option value="Día Único">Día Único (Bloque Específico)</option>
                  {MOSTRAR_SEMANA_COMPLETA && <option value="Semana Completa">Semana Completa (Lunes a Domingo)</option>}
                </select>
              </div>

              {editTipoProgramacion !== "Semana Completa" && (
                <>
                  <div>
                    <label className="text-[10px] font-bold text-slate-400 uppercase tracking-wider block mb-1">Fecha de Planificación</label>
                    <input
                      type="date"
                      required
                      value={editFechaTentativa}
                      onChange={(e) => setEditFechaTentativa(e.target.value)}
                      className="w-full px-3 py-2 bg-[#090d16] border border-slate-700 text-white rounded-lg focus:outline-none focus:border-amber-400 font-mono"
                    />
                  </div>

                  <div>
                    <label className="text-[10px] font-bold text-slate-400 uppercase tracking-wider block mb-1">Hora de Planificación</label>
                    <input
                      type="time"
                      required
                      value={editHoraTentativa}
                      onChange={(e) => setEditHoraTentativa(e.target.value)}
                      className="w-full px-3 py-2 bg-[#090d16] border border-slate-700 text-white rounded-lg focus:outline-none focus:border-amber-400 font-mono"
                    />
                  </div>
                </>
              )}
            </div>

             {/* Planilla de Elementos en Edición */}
            {editTipoProgramacion === "Semana Completa" ? (
              <div className="p-4 bg-[#090d16] border border-slate-800 rounded-xl space-y-4 max-h-[480px] overflow-y-auto lg:col-span-7">
                <p className="text-xs font-bold text-amber-400 uppercase tracking-wider font-mono border-b border-slate-800 pb-2">
                  📅 Planilla de Elementos en este Lote
                </p>

                {/* Formulario para agregar elemento al lote en edición */}
                <div className="p-3.5 bg-slate-950/40 border border-slate-800 rounded-xl space-y-3">
                  <p className="text-[10px] font-bold text-slate-300 uppercase tracking-wider font-mono">
                    ➕ Añadir Elemento al Lote
                  </p>

                  <div className="grid grid-cols-2 gap-2.5">
                    <div>
                      <label className="text-[9px] font-mono text-slate-400 uppercase block font-bold mb-1">Tipo:</label>
                      <select
                        value={editCustomElementDraft.tipo}
                        onChange={(e) => {
                          const newTipo = e.target.value;
                          const prefix = getElementPrefix(newTipo);
                          const newNoms = Array.from({ length: editCustomElementDraft.puntos }, (_, i) => `${prefix}-${i + 1}`);
                          setEditCustomElementDraft((prev: any) => ({
                            ...prev,
                            tipo: newTipo,
                            nomenclaturas: newNoms
                          }));
                        }}
                        className="w-full bg-slate-950 border border-slate-800 text-[10px] text-slate-200 rounded px-2 py-1.5 font-mono focus:outline-none focus:border-amber-400 cursor-pointer"
                      >
                        <option value="Tensado">Tensado de Anclajes</option>
                        <option value="Perno">Perno de Anclaje</option>
                        <option value="Arriostre">Arriostre Estructural</option>
                      </select>
                    </div>

                    <div>
                      <label className="text-[9px] font-mono text-slate-400 uppercase block font-bold mb-1">Puntos:</label>
                      <input
                        type="number"
                        min="1"
                        max="50"
                        value={editCustomElementDraft.puntos}
                        onChange={(e) => {
                          const newPts = Math.max(1, Number(e.target.value) || 1);
                          const prefix = getElementPrefix(editCustomElementDraft.tipo);
                          const newNoms = Array.from({ length: newPts }, (_, i) => editCustomElementDraft.nomenclaturas[i] || `${prefix}-${i + 1}`);
                          setEditCustomElementDraft((prev: any) => ({
                            ...prev,
                            puntos: newPts,
                            nomenclaturas: newNoms
                          }));
                        }}
                        className="w-full bg-slate-950 border border-slate-800 text-[10px] text-slate-200 rounded px-2 py-1.5 font-mono focus:outline-none focus:border-amber-400 text-center font-bold"
                      />
                    </div>
                  </div>

                  <div className="grid grid-cols-2 gap-2.5">
                    <div>
                      <label className="text-[9px] font-mono text-slate-400 uppercase block font-bold mb-1">Fecha:</label>
                      <input
                        type="date"
                        value={editCustomElementDraft.fecha || editFechaTentativa}
                        onChange={(e) => {
                          setEditCustomElementDraft((prev: any) => ({
                            ...prev,
                            fecha: e.target.value
                          }));
                        }}
                        className="w-full bg-slate-950 border border-slate-800 text-[10px] text-slate-200 rounded px-2 py-1.5 font-mono focus:outline-none focus:border-amber-400"
                      />
                    </div>

                    <div>
                      <label className="text-[9px] font-mono text-slate-400 uppercase block font-bold mb-1">Hora:</label>
                      <input
                        type="time"
                        value={editCustomElementDraft.hora || editHoraTentativa}
                        onChange={(e) => {
                          setEditCustomElementDraft((prev: any) => ({
                            ...prev,
                            hora: e.target.value
                          }));
                        }}
                        className="w-full bg-slate-950 border border-slate-800 text-[10px] text-slate-200 rounded px-2 py-1.5 font-mono focus:outline-none focus:border-amber-400"
                      />
                    </div>
                  </div>

                  {/* Identificadores por Punto */}
                  <div className="p-2 bg-slate-950 border border-slate-800 rounded space-y-1">
                    <label className="text-[8px] font-mono text-slate-400 uppercase block font-bold">Identificadores por Punto ({editCustomElementDraft.puntos}):</label>
                    <div className="grid grid-cols-2 gap-1.5 max-h-[100px] overflow-y-auto pr-1">
                      {Array.from({ length: editCustomElementDraft.puntos }).map((_, idx) => {
                        const prefix = getElementPrefix(editCustomElementDraft.tipo);
                        const val = editCustomElementDraft.nomenclaturas[idx] || `${prefix}-${idx + 1}`;
                        return (
                          <div key={idx} className="flex items-center gap-1.5">
                            <span className="text-[9px] text-slate-500">#{idx + 1}:</span>
                            <input
                              type="text"
                              value={val}
                              onChange={(e) => {
                                const updatedNoms = [...editCustomElementDraft.nomenclaturas];
                                updatedNoms[idx] = e.target.value;
                                setEditCustomElementDraft((prev: any) => ({
                                  ...prev,
                                  nomenclaturas: updatedNoms
                                }));
                              }}
                              className="w-full text-[9px] px-1.5 py-0.5 bg-slate-950 border border-slate-800 text-slate-200 rounded font-mono focus:outline-none focus:border-amber-400"
                            />
                          </div>
                        );
                      })}
                    </div>
                  </div>

                  <button
                    type="button"
                    onClick={() => {
                      const tipoLabel = editCustomElementDraft.tipo === "Tensado" ? "Tensado de Anclajes" : editCustomElementDraft.tipo === "Perno" ? "Perno de Anclaje" : "Arriostre Estructural";
                      const prefix = getElementPrefix(editCustomElementDraft.tipo);
                      const nomenclaturasStr = editCustomElementDraft.nomenclaturas.map((n: string, i: number) => {
                        const trimmed = n.trim();
                        if (trimmed) {
                          if (isKnownPrefix(trimmed)) {
                            return trimmed;
                          }
                          return `${prefix}-${trimmed}`;
                        }
                        return `${prefix}-${i + 1}`;
                      }).join(", ");

                      const newItem = {
                        id: Math.random().toString(36).substring(2, 9),
                        tipo: tipoLabel,
                        puntos: editCustomElementDraft.puntos,
                        fecha: editCustomElementDraft.fecha || editFechaTentativa || new Date().toISOString().split("T")[0],
                        hora: editCustomElementDraft.hora || editHoraTentativa || "08:00",
                        nomenclaturas: nomenclaturasStr,
                        estado: "PENDIENTE"
                      };

                      setEditWeeklySchedule((prev: any[]) => [...(prev || []), newItem]);

                      // Reset draft points
                      setEditCustomElementDraft((prev: any) => ({
                        ...prev,
                        puntos: 4,
                        nomenclaturas: Array.from({ length: 4 }, (_, i) => `${prefix}-${i + 1}`)
                      }));
                    }}
                    className="w-full bg-[#1e293b] hover:bg-amber-400 hover:text-slate-950 text-slate-200 text-[10px] font-bold py-1.5 px-2 rounded-lg font-mono transition cursor-pointer flex justify-center items-center gap-1"
                  >
                    ➕ Añadir Elemento al Lote
                  </button>
                </div>

                {/* Lista de elementos en el Lote */}
                <div className="space-y-2 pt-2">
                  <p className="text-[10px] font-bold text-slate-400 uppercase tracking-wider font-mono">
                    📋 Elementos en este Lote ({editWeeklySchedule ? editWeeklySchedule.length : 0})
                  </p>
                  
                  <div className="space-y-1.5 max-h-[220px] overflow-y-auto pr-1">
                    {!editWeeklySchedule || editWeeklySchedule.length === 0 ? (
                      <p className="text-[10px] text-slate-500 italic py-4 text-center">No hay elementos en esta planilla.</p>
                    ) : (
                      editWeeklySchedule.map((el: any) => (
                        <div
                          key={el.id}
                          className="flex justify-between items-center bg-slate-950 p-2.5 rounded-lg border border-slate-900 text-[11px] font-mono"
                        >
                          <div className="text-left flex-grow mr-2 w-0">
                            <div className="flex justify-between items-center flex-wrap">
                              <span className="font-bold text-slate-300">{el.tipo}</span>
                              <span className="text-[10px] text-sky-400 font-bold shrink-0">⏰ {el.hora}</span>
                            </div>
                            <div className="text-[10px] text-slate-400 font-bold flex justify-between items-center">
                              <span>📅 {el.fecha}</span>
                              <span className="text-amber-400">{el.puntos} pts</span>
                            </div>
                            {el.nomenclaturas && (
                              <div className="text-[9px] text-slate-500 truncate" title={el.nomenclaturas}>IDs: {el.nomenclaturas}</div>
                            )}
                          </div>
                          <button
                            type="button"
                            onClick={() => {
                              setEditWeeklySchedule((prev: any[]) => prev.filter((item) => item.id !== el.id));
                            }}
                            className="p-1 hover:bg-rose-500/20 hover:text-rose-400 text-slate-500 rounded transition cursor-pointer shrink-0"
                            title="Eliminar elemento"
                          >
                            <Trash2 className="w-3.5 h-3.5" />
                          </button>
                        </div>
                      ))
                    )}
                  </div>
                </div>
              </div>
            ) : (
              /* Códigos técnicos por tipo (Edición) */
              <div className="p-4 bg-[#090d16] border border-slate-800 rounded-xl space-y-3 lg:col-span-7">
                <p className="text-[10px] font-bold text-amber-400 uppercase tracking-wider font-mono border-b border-slate-800 pb-2">
                  🏷️ Códigos técnicos generados ({(editConteo.Tensado ?? 0) + (editConteo.Arriostre ?? 0) + (editConteo.Perno ?? 0)})
                </p>
                {editingRequest?.resumen_tipos && (
                  <p className="text-[11px] text-slate-300 font-mono">Enviado: {editingRequest.resumen_tipos}</p>
                )}
                {[
                  { tipo: "Tensado", titulo: "Anclajes" },
                  { tipo: "Arriostre", titulo: "Arriostres" },
                  { tipo: "Perno", titulo: "Pernos" }
                ].filter(({ tipo }) => tipo === editTipoActivo || (editConteo[tipo] ?? 0) > 0).map(({ tipo, titulo }) => {
                  const n = editConteo[tipo] ?? 0;
                  // editNomenclaturasInputs va en orden Tensado, Arriostre, Perno
                  const offset = tipo === "Tensado" ? 0 : tipo === "Arriostre" ? (editConteo.Tensado ?? 0) : (editConteo.Tensado ?? 0) + (editConteo.Arriostre ?? 0);
                  const codigos = codigosPara(tipo, n);
                  return (
                    <div key={tipo} className="space-y-1.5">
                      <p className="text-[10px] font-mono text-slate-400 uppercase">
                        {titulo} ({n})
                      </p>
                      {codigos.length === 0 ? (
                        <p className="text-[11px] text-slate-600 italic font-sans">Sin puntos indicados.</p>
                      ) : (
                        <div className="grid grid-cols-2 sm:grid-cols-3 gap-1.5">
                          {codigos.map((codigo, idx) => (
                            <input
                              key={`${tipo}-${idx}`}
                              type="text"
                              value={editNomenclaturasInputs[offset + idx] ?? codigo}
                              onChange={(e) => {
                                const porDefecto = [
                                  ...codigosPara("Tensado", editConteo.Tensado ?? 0),
                                  ...codigosPara("Arriostre", editConteo.Arriostre ?? 0),
                                  ...codigosPara("Perno", editConteo.Perno ?? 0)
                                ];
                                const lista = porDefecto.map((d, i) => editNomenclaturasInputs[i] ?? d);
                                lista[offset + idx] = e.target.value;
                                setEditNomenclaturasInputs(lista);
                              }}
                              className="w-full px-2 py-1 bg-[#111827] border border-slate-700 rounded text-[11px] font-mono text-slate-200 focus:outline-none focus:border-amber-400"
                            />
                          ))}
                        </div>
                      )}
                    </div>
                  );
                })}
              </div>
            )}

            {/* Campos de Veredicto / Notas - Exclusivo del Inspector o editable si es administrador */}
            <div className="p-4 bg-slate-900/60 rounded-xl border border-slate-800 space-y-3 lg:col-span-5">
              <p className="text-[10px] font-bold text-amber-400 uppercase tracking-wider font-mono">
                ⚙️ Dictamen del Inspector de Obra {isAdmin ? "" : "(Solo de lectura para Clientes)"}
              </p>
              
              <div className="grid grid-cols-1 gap-3">
                {/* Selector de Estado */}
                <div>
                  <label className="text-[10px] font-bold text-slate-400 uppercase tracking-wider block mb-1">Estado de Aprobación</label>
                  <select
                    disabled={!isAdmin}
                    value={editEstado}
                    onChange={(e) => setEditEstado(e.target.value)}
                    className="w-full px-3 py-2 bg-[#090d16] border border-slate-700 text-white rounded-lg focus:outline-none focus:border-amber-400 font-mono cursor-pointer disabled:opacity-50"
                  >
                    <option value="PENDIENTE">PENDIENTE</option>
                    <option value="ACEPTADO">ACEPTADO</option>
                    <option value="RECHAZADO">RECHAZADO</option>

                  </select>
                </div>

                {/* Fecha y Hora Definitiva */}
                <div>
                  <label className="text-[10px] font-bold text-slate-400 uppercase tracking-wider block mb-1">Asistencia Confirmada (Fecha Hora)</label>
                  <input
                    type="text"
                    disabled={!isAdmin || editEstado === editingRequest?.estado || editEstado !== "ACEPTADO"}
                    value={editFechaHoraDefinitiva}
                    onChange={(e) => setEditFechaHoraDefinitiva(e.target.value)}
                    className="w-full px-3 py-2 bg-[#090d16] border border-slate-700 text-white rounded-lg focus:outline-none focus:border-amber-400 font-mono disabled:opacity-50"
                    placeholder="YYYY-MM-DD HH:MM:SS"
                  />
                </div>
              </div>

              {/* Notas del Admin */}
              <div>
                <label className="text-[10px] font-bold text-slate-400 uppercase tracking-wider block mb-1">Instrucciones / Notas Técnicas del Supervisor</label>
                <textarea
                  disabled={!isAdmin || editEstado === editingRequest?.estado}
                  rows={2}
                  value={editNotasAdmin}
                  onChange={(e) => setEditNotasAdmin(e.target.value)}
                  className="w-full px-3 py-2 bg-[#090d16] border border-slate-700 text-white rounded-lg focus:outline-none focus:border-amber-400 disabled:opacity-50"
                  placeholder="Notas e indicaciones obligatorias de la ITO..."
                />
              </div>
            </div>

            <div className="flex justify-end gap-3 pt-3 border-t border-slate-200 lg:col-span-12">
              <button
                type="button"
                onClick={() => { setEditingRequest(null); setEditingFlatItem(null); }}
                className="px-4 py-2 bg-slate-100 hover:bg-slate-200 text-slate-700 border border-slate-300 font-bold rounded-lg transition font-mono cursor-pointer"
              >
                Cancelar
              </button>
              <button
                type="submit"
                disabled={editingLoading}
                className="px-5 py-2 bg-amber-400 hover:bg-amber-500 text-slate-950 font-black rounded-lg transition font-mono flex items-center gap-1.5 cursor-pointer shadow-md"
              >
                {editingLoading ? (
                  <>
                    <RefreshCw className="w-3.5 h-3.5 animate-spin" /> GUARDANDO...
                  </>
                ) : (
                  <>
                    <Check className="w-4 h-4" /> GUARDAR CAMBIOS
                  </>
                )}
              </button>
            </div>

          </form>

        </div>
      </div>
    );
  };

  // --- RENDERING CENTRAL DE LA PLATAFORMA ---
  return (
    <div className="tensado-shell min-h-screen bg-[#f8fafc] text-slate-800 font-sans flex flex-col justify-between">
      
      {/* SECCIÓN CABECERA UNIFICADA (1 SOLA FILA LIMPIA MÓVIL) */}
      <header className="h-[58px] min-h-[58px] px-3 md:px-6 bg-gradient-to-r from-red-700 to-red-600 border-b border-red-800 flex flex-row items-center justify-between gap-2 shadow-md w-full max-w-full overflow-hidden">
        <div className="flex items-center gap-2.5 min-w-0 flex-1">
          {currentUser && (
            <button
              type="button"
              aria-label="Abrir menú"
              onClick={() => setSidebarOpen(!sidebarOpen)}
              className="md:hidden w-11 h-11 min-w-[44px] min-h-[44px] -ml-1.5 flex items-center justify-center text-white hover:bg-white/10 active:bg-white/20 rounded-xl shrink-0 focus:outline-none cursor-pointer"
            >
              <Menu className="w-5 h-5" />
            </button>
          )}

          <div className="w-8 h-8 shrink-0 bg-white text-red-600 rounded-lg flex items-center justify-center font-black text-sm shadow-sm font-mono logo-bj">
            BJ
          </div>

          <div className="min-w-0 flex-1">
            <h1 className="text-sm font-black tracking-wide text-white font-mono leading-tight truncate">
              Tensado
            </h1>
            <p className="text-[10px] text-red-100 font-sans leading-tight truncate">
              Batalla de Junín
            </p>
          </div>
        </div>

        <div className="shrink-0 flex items-center">
          <button
            type="button"
            onClick={runDiagnostics}
            className="h-8 px-2.5 bg-white/15 hover:bg-white/25 border border-white/25 text-white rounded-full flex items-center gap-1.5 text-[10px] font-mono font-bold tracking-wide shrink-0 cursor-pointer transition"
            title="Verificar estado de la API"
          >
            <span className="w-2 h-2 rounded-full bg-emerald-400 api-status-dot shrink-0"></span>
            <span>API</span>
          </button>
        </div>
      </header>

      {/* CUERPO CENTRAL RESPONSIVO WEB (DASHBOARD) */}
      <div className="flex-grow flex flex-col md:flex-row w-full max-w-full min-w-0 overflow-x-hidden px-4 md:px-8 xl:px-12 mx-auto">
        {currentUser && (
          <Sidebar
            currentUser={currentUser}
            activeTab={activeTab}
            setActiveTab={setActiveTab}
            sidebarOpen={sidebarOpen}
            setSidebarOpen={setSidebarOpen}
            adminRequests={adminRequests}
            pendingUsers={pendingUsers}
            unreadNotifCount={unreadNotifCount}
            handleLogout={handleLogout}
          />
        )}
        <main className="flex-grow min-w-0 w-full max-w-full p-4 md:p-8 flex flex-col justify-start">
          {!currentUser ? (
            renderLogin()
          ) : currentUser?.rol === "CLIENTE" ? (
            renderClientWeb()
          ) : (
            renderAdminWeb()
          )}
        </main>
      </div>

      {/* MODAL DE ESTADO Y DIAGNÓSTICO DE LA API */}
      {showDiagnosticsModal && (
        <div className="fixed inset-0 z-[10000] flex items-center justify-center bg-slate-950/80 backdrop-blur-sm p-4 animate-fade-in">
          <div className="bg-[#0f172a] border border-slate-700 rounded-2xl max-w-2xl w-full p-6 text-slate-100 shadow-2xl space-y-5 max-h-[90vh] overflow-y-auto">
            <div className="flex items-center justify-between border-b border-slate-800 pb-3">
              <div className="flex items-center gap-2.5">
                <div className="p-2 bg-amber-950/60 border border-amber-800 text-amber-400 rounded-lg">
                  <Database className="w-5 h-5" />
                </div>
                <div>
                  <h3 className="text-base font-bold text-white font-mono uppercase">Estado de la API</h3>
                  <p className="text-xs text-slate-400 break-all">{API_URL_LABEL}</p>
                </div>
              </div>
              <button
                onClick={() => setShowDiagnosticsModal(false)}
                className="text-slate-400 hover:text-white p-1 rounded-lg hover:bg-slate-800 transition"
              >
                ✕
              </button>
            </div>

            {diagnosticsLoading ? (
              <div className="py-12 text-center space-y-3">
                <RefreshCw className="w-8 h-8 text-amber-400 animate-spin mx-auto" />
                <p className="text-sm font-semibold text-slate-300">Consultando estado de la API...</p>
                              </div>
            ) : dbDiagnostics ? (
              <div className="space-y-4 text-xs font-mono">
                {/* Resumen del Diagnóstico */}
                <AlertBanner
                  variant={dbDiagnostics.configured === false ? "error" : "success"}
                  title={dbDiagnostics.configured === false ? "⚠️ NO SE PUDO CONECTAR CON LA API" : "✅ CONEXIÓN CON LA API ACTIVA"}
                  className="p-4"
                >
                  {dbDiagnostics.diagnosis}
                </AlertBanner>

                {/* Detalles de Configuración */}
                <div className="bg-slate-900/90 border border-slate-800 rounded-xl p-4 space-y-2">
                  <h4 className="text-[11px] font-bold text-slate-400 uppercase tracking-wider font-sans border-b border-slate-800 pb-1">
                    Configuración
                  </h4>
                  <div className="grid grid-cols-2 gap-2 text-[11px]">
                    <div className="col-span-2 break-all"><span className="text-slate-500">API URL:</span> <span className="text-white font-bold">{API_URL_LABEL}</span></div>
                    {dbDiagnostics.provider && (
                      <div><span className="text-slate-500">PROVEEDOR:</span> <span className="text-white font-bold">{dbDiagnostics.provider}</span></div>
                    )}
                    <div><span className="text-slate-500">LATENCIA:</span> <span className="text-emerald-400 font-bold">{dbDiagnostics.latencyMs ? `${dbDiagnostics.latencyMs} ms` : "-"}</span></div>
                  </div>
                </div>

                {/* Colecciones sincronizadas */}
                {dbDiagnostics.collections && (
                  <div className="bg-slate-900/90 border border-slate-800 rounded-xl p-4 space-y-2">
                    <h4 className="text-[11px] font-bold text-slate-400 uppercase tracking-wider font-sans border-b border-slate-800 pb-1">
                      Registros
                    </h4>
                    <div className="grid grid-cols-3 gap-3 text-center">
                      <div className="p-3 bg-slate-950/70 border border-slate-800 rounded-lg">
                        <p className="text-xl font-bold text-white">{dbDiagnostics.collections.usuarios ?? "-"}</p>
                        <p className="text-[10px] text-slate-400 uppercase tracking-wider mt-1">Usuarios</p>
                      </div>
                      <div className="p-3 bg-slate-950/70 border border-slate-800 rounded-lg">
                        <p className="text-xl font-bold text-amber-400">{dbDiagnostics.collections.solicitudes ?? "-"}</p>
                        <p className="text-[10px] text-slate-400 uppercase tracking-wider mt-1">Solicitudes</p>
                      </div>
                      <div className="p-3 bg-slate-950/70 border border-slate-800 rounded-lg">
                        <p className="text-xl font-bold text-blue-400">{dbDiagnostics.collections.notificaciones ?? "-"}</p>
                        <p className="text-[10px] text-slate-400 uppercase tracking-wider mt-1">Notificaciones</p>
                      </div>
                    </div>
                  </div>
                )}

                {/* Solución / Garantías */}
                {dbDiagnostics.solution && dbDiagnostics.solution.length > 0 && (
                  <div className="bg-emerald-950/30 border border-emerald-800/80 rounded-xl p-4 space-y-2">
                    <h4 className="text-[11px] font-bold text-emerald-400 uppercase tracking-wider font-sans">
                      Notas
                    </h4>
                    <ul className="list-disc list-inside space-y-1.5 text-[11px] text-emerald-200/90 leading-relaxed font-sans">
                      {dbDiagnostics.solution.map((sol: string, idx: number) => (
                        <li key={idx}>{sol}</li>
                      ))}
                    </ul>
                  </div>
                )}
              </div>
            ) : null}

            <div className="flex items-center justify-between pt-2 border-t border-slate-800">
              <button
                onClick={runDiagnostics}
                disabled={diagnosticsLoading}
                className="px-4 py-2 bg-amber-600 hover:bg-amber-700 text-white font-bold rounded-lg text-xs flex items-center gap-2 transition cursor-pointer"
              >
                <RefreshCw className={`w-3.5 h-3.5 ${diagnosticsLoading ? "animate-spin" : ""}`} />
                Actualizar Estado
              </button>
              <button
                onClick={() => setShowDiagnosticsModal(false)}
                className="px-4 py-2 bg-slate-800 hover:bg-slate-700 text-slate-300 font-bold rounded-lg text-xs transition cursor-pointer"
              >
                Cerrar
              </button>
            </div>
          </div>
        </div>
      )}

      {/* DIÁLOGO / MODAL DE EDICIÓN DE PROGRAMACIÓN (UNIVERSAL) */}
      {editingRequest && renderEditModal()}

      {/* TOAST DE NOTIFICACIÓN CUSTOMIZADO */}
      {toast && (
        <div 
          id="custom-toast-notification"
          className="fixed bottom-6 right-6 z-[9999] max-w-sm animate-fade-in-up"
        >
          <div className={`p-4 rounded-xl border flex items-start gap-3 shadow-2xl backdrop-blur-md transition-all duration-300 ${
            toast.type === "success" ? "bg-emerald-950/95 border-emerald-500/40 text-emerald-100" :
            toast.type === "error" ? "bg-rose-950/95 border-rose-500/40 text-rose-100" :
            toast.type === "warning" ? "bg-amber-950/95 border-amber-500/40 text-amber-100" :
            "bg-slate-900/95 border-slate-700 text-slate-100"
          }`}>
            <div className="mt-0.5 shrink-0">
              {toast.type === "success" && <CheckCircle2 className="w-5 h-5 text-emerald-400" />}
              {toast.type === "error" && <XCircle className="w-5 h-5 text-rose-400" />}
              {toast.type === "warning" && <AlertTriangle className="w-5 h-5 text-amber-400" />}
              {toast.type === "info" && <Info className="w-5 h-5 text-sky-400" />}
            </div>
            <div className="flex-grow min-w-0">
              <p className="text-xs font-semibold leading-relaxed font-sans text-left">
                {toast.message}
              </p>
            </div>
            <button
              onClick={() => setToast(null)}
              className="text-slate-400 hover:text-slate-200 text-sm font-bold leading-none p-1 hover:bg-slate-800/60 rounded transition shrink-0 cursor-pointer"
              title="Cerrar"
            >
              ✕
            </button>
          </div>
        </div>
      )}

      {/* PIE DE PÁGINA */}
      <footer className="bg-[#0d1527] border-t border-slate-800 px-6 py-4 text-center text-[10px] text-slate-500 font-mono space-y-1">
        <p>👨‍💻 Suite Tensado Batalla de Junín • Diseñado con rigurosa precisión estructural para obras civiles e inspecciones de anclajes.</p>
        <p>Sistema Web del Cliente & Panel Web de Inspectores • Servidor Cloud Run Conectado v1.1 © 2026</p>
      </footer>

    </div>
  );
}

// ==========================================
// COMPONENTES RE-INLINADOS (ARQUITECTURA MONOLÍTICA RECONSTITUIDA)
// ==========================================

export const renderBadgeHTML = (estado: string) => {
  if (["CANCELADA","EJECUTADA"].includes(estado)) return <span>{estado}</span>;
  switch (estado) {
    case "ACEPTADO":
    case "APROBADO":
      return (
        <span className="px-2 py-0.5 text-[9px] font-bold bg-emerald-500/15 text-emerald-400 border border-emerald-500/30 rounded uppercase font-mono tracking-wider">
          ACEPTADO
        </span>
      );
    case "RECHAZADO":
      return (
        <span className="px-2 py-0.5 text-[9px] font-bold bg-rose-500/15 text-rose-400 border border-rose-500/30 rounded uppercase font-mono tracking-wider">
          RECHAZADO
        </span>
      );
    case "PROPUESTA_ALTERNATIVA":
      return (
        <span className="px-2 py-0.5 text-[9px] font-bold bg-sky-500/15 text-sky-400 border border-sky-500/30 rounded uppercase font-mono tracking-wider">
          PROP. ALT.
        </span>
      );
    default:
      return (
        <span className="px-2 py-0.5 text-[9px] font-bold bg-amber-500/15 text-amber-400 border border-amber-400/30 rounded uppercase font-mono tracking-wider animate-pulse">
          PENDIENTE
        </span>
      );
  }
};

interface SidebarProps {
  currentUser: any;
  activeTab: string;
  setActiveTab: (tab: string) => void;
  sidebarOpen: boolean;
  setSidebarOpen: (open: boolean) => void;
  adminRequests: any[];
  pendingUsers: any[];
  unreadNotifCount: number;
  handleLogout: () => void;
}

export const Sidebar: React.FC<SidebarProps> = ({
  currentUser,
  activeTab,
  setActiveTab,
  sidebarOpen,
  setSidebarOpen,
  adminRequests,
  pendingUsers,
  unreadNotifCount,
  handleLogout
}) => {
  if (!currentUser) return null;
  const isClient = currentUser?.rol === "CLIENTE";

  const pendingRequestsCount = adminRequests.filter((s) => s.estado === "PENDIENTE").length;
  const pendingUsersCount = pendingUsers.length;

  return (
    <>
      {sidebarOpen && (
        <div
          onClick={() => setSidebarOpen(false)}
          aria-hidden="true"
          className="fixed inset-0 z-30 bg-[rgba(0,0,0,0.45)] md:hidden"
        />
      )}
      <aside
        id="app-sidebar"
        className={`fixed inset-y-0 left-0 z-40 w-64 bg-[#0d1527] border-r border-slate-800 transition-transform duration-200 md:translate-x-0 md:static md:h-[calc(100vh-58px)] ${
          sidebarOpen ? "translate-x-0" : "-translate-x-full"
        } flex flex-col justify-between overflow-y-auto`}
      >
        <div className="p-5 space-y-6">
          {/* Encabezado móvil del drawer con botón de cierre */}
          <div className="flex items-center justify-between md:hidden -mb-2">
            <span className="text-[10px] font-mono font-bold text-slate-400 uppercase tracking-widest">
              Navegación
            </span>
            <button
              type="button"
              aria-label="Cerrar menú"
              onClick={() => setSidebarOpen(false)}
              className="w-8 h-8 min-w-[32px] min-h-[32px] flex items-center justify-center rounded-lg text-slate-500 hover:text-slate-900 hover:bg-slate-100 transition cursor-pointer"
            >
              ✕
            </button>
          </div>
          {/* Resumen del Usuario */}
          <div id="sidebar-user-card" className="bg-[#111827] border border-slate-800 p-3.5 rounded-xl text-left space-y-1.5">
            <p className="text-[10px] font-mono font-bold text-amber-400 uppercase tracking-widest flex items-center gap-1 truncate">
              {isClient ? (currentUser.empresa || "Cliente") : "🛡️ Inspector ITO"}
            </p>
            <h4 className="text-xs font-black text-white font-sans truncate">{currentUser.nombre}</h4>
            {!isClient && currentUser.empresa && (
              <p className="text-[10px] text-slate-400 truncate">{currentUser.empresa}</p>
            )}
          </div>

        {/* Enlaces de Navegación */}
        <div className="space-y-1.5">
          <p className="text-[9px] font-bold text-slate-500 uppercase tracking-wider font-mono block pl-2 mb-2">
            Menú de Navegación
          </p>
          {isClient ? (
            <>
              {puede(currentUser.permisos, MODULOS.NUEVA_SOLICITUD, "VER") && (
                <button
                  id="tab-btn-nueva-solicitud"
                  onClick={() => {
                    setActiveTab("nueva_solicitud");
                    setSidebarOpen(false);
                  }}
                  className={`w-full text-left px-3 py-2.5 rounded-lg text-xs font-mono font-bold transition flex items-center gap-2.5 ${
                    activeTab === "nueva_solicitud"
                      ? "bg-amber-400 text-slate-950 shadow-md shadow-amber-400/10"
                      : "text-slate-300 hover:bg-slate-800 hover:text-white"
                  }`}
                >
                  <Plus className="w-4 h-4 shrink-0" />
                  Nueva Solicitud
                </button>
              )}
              {puede(currentUser.permisos, MODULOS.MIS_SOLICITUDES, "VER") && (
                <button
                  id="tab-btn-mis-solicitudes"
                  onClick={() => {
                    setActiveTab("mis_solicitudes");
                    setSidebarOpen(false);
                  }}
                  className={`w-full text-left px-3 py-2.5 rounded-lg text-xs font-mono font-bold transition flex items-center gap-2.5 ${
                    activeTab === "mis_solicitudes"
                      ? "bg-amber-400 text-slate-950 shadow-md shadow-amber-400/10"
                      : "text-slate-300 hover:bg-slate-800 hover:text-white"
                  }`}
                >
                  <FileText className="w-4 h-4 shrink-0" />
                  Mis Solicitudes
                </button>
              )}
              {puede(currentUser.permisos, MODULOS.NOTIFICACIONES, "VER") && (
                <button
                  id="tab-btn-notificaciones"
                  onClick={() => {
                    setActiveTab("notificaciones");
                    setSidebarOpen(false);
                  }}
                  className={`w-full text-left px-3 py-2.5 rounded-lg text-xs font-mono font-bold transition flex items-center justify-between gap-2.5 ${
                    activeTab === "notificaciones"
                      ? "bg-amber-400 text-slate-950 shadow-md shadow-amber-400/10"
                      : "text-slate-300 hover:bg-slate-800 hover:text-white"
                  }`}
                >
                  <span className="flex items-center gap-2.5">
                    <Bell className="w-4 h-4 shrink-0" />
                    Notificaciones
                  </span>
                  {unreadNotifCount > 0 && (
                    <span
                      className={`px-2 py-0.5 rounded text-[10px] font-mono font-bold ${
                        activeTab === "notificaciones"
                          ? "bg-slate-950 text-amber-400"
                          : "bg-rose-500 text-white animate-pulse"
                      }`}
                    >
                      {unreadNotifCount}
                    </span>
                  )}
                </button>
              )}
            </>
          ) : (
            <>
              {puede(currentUser.permisos, MODULOS.DASHBOARD, "VER") && (
                <button
                  id="tab-btn-dashboard"
                  onClick={() => {
                    setActiveTab("dashboard");
                    setSidebarOpen(false);
                  }}
                  className={`w-full text-left px-3 py-2.5 rounded-lg text-xs font-mono font-bold transition flex items-center gap-2.5 ${
                    activeTab === "dashboard"
                      ? "bg-amber-400 text-slate-950 shadow-md shadow-amber-400/10"
                      : "text-slate-300 hover:bg-slate-800 hover:text-white"
                  }`}
                >
                  <LayoutDashboard className="w-4 h-4 shrink-0" />
                  Dashboard & Calendario
                </button>
              )}
              {puede(currentUser.permisos, MODULOS.BANDEJA, "VER") && (
                <button
                  id="tab-btn-bandeja"
                  onClick={() => {
                    setActiveTab("bandeja");
                    setSidebarOpen(false);
                  }}
                  className={`w-full text-left px-3 py-2.5 rounded-lg text-xs font-mono font-bold transition flex items-center justify-between gap-2.5 ${
                    activeTab === "bandeja"
                      ? "bg-amber-400 text-slate-950 shadow-md shadow-amber-400/10"
                      : "text-slate-300 hover:bg-slate-800 hover:text-white"
                  }`}
                >
                  <span className="flex items-center gap-2.5">
                    <Inbox className="w-4 h-4 shrink-0" />
                    Bandeja Recibidos
                  </span>
                  {pendingRequestsCount > 0 && (
                    <span
                      className={`px-2 py-0.5 rounded text-[10px] font-mono font-bold ${
                        activeTab === "bandeja" ? "bg-slate-950 text-amber-400" : "bg-rose-500 text-white animate-pulse"
                      }`}
                    >
                      {pendingRequestsCount}
                    </span>
                  )}
                </button>
              )}
              {puede(currentUser.permisos, MODULOS.PLANILLA, "VER") && (
                <button
                  id="tab-btn-planilla"
                  onClick={() => {
                    setActiveTab("planilla");
                    setSidebarOpen(false);
                  }}
                  className={`w-full text-left px-3 py-2.5 rounded-lg text-xs font-mono font-bold transition flex items-center gap-2.5 ${
                    activeTab === "planilla"
                      ? "bg-amber-400 text-slate-950 shadow-md shadow-amber-400/10"
                      : "text-slate-300 hover:bg-slate-800 hover:text-white"
                  }`}
                >
                  <CheckCircle2 className="w-4 h-4 shrink-0" />
                  Planilla General
                </button>
              )}
              {puede(currentUser.permisos, MODULOS.OBRAS, "VER") && (
                <button
                  id="tab-btn-obras"
                  onClick={() => {
                    setActiveTab("obras");
                    setSidebarOpen(false);
                  }}
                  className={`w-full text-left px-3 py-2.5 rounded-lg text-xs font-mono font-bold transition flex items-center gap-2.5 ${
                    activeTab === "obras"
                      ? "bg-amber-400 text-slate-950 shadow-md shadow-amber-400/10"
                      : "text-slate-300 hover:bg-slate-800 hover:text-white"
                  }`}
                >
                  <Database className="w-4 h-4 shrink-0" />
                  Gestión de Obras
                </button>
              )}
              {puede(currentUser.permisos, MODULOS.CLIENTES, "VER") && (
                <button
                  id="tab-btn-clientes"
                  onClick={() => {
                    setActiveTab("clientes");
                    setSidebarOpen(false);
                  }}
                  className={`w-full text-left px-3 py-2.5 rounded-lg text-xs font-mono font-bold transition flex items-center justify-between gap-2.5 ${
                    activeTab === "clientes"
                      ? "bg-amber-400 text-slate-950 shadow-md shadow-amber-400/10"
                      : "text-slate-300 hover:bg-slate-800 hover:text-white"
                  }`}
                >
                  <span className="flex items-center gap-2.5">
                    <Users className="w-4 h-4 shrink-0" />
                    Gestión de Clientes
                  </span>
                  {pendingUsersCount > 0 && (
                    <span
                      className={`px-2 py-0.5 rounded text-[10px] font-mono font-bold ${
                        activeTab === "clientes" ? "bg-slate-950 text-amber-400" : "bg-amber-500 text-slate-950 animate-bounce"
                      }`}
                    >
                      {pendingUsersCount}
                    </span>
                  )}
                </button>
              )}
            </>
          )}
        </div>
      </div>

      {/* Acción de Salida */}
      <div className="p-5 border-t border-slate-800">
        <button
          id="btn-sidebar-logout"
          onClick={() => {
            setSidebarOpen(false);
            handleLogout();
          }}
          className="w-full py-2.5 bg-rose-600/10 hover:bg-rose-600/20 text-rose-400 border border-rose-500/20 rounded-lg text-xs font-mono font-bold transition flex items-center justify-center gap-2 cursor-pointer"
        >
          <LogOut className="w-3.5 h-3.5" />
          Cerrar Sesión
        </button>
      </div>
    </aside>
    </>
  );
};

interface ClientContentProps {
  activeTab: string;
  currentUser: any;
  nombreObra: string;
  setNombreObra: (v: string) => void;
  tipoElemento: string;
  setTipoElemento: (v: string) => void;
  cantidadTensados: string;
  cantidadesPorTipo: Record<string, number>;
  setCantidadPorTipo: (tipo: string, valor: number) => void;
  codigosEditados: Record<string, string[]>;
  setCodigosEditados: React.Dispatch<React.SetStateAction<Record<string, string[]>>>;
  setCantidadTensados: (v: string) => void;
  fechaTentativa: string;
  setFechaTentativa: (v: string) => void;
  horaTentativa: string;
  setHoraTentativa: (v: string) => void;
  tipoProgramacion: string;
  setTipoProgramacion: (v: string) => void;
  handleSendGroupedSchedule: () => void;
  sendingSchedule: boolean;
  clientHistory: any[];
  clientHistLoading: boolean;
  fetchClientHistory: () => void;
  handleStartEdit: (item: any) => void;
  notificaciones: any[];
  unreadNotifCount: number;
  markNotificationAsRead: (id: number) => void;
  notifVersion?: number;
  onNovedadesDescartadas?: () => void;
  weeklySchedule: any;
  setWeeklySchedule: React.Dispatch<React.SetStateAction<any>>;
  dayDrafts: any;
  setDayDrafts: React.Dispatch<React.SetStateAction<any>>;
  customElementsList: any[];
  setCustomElementsList: React.Dispatch<React.SetStateAction<any[]>>;
  customElementDraft: any;
  setCustomElementDraft: React.Dispatch<React.SetStateAction<any>>;
}

// Aviso al cliente de solicitudes aprobadas, rechazadas o canceladas que todavía no vio
const BannerNovedadesCliente: React.FC<{ novedades: Novedad[]; onDismiss: () => void }> = ({ novedades, onDismiss }) => {
  if (novedades.length === 0) return null;
  return (
    <div className="mb-4 space-y-2.5 w-full">
      {novedades.map((n) => (
        <AlertBanner
          key={`${n.id}-${n.estado}`}
          variant={n.estado === "ACEPTADO" ? "success" : n.estado === "REVERTIDA" ? "warning" : "error"}
          className="p-3.5 shadow-sm"
        >
          {n.estado === "ACEPTADO" && `✅ Tu solicitud #${n.id} (${n.nombre_obra}) fue APROBADA para ${n.fecha_confirmada}.`}
          {n.estado === "RECHAZADO" && `❌ Tu solicitud #${n.id} (${n.nombre_obra}) fue RECHAZADA. Motivo: ${n.motivo || "Sin motivo indicado"}.`}
          {n.estado === "CANCELADA" && `⚠️ Tu solicitud #${n.id} (${n.nombre_obra}) fue CANCELADA.${n.motivo ? ` Nota: ${n.motivo}` : ""}`}
          {n.estado === "REVERTIDA" && `↩️ La aprobación de tu solicitud #${n.id} (${n.nombre_obra}) fue revertida y queda PENDIENTE de una nueva revisión.`}
        </AlertBanner>
      ))}
      <button
        type="button"
        onClick={onDismiss}
        className="w-full sm:w-auto min-h-[44px] px-5 py-2.5 bg-slate-800 hover:bg-slate-700 active:bg-slate-900 text-white-force text-xs font-extrabold uppercase tracking-wider rounded-xl shadow-sm cursor-pointer transition"
      >
        Entendido
      </button>
    </div>
  );
};

// Envuelve la vista del cliente y muestra los avisos únicamente en la pantalla principal del cliente
export const ClientContent: React.FC<ClientContentProps> = (props) => {
  const [versionAvisos, setVersionAvisos] = React.useState(0);
  const novedades = React.useMemo(
    () => calcularNovedades(props.clientHistory),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [props.clientHistory, versionAvisos, props.notifVersion]
  );
  const descartar = () => {
    void apiMarcarNovedadesLeidas(novedades);
    setVersionAvisos((v) => v + 1);
    props.onNovedadesDescartadas?.();
  };
  const pestanaPrincipal = pestanasPermitidas(props.currentUser?.permisos)[0];
  const mostrarBanner = Boolean(pestanaPrincipal) && props.activeTab === pestanaPrincipal && props.activeTab !== "notificaciones";
  return (
    <>
      {mostrarBanner && <BannerNovedadesCliente novedades={novedades} onDismiss={descartar} />}
      <ClientContentBase {...props} />
    </>
  );
};

const ClientContentBase: React.FC<ClientContentProps> = ({
  activeTab,
  currentUser,
  nombreObra,
  setNombreObra,
  tipoElemento,
  setTipoElemento,
  cantidadTensados,
  setCantidadTensados,
  cantidadesPorTipo,
  setCantidadPorTipo,
  codigosEditados,
  setCodigosEditados,
  fechaTentativa,
  setFechaTentativa,
  horaTentativa,
  setHoraTentativa,
  tipoProgramacion,
  setTipoProgramacion,
  handleSendGroupedSchedule,
  sendingSchedule,
  clientHistory,
  clientHistLoading,
  fetchClientHistory,
  handleStartEdit,
  notificaciones,
  unreadNotifCount,
  markNotificationAsRead,
  weeklySchedule,
  setWeeklySchedule,
  dayDrafts,
  setDayDrafts,
  customElementsList,
  setCustomElementsList,
  customElementDraft,
  setCustomElementDraft
}) => {
  switch (activeTab) {
    case "nueva_solicitud":
      return (
        <div className="bg-[#0d1527] border border-slate-800 rounded-2xl p-6 md:p-8 text-left space-y-6 shadow-xl w-full mx-auto">
          <div className="border-b border-slate-800 pb-4">
            <h3 className="text-base font-extrabold text-white font-mono uppercase tracking-wider flex items-center gap-2.5">
              <Plus className="w-5 h-5 text-amber-400" /> Nueva Solicitud de Programación
            </h3>
            <p className="text-xs text-slate-400 mt-1">
              Ingresa los datos del proyecto, elemento y planificación horaria para agendar la visita de aprobación del inspector.
            </p>
          </div>

          <div className="space-y-5 text-xs">
            <div className="p-4 bg-[#111827]/40 border border-slate-800 rounded-xl space-y-3">
              <label className="text-[10px] font-bold text-slate-400 uppercase tracking-wider block">Rango de Programación</label>
              <div className="flex flex-col sm:flex-row items-start sm:items-center gap-4 sm:gap-8">
                <label className="flex items-center gap-2 text-xs font-mono cursor-pointer text-slate-300">
                  <input
                    type="radio"
                    name="tipoProgramacion"
                    value="Día Único"
                    checked={tipoProgramacion === "Día Único"}
                    onChange={() => setTipoProgramacion("Día Único")}
                    className="accent-amber-400 w-4 h-4 cursor-pointer"
                  />
                  Día Único (Bloque Específico)
                </label>
                <label className="flex items-center gap-2 text-xs font-mono cursor-pointer text-slate-300">
                  <input
                    type="radio"
                    name="tipoProgramacion"
                    value="Semana Completa"
                    checked={tipoProgramacion === "Semana Completa"}
                    onChange={() => setTipoProgramacion("Semana Completa")}
                    className="accent-amber-400 w-4 h-4 cursor-pointer"
                  />
                  Semana Completa (Secciones de Lunes a Sábado)
                </label>
              </div>
            </div>

            <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
              <div>
                <label className="text-[10px] font-bold text-slate-400 uppercase tracking-wider block mb-1">Proyecto u Obra Asignada</label>
                {currentUser?.obras_asignadas && currentUser.obras_asignadas.length > 0 ? (
                  <select
                    value={nombreObra}
                    onChange={(e) => setNombreObra(e.target.value)}
                    className="w-full px-3 py-2.5 bg-[#090d16] border border-slate-700 text-white rounded-lg focus:outline-none focus:border-amber-400 font-medium text-xs cursor-pointer"
                  >
                    {currentUser.obras_asignadas.map((obra: string, i: number) => (
                      <option key={i} value={obra}>{obra}</option>
                    ))}
                  </select>
                ) : (
                  <AlertBanner variant="warning">
                    ⚠️ No tienes obras asignadas por el Administrador.
                  </AlertBanner>
                )}
              </div>

              {tipoProgramacion !== "Semana Completa" && (
                <div className="grid grid-cols-2 gap-3">
                  <div>
                    <label className="text-[10px] font-bold text-slate-400 uppercase tracking-wider block mb-1">
                      Día Planificado
                    </label>
                    <input
                      type="date"
                      value={fechaTentativa}
                      onChange={(e) => setFechaTentativa(e.target.value)}
                      className="w-full px-3 py-2.5 bg-[#090d16] border border-slate-700 text-white rounded-lg focus:outline-none focus:border-amber-400 font-mono text-xs font-bold"
                    />
                  </div>
                  <div>
                    <label className="text-[10px] font-bold text-slate-400 uppercase tracking-wider block mb-1">
                      Bloque de Hora
                    </label>
                    <input
                      type="time"
                      value={horaTentativa}
                      onChange={(e) => setHoraTentativa(e.target.value)}
                      className="w-full px-3 py-2.5 bg-[#090d16] border border-slate-700 text-white rounded-lg focus:outline-none focus:border-amber-400 font-mono text-xs font-bold"
                    />
                  </div>
                </div>
              )}
            </div>

            {/* VISTA SEGÚN TIPO DE PROGRAMACIÓN */}
            {tipoProgramacion !== "Semana Completa" ? (
              <div className="space-y-4">
                <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                  <div>
                    <label className="text-[10px] font-bold text-slate-400 uppercase tracking-wider block mb-1">Tipo de Elemento</label>
                    <select
                      value={tipoElemento}
                      onChange={(e) => setTipoElemento(e.target.value)}
                      className="w-full px-3 py-2.5 bg-[#090d16] border border-slate-700 text-white rounded-lg focus:outline-none focus:border-amber-400 font-mono text-xs cursor-pointer font-bold"
                    >
                      <option value="Tensado">Tensado de Anclajes</option>
                      <option value="Arriostre">Arriostre Estructural</option>
                      <option value="Perno">Perno de Anclaje</option>
                    </select>
                  </div>

                  <div>
                    <label className="text-[10px] font-bold text-slate-400 uppercase tracking-wider block mb-1">
                      {tipoElemento === "Tensado" ? "Cantidad de Anclajes" : tipoElemento === "Arriostre" ? "Cantidad de Arriostres" : "Cantidad de Pernos"}
                    </label>
                    <input
                      type="number"
                      min="1"
                      max="50"
                      value={String(cantidadesPorTipo[tipoElemento] ?? 0)}
                      onChange={(e) => {
                        const n = Math.min(100, Math.max(0, parseInt(e.target.value, 10) || 0));
                        setCantidadPorTipo(tipoElemento, n);
                        setCodigosEditados((prev) => {
                          const actuales = prev[tipoElemento] ? prev[tipoElemento].slice(0, n) : [];
                          return n > 0 ? { [tipoElemento]: actuales } : {};
                        });
                      }}
                      className="w-full px-3 py-2.5 bg-[#090d16] border border-slate-700 text-white rounded-lg focus:outline-none focus:border-amber-400 font-mono text-xs font-bold"
                    />
                  </div>
                </div>

                {/* Códigos técnicos solo del tipo de elemento activo */}
                {(() => {
                  const tituloActivo =
                    tipoElemento === "Tensado" ? "Anclajes" : tipoElemento === "Arriostre" ? "Arriostres" : "Pernos";
                  const nActivo = cantidadesPorTipo[tipoElemento] ?? 0;
                  const codigos = codigosEditablesPara(tipoElemento, nActivo, codigosEditados[tipoElemento]);
                  return (
                    <div className="p-4 bg-[#090d16] border border-slate-800 rounded-xl space-y-3">
                      <p className="text-[10px] font-bold text-amber-400 uppercase tracking-wider font-mono border-b border-slate-800 pb-2">
                        🏷️ Códigos técnicos generados ({nActivo})
                      </p>
                      <div className="space-y-1.5">
                        <p className="text-[10px] font-mono text-slate-400 uppercase">
                          {tituloActivo} ({nActivo})
                        </p>
                        {codigos.length === 0 ? (
                          <p className="text-[11px] text-slate-600 italic font-sans">Sin puntos indicados.</p>
                        ) : (
                          <div className="grid grid-cols-2 sm:grid-cols-3 gap-1.5">
                            {codigos.map((codigo, idx) => (
                              <input
                                key={`${tipoElemento}-${idx}`}
                                type="text"
                                value={codigo}
                                onChange={(e) => {
                                  const valor = e.target.value;
                                  setCodigosEditados((prev) => {
                                    const lista = [...codigosEditablesPara(tipoElemento, nActivo, prev[tipoElemento])];
                                    lista[idx] = valor;
                                    return { [tipoElemento]: lista };
                                  });
                                }}
                                className="w-full px-2 py-1 bg-[#111827] border border-slate-700 rounded text-[11px] font-mono text-slate-200 focus:outline-none focus:border-amber-400"
                              />
                            ))}
                          </div>
                        )}
                      </div>
                    </div>
                  );
                })()}
              </div>
            ) : (
              /* SECCIÓN SEMANA COMPLETA - LOTE PERSONALIZADO DE ELEMENTOS */
              <div className="space-y-6">
                <div className="p-5 bg-amber-400/5 border border-amber-400/10 rounded-2xl">
                  <h4 className="text-sm font-bold text-amber-400 uppercase font-mono tracking-wider flex items-center gap-2">
                    📅 Planilla Personalizada de Elementos
                  </h4>
                  <p className="text-xs text-slate-400 mt-1.5 font-sans">
                    Agrega todos los elementos que desees a esta solicitud. Podrás escoger la fecha, hora, tipo de elemento y cantidad de puntos de manera individual para cada uno de ellos.
                  </p>
                </div>

                <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
                  {/* Formulario para añadir elemento */}
                  <div className="lg:col-span-5 p-5 bg-white border border-slate-200 rounded-2xl shadow-sm space-y-4">
                    <p className="text-xs font-bold text-red-600 uppercase tracking-wider font-mono border-b border-slate-100 pb-2">
                      ➕ Añadir Elemento a la Planilla
                    </p>

                    <div className="grid grid-cols-2 gap-3">
                      {/* Tipo */}
                      <div>
                        <label className="text-[10px] font-mono text-slate-500 uppercase block mb-1 font-bold">Tipo de Elemento:</label>
                        <select
                          value={customElementDraft.tipo}
                          onChange={(e) => {
                            const newTipo = e.target.value;
                            setCustomElementDraft((prev: any) => ({
                              ...prev,
                              tipo: newTipo,
                              conteo: { Tensado: 0, Arriostre: 0, Perno: 0 },
                              codigos: {}
                            }));
                          }}
                          className="w-full bg-white border border-slate-300 text-xs text-slate-800 rounded px-2 py-2.5 font-mono focus:outline-none focus:border-red-500 cursor-pointer font-bold"
                        >
                          <option value="Tensado">Tensado de Anclajes</option>
                          <option value="Arriostre">Arriostre Estructural</option>
                          <option value="Perno">Perno de Anclaje</option>
                        </select>
                      </div>

                      {/* Cantidad solo del tipo seleccionado (resetea los otros dos) */}
                      <div>
                        <label className="text-[10px] font-mono text-slate-500 uppercase block mb-1 font-bold">
                          {customElementDraft.tipo === "Tensado" ? "Cantidad de Anclajes:" : customElementDraft.tipo === "Arriostre" ? "Cantidad de Arriostres:" : "Cantidad de Pernos:"}
                        </label>
                        <input
                          type="number"
                          min="0"
                          max="100"
                          value={String(customElementDraft.conteo?.[customElementDraft.tipo] ?? 0)}
                          onChange={(e) => {
                            const n = Math.min(100, Math.max(0, parseInt(e.target.value, 10) || 0));
                            setCustomElementDraft((prev: any) => {
                              const prevTipo = prev.tipo;
                              const actuales = prev.codigos?.[prevTipo] ? prev.codigos[prevTipo].slice(0, n) : [];
                              return {
                                ...prev,
                                conteo: { Tensado: 0, Arriostre: 0, Perno: 0, [prevTipo]: n },
                                codigos: n > 0 ? { [prevTipo]: actuales } : {}
                              };
                            });
                          }}
                          className="w-full bg-white border border-slate-300 text-xs text-slate-800 rounded px-2 py-2.5 font-mono focus:outline-none focus:border-red-500 text-center font-bold"
                        />
                      </div>
                    </div>

                    <div className="grid grid-cols-2 gap-3">
                      {/* Fecha Individual */}
                      <div>
                        <label className="text-[10px] font-mono text-slate-500 uppercase block mb-1 font-bold">Fecha Planificada:</label>
                        <input
                          type="date"
                          value={customElementDraft.fecha || fechaTentativa}
                          onChange={(e) => {
                            setCustomElementDraft((prev: any) => ({
                              ...prev,
                              fecha: e.target.value
                            }));
                          }}
                          className="w-full bg-white border border-slate-300 text-xs text-slate-800 rounded px-2 py-2.5 font-mono focus:outline-none focus:border-red-500 text-center font-bold"
                        />
                      </div>

                      {/* Hora Individual */}
                      <div>
                        <label className="text-[10px] font-mono text-slate-500 uppercase block mb-1 font-bold">Hora Planificada:</label>
                        <input
                          type="time"
                          value={customElementDraft.hora || horaTentativa}
                          onChange={(e) => {
                            setCustomElementDraft((prev: any) => ({
                              ...prev,
                              hora: e.target.value
                            }));
                          }}
                          className="w-full bg-white border border-slate-300 text-xs text-slate-800 rounded px-2 py-2.5 font-mono focus:outline-none focus:border-red-500 font-bold"
                        />
                      </div>
                    </div>

                    {/* Identificadores interactivos solo del tipo seleccionado */}
                    {(() => {
                      const tipoActivo = customElementDraft.tipo;
                      const tituloActivo =
                        tipoActivo === "Tensado" ? "Anclajes" : tipoActivo === "Arriostre" ? "Arriostres" : "Pernos";
                      const nActivo = customElementDraft.conteo?.[tipoActivo] ?? 0;
                      const codigos = codigosEditablesPara(tipoActivo, nActivo, customElementDraft.codigos?.[tipoActivo]);
                      return (
                        <div className="p-3 bg-slate-50 border border-slate-200 rounded-xl space-y-2 shadow-inner">
                          <label className="text-[9px] font-mono text-red-700 uppercase block font-black">
                            🏷️ Identificadores por Punto ({nActivo}):
                          </label>
                          <div className="space-y-1 max-h-[220px] overflow-y-auto pr-1 font-mono">
                            <p className="text-[9px] font-mono text-slate-500 uppercase font-bold">
                              {tituloActivo} ({nActivo})
                            </p>
                            {codigos.length === 0 ? (
                              <p className="text-[10px] text-slate-400 italic font-sans">Sin puntos indicados.</p>
                            ) : (
                              <div className="grid grid-cols-2 gap-2">
                                {codigos.map((codigo, idx) => (
                                  <div key={`${tipoActivo}-${idx}`} className="flex items-center gap-1.5">
                                    <span className="text-[9px] font-mono text-slate-500">#{idx + 1}:</span>
                                    <input
                                      type="text"
                                      value={codigo}
                                      onChange={(e) => {
                                        const valor = e.target.value;
                                        setCustomElementDraft((prev: any) => {
                                          const t = prev.tipo;
                                          const lista = [...codigosEditablesPara(t, prev.conteo?.[t] ?? 0, prev.codigos?.[t])];
                                          lista[idx] = valor;
                                          return { ...prev, codigos: { [t]: lista } };
                                        });
                                      }}
                                      className="w-full text-[10px] px-2 py-1 bg-white border border-slate-300 text-slate-800 font-extrabold rounded font-mono focus:outline-none focus:border-red-500"
                                    />
                                  </div>
                                ))}
                              </div>
                            )}
                          </div>
                        </div>
                      );
                    })()}

                    {/* Botón de Añadir */}
                    <button
                      type="button"
                      onClick={() => {
                        const tipoActivo = customElementDraft.tipo;
                        const etiquetas: Record<string, string> = {
                          Tensado: "Tensado de Anclajes",
                          Arriostre: "Arriostre Estructural",
                          Perno: "Perno de Anclaje"
                        };
                        const total = customElementDraft.conteo?.[tipoActivo] ?? 0;
                        if (total <= 0) {
                          alert("Indica la cantidad de puntos del tipo de elemento seleccionado.");
                          return;
                        }

                        // Códigos finales solo del tipo activo: lo editado (con prefijo si solo escribió el número) o el generado
                        const prefix = getElementPrefix(tipoActivo);
                        const codigosFinales = codigosEditablesPara(
                          tipoActivo,
                          total,
                          customElementDraft.codigos?.[tipoActivo]
                        ).map((c, i) => {
                          const s = c.trim();
                          if (!s) return `${prefix}-${i + 1}`;
                          return isKnownPrefix(s) ? s : `${prefix}-${s}`;
                        });

                        const newItem = {
                          id: Math.random().toString(36).substring(2, 9),
                          tipo: etiquetas[tipoActivo] || tipoActivo,
                          puntos: total,
                          conteo: {
                            Tensado: tipoActivo === "Tensado" ? total : 0,
                            Arriostre: tipoActivo === "Arriostre" ? total : 0,
                            Perno: tipoActivo === "Perno" ? total : 0
                          },
                          fecha: customElementDraft.fecha || fechaTentativa || new Date().toISOString().split("T")[0],
                          hora: customElementDraft.hora || horaTentativa || "08:00",
                          nomenclaturas: codigosFinales.join(", "),
                          estado: "PENDIENTE"
                        };

                        setCustomElementsList((prev: any[]) => [...prev, newItem]);

                        // Limpiar cantidades y códigos para el siguiente elemento
                        setCustomElementDraft((prev: any) => ({
                          ...prev,
                          conteo: { Tensado: 0, Arriostre: 0, Perno: 0 },
                          codigos: {}
                        }));
                      }}
                      className="w-full bg-red-600 hover:bg-red-700 text-white text-xs font-extrabold py-2.5 px-3 rounded-lg transition font-mono shadow flex items-center justify-center gap-1.5 cursor-pointer"
                    >
                      ➕ Agregar Elemento a Planilla
                    </button>
                  </div>

                  {/* Visualización de elementos agregados */}
                  <div className="lg:col-span-7 p-5 bg-white border border-slate-200 rounded-2xl shadow-sm flex flex-col justify-between space-y-4">
                    <div>
                      <p className="text-xs font-bold text-slate-700 uppercase tracking-wider font-mono border-b border-slate-100 pb-2 flex justify-between items-center">
                        <span>📋 Elementos Programados en esta Planilla</span>
                        <span className="px-2 py-0.5 bg-red-600 text-white rounded text-[10px] font-bold">
                          {customElementsList.length} elementos
                        </span>
                      </p>

                      <div className="space-y-2.5 mt-3 max-h-[360px] overflow-y-auto pr-1">
                        {customElementsList.length === 0 ? (
                          <div className="text-center py-10 text-slate-400 italic">
                            <p className="text-xs">No has añadido elementos a la planilla aún.</p>
                            <p className="text-[10px] text-slate-500 mt-1">Usa el formulario de la izquierda para agregar tus puntos con fecha y hora específicas.</p>
                          </div>
                        ) : (
                          customElementsList.map((el) => (
                            <div
                              key={el.id}
                              className="bg-slate-50/50 border border-slate-200 p-3.5 rounded-xl flex items-center justify-between text-xs font-mono hover:border-red-200 hover:bg-red-50/10 transition gap-4"
                            >
                              <div className="space-y-1 w-0 flex-grow text-left">
                                <div className="flex justify-between items-center flex-wrap gap-2">
                                  <div className="flex flex-wrap items-center gap-1.5">
                                    {el.conteo
                                      ? ["Tensado", "Arriostre", "Perno"]
                                          .filter((t) => (el.conteo[t] ?? 0) > 0)
                                          .map((t) => (
                                            <span key={t} className="inline-flex items-center gap-1">
                                              {getElementBadge(t)}
                                              <span className="text-[10px] text-slate-500 font-bold">×{el.conteo[t]}</span>
                                            </span>
                                          ))
                                      : getElementBadge(el.tipo)}
                                  </div>
                                  <span className="text-slate-700 font-bold shrink-0">⏰ {el.hora}</span>
                                </div>
                                <div className="text-slate-600 font-semibold flex items-center justify-between text-[11px] pt-1">
                                  <span>📅 {el.fecha}</span>
                                  <span className="text-red-600 font-extrabold">{el.puntos} puntos</span>
                                </div>
                                {el.nomenclaturas && (
                                  <div className="text-[10px] text-red-700 bg-red-50/50 p-2 rounded border border-red-100/60 leading-normal truncate font-mono font-bold" title={el.nomenclaturas}>
                                    IDs: {el.nomenclaturas}
                                  </div>
                                )}
                              </div>
                              <button
                                type="button"
                                onClick={() => {
                                  setCustomElementsList((prev: any[]) => prev.filter((item) => item.id !== el.id));
                                }}
                                className="p-2 hover:bg-rose-500/20 hover:text-rose-600 text-slate-400 rounded-lg transition cursor-pointer shrink-0"
                                title="Eliminar elemento"
                              >
                                <Trash2 className="w-4 h-4" />
                              </button>
                            </div>
                          ))
                        )}
                      </div>
                    </div>
                  </div>
                </div>
              </div>
            )}

            <button
              id="btn-submit-grouped-schedule"
              type="button"
              onClick={handleSendGroupedSchedule}
              disabled={sendingSchedule || !puedeCrearSolicitud(currentUser?.permisos)}
              title={puedeCrearSolicitud(currentUser?.permisos) ? undefined : "No tienes permiso para crear solicitudes"}
              className="w-full py-3 bg-amber-400 hover:bg-amber-500 text-slate-950 font-black rounded-lg text-xs uppercase tracking-wider transition duration-150 flex items-center justify-center gap-2 cursor-pointer shadow-md disabled:opacity-50 disabled:cursor-not-allowed"
            >
              {!puedeCrearSolicitud(currentUser?.permisos) ? (
                <>Sin permiso para crear solicitudes</>
              ) : sendingSchedule ? (
                <>
                  <RefreshCw className="w-4 h-4 animate-spin" /> REGISTRANDO PROGRAMACIÓN...
                </>
              ) : (
                <>
                  <Send className="w-4 h-4" /> ENVIAR PROGRAMACIÓN PARA REVISIÓN DEL INSPECTOR
                </>
              )}
            </button>
          </div>
        </div>
      );

    case "mis_solicitudes":
      return (
        <div className="bg-[#0d1527] border border-slate-800 rounded-2xl p-4 md:p-8 text-left space-y-4 md:space-y-6 shadow-xl w-full">
          <div className="flex flex-col md:flex-row justify-between items-start md:items-center gap-4 pb-4 border-b border-slate-800">
            <div>
              <h3 className="text-base font-extrabold text-white font-mono uppercase tracking-wider flex items-center gap-2.5">
                <FileText className="w-5 h-5 text-amber-400" /> Monitoreo y Seguimiento en Tiempo Real
              </h3>
              <p className="text-xs text-slate-400 mt-1">
                Revisa el estado de tus solicitudes enviadas. Las actualizaciones del inspector se reflejan de inmediato.
              </p>
            </div>
            <button
              id="btn-sync-client-history"
              onClick={fetchClientHistory}
              disabled={clientHistLoading}
              className="px-3.5 py-1.5 bg-[#111827] text-slate-300 hover:text-white border border-slate-700 text-xs font-mono font-bold rounded-lg flex items-center gap-2 cursor-pointer transition"
            >
              <RefreshCw className={`w-3 h-3 ${clientHistLoading ? "animate-spin text-amber-400" : ""}`} />
              Sincronizar
            </button>
          </div>

          {clientHistory.length === 0 ? (
            <div className="p-8 text-center bg-[#090d16] border border-dashed border-slate-800 rounded-xl text-slate-500 font-mono text-xs">
              No has registrado ninguna solicitud de programación todavía.
            </div>
          ) : (
            <>
            {/* -------------------------------------
                MODIFICADO
                Soluciona: Mis Solicitudes ordenada en tarjetas en el celular.
                ------------------------------------- */}
            <div className="md:hidden space-y-3">
              {getAllIndividualItems(clientHistory).map((item) => (
                <article key={item.id} className="solicitud-card bg-white border border-slate-200 rounded-xl p-3 space-y-2.5 text-xs shadow-sm">
                  <div className="flex justify-between items-start gap-2">
                    <p className="min-w-0 font-bold text-slate-900 text-sm leading-tight break-words">
                      <span className="font-mono text-red-700">#{item.parentRequest?.id || item.id}</span> {item.nombre_obra}
                    </p>
                    <div className="shrink-0">{renderBadgeHTML(item.estado)}</div>
                  </div>
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    {getElementBadge(item.tipo_elemento)}
                    <span className="font-mono font-bold text-red-700">{item.cantidad_tensados} pts</span>
                  </div>
                  <p className="font-mono font-bold text-slate-800">📅 {item.fecha_tentativa} · ⏰ {item.hora_tentativa} hrs</p>
                  {item.nomenclaturas && (
                    <p className="font-mono text-[11px] text-slate-600 break-words">IDs: {item.nomenclaturas}</p>
                  )}
                  <div className="flex items-end justify-between gap-3 pt-2 border-t border-slate-200">
                    <div className="min-w-0 text-[11px]">
                      {item.parentRequest?.fecha_hora_definitiva ? (
                        <p className="font-bold text-emerald-700">✓ Confirmado: {item.parentRequest.fecha_hora_definitiva}</p>
                      ) : (
                        <p className="italic text-slate-500">
                          {item.estado === "PENDIENTE" ? "Pendiente de dictamen" : "Sin fecha confirmada"}
                        </p>
                      )}
                      {(item.parentRequest?.notas_admin || item.parentRequest?.motivo_rechazo) && (
                        <p className="italic text-slate-600 break-words">"{item.parentRequest.notas_admin || item.parentRequest.motivo_rechazo}"</p>
                      )}
                    </div>
                    <button
                      onClick={() => handleStartEdit(item)}
                      className="shrink-0 px-3 py-2 bg-amber-50 text-amber-800 border border-amber-300 rounded-lg text-[11px] font-bold cursor-pointer flex items-center gap-1"
                    >
                      <Edit className="w-3 h-3" /> {item.estado === "PENDIENTE" ? "Editar" : "Ver detalle"}
                    </button>
                  </div>
                </article>
              ))}
            </div>
            {/* ------------------- FIN MODIFICACION ------------------- */}
            <div className="hidden md:block overflow-x-auto">
              <table className="w-full text-left border-collapse min-w-[700px] text-xs font-mono">
                <thead>
                  <tr className="border-b border-slate-800 text-slate-400 uppercase text-[10px] tracking-wider bg-slate-900/40">
                    <th className="py-3 px-4">ID</th>
                    <th className="py-3 px-4">Proyecto / Obra</th>
                    <th className="py-3 px-4">Elemento / Programación</th>
                    <th className="py-3 px-4">Fecha Planificada</th>
                    <th className="py-3 px-4">Puntos</th>
                    <th className="py-3 px-4">Estado Real-Time</th>
                    <th className="py-3 px-4">Asistencia Confirmada</th>
                    <th className="py-3 px-4 text-center">Acciones</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-800/60">
                  {getAllIndividualItems(clientHistory).map((item) => (
                    <tr key={item.id} className="hover:bg-slate-800/10 transition-colors">
                      <td className="py-3.5 px-4 font-bold text-slate-500">#{item.parentRequest?.id || item.id}</td>
                      <td className="py-3.5 px-4 font-sans font-bold text-white text-xs">{item.nombre_obra}</td>
                      <td className="py-3.5 px-4">
                        <div className="flex flex-col gap-1.5">
                          {getElementBadge(item.tipo_elemento, item.resumen_elementos, item.tipos_elemento)}
                          <span className="text-[10px] text-slate-400 font-medium">
                            {item.tipo_programacion || "Día Único"}
                          </span>
                        </div>
                      </td>
                      <td className="py-3.5 px-4">
                        <span className="text-white block font-bold">📅 {item.fecha_tentativa}</span>
                        <span className="text-slate-400 text-[10px] font-bold">⏰ {item.hora_tentativa} hrs</span>
                      </td>
                      <td className="py-3.5 px-4">
                        <div>
                          <span className="font-bold text-amber-400 block">{item.cantidad_tensados} pts</span>
                          {item.nomenclaturas && (
                            <span className="block text-[10px] text-slate-500 truncate max-w-[150px] font-mono" title={item.nomenclaturas}>
                              IDs: {item.nomenclaturas}
                            </span>
                          )}
                        </div>
                      </td>
                      <td className="py-3.5 px-4">{renderBadgeHTML(item.estado)}</td>
                      <td className="py-3.5 px-4">
                        {item.parentRequest?.fecha_hora_definitiva ? (
                          <div>
                            <span className="text-emerald-400 font-bold block">✓ Confirmado</span>
                            <span className="text-slate-400 text-[10px]">{item.parentRequest.fecha_hora_definitiva}</span>
                          </div>
                        ) : (
                          <span className="text-slate-500 text-[11px] italic">Pendiente de dictamen</span>
                        )}
                        {item.parentRequest?.notas_admin && (
                          <div className="mt-1 text-[10px] text-slate-400 font-sans border-l-2 border-slate-700 pl-1.5 italic">
                            "{item.parentRequest.notas_admin}"
                          </div>
                        )}
                      </td>
                      <td className="py-3.5 px-4 text-center">
                        <button
                          onClick={() => handleStartEdit(item)}
                          className="px-2 py-1 w-[104px] bg-amber-400/10 hover:bg-amber-400/25 text-amber-400 border border-amber-400/30 rounded text-[10px] font-bold leading-tight cursor-pointer transition flex items-center justify-center gap-1 mx-auto text-center"
                        >
                          <Edit className="w-3 h-3 shrink-0" /> <span>Editar / Ver Detalle</span>
                        </button>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
            </>
          )}
        </div>
      );

    case "notificaciones":
      return (
        <div className="bg-[#0d1527] border border-slate-800 rounded-2xl p-4 md:p-8 text-left space-y-5 shadow-xl w-full mx-auto">
          <div className="flex flex-col sm:flex-row justify-between items-start sm:items-center gap-3 pb-4 border-b border-slate-800">
            <div>
              <h3 className="text-base font-extrabold text-white font-mono uppercase tracking-wider flex items-center gap-2.5">
                <Bell className="w-5 h-5 text-amber-400 shrink-0" /> Centro de Alertas y Resoluciones
              </h3>
              <p className="text-xs text-slate-400 mt-1">
                Recibe dictámenes inmediatos de aprobación, rechazo o cambios de tus planificaciones.
              </p>
            </div>
            {unreadNotifCount > 0 && (
              <span className="px-3 py-1 bg-rose-500/10 text-rose-400 border border-rose-500/20 rounded-full font-mono text-xs font-bold shrink-0">
                {unreadNotifCount} nuevas
              </span>
            )}
          </div>

          {notificaciones.length === 0 ? (
            <div className="p-8 text-center bg-[#090d16] border border-dashed border-slate-800 rounded-xl text-slate-500 font-mono text-xs">
              No tienes ninguna notificación registrada todavía.
            </div>
          ) : (
            <div className="space-y-3.5 md:max-h-[500px] md:overflow-y-auto md:pr-2">
              {notificaciones.map((notif) => (
                <div
                  key={notif.id}
                  onClick={() => { if (!notif.leida) markNotificationAsRead(notif.id); }}
                  className={`p-4 rounded-xl border transition-all duration-150 ${
                    notif.leida
                      ? "bg-[#111827]/40 border-slate-800/80 text-slate-400"
                      : "bg-red-50/60 border-red-300 text-slate-900 cursor-pointer shadow-sm hover:border-red-400"
                  }`}
                >
                  <div className="flex flex-col sm:flex-row justify-between items-start sm:items-center gap-3 text-xs font-mono">
                    <div className="space-y-2 min-w-0 flex-1">
                      <div className="flex items-center flex-wrap gap-2">
                        {!notif.leida && <span className="w-2.5 h-2.5 rounded-full bg-red-600 block animate-pulse shrink-0"></span>}
                        <span className={`text-[10px] font-bold px-2 py-0.5 rounded ${
                          notif.mensaje.includes("APROBADA") || notif.mensaje.includes("ACEPTADA")
                            ? "bg-emerald-500/15 text-emerald-400"
                            : notif.mensaje.includes("RECHAZADA")
                            ? "bg-rose-500/15 text-rose-400"
                            : "bg-amber-500/15 text-amber-400"
                        }`}>
                          {notif.mensaje.includes("APROBADA") || notif.mensaje.includes("ACEPTADA") ? "APROBACIÓN" : notif.mensaje.includes("RECHAZADA") ? "RECHAZO" : "CAMBIO"}
                        </span>
                        <span className="text-slate-500 text-[10px]">{notif.fecha_creacion}</span>
                      </div>
                      <p className="font-sans font-medium text-[13px] leading-relaxed text-slate-800">{notif.mensaje}</p>
                    </div>
                    {!notif.leida && (
                      <button
                        type="button"
                        onClick={(e) => {
                          e.stopPropagation();
                          markNotificationAsRead(notif.id);
                        }}
                        className="w-full sm:w-auto min-h-[40px] px-3.5 py-2 bg-amber-400 text-white-force font-sans text-xs font-bold rounded-lg hover:bg-amber-500 transition cursor-pointer shrink-0"
                      >
                        Marcar como leída
                      </button>
                    )}
                  </div>
                </div>
              ))}
            </div>
          )}
        </div>
      );

    default:
      return null;
  }
};

interface AdminContentProps {
  activeTab: string;
  adminRequests: any[];
  filterDate: string;
  setFilterDate: (v: string) => void;
  calendarMonth: number;
  calendarYear: number;
  calendarDays: any[];
  handlePrevMonth: () => void;
  handleNextMonth: () => void;
  getHoursToScheduled: (fecha: string, hora: string) => number;
  adminSearchTerm: string;
  setAdminSearchTerm: (v: string) => void;
  adminStatusFilter: string;
  setAdminStatusFilter: (v: string) => void;
  adminSelected: any | null;
  setAdminSelected: (v: any) => void;
  handleAdminSelect: (item: any) => void;
  adminStatus: string;
  setAdminStatus: (v: string) => void;
  adminDateTime: string;
  setAdminDateTime: (v: string) => void;
  adminDateDefinitiva: string;
  setAdminDateDefinitiva: (v: string) => void;
  adminTimeDefinitiva: string;
  setAdminTimeDefinitiva: (v: string) => void;
  adminNotas: string;
  setAdminNotas: (v: string) => void;
  handleAdminSubmitDictum: () => void;
  handleRevertirAprobacion: () => void;
  submittingDictum: boolean;
  filterGeneralDesde: string;
  setFilterGeneralDesde: (v: string) => void;
  filterGeneralHasta: string;
  setFilterGeneralHasta: (v: string) => void;
  handleExportToCSV: (requests: any[]) => void;
  pendingUsers: any[];
  activatingUserId: number | null;
  handleApproveUser: (id: number, name: string) => void;
  adminClients: any[];
  clientNombre: string;
  setClientNombre: (v: string) => void;
  clientEmpresa: string;
  setClientEmpresa: (v: string) => void;
  clientCorreo: string;
  setClientCorreo: (v: string) => void;
  clientContrasena: string;
  setClientContrasena: (v: string) => void;
  clientObras: number[];
  setClientObras: (v: number[]) => void;
  obrasDisponibles: Obra[];
  toggleObraCliente: (obraId: number) => void;
  handleCreateOrUpdateClient: (e: React.FormEvent) => void;
  editingClient: any | null;
  setEditingClient: (v: any) => void;
  handleStartEditClient: (c: any) => void;
  handleStartEdit: (item: any) => void;
  currentUser: any;
  fetchAdminRequests?: () => void;
  fetchBackendState?: () => void;
}

export const AdminContent: React.FC<AdminContentProps> = ({
  activeTab,
  adminRequests,
  filterDate,
  setFilterDate,
  calendarMonth,
  calendarYear,
  calendarDays,
  handlePrevMonth,
  handleNextMonth,
  getHoursToScheduled,
  adminSearchTerm,
  setAdminSearchTerm,
  adminStatusFilter,
  setAdminStatusFilter,
  adminSelected,
  setAdminSelected,
  handleAdminSelect,
  adminStatus,
  setAdminStatus,
  adminDateTime,
  setAdminDateTime,
  adminDateDefinitiva,
  setAdminDateDefinitiva,
  adminTimeDefinitiva,
  setAdminTimeDefinitiva,
  adminNotas,
  setAdminNotas,
  handleAdminSubmitDictum,
  handleRevertirAprobacion,
  submittingDictum,
  filterGeneralDesde,
  setFilterGeneralDesde,
  filterGeneralHasta,
  setFilterGeneralHasta,
  handleExportToCSV,
  pendingUsers,
  activatingUserId,
  handleApproveUser,
  adminClients,
  clientNombre,
  setClientNombre,
  clientEmpresa,
  setClientEmpresa,
  clientCorreo,
  setClientCorreo,
  clientContrasena,
  setClientContrasena,
  clientObras,
  setClientObras,
  obrasDisponibles,
  toggleObraCliente,
  handleCreateOrUpdateClient,
  editingClient,
  setEditingClient,
  handleStartEditClient,
  handleStartEdit,
  currentUser,
  fetchAdminRequests,
  fetchBackendState
}) => {
  // Calcular KPIs de la Obra de forma dinámica según el día seleccionado (filterDate) con items unitarios
  const dayFlatItems = getIndividualItemsForDate(adminRequests, filterDate);
  const totalPoints = dayFlatItems.reduce((sum, item) => sum + (Number(item.cantidad_tensados) || 0), 0);
  const approvedSchedulesCount = dayFlatItems.filter(item => item.estado === "ACEPTADO" || item.estado === "APROBADO").length;
  const pendingRequestsCount = dayFlatItems.filter(item => item.estado === "PENDIENTE").length;
  const uniqueClients = Array.from(new Set(dayFlatItems.map(item => item.cliente_id))).length;

  const handleUpdateIndividualItemStatus = async (item: FlatUnitItem, newStatus: string) => {
    if (item.estado !== "PENDIENTE") return;
    if (!puedeDictaminar(currentUser?.permisos, newStatus)) {
      alert(`No tienes permiso para dejar la solicitud como ${newStatus}.`);
      return;
    }
    try {
      let updatedNomenclaturas = "";
      let finalParentStatus = item.parentRequest.estado;

      if (item.tipo_programacion === "Día Único") {
        updatedNomenclaturas = item.parentRequest.nomenclaturas || "";
        finalParentStatus = newStatus === "ACEPTADO" ? "APROBADO" : "RECHAZADO";
      } else {
        const trimmedNoms = (item.parentRequest.nomenclaturas || "").trim();
        if (trimmedNoms.startsWith("[")) {
          try {
            const list = JSON.parse(trimmedNoms);
            if (Array.isArray(list)) {
              const updatedList = list.map((el: any, idx: number) => {
                const targetSuffix = `_custom_${el.id || idx}`;
                const matchById = item.id.endsWith(targetSuffix);
                const matchByProps = el.tipo === item.tipo_elemento &&
                                     el.hora === item.hora_tentativa &&
                                     el.fecha === item.fecha_tentativa &&
                                     el.nomenclaturas === item.nomenclaturas;
                if (matchById || matchByProps) {
                  return { ...el, estado: newStatus === "ACEPTADO" ? "APROBADO" : "RECHAZADO" };
                }
                return el;
              });
              updatedNomenclaturas = JSON.stringify(updatedList);
              finalParentStatus = "ACEPTADO";
            }
          } catch (e) {
            console.error("Error parsing new format list in inline status change", e);
            alert("Error al procesar la programación semanal.");
            return;
          }
        } else {
          const schedule = parseWeeklySchedule(item.parentRequest.nomenclaturas);
          if (schedule && item.dayName) {
            schedule[item.dayName] = (schedule[item.dayName] || []).map((el: any) => {
              if (el.tipo === item.tipo_elemento && el.hora === item.hora_tentativa && el.nomenclaturas === item.nomenclaturas) {
                return { ...el, estado: newStatus === "ACEPTADO" ? "APROBADO" : "RECHAZADO" };
              }
              return el;
            });
            updatedNomenclaturas = JSON.stringify(schedule);

            if (newStatus === "ACEPTADO") {
              finalParentStatus = "ACEPTADO";
            }
          } else {
            alert("Error al procesar la programación semanal.");
            return;
          }
        }
      }

      await apiUpdateSolicitud(item.parentId, {
        nombre_obra: item.parentRequest.nombre_obra,
        fecha_tentativa: item.parentRequest.fecha_tentativa,
        hora_tentativa: item.parentRequest.hora_tentativa,
        cantidad_tensados: item.parentRequest.cantidad_tensados,
        nomenclaturas: updatedNomenclaturas,
        fecha_hora_definitiva: item.parentRequest.fecha_hora_definitiva || `${item.fecha_tentativa} ${item.hora_tentativa}:00`,
        notas_admin: item.parentRequest.notas_admin || "Aprobación individual desde el panel.",
        estado: finalParentStatus,
        tipo_elemento: item.parentRequest.tipo_elemento,
        tipo_programacion: item.parentRequest.tipo_programacion
      });

      alert(`¡Elemento actualizado a ${newStatus === "ACEPTADO" ? "APROBADO" : "RECHAZADO"} correctamente!`);
      if (fetchAdminRequests) fetchAdminRequests();
      if (fetchBackendState) fetchBackendState();
    } catch (err: any) {
      alert("Error: " + err.message);
    }
  };

  // Alertas críticas globales (Schedules en las próximas 48 horas de la fecha de hoy simulada "2026-06-25")
  const upcomingAlerts = adminRequests.filter(
    (item) =>
      (item.estado === "ACEPTADO" || item.estado === "APROBADO" || item.estado === "PENDIENTE") &&
      getHoursToScheduled(item.fecha_tentativa, item.hora_tentativa) >= 0 &&
      getHoursToScheduled(item.fecha_tentativa, item.hora_tentativa) <= 48
  );

  // 1. FILTRADO de solicitudes generales en bandeja
  const allFlatRequests = getAllIndividualItems(adminRequests);
  const filteredFlatRequests = allFlatRequests.filter((item) => {
    const matchStatus = adminStatusFilter === "TODAS" ? true : (item.estado === adminStatusFilter || (adminStatusFilter === "ACEPTADO" && item.estado === "APROBADO") || (item.estado === "APROBADO" && adminStatusFilter === "ACEPTADO"));
    const query = adminSearchTerm.trim().toLowerCase();
    const matchSearch = query
      ? (item.nombre_cliente || "").toLowerCase().includes(query) ||
        (item.nombre_obra || "").toLowerCase().includes(query) ||
        (item.empresa_cliente || "").toLowerCase().includes(query)
      : true;
    return matchStatus && matchSearch;
  });

  // 2. AGRUPACIÓN por día seleccionado (Requerimiento especial: "filtrar por dias y que se vean los clientes agrupados" - todos los estados para aprobar individualmente)
  const clientGroups: { [key: string]: { cliente: string; empresa: string; obra: string; items: FlatUnitItem[]; totalPoints: number } } = {};
  dayFlatItems.forEach((item) => {
    const key = `${item.cliente_id}_${(item.nombre_obra || "").trim().toLowerCase()}`;
    if (!clientGroups[key]) {
      clientGroups[key] = {
        cliente: item.nombre_cliente || "Cliente Desconocido",
        empresa: item.empresa_cliente || "Sin empresa registrada", // MODIFICADO: muestra la empresa real del cliente
        obra: item.nombre_obra || "Obra sin especificar",
        items: [],
        totalPoints: 0
      };
    }
    clientGroups[key].items.push(item);
    clientGroups[key].totalPoints += Number(item.cantidad_tensados) || 0;
  });

  switch (activeTab) {
    case "dashboard":
      return (
        <div className="space-y-6 w-full text-left">
          {/* Notificaciones y recordatorios críticos del Administrador */}
          {/* -------------------------------------
              MODIFICADO
              Soluciona: alerta, tarjetas y calendario compactos en el celular.
              ------------------------------------- */}
          {upcomingAlerts.length > 0 && (
            <div className="bg-red-50 border border-red-200 p-4 rounded-xl text-left space-y-3">
              <div className="flex items-center gap-2">
                <AlertTriangle className="w-5 h-5 text-red-600 animate-pulse" />
                <h4 className="text-sm font-bold text-red-700 font-mono uppercase tracking-wider">
                  ⚠️ ALERTA DE PROXIMIDAD ITO (PRÓXIMAS 48 HORAS)
                </h4>
              </div>
              <p className="text-xs text-slate-700 sm:pl-7">
                Se detectaron <strong className="text-slate-900">{upcomingAlerts.length} programaciones</strong> registradas para tensar en las próximas 48 horas:
              </p>
              <div className="space-y-1.5 sm:pl-7 text-[11px] font-mono max-h-36 overflow-y-auto sm:max-h-none">
                {upcomingAlerts.map((alertItem) => (
                  <div key={alertItem.id} className="bg-white p-2 rounded border border-red-200 flex flex-col sm:flex-row sm:justify-between sm:items-center gap-1 shadow-xs">
                    <span className="text-slate-800">🏗️ <strong>{alertItem.nombre_obra}</strong> ({alertItem.nombre_cliente} - {alertItem.empresa_cliente})</span>
                    <span className="text-red-700 font-bold">{alertItem.fecha_tentativa} a las {alertItem.hora_tentativa} hrs ({alertItem.cantidad_tensados} pts)</span>
                  </div>
                ))}
              </div>
            </div>
          )}

          {/* Tarjetas de KPIs */}
          <div className="grid grid-cols-2 lg:grid-cols-4 gap-2 sm:gap-4">
            <div className="bg-white border border-slate-200 p-3 sm:p-4 rounded-xl text-left flex items-start sm:items-center justify-between gap-2 shadow-sm">
              <div className="space-y-1 min-w-0">
                <p className="text-[10px] font-mono text-slate-500 uppercase tracking-normal sm:tracking-widest leading-tight font-bold">Puntos Planificados (Día)</p>
                <h3 className="text-xl sm:text-2xl font-black text-red-600 font-mono">{totalPoints}</h3>
                <p className="text-[9px] text-slate-500 font-mono">Día: {filterDate}</p>
              </div>
              <div className="hidden sm:flex w-10 h-10 bg-red-50 text-red-600 rounded-lg items-center justify-center font-black text-lg font-mono border border-red-200">
                #
              </div>
            </div>

            <div className="bg-white border border-slate-200 p-3 sm:p-4 rounded-xl text-left flex items-start sm:items-center justify-between gap-2 shadow-sm">
              <div className="space-y-1 min-w-0">
                <p className="text-[10px] font-mono text-slate-500 uppercase tracking-normal sm:tracking-widest leading-tight font-bold">Servicios Aceptados (Día)</p>
                <h3 className="text-xl sm:text-2xl font-black text-emerald-600 font-mono">{approvedSchedulesCount}</h3>
                <p className="text-[9px] text-slate-500 font-mono">Aprobados para el {filterDate}</p>
              </div>
              <div className="hidden sm:flex w-10 h-10 bg-emerald-50 text-emerald-600 rounded-lg items-center justify-center font-bold border border-emerald-200">
                ✓
              </div>
            </div>

            <div className="bg-white border border-slate-200 p-3 sm:p-4 rounded-xl text-left flex items-start sm:items-center justify-between gap-2 shadow-sm">
              <div className="space-y-1 min-w-0">
                <p className="text-[10px] font-mono text-slate-500 uppercase tracking-normal sm:tracking-widest leading-tight font-bold">Pendientes de Veredicto (Día)</p>
                <h3 className="text-xl sm:text-2xl font-black text-amber-600 font-mono">{pendingRequestsCount}</h3>
                <p className="text-[9px] text-slate-500 font-mono">Sin resolver el {filterDate}</p>
              </div>
              <div className="hidden sm:flex w-10 h-10 bg-amber-50 text-amber-600 rounded-lg items-center justify-center font-bold border border-amber-200">
                ?
              </div>
            </div>

            <div className="bg-white border border-slate-200 p-3 sm:p-4 rounded-xl text-left flex items-start sm:items-center justify-between gap-2 shadow-sm">
              <div className="space-y-1 min-w-0">
                <p className="text-[10px] font-mono text-slate-500 uppercase tracking-normal sm:tracking-widest leading-tight font-bold">Clientes Activos (Día)</p>
                <h3 className="text-xl sm:text-2xl font-black text-slate-700 font-mono">{uniqueClients}</h3>
                <p className="text-[9px] text-slate-500 font-mono">Constructoras el {filterDate}</p>
              </div>
              <div className="hidden sm:flex w-10 h-10 bg-slate-100 text-slate-700 rounded-lg items-center justify-center font-bold border border-slate-200">
                👥
              </div>
            </div>
          </div>

          {/* Calendario Mensual */}
          <div className="bg-white border border-slate-200 rounded-2xl p-3 sm:p-6 text-left space-y-3 sm:space-y-4 shadow-sm">
            <div className="border-b border-slate-100 pb-3.5 flex flex-col sm:flex-row justify-between items-start sm:items-center gap-4">
              <div>
                <h3 className="text-sm font-bold text-slate-800 font-mono uppercase tracking-wider flex items-center gap-2">
                  <Calendar className="w-4 h-4 text-red-600" /> Programación de Obras en Calendario Mensual
                </h3>
                <p className="hidden sm:block text-[11px] text-slate-500 mt-0.5">
                  Visualiza todos los servicios aprobados por día. Haz clic en cualquier día para filtrar las obras y ver los puntos agendados.
                </p>
              </div>

              <div className="flex items-center justify-between w-full sm:w-auto gap-3 bg-slate-100 p-1.5 rounded-xl border border-slate-200 font-mono text-xs">
                <button
                  type="button"
                  onClick={handlePrevMonth}
                  className="px-2.5 py-1 bg-white hover:bg-slate-200 text-slate-700 border border-slate-200 rounded font-bold transition cursor-pointer"
                >
                  ◀ Ant
                </button>
                <span className="text-red-600 font-bold px-1 select-none text-[11px] uppercase">
                  {MONTHS_ES[calendarMonth]} {calendarYear}
                </span>
                <button
                  type="button"
                  onClick={handleNextMonth}
                  className="px-2.5 py-1 bg-white hover:bg-slate-200 text-slate-700 border border-slate-200 rounded font-bold transition cursor-pointer"
                >
                  Sig ▶
                </button>
              </div>
            </div>

            <div>
              <div className="grid grid-cols-7 gap-1 sm:gap-2 mb-2 text-center text-[10px] font-mono font-bold text-slate-600 uppercase tracking-normal sm:tracking-widest bg-slate-100/80 py-1.5 sm:p-2 rounded-lg border border-slate-200">
                <div>Dom</div>
                <div>Lun</div>
                <div>Mar</div>
                <div>Mié</div>
                <div>Jue</div>
                <div>Vie</div>
                <div>Sáb</div>
              </div>

              <div className="calendar-days grid grid-cols-7 gap-1 sm:gap-2">
                {calendarDays.map((day, idx) => {
                  if (!day.day) {
                    return (
                      <div key={`empty-${idx}`} className="bg-slate-50 opacity-40 border border-slate-100 rounded-xl min-h-[44px] sm:min-h-[90px] p-1 sm:p-2"></div>
                    );
                  }

                  const isSelected = day.dateStr === filterDate;
                  const dayAllItems = getIndividualItemsForDate(adminRequests, day.dateStr || "");
                  const dayApproved = dayAllItems.filter(item => item.estado === "ACEPTADO" || item.estado === "APROBADO");
                  const dayPending = dayAllItems.filter(item => item.estado === "PENDIENTE");

                  return (
                    <div
                      key={day.dateStr}
                      aria-label={day.dateStr + ", " + dayPending.length + " pendientes, " + dayApproved.length + " aprobadas"}
                      onClick={() => {
                        if (day.dateStr) {
                          setFilterDate(day.dateStr);
                        }
                      }}
                      className={`bg-white border rounded-xl min-h-[44px] sm:min-h-[95px] p-1 sm:p-2 flex flex-col justify-between transition-all hover:bg-slate-50 cursor-pointer ${
                        isSelected 
                          ? "border-red-500 ring-2 ring-red-500/10 bg-red-50/10 shadow-sm" 
                          : "border-slate-200"
                      }`}
                    >
                      <div className="flex justify-between items-start w-full">
                        <span className={`text-xs font-bold font-mono ${isSelected ? 'text-red-600 font-black' : 'text-slate-500'}`}>
                          {day.day}
                        </span>
                        <div className="flex gap-1">
                          {dayPending.length > 0 && (
                            <span className="w-2 h-2 sm:w-2.5 sm:h-2.5 rounded-full bg-amber-400 animate-pulse" title={`${dayPending.length} pendientes`}></span>
                          )}
                          {dayApproved.length > 0 && (
                            <span className="w-2 h-2 sm:w-2.5 sm:h-2.5 rounded-full bg-emerald-400" title={`${dayApproved.length} aprobados`}></span>
                          )}
                        </div>
                      </div>

                      <div className="hidden sm:flex mt-1.5 space-y-1 overflow-hidden flex-grow flex-col justify-end">
                        {dayApproved.slice(0, 4).map((item, subIdx) => (
                          <div
                            key={`${item.id}-${subIdx}`}
                            className="text-[10px] font-mono leading-tight px-1 py-0.5 rounded bg-emerald-50 border border-emerald-200 text-emerald-700 truncate w-full"
                            title={`${item.nombre_obra} - ${item.hora_tentativa} hrs`}
                          >
                            🕒 {item.hora_tentativa} {item.nombre_obra}
                          </div>
                        ))}
                        {dayApproved.length > 4 && (
                          <div className="text-[9px] font-mono text-slate-500 text-center font-bold">
                            + {dayApproved.length - 4} más
                          </div>
                        )}
                        {dayApproved.length === 0 && dayPending.length > 0 && (
                          <div className="text-[9px] font-mono text-amber-700 text-center font-semibold bg-amber-50 py-0.5 px-1 rounded border border-amber-200">
                            {dayPending.length} pendiente{dayPending.length > 1 ? 's' : ''}
                          </div>
                        )}
                      </div>
                    </div>
                  );
                })}
              </div>
            </div>
          </div>
          {/* ------------------- FIN MODIFICACION ------------------- */}

          {/* Planificación agrupada por día */}
          <div className="bg-white border border-slate-200 rounded-2xl p-6 text-left space-y-4 shadow-sm">
            <div className="border-b border-slate-100 pb-3 flex flex-col md:flex-row justify-between items-start md:items-center gap-4">
              <div>
                <h3 className="text-sm font-bold text-slate-800 font-mono uppercase tracking-wider flex items-center gap-2">
                  <Calendar className="w-4 h-4 text-red-600" /> Planificación de Obras Agrupadas por Día (Solo Lectura)
                </h3>
                <p className="text-[11px] text-slate-500 mt-1">
                  Visualizando en modo solo lectura cada elemento (anclajes, pernos, arriostres) programado para el día seleccionado: <strong className="text-red-700 font-mono bg-red-50 px-2 py-0.5 rounded border border-red-200">{filterDate}</strong>. El dictamen (aprobar o rechazar) se realiza desde &quot;Bandeja Recibidos&quot;.
                </p>
              </div>

              <div className="w-full sm:w-auto flex flex-col sm:flex-row sm:items-center gap-1.5 sm:gap-2 min-w-0">
                <label className="text-[10px] font-bold text-slate-500 font-mono uppercase tracking-wider whitespace-nowrap shrink-0">
                  Seleccionar Día
                </label>
                <input
                  type="date"
                  value={filterDate}
                  onChange={(e) => setFilterDate(e.target.value)}
                  className="w-full sm:w-auto px-3 py-2 bg-white border border-slate-300 text-slate-800 rounded-lg focus:outline-none focus:border-red-500 font-mono text-xs font-bold"
                />
              </div>
            </div>

            {Object.keys(clientGroups).length === 0 ? (
              <div className="py-8 text-center border border-dashed border-slate-200 rounded-xl bg-slate-50">
                <p className="text-xs text-slate-500 font-mono">No hay programaciones registradas para el día {filterDate}. Haz clic en otros días con marca verde en el calendario mensual.</p>
              </div>
            ) : (
              <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4">
                {Object.values(clientGroups).map((grp, index) => (
                  <div key={index} className="bg-white border border-slate-200 rounded-xl p-4.5 space-y-3 flex flex-col justify-between hover:border-red-500 hover:shadow-md transition shadow-sm">
                    <div className="border-b border-slate-100 pb-2.5">
                      <div className="flex justify-between items-start gap-2">
                        <span className="px-2 py-0.5 text-[8px] font-bold bg-red-50 text-red-700 border border-red-200 rounded uppercase font-mono tracking-wider">
                          Módulo de Obra Separado
                        </span>
                        <span className="text-[10px] text-slate-400 font-mono">ID Grupo #{index + 1}</span>
                      </div>
                      
                      <h4 className="text-xs font-bold text-slate-800 font-mono truncate mt-2">{grp.cliente}</h4>
                      <p className="text-[11px] text-slate-600 truncate">{grp.empresa}</p>
                      
                      <div className="mt-2 p-2 bg-slate-50 rounded border border-slate-150">
                        <span className="text-[10px] text-red-700 uppercase font-mono font-bold block">Proyecto / Obra Destino:</span>
                        <p className="text-xs font-black text-slate-800 truncate mt-0.5">{grp.obra}</p>
                      </div>
                    </div>
                    
                    <div className="space-y-1.5 text-xs flex-grow">
                      <p className="text-slate-500 text-[10px] font-bold font-mono">BLOQUES HORARIOS REGISTRADOS:</p>
                      <div className="space-y-3 max-h-[300px] overflow-y-auto pr-1">
                        {grp.items.map((item) => (
                          <div key={item.id} className="p-3 bg-slate-50 border border-slate-200 rounded-xl flex flex-col gap-1.5 hover:bg-red-50/20 transition">
                            <div className="flex justify-between items-center gap-2">
                              <span className="font-extrabold text-slate-800 text-[11px] font-mono">🕒 Bloque {item.hora_tentativa} hrs</span>
                              {renderBadgeHTML(item.estado)}
                            </div>
                            <p className="text-[10px] text-slate-700 font-mono font-medium">
                              {item.resumen_elementos || item.tipo_elemento || "Anclajes"}: <span className="text-red-700 font-extrabold bg-red-50 px-1.5 py-0.5 rounded border border-red-200">{item.cantidad_tensados} pts</span>
                            </p>
                            {item.nomenclaturas && (
                              <p className="text-[10px] text-slate-700 font-mono bg-white p-1.5 rounded border border-slate-200 break-all" title={item.nomenclaturas}>
                                <strong className="text-slate-400 block text-[8px] uppercase">Nomenclaturas:</strong>
                                {getCleanNomenclaturasList(item.nomenclaturas)}
                              </p>
                            )}
                            {item.parentRequest?.fecha_hora_definitiva && (
                              <p className="text-[9px] text-emerald-700 font-mono bg-emerald-50 p-1.5 rounded border border-emerald-200 font-bold">
                                📅 Asistencia ITO: {item.parentRequest.fecha_hora_definitiva}
                              </p>
                            )}
                            
                            {String(item.estado) === "PENDIENTE" && (
                              <p className="mt-1.5 pt-1.5 border-t border-slate-200 text-[10px] font-mono text-slate-500 italic">
                                Dictamen disponible en &quot;Bandeja Recibidos&quot;.
                              </p>
                            )}
                          </div>
                        ))}
                      </div>
                    </div>

                    <div className="border-t border-slate-150 pt-2.5 flex justify-between items-center text-xs font-mono">
                      <span className="text-slate-500">Total Puntos de Obra:</span>
                      <strong className="text-red-600 font-black text-sm">{grp.totalPoints} puntos</strong>
                    </div>
                  </div>
                ))}
              </div>
            )}
          </div>
        </div>
      );

    case "bandeja":
      return (
        <div className="grid grid-cols-1 xl:grid-cols-12 gap-6 w-full text-left">
          {/* BANDEJA DE SOLICITUDES */}
          <div className="xl:col-span-7 bg-white border border-slate-200 rounded-2xl p-6 text-left space-y-5 shadow-sm relative overflow-hidden flex flex-col">
            <div className="absolute top-0 right-0 w-32 h-32 bg-red-50/40 rounded-full blur-2xl pointer-events-none"></div>

            <div className="border-b border-slate-100 pb-3 flex flex-col sm:flex-row justify-between items-start sm:items-center gap-2">
              <div>
                <span className="px-2 py-0.5 text-[9px] font-mono font-bold bg-red-600 text-white rounded uppercase tracking-widest mr-2 inline-block shadow-xs">
                  Bandeja ITO
                </span>
                <h3 className="text-base font-black text-slate-800 font-mono uppercase tracking-wider flex items-center gap-2">
                  📥 Bandeja de Solicitudes Recibidas (Individual)
                </h3>
              </div>
              <p className="text-[11px] text-slate-500 font-mono">
                Total: <strong className="text-red-700 font-bold bg-red-50 px-2 py-0.5 rounded border border-red-150">{filteredFlatRequests.length}</strong> registradas
              </p>
            </div>

            {/* Buscador y Filtros Agrandados */}
            <div className="space-y-2 bg-slate-50 p-4 rounded-xl border border-slate-200">
              <label className="text-[10px] font-bold font-mono text-slate-500 uppercase tracking-wider block">Filtrado rápido de la bandeja:</label>
              <div className="flex flex-col sm:flex-row gap-3">
                <input
                  type="text"
                  placeholder="Buscar por constructora, proyecto u obra..."
                  value={adminSearchTerm}
                  onChange={(e) => setAdminSearchTerm(e.target.value)}
                  className="flex-grow px-3 py-2 bg-white border border-slate-300 text-slate-800 font-bold rounded-lg text-xs focus:outline-none focus:border-red-500 placeholder-slate-400"
                />
                
                <select
                  value={adminStatusFilter}
                  onChange={(e) => setAdminStatusFilter(e.target.value)}
                  className="px-3 py-2 bg-white border border-slate-300 text-slate-800 font-bold rounded-lg text-xs focus:outline-none focus:border-red-500 font-mono cursor-pointer"
                >
                  <option value="TODAS">VER TODOS LOS ESTADOS</option>
                  <option value="PENDIENTE">PENDIENTES</option>
                  <option value="ACEPTADO">ACEPTADOS</option>
                  <option value="RECHAZADO">RECHAZADOS</option>
                </select>
              </div>
            </div>

            {/* Listado de Solicitudes */}
            <div className="space-y-3 overflow-y-auto max-h-[500px] pr-2.5 border border-slate-200 p-3 rounded-xl bg-slate-50/50 flex-grow">
              {filteredFlatRequests.length === 0 ? (
                <div className="py-16 text-center text-slate-500 font-mono space-y-2">
                  <span className="text-2xl block">📂</span>
                  <p className="text-xs">No se encontraron solicitudes con los filtros aplicados.</p>
                </div>
              ) : (
                filteredFlatRequests.map((item) => {
                  const isSelected = adminSelected && adminSelected.id === item.id;
                  return (
                    <button
                      key={item.id}
                      type="button"
                      onClick={() => handleAdminSelect(item)}
                      className={`p-4 rounded-xl text-xs space-y-2.5 block w-full border transition-all text-left shadow-sm ${
                        isSelected 
                          ? "bg-red-50/80 border-red-500 ring-2 ring-red-500/10" 
                          : "bg-white border-slate-200 hover:border-red-400 hover:bg-red-50/10"
                      }`}
                    >
                      <div className="flex justify-between items-start gap-3">
                        <div className="space-y-0.5">
                          <span className="font-extrabold text-slate-800 text-xs flex items-center gap-1.5 flex-wrap">
                            <span className="text-red-700 text-[10px] font-mono bg-red-50 px-1.5 py-0.5 rounded border border-red-200">#{item.parentId}</span>
                            {item.nombre_obra}
                            {item.dayName && (
                              <span className="text-slate-700 text-[9px] font-mono bg-slate-100 px-1.5 py-0.5 rounded border border-slate-200 uppercase font-bold">
                                📆 {item.dayName}
                              </span>
                            )}
                          </span>
                          <p className="text-[11px] text-slate-500 font-medium">Cliente: {item.nombre_cliente} — <strong className="text-slate-700 font-bold">{item.empresa_cliente}</strong></p>
                        </div>
                        {renderBadgeHTML(item.estado)}
                      </div>

                      {/* Nomenclaturas Claras */}
                      {item.nomenclaturas && (
                        <div className="bg-slate-50 p-2.5 rounded-lg border border-slate-200 text-[11px]">
                          <p className="text-[9px] font-mono text-slate-500 uppercase tracking-widest mb-1">
                            Identificadores de {getTipoElementoLabel(item.tipo_elemento, item.tipos_elemento)} ({item.cantidad_tensados}):
                          </p>
                          <p className="text-[11px] font-mono text-red-700 font-extrabold break-all">
                            🏷️ {getCleanNomenclaturasList(item.nomenclaturas)}
                          </p>
                        </div>
                      )}

                      <div className="flex justify-between items-center text-[10px] text-slate-500 font-mono pt-2 border-t border-slate-150 gap-2 flex-wrap">
                        <span className="text-slate-600 font-bold">
                          {(item.resumen_elementos || item.tipo_elemento || "").includes(" · ") || (item.resumen_elementos || item.tipo_elemento || "").includes(" × ")
                            ? `${item.resumen_elementos || item.tipo_elemento} (${item.cantidad_tensados} pts · ${item.tipo_programacion === "Semana Completa" ? "Semanal" : "Día Único"})`
                            : `${getTipoElementoLabel(item.tipo_elemento, item.tipos_elemento)}: ${item.cantidad_tensados} pts (${item.tipo_programacion === "Semana Completa" ? "Semanal" : "Día Único"})`}
                        </span>
                        <span className="bg-red-50 px-2.5 py-0.5 rounded text-red-700 border border-red-200 font-bold">Tentativo: {item.fecha_tentativa} {item.hora_tentativa} hrs</span>
                      </div>
                    </button>
                  );
                })
              )}
            </div>
          </div>

          {/* PANEL DE DICTAMEN TÉCNICO */}
          <div className="xl:col-span-5 bg-white border border-slate-200 rounded-2xl p-6 text-left space-y-4 shadow-sm flex flex-col justify-start">
            <div className="border-b border-slate-100 pb-3">
              <h3 className="text-base font-black text-slate-800 font-mono uppercase tracking-wider flex items-center gap-2">
                🛠️ Panel de Resolución Técnica
              </h3>
              <p className="text-[11px] text-slate-500">
                Emite el dictamen oficial sobre la solicitud seleccionada a la izquierda.
              </p>
            </div>

            {/* Formulario de Dictamen */}
            {adminSelected ? (
              <div className="space-y-4 text-xs leading-relaxed">
                <div className="flex justify-between items-center bg-slate-50 p-2 rounded-lg border border-slate-200">
                  <p className="text-[10px] font-black text-red-700 uppercase font-mono">
                    RESOLVIENDO #{adminSelected.parentId || adminSelected.id} {adminSelected.dayName ? `(${adminSelected.dayName})` : ""}
                  </p>
                  <button
                    onClick={() => setAdminSelected(null)}
                    className="text-[10px] bg-slate-200 hover:bg-slate-300 text-slate-700 font-bold px-2 py-0.5 rounded transition cursor-pointer"
                  >
                    Cerrar panel
                  </button>
                </div>
                
                <div className="space-y-1 bg-slate-50/50 p-3 rounded-lg border border-slate-200 text-[11px]">
                  <p className="text-[10px] text-slate-400 font-mono uppercase font-bold">Detalles de la Solicitud Seleccionada:</p>
                  <p className="text-slate-600">Constructora: <strong className="text-slate-800 font-black">{adminSelected.empresa_cliente}</strong></p>
                  <p className="text-slate-600">Proyecto/Obra: <strong className="text-slate-800 font-black">{adminSelected.nombre_obra}</strong></p>
                  {adminSelected.dayName && (
                    <p className="text-slate-600">Día Planificado: <strong className="text-red-700 uppercase font-mono font-bold">📅 {adminSelected.dayName}</strong></p>
                  )}
                  <p className="text-slate-600">Tentativo: <strong className="text-red-700 font-mono font-bold">{adminSelected.fecha_tentativa} a las {adminSelected.hora_tentativa} hrs</strong></p>
                  <p className="text-slate-600">
                    Puntos: <strong className="text-red-700 font-mono font-bold">
                      {adminSelected.cantidad_tensados} puntos ({(adminSelected.resumen_elementos || adminSelected.tipo_elemento || "").includes(" · ") || (adminSelected.resumen_elementos || adminSelected.tipo_elemento || "").includes(" × ") ? (adminSelected.resumen_elementos || adminSelected.tipo_elemento) : getTipoElementoLabel(adminSelected.tipo_elemento, adminSelected.tipos_elemento)})
                    </strong>
                  </p>
                  <p className="text-slate-600">Rango original: <strong className="text-slate-700 font-bold font-mono">{adminSelected.tipo_programacion || "Día Único"}</strong></p>
                  <div className="text-slate-600 font-mono text-[10px] bg-white p-1.5 rounded mt-1.5 border border-slate-200 leading-tight">
                    Nom: <span className="text-slate-800 font-bold">{getCleanNomenclaturasList(adminSelected.nomenclaturas) || "S/N"}</span>
                  </div>
                </div>

                {/* Selección de nuevo estado */}
                <div className="space-y-1.5">
                  <label className="text-[10px] font-bold text-slate-500 uppercase block font-mono">Paso 1: Asignar Estado de Aprobación</label>
                  <div className="grid grid-cols-2 gap-1.5">
                    <button
                      type="button"
                      onClick={() => setAdminStatus("APROBADO")}
                      className={`font-mono text-[9px] font-bold p-2.5 rounded uppercase border flex flex-col items-center justify-center gap-1 transition cursor-pointer ${
                        adminStatus === "APROBADO" 
                          ? "bg-emerald-50 border-emerald-500 text-emerald-700 font-black shadow-sm" 
                          : "bg-white border-slate-200 text-slate-500 hover:bg-slate-50"
                      }`}
                    >
                      <span className="text-sm">🟢</span>
                      <span>ACEPTADO</span>
                    </button>
                    
                    <button
                      type="button"
                      onClick={() => setAdminStatus("RECHAZADO")}
                      className={`font-mono text-[9px] font-bold p-2.5 rounded uppercase border flex flex-col items-center justify-center gap-1 transition cursor-pointer ${
                        adminStatus === "RECHAZADO" 
                          ? "bg-rose-50 border-rose-500 text-rose-700 font-black shadow-sm" 
                          : "bg-white border-slate-200 text-slate-500 hover:bg-slate-50"
                      }`}
                    >
                      <span className="text-sm">🔴</span>
                      <span>RECHAZADO</span>
                    </button>
                  </div>
                  <p className="text-[10px] text-slate-500 mt-1 leading-normal font-sans">
                    {adminStatus === "APROBADO" && "✓ Aprueba la solicitud y los puntos de tensión en el bloque indicado."}
                    {adminStatus === "RECHAZADO" && "⚠️ Deniega el agendamiento del servicio por falta de preparación técnica."}
                  </p>
                </div>

                {/* Fecha y hora de asistencia */}
                <div className="space-y-1.5 bg-slate-50 p-3 rounded-xl border border-slate-200">
                  <div className="flex justify-between items-center flex-wrap gap-2">
                    <label className="text-[10px] font-bold text-slate-600 uppercase block font-mono">Paso 2: Confirmar Fecha de Inspección Definitiva</label>
                    <div className="flex gap-1.5 flex-wrap">
                      <button
                        type="button"
                        onClick={() => {
                          if (adminSelected) {
                            setAdminDateDefinitiva(adminSelected.fecha_tentativa ? adminSelected.fecha_tentativa.substring(0, 10) : "");
                            setAdminTimeDefinitiva(adminSelected.hora_tentativa || "08:00");
                          }
                        }}
                        className="text-[9px] text-red-700 bg-red-50 hover:bg-red-100 border border-red-200 font-bold flex items-center gap-1 px-2 py-0.5 rounded transition cursor-pointer"
                      >
                        📥 Usar tentativa cliente
                      </button>
                      <button
                        type="button"
                        onClick={() => {
                          const now = new Date();
                          const year = now.getFullYear();
                          const month = String(now.getMonth() + 1).padStart(2, '0');
                          const day = String(now.getDate()).padStart(2, '0');
                          const hours = String(now.getHours()).padStart(2, '0');
                          const minutes = String(now.getMinutes()).padStart(2, '0');
                          setAdminDateDefinitiva(`${year}-${month}-${day}`);
                          setAdminTimeDefinitiva(`${hours}:${minutes}`);
                        }}
                        className="text-[9px] text-slate-700 bg-slate-200 hover:bg-slate-300 border border-slate-300 font-bold flex items-center gap-1 px-2 py-0.5 rounded transition cursor-pointer"
                      >
                        🕒 Usar hora actual
                      </button>
                    </div>
                  </div>

                  <div className="text-[10px] text-slate-500 mb-2 font-mono flex items-center gap-1 bg-white px-2.5 py-1.5 rounded border border-slate-200">
                    <span className="text-red-700 font-bold">📋 Tentativa Cliente:</span>
                    <span className="text-slate-800 font-bold">{adminSelected?.fecha_tentativa ? adminSelected.fecha_tentativa.substring(0, 10) : ""} a las {adminSelected?.hora_tentativa || "08:00"} hrs</span>
                  </div>

                  <div className="grid grid-cols-2 gap-2">
                    <div className="space-y-1">
                      <span className="text-[9px] font-bold text-slate-500 uppercase font-mono block">Fecha Definitiva</span>
                      <input
                        type="date"
                        value={adminDateDefinitiva}
                        onChange={(e) => setAdminDateDefinitiva(e.target.value)}
                        className="w-full text-xs px-3 py-2 bg-white border border-slate-300 text-slate-800 rounded-lg focus:outline-none focus:border-red-500 font-mono font-bold"
                      />
                    </div>
                    <div className="space-y-1">
                      <span className="text-[9px] font-bold text-slate-500 uppercase font-mono block">Hora Definitiva</span>
                      <input
                        type="time"
                        value={adminTimeDefinitiva}
                        onChange={(e) => setAdminTimeDefinitiva(e.target.value)}
                        className="w-full text-xs px-3 py-2 bg-white border border-slate-300 text-slate-800 rounded-lg focus:outline-none focus:border-red-500 font-mono font-bold"
                      />
                    </div>
                  </div>
                  <p className="text-[9px] text-slate-500 font-mono">Si modificas estos valores, se coordinará la asistencia de la ITO a esta fecha y hora exactas.</p>
                </div>

                {/* Notas/Comentarios */}
                <div className="space-y-1">
                  <label className="text-[10px] font-bold text-slate-600 block font-mono">Paso 3: Observaciones Técnicas (Visibles al Cliente)</label>
                  <textarea
                    rows={3}
                    placeholder="Escribe comentarios, equipo asignado, etc..."
                    value={adminNotas}
                    onChange={(e) => setAdminNotas(e.target.value)}
                    className="w-full text-xs p-3 border border-slate-300 bg-white text-slate-800 font-bold rounded-lg focus:outline-none focus:border-red-500"
                  />
                </div>

                {adminSelected?.estado === "ACEPTADO" && puede(currentUser?.permisos, MODULOS.BANDEJA, "EDITAR") && (
                  <button
                    type="button"
                    onClick={handleRevertirAprobacion}
                    disabled={submittingDictum}
                    className="w-full py-2.5 bg-amber-100 hover:bg-amber-200 text-amber-800 border border-amber-400 font-bold rounded-lg text-xs uppercase tracking-wider transition cursor-pointer"
                  >
                    ↩️ Revertir aprobación a PENDIENTE
                  </button>
                )}

                <button
                  type="button"
                  onClick={handleAdminSubmitDictum}
                  disabled={submittingDictum || !puedeDictaminar(currentUser?.permisos, adminStatus)}
                  title={puedeDictaminar(currentUser?.permisos, adminStatus) ? undefined : `Sin permiso para dejar la solicitud como ${adminStatus}`}
                  className="w-full py-3 bg-red-600 hover:bg-red-700 text-white font-extrabold rounded-lg text-xs uppercase tracking-wider transition flex justify-center items-center gap-1.5 shadow-md cursor-pointer disabled:opacity-50 disabled:cursor-not-allowed"
                >
                  {!puedeDictaminar(currentUser?.permisos, adminStatus) ? (
                    <>Sin permiso para {adminStatus === "RECHAZADO" ? "rechazar" : adminStatus === "APROBADO" ? "aprobar" : "este cambio"}</>
                  ) : submittingDictum ? (
                    <>
                      <RefreshCw className="w-4 h-4 animate-spin" /> EMITIENDO DICTAMEN...
                    </>
                  ) : (
                    <>
                      <CheckSquare className="w-4 h-4" /> GUARDAR & CONFIRMAR DICTAMEN
                    </>
                  )}
                </button>
              </div>
            ) : (
              <div className="p-6 bg-slate-50 border border-dashed border-slate-200 rounded-xl text-center space-y-2 py-24 my-auto">
                <span className="text-2xl block">🔍</span>
                <p className="text-xs text-slate-400 font-medium">Bandeja de dictamen inactiva</p>
                <p className="text-[10px] text-slate-500 leading-normal font-sans font-medium">Haz clic en cualquier solicitud de la bandeja izquierda para cargar su ficha técnica, revisar nomenclaturas, y emitir tu resolución.</p>
              </div>
            )}
          </div>
        </div>
      );

    case "planilla":
      {
        const approvedRequests = adminRequests.filter(item => item.estado === "ACEPTADO" || item.estado === "APROBADO");
        const allApprovedIndividual = getAllIndividualItems(approvedRequests);
        const filteredApproved = allApprovedIndividual.filter((item) => {
          if (filterGeneralDesde && item.fecha_tentativa < filterGeneralDesde) return false;
          if (filterGeneralHasta && item.fecha_tentativa > filterGeneralHasta) return false;
          return true;
        });

        return (
          <div className="bg-[#0d1527] border border-slate-800 rounded-2xl p-6 text-left flex flex-col space-y-5 shadow-lg w-full">
            <div className="flex flex-col xl:flex-row justify-between items-start xl:items-center gap-4 border-b border-slate-800 pb-4">
              <div>
                <h3 className="text-base font-extrabold text-white font-mono uppercase tracking-wider flex items-center gap-2.5">
                  <CheckCircle2 className="w-5 h-5 text-emerald-400" /> Planilla General de Obras Aprobadas
                </h3>
                <p className="text-xs text-slate-400 mt-1 font-sans">
                  Tabla indexada de servicios autorizados en el sistema. Puedes filtrar por rango de fechas y descargarlas en un archivo de Excel (.xlsx).
                </p>
              </div>

              <div className="w-full xl:w-auto flex flex-col sm:flex-row xl:items-end gap-3 min-w-0">
                <div className="w-full sm:flex-1 xl:w-auto bg-[#090d16] p-3 rounded-xl border border-slate-800 space-y-2.5 min-w-0 box-border">
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-[10px] font-mono font-bold text-slate-400 uppercase tracking-wider whitespace-nowrap">
                      Rango de fechas
                    </span>
                    {(filterGeneralDesde || filterGeneralHasta) && (
                      <button
                        type="button"
                        onClick={() => { setFilterGeneralDesde(""); setFilterGeneralHasta(""); }}
                        className="text-[11px] font-mono text-red-600 hover:text-red-700 font-bold cursor-pointer whitespace-nowrap shrink-0"
                      >
                        ✕ Limpiar
                      </button>
                    )}
                  </div>
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                    <div className="min-w-0">
                      <label className="text-[10px] font-mono font-bold text-slate-500 uppercase block mb-1">
                        Desde
                      </label>
                      <input
                        type="date"
                        value={filterGeneralDesde}
                        onChange={(e) => setFilterGeneralDesde(e.target.value)}
                        className="w-full min-w-0 px-3 py-2 bg-slate-900 border border-slate-700 text-white rounded-lg text-xs font-mono focus:outline-none"
                      />
                    </div>
                    <div className="min-w-0">
                      <label className="text-[10px] font-mono font-bold text-slate-500 uppercase block mb-1">
                        Hasta
                      </label>
                      <input
                        type="date"
                        value={filterGeneralHasta}
                        onChange={(e) => setFilterGeneralHasta(e.target.value)}
                        className="w-full min-w-0 px-3 py-2 bg-slate-900 border border-slate-700 text-white rounded-lg text-xs font-mono focus:outline-none"
                      />
                    </div>
                  </div>
                </div>

                <button
                  type="button"
                  onClick={() => {
                    const uniqueParentsToExport = Array.from(
                      new Map(filteredApproved.map(item => [item.parentRequest?.id || item.parentId || item.id, item.parentRequest || item])).values()
                    );
                    handleExportToCSV(uniqueParentsToExport);
                  }}
                  disabled={filteredApproved.length === 0 || !puede(currentUser?.permisos, MODULOS.PLANILLA, "EXPORTAR")}
                  title={puede(currentUser?.permisos, MODULOS.PLANILLA, "EXPORTAR") ? undefined : "No tienes permiso para exportar"}
                  className="w-full sm:w-auto min-h-[42px] px-4 py-2.5 bg-emerald-600 hover:bg-emerald-700 text-white border border-emerald-600 text-xs font-bold rounded-xl transition duration-150 flex items-center justify-center gap-2 font-mono cursor-pointer disabled:opacity-40 disabled:pointer-events-none shrink-0"
                >
                  <Download className="w-4 h-4 shrink-0" /> EXPORTAR FILTRADOS A EXCEL
                </button>
              </div>
            </div>

            <div className="overflow-x-auto">
              {filteredApproved.length === 0 ? (
                <div className="py-16 text-center border border-dashed border-slate-800 rounded-xl bg-slate-900/10 font-mono text-xs text-slate-500">
                  No se encontraron programaciones aprobadas con los filtros indicados.
                </div>
              ) : (
                <table className="w-full text-xs text-left border-collapse min-w-[700px] font-mono">
                  <thead>
                    <tr className="border-b border-slate-800 text-slate-400 text-[10px] uppercase tracking-wider bg-slate-900/30">
                      <th className="py-3 px-3">ID</th>
                      <th className="py-3 px-3">Cliente / Empresa</th>
                      <th className="py-3 px-3">Proyecto / Obra</th>
                      <th className="py-3 px-3">Elemento / Rango</th>
                      <th className="py-3 px-3">Asistencia Confirmada</th>
                      <th className="py-3 px-3">Cantidad & Nomenclaturas</th>
                      <th className="py-3 px-3 text-right">Acciones</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-800/50">
                    {filteredApproved.map((item) => (
                      <tr key={item.id} className="hover:bg-[#111827]/40 transition duration-150">
                        <td className="py-3 px-3 font-bold text-amber-400">#{item.parentId || item.id}</td>
                        <td className="py-3 px-3">
                          <p className="font-bold text-white font-sans">{item.nombre_cliente}</p>
                          <p className="text-[10px] text-slate-400">{item.empresa_cliente}</p>
                        </td>
                        <td className="py-3 px-3 font-semibold text-slate-200 font-sans">{item.nombre_obra}</td>
                        <td className="py-3 px-3">
                          <div className="mb-1">
                            {getElementBadge(item.tipo_elemento, item.resumen_elementos, item.tipos_elemento)}
                          </div>
                          <span className="text-[10px] text-slate-300 font-bold block">
                            📅 {item.fecha_tentativa}
                          </span>
                          <span className="text-[10px] text-slate-400">
                            ⏰ {item.hora_tentativa} hrs ({item.tipo_programacion || "Día Único"})
                          </span>
                        </td>
                        <td className="py-3 px-3">
                          <p className="text-emerald-400 font-bold">{item.parentRequest?.fecha_hora_definitiva || "Sin Confirmar"}</p>
                          {item.parentRequest?.notas_admin && (
                            <p className="text-[10px] text-slate-400 italic font-sans max-w-[180px] truncate" title={item.parentRequest.notas_admin}>
                              Obs: "{item.parentRequest.notas_admin}"
                            </p>
                          )}
                        </td>
                        <td className="py-3 px-3 text-[11px]">
                          <p className="font-bold text-sky-400">{item.cantidad_tensados} puntos</p>
                          <p className="text-[9px] text-slate-500 truncate max-w-[150px]" title={item.nomenclaturas}>
                            {getCleanNomenclaturasList(item.nomenclaturas) || "S/N"}
                          </p>
                        </td>
                        <td className="py-3 px-3 text-right">
                          {puede(currentUser?.permisos, MODULOS.PLANILLA, "EDITAR") && (
                          <button
                            onClick={() => handleStartEdit(item)}
                            className="px-2.5 py-1.5 bg-amber-400/10 hover:bg-amber-400 hover:text-slate-950 rounded-lg border border-amber-400/20 text-xs font-bold transition flex items-center gap-1.5 font-mono ml-auto cursor-pointer"
                          >
                            <Edit className="w-3 h-3" /> EDITAR
                          </button>
                          )}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              )}
            </div>
          </div>
        );
      }

    case "clientes":
      return (
        <div className="space-y-6 w-full text-left">
          {/* Panel de Solicitudes de Registro Pendientes de Alta */}
          {pendingUsers.length > 0 && (
            <div className="bg-yellow-500/5 border border-yellow-500/20 p-5 rounded-2xl text-left space-y-3">
              <h3 className="text-xs font-mono font-bold text-amber-400 uppercase tracking-widest flex items-center gap-1.5">
                <Users className="w-4 h-4 animate-bounce" /> Solicitudes de Autoregistro Técnico Pendientes ({pendingUsers.length})
              </h3>
              <p className="text-xs text-slate-400">
                Valida y activa el acceso a los representantes de obra que se registraron desde la app móvil:
              </p>
              <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-3">
                {pendingUsers.map((usr) => (
                  <div key={usr.id} className="bg-[#0d1527] border border-slate-800 p-3.5 rounded-xl flex justify-between items-center gap-4">
                    <div className="space-y-1 min-w-0">
                      <p className="text-xs font-bold text-white truncate font-sans">{usr.nombre}</p>
                      <p className="text-[10px] text-slate-400 truncate font-sans">Empresa: {usr.empresa || "Sin declarar"}</p>
                      <p className="text-[10px] text-slate-500 font-mono truncate">{usr.correo}</p>
                    </div>
                    <button
                      onClick={() => handleApproveUser(usr.id, usr.nombre)}
                      disabled={activatingUserId === usr.id || !puede(currentUser?.permisos, MODULOS.CLIENTES, "EDITAR")}
                      className="px-3 py-1.5 bg-amber-400 hover:bg-amber-500 text-slate-950 text-xs font-bold rounded-lg transition shrink-0 cursor-pointer animate-pulse"
                    >
                      {activatingUserId === usr.id ? "Aprobando..." : "Dar de Alta"}
                    </button>
                  </div>
                ))}
              </div>
            </div>
          )}

          {/* CREACIÓN MANUAL DE CLIENTES */}
          <div className="grid grid-cols-1 xl:grid-cols-12 gap-6 text-left">
            {/* Formulario de Alta Manual */}
            <div className="xl:col-span-5 bg-[#0d1527] border border-slate-800 rounded-2xl p-6 space-y-4 shadow-lg flex flex-col justify-start">
              <div className="border-b border-slate-800 pb-3">
                {/* -------------------------------------
                    MODIFICADO
                    Soluciona: se quita el término "Mandante" de los títulos.
                    ------------------------------------- */}
                <h3 className="text-sm font-bold text-white font-mono uppercase tracking-wider flex items-center gap-2">
                  {editingClient ? "✏️ Editar Perfil de Cliente" : "👥 Registro Manual de Clientes"}
                </h3>
                {/* ------------------- FIN MODIFICACION ------------------- */}
                <p className="text-[11px] text-slate-400 mt-1 font-sans">
                  {editingClient
                    ? "Modifica las credenciales, empresa constructora y obras asignadas de este cliente."
                    : "Crea credenciales oficiales para un cliente. El cliente no puede autoregistrarse libremente."}
                </p>
              </div>

              <form onSubmit={handleCreateOrUpdateClient} className="space-y-4 text-xs font-mono">
                <div className="space-y-1">
                  <label className="text-[10px] font-bold text-slate-400 uppercase block">Nombre del Representante</label>
                  <input
                    type="text"
                    required
                    value={clientNombre}
                    onChange={(e) => setClientNombre(e.target.value)}
                    className="w-full px-3 py-2 bg-slate-900 border border-slate-700 text-white rounded-lg focus:outline-none focus:border-amber-400 font-sans"
                    placeholder="Ej. Ing. Carlos Pérez"
                  />
                </div>

                <div className="space-y-1">
                  <label className="text-[10px] font-bold text-slate-400 uppercase block">Empresa</label>
                  <input
                    type="text"
                    required
                    value={clientEmpresa}
                    onChange={(e) => setClientEmpresa(e.target.value)}
                    className="w-full px-3 py-2 bg-slate-900 border border-slate-700 text-white rounded-lg focus:outline-none focus:border-amber-400 font-sans"
                    placeholder="Nombre de la empresa / constructora"
                  />
                </div>

                <div className="space-y-1">
                  <label className="text-[10px] font-bold text-slate-400 uppercase block">Correo Electrónico (Usuario)</label>
                  <input
                    type="email"
                    required
                    value={clientCorreo}
                    onChange={(e) => setClientCorreo(e.target.value)}
                    className="w-full px-3 py-2 bg-slate-900 border border-slate-700 text-white rounded-lg focus:outline-none focus:border-amber-400"
                    placeholder="ejemplo@constructora.com"
                  />
                </div>

                <div className="space-y-1">
                  <label className="text-[10px] font-bold text-slate-400 uppercase block">
                    {editingClient ? "Contraseña (Dejar en blanco para no modificar)" : "Contraseña de Acceso"}
                  </label>
                  <input
                    type="password"
                    required={!editingClient}
                    value={clientContrasena}
                    onChange={(e) => setClientContrasena(e.target.value)}
                    className="w-full px-3 py-2 bg-slate-900 border border-slate-700 text-white rounded-lg focus:outline-none focus:border-amber-400"
                    placeholder={editingClient ? "••••••••" : "Contraseña segura"}
                  />
                </div>

                {/* OBRAS ASIGNADAS: obras creadas en Tensado */}
                <div className="p-3 bg-slate-900/60 rounded-xl border border-slate-800 space-y-3">
                  <label className="text-[10px] font-bold text-slate-400 uppercase block">Obras y Proyectos Asignados</label>
                  <div className="space-y-1.5 max-h-[180px] overflow-y-auto pr-1">
                    {obrasDisponibles.length === 0 ? (
                      <p className="text-[10px] text-slate-500 italic font-sans">
                        No hay obras creadas. Primero crea una obra en "Gestión de Obras".
                      </p>
                    ) : (
                      obrasDisponibles.map((obra) => (
                        <label key={obra.obra_id} className="flex items-center gap-2 text-xs font-mono text-slate-200 cursor-pointer">
                          <input
                            type="checkbox"
                            checked={clientObras.includes(obra.obra_id)}
                            onChange={() => toggleObraCliente(obra.obra_id)}
                            className="accent-amber-400 w-4 h-4 cursor-pointer"
                          />
                          <span>{`${obra.codigo_seguimiento} — ${obra.nombre_obra}`}</span>
                        </label>
                      ))
                    )}
                  </div>
                </div>

                <div className="flex gap-2">
                  <button
                    type="submit"
                    className="flex-grow py-2.5 bg-amber-400 hover:bg-amber-500 text-slate-950 font-black rounded-lg text-xs uppercase tracking-wider transition cursor-pointer"
                  >
                    {editingClient ? "Actualizar Cliente" : "Crear Cliente"}
                  </button>
                  {editingClient && (
                    <button
                      type="button"
                      onClick={() => {
                        setEditingClient(null);
                        setClientNombre("");
                        setClientEmpresa("");
                        setClientCorreo("");
                        setClientContrasena("");
                                                setClientObras([]);
                      }}
                      className="px-4 py-2.5 bg-slate-100 hover:bg-slate-200 text-slate-700 border border-slate-300 rounded-lg font-bold cursor-pointer transition"
                    >
                      Cancelar
                    </button>
                  )}
                </div>
              </form>
            </div>

            {/* Listado de Clientes Activos */}
            <div className="xl:col-span-7 bg-[#0d1527] border border-slate-800 rounded-2xl p-6 space-y-4 shadow-lg flex flex-col">
              <div className="border-b border-slate-800 pb-3 flex justify-between items-center">
                <div>
                  {/* -------------------------------------
                      MODIFICADO
                      Soluciona: se quita el término "Mandante" de los títulos.
                      ------------------------------------- */}
                  <h3 className="text-sm font-bold text-white font-mono uppercase tracking-wider flex items-center gap-2">
                    <Users className="w-4 h-4 text-sky-400" /> Directorio de Clientes y Empresas
                  </h3>
                  {/* ------------------- FIN MODIFICACION ------------------- */}
                  <p className="text-[11px] text-slate-400 mt-1 font-sans">
                    Visualiza todos los representantes de obra y constructores habilitados en el sistema junto a sus proyectos autorizados.
                  </p>
                </div>
              </div>

              <div className="overflow-x-auto flex-grow">
                {adminClients.length === 0 ? (
                  <div className="py-20 text-center text-slate-500 font-mono text-xs">
                    No hay clientes autorizados en el sistema. Créalos en el panel de la izquierda.
                  </div>
                ) : (
                  <table className="w-full text-xs text-left border-collapse font-mono min-w-[500px]">
                    <thead>
                      <tr className="border-b border-slate-800 text-slate-400 uppercase text-[9px] tracking-wider bg-slate-900/30">
                        <th className="py-2.5 px-3">Cliente / Empresa</th>
                        <th className="py-2.5 px-3">Usuario (Correo)</th>
                        <th className="py-2.5 px-3">Obras / Proyectos Asignados</th>
                        <th className="py-2.5 px-3 text-right">Acciones</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-800/40">
                      {adminClients.map((cli) => {
                        let assigned: string[] = [];
                        if (cli.obras_asignadas) {
                          if (Array.isArray(cli.obras_asignadas)) {
                            assigned = cli.obras_asignadas;
                          } else if (typeof cli.obras_asignadas === "string") {
                            try {
                              assigned = JSON.parse(cli.obras_asignadas);
                            } catch (e) {
                              assigned = cli.obras_asignadas.split(",").map((o: string) => o.trim()).filter(Boolean);
                            }
                          }
                        }
                        return (
                          <tr key={cli.id} className="hover:bg-slate-800/10 transition">
                            <td className="py-3 px-3">
                              <p className="font-bold text-white font-sans">{cli.nombre}</p>
                              <p className="text-[10px] text-slate-400">{cli.empresa}</p>
                            </td>
                            <td className="py-3 px-3 text-slate-300 font-mono">{cli.correo}</td>
                            <td className="py-3 px-3">
                              <div className="flex flex-wrap gap-1">
                                {assigned.length === 0 ? (
                                  <span className="text-rose-400 text-[10px] italic">Sin obras asignadas</span>
                                ) : (
                                  assigned.map((o: string, idx: number) => (
                                    <span key={idx} className="bg-red-50 text-red-700 text-[10px] px-2 py-0.5 rounded border border-red-200 font-bold font-sans">
                                      {o}
                                    </span>
                                  ))
                                )}
                              </div>
                            </td>
                            <td className="py-3 px-3 text-right">
                              {puede(currentUser?.permisos, MODULOS.CLIENTES, "EDITAR") && (
                              <button
                                type="button"
                                onClick={() => handleStartEditClient(cli)}
                                className="px-2.5 py-1 bg-amber-400/10 hover:bg-amber-400 hover:text-slate-950 text-amber-400 border border-amber-400/20 text-[10px] font-bold rounded cursor-pointer transition"
                              >
                                Editar
                              </button>
                              )}
                            </td>
                          </tr>
                        );
                      })}
                    </tbody>
                  </table>
                )}
              </div>
            </div>
          </div>
        </div>
      );

    default:
      return null;
  }
};

