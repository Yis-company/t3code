import type { EnvironmentId, ProviderInstanceId } from "@t3tools/contracts";
import { Atom } from "effect/reactivity";

import { appAtomRegistry } from "../../rpc/atomRegistry";

export interface UsageGaugeTarget {
  readonly environmentId: EnvironmentId;
  readonly providerInstanceId: ProviderInstanceId | null;
  readonly model: string | null;
}

/** The open composer's provider and model, published by the chat view for the rail's gauge. */
export const usageGaugeTargetAtom = Atom.make<UsageGaugeTarget | null>(null).pipe(
  Atom.keepAlive,
  Atom.withLabel("usage-gauge-target"),
);

export function publishUsageGaugeTarget(target: UsageGaugeTarget) {
  const current = appAtomRegistry.get(usageGaugeTargetAtom);
  if (
    current?.environmentId === target.environmentId &&
    current.providerInstanceId === target.providerInstanceId &&
    current.model === target.model
  ) {
    return () => clearUsageGaugeTarget(current);
  }
  appAtomRegistry.set(usageGaugeTargetAtom, target);
  return () => clearUsageGaugeTarget(target);
}

function clearUsageGaugeTarget(owner: UsageGaugeTarget) {
  if (appAtomRegistry.get(usageGaugeTargetAtom) === owner) {
    appAtomRegistry.set(usageGaugeTargetAtom, null);
  }
}
