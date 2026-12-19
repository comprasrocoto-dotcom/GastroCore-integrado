"use client";

import { useMemo, useState } from "react";
import { useFormState, useFormStatus } from "react-dom";
import { actualizarUsuario, type EstadoUsuario, type UsuarioParaEditar } from "./actions";
import type { MarcaAdmin } from "@/lib/data/marcas";
import type { RolRow } from "@/lib/data/roles";
import { MODULOS_DISPONIBLES, type Modulo } from "@/lib/auth/modulos";

const ETIQUETA_MODULO: Record<Modulo, string> = {
  insumos: "Insumos",
  subrecetas: "Subrecetas",
  recetas: "Recetas",
  familias: "Familias",
  configuracion: "Configuración",
  manual: "Manual",
  recetario: "Recetario",
  fabricaciones: "Fabricaciones",
  evaluaciones: "Evaluaciones",
};

const inputClase =
  "rounded-lg border border-slate-300 px-2 py-1.5 text-sm outline-none focus:border-[#1E3A5F]";

const estadoInicial: EstadoUsuario = { error: null };

function BotonGuardar() {
  const { pending } = useFormStatus();
  return (
    <button type="submit" disabled={pending} className="btn-primary">
      {pending ? "Guardando…" : "Guardar cambios"}
    </button>
  );
}

/**
 * Editar un usuario que ya existe — rol, sedes, módulos permitidos y
 * área. A propósito no se puede cambiar nombre ni correo desde acá (ver
 * `actualizarUsuario` en actions.ts). El rol sí se puede cambiar desde
 * el 27/10, junto con los roles reales. La contraseña se cambia en un
 * formulario aparte debajo de este (ver `CambiarPasswordForm`), para no
 * mezclar un cambio de contraseña con el resto de los campos.
 */
