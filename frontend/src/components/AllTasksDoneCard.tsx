import { useEffect, useRef, useState } from 'react';
import { CheckCircle2 } from 'lucide-react';
import { MascotId } from '../utils/celebrationMascots.ts';
import { triggerMascotHopSparkle } from '../utils/celebrationEffects.ts';
import { CartoonVictoryMascot } from './CartoonVictoryMascot.tsx';
import { useTranslation } from '../i18n/index.ts';

export interface AllTasksDoneCardProps {
  personName: string;
  completedCount: number;
  mascotId: MascotId;
  /** When false (e.g. parent profiles), renders the mascot statically without animations or hop sparkles. */
  animated?: boolean;
}

/**
 * Persistent celebratory card rendered at the top of a person's column once
 * all scheduled tasks for the day are completed.
 */
export function AllTasksDoneCard({
  personName,
  completedCount,
  mascotId,
  animated = true,
}: AllTasksDoneCardProps) {
  const [isHopping, setIsHopping] = useState(false);
  const hopTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const { t, tp } = useTranslation();

  const firstName = personName.trim().split(/\s+/)[0] || personName;
  const mascotName = t(`mascot.${mascotId}`);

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
      data-animated={animated ? 'true' : 'false'}
      aria-label={t('celebration.cardAria', { name: firstName })}
      className={`all-done-card-surface ${
        animated ? '' : 'all-done-card-static'
      } relative overflow-hidden rounded-2xl border p-4 flex flex-col items-center text-center gap-2`}
    >
      {animated && (
        <div
          aria-hidden="true"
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
          <CartoonVictoryMascot mascotId={mascotId} variant="idle" size={136} />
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
