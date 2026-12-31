/**
 * Una red que se muere sin avisar: al pasar de Wi-Fi a datos, con un Wi-Fi sin internet o al volver de la
 * pantalla bloqueada. La conexión sigue "abierta" y no llega nada. Cerrarla tampoco avisa pronto: el
 * navegador espera una respuesta que no va a llegar (DEF-015 de `docs/qa/defectos.md`).
 *
 * La red se simula con `routeWebSocket`, y el minuto de espera, con el reloj de Playwright.
 */
import { expect, test, type Page, type WebSocketRoute } from '@playwright/test';
import { SYMBOL, buyAmount, codeOf, enterAsGuest, login, showPanel } from './helpers.js';

/** La web da por muerta una conexión con 45 s sin mensajes, y lo revisa cada 20 s. */
const A_MINUTE_MS = 65_000;

type Channel = 'market' | 'account';

/** Pone la red en manos de la prueba. Hay que llamarla antes de abrir la página. */
async function controlNetwork(page: Page) {
  const opened: Record<Channel, number> = { market: 0, account: 0 };
  const alive = new Set<{
    route: WebSocketRoute;
    channel: Channel;
    mute: boolean;
    talking: boolean;
  }>();
  let answers = true;

  await page.routeWebSocket(/\/ws\/(market|account)$/, async (route) => {
    const channel: Channel = route.url().endsWith('/market') ? 'market' : 'account';
    opened[channel] += 1;
    // Se acepta y nadie contesta: la conexión nunca termina de abrir.
    if (!answers) return new Promise<void>(() => {});

    const link = { route, channel, mute: false, talking: false };
    alive.add(link);
    const server = route.connectToServer();
    route.onMessage((message) => {
      if (!link.mute) server.send(message);
    });
    server.onMessage((message) => {
      if (link.mute) return;
      route.send(message);
      link.talking = true;
    });
    // Muda, tampoco se entera de que la cierran: la web no recibe la respuesta que espera.
    route.onClose(() => {
      alive.delete(link);
      if (!link.mute) void server.close();
    });
  });

  return {
    opened,
    /** Si hay una conexión abierta de ese canal que ya trajo un mensaje. */
    isTalking: (channel: Channel) =>
      [...alive].some((link) => link.channel === channel && link.talking),
    /** Las conexiones de ahora quedan mudas, sin cerrarse. Las nuevas funcionan. */
    mute() {
      for (const link of alive) link.mute = true;
      alive.clear();
    },
    /** Corta de verdad las de ahora. Las nuevas se aceptan y no contestan. */
    async stopAnswering() {
      answers = false;
      await Promise.all([...alive].map(({ route }) => route.close()));
      alive.clear();
    },
    answerAgain() {
      answers = true;
    },
  };
}

test('DEF-015: una conexión que se muere sin avisar se cambia por otra en un minuto', async ({
  page,
}, testInfo) => {
  const network = await controlNetwork(page);
  await page.clock.install();
  await login(page, codeOf(testInfo, 'network'));
  const status = page.getByTestId('connection-status');
  await expect(status).toHaveAttribute('data-state', 'live');
  await expect(page.getByTestId('ticket-status')).toHaveAttribute('data-state', 'ready');

  // El ticket no espera a la conexión de cuenta: sin esto, podría abrir después de quedar mudas.
  await expect.poll(() => network.isTalking('account')).toBe(true);
  network.mute();
  // La orden va por HTTP y se ejecuta. Lo que no llega es el aviso con la posición y el saldo.
  await expect(await buyAmount(page, testInfo, '1000')).toHaveAttribute('data-state', 'success');
  await showPanel(page, testInfo, 'positions');
  const before = { ...network.opened };

  test.fail(true, 'DEF-015: la web espera a que el navegador avise del cierre');
  await page.clock.fastForward(A_MINUTE_MS);
  await expect(page.getByTestId(`position-row-${SYMBOL}`)).toBeVisible({ timeout: 5_000 });
  await expect(status).toHaveAttribute('data-state', 'live');
  expect(network.opened.market).toBeGreaterThan(before.market);
  expect(network.opened.account).toBeGreaterThan(before.account);
});

test('DEF-015: si la conexión nueva no contesta, la web prueba con otra en un minuto', async ({
  page,
}) => {
  const network = await controlNetwork(page);
  await page.clock.install();
  await enterAsGuest(page);
  const status = page.getByTestId('connection-status');
  await expect(status).toHaveAttribute('data-state', 'live');

  const before = network.opened.market;
  await network.stopAnswering();
  await expect(status).toHaveAttribute('data-state', 'reconnecting');
  await expect.poll(() => network.opened.market).toBe(before + 1);
  network.answerAgain();

  test.fail(true, 'DEF-015: la web no le pone límite a una conexión que no abre');
  await page.clock.fastForward(A_MINUTE_MS);
  await expect(status).toHaveAttribute('data-state', 'live', { timeout: 5_000 });
});
