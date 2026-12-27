/**
 * Reunión 23/12 — qué hay que elegir al pedir una máquina o un conjunto: los grupos de selección (de sus opciones va
 * una sola), las variantes viejas V1/V2 de un mismo código, las piezas opcionales y los conjuntos opcionales.
 * La misma cuenta la usan la pantalla de Nueva orden, el servidor al guardarla y la confirmación.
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

/** Lo que el pedido no lleva, según lo elegido (`deGrupo`: cualquiera de las piezas de la opción). Devuelve el grupo que quedó sin elegir, si hay alguno. */
export function resolverEleccion<T extends ItemElegible>(
  items: T[],
  elegido: { deGrupo: (clave: string) => string; piezasOpcionales: Set<string>; conjuntosOpcionales: Set<string> | null },
): { fuera: string[]; faltaElegir: T[] | null } {
  // `conjuntosOpcionales: null` = se pide el conjunto en sí: que sea opcional en la máquina no importa.
  const fueraConjunto = items.filter((p) => p.conjuntoOpcional && elegido.conjuntosOpcionales && !elegido.conjuntosOpcionales.has(p.conjuntoId));
  const sin = new Set(fueraConjunto);
  const quedan = items.filter((p) => !sin.has(p));
  const fuera = fueraConjunto.map((p) => p.id);
  const enGrupo = new Set<string>();
  for (const [clave, ps] of gruposDeEleccion(quedan)) {
    const id = elegido.deGrupo(clave);
    const lleva = opcionesDe(ps).find((o) => o.some((p) => p.id === id));
    if (!lleva) return { fuera: [], faltaElegir: ps };
    for (const p of ps) {
      enGrupo.add(p.id);
      if (!lleva.includes(p)) fuera.push(p.id);
    }
  }
  fuera.push(...quedan.filter((p) => p.opcional && !enGrupo.has(p.id) && !elegido.piezasOpcionales.has(p.id)).map((p) => p.id));
  return { fuera: [...new Set(fuera)], faltaElegir: null };
}

/** "A + B o C": las opciones de un grupo en una línea, para los avisos. */
export const textoOpciones = (ps: Pick<ItemElegible, "id" | "opcion" | "codigo">[]) => opcionesDe(ps).map((o) => o.map((p) => p.codigo).join(" + ")).join(" o ");
