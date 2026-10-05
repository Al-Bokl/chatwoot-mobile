import type { SLA, SLAEvent, SLAStatus } from '@/types/common/SLA';

/**
 * SLA evaluation ported from the dashboard's fork-local helper
 * (web/app/javascript/dashboard/helper/slaHelper.js) so both clients decide
 * hit/miss identically: it uses the backend-computed due-at timestamps from
 * the conversation payload (enterprise _applied_sla partial) and the recorded
 * sla_events, instead of recomputing thresholds from conversation timestamps
 * the way the shared @chatwoot/utils implementation does.
 */

export type AppliedSlaWithDueAts = SLA & {
  slaCompletedAt?: number | null;
  slaFrtDueAt?: number | null;
  slaNrtDueAt?: number | null;
  slaRtDueAt?: number | null;
};

export interface SlaEvaluationChat {
  firstReplyCreatedAt?: number | null;
  waitingSince?: number | null;
  status: string;
}

export interface SlaEvaluationInput {
  appliedSla: AppliedSlaWithDueAts;
  chat: SlaEvaluationChat;
  slaEvents?: SLAEvent[];
}

const formatSLATime = (seconds: number): string => {
  const absSeconds = Math.abs(seconds);

  const units: Record<string, number> = {
    y: 31536000,
    mo: 2592000,
    d: 86400,
    h: 3600,
    m: 60,
  };

  if (absSeconds < 60) {
    return '1m';
  }

  const parts: string[] = [];
  let remaining = absSeconds;

  Object.entries(units).forEach(([unit, value]) => {
    if (parts.length >= 2) return;
    const count = Math.floor(remaining / value);
    if (count > 0) {
      parts.push(`${count}${unit}`);
      remaining -= count * value;
    }
  });

  return parts.join(' ');
};

const toUnixTimestamp = (value: number | string | null | undefined): number | null => {
  if (!value) return null;
  if (typeof value === 'number') return value;

  const numericValue = Number(value);
  if (!Number.isNaN(numericValue)) return numericValue;

  const parsedTimestamp = Date.parse(value);
  return Number.isNaN(parsedTimestamp) ? null : Math.floor(parsedTimestamp / 1000);
};

const isTerminalSLAStatus = (status: string | null | undefined): boolean =>
  ['hit', 'missed'].includes(status ?? '');

const isSLACompleted = (sla: AppliedSlaWithDueAts, conversation: SlaEvaluationChat): boolean =>
  isTerminalSLAStatus(sla.slaStatus) || conversation.status === 'resolved';

export const evaluateSLAStatus = ({
  appliedSla,
  chat,
  slaEvents = [],
}: SlaEvaluationInput): SLAStatus => {
  const emptyStatus: SLAStatus = { type: '', threshold: '', icon: '', isSlaMissed: false };

  if (!appliedSla || !chat) {
    return emptyStatus;
  }

  const { slaFrtDueAt, slaNrtDueAt, slaRtDueAt } = appliedSla;
  const currentTime = Math.floor(Date.now() / 1000);
  const isCompleted = isSLACompleted(appliedSla, chat);
  const completionTime = isCompleted ? toUnixTimestamp(appliedSla.slaCompletedAt) : null;
  const evaluationTime = completionTime || (isCompleted ? null : currentTime);
  const slaStatuses: {
    type: string;
    threshold: number | null;
    icon: string;
    isSlaMissed: boolean;
  }[] = [];

  const dueAtByType: Record<string, number | null | undefined> = {
    FRT: slaFrtDueAt,
    RT: slaRtDueAt,
  };
  const slaTypes = ['FRT', 'NRT', 'RT'];
  const firstReplyCreatedAt = toUnixTimestamp(chat.firstReplyCreatedAt) as number | null;
  const shouldCheckFirstResponse =
    !firstReplyCreatedAt || firstReplyCreatedAt > (slaFrtDueAt ?? Number.MAX_SAFE_INTEGER);

  slaEvents.forEach(event => {
    const type = event.eventType?.toUpperCase();
    if (!slaTypes.includes(type)) return;

    const missedAt = type === 'NRT' ? event.createdAt : dueAtByType[type] || event.createdAt;
    if (!missedAt) return;

    slaStatuses.push({
      type,
      threshold: evaluationTime ? missedAt - evaluationTime : null,
      icon: 'flame',
      isSlaMissed: true,
    });
  });

  const hasRecordedFirstResponseMiss = slaEvents.some(
    event => event.eventType?.toUpperCase() === 'FRT',
  );
  const completedFirstResponseEvaluationTime =
    completionTime &&
    !isTerminalSLAStatus(appliedSla.slaStatus) &&
    !hasRecordedFirstResponseMiss &&
    (slaFrtDueAt ?? 0) <= completionTime
      ? completionTime
      : null;
  const firstResponseEvaluationTime = isCompleted
    ? completedFirstResponseEvaluationTime
    : currentTime;

  // Check FRT until the first reply is made on time. When resolution reaches
  // the client before SLA processing, use completion time to preserve the miss.
  if (slaFrtDueAt && shouldCheckFirstResponse && firstResponseEvaluationTime) {
    const threshold = slaFrtDueAt - firstResponseEvaluationTime;
    slaStatuses.push({
      type: 'FRT',
      threshold,
      icon: threshold <= 0 ? 'flame' : 'alarm',
      isSlaMissed: threshold <= 0,
    });
  }

  if (!isCompleted) {
    // Check NRT - only if first reply made and waiting for response
    if (slaNrtDueAt && firstReplyCreatedAt && chat.waitingSince) {
      const threshold = slaNrtDueAt - currentTime;
      slaStatuses.push({
        type: 'NRT',
        threshold,
        icon: threshold <= 0 ? 'flame' : 'alarm',
        isSlaMissed: threshold <= 0,
      });
    }

    // Check RT - only if conversation is unresolved
    if (slaRtDueAt) {
      const threshold = slaRtDueAt - currentTime;
      slaStatuses.push({
        type: 'RT',
        threshold,
        icon: threshold <= 0 ? 'flame' : 'alarm',
        isSlaMissed: threshold <= 0,
      });
    }
  }

  if (slaStatuses.length === 0) {
    return emptyStatus;
  }

  // Show existing breaches before upcoming deadlines, then pick the closest timer.
  slaStatuses.sort((a, b) => {
    if (a.isSlaMissed !== b.isSlaMissed) {
      return a.isSlaMissed ? -1 : 1;
    }

    if (a.threshold === null || b.threshold === null) {
      if (a.threshold === b.threshold) return 0;
      return a.threshold === null ? -1 : 1;
    }

    return Math.abs(a.threshold) - Math.abs(b.threshold);
  });
  const mostUrgent = slaStatuses[0];

  return {
    type: mostUrgent.type,
    threshold: mostUrgent.threshold === null ? '' : formatSLATime(mostUrgent.threshold),
    icon: mostUrgent.icon,
    isSlaMissed: mostUrgent.isSlaMissed,
  };
};
