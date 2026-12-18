import { NIVEL_LABEL, type Nivel } from "@/lib/servicio/reglas";

/** Colores del semáforo de servicio técnico: rojo, naranja, amarillo y verde (los tokens del ERP). */
export const COLOR_NIVEL: Record<Nivel, { badge: string; borde: string; punto: string; barra: string }> = {
  critica: { badge: "bg-rojo-bg text-rojo-fg", borde: "border-l-rojo", punto: "bg-rojo", barra: "bg-rojo" },
  comprometida: { badge: "bg-naranja-bg text-naranja-fg", borde: "border-l-naranja", punto: "bg-naranja", barra: "bg-naranja" },
  atencion: { badge: "bg-estimado-bg text-estimado-fg", borde: "border-l-[#eab308]", punto: "bg-[#eab308]", barra: "bg-[#eab308]" },
  normal: { badge: "bg-verde-bg text-verde-fg", borde: "border-l-verde", punto: "bg-verde", barra: "bg-verde" },
};

export function BadgeNivel({ nivel }: { nivel: Nivel }) {
  return (
    <span className={`badge-estado inline-flex items-center gap-1.5 ${COLOR_NIVEL[nivel].badge}`}>
      <span className={`w-2 h-2 rounded-full ${COLOR_NIVEL[nivel].punto}`} aria-hidden />
      {NIVEL_LABEL[nivel]}
    </span>
  );
}

export function Motivos({ motivos, max }: { motivos: { nivel: Nivel; texto: string }[]; max?: number }) {
  if (!motivos.length) return <p className="text-sm text-verde-fg">Sin alertas.</p>;
  const lista = max ? motivos.slice(0, max) : motivos;
  return (
    <ul className="space-y-0.5 text-sm">
      {lista.map((m, i) => (
        <li key={i} className="flex items-start gap-2">
          <span className={`mt-1.5 w-1.5 h-1.5 rounded-full shrink-0 ${COLOR_NIVEL[m.nivel].punto}`} aria-hidden />
          <span>{m.texto}</span>
        </li>
      ))}
      {max && motivos.length > max && <li className="text-xs text-foreground-muted pl-3.5">y {motivos.length - max} más</li>}
    </ul>
  );
}
