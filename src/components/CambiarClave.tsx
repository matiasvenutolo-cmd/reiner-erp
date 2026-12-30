"use client";

import { useState, useTransition } from "react";
import { cambiarClaveAction } from "@/app/actions/sesion";
import { Aviso } from "@/components/ui/Aviso";

export function CambiarClave() {
  const [error, setError] = useState<string>();
  const [guardando, empezar] = useTransition();
  const guardar = (e: React.FormEvent<HTMLFormElement>) => {
    e.preventDefault();
    const fd = new FormData(e.currentTarget);
    empezar(async () => setError((await cambiarClaveAction(fd))?.error));
  };
  return (
    <form onSubmit={guardar} className="space-y-3">
      {error && <Aviso tipo="error">{error}</Aviso>}
      <label className="block text-sm">
        <span className="etiqueta">Contraseña nueva (8 caracteres o más)</span>
        <input name="clave" type="password" required autoComplete="new-password" className="input" />
      </label>
      <label className="block text-sm">
        <span className="etiqueta">Repetila</span>
        <input name="repetida" type="password" required autoComplete="new-password" className="input" />
      </label>
      <button type="submit" disabled={guardando} className="btn w-full">
        {guardando ? "Guardando…" : "Guardar y entrar"}
      </button>
    </form>
  );
}
