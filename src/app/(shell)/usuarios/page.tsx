import { Aviso } from "@/components/ui/Aviso";
import { NuevoUsuario } from "@/components/NuevoUsuario";
import { PageHeader } from "@/components/ui/PageHeader";
import { redirect } from "next/navigation";
import { getUsuarioActual } from "@/lib/session";
import { getUsuarios } from "@/lib/data/usuarios";
import { getCentrosTrabajo, getCentrosDeUsuariosBatch } from "@/lib/data/produccion";
import { RolSelect } from "@/components/RolSelect";
import { CentroTrabajoSelect } from "@/components/CentroTrabajoSelect";
import {
  actualizarRolAction,
  alternarActivoAction,
  restablecerCredencialAction,
} from "@/app/actions/usuarios";

export default async function UsuariosPage({ searchParams }: { searchParams: Promise<{ error?: string; aviso?: string }> }) {
  const { error, aviso } = await searchParams;
  const actual = await getUsuarioActual();
  if (actual.rol === "operario") redirect("/taller");

  const [usuarios, centros] = await Promise.all([getUsuarios(), getCentrosTrabajo()]);
  const centrosPorUsuario = await getCentrosDeUsuariosBatch(usuarios.map((u) => u.id));

  return (
    <div className="space-y-6 max-w-5xl">
      <PageHeader
        titulo="Usuarios"
        descripcion="Quién entra al sistema y con qué perfil. Los operarios entran con su nombre y un PIN; el resto, con email y contraseña."
      />

      {error && <Aviso tipo="error">{error}</Aviso>}
      {aviso && <Aviso tipo="atencion">{aviso}</Aviso>}

      <div className="tarjeta overflow-x-auto">
        <table className="w-full text-sm">
          <thead className="bg-surface-muted text-foreground-muted text-xs">
            <tr>
              <th className="text-left px-4 py-2 font-medium">Nombre</th>
              <th className="text-left px-4 py-2 font-medium">Rol</th>
              <th className="text-left px-4 py-2 font-medium">Email</th>
              <th className="text-left px-4 py-2 font-medium">Estado</th>
              <th className="text-left px-4 py-2 font-medium">Centros de trabajo</th>
              <th className="text-left px-4 py-2 font-medium">Restablecer clave/PIN</th>
            </tr>
          </thead>
          <tbody>
            {usuarios.map((u) => (
              <tr key={u.id} className="border-t border-border align-top">
                <td className="px-4 py-2.5 font-medium">{u.nombre}</td>
                <td className="px-4 py-2.5">
                  <form action={actualizarRolAction} className="flex items-center gap-1" key={u.rol}>
                    <input type="hidden" name="usuarioId" value={u.id} />
                    <RolSelect rol={u.rol} />
                  </form>
                </td>
                <td className="px-4 py-2.5 text-foreground-muted">{u.email ?? "— (PIN)"}</td>
                <td className="px-4 py-2.5">
                  <form action={alternarActivoAction}>
                    <input type="hidden" name="usuarioId" value={u.id} />
                    <input type="hidden" name="activo" value={String(!u.activo)} />
                    <button
                      type="submit"
                      className={`badge-estado ${u.activo ? "badge-terminada" : "bg-surface-muted text-foreground-muted"}`}
                    >
                      {u.activo ? "Activo" : "Inactivo"}
                    </button>
                  </form>
                </td>
                <td className="px-4 py-2.5">
                  {u.rol === "operario" ? (
                    <CentroTrabajoSelect
                      usuarioId={u.id}
                      centros={centros}
                      centroTrabajoIds={(centrosPorUsuario.get(u.id) ?? []).map((c) => c.id)}
                    />
                  ) : (
                    <span className="text-foreground-muted">—</span>
                  )}
                </td>
                <td className="px-4 py-2.5">
                  <form action={restablecerCredencialAction} className="flex items-center gap-1">
                    <input type="hidden" name="usuarioId" value={u.id} />
                    <input
                      name="secreto"
                      type="text"
                      placeholder={u.rol === "operario" ? "Nuevo PIN" : "Nueva contraseña"}
                      required
                      className="input text-xs py-1 min-w-32"
                    />
                    <button type="submit" className="text-xs text-accent hover:underline whitespace-nowrap">
                      Guardar
                    </button>
                  </form>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>

      <div className="tarjeta p-5 space-y-4">
        <h2 className="text-sm font-semibold">Nuevo usuario</h2>
        <NuevoUsuario />
      </div>
    </div>
  );
}
