import { useAtomValue } from "@effect/atom-react";
import type { ServerProvider, UsageLimitSourceSnapshots } from "@t3tools/contracts";
import { T, useGT } from "gt-react";
import { ChartNoAxesColumnIcon } from "lucide-react";

import { useState } from "react";

import { useDeadlinePassed } from "../../hooks/useDeadline";
import { cn } from "../../lib/utils";
import { useComposerDraftStore } from "../../composerDraftStore";
import { useServerConfigs } from "../../state/entities";
import { useEnvironmentProviders, usePrimaryEnvironmentId } from "../../state/environments";
import { ProviderInstanceIcon } from "../chat/ProviderInstanceIcon";
import { Popover, PopoverPopup, PopoverTrigger } from "../ui/popover";
import { SidebarMenuButton } from "../ui/sidebar";
import {
  resolveUsageGauge,
  USAGE_GAUGE_LOW_PERCENT,
  type UsageGaugeReading,
} from "./usageGauge.logic";
import { usageGaugeTargetAtom } from "./usageGaugeTarget";

const RING_RADIUS = 10;
const RING_LENGTH = 2 * Math.PI * RING_RADIUS;
const EMPTY_PROVIDERS: ReadonlyArray<ServerProvider> = [];
const EMPTY_SOURCES: UsageLimitSourceSnapshots = [];

function providerName(provider: ServerProvider) {
  return provider.displayName ?? provider.driver;
}

function formatReset(resetsAt: number | null) {
  return resetsAt === null
    ? null
    : new Date(resetsAt).toLocaleString(undefined, {
        weekday: "short",
        hour: "numeric",
        minute: "2-digit",
      });
}

function Ring({ reading }: { readonly reading: UsageGaugeReading }) {
  const exhausted = reading.remaining <= 0;
  const low = reading.remaining < USAGE_GAUGE_LOW_PERCENT;
  const filled = exhausted ? RING_LENGTH : (RING_LENGTH * reading.remaining) / 100;
  return (
    <svg viewBox="0 0 24 24" className="size-6" aria-hidden>
      <circle
        cx="12"
        cy="12"
        r={RING_RADIUS}
        fill="none"
        strokeWidth="2.5"
        className="stroke-muted-foreground/25"
      />
      <circle
        cx="12"
        cy="12"
        r={RING_RADIUS}
        fill="none"
        strokeWidth="2.5"
        strokeLinecap="round"
        strokeDasharray={exhausted ? "3 3" : `${filled} ${RING_LENGTH}`}
        transform="rotate(-90 12 12)"
        className={cn(
          exhausted ? "stroke-destructive" : low ? "stroke-warning" : "stroke-foreground/80",
        )}
      />
      {exhausted ? (
        <text x="12" y="16" textAnchor="middle" className="fill-destructive font-bold text-2xs">
          !
        </text>
      ) : null}
    </svg>
  );
}

