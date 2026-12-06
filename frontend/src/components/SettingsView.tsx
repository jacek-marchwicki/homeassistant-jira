import { useEffect, useMemo, useState } from 'react';
import { ArrowLeft } from 'lucide-react';
import { useBoardStore } from '../store/boardStore.ts';
import { AssigneeAvatar } from './AssigneeAvatar.tsx';
import { AccountType, getAccountType, getAssigneesFromBoard } from '../utils/boardUtils.ts';
import { getApiUrl } from '../utils/paths.ts';
import { APP_VERSION } from '../utils/version.ts';
import { buildHref, shouldHandleNavigation } from '../utils/navigation.ts';
import { LanguagePreference, useTranslation } from '../i18n/index.ts';

/**
 * Dedicated full-screen Settings page. Lets the user configure per-device language,
 * mark each account as "Parent" (default) or "Child", inspect AI image status,
 * and view app/backend version info.
 */
export function SettingsView() {
  const {
    issues,
    availableUsers,
    currentUser,
    accountTypes,
    setAccountType,
    closeSettings,
    currentView,
    errorMessage,
    authStatus,
    logout,
    geminiConfigured,
    geminiStats,
  } = useBoardStore();
  const { t, preference, systemLocale, setPreference } = useTranslation();

  const [backendVersion, setBackendVersion] = useState<string | null>(null);

  const languageOptions: { value: LanguagePreference; label: string }[] = [
    { value: 'system', label: t('language.system') },
    { value: 'en', label: t('language.en') },
    { value: 'pl', label: t('language.pl') },
  ];

  const accountTypeOptions: { value: AccountType; label: string }[] = [
    { value: 'parent', label: t('settings.accountTypeParent') },
    { value: 'child', label: t('settings.accountTypeChild') },
  ];

  const systemLanguageLabel =
    systemLocale === 'pl' ? t('language.pl') : t('language.en');

  useEffect(() => {
    let isMounted = true;
    fetch(getApiUrl('/api/health'))
      .then((res) => (res.ok ? res.json() : null))
      .then((data) => {
        if (isMounted && data?.version) {
          setBackendVersion(data.version);
        }
      })
      .catch(() => {
        // Offline or unreachable: safely ignore; client version is always rendered
      });
    return () => {
      isMounted = false;
    };
  }, []);

  const people = useMemo(
    () => getAssigneesFromBoard(issues, availableUsers, currentUser),
    [issues, availableUsers, currentUser]
  );

  return (
    <div className="min-h-screen bg-[var(--jira-canvas)] text-[var(--jira-text-primary)]">
      <main className="p-4 sm:p-6 pt-[calc(1rem+env(safe-area-inset-top,0px))] sm:pt-6 pb-[calc(1.5rem+env(safe-area-inset-bottom,0px))] max-w-3xl w-full mx-auto" aria-label={t('settings.title')}>
      <div className="flex items-center gap-2">
        <a
          href={buildHref({ kind: 'view', view: currentView })}
          role="button"
          onClick={(e) => {
            if (shouldHandleNavigation(e)) {
              e.preventDefault();
              closeSettings();
            }
          }}
          className="min-h-[44px] min-w-[44px] inline-flex items-center justify-center rounded-lg text-[var(--jira-text-secondary)] hover:text-[var(--jira-text-primary)] hover:bg-[var(--jira-surface-hover)] cursor-pointer select-none no-underline"
          aria-label={t('common.backToBoard')}
          title={t('common.back')}
        >
          <ArrowLeft className="w-5 h-5" />
        </a>
        <h1 className="text-lg font-bold text-[var(--jira-text-primary)]">{t('settings.title')}</h1>
      </div>
      {errorMessage && (
        <div role="alert" className="mt-3 text-xs text-red-400">
          {errorMessage}
        </div>
      )}

      <section className="mt-4" aria-labelledby="settings-language-heading">
        <h2
          id="settings-language-heading"
          className="text-sm font-semibold text-[var(--jira-text-primary)]"
        >
          {t('settings.languageHeading')}
        </h2>
        <p className="text-xs text-[var(--jira-text-secondary)] mt-1">
          {t('settings.languageDescription')}
        </p>

        <div className="mt-3 p-3 rounded-xl border border-[var(--jira-border)] bg-[var(--jira-surface)] flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3">
          <div className="min-w-0">
            <p className="text-xs text-[var(--jira-text-secondary)]">
              {preference === 'system'
                ? t('settings.languageActiveSystem', { language: systemLanguageLabel })
                : preference === 'pl'
                  ? t('language.pl')
                  : t('language.en')}
            </p>
          </div>
          <div
            role="radiogroup"
            aria-label={t('settings.languageGroupAria')}
            data-testid="language-selector"
            className="flex w-full sm:w-auto shrink-0 rounded-lg border border-[var(--jira-border)] overflow-hidden"
          >
            {languageOptions.map((opt) => (
              <button
                key={opt.value}
                type="button"
                role="radio"
                data-testid={`language-option-${opt.value}`}
                aria-checked={preference === opt.value}
                onClick={() => setPreference(opt.value)}
                className={`flex-1 sm:flex-initial min-h-[44px] min-w-[44px] px-3 text-xs font-medium cursor-pointer transition-colors ${
                  preference === opt.value
                    ? 'bg-[var(--jira-primary)] text-white font-semibold'
                    : 'text-[var(--jira-text-secondary)] hover:text-[var(--jira-text-primary)]'
                }`}
              >
                {opt.label}
              </button>
            ))}
          </div>
        </div>
      </section>

      <section className="mt-6 pt-6 border-t border-[var(--jira-border)]" aria-labelledby="settings-accounts-heading">
        <h2
          id="settings-accounts-heading"
          className="text-sm font-semibold text-[var(--jira-text-primary)]"
        >
          {t('settings.accountsHeading')}
        </h2>
        <p className="text-xs text-[var(--jira-text-secondary)] mt-1">
          {t('settings.accountsDescription')}
        </p>

        <ul className="mt-3 divide-y divide-[var(--jira-border)] rounded-xl border border-[var(--jira-border)] bg-[var(--jira-surface)]">
          {people.map((person) => {
            const type = getAccountType(accountTypes, person.displayName);
            return (
              <li
                key={person.displayName}
                className="flex items-center justify-between gap-3 px-3 py-2"
              >
                <div className="flex items-center gap-2 min-w-0">
                  <AssigneeAvatar
                    assignee={{ displayName: person.displayName, avatarUrl: person.avatarUrl }}
                    sizeClassName="w-6 h-6 shrink-0"
                  />
                  <span className="truncate text-sm text-[var(--jira-text-primary)]">
                    {person.displayName}
                  </span>
                </div>
                <div
                  role="radiogroup"
                  aria-label={t('settings.accountTypeGroupAria', { name: person.displayName })}
                  className="flex shrink-0 rounded-lg border border-[var(--jira-border)] overflow-hidden"
                >
                  {accountTypeOptions.map((opt) => (
                    <button
                      key={opt.value}
                      type="button"
                      role="radio"
                      aria-checked={type === opt.value}
                      aria-label={`${person.displayName} ${opt.label}`}
                      onClick={() => setAccountType(person.displayName, opt.value)}
                      className={`min-h-[44px] min-w-[44px] px-3 text-xs font-medium cursor-pointer transition-colors ${
                        type === opt.value
                          ? 'bg-[var(--jira-primary)] text-white font-semibold'
                          : 'text-[var(--jira-text-secondary)] hover:text-[var(--jira-text-primary)]'
                      }`}
                    >
                      {opt.label}
                    </button>
                  ))}
                </div>
              </li>
            );
          })}
        </ul>
      </section>

      {authStatus?.authMode === 'gcp_oauth' && authStatus.user && (
        <section className="mt-6 pt-6 border-t border-[var(--jira-border)]" aria-labelledby="settings-account-heading">
          <h2 id="settings-account-heading" className="text-sm font-semibold text-[var(--jira-text-primary)]">
            {t('settings.signedInHeading')}
          </h2>
          <div className="mt-3 p-3 rounded-xl border border-[var(--jira-border)] bg-[var(--jira-surface)] flex items-center justify-between gap-3">
            <div className="flex items-center gap-3 min-w-0">
              {authStatus.user.picture ? (
                <img
                  src={authStatus.user.picture}
                  alt={authStatus.user.name || authStatus.user.email}
                  className="w-9 h-9 rounded-full object-cover shrink-0"
                />
              ) : (
                <div className="w-9 h-9 rounded-full bg-[var(--jira-primary)]/20 text-[var(--jira-primary)] flex items-center justify-center font-bold text-xs shrink-0">
                  {(authStatus.user.name || authStatus.user.email).charAt(0).toUpperCase()}
                </div>
              )}
              <div className="min-w-0 truncate">
                <p className="text-sm font-medium text-[var(--jira-text-primary)] truncate">
                  {authStatus.user.name || authStatus.user.email}
                </p>
                <p className="text-xs text-[var(--jira-text-secondary)] truncate">
                  {authStatus.user.email}
                </p>
              </div>
            </div>
            <button
              type="button"
              onClick={() => logout()}
              className="min-h-[36px] px-3 py-1.5 rounded-lg border border-red-500/30 text-red-400 hover:bg-red-500/10 text-xs font-semibold cursor-pointer shrink-0 transition-colors"
            >
              {t('settings.signOut')}
            </button>
          </div>
        </section>
      )}

      <section className="mt-6 pt-6 border-t border-[var(--jira-border)]" aria-labelledby="settings-gemini-heading">
        <h2 id="settings-gemini-heading" className="text-sm font-semibold text-[var(--jira-text-primary)]">
          {t('settings.geminiHeading')}
        </h2>
        <p className="text-xs text-[var(--jira-text-secondary)] mt-1">
          {t('settings.geminiDescription')}
        </p>
        <div className="mt-3 p-3 rounded-xl border border-[var(--jira-border)] bg-[var(--jira-surface)] space-y-2">
          <div className="flex items-center justify-between text-xs">
            <span className="text-[var(--jira-text-secondary)]">{t('settings.geminiStatus')}</span>
            <span
              data-testid="gemini-status"
              className={`font-semibold ${
                geminiConfigured || geminiStats?.enabled
                  ? 'text-emerald-400'
                  : 'text-[var(--jira-text-secondary)]'
              }`}
            >
              {geminiConfigured || geminiStats?.enabled
                ? t('settings.geminiEnabled')
                : t('settings.geminiNotConfigured')}
            </span>
          </div>
          {geminiStats && (
            <div className="flex items-center justify-between text-xs">
              <span className="text-[var(--jira-text-secondary)]">{t('settings.geminiDailyUsage')}</span>
              <span data-testid="gemini-daily-usage" className="font-medium text-[var(--jira-text-primary)]">
                {t('settings.geminiDailyUsageValue', {
                  count: geminiStats.daily_count,
                  limit: geminiStats.daily_limit,
                })}
              </span>
            </div>
          )}
          {geminiStats?.model && (
            <div className="flex items-center justify-between text-xs">
              <span className="text-[var(--jira-text-secondary)]">{t('settings.geminiModel')}</span>
              <span data-testid="gemini-model" className="font-mono text-2xs text-[var(--jira-text-secondary)]">
                {geminiStats.model}
              </span>
            </div>
          )}
        </div>
      </section>

      <section className="mt-6 pt-6 border-t border-[var(--jira-border)]" aria-labelledby="settings-about-heading">
        <h2 id="settings-about-heading" className="text-sm font-semibold text-[var(--jira-text-primary)]">
          {t('settings.aboutHeading')}
        </h2>
        <div className="mt-3 p-3 rounded-xl border border-[var(--jira-border)] bg-[var(--jira-surface)] flex items-center justify-between gap-3">
          <div>
            <p className="text-sm font-medium text-[var(--jira-text-primary)]">{t('app.title')}</p>
            <p className="text-xs text-[var(--jira-text-secondary)]">{t('app.subtitle')}</p>
          </div>
          <div className="text-right">
            <span
              data-testid="app-version"
              className="inline-flex items-center px-2.5 py-1 rounded-md text-xs font-mono font-medium bg-[var(--jira-canvas)] text-[var(--jira-text-primary)] border border-[var(--jira-border)]"
            >
              v{APP_VERSION}
            </span>
            {backendVersion && backendVersion !== APP_VERSION && (
              <p
                data-testid="backend-version"
                className="text-2xs text-[var(--jira-text-muted)] mt-1 font-mono"
              >
                {t('settings.backendVersion', { version: backendVersion })}
              </p>
            )}
          </div>
        </div>
      </section>
    </main>
    </div>
  );
}
