"use client";

import Link from "next/link";
import { useState } from "react";
import { guardarOpcionesAction } from "@/app/actions/borrador";
import { INSTRUMENTACION_PEDIDA, resolverAsistente, TAMANO_PEDIDO, type Eleccion } from "@/lib/asistente";
import type { PiezaAsistente } from "@/lib/data/asistente";
import { capitalizar, plural } from "@/lib/formato";
import { codigoConVariante } from "@/lib/variante";

/** Una respuesta para tocar: el recuadro entero elige. */
function Respuesta({ name, value, elegida, onElegir, children }: { name: string; value: string; elegida: boolean; onElegir: () => void; children: React.ReactNode }) {
  return (
    <label className={`flex items-start gap-2 rounded-lg border px-4 py-2.5 cursor-pointer ${elegida ? "border-accent bg-accent-soft" : "border-border"}`}>
      <input type="radio" name={name} value={value} checked={elegida} onChange={onElegir} required className="mt-1" />
      <span className="font-medium">{children}</span>
    </label>
  );
}

/** "¿Lo lleva?" Sí o no: hay que contestarlo, para que un opcional no quede afuera por olvido. */
function SiNo({ name, valor, onElegir, children }: { name: string; valor: boolean | undefined; onElegir: (v: boolean) => void; children: React.ReactNode }) {
  return (
    <fieldset className="flex flex-wrap items-center justify-between gap-x-4 gap-y-2 py-2.5">
      <legend className="sr-only">{children}</legend>
      <span aria-hidden>{children}</span>
      <span className="flex gap-2">
        <Respuesta name={name} value="si" elegida={valor === true} onElegir={() => onElegir(true)}>
          Sí
        </Respuesta>
        <Respuesta name={name} value="no" elegida={valor === false} onElegir={() => onElegir(false)}>
          No
        </Respuesta>
      </span>
    </fieldset>
  );
}

const Pieza = ({ p }: { p: PiezaAsistente }) => (
  <>
    {capitalizar(p.nombre)} <span className="font-mono text-[13px] font-normal text-foreground-muted">{codigoConVariante(p.codigo, p.variante)}</span>
    {p.material ? <span className="text-xs font-normal text-foreground-muted"> · {p.material}</span> : null}
  </>
);

/**
 * Paso 2 — Opciones (reunión 23/12). Primero 120/124 y con o sin instrumentar; con eso el sistema elige solo las piezas
 * por su Modelo, y recién entonces aparecen los opcionales y los grupos donde todavía hay más de una opción.
 */
export function Opciones({ borradorId, items, inicial, opciones }: { borradorId: string; items: PiezaAsistente[]; inicial: Eleccion; opciones: { conModelo: boolean; esMaquina: boolean } }) {
  const [e, setE] = useState<Eleccion>(inicial);
  const r = resolverAsistente(items, e, opciones);
  const generales = (!r.preguntaTamano || !!e.tamano) && (!r.preguntaInstrumentacion || !!e.instrumentacion);
  const nombreConjunto = new Map(items.map((p) => [p.conjuntoId, `${p.conjuntoCodigo} ${p.conjuntoNombre}`]));
  const hayOpcionales = r.conjuntosOpcionales.length + r.piezasOpcionales.length > 0;
  return (
    <form action={guardarOpcionesAction} className="tarjeta p-5 space-y-6 max-w-3xl">
      <input type="hidden" name="id" value={borradorId} />
      {(r.preguntaTamano || r.preguntaInstrumentacion) && (
        <div className="grid sm:grid-cols-2 gap-6">
          {r.preguntaTamano && (
            <fieldset>
              <legend className="font-semibold mb-2">¿120 o 124?</legend>
              <div className="grid grid-cols-2 gap-2">
                {TAMANO_PEDIDO.map(([v, l]) => (
                  <Respuesta key={v} name="tamano" value={v} elegida={e.tamano === v} onElegir={() => setE({ ...e, tamano: v })}>
                    {l}
                  </Respuesta>
                ))}
              </div>
            </fieldset>
          )}
          {r.preguntaInstrumentacion && (
            <fieldset>
              <legend className="font-semibold mb-2">¿Con o sin instrumentar?</legend>
              <div className="grid grid-cols-2 gap-2">
                {INSTRUMENTACION_PEDIDA.map(([v, l]) => (
                  <Respuesta key={v} name="instrumentacion" value={v} elegida={e.instrumentacion === v} onElegir={() => setE({ ...e, instrumentacion: v })}>
                    {l}
                  </Respuesta>
                ))}
              </div>
            </fieldset>
          )}
        </div>
      )}

      {generales && hayOpcionales && (
        <section>
          <h2 className="font-semibold">¿Qué opcionales lleva?</h2>
          <div className="divide-y divide-border">
            {r.conjuntosOpcionales.map((c) => (
              <SiNo key={c} name={`conjunto__${c}`} valor={e.conjuntos?.[c]} onElegir={(v) => setE({ ...e, conjuntos: { ...e.conjuntos, [c]: v } })}>
                {nombreConjunto.get(c)}
              </SiNo>
            ))}
            {r.piezasOpcionales.map((p) => (
              <SiNo key={p.id} name={`pieza__${p.id}`} valor={e.piezas?.[p.id]} onElegir={(v) => setE({ ...e, piezas: { ...e.piezas, [p.id]: v } })}>
                <Pieza p={p} />
                <span className="block text-xs text-foreground-muted">{nombreConjunto.get(p.conjuntoId)}</span>
              </SiNo>
            ))}
          </div>
        </section>
      )}

      {generales &&
        r.grupos.map(({ clave, opciones: ops, elegida }) => (
          <fieldset key={clave}>
            <legend className="font-semibold mb-2">
              {capitalizar(ops[0][0].grupoNombre ?? ops[0][0].nombre)} <span className="text-sm font-normal text-foreground-muted">· {nombreConjunto.get(ops[0][0].conjuntoId)}</span>
            </legend>
            <div className="grid sm:grid-cols-2 gap-2">
              {ops.map((o) => (
                <Respuesta key={o[0].id} name={`grupo__${clave}`} value={o[0].id} elegida={o === elegida} onElegir={() => setE({ ...e, grupos: { ...e.grupos, [clave]: o[0].id } })}>
                  {o.map((p) => (
                    <span key={p.id} className="block">
                      <Pieza p={p} />
                    </span>
                  ))}
                </Respuesta>
              ))}
            </div>
          </fieldset>
        ))}

      <div className="flex flex-wrap items-center justify-between gap-3">
        <Link href={`/ot/nueva?borrador=${borradorId}&paso=1`} className="btn-secundario">
          ← Volver
        </Link>
        <span className="flex flex-wrap items-center gap-3">
          <span className="text-sm text-foreground-muted" aria-live="polite">
            {!generales ? "Con esto el sistema elige solo las piezas que corresponden." : r.faltan ? `Falta contestar ${plural(r.faltan, "pregunta")}.` : ""}
          </span>
          <button className="btn" disabled={r.faltan > 0}>
            Ver el resumen →
          </button>
        </span>
      </div>
    </form>
  );
}
