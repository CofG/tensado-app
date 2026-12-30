import { cargarRegistro, seleccionarRegistro } from "./novedades";
import { apiFetch, bridge } from "./bridge";
// ============================================================================
// CLIENTE DE GESTIÓN DE USUARIOS (puerto 8003)
// Login, usuarios y permisos. Base: VITE_AUTH_API_URL.
// ============================================================================

import { esVistaAdministrador, tieneAlgunModulo } from "./permisos";

const AUTH_URL = (process.env.EXPO_PUBLIC_AUTH_API_URL || "").replace(/\/+$/, "").replace(/\/api$/i, "");
const SISTEMA_CODIGO = "TENSADO";
const EMPRESAS_KEY = "tensado_empresas_locales";
const empresasCache = new Map<string, string>();
let empresasHidratadas = false;

function hidratarEmpresasDesdeLs() {
  if (empresasHidratadas) return;
  empresasHidratadas = true;
  try {
    const raw = localStorage.getItem(EMPRESAS_KEY);
    if (!raw) return;
    const parsed = JSON.parse(raw);
    if (parsed && typeof parsed === "object") {
      Object.entries(parsed).forEach(([k, v]) => {
        if (typeof v === "string" && v.trim()) empresasCache.set(k, v.trim());
      });
    }
  } catch (_) {}
}

async function cargarEmpresasLocales(): Promise<void> {
  hidratarEmpresasDesdeLs();
  let desdeNativo: Record<string, string> = {};
  try {
    const raw = await bridge.getItem?.(EMPRESAS_KEY);
    if (raw) {
      const parsed = JSON.parse(raw);
      if (parsed && typeof parsed === "object") desdeNativo = parsed;
    }
  } catch (_) {}
  Object.entries(desdeNativo).forEach(([k, v]) => {
    if (typeof v === "string" && v.trim() && !empresasCache.has(k)) {
      empresasCache.set(k, v.trim());
    }
  });
  try {
    localStorage.setItem(EMPRESAS_KEY, JSON.stringify(Object.fromEntries(empresasCache)));
  } catch (_) {}
}

export function guardarEmpresaLocal(email?: string, empresa?: string, usuarioId?: number) {
  const emp = String(empresa || "").trim();
  if (!emp) return;
  hidratarEmpresasDesdeLs();
  if (email && email.trim()) empresasCache.set(email.trim().toLowerCase(), emp);
  if (usuarioId !== undefined && usuarioId !== null) empresasCache.set(`id:${usuarioId}`, emp);
  const json = JSON.stringify(Object.fromEntries(empresasCache));
  try {
    localStorage.setItem(EMPRESAS_KEY, json);
  } catch (_) {}
  bridge.setItem?.(EMPRESAS_KEY, json)?.catch(() => {});
}

export function obtenerEmpresaLocal(email?: string, usuarioId?: number): string {
  hidratarEmpresasDesdeLs();
  if (usuarioId !== undefined && usuarioId !== null) {
    const byId = empresasCache.get(`id:${usuarioId}`);
    if (byId) return byId;
  }
  if (email && email.trim()) {
    const byEmail = empresasCache.get(email.trim().toLowerCase());
    if (byEmail) return byEmail;
  }
  return "";
}

let authToken: string | null = null;
export function getAuthToken(): string | null {
  return authToken;
}

export function setAuthToken(token: string | null) {
  authToken = token;
  bridge.persist?.(token)?.catch(() => {});
}

// FastAPI responde { detail: string | [{ msg }] }
function extractErrorMessage(data: any, status: number): string {
  if (data && typeof data === "object") {
    const d = data.detail;
    if (typeof d === "string") return d;
    if (Array.isArray(d)) return d.map((x: any) => x?.msg || JSON.stringify(x)).join("; ");
    if (data.error || data.message) return data.error || data.message;
  }
  if (typeof data === "string" && data) return data;
  return `Error HTTP ${status}`;
}

