import { useEffect, useMemo, useState } from 'react';
import { ArrowLeft, Shuffle, Sparkles, Volume2, VolumeX } from 'lucide-react';
import { useBoardStore } from '../store/boardStore.ts';
import { AssigneeAvatar } from './AssigneeAvatar.tsx';
import { CartoonVictoryMascot } from './CartoonVictoryMascot.tsx';
import { AccountType, getAccountType, getAssigneesFromBoard } from '../utils/boardUtils.ts';
import { CELEBRATION_MASCOTS } from '../utils/celebrationMascots.ts';
import { getApiUrl } from '../utils/paths.ts';
import { APP_VERSION } from '../utils/version.ts';
import { buildHref, shouldHandleNavigation } from '../utils/navigation.ts';

const ACCOUNT_TYPES: { value: AccountType; label: string }[] = [
  { value: 'parent', label: 'Parent' },
  { value: 'child', label: 'Child' },
];

/**
 * Dedicated full-screen Settings page. Currently lets the user mark each account
 * as "Parent" (default) or "Child". The choice is stored on the backend and shared
 * by every app member.
 */
export function SettingsView() {
  const {
    issues,
    availableUsers,
    currentUser,
    accountTypes,
    setAccountType,
    celebrationSoundEnabled,
    setCelebrationSoundEnabled,
    celebrationMascot,
    setCelebrationMascot,
    closeSettings,
    currentView,
    errorMessage,
    authStatus,
    logout,
    geminiConfigured,
    geminiStats,
  } = useBoardStore();

  const [backendVersion, setBackendVersion] = useState<string | null>(null);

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
      <main className="p-4 sm:p-6 pt-[calc(1rem+env(safe-area-inset-top,0px))] sm:pt-6 pb-[calc(1.5rem+env(safe-area-inset-bottom,0px))] max-w-3xl w-full mx-auto" aria-label="Settings">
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
          aria-label="Back to board"
          title="Back"
        >
          <ArrowLeft className="w-5 h-5" />
        </a>
        <h1 className="text-lg font-bold text-[var(--jira-text-primary)]">Settings</h1>
      </div>
      {errorMessage && (
        <div role="alert" className="mt-3 text-xs text-red-400">
          {errorMessage}
        </div>
      )}

      <section className="mt-4" aria-labelledby="settings-accounts-heading">
        <h2
          id="settings-accounts-heading"
          className="text-sm font-semibold text-[var(--jira-text-primary)]"
        >
          Account types
        </h2>
        <p className="text-xs text-[var(--jira-text-secondary)] mt-1">
          Children don&apos;t see unassigned tasks in &quot;Assigned to Me&quot; or on the People
          board. Parents can reveal children&apos;s tasks with the &quot;Show child&quot; switch.
          Shared with everyone using this app.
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
                  aria-label={`Account type for ${person.displayName}`}
                  className="flex shrink-0 rounded-lg border border-[var(--jira-border)] overflow-hidden"
                >
                  {ACCOUNT_TYPES.map((opt) => (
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

      <section
        className="mt-6 pt-6 border-t border-[var(--jira-border)]"
        aria-labelledby="settings-celebrations-heading"
      >
        <h2
          id="settings-celebrations-heading"
          className="text-sm font-semibold text-[var(--jira-text-primary)]"
        >
          Celebrations (This device)
        </h2>
        <p className="text-xs text-[var(--jira-text-secondary)] mt-1">
          Customize child task-completion celebrations. Saved only on this device.
        </p>

        {/* Per-device Celebration Sound Switch */}
        <div className="mt-3 p-3 rounded-xl border border-[var(--jira-border)] bg-[var(--jira-surface)] flex items-center justify-between gap-3">
          <div className="flex items-center gap-2.5 min-w-0">
            {celebrationSoundEnabled ? (
              <Volume2 className="w-4 h-4 text-[var(--jira-primary)] shrink-0" />
            ) : (
              <VolumeX className="w-4 h-4 text-[var(--jira-text-muted)] shrink-0" />
            )}
            <div className="min-w-0">
              <p className="text-sm font-medium text-[var(--jira-text-primary)]">
                Celebration sound
              </p>
              <p className="text-xs text-[var(--jira-text-secondary)]">
                Play a short victory chime when all daily tasks are completed.
              </p>
            </div>
          </div>

          <div
            role="radiogroup"
            aria-label="Celebration sound"
            className="flex shrink-0 rounded-lg border border-[var(--jira-border)] overflow-hidden"
          >
            {(
              [
                { value: false, label: 'Off', testId: 'celebration-sound-off' },
                { value: true, label: 'On', testId: 'celebration-sound-on' },
              ] as const
            ).map((opt) => (
              <button
                key={opt.label}
                type="button"
                role="radio"
                aria-checked={celebrationSoundEnabled === opt.value}
                aria-label={`Celebration sound ${opt.label}`}
                data-testid={opt.testId}
                onClick={() => setCelebrationSoundEnabled(opt.value)}
                className={`min-h-[44px] min-w-[44px] px-3 text-xs font-medium cursor-pointer transition-colors ${
                  celebrationSoundEnabled === opt.value
                    ? 'bg-[var(--jira-primary)] text-white font-semibold'
                    : 'text-[var(--jira-text-secondary)] hover:text-[var(--jira-text-primary)]'
                }`}
              >
                {opt.label}
              </button>
            ))}
          </div>
        </div>

        {/* Per-device Mascot Selector (Random Daily + All 12 Characters) */}
        <div className="mt-4">
          <p className="text-xs font-semibold text-[var(--jira-text-primary)] mb-2">
            All-tasks-done character
          </p>
          <div
            role="radiogroup"
            aria-label="Celebration character"
            className="grid grid-cols-2 sm:grid-cols-3 md:grid-cols-4 gap-2.5"
          >
            {/* Random (Daily) Option */}
            <button
              type="button"
              role="radio"
              aria-checked={celebrationMascot === 'random'}
              data-testid="mascot-option-random"
              onClick={() => setCelebrationMascot('random')}
              className={`min-h-[44px] p-2.5 rounded-xl border flex flex-col items-center justify-center text-center gap-1 cursor-pointer transition-all ${
                celebrationMascot === 'random'
                  ? 'border-[var(--jira-primary)] bg-[var(--jira-primary)]/15 ring-2 ring-[var(--jira-primary)]/40'
                  : 'border-[var(--jira-border)] bg-[var(--jira-surface)] hover:bg-[var(--jira-surface-hover)]'
              }`}
            >
              <div className="relative flex items-center justify-center w-14 h-14 rounded-2xl bg-gradient-to-br from-amber-500/20 via-sky-500/20 to-emerald-500/20 border border-amber-400/30">
                <Shuffle className="w-6 h-6 text-[var(--jira-primary)]" />
                <Sparkles className="w-3.5 h-3.5 text-amber-400 absolute top-1.5 right-1.5" />
              </div>
              <span className="text-xs font-bold text-[var(--jira-text-primary)]">
                Random (Daily)
              </span>
              <span className="text-[11px] text-[var(--jira-text-secondary)] leading-tight">
                New character each day
              </span>
            </button>

            {/* All 12 Individual Mascots */}
            {CELEBRATION_MASCOTS.map((mascot) => {
              const isSelected = celebrationMascot === mascot.id;
              return (
                <button
                  key={mascot.id}
                  type="button"
                  role="radio"
                  aria-checked={isSelected}
                  data-testid={`mascot-option-${mascot.id}`}
                  onClick={() => setCelebrationMascot(mascot.id)}
                  className={`min-h-[44px] p-2.5 rounded-xl border flex flex-col items-center justify-center text-center gap-1 cursor-pointer transition-all ${
                    isSelected
                      ? 'border-[var(--jira-primary)] bg-[var(--jira-primary)]/15 ring-2 ring-[var(--jira-primary)]/40'
                      : 'border-[var(--jira-border)] bg-[var(--jira-surface)] hover:bg-[var(--jira-surface-hover)]'
                  }`}
                >
                  <CartoonVictoryMascot mascotId={mascot.id} variant="idle" size={56} />
                  <span className="text-xs font-bold text-[var(--jira-text-primary)]">
                    {mascot.name}
                  </span>
                </button>
              );
            })}
          </div>
        </div>
      </section>

      {authStatus?.authMode === 'gcp_oauth' && authStatus.user && (
        <section className="mt-6 pt-6 border-t border-[var(--jira-border)]" aria-labelledby="settings-account-heading">
          <h2 id="settings-account-heading" className="text-sm font-semibold text-[var(--jira-text-primary)]">
            Signed in account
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
              Sign out
            </button>
          </div>
        </section>
      )}

      <section className="mt-6 pt-6 border-t border-[var(--jira-border)]" aria-labelledby="settings-gemini-heading">
        <h2 id="settings-gemini-heading" className="text-sm font-semibold text-[var(--jira-text-primary)]">
          AI Image Generation (Gemini)
        </h2>
        <p className="text-xs text-[var(--jira-text-secondary)] mt-1">
          Contextual background illustrations for tasks using Google Gemini.
        </p>
        <div className="mt-3 p-3 rounded-xl border border-[var(--jira-border)] bg-[var(--jira-surface)] space-y-2">
          <div className="flex items-center justify-between text-xs">
            <span className="text-[var(--jira-text-secondary)]">Status</span>
            <span
              data-testid="gemini-status"
              className={`font-semibold ${
                geminiConfigured || geminiStats?.enabled
                  ? 'text-emerald-400'
                  : 'text-[var(--jira-text-secondary)]'
              }`}
            >
              {geminiConfigured || geminiStats?.enabled ? 'Enabled' : 'Not configured'}
            </span>
          </div>
          {geminiStats && (
            <div className="flex items-center justify-between text-xs">
              <span className="text-[var(--jira-text-secondary)]">Daily usage</span>
              <span data-testid="gemini-daily-usage" className="font-medium text-[var(--jira-text-primary)]">
                {geminiStats.daily_count} / {geminiStats.daily_limit} images generated today
              </span>
            </div>
          )}
          {geminiStats?.model && (
            <div className="flex items-center justify-between text-xs">
              <span className="text-[var(--jira-text-secondary)]">Model</span>
              <span data-testid="gemini-model" className="font-mono text-2xs text-[var(--jira-text-secondary)]">
                {geminiStats.model}
              </span>
            </div>
          )}
        </div>
      </section>

      <section className="mt-6 pt-6 border-t border-[var(--jira-border)]" aria-labelledby="settings-about-heading">
        <h2 id="settings-about-heading" className="text-sm font-semibold text-[var(--jira-text-primary)]">
          About
        </h2>
        <div className="mt-3 p-3 rounded-xl border border-[var(--jira-border)] bg-[var(--jira-surface)] flex items-center justify-between gap-3">
          <div>
            <p className="text-sm font-medium text-[var(--jira-text-primary)]">Jira Dashboard</p>
            <p className="text-xs text-[var(--jira-text-secondary)]">Home Assistant Integration</p>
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
                backend: v{backendVersion}
              </p>
            )}
          </div>
        </div>
      </section>
    </main>
    </div>
  );
}
