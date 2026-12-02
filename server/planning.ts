import { stations, type GeneratedPlan, type PlanRequest } from '../shared/contracts.ts';
import { AppError } from './errors.ts';

export function validatePlan(plan: GeneratedPlan, request: PlanRequest): string[] {
  const seen = new Set<string>();
  let end = -2;
  for (const stop of plan.stops) {
    const station = stations.find((entry) => entry.id === stop.stationId);
    if (!station || seen.has(stop.stationId)
      || station.id === request.closedStation
      || station.capacity < request.groupSize
      || (request.accessible && !station.accessible)
      || stop.startMinute < end + 2
      || stop.startMinute + station.duration > request.minutes) {
      throw new AppError(502, 'INVALID_PLAN', 'The model returned a schedule that failed the independent constraint checks. Try again or adjust the visit.');
    }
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
