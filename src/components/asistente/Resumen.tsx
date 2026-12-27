import Link from "next/link";
import { textoPedido, type Eleccion, type Motivo } from "@/lib/asistente";
import type { PedidoResuelto, PiezaAsistente } from "@/lib/data/asistente";
import { capitalizar, numero, plural } from "@/lib/formato";
import { codigoConVariante } from "@/lib/variante";

const MOTIVO: Record<Motivo, string> = {
  modelo: "Son de otra versión de la máquina",
  conjunto: "Conjuntos opcionales que no lleva",
  opcion: "Alternativas que no se eligieron",
  opcional: "Piezas opcionales que no lleva",
};

const porConjunto = (ps: PiezaAsistente[]) => [...Map.groupBy(ps, (p) => p.conjuntoId).values()];
const nombre = (p: PiezaAsistente) => `${p.conjuntoCodigo} ${p.conjuntoNombre}`;

/** Sin el Modelo no se sabe si la pieza va: dice cuáles son y dónde se completan. */
export function FaltaModelo({ piezas, configuracionId, puedeCompletar }: { piezas: PiezaAsistente[]; configuracionId: string; puedeCompletar: boolean }) {
  if (!piezas.length) return null;
  const conjuntos = porConjunto(piezas);
  return (
    <div className="rounded-lg border border-rojo-borde bg-rojo-bg px-4 py-3 text-sm max-w-3xl">
      <p className="font-semibold text-rojo-fg">
        Falta el Modelo en {plural(piezas.length, "pieza")}: la orden no se puede confirmar.
      </p>
      <p className="mt-0.5">Sin ese dato no se sabe si van en esta orden. {puedeCompletar ? "Se completa por conjunto, varias a la vez." : "Lo completa Ingeniería, en la ficha de cada conjunto."}</p>
      <details className="mt-2" open={conjuntos.length <= 3}>
        <summary className="cursor-pointer font-medium">Ver cuáles ({plural(conjuntos.length, "conjunto")})</summary>
        <ul className="mt-1 pl-4 space-y-1">
          {conjuntos.map((ps) => (
            <li key={ps[0].conjuntoId}>
              <details>
                <summary className="cursor-pointer">
                  {nombre(ps[0])}: {plural(ps.length, "pieza")}
                  {puedeCompletar && (
                    <Link href={`/maestros/${configuracionId}/${ps[0].conjuntoId}`} className="ml-2 text-accent underline">
                      Completar
                    </Link>
                  )}
                </summary>
                <ul className="pl-5 py-1">
                  {ps.map((p) => (
                    <li key={p.id}>
                      {capitalizar(p.nombre)} <span className="font-mono text-[13px]">{codigoConVariante(p.codigo, p.variante)}</span>
                    </li>
                  ))}
                </ul>
              </details>
            </li>
          ))}
        </ul>
      </details>
    </div>
  );
}

function Tabla({ piezas }: { piezas: PiezaAsistente[] }) {
  return (
    <table className="w-full text-sm">
      <tbody>
        {piezas.map((p) => (
          <tr key={p.id} className="border-t border-border">
            <td className="py-1.5 pr-3">{capitalizar(p.nombre)}</td>
            <td className="py-1.5 pr-3 font-mono text-[13px]">
              {codigoConVariante(p.codigo, p.variante)}
              {p.revision ? ` · ${p.revision}` : ""}
            </td>
            <td className="py-1.5 pr-3 text-foreground-muted">{p.material ?? ""}</td>
            <td className="py-1.5 text-right tabular-nums whitespace-nowrap">× {numero(p.cantidad)}</td>
          </tr>
        ))}
      </tbody>
    </table>
  );
}

