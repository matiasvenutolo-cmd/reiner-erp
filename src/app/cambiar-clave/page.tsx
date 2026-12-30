import Image from "next/image";
import { redirect } from "next/navigation";
import { cerrarSesionAction } from "@/app/actions/sesion";
import { CambiarClave } from "@/components/CambiarClave";
import { HOME_POR_ROL } from "@/lib/nav";
import { getUsuarioDeSesion } from "@/lib/session";

/** Primer ingreso con la contraseña provisoria del alta (29/12). */
export default async function CambiarClavePage() {
  const u = await getUsuarioDeSesion();
  if (!u.debeCambiarClave) redirect(HOME_POR_ROL[u.rol]);
  return (
    <div className="min-h-screen flex items-center justify-center px-4 py-10 bg-background">
      <div className="w-full max-w-sm space-y-6">
        <Image src="/reiner-logo.png" alt="REINER" width={140} height={30} priority className="mx-auto" />
        <div className="tarjeta p-5 space-y-4">
          <div>
            <h1 className="text-base font-semibold">Hola, {u.nombre}. Elegí tu contraseña</h1>
            <p className="mt-1 text-sm text-foreground-muted">La que te dieron es provisoria. Desde ahora vas a entrar con {u.email} y la que pongas acá.</p>
          </div>
          <CambiarClave />
        </div>
        <form action={cerrarSesionAction} className="text-center">
          <button type="submit" className="btn-texto btn-sm">
            Salir
          </button>
        </form>
      </div>
    </div>
  );
}
