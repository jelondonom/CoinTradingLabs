import { StrictMode, useEffect, useRef, useState, type ReactNode } from 'react';
import { createRoot } from 'react-dom/client';
import { ICONS, type IconName } from '../../assets/icons.js';
import '../../index.css';
import { ThemeToggle } from '../theme-toggle.js';
import { Button, IconButton } from './button.js';
import { Dialog } from './dialog.js';
import { Field } from './field.js';
import { Icon } from './icon.js';
import { Logo, LogoMark } from './logo.js';
import { Menu, MenuOption } from './menu.js';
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

/**
 * La papelera borra el dibujo elegido y la escoba, todos. Se apagan cuando no queda qué borrar; vuelven
 * al elegir una herramienta.
 */
function DrawingToolbar({ variant }: { variant: 'vertical' | 'horizontal' }) {
  const [tool, setTool] = useState<string>('Línea de tendencia');
  const [locked, setLocked] = useState(false);
  const [hasDrawings, setHasDrawings] = useState(true);
  const [isOneSelected, setIsOneSelected] = useState(true);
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
            setIsOneSelected(true);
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
            label: 'Borrar el dibujo elegido',
            disabled: !isOneSelected,
            onClick: () => setIsOneSelected(false),
          },
          {
            icon: 'broom',
            label: 'Borrar todos los dibujos',
            disabled: !hasDrawings,
            onClick: () => {
              setHasDrawings(false);
              setIsOneSelected(false);
            },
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

const INDICATORS = [
  { name: 'SMA', description: 'Media móvil simple' },
  { name: 'EMA', description: 'Media móvil exponencial' },
  { name: 'Bollinger', description: 'Bandas de volatilidad' },
  { name: 'RSI', description: 'Índice de fuerza relativa' },
  { name: 'MACD', description: 'Convergencia de medias' },
  { name: 'ADX', description: 'Fuerza de la tendencia' },
  { name: 'Squeeze Momentum', description: 'Compresión e impulso' },
  { name: 'Volumen', description: 'Cuánto se movió en cada vela' },
] as const;

/** Con buscador. Quedan hasta tres puestos: las demás opciones se apagan y dicen por qué. */
function IndicatorsMenu() {
  const [open, setOpen] = useState(false);
  const [query, setQuery] = useState('');
  const [placed, setPlaced] = useState<readonly string[]>(['SMA', 'RSI']);
  const button = useRef<HTMLButtonElement>(null);
  const found = INDICATORS.filter(({ name, description }) =>
    `${name} ${description}`.toLowerCase().includes(query.trim().toLowerCase()),
  );
  const close = () => {
    setOpen(false);
    setQuery('');
  };
  return (
    <>
      <Button ref={button} variant="plain" aria-expanded={open} onClick={() => setOpen(true)}>
        <Icon name="indicators" />
        Indicadores
      </Button>
      {open && (
        <Menu
          label="Indicadores"
          anchor={button}
          onClose={close}
          search={
            <Field
              label="Buscar indicador"
              hideLabel
              type="search"
              icon="search"
              placeholder="Buscar indicador"
              value={query}
              onChange={(event) => setQuery(event.target.value)}
            />
          }
        >
          {found.map(({ name, description }) => {
            const isPlaced = placed.includes(name);
            const isFull = !isPlaced && placed.length >= 3;
            return (
              <MenuOption
                key={name}
                description={description}
                detail={isPlaced ? 'En la gráfica' : isFull ? 'Máximo 3' : undefined}
                aria-pressed={isPlaced}
                disabled={isFull}
                onClick={() =>
                  setPlaced(isPlaced ? placed.filter((other) => other !== name) : [...placed, name])
                }
              >
                {name}
              </MenuOption>
            );
          })}
          {found.length === 0 && (
            <Notice variant="empty">Ningún indicador se llama “{query}”.</Notice>
          )}
        </Menu>
      )}
    </>
  );
}

/** Uno de varios: al elegir se cierra. */
function ChartTypeMenu() {
  const [open, setOpen] = useState(false);
  const [type, setType] = useState('Velas');
  const button = useRef<HTMLButtonElement>(null);
  const close = () => setOpen(false);
  return (
    <>
      <Button ref={button} variant="plain" aria-expanded={open} onClick={() => setOpen(true)}>
        {type}
        <Icon name="chevron-down" />
      </Button>
      {open && (
        <Menu label="Tipo de gráfica" anchor={button} onClose={close}>
          {['Velas', 'Línea', 'Área'].map((option) => (
            <MenuOption
              key={option}
              aria-pressed={option === type}
              onClick={() => {
                setType(option);
                close();
              }}
            >
              {option}
            </MenuOption>
          ))}
        </Menu>
      )}
    </>
  );
}

/** Un campo que se revisa al aplicar. Enter en el campo también aplica. */
function SettingsDialog() {
  const [open, setOpen] = useState(false);
  const [saved, setSaved] = useState('20');
  const [error, setError] = useState<string>();
  const period = useRef<HTMLInputElement>(null);
  const close = () => {
    setOpen(false);
    setError(undefined);
  };
  return (
    <>
      <IconButton
        icon="settings"
        label={`Ajustes de SMA ${saved}`}
        size="row"
        aria-expanded={open}
        onClick={() => setOpen(true)}
      />
      {open && (
        <Dialog
          title={`Ajustes de SMA ${saved}`}
          initialFocus={period}
          onClose={close}
          actions={
            <>
              <Button onClick={close}>Cancelar</Button>
              <Button variant="brand" type="submit" form="muestra-ajustes">
                Aplicar
              </Button>
            </>
          }
        >
          <form
            id="muestra-ajustes"
            noValidate
            onSubmit={(event) => {
              event.preventDefault();
              const value = Number(period.current?.value);
              if (!Number.isInteger(value) || value < 2 || value > 200) {
                setError('Escribe un número entero de 2 a 200.');
                period.current?.focus();
                return;
              }
              setSaved(String(value));
              close();
            }}
          >
            <Field
              ref={period}
              label="Cantidad de velas"
              inputMode="numeric"
              defaultValue={saved}
              help="De 2 a 200."
              error={error}
            />
          </form>
        </Dialog>
      )}
    </>
  );
}

/** La primera vez carga dos segundos y falla; la segunda sale bien. */
function ConfirmExample() {
  const [step, setStep] = useState<'closed' | 'open' | 'sending' | 'failed'>('closed');
  const confirm = useRef<HTMLButtonElement>(null);
  const close = () => setStep('closed');
  useEffect(() => {
    if (step !== 'sending') return;
    const timer = setTimeout(() => setStep('failed'), 2000);
    return () => clearTimeout(timer);
  }, [step]);
  return (
    <>
      <Button onClick={() => setStep('open')}>Borrar todos los dibujos</Button>
      {step !== 'closed' && (
        <Dialog
          title="¿Borrar todos los dibujos de BTCUSD?"
          aria-describedby="muestra-aviso"
          initialFocus={confirm}
          onClose={close}
          error={
            step === 'failed' && 'No se pudieron borrar. Revisa tu conexión e intenta otra vez.'
          }
          actions={
            <>
              <Button onClick={close}>Cancelar</Button>
              <Button
                ref={confirm}
                variant="brand"
                loading={step === 'sending'}
                loadingText="Borrando"
                onClick={() => (step === 'failed' ? close() : setStep('sending'))}
              >
                {step === 'failed' ? 'Reintentar' : 'Borrar'}
              </Button>
            </>
          }
        >
          <p id="muestra-aviso">Hay 3 dibujos en esta gráfica. No se pueden recuperar.</p>
        </Dialog>
      )}
    </>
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
            <IconButton icon="trash" label="Borrar el dibujo elegido" disabled />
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
        <div className="muestra-orilla">
          <DrawingToolbar variant="horizontal" />
        </div>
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

      <Section title="Menús">
        <div className="muestra-fila">
          <Case name="Con buscador y opciones apagadas">
            <IndicatorsMenu />
          </Case>
          <Case name="Se cierra al elegir">
            <ChartTypeMenu />
          </Case>
        </div>
      </Section>

      <Section title="Diálogos">
        <div className="muestra-fila">
          <Case name="Con un campo">
            <SettingsDialog />
          </Case>
          <Case name="Carga, falla y sale bien">
            <ConfirmExample />
          </Case>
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
