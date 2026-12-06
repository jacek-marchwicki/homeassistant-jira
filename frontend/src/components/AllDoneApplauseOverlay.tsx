import { useEffect } from 'react';
import { Sparkles } from 'lucide-react';
import { useBoardStore } from '../store/boardStore.ts';
import { triggerAllDoneApplause } from '../utils/celebrationEffects.ts';
import { CartoonVictoryMascot } from './CartoonVictoryMascot.tsx';
import { useTranslation } from '../i18n/index.ts';

const AUTO_DISMISS_MS = 4800;

/**
 * Grand celebration spotlight displayed when a child checks off their final
 * active task for the day.
 *
 * Layered at `z-40` so `UndoSnackbar` (`z-50`) remains clickable above it;
 * undoing immediately cancels pending confetti timers and closes this overlay.
 */
export function AllDoneApplauseOverlay() {
  const activeCelebration = useBoardStore((s) => s.activeAllDoneCelebration);
  const celebrationSoundEnabled = useBoardStore((s) => s.celebrationSoundEnabled);
  const dismissAllDoneCelebration = useBoardStore((s) => s.dismissAllDoneCelebration);
  const { t } = useTranslation();

  useEffect(() => {
    if (!activeCelebration) return;

    const applauseHandle = triggerAllDoneApplause({
      playSound: celebrationSoundEnabled,
    });

    const autoDismissTimer = setTimeout(() => {
      dismissAllDoneCelebration();
    }, AUTO_DISMISS_MS);

    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        dismissAllDoneCelebration();
      }
    };

    window.addEventListener('keydown', handleKeyDown);

    return () => {
      clearTimeout(autoDismissTimer);
      window.removeEventListener('keydown', handleKeyDown);
      applauseHandle.cancel();
    };
  }, [activeCelebration, celebrationSoundEnabled, dismissAllDoneCelebration]);

  if (!activeCelebration) {
    return null;
  }

  const firstName =
    activeCelebration.personName.trim().split(/\s+/)[0] || activeCelebration.personName;

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-labelledby="all-done-overlay-title"
      data-testid="all-done-applause-overlay"
      onClick={(e) => {
        if (e.target === e.currentTarget) {
          dismissAllDoneCelebration();
        }
      }}
      className="all-done-overlay-backdrop fixed inset-0 z-40 flex items-center justify-center p-5 backdrop-blur-sm"
    >
      <div className="all-done-overlay-stage relative w-full max-w-md rounded-3xl border-2 px-6 py-7 text-center overflow-hidden">
        <div
          aria-hidden="true"
          className="all-done-overlay-sunburst pointer-events-none absolute -inset-[60%]"
        />

        <div className="relative z-10 flex flex-col items-center">
          <span className="inline-flex items-center gap-1.5 px-4 py-1.5 rounded-full text-xs font-extrabold uppercase tracking-wider text-white bg-gradient-to-r from-amber-500 to-pink-500 shadow-lg shadow-pink-500/30 mb-3">
            <Sparkles className="w-3.5 h-3.5" />
            <span>{t('celebration.missionComplete')}</span>
            <Sparkles className="w-3.5 h-3.5" />
          </span>

          <div className="my-1">
            <CartoonVictoryMascot
              mascotId={activeCelebration.mascotId}
              variant="grand"
              size={172}
            />
          </div>

          <h2
            id="all-done-overlay-title"
            className="mt-2 text-2xl sm:text-3xl font-black tracking-tight text-[var(--jira-text-primary)]"
          >
            {t('celebration.wayToGo', { name: firstName })}
          </h2>

          <p className="mt-1.5 mb-5 text-sm text-[var(--jira-text-secondary)]">
            {t('celebration.overlaySubtitle')}
          </p>

          <button
            type="button"
            data-testid="all-done-dismiss-btn"
            onClick={dismissAllDoneCelebration}
            className="min-h-[44px] px-6 py-2.5 rounded-xl text-sm font-extrabold text-white bg-gradient-to-r from-emerald-500 to-green-500 hover:from-emerald-400 hover:to-green-400 shadow-lg shadow-emerald-500/30 cursor-pointer touch-manipulation active:scale-95 transition-transform"
          >
            {t('celebration.awesome')}
          </button>
        </div>
      </div>
    </div>
  );
}
