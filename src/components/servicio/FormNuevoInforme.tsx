"use client";

import { useState } from "react";
import { armarInforme, PARTES, PARTE_LABEL, TIPO_CORRECTIVO, TIPO_DIAGNOSTICO, TIPOS_PREVENTIVOS, type Ficha, type ItemPlantilla, type TipoServicioConfig } from "@/lib/servicio/reglas";
import { BotonEnviar } from "@/components/ui/BotonEnviar";

type Maquina = { id: string; nombre: string; clienteNombre: string; identificada: boolean; tieneDiagnostico: boolean; ficha: Ficha };
type Tipo = TipoServicioConfig & { descripcion: string };

/** Elegir máquina y tipo: muestra en vivo qué partes e ítems va a tener el informe (y cuántos se ocultan). */
export function FormNuevoInforme({
  maquinas,
  tipos,
  plantilla,
  inicial,
  accion,
}: {
  maquinas: Maquina[];
  tipos: Tipo[];
  plantilla: ItemPlantilla[];
  inicial: { maquinaId: string; tipo: string; fecha: string; tecnico: string };
  accion: (fd: FormData) => Promise<void>;
}) {
  const [maquinaId, setMaquinaId] = useState(inicial.maquinaId);
  const [tipo, setTipo] = useState(inicial.tipo);
  const m = maquinas.find((x) => x.id === maquinaId);
  const t = tipos.find((x) => x.codigo === tipo);
  const armado = m && t ? armarInforme(t, plantilla, m.ficha, { sinIdentificar: !m.identificada }) : null;
  const pideDiagnostico = m && t && TIPOS_PREVENTIVOS.includes(t.codigo) && (!m.tieneDiagnostico || !m.identificada);

  return (
    <form action={accion} className="space-y-5">
      <section className="tarjeta p-5 grid gap-4 sm:grid-cols-2">
        <div className="sm:col-span-2">
          <label className="etiqueta" htmlFor="maquinaId">1 · Máquina</label>
          <select id="maquinaId" name="maquinaId" required value={maquinaId} onChange={(e) => setMaquinaId(e.target.value)} className="input w-full">
            <option value="" disabled>
              Elegí la máquina
            </option>
            {maquinas.map((x) => (
              <option key={x.id} value={x.id}>
                {x.nombre} · {x.clienteNombre}
              </option>
            ))}
          </select>
        </div>
        <div>
          <label className="etiqueta" htmlFor="fecha">Fecha de intervención</label>
          <input id="fecha" name="fecha" type="date" required defaultValue={inicial.fecha} className="input w-full" />
        </div>
        <div>
          <label className="etiqueta" htmlFor="tecnicoNombre">Técnico responsable</label>
          <input id="tecnicoNombre" name="tecnicoNombre" required defaultValue={inicial.tecnico} className="input w-full" />
        </div>
      </section>

      <section className="tarjeta p-5">
        <p className="etiqueta mb-2">2 · Tipo de servicio</p>
        <input type="hidden" name="tipo" value={tipo} />
        <div className="grid gap-2 sm:grid-cols-3">
          {tipos.map((x) => (
            <button
              key={x.codigo}
              type="button"
              onClick={() => setTipo(x.codigo)}
              aria-pressed={tipo === x.codigo}
              className={`text-left rounded-lg border p-3 min-h-[64px] transition-colors ${tipo === x.codigo ? "border-accent bg-accent-soft ring-1 ring-accent" : "border-border bg-surface hover:border-foreground-muted"}`}
            >
              <span className="block font-semibold">{x.nombre}</span>
              <span className="block text-xs text-foreground-muted">{x.descripcion}</span>
            </button>
          ))}
        </div>

        {pideDiagnostico && (
          <div className="mt-4 rounded-lg border border-naranja-borde bg-naranja-tenue text-naranja-fg px-3 py-2.5 text-sm flex flex-wrap items-center justify-between gap-2">
            <span>
              {!m!.identificada ? "La máquina no está identificada" : "La máquina no tiene diagnóstico previo"}: según el manual de servicios, la primera intervención tiene que ser un Diagnóstico completo.
            </span>
            <button type="button" className="btn-secundario btn-sm" onClick={() => setTipo(TIPO_DIAGNOSTICO)}>
              Cambiar a Diagnóstico
            </button>
          </div>
        )}
        {m && t?.codigo === TIPO_CORRECTIVO && !m.identificada && (
          <p className="mt-4 text-sm text-foreground-muted">La máquina no está identificada: el informe suma la ficha DNI para completarla (punto 5 del manual).</p>
        )}
      </section>

      {armado && (
        <section className="tarjeta p-5">
          <p className="etiqueta mb-2">3 · Este informe incluye</p>
          <div className="flex flex-wrap gap-1.5">
            {PARTES.map((p) => {
              const si = armado.partes.includes(p);
              return (
                <span key={p} className={`badge-estado ${si ? "bg-verde-bg text-verde-fg" : "bg-surface-muted text-foreground-muted line-through"}`}>
                  {si ? "✓" : "✗"} {PARTE_LABEL[p]}
                </span>
              );
            })}
          </div>
          <p className="text-sm mt-3">
            {armado.items.length ? <><strong>{armado.items.length}</strong> ítems de checklist para esta máquina.</> : "Sin checklists."}
            {armado.ocultos.length > 0 && (
              <span className="text-foreground-muted">
                {" "}
                {armado.ocultos.length === 1 ? "Se oculta 1 ítem" : `Se ocultan ${armado.ocultos.length} ítems`} porque {[...new Set(armado.ocultos.map((o) => o.motivo))].join(" y ")}: {armado.ocultos.map((o) => o.texto).join(", ")}.
              </span>
            )}
          </p>
        </section>
      )}

      <div className="flex justify-end">
        <BotonEnviar enviando="Armando el informe…" disabled={!m || !t}>
          Empezar carga →
        </BotonEnviar>
      </div>
    </form>
  );
}
