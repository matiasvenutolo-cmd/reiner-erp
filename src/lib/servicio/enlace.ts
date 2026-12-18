import "server-only";
import { createHmac, timingSafeEqual } from "node:crypto";

/**
 * Link para mandarle el informe al laboratorio sin usuario (18/12): /informe-servicio/<id>?t=<firma>. La firma
 * sale de AUTH_SECRET, así que no se puede adivinar el link de otro informe.
 */
function firma(id: string): string {
  const secreto = process.env.AUTH_SECRET;
  if (!secreto) throw new Error("Falta AUTH_SECRET.");
  return createHmac("sha256", secreto).update(`informe-servicio:${id}`).digest("base64url").slice(0, 24);
}

export function rutaCompartida(id: string): string {
  return `/informe-servicio/${id}?t=${firma(id)}`;
}

export function firmaValida(id: string, t: string | undefined): boolean {
  if (!t) return false;
  const a = Buffer.from(firma(id));
  const b = Buffer.from(t);
  return a.length === b.length && timingSafeEqual(a, b);
}
