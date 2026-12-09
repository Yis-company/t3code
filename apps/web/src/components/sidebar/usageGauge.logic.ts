import type {
  ProviderInstanceId,
  ServerProvider,
  UsageLimitSourceSnapshots,
} from "@t3tools/contracts";
import { exhaustedUsageWindow, remainingPercent } from "@t3tools/shared/usageLimits";

import { nextPoolReset, resolveThreadDetailsLimits } from "../chat/ThreadDetailsUsage.logic";

export const USAGE_GAUGE_LOW_PERCENT = 20;

export interface UsageGaugeReading {
  readonly provider: ServerProvider;
  /** Share of the tightest current window still available, 0–100. */
  readonly remaining: number;
  readonly windowLabel: string;
  readonly resetsAt: number | null;
}

export interface UsageGauge {
  readonly reading: UsageGaugeReading | null;
  /** Another provider in the environment has a current window used up. */
  readonly otherExhausted: boolean;
  /** When the gauge next needs recomputing: the earliest reset still ahead. */
  readonly nextChangeAt: number | null;
}

function parseReset(resetsAt: string | undefined): number | null {
  if (resetsAt === undefined) return null;
  const at = Date.parse(resetsAt);
  return Number.isFinite(at) ? at : null;
}

/**
 * The rail's usage gauge: the tightest current window of the provider and model the composer
 * would use (pooled logins included, as the thread details show them), plus whether any other
 * provider is used up. Windows past their reset are skipped, so a stale snapshot never warns.
 */
export function resolveUsageGauge(
  instanceId: ProviderInstanceId | null,
  model: string | null,
  providers: readonly ServerProvider[],
  sources: UsageLimitSourceSnapshots,
  now: number,
): UsageGauge {
  const provider = providers.find((entry) => entry.instanceId === instanceId);
  const resolved = provider
    ? resolveThreadDetailsLimits(provider.instanceId, model, providers, sources, now)
    : null;
  const windows =
    resolved === null
      ? []
      : resolved.kind === "instance"
        ? resolved.limits.windows
            .filter(
              (window) =>
                model === null || window.modelIds === undefined || window.modelIds.includes(model),
            )
            .map((window) => ({
              remaining: remainingPercent(window),
              label: window.label,
              resetsAt: parseReset(window.resetsAt),
            }))
        : resolved.windows.map((window) => ({
            remaining: window.remainingPercent,
            label: window.label,
            resetsAt: nextPoolReset(window, now)?.at ?? null,
          }));
  const current = windows.filter((window) => window.resetsAt === null || window.resetsAt > now);
  const tightest = current.reduce<(typeof current)[number] | null>(
    (lowest, window) => (lowest === null || window.remaining < lowest.remaining ? window : lowest),
    null,
  );

  const others = providers.filter((entry) => entry.instanceId !== instanceId);
  const otherResets = others.flatMap((entry) =>
    exhaustedUsageWindow(entry, now) === undefined
      ? []
      : (entry.usageLimits?.windows ?? []).flatMap((window) => {
          const at = parseReset(window.resetsAt);
          return at !== null && at > now ? [at] : [];
        }),
  );
  const resets = [...current.flatMap((window) => window.resetsAt ?? []), ...otherResets];

  return {
    reading:
      provider && tightest
        ? {
            provider,
            remaining: tightest.remaining,
            windowLabel: tightest.label,
            resetsAt: tightest.resetsAt,
          }
        : null,
    otherExhausted: others.some((entry) => exhaustedUsageWindow(entry, now) !== undefined),
    nextChangeAt: resets.length === 0 ? null : Math.min(...resets),
  };
}