export function UsageGauge({ onOpenUsage }: { readonly onOpenUsage: () => void }) {
  const gt = useGT();
  const published = useAtomValue(usageGaugeTargetAtom);
  const primaryEnvironmentId = usePrimaryEnvironmentId();
  const stickyProvider = useComposerDraftStore((state) => state.stickyActiveProvider);
  const stickyModel = useComposerDraftStore((state) =>
    state.stickyActiveProvider === null
      ? null
      : (state.stickyModelSelectionByProvider[state.stickyActiveProvider]?.model ?? null),
  );
  const target =
    published ??
    (primaryEnvironmentId === null
      ? null
      : {
          environmentId: primaryEnvironmentId,
          providerInstanceId: stickyProvider,
          model: stickyModel,
        });
  const lastSelected = published === null;
  const providersByEnvironment = useEnvironmentProviders();
  const serverConfigs = useServerConfigs();
  const providers = (target && providersByEnvironment.get(target.environmentId)) || EMPTY_PROVIDERS;
  const sources =
    (target && serverConfigs.get(target.environmentId)?.usageLimitSources) || EMPTY_SOURCES;
  const gaugeAt = (now: number) =>
    resolveUsageGauge(
      target?.providerInstanceId ?? null,
      target?.model ?? null,
      providers,
      sources,
      now,
    );
  const [now, setNow] = useState(() => Date.now());
  const { reading, otherExhausted, nextChangeAt } = gaugeAt(now);
  // A reset that passed (or data read against an older clock) re-reads the clock once.
  if (useDeadlinePassed(nextChangeAt)) setNow(() => Date.now());

  const status = reading
    ? gt`Usage: ${{ provider: providerName(reading.provider) }}, ${{ window: reading.windowLabel }}, ${{ percent: Math.max(0, Math.round(reading.remaining)) }}% left`
    : gt`Usage`;
  const reset = reading ? formatReset(reading.resetsAt) : null;
  const ariaLabel = [
    status,
    reset ? gt`resets ${{ time: reset }}` : null,
    reading && lastSelected ? gt`last selected` : null,
    otherExhausted ? gt`another provider is out of usage` : null,
  ]
    .filter(Boolean)
    .join(", ");

  return (
    <Popover>
      <PopoverTrigger
        openOnHover
        delay={300}
        render={
          <SidebarMenuButton
            size="icon"
            aria-label={ariaLabel}
            onClick={onOpenUsage}
            className="relative"
          />
        }
      >
        {reading ? <Ring reading={reading} /> : <ChartNoAxesColumnIcon className="size-4" />}
        {reading ? (
          <ProviderInstanceIcon
            driverKind={reading.provider.driver}
            displayName={providerName(reading.provider)}
            accentColor={reading.provider.accentColor}
            size="compact"
            className="absolute -right-0.5 -bottom-0.5 size-3.5"
            iconClassName="size-3"
          />
        ) : null}
        {otherExhausted ? (
          <span className="absolute top-1 right-1 size-1.5 rounded-full bg-destructive" />
        ) : null}
      </PopoverTrigger>
      <PopoverPopup side="right" align="end" className="w-64">
        <UsageGaugeCard
          providers={providers}
          sources={sources}
          now={now}
          currentId={reading?.provider.instanceId ?? null}
          lastSelected={lastSelected}
        />
      </PopoverPopup>
    </Popover>
  );
}

function UsageGaugeCard({
  providers,
  sources,
  now,
  currentId,
  lastSelected,
}: {
  readonly providers: ReadonlyArray<ServerProvider>;
  readonly sources: UsageLimitSourceSnapshots;
  readonly now: number;
  readonly currentId: ServerProvider["instanceId"] | null;
  readonly lastSelected: boolean;
}) {
  const readings = providers
    .map(
      (provider) => resolveUsageGauge(provider.instanceId, null, providers, sources, now).reading,
    )
    .filter((reading) => reading !== null)
    .toSorted(
      (a, b) =>
        Number(b.provider.instanceId === currentId) - Number(a.provider.instanceId === currentId),
    );
  if (readings.length === 0) {
    return (
      <p className="text-muted-foreground text-xs">
        <T>No usage limits reported yet. Click to open Usage.</T>
      </p>
    );
  }
  return (
    <ul className="flex flex-col gap-2 text-xs">
      {readings.map((reading) => {
        const reset = formatReset(reading.resetsAt);
        const current = reading.provider.instanceId === currentId;
        return (
          <li key={reading.provider.instanceId} className="flex items-center gap-2">
            <ProviderInstanceIcon
              driverKind={reading.provider.driver}
              displayName={providerName(reading.provider)}
              accentColor={reading.provider.accentColor}
              size="compact"
            />
            <span className="min-w-0 flex-1">
              <span className="block truncate font-medium">
                {providerName(reading.provider)}
                {current && lastSelected ? (
                  <span className="text-muted-foreground font-normal">
                    {" "}
                    <T>(last selected)</T>
                  </span>
                ) : null}
              </span>
              <span className="block truncate text-muted-foreground">
                {reading.windowLabel}
                {reset ? ` · ${reset}` : null}
              </span>
            </span>
            <span
              className={cn(
                "tabular-nums",
                reading.remaining <= 0
                  ? "text-destructive"
                  : reading.remaining < USAGE_GAUGE_LOW_PERCENT && "text-warning",
              )}
            >
              {Math.max(0, Math.round(reading.remaining))}%
            </span>
          </li>
        );
      })}
    </ul>
  );
}
