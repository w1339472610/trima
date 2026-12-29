import type { BotLibraryDoc, EnvironmentId } from "@t3tools/contracts";
import { useEffect, useEffectEvent, useRef, useState } from "react";

import { serverEnvironment } from "~/state/server";
import { useAtomCommand } from "~/state/use-atom-command";

interface CachedDocs {
  readonly environmentId: EnvironmentId | null;
  readonly docs: ReadonlyArray<BotLibraryDoc>;
}

const EMPTY_DOCS: ReadonlyArray<BotLibraryDoc> = [];

/**
 * Loads recent library documents for the `@` mention picker.
 * Preloads once when an environment is active and refreshes each time the `@` picker opens
 * so newly created or recently opened documents appear right away without flicker.
 */
export function useMentionDocs(
  environmentId: EnvironmentId | null,
  pickerActive: boolean,
): ReadonlyArray<BotLibraryDoc> {
  const runList = useAtomCommand(serverEnvironment.botLibraryList, {
    label: "load recent library docs for mention",
    reportFailure: false,
  });
  const [cached, setCached] = useState<CachedDocs>({
    environmentId: null,
    docs: EMPTY_DOCS,
  });
  const requestSeqRef = useRef(0);
  const loadedEnvRef = useRef<EnvironmentId | null>(null);
  const wasActiveRef = useRef(false);

  const loadDocs = useEffectEvent((targetEnvId: EnvironmentId) => {
    const seq = (requestSeqRef.current += 1);
    void runList({ environmentId: targetEnvId, input: {} }).then((result) => {
      if (requestSeqRef.current !== seq) return;
      if (result._tag === "Success") {
        setCached({ environmentId: targetEnvId, docs: result.value.docs });
      }
    });
  });

  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- fetches recent library documents from the server RPC when the environment binds or the `@` picker opens
  useEffect(() => {
    const opening = pickerActive && !wasActiveRef.current;
    wasActiveRef.current = pickerActive;
    if (environmentId === null) {
      loadedEnvRef.current = null;
      requestSeqRef.current += 1;
      return;
    }
    const envChanged = loadedEnvRef.current !== environmentId;
    if (envChanged || opening) {
      loadedEnvRef.current = environmentId;
      loadDocs(environmentId);
    }
  }, [environmentId, pickerActive]);

  return cached.environmentId === environmentId ? cached.docs : EMPTY_DOCS;
}
