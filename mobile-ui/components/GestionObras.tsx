import React, { useEffect, useMemo, useState } from "react";
import { crmListOportunidadesTensado, esOportunidadTensado, type Oportunidad } from "../services/apiCrm";
import { apiListUsuariosTensado, type UsuarioTensado } from "../services/apiService";
import { MODULOS, puede } from "../services/permisos";
import { AlertBanner } from "./AlertBanner";
import {
  tensadoListObras,
  tensadoCrearObra,
  tensadoActualizarEstadoObra,
  tensadoListObraUsuarios,
  tensadoAsignarUsuario,
  tensadoRetirarUsuario,
  type Obra,
  type ObraUsuario,
  type EstadoObra
} from "../services/apiTensado";

async function listarTodasLasObras() {
  const obras: Obra[] = [];
  for (let skip=0;;skip+=100) {
    const page = await tensadoListObras(skip,100);
    obras.push(...page);
    if (page.length < 100) return obras;
  }
}

const ESTADOS: EstadoObra[] = ["ACTIVA", "INACTIVA", "FINALIZADA"];

// Gestión de obras (solo administrador): crea obras desde oportunidades ganadas del CRM
export const GestionObras: React.FC<{ permisos?: any }> = ({ permisos }) => {
  // Gestión de Obras: CREAR -> crear obra; EDITAR -> cambiar estado y asignar/quitar usuarios
  const puedeCrear = puede(permisos, MODULOS.OBRAS, "CREAR");
  const puedeEditar = puede(permisos, MODULOS.OBRAS, "EDITAR");
  const [oportunidades, setOportunidades] = useState<Oportunidad[]>([]);
  const [obras, setObras] = useState<Obra[]>([]);
  const [seleccionada, setSeleccionada] = useState<string>("");
  const [cargando, setCargando] = useState(false);
  const [creando, setCreando] = useState(false);
  const [error, setError] = useState("");
  const [mensaje, setMensaje] = useState("");
  const [usuariosTensado, setUsuariosTensado] = useState<UsuarioTensado[]>([]);
  const [obraSeleccionada, setObraSeleccionada] = useState<Obra | null>(null);
  const [asignaciones, setAsignaciones] = useState<ObraUsuario[]>([]);
  const [usuarioAAsignar, setUsuarioAAsignar] = useState("");

  const cargar = async () => {
    setCargando(true);
    setError("");
    try {
      const [ops, obrasList, usuarios] = await Promise.all([
        crmListOportunidadesTensado(),
        listarTodasLasObras(),
        apiListUsuariosTensado()
      ]);
      setOportunidades(ops);
      setObras(obrasList);
      setUsuariosTensado(usuarios);
    } catch (e: any) {
      setError(e.message || "No se pudieron cargar los datos.");
    } finally {
      setCargando(false);
    }
  };

  useEffect(() => {
    cargar();
  }, []);

  // Oportunidades elegibles que todavía no tienen obra en Tensado
  const disponibles = useMemo(() => {
    const conObra = new Set(obras.map((o) => o.oportunidad_id));
    return oportunidades.filter((o) => esOportunidadTensado(o) && !conObra.has(o.id));
  }, [oportunidades, obras]);

  const crearObra = async () => {
    if (!puedeCrear || !seleccionada) return;
    setCreando(true);
    setError("");
    setMensaje("");
    try {
      const nueva = await tensadoCrearObra(Number(seleccionada));
      setMensaje(`Obra "${nueva.nombre_obra}" creada (${nueva.codigo_seguimiento}).`);
      setSeleccionada("");
      await cargar();
    } catch (e: any) {
      setError(e.message || "No se pudo crear la obra.");
    } finally {
      setCreando(false);
    }
  };

  const cambiarEstado = async (obra: Obra, estado: EstadoObra) => {
    if (!puedeEditar) return;
    setError("");
    setMensaje("");
    try {
      await tensadoActualizarEstadoObra(obra.obra_id, estado);
      setObras((prev) => prev.map((o) => (o.obra_id === obra.obra_id ? { ...o, estado } : o)));
    } catch (e: any) {
      setError(e.message || "No se pudo actualizar el estado.");
    }
  };

  const nombreUsuario = (id: number, empresaObra?: string | null) => {
    const u = usuariosTensado.find((x) => x.usuario_id === id);
    const emp = String(empresaObra || u?.empresa || "").trim();
    const base = u ? `${u.nombre} (${u.username})` : `Usuario #${id}`;
    return emp ? `${base} — ${emp}` : base;
  };

  const cargarAsignaciones = async (obra: Obra) => {
    setError("");
    try {
      const lista = await tensadoListObraUsuarios(obra.obra_id);
      setAsignaciones(lista.filter((a) => a.activo));
    } catch (e: any) {
      setError(e.message || "No se pudieron cargar los usuarios de la obra.");
    }
  };

  const seleccionarObra = async (obra: Obra) => {
    setObraSeleccionada(obra);
    setUsuarioAAsignar("");
    setMensaje("");
    await cargarAsignaciones(obra);
  };

  // Solo usuarios con acceso a TENSADO que todavía no están asignados a la obra
  const candidatos = usuariosTensado.filter((u) => !asignaciones.some((a) => a.usuario_id === u.usuario_id));

  const asignarUsuario = async () => {
    if (!puedeEditar || !obraSeleccionada || !usuarioAAsignar) return;
    setError("");
    setMensaje("");
    try {
      await tensadoAsignarUsuario(obraSeleccionada.obra_id, Number(usuarioAAsignar));
      setMensaje(`Usuario asignado a "${obraSeleccionada.nombre_obra}".`);
      setUsuarioAAsignar("");
      await cargarAsignaciones(obraSeleccionada);
    } catch (e: any) {
      setError(e.message || "No se pudo asignar el usuario.");
    }
  };

  const quitarUsuario = async (asignacion: ObraUsuario) => {
    if (!puedeEditar) return;
    if (!obraSeleccionada) return;
    setError("");
    setMensaje("");
    try {
      await tensadoRetirarUsuario(obraSeleccionada.obra_id, asignacion.obra_usuario_id);
      setMensaje("Acceso retirado.");
      await cargarAsignaciones(obraSeleccionada);
    } catch (e: any) {
      setError(e.message || "No se pudo retirar el acceso.");
    }
  };

  return (
    <div className="w-full max-w-full min-w-0 space-y-5 text-slate-100 overflow-x-hidden">
      <div>
        <h2 className="text-lg font-bold text-white font-mono uppercase">Gestión de Obras</h2>
        <p className="text-xs text-slate-400">Crea obras a partir de oportunidades ganadas del CRM.</p>
      </div>

      {error && (
        <AlertBanner variant="error">⚠️ {error}</AlertBanner>
      )}
      {mensaje && (
        <AlertBanner variant="success">✅ {mensaje}</AlertBanner>
      )}

      {puedeCrear && (
      <div className="w-full max-w-full min-w-0 p-4 bg-[#111827]/40 border border-slate-800 rounded-xl space-y-3 box-border">
        <label className="text-[10px] font-bold text-slate-400 uppercase tracking-wider block">
          Oportunidad del CRM
        </label>
        <div className="flex flex-col sm:flex-row gap-2.5 w-full min-w-0">
          <select
            value={seleccionada}
            onChange={(e) => setSeleccionada(e.target.value)}
            disabled={cargando || creando}
            className="w-full min-w-0 max-w-full sm:flex-1 text-xs px-3 py-2.5 bg-[#090d16] border border-slate-700 text-white rounded-lg focus:outline-none focus:border-amber-400 font-mono truncate"
          >
            <option value="">
              {cargando ? "Cargando oportunidades..." : disponibles.length ? "Selecciona una oportunidad" : "No hay oportunidades disponibles"}
            </option>
            {disponibles.map((o) => (
              <option key={o.id} value={o.id}>
                {`${o.codigo_seguimiento} — ${o.nombre_proyecto}`}
              </option>
            ))}
          </select>
          <button
            onClick={crearObra}
            disabled={!seleccionada || creando}
            className="w-full sm:w-auto shrink-0 min-h-[40px] px-4 py-2 bg-amber-400 hover:bg-amber-500 disabled:opacity-50 text-slate-950 font-black rounded-lg text-xs uppercase tracking-wider cursor-pointer"
          >
            {creando ? "Creando..." : "Crear obra"}
          </button>
        </div>
      </div>
      )}

      <div className="w-full max-w-full min-w-0 bg-[#111827]/40 border border-slate-800 rounded-xl overflow-hidden md:overflow-x-auto">
        <table className="w-full text-xs font-mono">
          <thead className="text-slate-400 uppercase text-[10px] border-b border-slate-800">
            <tr>
              <th className="text-left px-3 py-2">Código</th>
              <th className="text-left px-3 py-2">Obra</th>
              <th className="text-left px-3 py-2">Inicio</th>
              <th className="text-left px-3 py-2">Estado</th>
              <th className="text-left px-3 py-2">Usuarios</th>
            </tr>
          </thead>
          <tbody>
            {obras.length === 0 && (
              <tr>
                <td colSpan={5} className="px-3 py-6 text-center text-slate-500">
                  {cargando ? "Cargando obras..." : "Todavía no hay obras."}
                </td>
              </tr>
            )}
            {obras.map((o) => (
              <tr key={o.obra_id} className="border-b border-slate-800/60">
                <td className="px-3 py-2 text-amber-300 font-bold">{o.codigo_seguimiento}</td>
                <td className="px-3 py-2 min-w-0 break-words">{o.nombre_obra}</td>
                <td className="px-3 py-2">{o.fecha_inicio_proyecto || "—"}</td>
                <td className="px-3 py-2">
                  <select
                    value={o.estado}
                    onChange={(e) => cambiarEstado(o, e.target.value as EstadoObra)}
                    disabled={!puedeEditar}
                    className="w-full sm:w-auto max-w-full text-xs px-2 py-1.5 bg-[#090d16] border border-slate-700 text-white rounded focus:outline-none focus:border-amber-400"
                  >
                    {ESTADOS.map((est) => (
                      <option key={est} value={est}>
                        {est}
                      </option>
                    ))}
                  </select>
                </td>
                <td className="px-3 py-2">
                  <button
                    onClick={() => seleccionarObra(o)}
                    className={`w-full sm:w-auto max-w-full px-2.5 py-1.5 rounded border text-[11px] font-bold cursor-pointer transition ${
                      obraSeleccionada?.obra_id === o.obra_id
                        ? "bg-red-600 border-red-600 text-white hover:bg-red-700"
                        : "bg-white border-red-300 text-red-700 hover:bg-red-50"
                    }`}
                  >
                    Gestionar
                  </button>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>

      {obraSeleccionada && (
        <div className="w-full max-w-full min-w-0 p-4 bg-white border border-slate-300 rounded-xl space-y-4 shadow-sm box-border">
          <div>
            <h3 className="text-sm font-bold text-slate-900 font-mono break-words">Usuarios de "{obraSeleccionada.nombre_obra}"</h3>
            <p className="text-[11px] text-slate-600">Solo aparecen usuarios con acceso a TENSADO en Gestión de Usuarios.</p>
          </div>

          <div className="space-y-2">
            {asignaciones.length === 0 && <p className="text-xs text-slate-600 font-mono">Ningún usuario asignado.</p>}
            {asignaciones.map((a) => (
              <div key={a.obra_usuario_id} className="flex flex-wrap items-center justify-between gap-2 text-xs font-mono border-b border-slate-200 pb-2 min-w-0">
                <span className="text-slate-900 font-semibold min-w-0 break-words flex-1">{nombreUsuario(a.usuario_id, a.empresa)}</span>
                {puedeEditar && (
                <button
                  onClick={() => quitarUsuario(a)}
                  className="shrink-0 px-2.5 py-1.5 bg-red-600 hover:bg-red-700 text-white border border-red-600 rounded font-bold cursor-pointer transition"
                >
                  Quitar
                </button>
                )}
              </div>
            ))}
          </div>

          {puedeEditar && (
          <div className="flex flex-col sm:flex-row gap-2.5 w-full min-w-0">
            <select
              value={usuarioAAsignar}
              onChange={(e) => setUsuarioAAsignar(e.target.value)}
              className="w-full min-w-0 max-w-full sm:flex-1 text-xs px-3 py-2.5 bg-[#090d16] border border-slate-700 text-white rounded-lg focus:outline-none focus:border-amber-400 font-mono truncate"
            >
              <option value="">{candidatos.length ? "Selecciona un usuario" : "No hay usuarios disponibles"}</option>
              {candidatos.map((u) => (
                <option key={u.usuario_id} value={u.usuario_id}>
                  {`${u.nombre} (${u.username})`}
                </option>
              ))}
            </select>
            <button
              onClick={asignarUsuario}
              disabled={!usuarioAAsignar}
              className="w-full sm:w-auto shrink-0 min-h-[40px] px-4 py-2 bg-amber-400 hover:bg-amber-500 disabled:opacity-50 text-slate-950 font-black rounded-lg text-xs uppercase tracking-wider cursor-pointer"
            >
              Asignar
            </button>
          </div>
          )}
        </div>
      )}
    </div>
  );
};

export default GestionObras;
