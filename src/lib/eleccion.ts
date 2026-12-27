/**
 * Reunión 23/12 — qué hay que elegir al pedir una máquina o un conjunto: los grupos de selección (de sus opciones va
 * una sola), las variantes viejas V1/V2 de un mismo código, las piezas opcionales y los conjuntos opcionales.
 * Qué se pregunta y qué lleva la orden lo resuelve el asistente (`asistente.ts`).
 */
export type ItemElegible = {
  id: string;
  codigo: string;
  conjuntoId: string;
  variante: string | null;
  grupoId: string | null;
  /** Piezas del mismo grupo con la misma marca = una sola opción, van juntas. */
  opcion: string | null;
  opcional: boolean;
  conjuntoOpcional: boolean;
};

export const claveGrupo = (p: Pick<ItemElegible, "grupoId" | "variante" | "conjuntoId" | "codigo">) =>
  p.grupoId ? `g_${p.grupoId}` : p.variante ? `${p.conjuntoId}__${p.codigo}` : null;

/** Las opciones de un grupo: cada una con su pieza, o con todas las que van juntas. */
export function opcionesDe<T extends Pick<ItemElegible, "id" | "opcion">>(ps: T[]): T[][] {
  return [...Map.groupBy(ps, (p) => (p.opcion ? `o_${p.opcion}` : `p_${p.id}`)).values()];
}

/** Los grupos con más de una opción (con una sola no hay nada que preguntar: va fija). */
export function gruposDeEleccion<T extends Pick<ItemElegible, "id" | "grupoId" | "opcion" | "variante" | "conjuntoId" | "codigo">>(items: T[]): [string, T[]][] {
  return [...Map.groupBy(items.filter((p) => claveGrupo(p)), (p) => claveGrupo(p)!)].filter(([, ps]) => opcionesDe(ps).length > 1);
}

/** Lo que entra sin preguntar: ni opcionales, ni conjuntos opcionales, ni opciones de un grupo. */
export function piezasFijas<T extends ItemElegible>(items: T[], { conConjuntosOpcionales = false } = {}): T[] {
  const enGrupo = new Set(gruposDeEleccion(items).flatMap(([, ps]) => ps));
  return items.filter((p) => !p.opcional && !enGrupo.has(p) && (conConjuntosOpcionales || !p.conjuntoOpcional));
}

/** "A + B o C": las opciones de un grupo en una línea, para los avisos. */
export const textoOpciones = (ps: Pick<ItemElegible, "id" | "opcion" | "codigo">[]) => opcionesDe(ps).map((o) => o.map((p) => p.codigo).join(" + ")).join(" o ");
