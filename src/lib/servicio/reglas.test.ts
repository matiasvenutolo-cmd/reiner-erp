/* Servicio técnico (18/12): partes, ítems y semáforo. node --import tsx --test src/lib/servicio/*.test.ts */
import { test } from "node:test";
import assert from "node:assert/strict";
import semilla from "./semilla.json";
import { armarInforme, calcularSemaforo, faltaParaCerrar, lineas, numeroInforme, sumarMeses, type ItemPlantilla, type TipoServicioConfig } from "./reglas";

const items = semilla.items as ItemPlantilla[];
const tipo = (c: string) => semilla.tipos.find((t) => t.codigo === c) as TipoServicioConfig;
const porSeccion = (xs: ItemPlantilla[]) => ({
  diagnostico: xs.filter((i) => i.seccion === "diagnostico").length,
  metrologia: xs.filter((i) => i.seccion === "metrologia").length,
  servicio: xs.filter((i) => i.seccion === "servicio").length,
});

test("Mensual sin hidráulica: 51 ítems (20 diagnóstico, 6 metrología, 25 servicio)", () => {
  const a = armarInforme(tipo("mensual"), items, { hidraulica: "no", celda_carga: "si" });
  assert.equal(a.items.length, 51);
  assert.deepEqual(porSeccion(a.items), { diagnostico: 20, metrologia: 6, servicio: 25 });
});

test("Anual sin hidráulica: 131 ítems y avisa 3 ocultos", () => {
  const a = armarInforme(tipo("anual"), items, { hidraulica: "no", celda_carga: "si" });
  assert.equal(a.items.length, 131);
  assert.equal(a.ocultos.length, 3);
  assert.ok(a.ocultos.every((o) => o.motivo.includes("hidráulica")));
});

test("Sin dato en la ficha no oculta nada", () => {
  assert.equal(armarInforme(tipo("anual"), items, {}).items.length, 134);
});

test("Correctivo: sin checklists; con DNI si la máquina no está identificada", () => {
  const a = armarInforme(tipo("correctivo_urgente"), items, {});
  assert.equal(a.items.length, 0);
  assert.deepEqual(a.partes, ["caratula", "informe_servicio", "hallazgos"]);
  assert.ok(armarInforme(tipo("correctivo_urgente"), items, {}, { sinIdentificar: true }).partes.includes("dni"));
});

test("Diagnóstico: todo diagnóstico y metrología, sin servicio", () => {
  const a = armarInforme(tipo("diagnostico"), items, { hidraulica: "si", celda_carga: "si" });
  assert.equal(porSeccion(a.items).servicio, 0);
  assert.equal(porSeccion(a.items).diagnostico + porSeccion(a.items).metrologia, 45 + 24);
});

test("Número NN-AA", () => {
  assert.equal(numeroInforme(16, 2026), "16-26");
  assert.equal(numeroInforme(3, 2027), "03-27");
});

test("Firmas para cerrar: técnico + una del laboratorio", () => {
  assert.match(faltaParaCerrar({}) ?? "", /técnico/);
  const f = { imagen: "data:image/png;base64,x" };
  assert.match(faltaParaCerrar({ tecnico_responsable: f }) ?? "", /laboratorio/);
  assert.equal(faltaParaCerrar({ tecnico_responsable: f, supervisor_produccion: f }), null);
  // Sólo el nombre escrito, sin dibujar, no cuenta como firma.
  assert.match(faltaParaCerrar({ tecnico_responsable: f, supervisor_produccion: { imagen: "" } }) ?? "", /laboratorio/);
  assert.match(faltaParaCerrar({ tecnico_responsable: { imagen: "" }, supervisor_produccion: f }) ?? "", /técnico/);
});

test("Sumar meses respeta fin de mes", () => {
  assert.equal(sumarMeses("2026-10-31", 1), "2026-11-30");
  assert.equal(sumarMeses("2026-12-05", 1), "2027-01-05");
});

test("Semáforo: mensual vencido hace 18 días + R = atención; con un urgente = crítica", () => {
  const base = { estado: "operativa" as const, tieneDiagnostico: true, frecuencia: "mensual" as const, informes: [{ tipo: "mensual", fecha: "2026-10-31", m: 0, r: 2 }], pendientes: [] };
  const a = calcularSemaforo(base, "2026-12-18");
  assert.equal(a.nivel, "atencion");
  assert.equal(a.proximoServicio, "2026-11-30");
  assert.equal(a.diasParaServicio, -18);
  const b = calcularSemaforo({ ...base, pendientes: [{ tipo: "hallazgo", prioridad: "urgente", fechaAviso: null }] }, "2026-12-18");
  assert.equal(b.nivel, "critica");
  assert.match(b.motivos[0].texto, /urgente/);
});

test("Semáforo: correctivo reciente = comprometida; nada = normal", () => {
  const c = calcularSemaforo({ estado: "operativa", tieneDiagnostico: true, frecuencia: "", informes: [{ tipo: "correctivo_urgente", fecha: "2026-12-04", m: 0, r: 0 }], pendientes: [] }, "2026-12-18");
  assert.equal(c.nivel, "comprometida");
  const n = calcularSemaforo({ estado: "operativa", tieneDiagnostico: true, frecuencia: "mensual", informes: [{ tipo: "mensual", fecha: "2026-12-10", m: 0, r: 0 }], pendientes: [] }, "2026-12-18");
  assert.equal(n.nivel, "normal");
});

test("Recomendaciones: una por línea, sin viñetas", () => {
  assert.deepEqual(lineas("- Ajustar lubricación\n\n• Cambiar batería HMI "), ["Ajustar lubricación", "Cambiar batería HMI"]);
});

test("Semáforo: dos informes el mismo día, manda el de número más alto", () => {
  const base = { estado: "operativa" as const, tieneDiagnostico: true, frecuencia: "mensual" as const, pendientes: [] };
  const diag = { tipo: "diagnostico", fecha: "2026-12-18", m: 1, r: 0, orden: 20260016 };
  const mens = { tipo: "mensual", fecha: "2026-12-18", m: 0, r: 0, orden: 20260017 };
  for (const informes of [[diag, mens], [mens, diag]]) {
    const s = calcularSemaforo({ ...base, informes }, "2026-12-18");
    assert.ok(!s.motivos.some((m) => m.texto.includes("en M")), JSON.stringify(s.motivos));
  }
});
