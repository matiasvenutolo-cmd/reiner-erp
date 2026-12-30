"use server";

import { redirect } from "next/navigation";
import { crearSesion, destruirSesion, getUsuarioDeSesion } from "@/lib/session";
import { cambiarClavePropia, getUsuario, getUsuarioPorEmail } from "@/lib/data/usuarios";
import { verifySecret } from "@/lib/auth/hash";
import { HOME_POR_ROL } from "@/lib/nav";

/** Ingeniería, dirección, taller y compras entran con email + contraseña. */
export async function iniciarSesionStaffAction(formData: FormData) {
  const email = String(formData.get("email") ?? "").trim();
  const password = String(formData.get("password") ?? "");

  const usuario = email ? await getUsuarioPorEmail(email) : undefined;
  const ok = usuario?.activo && usuario.rol !== "operario" && (await verifySecret(password, usuario.passwordHash));
  if (!ok || !usuario) {
    redirect("/login?error=credenciales");
  }

  await crearSesion(usuario);
  redirect(usuario.debeCambiarClave ? "/cambiar-clave" : HOME_POR_ROL[usuario.rol]);
}

/** Primer ingreso (29/12): reemplaza la contraseña provisoria por la propia. */
export async function cambiarClaveAction(formData: FormData): Promise<{ error: string }> {
  const u = await getUsuarioDeSesion();
  if (!u.debeCambiarClave) redirect(HOME_POR_ROL[u.rol]);
  const clave = String(formData.get("clave") ?? "");
  if (clave.trim() !== clave) return { error: "La contraseña no puede empezar ni terminar con un espacio." };
  if (clave.length < 8) return { error: "La contraseña tiene que tener 8 caracteres o más." };
  if (clave !== String(formData.get("repetida") ?? "")) return { error: "Las dos contraseñas no coinciden." };
  if (await verifySecret(clave, u.passwordHash)) return { error: "Es la misma que te dieron. Elegí otra." };
  await cambiarClavePropia(u.id, clave);
  redirect(HOME_POR_ROL[u.rol]);
}

/** Operario entra eligiendo su nombre de una lista + PIN — sin email, pensado para el celular del taller. */
export async function iniciarSesionOperarioAction(formData: FormData) {
  const usuarioId = String(formData.get("usuarioId") ?? "");
  const pin = String(formData.get("pin") ?? "");

  const usuario = usuarioId ? await getUsuario(usuarioId) : undefined;
  const ok = usuario?.activo && usuario.rol === "operario" && (await verifySecret(pin, usuario.pinHash));
  if (!ok || !usuario) {
    redirect("/login?error=pin");
  }

  await crearSesion(usuario);
  redirect(HOME_POR_ROL[usuario.rol]);
}

export async function cerrarSesionAction() {
  await destruirSesion();
  redirect("/login");
}
