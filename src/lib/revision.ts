/**
 * Comentarios 03/12 — la revisión es letra + número (A1, A2, B1…). Subir el número: el cambio no afecta a otras
 * piezas del conjunto. Subir la letra: sí las afecta (vuelve a 1). Sin revisión, la primera es A1.
 */
export function siguienteRevision(actual: string | null | undefined, tipo: "numero" | "letra"): string | null {
  const m = /^([A-Z])(\d*)$/.exec((actual ?? "").trim().toUpperCase());
  if (!m) return "A1";
  if (tipo === "numero") return `${m[1]}${(Number(m[2]) || 0) + 1}`;
  if (m[1] === "Z") return null;
  return `${String.fromCharCode(m[1].charCodeAt(0) + 1)}1`;
}