export async function authRequest<T = any>(method: string, path: string, body?: unknown): Promise<T> {
  const headers: Record<string, string> = { Accept: "application/json" };
  if (body !== undefined) headers["Content-Type"] = "application/json";
  if (authToken) headers["Authorization"] = `Bearer ${authToken}`;

  let res: Response;
  try {
    res = await apiFetch(`${AUTH_URL}${path}`, {
      method,
      headers,
      body: body !== undefined ? JSON.stringify(body) : undefined
    });
  } catch (_) {
    throw new Error(`No se pudo conectar con la API de usuarios (${AUTH_URL || "sin VITE_AUTH_API_URL"}).`);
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

// Forma real de /api/autenticacion/mis-permisos:
// { usuario_id, username, sistemas: [{ codigo, nombre, rol: { nombre }, modulos: [...] }] }
type SistemaPermiso = { codigo?: string; rol?: { nombre?: string } };

export function sistemaTensado(permisos: any): SistemaPermiso | undefined {
  const sistemas: SistemaPermiso[] = Array.isArray(permisos?.sistemas) ? permisos.sistemas : [];
  return sistemas.find((s) => s.codigo?.toUpperCase() === SISTEMA_CODIGO);
}

export function tieneSistema(permisos: any, codigo: string): boolean {
  const sistemas: SistemaPermiso[] = Array.isArray(permisos?.sistemas) ? permisos.sistemas : [];
  return sistemas.some((s) => s.codigo?.toUpperCase() === codigo.toUpperCase());
}

// Rol dentro de TENSADO: "Administrador" da la vista de administrador; cualquier otro, la de cliente
export function esAdministrador(permisos: any): boolean {
  const nombre = sistemaTensado(permisos)?.rol?.nombre ?? "";
  return /admin/i.test(nombre);
}

// ---------------------------------------------------------------------------
// Login: iniciar sesión + permisos + verificación de acceso a TENSADO
// ---------------------------------------------------------------------------
export async function apiLogin(identificador: string, password: string) {
  const login = await authRequest<{ access_token: string; user: any }>(
    "POST",
    "/api/autenticacion/iniciar-sesion",
    { identificador: identificador.trim(), password }
  );
  setAuthToken(login.access_token);

  let permisos: any;
  try {
    permisos = await authRequest("GET", "/api/autenticacion/mis-permisos");
  } catch (err: any) {
    setAuthToken(null);
    throw new Error(`No se pudieron obtener los permisos del usuario: ${err.message}`);
  }
  if (!tieneSistema(permisos, SISTEMA_CODIGO)) {
    setAuthToken(null);
    throw new Error(`Tu usuario no tiene asignado el sistema ${SISTEMA_CODIGO}.`);
  }
  if (!tieneAlgunModulo(permisos)) {
    setAuthToken(null);
    throw new Error("Tu usuario no tiene módulos asignados en el sistema de Tensado. Pide acceso al administrador.");
  }

  const u = login.user;
  seleccionarRegistro(u.usuario_id);
  await Promise.all([cargarRegistro(u.usuario_id), cargarEmpresasLocales()]);
  const empresaBackend = String(u.empresa || "").trim();
  const empresa = empresaBackend || obtenerEmpresaLocal(u.email, u.usuario_id);
  if (empresaBackend) guardarEmpresaLocal(u.email, empresaBackend, u.usuario_id);
  return {
    token: login.access_token,
    usuario: {
      id: u.usuario_id,
      nombre: u.nombre,
      username: u.username,
      correo: u.email,
      // Vista según los módulos de TENSADO asignados al usuario
      rol: esVistaAdministrador(permisos) ? "ADMINISTRADOR" : "CLIENTE",
      empresa,
      estado: u.activo ? "ACTIVO" : "INACTIVO",
      obras_asignadas: [] as string[],
      permisos
    }
  };
}

export function apiLogout() {
  setAuthToken(null);
}

// ---------------------------------------------------------------------------
// Usuarios del sistema TENSADO. El administrador solo puede administrar usuarios
// que tengan acceso a TENSADO en Gestión de Usuarios (no toca otros sistemas).
// ---------------------------------------------------------------------------
export interface UsuarioApi {
  usuario_id: number;
  username: string;
  nombre: string;
  email: string;
  empresa?: string | null;
  activo: boolean;
  created_at?: string;
  updated_at?: string;
}

export interface UsuarioTensado {
  usuario_id: number;
  username: string;
  nombre: string;
  email: string;
  empresa?: string | null;
  rol: { rol_id: number; nombre: string };
}

const esAdminRol = (u: UsuarioTensado) => /admin/i.test(u.rol?.nombre ?? "");

let sistemaIdTensadoCache: number | null = null;
async function getSistemaIdTensado(): Promise<number> {
  if (sistemaIdTensadoCache) return sistemaIdTensadoCache;
  const sistemas = await authRequest<any[]>("GET", "/api/sistemas");
  const sistema = sistemas.find((x) => x.codigo?.toUpperCase() === SISTEMA_CODIGO && x.activo);
  if (!sistema) throw new Error(`El sistema ${SISTEMA_CODIGO} no existe o está inactivo en Gestión de Usuarios.`);
  sistemaIdTensadoCache = sistema.sistema_id;
  return sistema.sistema_id;
}

async function getRolClienteTensadoId(): Promise<number> {
  const sistemaId = await getSistemaIdTensado();
  const roles = await authRequest<any[]>("GET", "/api/roles");
  const rol = roles.find((x) => x.sistema_id === sistemaId && x.activo && /cliente/i.test(x.nombre));
  if (!rol) throw new Error(`No existe un rol "Cliente" activo en ${SISTEMA_CODIGO}.`);
  return rol.rol_id;
}

// Usuarios con acceso a TENSADO (incluye administradores y clientes)
export async function apiListUsuariosTensado(): Promise<UsuarioTensado[]> {
  const r = await authRequest<{ codigo_sistema: string; usuarios: UsuarioTensado[] }>(
    "GET",
    `/api/usuarios/por-sistema/${SISTEMA_CODIGO}`
  );
  return r.usuarios;
}

export async function apiListUsuarios(): Promise<UsuarioApi[]> {
  return authRequest<UsuarioApi[]>("GET", "/api/usuarios");
}

// Clientes de TENSADO (usuarios con acceso a TENSADO que no son administradores), con estado de activación
async function clientesTensado() {
  await cargarEmpresasLocales();
  const [tensado, todos] = await Promise.all([apiListUsuariosTensado(), apiListUsuarios()]);
  const porId = new Map(todos.map((u) => [u.usuario_id, u]));
  return tensado
    .filter((u) => !esAdminRol(u))
    .map((u) => {
      const detalle = porId.get(u.usuario_id);
      return {
        ...u,
        empresa: detalle?.empresa ?? u.empresa ?? "",
        activo: detalle?.activo ?? false
      };
    });
}

// Lanza error si el usuario no tiene acceso a TENSADO
async function assertUsuarioTensado(usuarioId: number) {
  const ids = new Set((await apiListUsuariosTensado()).map((u) => u.usuario_id));
  if (!ids.has(usuarioId)) {
    throw new Error("Solo puedes administrar usuarios con acceso a TENSADO.");
  }
}

const mapCliente = (u: { usuario_id: number; nombre: string; email: string; empresa?: string | null; activo: boolean }) => ({
  id: u.usuario_id,
  nombre: u.nombre,
  correo: u.email,
  contrasena: "",
  empresa: String(u.empresa || "").trim() || obtenerEmpresaLocal(u.email, u.usuario_id),
  estado: u.activo ? "ACTIVO" : "INACTIVO",
  rol: "CLIENTE",
  obras_asignadas: [] as string[]
});

export async function apiGetAdminClients() {
  return (await clientesTensado()).map(mapCliente);
}

export async function apiGetPendingUsers() {
  return (await clientesTensado()).filter((u) => !u.activo).map(mapCliente);
}

export async function apiActivateUser(userId: number) {
  await assertUsuarioTensado(userId);
  await authRequest("PUT", `/api/usuarios/${userId}`, { activo: true });
  return { success: true };
}

// Crea el usuario en Gestión de Usuarios y le da acceso a TENSADO con rol Cliente.
// Si la asignación falla, se elimina el usuario para no dejar una cuenta sin acceso.
async function crearClienteTensado(data: { nombre: string; correo: string; empresa?: string; contrasena: string; activo: boolean }) {
  const email = data.correo.trim().toLowerCase();
  const empresa = String(data.empresa || "").trim();
  const creado = await authRequest<UsuarioApi>("POST", "/api/usuarios", {
    username: email.split("@")[0],
    nombre: data.nombre.trim(),
    email,
    password: data.contrasena.trim(),
    activo: data.activo,
    ...(empresa ? { empresa } : {})
  });
  try {
    await authRequest("POST", "/api/asignaciones/usuarios", {
      usuario_id: creado.usuario_id,
      sistema_id: await getSistemaIdTensado(),
      rol_id: await getRolClienteTensadoId()
    });
  } catch (err) {
    await authRequest("DELETE", `/api/usuarios/${creado.usuario_id}`).catch(() => {});
    throw err;
  }
  if (empresa) guardarEmpresaLocal(email, empresa, creado.usuario_id);
  return mapCliente({ ...creado, empresa: creado.empresa || empresa, activo: data.activo });
}

export async function apiSaveAdminClient(payload: any, editingId?: number | null) {
  const empresa = String(payload.empresa || "").trim();
  if (editingId) {
    await assertUsuarioTensado(editingId);
    const body: any = {
      nombre: payload.nombre?.trim(),
      email: payload.correo?.trim().toLowerCase(),
      ...(empresa ? { empresa } : {})
    };
    if (payload.contrasena && payload.contrasena.trim()) body.password = payload.contrasena.trim();
    const u = await authRequest<UsuarioApi>("PUT", `/api/usuarios/${editingId}`, body);
    if (empresa) guardarEmpresaLocal(body.email, empresa, editingId);
    return mapCliente({ ...u, empresa: u.empresa || empresa });
  }
  return crearClienteTensado({
    nombre: payload.nombre,
    correo: payload.correo,
    empresa,
    contrasena: payload.contrasena,
    activo: true
  });
}

// Autoregistro: la cuenta queda inactiva con acceso a TENSADO hasta que un administrador la active
export async function apiRegisterUser(data: { nombre: string; correo: string; empresa: string; contrasena: string }) {
  return crearClienteTensado({ ...data, activo: false });
}
