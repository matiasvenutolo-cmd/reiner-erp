/**
 * Reunión 23/12 — Asistente de órdenes. A partir de las piezas de la máquina (o de un conjunto suelto) y de lo que se
 * fue contestando, dice qué falta preguntar, qué lleva la orden y qué queda afuera y por qué.
 *
 * El orden es el que pidió REINER: primero 120 / 124 y con o sin instrumentar, y con eso y el Modelo de cada pieza se
 * eligen solas las que corresponden; después los opcionales, sí o no; y al final los grupos de selección donde todavía
 * queda más de una opción. Un conjunto suelto hace las mismas preguntas, pero sólo las que cambian algo en él.
 *
 * Es la misma cuenta en la pantalla, al guardar y al confirmar.
 */
import { claveGrupo, gruposDeEleccion, opcionesDe, type ItemElegible } from "./eleccion";
import { modeloCompleto, type ModeloPieza } from "./modelo-pieza";

export type Eleccion = {
  tamano?: string;
  instrumentacion?: string;
  /** Conjuntos y piezas opcionales: si los lleva o no. Lo que no está, no se contestó. */
  conjuntos?: Record<string, boolean>;
  piezas?: Record<string, boolean>;
  /** Por grupo, una pieza cualquiera de la opción elegida. */
  grupos?: Record<string, string>;
};

export const TAMANO_PEDIDO = [
  ["120", "120"],
  ["124", "124"],
] as const;
export const INSTRUMENTACION_PEDIDA = [
  ["I", "Instrumentada"],
  ["S", "Sin instrumentar"],
] as const;

export type ItemAsistente = ItemElegible & ModeloPieza;
export type Motivo = "modelo" | "conjunto" | "opcion" | "opcional";

export type Resolucion<T> = {
  preguntaTamano: boolean;
  preguntaInstrumentacion: boolean;
  /** Ids de los conjuntos opcionales por los que hay que preguntar. */
  conjuntosOpcionales: string[];
  piezasOpcionales: T[];
  /** Grupos donde, después del Modelo, queda más de una opción. */
  grupos: { clave: string; opciones: T[][]; elegida: T[] | null }[];
  /** Cuántas preguntas quedan sin contestar. Con 0, `lleva` es la lista completa. */
  faltan: number;
  lleva: T[];
  fuera: { pieza: T; motivo: Motivo }[];
  /** De lo que lleva, las piezas sin Modelo: no se sabe si van, así que no se puede confirmar. */
  sinModelo: T[];
  /** Se pidió 124 (o S…) y ninguna pieza es propia de esa versión, pero sí quedan afuera las de la otra. */
  sinPiezasPropias: string[];
};

const DIMENSIONES = [
  { campo: "tamano", ambos: "ambos" },
  { campo: "instrumentacion", ambos: "ambas" },
] as const;

export function resolverAsistente<T extends ItemAsistente>(items: T[], e: Eleccion, { conModelo, esMaquina }: { conModelo: boolean; esMaquina: boolean }): Resolucion<T> {
  const fuera: Resolucion<T>["fuera"] = [];
  let quedan = items;
  let faltan = 0;
  const sacar = (motivo: Motivo, sale: (p: T) => boolean) => {
    for (const p of quedan) if (sale(p)) fuera.push({ pieza: p, motivo });
    quedan = quedan.filter((p) => !sale(p));
  };

  // 1 — Modelo. En la máquina se pregunta siempre; en un conjunto, si alguna de sus piezas depende de eso.
  const pregunta = { tamano: false, instrumentacion: false };
  const sinPiezasPropias: string[] = [];
  for (const { campo, ambos } of DIMENSIONES) {
    const propia = (p: T) => !!p[campo] && p[campo] !== ambos;
    pregunta[campo] = conModelo && (esMaquina || items.some(propia));
    if (!pregunta[campo]) continue;
    const pedido = e[campo];
    if (!pedido) {
      faltan++;
      continue;
    }
    if (items.some(propia) && !items.some((p) => p[campo] === pedido)) sinPiezasPropias.push(pedido);
    const deOtra = (p: T) => propia(p) && p[campo] !== pedido;
    // Una opción de varias piezas es de la otra versión si tiene piezas propias de esa y ninguna de la pedida: sale
    // entera, también los tornillos que sirven para las dos.
    const opcionesDeOtra = new Set(
      [...Map.groupBy(quedan.filter((p) => claveGrupo(p)), (p) => claveGrupo(p)!).values()]
        .flatMap((ps) => opcionesDe(ps))
        .filter((o) => o.some(deOtra) && !o.some((p) => p[campo] === pedido))
        .flat(),
    );
    sacar("modelo", (p) => deOtra(p) || opcionesDeOtra.has(p));
  }

  // 2 — Conjuntos opcionales. Al pedir el conjunto en sí, que sea opcional en la máquina no importa.
  const conjuntosOpcionales = esMaquina ? [...new Set(quedan.filter((p) => p.conjuntoOpcional).map((p) => p.conjuntoId))] : [];
  const sinContestar = conjuntosOpcionales.filter((c) => e.conjuntos?.[c] === undefined);
  faltan += sinContestar.length;
  const noVa = new Set(conjuntosOpcionales.filter((c) => !e.conjuntos?.[c]));
  sacar("conjunto", (p) => noVa.has(p.conjuntoId));

  // 3 — Grupos de selección donde todavía queda más de una opción.
  const grupos = gruposDeEleccion(quedan).map(([clave, ps]) => {
    const opciones = opcionesDe(ps);
    return { clave, opciones, elegida: opciones.find((o) => o.some((p) => p.id === e.grupos?.[clave])) ?? null };
  });
  const enGrupo = new Set(grupos.flatMap((g) => g.opciones.flat()));
  const elegidas = new Set(grupos.flatMap((g) => g.elegida ?? []));
  faltan += grupos.filter((g) => !g.elegida).length;
  sacar("opcion", (p) => enGrupo.has(p) && !elegidas.has(p));

  // 4 — Piezas opcionales sueltas.
  const piezasOpcionales = quedan.filter((p) => p.opcional && !enGrupo.has(p));
  faltan += piezasOpcionales.filter((p) => e.piezas?.[p.id] === undefined).length;
  sacar("opcional", (p) => p.opcional && !enGrupo.has(p) && !e.piezas?.[p.id]);

  return {
    preguntaTamano: pregunta.tamano,
    preguntaInstrumentacion: pregunta.instrumentacion,
    conjuntosOpcionales,
    piezasOpcionales,
    grupos,
    faltan,
    lleva: quedan,
    fuera,
    sinModelo: conModelo ? quedan.filter((p) => !modeloCompleto(p)) : [],
    sinPiezasPropias,
  };
}

/** Si hay algo para preguntar, con lo contestado hasta ahora. */
export const hayPreguntas = (r: Resolucion<unknown>) => r.preguntaTamano || r.preguntaInstrumentacion || r.conjuntosOpcionales.length + r.piezasOpcionales.length + r.grupos.length > 0;

/** "120 · Instrumentada", para la orden y el resumen. Null si no se preguntó. */
export function textoPedido(e: { tamano?: string | null; instrumentacion?: string | null }): string | null {
  const instr = INSTRUMENTACION_PEDIDA.find(([v]) => v === e.instrumentacion)?.[1];
  return [e.tamano, instr].filter(Boolean).join(" · ") || null;
}
