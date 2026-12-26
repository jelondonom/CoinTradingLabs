import { StrictMode, useEffect, useState, type ReactNode } from 'react';
import { createRoot } from 'react-dom/client';
import { ICONS, type IconName } from '../../assets/icons.js';
import '../../index.css';
import { ThemeToggle } from '../theme-toggle.js';
import { Button, IconButton } from './button.js';
import { Field } from './field.js';
import { Icon } from './icon.js';
import { Logo, LogoMark } from './logo.js';

/*
 * Página de muestra: cada pieza de `components/ui/` con sus estados, en los dos temas. Con
 * `pnpm --filter @coin/web dev` se abre en http://localhost:5173/src/components/ui/muestra.html. No
 * entra en el build: por eso sus textos no pasan por `t()`.
 */

function Section({ title, children }: { title: string; children: ReactNode }) {
  return (
    <section>
      <h2>{title}</h2>
      {children}
    </section>
  );
}

/** Una pieza con su nombre debajo. */
function Case({ name, children }: { name: string; children: ReactNode }) {
  return (
    <div className="muestra-caso">
      {children}
      <span>{name}</span>
    </div>
  );
}

const BUTTONS = [
  { name: 'Marca', variant: 'brand', text: 'Entrar', loadingText: 'Entrando' },
  { name: 'Normal', variant: 'normal', text: 'Cancelar', loadingText: 'Cancelando' },
  { name: 'Sin borde', variant: 'plain', text: 'Ver más', loadingText: 'Cargando' },
  {
    name: 'Comprar',
    variant: 'buy',
    text: 'Comprar',
    detail: '101.352,40',
    loadingText: 'Enviando',
  },
  {
    name: 'Vender',
    variant: 'sell',
    text: 'Vender',
    detail: '101.351,20',
    loadingText: 'Enviando',
  },
] as const;

/** Al pulsarlo carga dos segundos: conserva el ancho y el foco. */
function LoadingButton() {
  const [loading, setLoading] = useState(false);
  useEffect(() => {
    if (!loading) return;
    const timer = setTimeout(() => setLoading(false), 2000);
    return () => clearTimeout(timer);
  }, [loading]);
  return (
    <Button loading={loading} loadingText="Enviando" onClick={() => setLoading(true)}>
      Probar
    </Button>
  );
}

/** El nombre no cambia: que ya es favorito lo dicen el relleno y `aria-pressed`. */
function FavoriteButton() {
  const [isFavorite, setIsFavorite] = useState(true);
  return (
    <IconButton
      icon={isFavorite ? 'star-filled' : 'star'}
      label="Favorito: BTCUSD"
      size="row"
      aria-pressed={isFavorite}
      onClick={() => setIsFavorite(!isFavorite)}
    />
  );
}

function AmountField() {
  const [amount, setAmount] = useState('1.000');
  return (
    <Field
      label="Con unidad y opciones"
      inputMode="decimal"
      unit="USD"
      value={amount}
      onChange={(event) => setAmount(event.target.value)}
    >
      {['100', '1.000', '5.000'].map((option) => (
        <Button
          key={option}
          variant="option"
          aria-pressed={option === amount}
          onClick={() => setAmount(option)}
        >
          {option}
        </Button>
      ))}
    </Field>
  );
}

function Showcase() {
  return (
    <main className="muestra">
      <header className="muestra-tope">
        <h1>Muestra de componentes</h1>
        <ThemeToggle />
      </header>

      <Section title="Logo">
        <div className="muestra-fila">
          <Case name="20 px, el mínimo">
            <Logo className="h-5" />
          </Case>
          <Case name="30 px, celular">
            <Logo className="h-7.5" />
          </Case>
          <Case name="34 px, escritorio">
            <Logo full className="h-8.5" />
          </Case>
        </div>
      </Section>

      <Section title="Símbolo">
        <div className="muestra-fila">
          <Case name="16 px, el mínimo">
            <LogoMark className="h-4" />
          </Case>
          <Case name="24 px">
            <LogoMark className="h-6" />
          </Case>
          <Case name="48 px">
            <LogoMark className="h-12" />
          </Case>
        </div>
      </Section>

      <Section title="Botones">
        <div className="muestra-columnas">
          {BUTTONS.map(({ name, text, loadingText, ...button }) => (
            <div key={name} className="muestra-fila">
              <Case name={name}>
                <Button {...button}>{text}</Button>
              </Case>
              <Case name="Deshabilitado">
                <Button {...button} disabled>
                  {text}
                </Button>
              </Case>
              <Case name="Cargando">
                <Button {...button} loading loadingText={loadingText}>
                  {text}
                </Button>
              </Case>
            </div>
          ))}
          <div className="muestra-fila">
            <Case name="Opción">
              <Button variant="option">100</Button>
            </Case>
            <Case name="Elegida">
              <Button variant="option" aria-pressed>
                1.000
              </Button>
            </Case>
            <Case name="Deshabilitada">
              <Button variant="option" disabled>
                5.000
              </Button>
            </Case>
            <Case name="Carga al pulsarlo">
              <LoadingButton />
            </Case>
          </div>
        </div>
      </Section>

      <Section title="Botones de ícono">
        <div className="muestra-fila">
          <Case name="En una barra">
            <IconButton icon="settings" label="Ajustes" />
          </Case>
          <Case name="En una fila">
            <IconButton icon="eye" label="Ocultar SMA 20" size="row" />
          </Case>
          <Case name="Favorito">
            <FavoriteButton />
          </Case>
          <Case name="Deshabilitado">
            <IconButton icon="trash" label="Borrar los dibujos" disabled />
          </Case>
          <Case name="Nombre a la derecha">
            <IconButton icon="trend" label="Línea de tendencia" tooltipSide="right" />
          </Case>
          <Case name="Nombre a la izquierda">
            <IconButton icon="watchlist" label="Seguimiento" tooltipSide="left" />
          </Case>
        </div>
      </Section>

      <Section title="Campos">
        <div className="muestra-columnas">
          <Field label="Normal" placeholder="Un ejemplo" help="Una frase de ayuda." />
          <AmountField />
          <Field
            label="Con error"
            inputMode="decimal"
            unit="USD"
            defaultValue="500.000"
            error="Tu saldo no alcanza para este monto."
          />
          <Field label="Deshabilitado" defaultValue="Mercado cerrado" disabled />
          <Field
            label="Buscar símbolo"
            hideLabel
            type="search"
            icon="search"
            placeholder="Buscar símbolo"
          />
        </div>
      </Section>

      <Section title="Íconos">
        <div className="muestra-rejilla">
          {(Object.keys(ICONS) as IconName[]).map((name) => (
            <Case key={name} name={name}>
              <Icon name={name} size={22} />
            </Case>
          ))}
        </div>
      </Section>

      <Section title="Tamaños de un ícono">
        <div className="muestra-fila">
          {([14, 16, 18, 20, 22] as const).map((size) => (
            <Case key={size} name={`${size} px`}>
              <Icon name="settings" size={size} />
            </Case>
          ))}
        </div>
      </Section>
    </main>
  );
}

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <Showcase />
  </StrictMode>,
);
