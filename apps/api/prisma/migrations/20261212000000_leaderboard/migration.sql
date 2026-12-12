-- Tarea 9: ranking (D-25).
-- Compatible hacia atrás: la columna es nueva y admite nulos, y ningún código anterior lee ni
-- escribe `leaderboard_snapshots`.

-- Corte del día 2 (D-37: la fecha sigue pendiente; la llena el script de competencia). El corte
-- `thirty_day` es `ends_at` (R1).
ALTER TABLE "competitions" ADD COLUMN "two_day_cutoff_at" TIMESTAMPTZ(3);
ALTER TABLE "competitions" ADD CONSTRAINT "competitions_two_day_cutoff_in_window"
  CHECK ("two_day_cutoff_at" IS NULL
    OR ("two_day_cutoff_at" > "starts_at" AND "two_day_cutoff_at" <= "ends_at"));

-- Una sola foto por corte: una fila por cuenta y corte, sin importar cuándo se tomó.
DROP INDEX "leaderboard_snapshots_competition_id_cutoff_taken_at_accoun_key";
CREATE UNIQUE INDEX "leaderboard_snapshots_competition_id_cutoff_account_id_key"
  ON "leaderboard_snapshots"("competition_id", "cutoff", "account_id");

-- La foto no cambia nunca, como `ledger_entries` y `audit_log`.
CREATE TRIGGER "leaderboard_snapshots_append_only" BEFORE UPDATE OR DELETE ON "leaderboard_snapshots"
    FOR EACH ROW EXECUTE FUNCTION "forbid_mutation"();
CREATE TRIGGER "leaderboard_snapshots_no_truncate" BEFORE TRUNCATE ON "leaderboard_snapshots"
    FOR EACH STATEMENT EXECUTE FUNCTION "forbid_mutation"();
