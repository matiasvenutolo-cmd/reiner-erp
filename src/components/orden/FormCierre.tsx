"use client";

import { useEffect, useRef, useState } from "react";
import { registrarControlArmadoAction } from "@/app/actions/armado";
import { ConfirmarBoton } from "@/components/ui/ConfirmarBoton";

export type ConjuntoPorControlar = { otConjuntoId: string; nombre: string };

const PREFIJO = "cierre-orden:";

/**
 * Reunión 23/12 — cierre en un solo formulario: el resultado de cada conjunto y una única observación, y un solo botón
 * que registra todo. Lo que se va cargando queda en el navegador (`clave`), así no se pierde al salir y volver; la
 * clave cambia con cada control registrado, y entonces arranca limpio.
 */
export function FormCierre({ otMaquinaId, clave, conjuntos, esPieza, faltanOtros, observacionGuardada }: { otMaquinaId: string; clave: string; conjuntos: ConjuntoPorControlar[]; esPieza: boolean; /** Quedan conjuntos con piezas sin terminar: con éstos en OK la orden todavía no se cierra. */ faltanOtros: boolean; observacionGuardada: string }) {
  const [resultados, setResultados] = useState<Record<string, string>>({});
  const [observacion, setObservacion] = useState(observacionGuardada);
  const leido = useRef(false);

  useEffect(() => {
    const k = PREFIJO + clave;
    try {
      for (const otra of Object.keys(localStorage)) if (otra.startsWith(`${PREFIJO}${otMaquinaId}:`) && otra !== k) localStorage.removeItem(otra);
      const b = JSON.parse(localStorage.getItem(k) ?? "null");
      if (b) {
        // eslint-disable-next-line react-hooks/set-state-in-effect -- lo guardado en el navegador se lee recién al montar
        setResultados(b.resultados ?? {});
        setObservacion(b.observacion ?? "");
      }
    } catch {}
    leido.current = true;
  }, [clave, otMaquinaId]);

  const guardar = (r: Record<string, string>, o: string) => {
    setResultados(r);
    setObservacion(o);
    if (!leido.current) return;
    try {
      localStorage.setItem(PREFIJO + clave, JSON.stringify({ resultados: r, observacion: o }));
    } catch {}
  };

  const elegidos = conjuntos.map((c) => resultados[c.otConjuntoId]).filter(Boolean);
  const cierra = !faltanOtros && elegidos.length === conjuntos.length && elegidos.every((r) => r === "ok");
  return (
    <form action={registrarControlArmadoAction} className="space-y-4">
      <input type="hidden" name="otMaquinaId" value={otMaquinaId} />
      <div className="space-y-3">
        {conjuntos.map((c) => (
          <fieldset key={c.otConjuntoId} className="flex flex-wrap items-center gap-x-4 gap-y-2">
            <legend className="sr-only">{c.nombre}</legend>
            <span className="font-medium flex-1 min-w-48" aria-hidden>
              {c.nombre}
            </span>
            {(
              [
                ["ok", esPieza ? "OK" : "Funciona OK", "border-verde bg-verde-bg text-verde-fg"],
                ["no_ok", "NO OK", "border-rojo bg-rojo-bg text-rojo-fg"],
              ] as const
            ).map(([v, texto, activo]) => (
              <label key={v} className={`flex items-center gap-2 rounded-lg border-2 px-4 py-2 cursor-pointer font-semibold ${resultados[c.otConjuntoId] === v ? activo : "border-border"}`}>
                <input
                  type="radio"
                  name={`resultado__${c.otConjuntoId}`}
                  value={v}
                  required={conjuntos.length === 1}
                  checked={resultados[c.otConjuntoId] === v}
                  onChange={() => guardar({ ...resultados, [c.otConjuntoId]: v }, observacion)}
                  className="accent-accent"
                />
                {texto}
              </label>
            ))}
          </fieldset>
        ))}
      </div>
      <label className="text-sm font-medium block">
        Observación de cierre
        <textarea
          name="observacion"
          rows={3}
          value={observacion}
          onChange={(e) => guardar(resultados, e.target.value)}
          placeholder="Qué se controló, qué se encontró. Sale impresa en la lista de partes."
          className="input block mt-1 w-full font-normal"
        />
      </label>
      <ConfirmarBoton
        className="btn"
        disabled={elegidos.length === 0}
        mensaje={cierra ? "¿Registrar el control y cerrar la orden? Pasa a Terminada y la observación ya no se cambia." : "¿Registrar el control? La orden sigue abierta hasta que todo tenga OK."}
      >
        {cierra || elegidos.length === 0 ? "Registrar control y cerrar la orden" : "Registrar control"}
      </ConfirmarBoton>
    </form>
  );
}
