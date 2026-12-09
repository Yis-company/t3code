import {
  ProviderDriverKind,
  ProviderInstanceId,
  type ServerProvider,
  type ServerProviderUsageWindow,
} from "@t3tools/contracts";
import { describe, expect, it } from "vite-plus/test";

import { resolveUsageGauge } from "./usageGauge.logic";

const now = Date.parse("2026-12-08T12:00:00.000Z");
const later = "2026-12-11T12:00:00.000Z";
const past = "2026-12-08T11:00:00.000Z";

function window(
  id: string,
  usedPercent: number,
  resetsAt: string,
  extra: Partial<ServerProviderUsageWindow> = {},
): ServerProviderUsageWindow {
  return { id, kind: "weekly", label: id, usedPercent, resetsAt, ...extra };
}

function provider(id: string, windows: ServerProviderUsageWindow[]): ServerProvider {
  return {
    instanceId: ProviderInstanceId.make(id),
    driver: ProviderDriverKind.make(id),
    enabled: true,
    installed: true,
    version: null,
    status: "ready",
    auth: { status: "authenticated" },
    checkedAt: past,
    models: [],
    slashCommands: [],
    skills: [],
    usageLimits: { checkedAt: past, windows },
  } as ServerProvider;
}

const gauge = (instance: string | null, providers: ServerProvider[], model: string | null = null) =>
  resolveUsageGauge(
    instance === null ? null : ProviderInstanceId.make(instance),
    model,
    providers,
    [],
    now,
  );

describe("resolveUsageGauge", () => {
  it("shows the selected provider's tightest current window, ignoring expired ones", () => {
    const claude = provider("claudeAgent", [
      window("Weekly", 59, later),
      window("Session", 20, later),
      window("Expired", 99, past),
    ]);
    const result = gauge("claudeAgent", [claude, provider("codex", [window("Weekly", 94, later)])]);

    expect(result.reading?.remaining).toBe(41);
    expect(result.reading?.windowLabel).toBe("Weekly");
    expect(result.otherExhausted).toBe(false);
    expect(result.nextChangeAt).toBe(Date.parse(later));
  });

  it("keeps another provider out of the ring, flagging it only once exhausted", () => {
    const providers = [
      provider("claudeAgent", [window("Weekly", 10, later)]),
      provider("codex", [window("Weekly", 100, "2026-12-09T12:00:00.000Z")]),
      provider("cursor", [window("Monthly", 100, past)]),
    ];
    const result = gauge("claudeAgent", providers);

    expect(result.reading?.provider.instanceId).toBe("claudeAgent");
    expect(result.reading?.remaining).toBe(90);
    expect(result.otherExhausted).toBe(true);
    // The exhausted provider's reset clears the dot, so it is the next change.
    expect(result.nextChangeAt).toBe(Date.parse("2026-12-09T12:00:00.000Z"));
  });

  it("only counts windows that apply to the selected model", () => {
    const providers = [
      provider("codex", [
        window("All models", 30, later),
        window("Mini", 95, later, { modelIds: ["gpt-mini"] }),
      ]),
    ];

    expect(gauge("codex", providers, "gpt-large").reading?.remaining).toBe(70);
    expect(gauge("codex", providers, "gpt-mini").reading?.remaining).toBe(5);
  });

  it("has no reading without a selection or without limits", () => {
    const providers = [provider("claudeAgent", []), provider("codex", [window("W", 50, later)])];

    expect(gauge(null, providers).reading).toBeNull();
    expect(gauge("claudeAgent", providers).reading).toBeNull();
  });
});
