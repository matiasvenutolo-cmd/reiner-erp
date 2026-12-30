"use client";

import { useState, useTransition } from "react";
import { restablecerCredencialAction } from "@/app/actions/usuarios";

/** Contraseña o PIN de otro usuario (30/12): confirma al lado del campo, y queda a la vista hasta que se escriba otra. */
export function ClaveUsuario({ usuarioId, nombre, pin }: { usuarioId: string; nombre: string; pin: boolean }) {
  const [secreto, setSecreto] = useState("");
  const [estado, setEstado] = useState<{ error?: string; ok?: string }>({});
  const [guardando, empezar] = useTransition();
  const guardar = (e: React.FormEvent<HTMLFormElement>) => {
    e.preventDefault();
    const fd = new FormData(e.currentTarget);
    empezar(async () => {
      const r = await restablecerCredencialAction(fd);
      if (r.ok) setSecreto("");
      setEstado(r);
    });
  };
  return (
    <form onSubmit={guardar} className="min-w-48">
      <div className="flex items-center gap-1">
        <input type="hidden" name="usuarioId" value={usuarioId} />
        <input
          name="secreto"
          type="text"
          required
          autoComplete="off"
          aria-label={`${pin ? "Nuevo PIN" : "Nueva contraseña"} de ${nombre}`}
          placeholder={pin ? "Nuevo PIN" : "Nueva contraseña"}
          value={secreto}
          onChange={(e) => {
            setSecreto(e.target.value);
            setEstado({});
          }}
          className="input text-xs py-1 min-w-32"
        />
        <button type="submit" disabled={guardando} className="text-xs text-accent hover:underline whitespace-nowrap">
          {guardando ? "Guardando…" : "Guardar"}
        </button>
      </div>
      {(estado.error || estado.ok) && (
        <p role={estado.error ? "alert" : "status"} className={`mt-1 text-xs ${estado.error ? "text-rojo-fg" : "text-verde-fg"}`}>
          {estado.error ?? estado.ok}
        </p>
      )}
    </form>
  );
}
