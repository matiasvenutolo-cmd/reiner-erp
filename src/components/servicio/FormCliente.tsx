"use client";

import Link from "next/link";
import { useState, useTransition } from "react";
import { guardarClienteAction } from "@/app/actions/clientes";
import { Aviso } from "@/components/ui/Aviso";
import type { Cliente } from "@/lib/db/schema";

/** Datos del cliente: el mismo formulario para el alta y para editar. Si algo falla, lo escrito queda. */
export function FormCliente({ c, cancelar }: { c?: Cliente; cancelar: string }) {
  const [error, setError] = useState<string>();
  const [guardando, empezar] = useTransition();
  const guardar = (e: React.FormEvent<HTMLFormElement>) => {
    e.preventDefault();
    const fd = new FormData(e.currentTarget);
    empezar(async () => setError((await guardarClienteAction(fd))?.error));
  };
  const campo = (name: "cuit" | "contacto" | "telefono" | "email" | "direccion", label: string, extra: React.InputHTMLAttributes<HTMLInputElement> = {}, ancho = "") => (
    <label className={`block ${ancho}`}>
      <span className="etiqueta">{label}</span>
      <input name={name} defaultValue={c?.[name] ?? ""} autoComplete="off" className="input" {...extra} />
    </label>
  );
  return (
    <form onSubmit={guardar} className="space-y-3">
      {error && <Aviso tipo="error">{error}</Aviso>}
      {c && <input type="hidden" name="id" value={c.id} />}
      <div className="grid sm:grid-cols-2 gap-3 [&>*]:min-w-0">
        <label className="block sm:col-span-2">
          <span className="etiqueta">Nombre o razón social *</span>
          <input name="razonSocial" required defaultValue={c?.razonSocial ?? ""} autoComplete="off" className="input" />
        </label>
        {campo("contacto", "Persona de contacto")}
        {campo("telefono", "Teléfono", { type: "tel" })}
        {campo("email", "Email", { type: "email" })}
        {campo("cuit", "CUIT", { placeholder: "ej. 30-12345678-9" })}
        {campo("direccion", "Dirección", {}, "sm:col-span-2")}
        <label className="block sm:col-span-2">
          <span className="etiqueta">Observaciones</span>
          <textarea name="observaciones" rows={3} defaultValue={c?.observaciones ?? ""} placeholder="Otros contactos, horarios, requisitos para entrar a la planta…" className="input" />
        </label>
      </div>
      <div className="flex justify-end gap-2">
        <Link href={cancelar} className="btn-secundario">
          Cancelar
        </Link>
        <button type="submit" disabled={guardando} className="btn">
          {guardando ? "Guardando…" : c ? "Guardar" : "Dar de alta"}
        </button>
      </div>
    </form>
  );
}
