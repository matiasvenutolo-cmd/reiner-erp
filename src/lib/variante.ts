/** Comentarios 04/12 — el código con su variante al lado (sólo si la pieza tiene variantes): "PS04CR120s001 · V2". */
export function codigoConVariante(codigo: string, variante: string | null | undefined): string {
  return variante ? `${codigo} · ${variante}` : codigo;
}