export default function EditarUsuarioForm({
  usuario,
  marcas,
  roles,
}: {
  usuario: UsuarioParaEditar;
  marcas: MarcaAdmin[];
  roles: RolRow[];
}) {
  const [estado, formAction] = useFormState(actualizarUsuario, estadoInicial);

  const [rol, setRol] = useState<string>(usuario.rol);
  const rolSeleccionado = roles.find((r) => r.nombre === rol);

  // El alcance inicial se infiere de los datos ya guardados: si tiene
  // sedes asignadas es "sede", si tiene marca_id sin sedes es "marca", y
  // si no tiene ninguna de las dos es "todas" (caso raro acá — el Admin
  // multi-marca no se edita desde esta pantalla, ve todo siempre).
  const alcanceInicial: "todas" | "marca" | "sede" =
    usuario.sede_ids.length > 0 ? "sede" : usuario.marca_id ? "marca" : "todas";

  const [alcance, setAlcance] = useState<"todas" | "marca" | "sede">(alcanceInicial);
  const [sedesElegidas, setSedesElegidas] = useState<string[]>(usuario.sede_ids);
  const [sinRestricciones, setSinRestricciones] = useState(usuario.modulos === null);
  const [modulosElegidos, setModulosElegidos] = useState<Modulo[]>(
    (usuario.modulos ?? []) as Modulo[]
  );
  const [area, setArea] = useState<"" | "BAR" | "COCINA">(usuario.area ?? "");

  const alcanceEfectivo = rolSeleccionado?.accesoTotal ? alcance : "sede";

  const marcasConSedes = useMemo(() => marcas.filter((m) => m.sedes.length > 0), [marcas]);

  function alternarSede(sedeId: string, marcada: boolean) {
    setSedesElegidas((actual) =>
      marcada ? [...actual, sedeId] : actual.filter((id) => id !== sedeId)
    );
  }

  function alternarModulo(modulo: Modulo, marcado: boolean) {
    setModulosElegidos((actual) =>
      marcado ? [...actual, modulo] : actual.filter((m) => m !== modulo)
    );
  }

  return (
    <form action={formAction} className="card flex flex-col gap-4 p-4" style={{ maxWidth: 480 }}>
      <input type="hidden" name="id" value={usuario.id} />

      <div>
        <p className="text-sm font-medium">{usuario.nombre}</p>
        <p className="text-xs" style={{ color: "var(--muted)" }}>
          {usuario.email}
        </p>
        <p className="mt-1 text-xs" style={{ color: "var(--muted)" }}>
          El nombre y el correo no se cambian desde acá. La contraseña sí, más abajo.
        </p>
      </div>

      <label className="flex flex-col gap-1">
        <span className="text-xs font-medium uppercase tracking-wide text-slate-500">Rol</span>
        <select
          name="rol"
          value={rol}
          onChange={(e) => setRol(e.target.value)}
          className={inputClase}
        >
          {roles.map((r) => (
            <option key={r.id} value={r.nombre}>
              {r.nombre}
              {r.accesoTotal ? " — acceso total" : ""}
            </option>
          ))}
        </select>
      </label>

      {rolSeleccionado?.accesoTotal && (
        <label className="flex flex-col gap-1">
          <span className="text-xs font-medium uppercase tracking-wide text-slate-500">
            Alcance
          </span>
          <select
            name="alcance"
            value={alcance}
            onChange={(e) => setAlcance(e.target.value as typeof alcance)}
            className={inputClase}
          >
            <option value="todas">Todas las marcas</option>
            <option value="marca">Una sola marca</option>
            <option value="sede">Una o varias sedes puntuales</option>
          </select>
        </label>
      )}

      {!rolSeleccionado?.accesoTotal && <input type="hidden" name="alcance" value="sede" />}

      {alcanceEfectivo === "marca" && (
        <label className="flex flex-col gap-1">
          <span className="text-xs font-medium uppercase tracking-wide text-slate-500">
            Marca
          </span>
          <select
            name="marca_id"
            required
            className={inputClase}
            defaultValue={usuario.marca_id ?? ""}
          >
            <option value="" disabled>
              Elegí una marca
            </option>
            {marcas.map((m) => (
              <option key={m.id} value={m.id}>
                {m.nombre}
              </option>
            ))}
          </select>
        </label>
      )}

      {alcanceEfectivo === "sede" && (
        <div className="flex flex-col gap-1">
          <span className="text-xs font-medium uppercase tracking-wide text-slate-500">
            Sedes (elegí una o varias)
          </span>
          <div
            className="flex max-h-48 flex-col gap-2 overflow-y-auto rounded-lg border border-slate-300 p-2"
          >
            {marcasConSedes.map((m) => (
              <div key={m.id} className="flex flex-col gap-1">
                <span className="text-xs font-semibold text-slate-500">{m.nombre}</span>
                {m.sedes.map((s) => (
                  <label key={s.id} className="flex items-center gap-2 pl-2 text-sm">
                    <input
                      type="checkbox"
                      name="sede_ids"
                      value={s.id}
                      checked={sedesElegidas.includes(s.id)}
                      onChange={(e) => alternarSede(s.id, e.target.checked)}
                    />
                    {s.nombre}
                  </label>
                ))}
              </div>
            ))}
            {marcasConSedes.length === 0 && (
              <span className="text-sm text-slate-400">
                Todavía no hay ninguna sede cargada.
              </span>
            )}
          </div>
          {sedesElegidas.length === 0 && (
            <span className="text-xs" style={{ color: "var(--muted)" }}>
              Tenés que elegir al menos una sede.
            </span>
          )}
        </div>
      )}

      <div className="flex flex-col gap-2 border-t pt-3" style={{ borderColor: "var(--line)" }}>
        <span className="text-xs font-medium uppercase tracking-wide text-slate-500">
          Pantallas que puede ver
        </span>
        <label className="flex items-center gap-2 text-sm">
          <input
            type="checkbox"
            name="sin_restricciones_modulos"
            checked={sinRestricciones}
            onChange={(e) => setSinRestricciones(e.target.checked)}
          />
          Sin restricciones (ve todas las pantallas)
        </label>
        {!sinRestricciones && (
          <div className="grid grid-cols-2 gap-1.5 rounded-lg border border-slate-300 p-2">
            {MODULOS_DISPONIBLES.map((m) => (
              <label key={m} className="flex items-center gap-2 text-sm">
                <input
                  type="checkbox"
                  name="modulos"
                  value={m}
                  checked={modulosElegidos.includes(m)}
                  onChange={(e) => alternarModulo(m, e.target.checked)}
                />
                {ETIQUETA_MODULO[m]}
              </label>
            ))}
          </div>
        )}
      </div>

      <label className="flex flex-col gap-1">
        <span className="text-xs font-medium uppercase tracking-wide text-slate-500">
          Área (Bar / Cocina)
        </span>
        <select
          name="area"
          value={area}
          onChange={(e) => setArea(e.target.value as typeof area)}
          className={inputClase}
        >
          <option value="">Todas (sin restricción)</option>
          <option value="BAR">Bar</option>
          <option value="COCINA">Cocina</option>
        </select>
        <span className="text-xs" style={{ color: "var(--muted)" }}>
          Si elegís Bar o Cocina, en Recetas y Recetario solo va a ver lo de esa área (según el
          campo &quot;Área&quot; de cada familia, en la pantalla Familias).
        </span>
      </label>

      {estado.error && (
        <p className="rounded-lg bg-red-50 px-3 py-2 text-sm text-red-700" role="alert">
          {estado.error}
        </p>
      )}

      <BotonGuardar />
    </form>
  );
}
