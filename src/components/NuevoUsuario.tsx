"use client";

import { useState, useTransition } from "react";
import { crearUsuarioAction } from "@/app/actions/usuarios";
import { Aviso } from "@/components/ui/Aviso";
import { ROL_LABEL } from "@/lib/nav";

const VACIO = { nombre: "", rol: "", email: "", secreto: "" };

/** Alta de usuario (29/12): pide sólo lo que lleva cada rol, y si algo falta lo dice acá sin borrar lo escrito. */
export function NuevoUsuario() {
  const [datos, setDatos] = useState(VACIO);
  const [estado, setEstado] = useState<{ error?: string; ok?: string }>({});
  const [creando, empezar] = useTransition();
  // Con onSubmit y no con `action`: React vacía el formulario al terminar una acción y borraría el rol elegido.
  const crear = (e: React.FormEvent<HTMLFormElement>) => {
    e.preventDefault();
    const fd = new FormData(e.currentTarget);
    empezar(async () => {
      const r = await crearUsuarioAction(fd);
      if (r.ok) setDatos(VACIO);
      setEstado(r);
    });
  };
  const pone = (campo: keyof typeof VACIO) => (e: React.ChangeEvent<HTMLInputElement | HTMLSelectElement>) => setDatos({ ...datos, [campo]: e.target.value });
  const operario = datos.rol === "operario";

  return (
    <form onSubmit={crear} className="grid sm:grid-cols-2 gap-3">
      {(estado.error || estado.ok) && (
        <div className="sm:col-span-2 -mb-4">
          <Aviso tipo={estado.error ? "error" : "ok"}>{estado.error ?? estado.ok}</Aviso>
        </div>
      )}
      <label className="block text-sm">
        <span className="etiqueta">Nombre *</span>
        <input name="nombre" required value={datos.nombre} onChange={pone("nombre")} autoComplete="off" className="input" />
      </label>
      <label className="block text-sm">
        <span className="etiqueta">Rol *</span>
        <select name="rol" required value={datos.rol} onChange={pone("rol")} className="input">
          <option value="" disabled>
            Elegí el rol…
          </option>
          {Object.entries(ROL_LABEL).map(([value, label]) => (
            <option key={value} value={value}>
              {label}
            </option>
          ))}
        </select>
      </label>
      {!operario && (
        <label className="block text-sm">
          <span className="etiqueta">Email *</span>
          <input name="email" type="email" required value={datos.email} onChange={pone("email")} autoComplete="off" className="input" />
          <span className="block mt-1 text-xs text-foreground-muted">Con este email y la contraseña entra al sistema.</span>
        </label>
      )}
      <label className="block text-sm">
        <span className="etiqueta">{operario ? "PIN *" : "Contraseña *"}</span>
        <input name="secreto" required value={datos.secreto} onChange={pone("secreto")} autoComplete="off" className="input" />
        <span className="block mt-1 text-xs text-foreground-muted">
          {operario ? "El operario entra eligiendo su nombre y con este PIN." : "Es provisoria: la primera vez que entra, el sistema le pide cambiarla."}
        </span>
      </label>
      <button type="submit" disabled={creando} className="btn sm:col-span-2">
        {creando ? "Creando…" : "Crear usuario"}
      </button>
    </form>
  );
}
