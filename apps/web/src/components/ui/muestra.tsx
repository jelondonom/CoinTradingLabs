import { StrictMode, type ReactNode } from 'react';
import { createRoot } from 'react-dom/client';
import { ICONS, type IconName } from '../../assets/icons.js';
import '../../index.css';
import { ThemeToggle } from '../theme-toggle.js';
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
