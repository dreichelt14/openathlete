import axios, { type AxiosRequestConfig } from 'axios';

import { Injectable } from '@nestjs/common';

import { ROUTING_USES, type RoutingUse } from '@openathlete/shared';

const BASE_URL = 'https://api.heigit.org';
const TIMEOUT_MS = 10_000;

/** The smallest request of each use, on a public place. */
const PROBES: Record<RoutingUse, AxiosRequestConfig> = {
  directions: {
    method: 'GET',
    url: '/openrouteservice/v2/directions/foot-walking',
    params: { start: '8.681495,49.41461', end: '8.682,49.4148' },
  },
  geocoding: {
    method: 'GET',
    url: '/pelias/v1/search',
    params: { text: 'Heidelberg', size: 1 },
  },
  snapping: {
    method: 'POST',
    url: '/openrouteservice/v2/snap/foot-walking/json',
    data: { locations: [[8.681495, 49.41461]], radius: 300 },
  },
};

export type RoutingCheck = {
  use: RoutingUse;
  /**
   * `answered`: what is left is known, when the headers were there.
   * `exhausted`: the day's requests are used up.
   * `busy`: too many in a minute, which says nothing about the day.
   */
  outcome: 'answered' | 'exhausted' | 'busy' | 'rejected' | 'unavailable';
  limit: number | null;
  remaining: number | null;
  resetsAt: string | null;
};

function count(value: unknown): number | null {
  if (typeof value !== 'string' || !/^\d+$/.test(value)) return null;
  const parsed = Number(value);
  return Number.isSafeInteger(parsed) ? parsed : null;
}

/** Reads one answer of the service: what is left is only in its headers. */
export function readRoutingAnswer(
  use: RoutingUse,
  status: number,
  headers: Record<string, unknown>,
  data: unknown,
): RoutingCheck {
  const reset = count(headers['x-ratelimit-reset']);
  const check = {
    use,
    limit: count(headers['x-ratelimit-limit']),
    remaining: count(headers['x-ratelimit-remaining']),
    // Unix time in seconds, far below the largest date
    resetsAt:
      reset && reset < 1e11 ? new Date(reset * 1000).toISOString() : null,
  };
  if (status === 429) return { ...check, outcome: 'busy' };
  if (status === 401) return { ...check, outcome: 'rejected' };
  if (status === 403) {
    // The same status for a wrong key and for a used up day
    return /quota/i.test(JSON.stringify(data) ?? '')
      ? { ...check, remaining: 0, outcome: 'exhausted' }
      : { ...check, outcome: 'rejected' };
  }
  return {
    ...check,
    outcome: status >= 200 && status < 300 ? 'answered' : 'unavailable',
  };
}

/** openrouteservice, called on a user's own key. */
@Injectable()
export class RoutingServiceClient {
  /**
   * Asks what is left for every use. The service has no endpoint for it, so
   * each check costs one request of that use.
   */
  check(apiKey: string): Promise<RoutingCheck[]> {
    return Promise.all(ROUTING_USES.map((use) => this.probe(use, apiKey)));
  }

  private async probe(use: RoutingUse, apiKey: string): Promise<RoutingCheck> {
    try {
      const response = await axios.request({
        ...PROBES[use],
        baseURL: BASE_URL,
        headers: { Authorization: apiKey },
        timeout: TIMEOUT_MS,
        maxRedirects: 0,
        maxContentLength: 1024 * 1024,
        validateStatus: () => true,
      });
      return readRoutingAnswer(
        use,
        response.status,
        response.headers,
        response.data,
      );
    } catch {
      // Never passed on: an Axios error carries the request, key included
      return {
        use,
        outcome: 'unavailable',
        limit: null,
        remaining: null,
        resetsAt: null,
      };
    }
  }
}
