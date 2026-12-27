import type { ReactNode } from 'react';
import { Modal, type ModalProps } from './modal.js';
import { Notice } from './notice.js';

type DialogProps = ModalProps & {
  /** Al pie: “Cancelar” y el botón que hace lo que dice el título. */
  actions?: ReactNode;
  /** Qué falló y cómo se arregla. Va encima de los botones, siempre a la vista. */
  error?: ReactNode;
};

/**
 * Ventana que pide algo antes de seguir. En celular es una hoja que sube desde abajo. Está abierta
 * mientras está en la página: `{open && <Dialog title="…" onClose={close}>…</Dialog>}`.
 */
export function Dialog({ actions, error, children, ...props }: DialogProps) {
  return (
    <Modal {...props} variant="dialog">
      <div className="min-h-11 overflow-y-auto p-3 scrollbar-thin">{children}</div>
      {error && (
        <Notice variant="error" className="flex-none">
          {error}
        </Notice>
      )}
      {actions && (
        // Del mismo ancho. Con letra grande, si no caben, quedan uno debajo del otro.
        <footer className="flex flex-none flex-wrap gap-2 border-t border-line p-3 *:grow *:basis-34">
          {actions}
        </footer>
      )}
    </Modal>
  );
}
