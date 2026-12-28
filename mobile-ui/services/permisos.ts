// ============================================================================
// Permisos por módulo del sistema TENSADO ("Programacion de Tensado" en Gestión de Usuarios)
// Se leen de /api/autenticacion/mis-permisos (sistemas[].modulos[].acciones).
// Solo se habilita lo que el usuario tiene asignado; sin módulos no tiene acceso.
// ============================================================================

// Nombres de módulo tal como están en Gestión de Usuarios (se comparan sin tildes ni mayúsculas)
export const MODULOS = {
  NUEVA_SOLICITUD: "Nueva Solicitud",
  MIS_SOLICITUDES: "Mis Solicitudes",
  NOTIFICACIONES: "Notificaciones",
  DASHBOARD: "Dashboard y Calendario",
  BANDEJA: "Bandeja Recibidos",
  PLANILLA: "Planilla General",
  OBRAS: "Gestión de Obras",
  CLIENTES: "Gestión de Clientes"
} as const;

export type Modulo = (typeof MODULOS)[keyof typeof MODULOS];
export type Accion = "VER" | "CREAR" | "EDITAR" | "APROBAR" | "RECHAZAR" | "EXPORTAR";

const SISTEMA_CODIGO = "TENSADO";

const MODULOS_CLIENTE: Modulo[] = [MODULOS.NUEVA_SOLICITUD, MODULOS.MIS_SOLICITUDES, MODULOS.NOTIFICACIONES];
const MODULOS_ADMIN: Modulo[] = [MODULOS.DASHBOARD, MODULOS.BANDEJA, MODULOS.PLANILLA, MODULOS.OBRAS, MODULOS.CLIENTES];

// Pestaña de la app para cada módulo
export const PESTANA_DE_MODULO: Record<string, string> = {
  [MODULOS.NUEVA_SOLICITUD]: "nueva_solicitud",
  [MODULOS.MIS_SOLICITUDES]: "mis_solicitudes",
  [MODULOS.NOTIFICACIONES]: "notificaciones",
  [MODULOS.DASHBOARD]: "dashboard",
  [MODULOS.BANDEJA]: "bandeja",
  [MODULOS.PLANILLA]: "planilla",
  [MODULOS.OBRAS]: "obras",
  [MODULOS.CLIENTES]: "clientes"
};

const normalizar = (s: unknown): string =>
  String(s ?? "")
    .normalize("NFD")
    .replace(/[̀-ͯ]/g, "")
    .replace(/&/g, " y ")
    .replace(/[_\-]+/g, " ")
    .replace(/\s+/g, " ")
    .trim()
    .toLowerCase();

const texto = (o: any, claves: string[]): string => {
  if (typeof o === "string") return o;
  for (const k of claves) {
    const v = o?.[k];
    if (typeof v === "string" && v.trim()) return v;
    if (v && typeof v === "object" && typeof v.nombre === "string") return v.nombre;
  }
  return "";
};

const CLAVES_MODULO = ["nombre", "modulo", "nombre_modulo", "modulo_nombre", "descripcion", "codigo"];
const CLAVES_ACCION = ["accion", "nombre_accion", "accion_nombre", "nombre", "codigo"];
const CLAVES_LISTA = ["permisos", "acciones", "permisos_modulo"];

