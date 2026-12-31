-- D-42: stop loss y take profit por posición, y qué línea disparó un cierre automático.
-- Compatible hacia atrás: solo agrega columnas que admiten nulos, y el código anterior no las lee ni
-- las escribe. Sin CHECK: en una tabla existente impide la vuelta automática (ADR-0006). Las reglas de
-- las líneas las revisa el motor (`docs/engine-rules.md` §13).

-- CreateEnum
CREATE TYPE "order_trigger" AS ENUM ('stop_loss', 'take_profit');

-- AlterTable
ALTER TABLE "orders" ADD COLUMN     "trigger" "order_trigger",
ADD COLUMN     "trigger_price" DECIMAL(20,8);

-- AlterTable
ALTER TABLE "positions" ADD COLUMN     "stop_loss" DECIMAL(20,8),
ADD COLUMN     "take_profit" DECIMAL(20,8);
