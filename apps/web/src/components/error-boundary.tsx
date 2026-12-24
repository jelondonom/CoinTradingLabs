import { Component, type ReactNode } from 'react';

type ErrorBoundaryProps = {
  /** Lo que se ve en lugar de lo que falló. `retry` vuelve a montarlo. */
  fallback: (retry: () => void) => ReactNode;
  /** Si alguno cambia después de una falla, se vuelve a intentar solo. */
  retryOn: readonly unknown[];
  children: ReactNode;
};

type ErrorBoundaryState = { failed: boolean };

/**
 * Contiene la falla de una parte de la página. Sin este límite, un error al dibujar o al montar
 * cualquier componente hace que React quite la página entera. Solo se puede hacer con una clase.
 */
export class ErrorBoundary extends Component<ErrorBoundaryProps, ErrorBoundaryState> {
  override state: ErrorBoundaryState = { failed: false };

  static getDerivedStateFromError(): ErrorBoundaryState {
    return { failed: true };
  }

  override componentDidUpdate(before: ErrorBoundaryProps): void {
    if (!this.state.failed) return;
    const changed = this.props.retryOn.some((value, i) => !Object.is(value, before.retryOn[i]));
    if (changed) this.retry();
  }

  private readonly retry = (): void => this.setState({ failed: false });

  override render(): ReactNode {
    return this.state.failed ? this.props.fallback(this.retry) : this.props.children;
  }
}