// Mapa módulo (normalizado) -> acciones (en mayúsculas). null si el usuario no trae módulos.
export function mapaPermisos(permisos: any): Map<string, Set<string>> | null {
  const sistemas: any[] = Array.isArray(permisos?.sistemas) ? permisos.sistemas : [];
  const sistema = sistemas.find((s) => String(s?.codigo ?? "").toUpperCase() === SISTEMA_CODIGO);
  if (!sistema) return null;

  const mapa = new Map<string, Set<string>>();
  const agregar = (modulo: string, accion: string) => {
    const m = normalizar(modulo);
    const a = normalizar(accion).toUpperCase();
    if (!m || !a) return;
    if (!mapa.has(m)) mapa.set(m, new Set());
    mapa.get(m)!.add(a);
  };

  // Forma oficial: sistemas[].modulos = [{ modulo_id, codigo, nombre, acciones: ["VER", "CREAR", ...] }]
  // El módulo se registra por su nombre y también por su código (ej. "NUEVA_SOLICITUD").
  const modulos: any[] = Array.isArray(sistema.modulos) ? sistema.modulos : [];
  for (const mod of modulos) {
    const claves = new Set(
      [texto(mod, CLAVES_MODULO), typeof mod?.codigo === "string" ? mod.codigo : ""].filter(Boolean)
    );
    const lista = CLAVES_LISTA.map((k) => mod?.[k]).find(Array.isArray) as any[] | undefined;
    for (const clave of claves) {
      if (lista) {
        for (const p of lista) agregar(clave, texto(p, CLAVES_ACCION));
      } else {
        // Módulo sin lista de acciones: se interpreta como acceso de lectura
        agregar(clave, "VER");
      }
    }
  }

  // Forma 2: sistemas[].permisos = [{ accion, modulo: "Nombre" | { nombre } }]
  const sueltos: any[] = Array.isArray(sistema.permisos) ? sistema.permisos : [];
  for (const p of sueltos) {
    agregar(texto(p, ["modulo", "nombre_modulo", "modulo_nombre"]), texto(p, CLAVES_ACCION));
  }

  return mapa.size > 0 ? mapa : null;
}

// ¿El usuario puede hacer `accion` en `modulo`? Solo lo que viene en mis-permisos; sin módulos, nada.
export function puede(permisos: any, modulo: Modulo, accion: Accion): boolean {
  const mapa = mapaPermisos(permisos);
  if (!mapa) return false;
  return mapa.get(normalizar(modulo))?.has(accion) ?? false;
}

// Vista de administración si puede ver algún módulo de administración; si no, vista de cliente
export function esVistaAdministrador(permisos: any): boolean {
  return MODULOS_ADMIN.some((m) => puede(permisos, m, "VER"));
}

// Pestañas que el usuario puede ver, en el orden del menú
export function pestanasPermitidas(permisos: any): string[] {
  const modulos = esVistaAdministrador(permisos) ? MODULOS_ADMIN : MODULOS_CLIENTE;
  return modulos.filter((m) => puede(permisos, m, "VER")).map((m) => PESTANA_DE_MODULO[m]);
}

// ¿Tiene al menos un módulo de TENSADO con VER? (si no, no puede entrar)
export function tieneAlgunModulo(permisos: any): boolean {
  return [...MODULOS_CLIENTE, ...MODULOS_ADMIN].some((m) => puede(permisos, m, "VER"));
}

// Editar una solicitud desde una pestaña: EDITAR en el módulo de esa pestaña
const MODULO_EDICION: Record<string, Modulo> = {
  nueva_solicitud: MODULOS.MIS_SOLICITUDES,
  mis_solicitudes: MODULOS.MIS_SOLICITUDES,
  notificaciones: MODULOS.MIS_SOLICITUDES,
  dashboard: MODULOS.DASHBOARD,
  bandeja: MODULOS.BANDEJA,
  planilla: MODULOS.PLANILLA
};

export function puedeEditarDesde(permisos: any, pestana: string): boolean {
  const modulo = MODULO_EDICION[pestana];
  return modulo ? puede(permisos, modulo, "EDITAR") : false;
}

// Dictamen en Bandeja Recibidos: aprobar -> APROBAR, rechazar -> RECHAZAR, otro estado -> EDITAR
export function puedeDictaminar(permisos: any, estado: string): boolean {
  const e = String(estado || "").toUpperCase();
  if (e.startsWith("APROB") || e.startsWith("ACEPT")) return puede(permisos, MODULOS.BANDEJA, "APROBAR");
  if (e.startsWith("RECHAZ")) return puede(permisos, MODULOS.BANDEJA, "RECHAZAR");
  return puede(permisos, MODULOS.BANDEJA, "EDITAR");
}

// Crear solicitudes: CREAR en Nueva Solicitud o en Mis Solicitudes, o EDITAR en Nueva Solicitud
export function puedeCrearSolicitud(permisos: any): boolean {
  return (
    puede(permisos, MODULOS.NUEVA_SOLICITUD, "CREAR") ||
    puede(permisos, MODULOS.NUEVA_SOLICITUD, "EDITAR") ||
    puede(permisos, MODULOS.MIS_SOLICITUDES, "CREAR")
  );
}
