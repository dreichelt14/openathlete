// @vitest-environment jsdom
import { m } from '@/paraglide/messages';
import { DragEndEvent } from '@dnd-kit/core';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { act } from 'react';
import { type Root, createRoot } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { CYCLE_KIND, Cycle, EVENT_TYPE, Event } from '@openathlete/shared';

import { useBoardDrop } from './use-board-drop';

const move = vi.hoisted(() => vi.fn());
const plan = vi.hoisted(() => vi.fn());
const undoBatch = vi.hoisted(() => vi.fn());
const undoable = vi.hoisted(() => vi.fn());

vi.mock('@/components/calendar/hooks/use-shift-actions', () => ({
  useShiftActions: () => ({ move }),
}));
vi.mock('@/api/event', () => ({
  EventAPI: { undoBatch },
  usePlanForAthletesMutation: () => ({ mutateAsync: plan }),
}));
vi.mock('@/components/calendar/utils/undo', () => ({ undoable }));

const event = {
  eventId: 7,
  athleteId: 1,
  type: EVENT_TYPE.TRAINING,
  name: 'Threshold',
  startDate: new Date(2026, 9, 20, 18),
  endDate: new Date(2026, 9, 20, 19),
} as unknown as Event;

const trip = {
  cycleId: 3,
  name: 'Conference in Lisbon',
  kind: CYCLE_KIND.TRAVEL,
  startDate: new Date(2026, 9, 24),
  endDate: new Date(2026, 9, 26, 23, 59),
} as unknown as Cycle;

const dropOn = (athleteId: number, day: string, dropped = event) =>
  ({
    active: { data: { current: { event: dropped } } },
    over: { data: { current: { cell: { athleteId, day } } } },
  }) as unknown as DragEndEvent;

(
  globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }
).IS_REACT_ACT_ENVIRONMENT = true;

describe('useBoardDrop', () => {
  let root: Root;
  let drop: ReturnType<typeof useBoardDrop>;

  function Probe() {
    drop = useBoardDrop(
      [
        { athleteId: 1, name: 'Camille' },
        { athleteId: 2, name: 'Hugo' },
      ],
      (athleteId) => (athleteId === 2 ? [trip] : []),
    );
    return null;
  }

  beforeEach(() => {
    vi.clearAllMocks();
    root = createRoot(document.createElement('div'));
    act(() =>
      root.render(
        <QueryClientProvider client={new QueryClient()}>
          <Probe />
        </QueryClientProvider>,
      ),
    );
    plan.mockResolvedValue({ batchId: 'batch' });
  });
  afterEach(() => act(() => root.unmount()));

  it('moves a session within the column of its athlete', async () => {
    await drop(dropOn(1, '2026-10-22'));
    expect(move).toHaveBeenCalledWith([7], 2, undefined);
    expect(plan).not.toHaveBeenCalled();
  });

  it('copies a session to the other athlete, and can take it back', async () => {
    await drop(dropOn(2, '2026-10-22'));
    expect(move).not.toHaveBeenCalled();
    expect(plan).toHaveBeenCalledWith(
      expect.objectContaining({
        source: { kind: 'events', eventIds: [7] },
        athleteIds: [2],
        date: '2026-10-22',
      }),
    );
    const [message, undo, warning] = undoable.mock.calls[0];
    expect(warning).toBeUndefined();
    expect(message).toBe(
      m.side_by_side_copied({ session: 'Threshold', athlete: 'Hugo' }),
    );
    await undo();
    expect(undoBatch).toHaveBeenCalledWith('batch');
  });

  it('copies onto a day without training, and says so', async () => {
    await drop(dropOn(2, '2026-10-26'));
    expect(plan).toHaveBeenCalled();
    expect(undoable.mock.calls[0][2]).toBe(
      m.side_by_side_unavailable({
        athlete: 'Hugo',
        period: 'Conference in Lisbon',
      }),
    );
  });

  it('warns when a session moves into the period, not when a note does', async () => {
    const own = { ...event, athleteId: 2 } as Event;
    await drop(dropOn(2, '2026-10-24', own));
    expect(move).toHaveBeenLastCalledWith([7], 4, expect.any(String));
    const note = { ...own, type: EVENT_TYPE.NOTE } as Event;
    await drop(dropOn(2, '2026-10-24', note));
    expect(move).toHaveBeenLastCalledWith([7], 4, undefined);
  });

  it('does nothing on the day the session is already on', async () => {
    await drop(dropOn(1, '2026-10-20'));
    expect(move).not.toHaveBeenCalled();
    expect(plan).not.toHaveBeenCalled();
  });
});
