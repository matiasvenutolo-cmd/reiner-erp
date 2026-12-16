/** Textos de las barras, iguales en Stock, la tablet y los avisos. */
export const nombreBarra = (t: { material: string; diametroMm: number }) => `${t.material} Ø${t.diametroMm.toLocaleString("es-AR", { maximumFractionDigits: 2 })}`;
export const enMetros = (m: number) => `${m.toLocaleString("es-AR", { maximumFractionDigits: 2 })} m`;
export const enMm = (mm: number) => `${mm.toLocaleString("es-AR")} mm`;

/** El número de la aleación ("SAE 1045" → 1045, "AISI 304L" → 304L), para comparar la barra con el material de la pieza. */
export const aleacion = (texto: string | null | undefined) => texto?.toUpperCase().match(/\d{3,4}L?/)?.[0] ?? null;
