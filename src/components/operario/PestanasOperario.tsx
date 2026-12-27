import Link from "next/link";

/** Las dos vistas de la tablet (reunión 23/12): la cola del operario y el stock de barras. */
export function PestanasOperario({ actual }: { actual: "tareas" | "barras" }) {
  return (
    <nav className="grid grid-cols-2 gap-2 rounded-xl bg-surface-muted p-1" aria-label="Vistas">
      {(
        [
          ["tareas", "/taller", "Mis tareas"],
          ["barras", "/taller/barras", "Barras"],
        ] as const
      ).map(([id, href, texto]) => (
        <Link key={id} href={href} aria-current={id === actual ? "page" : undefined} className={`min-h-12 rounded-lg grid place-items-center font-semibold ${id === actual ? "bg-surface shadow-sm" : "text-foreground-muted"}`}>
          {texto}
        </Link>
      ))}
    </nav>
  );
}
