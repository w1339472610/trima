import type { EnvironmentId } from "@t3tools/contracts";
import { useSyncExternalStore } from "react";

import type { SpaceGroupScope } from "./SpaceGroupDrawer";

interface SpaceFilterState {
  readonly scope: SpaceGroupScope;
  readonly environmentId: EnvironmentId | null;
}

let state: SpaceFilterState = {
  scope: "all",
  environmentId: null,
};

const listeners = new Set<() => void>();

function emit() {
  for (const listener of listeners) listener();
}

export function setSpaceScope(scope: SpaceGroupScope) {
  if (state.scope === scope) return;
  state = { ...state, scope };
  emit();
}

export function setSpaceEnvironmentId(environmentId: EnvironmentId | null) {
  if (state.environmentId === environmentId) return;
  state = { ...state, environmentId };
  emit();
}

function subscribe(listener: () => void) {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}

function getSnapshot(): SpaceFilterState {
  return state;
}

export function useSpaceFilter(): SpaceFilterState {
  return useSyncExternalStore(subscribe, getSnapshot, getSnapshot);
}
