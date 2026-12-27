"use client";

import { useState } from "react";
import { guardarModelosAction } from "@/app/actions/maestros";
import { INSTRUMENTACIONES, TAMANOS } from "@/lib/modelo-pieza";

type Fila = { id: string; codigo: string; nombre: string };

/** Completar el Modelo de las piezas del conjunto que no lo tienen, todas juntas. Se guardan sólo las que quedan con los dos datos. */
export function CompletarModelos({ piezas, configuracionId, conjuntoId }: { piezas: Fila[]; configuracionId: string; conjuntoId: string }) {
  const [valores, setValores] = useState<Record<string, { t: string; i: string }>>({});
  const de = (id: string) => valores[id] ?? { t: "", i: "" };
  const listas = piezas.filter((p) => de(p.id).t && de(p.id).i).length;
  const todas = (cambio: Partial<{ t: string; i: string }>) => setValores(Object.fromEntries(piezas.map((p) => [p.id, { ...de(p.id), ...cambio }])));
  const elegir = (valor: string, opciones: readonly (readonly [string, string])[], cambiar: (v: string) => void, etiqueta: string, name?: string) => (
    <select name={name} value={valor} onChange={(e) => cambiar(e.target.value)} aria-label={etiqueta} className="input py-1">
      <option value="">Elegí…</option>
      {opciones.map(([v, l]) => (
        <option key={v} value={v}>
          {l}
        </option>
      ))}
    </select>
  );
  return (
    <details className="tarjeta p-4">
      <summary className="cursor-pointer text-sm font-semibold">
        <span className="badge-estado badge-alerta mr-2">Falta el Modelo</span>
        en {piezas.length} pieza{piezas.length === 1 ? "" : "s"} · Completar
      </summary>
      <form action={guardarModelosAction} className="mt-3 text-sm">
        <input type="hidden" name="configuracionId" value={configuracionId} />
        <input type="hidden" name="conjuntoId" value={conjuntoId} />
        <div className="overflow-x-auto">
          <table className="w-full">
            <thead>
              <tr>
                <th className="text-left py-1 pr-3">Pieza</th>
                <th className="text-left py-1 pr-3 w-40">Tamaño</th>
                <th className="text-left py-1 w-52">Instrumentación</th>
              </tr>
            </thead>
            <tbody>
              {piezas.length > 1 && (
                <tr className="bg-surface-muted">
                  <td className="py-2 px-2 font-medium">Poner lo mismo en todas</td>
                  <td className="py-2 pr-3">{elegir("", TAMANOS, (t) => t && todas({ t }), "Tamaño para todas")}</td>
                  <td className="py-2">{elegir("", INSTRUMENTACIONES, (i) => i && todas({ i }), "Instrumentación para todas")}</td>
                </tr>
              )}
              {piezas.map((p) => (
                <tr key={p.id} className="border-t border-border">
                  <td className="py-2 pr-3">
                    <input type="hidden" name="pieza" value={p.id} />
                    {p.nombre} <span className="font-mono text-[13px] text-foreground-muted">{p.codigo}</span>
                  </td>
                  <td className="py-2 pr-3">{elegir(de(p.id).t, TAMANOS, (t) => setValores({ ...valores, [p.id]: { ...de(p.id), t } }), `Tamaño de ${p.nombre}`, `tamano__${p.id}`)}</td>
                  <td className="py-2">{elegir(de(p.id).i, INSTRUMENTACIONES, (i) => setValores({ ...valores, [p.id]: { ...de(p.id), i } }), `Instrumentación de ${p.nombre}`, `instr__${p.id}`)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
        <div className="mt-3 flex items-center gap-3">
          <button className="btn" disabled={!listas}>
            Guardar Modelo
          </button>
          <span className="text-xs text-foreground-muted">
            {listas} de {piezas.length} con los dos datos. Las que queden sin completar no se tocan.
          </span>
        </div>
      </form>
    </details>
  );
}
