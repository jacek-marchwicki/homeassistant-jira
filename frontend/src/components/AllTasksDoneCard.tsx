import { useEffect, useRef, useState } from 'react';
import { CheckCircle2 } from 'lucide-react';
import { MascotId } from '../utils/celebrationMascots.ts';
import { triggerMascotHopSparkle } from '../utils/celebrationEffects.ts';
import {
  ALL_DONE_ANIMATION_DURATION_MS,
  getRemainingCelebrationAnimationMs,
} from '../utils/boardUtils.ts';
import { CartoonVictoryMascot } from './CartoonVictoryMascot.tsx';
import { useTranslation } from '../i18n/index.ts';

export interface AllTasksDoneCardProps {
  personName: string;
  completedCount: number;
  mascotId: MascotId;
  /** When false (e.g. parent profiles), renders the mascot statically without animations or hop sparkles. */
  animated?: boolean;
  /**
   * Epoch ms timestamp when the latest task was completed.
   * Bounds continuous celebration animations to `animationDurationMs` (default 2 minutes)
   * even across page reloads or tab switches.
   */
  completedAtMs?: number | null;
  /** Optional reference timestamp (ms) for deterministic calculations in tests. Defaults to `Date.now()`. */
  nowMs?: number;
  /** Continuous animation duration before automatically stopping (default 2 minutes). */
  animationDurationMs?: number;
}

/**
 * Persistent celebratory card rendered at the top of a person's column once
 * all scheduled tasks for the day are completed.
 *
 * Continuous background animations (sunburst spin + idle mascot loops) play for
 * up to `animationDurationMs` (2 minutes by default) and then automatically stop
 * so always-on wallboards and tablets do not animate indefinitely.
 */
export function AllTasksDoneCard({
  personName,
  completedCount,
  mascotId,
  animated = true,
  completedAtMs = null,
  nowMs,
  animationDurationMs = ALL_DONE_ANIMATION_DURATION_MS,
}: AllTasksDoneCardProps) {
  const [isHopping, setIsHopping] = useState(false);
  const [isAnimationActive, setIsAnimationActive] = useState<boolean>(() => {
    if (!animated) return false;
    return (
      getRemainingCelebrationAnimationMs(
        completedAtMs,
        nowMs ?? Date.now(),
        animationDurationMs
      ) > 0
    );
  });
  const hopTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const completedAtRef = useRef<number | null>(completedAtMs);
  const nowMsRef = useRef<number | undefined>(nowMs);
  completedAtRef.current = completedAtMs;
  nowMsRef.current = nowMs;
  const { t, tp } = useTranslation();

  const firstName = personName.trim().split(/\s+/)[0] || personName;
  const mascotName = t(`mascot.${mascotId}`);

  useEffect(() => {
    if (!animated) {
      setIsAnimationActive(false);
      return;
    }

    const referenceNow = nowMsRef.current ?? Date.now();
    const remainingMs = getRemainingCelebrationAnimationMs(
      completedAtRef.current,
      referenceNow,
      animationDurationMs
    );

    if (remainingMs <= 0) {
      setIsAnimationActive(false);
      return;
    }

    setIsAnimationActive(true);
    const deadlineMs = Date.now() + remainingMs;

    const stopTimer = setTimeout(() => {
      setIsAnimationActive(false);
    }, remainingMs);

    const checkDeadline = () => {
      if (document.visibilityState !== 'hidden' && Date.now() >= deadlineMs) {
        setIsAnimationActive(false);
      }
    };

    document.addEventListener('visibilitychange', checkDeadline);
    window.addEventListener('focus', checkDeadline);

    return () => {
      clearTimeout(stopTimer);
      document.removeEventListener('visibilitychange', checkDeadline);
      window.removeEventListener('focus', checkDeadline);
    };
  }, [animated, animationDurationMs]);

  useEffect(() => {
    return () => {
      if (hopTimerRef.current !== null) {
        clearTimeout(hopTimerRef.current);
      }
    };
  }, []);

  const handleMascotTap = () => {
    if (!animated) return;
    if (hopTimerRef.current !== null) {
      clearTimeout(hopTimerRef.current);
    }
    setIsHopping(true);
    triggerMascotHopSparkle();
    hopTimerRef.current = setTimeout(() => {
      setIsHopping(false);
      hopTimerRef.current = null;
    }, 640);
  };

  return (
    <section
      data-testid="all-tasks-done-card"
      data-animated={isAnimationActive ? 'true' : 'false'}
      aria-label={t('celebration.cardAria', { name: firstName })}
      className={`all-done-card-surface ${
        isAnimationActive ? '' : 'all-done-card-static'
      } relative overflow-hidden rounded-2xl border p-4 flex flex-col items-center text-center gap-2`}
    >
      {isAnimationActive && (
        <div
          aria-hidden="true"
          data-testid="all-done-card-sunburst"
          className="all-done-card-sunburst pointer-events-none absolute -inset-[40%]"
        />
      )}

      {animated ? (
        <button
          type="button"
          data-testid="all-done-mascot-button"
          data-hopping={isHopping ? 'true' : 'false'}
          onClick={handleMascotTap}
          title={t('celebration.tapMascotTitle', { mascot: mascotName })}
          aria-label={t('celebration.celebrateWithMascotAria', { mascot: mascotName })}
          className={`relative z-10 min-h-[44px] min-w-[44px] rounded-full flex items-center justify-center cursor-pointer touch-manipulation focus:outline-none focus-visible:ring-2 focus-visible:ring-[var(--jira-focus-ring)] ${
            isHopping ? 'mascot-hop-active' : ''
          }`}
        >
          <CartoonVictoryMascot
            mascotId={mascotId}
            variant={isAnimationActive ? 'idle' : 'static'}
            size={136}
          />
        </button>
      ) : (
        <div className="relative z-10 flex items-center justify-center">
          <CartoonVictoryMascot mascotId={mascotId} variant="static" size={136} />
        </div>
      )}

      <h3 className="relative z-10 text-base font-extrabold tracking-tight text-[var(--jira-text-primary)]">
        {t('celebration.allDoneToday')}
      </h3>

      <p className="relative z-10 text-xs text-[var(--jira-text-secondary)] leading-relaxed">
        {t('celebration.amazingWorkPrefix')}
        <strong className="font-bold text-[var(--jira-text-primary)]">{firstName}</strong>
        {t('celebration.amazingWorkSuffix')}
      </p>

      <span className="relative z-10 inline-flex items-center gap-1.5 px-3 py-1 rounded-full text-xs font-bold bg-emerald-500/15 text-emerald-400 border border-emerald-500/35">
        <CheckCircle2 className="w-3.5 h-3.5 shrink-0" />
        <span>
          {tp('plural.tasksCompleted', completedCount)}
        </span>
      </span>

      {animated && (
        <span className="relative z-10 text-[11px] text-[var(--jira-text-muted)]">
          {t('celebration.tapMascotHint', { mascot: mascotName })}
        </span>
      )}
    </section>
  );
}
