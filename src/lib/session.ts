/**
 * Sesión real (RF-12): cookie httpOnly con un JWT firmado (ver
 * src/lib/auth/jwt.ts), verificada contra la base en cada lectura de
 * `getUsuarioActual`. Reemplaza el selector de rol sin credenciales de
 * Fase 1 — ver docs/05-backlog-release-2.md §6.
 *
 * `getUsuarioActual` mantiene la misma firma que antes (`Promise<Usuario>`)
 * a propósito: todas las pantallas que ya la llamaban (taller, OT, avance…)
 * siguen funcionando sin tocarlas. La diferencia es que ahora, sin sesión
 * válida, redirige a /login en vez de devolver el primer usuario de la base.
 */
import "server-only";
import { cache } from "react";
import { cookies } from "next/headers";
import { redirect } from "next/navigation";
import { getUsuario } from "@/lib/data/usuarios";
import { firmarSesion, verificarSesion } from "@/lib/auth/jwt";
import type { Usuario } from "@/lib/db/schema";

const COOKIE = "reiner_sesion";
const MAX_AGE_SEG = 60 * 60 * 24 * 30;

export async function crearSesion(usuario: Usuario) {
  const token = await firmarSesion({ usuarioId: usuario.id, rol: usuario.rol });
  const jar = await cookies();
  jar.set(COOKIE, token, {
    httpOnly: true,
    secure: process.env.NODE_ENV === "production",
    sameSite: "lax",
    path: "/",
    maxAge: MAX_AGE_SEG,
  });
}

export async function destruirSesion() {
  const jar = await cookies();
  jar.delete(COOKIE);
}

/** Sesión + usuario real, cacheado por render. Redirige a /login si no hay
 * sesión válida o el usuario fue desactivado. */
export const getUsuarioDeSesion = cache(async (): Promise<Usuario> => {
  const jar = await cookies();
  const token = jar.get(COOKIE)?.value;
  const payload = await verificarSesion(token);
  const usuario = payload ? await getUsuario(payload.usuarioId) : undefined;
  if (!usuario || !usuario.activo) redirect("/login");
  return usuario;
});

/** Igual, pero con la contraseña provisoria del alta no se usa el sistema: primero hay que cambiarla (29/12). */
export const getUsuarioActual = cache(async (): Promise<Usuario> => {
  const usuario = await getUsuarioDeSesion();
  if (usuario.debeCambiarClave && usuario.rol !== "operario") redirect("/cambiar-clave");
  return usuario;
});

/**
 * Para las acciones de planta (OT, taller, planificación, stock, tercerizados,
 * maestros, usuarios…): igual que `getUsuarioActual`, pero rechaza el perfil
 * Compras (Fase 3.2). Una server action se puede invocar por POST directo,
 * así que el límite del perfil nuevo no puede depender sólo del menú. Para
 * los perfiles que ya existían el resultado es idéntico al de antes.
 */
export async function getUsuarioDePlanta(): Promise<Usuario> {
  const usuario = await getUsuarioActual();
  // Servicio técnico (18/12) tampoco toca planta: sólo su módulo.
  if (usuario.rol === "compras" || usuario.rol === "servicio_tecnico") throw new Error("No autorizado.");
  return usuario;
}

/**
 * Tercerizados y remitos (reorganización 30/10 §5.1): los gestiona el usuario de Compras, además de los
 * perfiles de planta que ya entraban. El operario no.
 */
export async function getUsuarioDeTercerizados(): Promise<Usuario> {
  const usuario = await getUsuarioActual();
  if (usuario.rol === "operario" || usuario.rol === "servicio_tecnico") throw new Error("No autorizado.");
  return usuario;
}

/**
 * Acciones del módulo de Compras: el perfil Compras (ver docs/06 §26) y, mientras dura la prueba (05/11),
 * también dirección e ingeniería.
 */
export async function getUsuarioDeCompras(): Promise<Usuario> {
  const usuario = await getUsuarioActual();
  if (!["compras", "direccion", "ingenieria"].includes(usuario.rol)) throw new Error("No autorizado.");
  return usuario;
}

/** Servicio técnico (18/12): el técnico, dirección e ingeniería cargan y editan. */
export async function getUsuarioDeServicio(): Promise<Usuario> {
  const usuario = await getUsuarioActual();
  if (!["servicio_tecnico", "direccion", "ingenieria"].includes(usuario.rol)) throw new Error("No autorizado.");
  return usuario;
}
