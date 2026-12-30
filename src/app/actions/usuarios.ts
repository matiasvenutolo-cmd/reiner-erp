"use server";

import { redirect } from "next/navigation";
import { revalidatePath } from "@/lib/revalidar";
import { ROL_LABEL } from "@/lib/nav";
import { getUsuarioDePlanta } from "@/lib/session";
import {
  getUsuario,
  getUsuarioPorEmail,
  crearUsuario,
  actualizarRolUsuario,
  actualizarActivoUsuario,
  restablecerCredencial,
} from "@/lib/data/usuarios";
import type { Usuario } from "@/lib/db/schema";

// "compras" (Fase 3.2): para dar de alta a Lucio con su perfil, el único acceso nuevo pedido por el cliente.
const ROLES_VALIDOS: Usuario["rol"][] = ["operario", "taller", "ingenieria", "direccion", "compras", "servicio_tecnico"];

/** Gestión de accesos (docs/05-backlog-release-2.md §5, §6): "operario" queda
 * afuera aunque proxy.ts ya lo bloquea por ruta — cada Server Action valida
 * su propia autorización, no sólo el gate de navegación. */
async function exigirGestorDeAccesos() {
  const usuario = await getUsuarioDePlanta();
  if (usuario.rol === "operario") throw new Error("No autorizado.");
  return usuario;
}

/** Alta (29/12): lo que falta se devuelve como texto para mostrarlo en el formulario, sin perder lo escrito. */
export async function crearUsuarioAction(formData: FormData): Promise<{ error?: string; ok?: string }> {
  await exigirGestorDeAccesos();

  const nombre = String(formData.get("nombre") ?? "").trim();
  const rol = String(formData.get("rol") ?? "") as Usuario["rol"];
  const email = String(formData.get("email") ?? "").trim();
  const secreto = String(formData.get("secreto") ?? "").trim();

  if (!nombre) return { error: "Falta el nombre." };
  if (!ROLES_VALIDOS.includes(rol)) return { error: "Elegí el rol." };
  if (rol !== "operario" && !email) return { error: `Falta el email: con el rol ${ROL_LABEL[rol]} se entra con email y contraseña.` };
  if (!secreto) return { error: rol === "operario" ? "Falta el PIN." : "Falta la contraseña." };
  const repetido = rol === "operario" ? undefined : await getUsuarioPorEmail(email);
  if (repetido) return { error: `El email ${repetido.email} ya lo usa ${repetido.nombre}${repetido.activo ? "" : " (inactivo)"}. Poné otro.` };

  await crearUsuario({ nombre, rol, email: rol === "operario" ? undefined : email, secreto });
  revalidatePath("/usuarios");
  return { ok: `Usuario ${nombre} creado con el rol ${ROL_LABEL[rol]}.` };
}

export async function actualizarRolAction(formData: FormData) {
  await exigirGestorDeAccesos();
  const id = String(formData.get("usuarioId") ?? "");
  const rol = String(formData.get("rol") ?? "") as Usuario["rol"];
  const u = id ? await getUsuario(id) : undefined;
  if (!u || !ROLES_VALIDOS.includes(rol)) throw new Error("Datos inválidos.");
  // Un operario no tiene email: con otro rol se quedaría sin poder entrar.
  if (rol !== "operario" && !u.email) {
    const m = `${u.nombre} entra con PIN y no tiene email, así que con el rol ${ROL_LABEL[rol]} no podría entrar. Creale un usuario nuevo abajo, con email y contraseña.`;
    redirect(`/usuarios?error=${encodeURIComponent(m)}`);
  }
  await actualizarRolUsuario(id, rol);
  revalidatePath("/usuarios");
  const sinClave = rol === "operario" ? !u.pinHash : !u.passwordHash;
  if (sinClave) redirect(`/usuarios?aviso=${encodeURIComponent(`Rol cambiado. Para que ${u.nombre} pueda entrar, cargale ${rol === "operario" ? "un PIN" : "una contraseña"} en la última columna.`)}`);
}

export async function alternarActivoAction(formData: FormData) {
  await exigirGestorDeAccesos();
  const id = String(formData.get("usuarioId") ?? "");
  const activo = formData.get("activo") === "true";
  if (!id) throw new Error("Datos inválidos.");
  await actualizarActivoUsuario(id, activo);
  revalidatePath("/usuarios");
}

/** Cargar una contraseña o PIN (30/12): confirma qué quedó. Si la contraseña es de otra persona, es provisoria. */
export async function restablecerCredencialAction(formData: FormData): Promise<{ error?: string; ok?: string }> {
  const actual = await exigirGestorDeAccesos();
  const u = await getUsuario(String(formData.get("usuarioId") ?? ""));
  const secreto = String(formData.get("secreto") ?? "").trim();
  if (!u) return { error: "Ese usuario ya no existe. Actualizá la página." };
  const pin = u.rol === "operario";
  if (!secreto) return { error: pin ? "Falta el PIN." : "Falta la contraseña." };
  const propia = u.id === actual.id;
  await restablecerCredencial(u.id, secreto, !propia);
  revalidatePath("/usuarios");
  if (pin) return { ok: `PIN de ${u.nombre} guardado.` };
  if (propia) return { ok: "Tu contraseña quedó guardada." };
  return { ok: `Contraseña de ${u.nombre} guardada. Al entrar va a tener que elegir una propia.` };
}
