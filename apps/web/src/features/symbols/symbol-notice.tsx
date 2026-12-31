import { Icon } from '../../components/ui/icon.js';
import { t, type MessageKey } from '../../i18n/index.js';

/**
 * Por qué no hay precio al día (`STATE_NOTICE`). Ocupa el lugar de la variación, que con un precio viejo
 * sería engañosa.
 */
export function SymbolNotice({ notice }: { notice: MessageKey }) {
  return (
    <span className="inline-flex items-center gap-1 align-middle text-xs whitespace-nowrap text-warn-text">
      <Icon name="warning" size={14} />
      {t(notice)}
    </span>
  );
}
