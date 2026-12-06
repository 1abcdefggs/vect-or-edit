import { t } from '../../core/i18n';

export interface DataCopyFailures {
  attempts: number;
  lastError: string | null;
  limit: number;
}

/** Notice after the copy to the chosen folder failed the allowed number of times; hidden otherwise (read-only) */
export function showDataCopyNotice(el: HTMLElement | null, failures: DataCopyFailures | null | undefined): void {
  if (!el) return;
  const failed = Boolean(failures) && failures!.attempts >= failures!.limit;
  el.hidden = !failed;
  el.textContent = failed ? t('setup_data_root_copy_failed', { attempts: String(failures!.attempts), error: failures!.lastError ?? '-' }) : '';
}
