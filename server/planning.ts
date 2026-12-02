import { stations, type GeneratedPlan, type PlanRequest } from '../shared/contracts.ts';
import { AppError } from './errors.ts';

export function validatePlan(plan: GeneratedPlan, request: PlanRequest): string[] {
  const seen = new Set<string>();
  let end = -2;
  const reject = (reason: string): never => {
    throw new AppError(502, 'INVALID_PLAN', `The model returned a schedule that failed the independent constraint checks: ${reason} Try again or adjust the visit.`);
  };
  for (const stop of plan.stops) {
    const station = stations.find((entry) => entry.id === stop.stationId);
    if (!station) return reject(`Unknown station ${stop.stationId}.`);
    if (seen.has(stop.stationId)) reject(`${station.name} appears more than once.`);
    if (station.id === request.closedStation) reject(`${station.name} is unavailable.`);
    if (station.capacity < request.groupSize) reject(`${station.name} holds ${station.capacity} visitors, fewer than the requested ${request.groupSize}.`);
    if (request.accessible && !station.accessible) reject(`${station.name} is not step-free.`);
    if (stop.startMinute < end + 2) reject(`${station.name} starts before the previous stop and two-minute transfer have finished.`);
    if (stop.startMinute + station.duration > request.minutes) reject(`${station.name} finishes beyond the ${request.minutes}-minute budget.`);
    end = stop.startMinute + station.duration;
    seen.add(stop.stationId);
  }
  return [
    'Within the time budget', 'No overlapping or duplicate stops',
    'Two-minute transfers included', 'Station capacity checked',
    ...(request.accessible ? ['Step-free stations only'] : []),
    ...(request.closedStation ? ['Unavailable station excluded'] : []),
  ];
}
