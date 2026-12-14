"use client";

import { useEffect, useState } from "react";
import { useFormState, useFormStatus } from "react-dom";
import { cambiarPasswordUsuario, type EstadoPassword } from "./actions";

const inputClase =
  "rounded-lg border border-slate-300 px-2 py-1.5 text-sm outline-none focus:border-[#1E3A5F]";

const estadoInicial: EstadoPassword = { error: null, ok: false };

function BotonGuardar() {
  const { pending } = useFormStatus();
  return (
    <button type="submit" disabled={pending} className="btn-primary">
      {pending ? "Guardando…" : "Guardar nueva contraseña"}
    </button>
  );
}

/**
 * Cambiar la contraseña de un usuario ya existente (12/12, a pedido de
 * Mariluz). Formulario aparte de `EditarUsuarioForm` a propósito — tiene
 * su propia acción (`cambiarPasswordUsuario`) y no se mezcla con el
 * resto de los campos del usuario (rol, sedes, módulos, área), que se
 * guardan juntos en el otro formulario.
 *
 * Igual que al crear un usuario (`CrearUsuarioForm`): la contraseña se
 * ve en texto plano (no es un campo de login, es el Admin escribiendo
 * una contraseña nueva para pasarle a la persona) y no se envía ningún
 * correo — Mariluz se la tiene que avisar ella misma al empleado.
 */
export default function CambiarPasswordForm({ usuarioId }: { usuarioId: string }) {
  const [estado, formAction] = useFormState(cambiarPasswordUsuario, estadoInicial);
  const [password, setPassword] = useState("");
  const [confirmar, setConfirmar] = useState("");

  // Al guardar con éxito, se limpian los dos campos — así no queda la
  // contraseña anterior visible en pantalla ni se puede re-enviar sin
  // querer con el mismo valor.
  useEffect(() => {
    if (estado.ok) {
      setPassword("");
      setConfirmar("");
    }
  }, [estado.ok]);

  const noCoinciden = confirmar.length > 0 && password !== confirmar;

  return (
    <form action={formAction} className="card flex flex-col gap-4 p-4" style={{ maxWidth: 480 }}>
      <h2 className="text-sm font-semibold">Cambiar contraseña</h2>
      <input type="hidden" name="id" value={usuarioId} />

      <label className="flex flex-col gap-1">
        <span className="text-xs font-medium uppercase tracking-wide text-slate-500">
          Contraseña nueva
        </span>
        <input
          name="password"
          type="text"
          required
          minLength={8}
          autoComplete="off"
          placeholder="Al menos 8 caracteres"
          value={password}
          onChange={(e) => setPassword(e.target.value)}
          className={inputClase}
        />
      </label>

      <label className="flex flex-col gap-1">
        <span className="text-xs font-medium uppercase tracking-wide text-slate-500">
          Repetir contraseña nueva
        </span>
        <input
          name="password_confirmar"
          type="text"
          required
          minLength={8}
          autoComplete="off"
          value={confirmar}
          onChange={(e) => setConfirmar(e.target.value)}
          className={inputClase}
        />
        {noCoinciden && (
          <span className="text-xs text-red-600">Las dos contraseñas no coinciden.</span>
        )}
        <span className="text-xs" style={{ color: "var(--muted)" }}>
          Se la pasás vos directamente a la persona — no se envía ningún correo.
        </span>
      </label>

      {estado.error && (
        <p className="rounded-lg bg-red-50 px-3 py-2 text-sm text-red-700" role="alert">
          {estado.error}
        </p>
      )}
      {estado.ok && (
        <p className="rounded-lg bg-emerald-50 px-3 py-2 text-sm text-emerald-700" role="status">
          ✓ Contraseña actualizada.
        </p>
      )}

      <BotonGuardar />
    </form>
  );
}
