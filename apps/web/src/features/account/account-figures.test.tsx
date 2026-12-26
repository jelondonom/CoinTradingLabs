import type { AccountView } from '@coin/shared';
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it } from 'vitest';
import { t } from '../../i18n/index.js';
import type { AccountConnection } from '../../stores/account-store.js';
import {
  ACCOUNT_TAB_FIGURES,
  AccountFiguresView,
  barFigures,
  type AccountFigure,
} from './account-figures.js';

const ACCOUNT: AccountView = {
  id: '6f9c1d2e-0000-4000-8000-000000000001',
  currency: 'USD',
  initialBalance: 100_000,
  balance: 98_620.41,
  equity: 100_004.48,
  leverage: 1,
  realizedPnl: 12.5,
  unrealizedPnl: -8.02,
  createdAt: 1,
  updatedAt: 2,
};

const ALL: AccountFigure[] = ['balance', 'equity', 'realizedPnl'];

function render(
  account: AccountView | null,
  connection: AccountConnection = 'open',
  figures: readonly AccountFigure[] = ALL,
) {
  return renderToStaticMarkup(
    <AccountFiguresView figures={figures} account={account} connection={connection} layout="bar" />,
  );
}

/** El elemento con ese `data-testid`, completo. */
function element(html: string, testId: string): string {
  const match = new RegExp(`<dd[^>]*data-testid="${testId}"[^>]*>.*?</dd>`).exec(html);
  if (!match) throw new Error(`No hay data-testid="${testId}"`);
  return match[0];
}

/** Así escribe React el texto en el HTML. */
const escaped = (text: string) => text.replace(/&/g, '&amp;');

describe('AccountFiguresView', () => {
  it('muestra las cifras del servidor con data-value sin redondear', () => {
    const html = render(ACCOUNT);
    expect(element(html, 'account-balance')).toContain('data-value="98620.41"');
    expect(element(html, 'account-balance')).toContain('98.620,41');
    expect(element(html, 'account-equity')).toContain('data-value="100004.48"');
    expect(element(html, 'account-realized-pnl')).toContain('data-value="12.5"');
    expect(html).toContain(t('account.balance'));
    expect(html).toContain(t('account.equity'));
    expect(html).toContain(escaped(t('account.realizedPnl')));
  });

  it('el P&L realizado lleva flecha y signo, no solo color', () => {
    expect(element(render(ACCOUNT), 'account-realized-pnl')).toMatch(/▲.*\+12,50/);
    const loss = element(render({ ...ACCOUNT, realizedPnl: -8.2 }), 'account-realized-pnl');
    expect(loss).toMatch(/▼.*−8,20/);
    const zero = element(render({ ...ACCOUNT, realizedPnl: 0 }), 'account-realized-pnl');
    expect(zero).not.toMatch(/[▲▼+−]/);
  });

  it('sin datos todavía: una raya y sin data-value', () => {
    const html = render(null);
    expect(element(html, 'account-equity')).not.toContain('data-value');
    expect(element(html, 'account-equity')).toContain('—');
  });

  it('dibuja solo las cifras pedidas, una vez cada una', () => {
    const html = render(ACCOUNT, 'open', ['equity']);
    expect(html.match(/data-testid="/g)).toHaveLength(1);
    expect(html).toContain('data-testid="account-equity"');
  });

  it('mientras el WS de cuenta reconecta, la etiqueta lleva ◌, sin atenuar, y lo dicen al lector', () => {
    const stale = render(ACCOUNT, 'reconnecting');
    expect(stale.match(/◌/g)).toHaveLength(ALL.length);
    expect(stale).not.toContain('opacity-');
    expect(element(stale, 'account-equity')).toContain(t('account.updating'));
    const live = render(ACCOUNT, 'open');
    expect(live).not.toContain('◌');
    expect(live).not.toContain(t('account.updating'));
  });

  it('en celular, la barra y "Cuenta" suman todas las cifras, cada una una sola vez', () => {
    expect(barFigures(true)).toEqual(ALL);
    const mobile = [...barFigures(false), ...ACCOUNT_TAB_FIGURES];
    expect(mobile).toEqual(expect.arrayContaining(ALL));
    expect(new Set(mobile).size).toBe(mobile.length);
  });
});
