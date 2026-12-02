import { describe, expect, it } from 'vitest';
import type { GeneratedPlan, PlanRequest } from '../shared/contracts.ts';
import { validatePlan } from './planning.ts';

const request: PlanRequest = { minutes: 30, groupSize: 4, accessible: true, interests: ['Creativity', 'Voice'] };
const plan: GeneratedPlan = {
  summary: 'A creative visit.',
  stops: [
    { stationId: 'creative', startMinute: 0, reason: 'Explore visual ideas.' },
    { stationId: 'voice', startMinute: 14, reason: 'Hear expressive speech.' },
  ],
};

describe('independent itinerary checks', () => {
  it('accepts a feasible schedule including transfer time', () => {
    expect(validatePlan(plan, request)).toContain('Step-free stations only');
  });
  it.each([
    ['closed station', plan, { ...request, closedStation: 'creative' }],
    ['capacity', plan, { ...request, groupSize: 12 }],
    ['time budget', plan, { ...request, minutes: 20 }],
    ['transfer overlap', { ...plan, stops: [plan.stops[0], { ...plan.stops[1], startMinute: 12 }] }, request],
    ['duplicate stop', { ...plan, stops: [plan.stops[0], { ...plan.stops[0], startMinute: 14 }] }, request],
    ['accessibility', { ...plan, stops: [{ stationId: 'robotics', startMinute: 0, reason: 'Robots.' }] }, request],
  ])('rejects a violation: %s', (_label, candidate, constraints) => {
    expect(() => validatePlan(candidate as GeneratedPlan, constraints as PlanRequest)).toThrow('independent constraint checks');
  });
});
