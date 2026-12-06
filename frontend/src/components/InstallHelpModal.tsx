import { Smartphone, Apple, Monitor, X, ExternalLink } from 'lucide-react';
import { useTranslation } from '../i18n/index.ts';

interface InstallHelpModalProps {
  isOpen: boolean;
  onClose: () => void;
  isAndroid: boolean;
  isIOS: boolean;
}

export function InstallHelpModal({
  isOpen,
  onClose,
  isAndroid,
  isIOS,
}: InstallHelpModalProps) {
  const { t } = useTranslation();

  if (!isOpen) return null;

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-labelledby="install-modal-title"
      className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/60 backdrop-blur-xs"
      onClick={onClose}
    >
      <div
        className="w-full max-w-md bg-[var(--jira-surface)] border border-[var(--jira-border)] rounded-xl shadow-2xl p-5 text-[var(--jira-text-primary)]"
        onClick={(e) => e.stopPropagation()}
      >
        {/* Header */}
        <div className="flex items-center justify-between pb-3 border-b border-[var(--jira-border)]">
          <div className="flex items-center gap-2.5">
            <div className="p-2 rounded-lg bg-[var(--jira-primary)]/20 text-[var(--jira-primary)]">
              <Smartphone className="w-5 h-5" />
            </div>
            <h2 id="install-modal-title" className="text-base font-bold">
              {t('pwa.installTitle')}
            </h2>
          </div>
          <button
            onClick={onClose}
            className="p-1.5 rounded-lg text-[var(--jira-text-secondary)] hover:text-[var(--jira-text-primary)] hover:bg-[var(--jira-canvas)] min-w-[36px] min-h-[36px] flex items-center justify-center cursor-pointer"
            aria-label={t('common.close')}
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        {/* Content based on device */}
        <div className="py-4 space-y-4 text-sm text-[var(--jira-text-secondary)]">
          {isAndroid ? (
            <div className="space-y-3">
              <div className="flex items-center gap-2 text-[var(--jira-primary)] font-semibold text-xs uppercase tracking-wider">
                <Smartphone className="w-4 h-4" />
                <span>{t('pwa.androidHeader')}</span>
              </div>
              <ol className="list-decimal list-inside space-y-2 text-xs sm:text-sm text-[var(--jira-text-primary)]">
                <li>
                  {t('pwa.androidStep1Prefix')} <strong className="text-[var(--jira-primary)]">⋮</strong> {t('pwa.androidStep1Suffix')}
                </li>
                <li>
                  {t('pwa.androidStep2Prefix')} <strong className="text-[var(--jira-primary)]">{t('pwa.androidStep2Item1')}</strong> {t('pwa.androidStep2Or')} <strong className="text-[var(--jira-primary)]">{t('pwa.androidStep2Item2')}</strong>.
                </li>
                <li>
                  {t('pwa.androidStep3Prefix')} <strong className="text-[var(--jira-primary)]">{t('pwa.androidStep3Action')}</strong> {t('pwa.androidStep3Suffix')}
                </li>
              </ol>
            </div>
          ) : isIOS ? (
            <div className="space-y-3">
              <div className="flex items-center gap-2 text-[var(--jira-primary)] font-semibold text-xs uppercase tracking-wider">
                <Apple className="w-4 h-4" />
                <span>{t('pwa.iosHeader')}</span>
              </div>
              <ol className="list-decimal list-inside space-y-2 text-xs sm:text-sm text-[var(--jira-text-primary)]">
                <li>
                  {t('pwa.iosStep1Prefix')} <strong className="text-[var(--jira-primary)]">{t('pwa.iosStep1Action')}</strong> {t('pwa.iosStep1Suffix')}
                </li>
                <li>
                  {t('pwa.iosStep2Prefix')} <strong className="text-[var(--jira-primary)]">{t('pwa.iosStep2Action')}</strong>.
                </li>
                <li>
                  {t('pwa.iosStep3Prefix')} <strong className="text-[var(--jira-primary)]">{t('pwa.iosStep3Action')}</strong> {t('pwa.iosStep3Suffix')}
                </li>
              </ol>
            </div>
          ) : (
            <div className="space-y-3">
              <div className="flex items-center gap-2 text-[var(--jira-primary)] font-semibold text-xs uppercase tracking-wider">
                <Monitor className="w-4 h-4" />
                <span>{t('pwa.desktopHeader')}</span>
              </div>
              <ol className="list-decimal list-inside space-y-2 text-xs sm:text-sm text-[var(--jira-text-primary)]">
                <li>
                  {t('pwa.desktopStep1Prefix')} <strong className="text-[var(--jira-primary)]">{t('pwa.desktopStep1Action')}</strong> {t('pwa.desktopStep1Suffix')}
                </li>
                <li>
                  {t('pwa.desktopStep2Prefix')} <strong className="text-[var(--jira-primary)]">{t('pwa.desktopStep2Action')}</strong>.
                </li>
              </ol>
            </div>
          )}

          <div className="pt-2 text-2xs text-[var(--jira-text-muted)] flex items-center gap-1.5 border-t border-[var(--jira-border)]">
            <ExternalLink className="w-3.5 h-3.5 shrink-0" />
            <span>
              {t('pwa.standaloneNote')}
            </span>
          </div>
        </div>

        {/* Footer */}
        <div className="pt-2 flex justify-end">
          <button
            onClick={onClose}
            className="px-4 py-2 rounded-lg bg-[var(--jira-primary)] hover:bg-[var(--jira-primary-hover)] text-white text-xs font-semibold cursor-pointer min-h-[40px]"
          >
            {t('common.gotIt')}
          </button>
        </div>
      </div>
    </div>
  );
}
