import { StrictMode, useEffect, useState, type ReactNode } from 'react';
import { createRoot } from 'react-dom/client';
import { ICONS, type IconName } from '../../assets/icons.js';
import '../../index.css';
import { ThemeToggle } from '../theme-toggle.js';
import { Button, IconButton } from './button.js';
import { Field } from './field.js';
import { Icon } from './icon.js';
import { Logo, LogoMark } from './logo.js';
import { Notice } from './notice.js';
import { Panel } from './panel.js';
import { Tab, Tabs } from './tabs.js';
import { Toolbar } from './toolbar.js';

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

/** Las pestañas funcionan: al pulsar una, queda elegida. */
function TabsExample({
  label,
  options,
  disabled,
}: {
  label: string;
  options: readonly string[];
  disabled?: string;
}) {
  const [selected, setSelected] = useState(options[0]);
  return (
    <Tabs label={label}>
      {options.map((option) => (
        <Tab
          key={option}
          aria-pressed={option === selected}
          disabled={option === disabled}
          onClick={() => setSelected(option)}
        >
          {option}
        </Tab>
      ))}
    </Tabs>
  );
}

const TOOLS = [
  { icon: 'cursor', label: 'Cursor' },
  { icon: 'trend', label: 'Línea de tendencia' },
  { icon: 'horizontal', label: 'Línea horizontal' },
  { icon: 'rectangle', label: 'Rectángulo' },
  { icon: 'fibonacci', label: 'Retroceso de Fibonacci' },
] as const;

/** La papelera borra los dibujos y se apaga; vuelve al elegir una herramienta. */
function DrawingToolbar({ variant }: { variant: 'vertical' | 'horizontal' }) {
  const [tool, setTool] = useState<string>('Línea de tendencia');
  const [locked, setLocked] = useState(false);
  const [hasDrawings, setHasDrawings] = useState(true);
  return (
    <Toolbar
      variant={variant}
      label="Herramientas de dibujo"
      groups={[
        TOOLS.map(({ icon, label }) => ({
          icon,
          label,
          'aria-pressed': label === tool,
          onClick: () => {
            setTool(label);
            setHasDrawings(true);
          },
        })),
        [
          {
            icon: 'lock',
            label: 'Bloquear los dibujos',
            'aria-pressed': locked,
            onClick: () => setLocked(!locked),
          },
          {
            icon: 'trash',
            label: 'Borrar los dibujos',
            disabled: !hasDrawings,
            onClick: () => setHasDrawings(false),
          },
        ],
      ]}
    />
  );
}

const SIDE_PANELS = [
  { icon: 'watchlist', label: 'Seguimiento' },
  { icon: 'objects', label: 'Objetos' },
  { icon: 'ranking', label: 'Ranking' },
] as const;

/** El último botón oculta y muestra el panel. */
function Rail() {
  const [shown, setShown] = useState<string | null>('Seguimiento');
  return (
    <Toolbar
      variant="rail"
      label="Panel lateral"
      groups={[
        SIDE_PANELS.map(({ icon, label }) => ({
          icon,
          label,
          'aria-pressed': label === shown,
          onClick: () => setShown(label),
        })),
        [
          {
            icon: shown ? 'panel-hide' : 'panel-show',
            label: shown ? 'Ocultar el panel' : 'Mostrar el panel',
            'aria-expanded': shown !== null,
            onClick: () => setShown(shown ? null : 'Seguimiento'),
          },
        ],
      ]}
    />
  );
}

const CUTOFF_TABS = <TabsExample label="Corte" options={['En vivo', 'Día 2', 'Final']} />;

const RANKS = (
  <ol>
    {[18.42, 15.07, 12.9, 11.35, 9.8, 8.21].map((value, index) => (
      <li key={value} className="muestra-puesto">
        <span>{index + 1}</span>
        <span>Participante {204 + index * 7}</span>
        <span>▲ +{value.toLocaleString('es-CO', { minimumFractionDigits: 2 })} %</span>
      </li>
    ))}
  </ol>
);

/** “Reintentar” carga dos segundos y vuelve a fallar. */
function LoadError() {
  const [retrying, setRetrying] = useState(false);
  useEffect(() => {
    if (!retrying) return;
    const timer = setTimeout(() => setRetrying(false), 2000);
    return () => clearTimeout(timer);
  }, [retrying]);
  return (
    <Notice
      variant="error"
      action={
        <Button loading={retrying} loadingText="Cargando" onClick={() => setRetrying(true)}>
          Reintentar
        </Button>
      }
    >
      No se pudo cargar el ranking. Revisa tu conexión.
    </Notice>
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
            <IconButton icon="eye" label="Ver SMA 20" size="row" aria-pressed />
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

      <Section title="Pestañas">
        <div className="muestra-columnas">
          <TabsExample label="Temporalidad" options={['1m', '5m', '15m', '1h', '4h', '1d']} />
          <TabsExample label="Panel" options={['Operar', 'Posiciones 4', 'Historial']} />
          <TabsExample
            label="Con una deshabilitada"
            options={['Líneas', 'Velas', 'Barras']}
            disabled="Barras"
          />
        </div>
      </Section>

      <Section title="Barras de herramientas">
        <div className="muestra-barras">
          <DrawingToolbar variant="vertical" />
          <Rail />
        </div>
        <DrawingToolbar variant="horizontal" />
      </Section>

      <Section title="Paneles">
        <div className="muestra-paneles">
          <Panel
            title="Ranking"
            screen
            focusable
            actions={<p className="muestra-dato">Actualizado 14:32</p>}
            tabs={CUTOFF_TABS}
            footer={
              <p className="muestra-puesto">
                <span>128</span>
                <strong>Tú</strong>
                <span>▲ +0,49 %</span>
              </p>
            }
          >
            {RANKS}
          </Panel>
          <Panel title="Cargando" tabs={CUTOFF_TABS}>
            <Notice variant="loading">Cargando el ranking</Notice>
          </Panel>
          <Panel title="Falló la carga" tabs={CUTOFF_TABS}>
            <LoadError />
          </Panel>
          <Panel title="Falló, con los datos de antes" tabs={CUTOFF_TABS}>
            <LoadError />
            {RANKS}
          </Panel>
          <Panel title="Vacío" actions={<IconButton icon="close" label="Cerrar" />}>
            <Notice variant="empty" action={<Button>Agregar</Button>}>
              Aún no hay indicadores en esta gráfica.
            </Notice>
          </Panel>
          <Panel
            title="Posiciones e historial"
            hideTitle
            tabs={
              <>
                <TabsExample label="Panel" options={['Posiciones 4', 'Historial']} />
                <p className="muestra-dato">Sin título a la vista</p>
              </>
            }
          >
            <Notice variant="empty">Aún no tienes posiciones abiertas.</Notice>
          </Panel>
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
