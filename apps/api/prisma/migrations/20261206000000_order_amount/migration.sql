-- Tarea 7: orden por monto (D-09).
-- Compatible hacia atrás: la columna es nueva y admite nulos, y el CHECK de la cantidad solo se
-- relaja. El código anterior siempre guarda `quantity > 0` y no lee `amount_usd`.

-- AlterTable
ALTER TABLE "orders" ADD COLUMN "amount_usd" DECIMAL(28,8);

-- Cantidad 0 solo en una orden por monto rechazada antes de tener una cantidad positiva (A3):
-- sin precio con qué calcularla o porque el monto no alcanza una unidad de `quantityPrecision`.
ALTER TABLE "orders" DROP CONSTRAINT "orders_quantity_positive";
ALTER TABLE "orders" ADD CONSTRAINT "orders_quantity_positive"
  CHECK ("quantity" > 0 OR ("status" = 'rejected' AND "amount_usd" IS NOT NULL));
ALTER TABLE "orders" ADD CONSTRAINT "orders_amount_usd_positive"
  CHECK ("amount_usd" IS NULL OR "amount_usd" > 0);
