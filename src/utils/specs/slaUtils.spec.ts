import { evaluateSLAStatus } from '@/utils/slaUtils';
import type { AppliedSlaWithDueAts } from '@/utils/slaUtils';
import type { SLAEvent } from '@/types/common/SLA';

const NOW = Date.UTC(2026, 0, 10, 12, 0, 0) / 1000;

const baseSla: AppliedSlaWithDueAts = {
  id: 1,
  slaId: 11,
  slaStatus: 'in_progress',
  createdAt: NOW - 86400,
  updatedAt: NOW - 86400,
  slaDescription: 'desc',
  slaName: 'Gold',
  slaFirstResponseTimeThreshold: 3600,
  slaNextResponseTimeThreshold: 7200,
  slaOnlyDuringBusinessHours: false,
  slaResolutionTimeThreshold: 86400,
  slaFrtDueAt: NOW + 1800, // FRT due in 30 minutes
  slaNrtDueAt: NOW + 3600,
  slaRtDueAt: NOW + 82800,
};

const chat = (overrides: Record<string, unknown> = {}) => ({
  firstReplyCreatedAt: null,
  waitingSince: null,
  status: 'open',
  ...overrides,
});

describe('evaluateSLAStatus (fork parity port)', () => {
  beforeAll(() => {
    jest.spyOn(Date, 'now').mockReturnValue(NOW * 1000);
  });

  afterAll(() => {
    jest.restoreAllMocks();
  });

  it('returns an empty status without an applied SLA', () => {
    expect(evaluateSLAStatus({ appliedSla: undefined as never, chat: chat() })).toEqual({
      type: '',
      threshold: '',
      icon: '',
      isSlaMissed: false,
    });
  });

  it('reports an upcoming FRT deadline as an alarm, not a miss', () => {
    const status = evaluateSLAStatus({ appliedSla: baseSla, chat: chat() });
    expect(status).toMatchObject({ type: 'FRT', isSlaMissed: false, icon: 'alarm' });
    expect(status.threshold).toBe('30m');
  });

  it('reports a breached FRT as missed', () => {
    const sla = { ...baseSla, slaFrtDueAt: NOW - 7200 };
    const status = evaluateSLAStatus({ appliedSla: sla, chat: chat() });
    expect(status).toMatchObject({ type: 'FRT', isSlaMissed: true, icon: 'flame' });
    expect(status.threshold).toBe('2h');
  });

  it('checks NRT only when a first reply exists and the conversation is waiting', () => {
    const sla = { ...baseSla, slaFrtDueAt: null };
    const waiting = chat({ firstReplyCreatedAt: NOW - 3600, waitingSince: NOW - 1800 });
    expect(evaluateSLAStatus({ appliedSla: sla, chat: waiting }).type).toBe('NRT');

    const notWaiting = chat({ firstReplyCreatedAt: NOW - 3600, waitingSince: null });
    expect(evaluateSLAStatus({ appliedSla: sla, chat: notWaiting }).type).toBe('RT');
  });

  it('stops live NRT/RT evaluation on a resolved conversation', () => {
    const sla = { ...baseSla, slaCompletedAt: NOW - 60 };
    const status = evaluateSLAStatus({ appliedSla: sla, chat: chat({ status: 'resolved' }) });
    // Resolved before any deadline: nothing pending, no breach.
    expect(status.type).toBe('');
  });

  it('preserves an FRT miss when the conversation resolves past the deadline', () => {
    const sla = {
      ...baseSla,
      slaFrtDueAt: NOW - 7200,
      slaCompletedAt: NOW - 60,
    };
    const status = evaluateSLAStatus({ appliedSla: sla, chat: chat({ status: 'resolved' }) });
    expect(status).toMatchObject({ type: 'FRT', isSlaMissed: true });
  });

  it('treats recorded sla_events as authoritative misses', () => {
    const events: SLAEvent[] = [
      {
        id: 5,
        meta: {},
        eventType: 'frt',
        createdAt: NOW - 9000,
        updatedAt: NOW - 9000,
      },
    ];
    const sla = { ...baseSla, slaFrtDueAt: NOW + 1800, slaStatus: 'missed' };
    const status = evaluateSLAStatus({ appliedSla: sla, chat: chat(), slaEvents: events });
    expect(status).toMatchObject({ type: 'FRT', isSlaMissed: true, icon: 'flame' });
  });
});
