-- D-42: stop loss y take profit por posición, y qué línea disparó un cierre automático.
-- Compatible hacia atrás: solo agrega columnas que admiten nulos y reglas que un nulo cumple. El
-- código anterior no las lee ni las escribe.

-- CreateEnum
CREATE TYPE "order_trigger" AS ENUM ('stop_loss', 'take_profit');

-- AlterTable
ALTER TABLE "orders" ADD COLUMN     "trigger" "order_trigger",
ADD COLUMN     "trigger_price" DECIMAL(20,8);

-- AlterTable
ALTER TABLE "positions" ADD COLUMN     "stop_loss" DECIMAL(20,8),
ADD COLUMN     "take_profit" DECIMAL(20,8);

-- Reglas que Prisma no expresa en `schema.prisma`, escritas a mano.
-- Con una línea en nulo la comparación da nulo, y un CHECK nulo se cumple.
ALTER TABLE "positions" ADD CONSTRAINT "positions_protection_valid"
  CHECK ("stop_loss" > 0 AND "take_profit" > 0 AND "stop_loss" < "take_profit");
-- Un cierre automático es una venta y lleva siempre la línea y su precio.
ALTER TABLE "orders" ADD CONSTRAINT "orders_trigger_complete"
  CHECK (("trigger" IS NULL AND "trigger_price" IS NULL)
    OR ("trigger" IS NOT NULL AND "trigger_price" IS NOT NULL AND "trigger_price" > 0
        AND "side" = 'sell'));
