// @vitest-environment jsdom
import { act, cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { stations, type PlanProgress, type PlanResult } from '../../shared/contracts';
import { api } from '../lib/api';
import { VisitPlanner } from './VisitPlanner';

afterEach(() => { cleanup(); vi.restoreAllMocks(); });

describe('visible planner activity lifecycle', () => {
  it('shows tool grounding as it arrives and clears it on cancellation without accepting late progress', async () => {
    let emit!: (event: PlanProgress) => void;
    let finish!: (value: PlanResult) => void;
    let signal!: AbortSignal;
    vi.spyOn(api, 'plan').mockImplementation((_input, incoming, onProgress) => {
      signal = incoming;
      emit = onProgress!;
      return new Promise((resolve) => { finish = resolve; });
    });
    render(<VisitPlanner enabled />);
    fireEvent.submit(screen.getByRole('button', { name: 'Plan the visit' }).closest('form')!);
    act(() => {
      emit({ type: 'step', step: { id: 0, kind: 'tool', status: 'complete', title: 'get_station_catalog', detail: 'Actual source records returned.', elapsedMs: 2 } });
      emit({ type: 'grounding', stations: [...stations] });
    });
    expect(screen.getByRole('list', { name: 'Planning activity' }).textContent).toContain('Actual source records returned.');
    expect(screen.getByText('Knowledge used / 6 source records from get_station_catalog')).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: 'Cancel' }));
    expect(signal.aborted).toBe(true);
    await act(async () => {
      emit({ type: 'grounding', stations: [...stations] });
      finish({ summary: 'Stale itinerary.', stops: [{ stationId: 'agents', startMinute: 0, reason: 'A stale reason.' }], checks: [], model: 'mai-thinking', latencyMs: 10, trace: [], grounding: [...stations] });
    });
    expect(screen.queryByRole('list', { name: 'Planning activity' })).toBeNull();
    expect(screen.queryByText('Knowledge used / 6 source records from get_station_catalog')).toBeNull();
    expect(screen.queryByText('Stale itinerary.')).toBeNull();
  });
});