/** Paso 3 — Resumen (reunión 23/12): lo elegido y todas las piezas con su código, para revisar antes de seguir. */
export function Resumen({ pedido, eleccion, borradorId, cantidad, conOpciones }: { pedido: PedidoResuelto; eleccion: Eleccion; borradorId: string; cantidad: number; conOpciones: boolean }) {
  const conjuntos = porConjunto(pedido.lleva);
  const nombreConjunto = new Map(pedido.items.map((p) => [p.conjuntoId, nombre(p)]));
  const modelo = textoPedido({ tamano: pedido.preguntaTamano ? eleccion.tamano : null, instrumentacion: pedido.preguntaInstrumentacion ? eleccion.instrumentacion : null });
  const elegido: [string, string][] = [
    ...(modelo ? [["Modelo", modelo] as [string, string]] : []),
    ...pedido.conjuntosOpcionales.map((c): [string, string] => [nombreConjunto.get(c)!, eleccion.conjuntos?.[c] ? "Sí" : "No"]),
    ...pedido.piezasOpcionales.map((p): [string, string] => [capitalizar(p.nombre), eleccion.piezas?.[p.id] ? "Sí" : "No"]),
    ...pedido.grupos.map((g): [string, string] => [
      capitalizar(g.opciones[0][0].grupoNombre ?? g.opciones[0][0].nombre),
      (g.elegida ?? []).map((p) => `${capitalizar(p.nombre)} (${codigoConVariante(p.codigo, p.variante)}${p.material ? `, ${p.material}` : ""})`).join(" + "),
    ]),
  ];
  // Un conjunto que tenía piezas y quedó sin ninguna por el Modelo: puede ser que falte cargar las de esta versión.
  const conPiezas = new Set(pedido.lleva.map((p) => p.conjuntoId));
  const vacios = [...new Set(pedido.fuera.filter((f) => f.motivo === "modelo" && !conPiezas.has(f.pieza.conjuntoId)).map((f) => nombre(f.pieza)))];
  const version: Record<string, string> = { "120": "120", "124": "124", I: "instrumentada", S: "sin instrumentar" };
  return (
    <div className="space-y-4 max-w-3xl">
      {(pedido.sinPiezasPropias.length > 0 || vacios.length > 0) && !pedido.sinModelo.length && (
        <div className="rounded-lg border border-naranja-borde bg-naranja-tenue px-4 py-3 text-sm text-naranja-fg">
          <strong>Revisá antes de seguir:</strong>
          <ul className="list-disc pl-5">
            {pedido.sinPiezasPropias.map((v) => (
              <li key={v}>No hay ninguna pieza cargada sólo para la versión {version[v]}. Puede ser que Ingeniería todavía no las haya sumado.</li>
            ))}
            {vacios.map((c) => (
              <li key={c}>{c} queda sin piezas: todas las que tiene son de otra versión.</li>
            ))}
          </ul>
        </div>
      )}
      {elegido.length > 0 && (
        <section className="tarjeta p-5">
          <div className="flex items-center justify-between gap-3">
            <h2 className="font-semibold">Lo elegido</h2>
            {conOpciones && (
              <Link href={`/ot/nueva?borrador=${borradorId}&paso=2`} className="text-sm text-accent hover:underline">
                Cambiar
              </Link>
            )}
          </div>
          <dl className="mt-2 grid sm:grid-cols-[minmax(0,1fr)_minmax(0,1.6fr)] gap-x-4 gap-y-1 text-sm">
            {elegido.map(([k, v], i) => (
              <div key={i} className="contents">
                <dt className="text-foreground-muted">{k}</dt>
                <dd className="font-medium">{v}</dd>
              </div>
            ))}
          </dl>
        </section>
      )}
      <section className="tarjeta p-5">
        <h2 className="font-semibold">
          Lleva {plural(pedido.lleva.length, "pieza")}
          {conjuntos.length > 1 ? ` en ${plural(conjuntos.length, "conjunto")}` : ""}
        </h2>
        {cantidad > 1 && <p className="text-xs text-foreground-muted">Cantidades por unidad: se piden {numero(cantidad)}.</p>}
        <div className="mt-2 divide-y divide-border">
          {conjuntos.map((ps) => (
            <details key={ps[0].conjuntoId} open={conjuntos.length === 1} className="py-2">
              <summary className="cursor-pointer text-sm">
                <span className="font-medium">{nombre(ps[0])}</span> <span className="text-foreground-muted">· {plural(ps.length, "pieza")}</span>
              </summary>
              <div className="mt-1 overflow-x-auto">
                <Tabla piezas={ps} />
              </div>
            </details>
          ))}
          {!conjuntos.length && <p className="py-2 text-sm text-foreground-muted">No queda ninguna pieza con lo elegido.</p>}
        </div>
      </section>
      {pedido.fuera.length > 0 && (
        <details className="tarjeta p-5">
          <summary className="cursor-pointer font-semibold">No lleva {plural(pedido.fuera.length, "pieza")}</summary>
          {(Object.keys(MOTIVO) as Motivo[]).map((m) => {
            const ps = pedido.fuera.filter((f) => f.motivo === m).map((f) => f.pieza);
            return ps.length ? (
              <div key={m} className="mt-3 overflow-x-auto">
                <h3 className="text-sm font-medium mb-1">{MOTIVO[m]}</h3>
                <Tabla piezas={ps} />
              </div>
            ) : null;
          })}
        </details>
      )}
    </div>
  );
}
