-- Que el libro cuadra después de la carga. Solo lee, y con una sola consulta: ve la base en un mismo
-- instante aunque se esté operando. `expected` vacío es un dato, no una comprobación.
--
-- En local lo corre `verify-orders.ts`; en staging, `psql` dentro del servidor (ver README.md).
WITH sums AS (
  SELECT a.id, a.balance, coalesce(sum(l.amount), 0) AS total,
         coalesce(min(l.balance_after), 0) AS lowest
  FROM accounts a LEFT JOIN ledger_entries l ON l.account_id = a.id
  GROUP BY a.id, a.balance
), net AS (
  SELECT account_id, symbol,
         sum(CASE WHEN side = 'buy' THEN quantity ELSE -quantity END) AS quantity
  FROM fills GROUP BY account_id, symbol
), open AS (
  SELECT account_id, symbol, count(*) AS n, sum(quantity) AS quantity
  FROM positions WHERE closed_at IS NULL GROUP BY account_id, symbol
)
SELECT 'órdenes en la base' AS "check", (SELECT count(*) FROM orders) AS "found", NULL::bigint AS "expected"
UNION ALL
SELECT 'cuentas revisadas', (SELECT count(*) FROM sums), NULL
UNION ALL
SELECT 'fills = órdenes ejecutadas', (SELECT count(*) FROM fills),
       (SELECT count(*) FROM orders WHERE status = 'filled')
UNION ALL
SELECT 'fills sin orden ejecutada',
       (SELECT count(*) FROM fills f LEFT JOIN orders o ON o.id = f.order_id
        WHERE o.status IS DISTINCT FROM 'filled'), 0
UNION ALL
SELECT 'cuentas con ledger distinto del saldo', (SELECT count(*) FROM sums WHERE total <> balance), 0
UNION ALL
SELECT 'cuentas con algún balance_after negativo', (SELECT count(*) FROM sums WHERE lowest < 0), 0
UNION ALL
SELECT 'cuenta y símbolo con más de una posición abierta', (SELECT count(*) FROM open WHERE n > 1), 0
UNION ALL
SELECT 'posiciones distintas de la cantidad neta de sus fills',
       (SELECT count(*) FROM net FULL JOIN open USING (account_id, symbol)
        WHERE coalesce(open.quantity, 0) <> coalesce(net.quantity, 0)), 0;
