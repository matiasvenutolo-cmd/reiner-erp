/** Textos de las barras, iguales en Stock, la tablet y los avisos. */
export const nombreBarra = (t: { material: string; diametroMm: number }) => `${t.material} Ø${t.diametroMm.toLocaleString("es-AR", { maximumFractionDigits: 2 })}`;
export const enMetros = (m: number) => `${m.toLocaleString("es-AR", { maximumFractionDigits: 2 })} m`;
export const enMm = (mm: number) => `${mm.toLocaleString("es-AR")} mm`;

export const FALTA_BARRA = "No alcanza la barra";
/**
 * Si lo que hay en barras no alcanza para lo que se va a cortar, el texto que lo dice; null si alcanza. Cuenta los
 * metros de las barras donde entra al menos la pieza más corta: es una guía, no un plan de corte.
 */
export function faltaDeBarra(piezas: { largoMm: number; cantidad: number }[], barrasMm: number[]): string | null {
  const conLargo = piezas.filter((p) => p.largoMm > 0);
  const necesita = conLargo.reduce((n, p) => n + p.largoMm * p.cantidad, 0);
  const minimo = conLargo.length ? Math.min(...conLargo.map((p) => p.largoMm)) : 1;
  const hay = barrasMm.filter((l) => l >= minimo).reduce((n, l) => n + l, 0);
  if (!conLargo.length) return barrasMm.length ? null : `${FALTA_BARRA}: no hay en stock`;
  return hay >= necesita ? null : `${FALTA_BARRA}: hacen falta ${enMetros(necesita / 1000)} y hay ${enMetros(hay / 1000)}`;
}

/** El número de la aleación ("SAE 1045" → 1045, "AISI 304L" → 304L), para comparar la barra con el material de la pieza. */
export const aleacion = (texto: string | null | undefined) => texto?.toUpperCase().match(/\d{3,4}L?/)?.[0] ?? null;
