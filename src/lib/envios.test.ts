import { test } from "node:test";
import assert from "node:assert/strict";
import { parteDeLaOrden, proveedorDe, repartirVueltas } from "./envios";

const dia = (n: number) => new Date(2026, 11, n);

test("cada vuelta completa primero el envío más viejo", () => {
  const envios = [
    { id: "B", otPiezaId: "p", cantidad: 5, fecha: dia(5) },
    { id: "A", otPiezaId: "p", cantidad: 10, fecha: dia(1) },
  ];
  const r = repartirVueltas(envios, [
    { otPiezaId: "p", cantidad: 8, fecha: dia(3), resultado: "ok" },
    { otPiezaId: "p", cantidad: 4, fecha: dia(6), resultado: "no_ok" },
  ]);
  assert.deepEqual(r.get("A"), { cantidad: 10, noOk: 2, ultima: dia(6) });
  assert.deepEqual(r.get("B"), { cantidad: 2, noOk: 2, ultima: dia(6) });
});
test("una vuelta no cuenta para un envío posterior ni para otra pieza", () => {
  const r = repartirVueltas([{ id: "A", otPiezaId: "p", cantidad: 3, fecha: dia(5) }, { id: "Q", otPiezaId: "q", cantidad: 3, fecha: dia(1) }], [{ otPiezaId: "p", cantidad: 3, fecha: dia(2), resultado: "ok" }]);
  assert.equal(r.get("A")!.cantidad, 0);
  assert.equal(r.get("Q")!.cantidad, 0);
});
test("el costo se reparte por cantidad entre las órdenes del envío", () => {
  const items = [{ cantidad: 3, otMaquinaId: "x" }, { cantidad: 1, otMaquinaId: "y" }];
  assert.equal(parteDeLaOrden(items, "x"), 0.75);
  assert.equal(parteDeLaOrden(items, "z"), 0);
  assert.equal(parteDeLaOrden([], "x"), 0);
});
test("el proveedor se reconoce por el nombre del destino", () => {
  assert.equal(proveedorDe([{ id: "1", razonSocial: "Endilocrom " }], " endilocrom"), "1");
  assert.equal(proveedorDe([], "x"), null);
});
