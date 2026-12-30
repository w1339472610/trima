import { Tabs } from "@base-ui/react/tabs";
import { useAtomRefresh } from "@effect/atom-react";
import { managedCapabilityDenial } from "@t3tools/client-runtime/contract-labels";
import {
  AuthAccessReadScope,
  AuthAccessWriteScope,
  AuthEnvironmentMaintainScope,
  AuthStandardClientScopes,
  type AuthGrantScope,
  type AuthPairingCredentialResult,
  type EnvironmentId,
  type ServerDirectEndpointKind,
} from "@t3tools/contracts";
import { isLocalLoopbackHost } from "@t3tools/shared/hostClassification";
import * as DateTime from "effect/DateTime";
import { T, useGT, useMessages } from "gt-react";
import {
  CheckCircle2Icon,
  ChevronRightIcon,
  CopyIcon,
  MonitorIcon,
  NetworkIcon,
  RefreshCwIcon,
  SmartphoneIcon,
  WifiIcon,
} from "lucide-react";
import { useEffect, useEffectEvent, useRef, useState } from "react";
import { useCopyToClipboard } from "~/hooks/useCopyToClipboard";
import { useDeadlinePassed } from "~/hooks/useDeadline";
import { useNowSecond } from "~/hooks/useNowSecond";
import { randomUUID } from "~/lib/utils";
import { isLocalEnvironmentDisabled } from "~/localEnvironment";
import { authEnvironment } from "~/state/auth";
import { desktopNetworkAccessStateAtom } from "~/state/desktopNetworkAccess";
import { type EnvironmentPresentation, usePrimaryEnvironmentId } from "~/state/environments";
import { useEnvironmentQuery } from "~/state/query";
import { serverEnvironment } from "~/state/server";
import {
  readEnvironmentScope,
  useEnvironmentScope,
  useEnvironmentSessionState,
} from "~/state/session";
import { useAtomCommand } from "~/state/use-atom-command";
import { Badge } from "../ui/badge";
import { Button } from "../ui/button";
import {
  Dialog,
  DialogClose,
  DialogHeader,
  DialogPanel,
  DialogPopup,
  DialogTitle,
} from "../ui/dialog";
import { QRCodeSvg } from "../ui/qr-code";
import { Spinner } from "../ui/spinner";
import { Toggle, ToggleGroup } from "../ui/toggle-group";
import {
  isQrShareableEndpoint,
  isTailscaleHttpsEndpoint,
  missingTailscaleEndpointDescription,
  readOnlyPairingScopes,
  selectPairingEndpoint,
} from "./ConnectionsSettings.logic";
import { resolveDesktopPairingUrl } from "./pairingUrls";
import { useAccessEnvironment } from "./useAccessEnvironment";

export default function ConnectPhoneDialog({
  onClose,
  onManage,
}: {
  onClose: () => void;
  onManage: () => void;
}) {
  const { environment, label } = useAccessEnvironment(null);
  const gt = useGT();
  return (
    <Dialog
      open
      onOpenChange={(open) => {
        if (!open) onClose();
      }}
    >
      <DialogPopup>
        <DialogHeader>
          <DialogTitle>
            <span className="flex items-center gap-2">
              <SmartphoneIcon className="size-5" />
              <T>Connect phone</T>
            </span>
          </DialogTitle>
        </DialogHeader>
        <DialogPanel>
          {environment?.connection.phase === "connected" ? (
            <PhoneAccess key={environment.environmentId} environment={environment} />
          ) : (
            <p>{gt`Connect to an environment first.`}</p>
          )}
        </DialogPanel>
        <div className="flex flex-wrap items-center justify-between gap-2 border-t px-5 py-3 text-xs text-muted-foreground">
          <span className="flex min-w-0 items-center gap-2">
            <MonitorIcon className="size-4 shrink-0" />
            <span className="truncate">{label}</span>
          </span>
          <Button variant="ghost" size="xs" onClick={onManage}>
            <T>Manage devices and access</T>
            <ChevronRightIcon />
          </Button>
        </div>
      </DialogPopup>
    </Dialog>
  );
}

function PhoneAccess({ environment }: { environment: EnvironmentPresentation }) {
  const { environmentId, serverConfig } = environment;
  const gt = useGT();
  const m = useMessages();
  const session = useEnvironmentSessionState(environmentId);
  const canWrite = useEnvironmentScope(environmentId, AuthAccessWriteScope);
  const canMaintain = useEnvironmentScope(environmentId, AuthEnvironmentMaintainScope);
  const primary = usePrimaryEnvironmentId();
  const desktop =
    primary === environmentId && canMaintain && !isLocalEnvironmentDisabled()
      ? window.desktopBridge
      : undefined;
  const network = useEnvironmentQuery(desktop ? desktopNetworkAccessStateAtom : null, m);
  const refreshConfig = useAtomRefresh(
    serverEnvironment.configProjection({ environmentId, input: {} }),
  );
  const [route, setRoute] = useState<ServerDirectEndpointKind>("lan");
  const [restarting, setRestarting] = useState(false);
  const [restartError, setRestartError] = useState(false);
  const denial = managedCapabilityDenial(serverConfig?.managedPolicy, "remoteClients", m);
  const grants = session.data?.authenticated
    ? (session.data.permissions ?? session.data.scopes ?? [])
    : [];
  const standard = AuthStandardClientScopes.filter((s) => grants.includes(s));
  const readOnly = readOnlyPairingScopes.filter((s) => grants.includes(s));
  if (!session.data && session.isPending) return <Spinner />;
  if (denial || !canWrite || !standard.length)
    return (
      <p className="text-sm">
        {denial ?? gt`Your session does not have permission to manage access.`}
      </p>
    );

  const exposure = network.data?.serverExposureState;
  const shareable = network.data?.advertisedEndpoints.filter(isQrShareableEndpoint) ?? [];
  const lanEndpoints =
    exposure?.mode === "network-accessible"
      ? shareable.filter((e) => e.reachability === "lan")
      : [];
  // CGNAT addresses without a running Tailscale daemon are advertised as `vpn`
  // (`private-network`). Fall back to them here so the dialog still produces a
  // QR code via `selectPairingEndpoint` instead of stranding the user.
  const vpnEndpoints =
    exposure?.mode === "network-accessible" ? shareable.filter((e) => e.provider.id === "vpn") : [];
  const tailscaleEndpoints = shareable.filter(
    (e) =>
      e.provider.id === "tailscale" &&
      (isTailscaleHttpsEndpoint(e) || exposure?.mode === "network-accessible"),
  );
  const endpoints =
    route === "lan" ? (lanEndpoints.length > 0 ? lanEndpoints : vpnEndpoints) : tailscaleEndpoints;
  const direct = serverConfig?.directEndpoints?.filter((e) => e.kind === route) ?? [];
  const url = desktop
    ? (endpoints.find(isTailscaleHttpsEndpoint) ?? selectPairingEndpoint(endpoints))?.httpBaseUrl
    : (direct.find((e) => e.httpBaseUrl.startsWith("https://")) ?? direct[0])?.httpBaseUrl;
  const address = url ? parseUrl(url) : null;
  const origin =
    address &&
    ["http:", "https:"].includes(address.protocol) &&
    !isLocalLoopbackHost(address.hostname) &&
    address.hostname !== "0.0.0.0" &&
    address.hostname !== "[::]"
      ? address.origin
      : null;

  const enableNetwork = async () => {
    if (!desktop || !readEnvironmentScope(environmentId, AuthEnvironmentMaintainScope)) return;
    setRestartError(false);
    setRestarting(true);
    try {
      await desktop.setServerExposureMode("network-accessible");
      network.refresh();
    } catch {
      setRestartError(true);
    }
    setRestarting(false);
  };
  const canEnable = desktop && route === "lan" && exposure?.mode === "local-only";
  const missing =
    desktop && network.isPending && !network.data ? (
      <Spinner />
    ) : (
      <div className="flex min-h-52 flex-col items-center justify-center gap-3 text-center text-sm">
        {canEnable ? (
          <>
            <strong>{gt`Enable network access?`}</strong>
            <p className="max-w-xs text-muted-foreground">{gt`Let your other devices connect to Trima over the network. Pair devices to give them access. Trima will restart.`}</p>
            <Button disabled={restarting} onClick={() => void enableNetwork()}>
              {restarting ? gt`Restarting…` : gt`Restart and enable`}
            </Button>
            {restartError && <p role="alert">{gt`Failed to update network exposure.`}</p>}
          </>
        ) : (
          <>
            <p className="max-w-xs text-muted-foreground">
              {network.error ??
                (route === "tailnet"
                  ? desktop && exposure?.mode === "local-only" && !exposure.tailscaleServeEnabled
                    ? missingTailscaleEndpointDescription(exposure, m)
                    : gt`No Tailscale address found. Connect both devices to the same tailnet.`
                  : !desktop && session.data?.auth.policy === "loopback-browser"
                    ? gt`Only this machine can connect. Restart with a non-loopback host for remote pairing.`
                    : gt`No local network address found. Check the network on this computer.`)}
            </p>
            <Button variant="outline" onClick={desktop ? network.refresh : refreshConfig}>
              <RefreshCwIcon />
              <T>Check again</T>
            </Button>
          </>
        )}
      </div>
    );
  return (
    <PhonePairing
      key={JSON.stringify([session.data?.sessionId, standard])}
      environmentId={environmentId}
      origin={origin}
      standard={standard}
      readOnly={readOnly}
      route={route}
      onRoute={setRoute}
      missing={missing}
    />
  );
}

type Preset = "standard" | "read-only";

function PhonePairing({
  environmentId,
  origin,
  standard,
  readOnly,
  route,
  onRoute,
  missing,
}: {
  environmentId: EnvironmentId;
  origin: string | null;
  standard: ReadonlyArray<AuthGrantScope>;
  readOnly: ReadonlyArray<AuthGrantScope>;
  route: ServerDirectEndpointKind;
  onRoute: (route: ServerDirectEndpointKind) => void;
  missing: React.ReactNode;
}) {
  const gt = useGT();
  const m = useMessages();
  const canRead = useEnvironmentScope(environmentId, AuthAccessReadScope);
  const changes = useEnvironmentQuery(
    canRead ? authEnvironment.accessChanges({ environmentId, input: null }) : null,
    m,
  );
  const create = useAtomCommand(authEnvironment.createPairingCredential, { reportFailure: false });
  const revoke = useAtomCommand(authEnvironment.revokePairingLink, { reportFailure: false });
  const [grant, setGrant] = useState<AuthPairingCredentialResult | null>(null);
  const [preset, setPreset] = useState<Preset>("standard");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const disposed = useRef(false);
  const inFlight = useRef(false);
  const active = useRef<string | null>(null);
  const expiresAt = grant ? DateTime.toEpochMillis(grant.expiresAt) : null;
  const expired = useDeadlinePassed(expiresAt);
  const snapshot = changes.data?.type === "snapshot" ? changes.data.payload : null;
  const paired =
    grant?.label && snapshot?.clientSessions.some(({ client }) => client.label === grant.label);
  const listed = grant && snapshot?.pairingLinks.some((link) => link.id === grant.id);
  const [seen, setSeen] = useState<string | null>(null);
  if (grant && listed && seen !== grant.id) setSeen(grant.id);
  const removed = grant && seen === grant.id && listed === false;

  const mint = async (next: Preset) => {
    const scopes = next === "standard" ? standard : readOnly;
    if (
      !scopes.length ||
      !readEnvironmentScope(environmentId, AuthAccessWriteScope) ||
      !scopes.every((scope) => readEnvironmentScope(environmentId, scope))
    ) {
      setError(gt`Your session does not have permission to manage access.`);
      return;
    }
    // The server carries this label into the new session, even if another client pairs concurrently.
    const label = gt`Phone` + " · " + randomUUID().slice(0, 8);
    const result = await create({ environmentId, input: { label, scopes } });
    if (result._tag === "Success") {
      if (disposed.current) {
        await revoke({ environmentId, input: { id: result.value.id } });
        return;
      }
      active.current = result.value.id;
      setGrant(result.value);
    } else {
      setError(gt`Failed to create pairing URL.`);
    }
  };

  const replace = async (next: Preset, options?: { readonly skipRevoke?: boolean }) => {
    if (disposed.current || inFlight.current) return;
    inFlight.current = true;
    setBusy(true);
    setError(null);
    if (active.current && !options?.skipRevoke) {
      const result = await revoke({ environmentId, input: { id: active.current } });
      if (result._tag !== "Success") {
        setError(gt`Failed to revoke pairing link.`);
        inFlight.current = false;
        setBusy(false);
        return;
      }
    }
    active.current = null;
    if (disposed.current) {
      inFlight.current = false;
      return;
    }
    setGrant(null);
    setPreset(next);
    await mint(next);
    inFlight.current = false;
    setBusy(false);
  };

  const start = useEffectEvent(async () => {
    if (disposed.current || inFlight.current || active.current || grant || error) return;
    inFlight.current = true;
    await mint(preset);
    inFlight.current = false;
  });
  const hasRoute = origin !== null;
  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- mints a server-side one-time pairing grant once a reachable route is available
  useEffect(() => {
    if (hasRoute) void start();
  }, [hasRoute]);
  const release = useEffectEvent(() => {
    disposed.current = true;
    if (active.current && !paired) {
      const id = active.current;
      active.current = null;
      void revoke({ environmentId, input: { id } });
    }
  });
  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- revokes the server-side one-time pairing grant on unmount so unused links do not linger
  useEffect(() => {
    disposed.current = false;
    return release;
  }, []);
  if (paired)
    return (
      <div className="flex min-h-56 flex-col items-center justify-center gap-4" role="status">
        <CheckCircle2Icon className="size-10 text-success" />
        <strong>
          <T>Phone connected</T>
        </strong>
        <DialogClose render={<Button />}>
          <T>Done</T>
        </DialogClose>
        <Button
          variant="ghost"
          size="sm"
          onClick={() => void replace(preset, { skipRevoke: true })}
        >
          <T>Connect another phone</T>
        </Button>
      </div>
    );

  const regenerate = (
    <Button
      size="sm"
      variant="outline"
      disabled={busy}
      onClick={() => void replace(preset, { skipRevoke: Boolean(expired || removed) })}
    >
      <RefreshCwIcon />
      <T>Regenerate</T>
    </Button>
  );
  return (
    <Tabs.Root
      value={route}
      onValueChange={(next) => {
        if (next === "lan" || next === "tailnet") onRoute(next);
      }}
    >
      <Tabs.List aria-label={gt`Connection method`} className="grid grid-cols-2 gap-2">
        {(["lan", "tailnet"] as const).map((value) => {
          const Icon = value === "lan" ? WifiIcon : NetworkIcon;
          return (
            <Tabs.Tab
              key={value}
              value={value}
              className="group flex cursor-pointer flex-col gap-1 rounded-xl border px-3 py-2.5 text-start outline-none hover:bg-muted/30 focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring data-active:border-foreground data-active:bg-muted/40 data-active:ring-1 data-active:ring-inset data-active:ring-foreground"
            >
              <span className="flex w-full items-center gap-1.5 text-sm font-semibold">
                <Icon className="size-4 shrink-0" />
                {value === "lan" ? gt`Local network` : "Tailscale"}
                <span className="ms-auto size-3.5 shrink-0 rounded-full border border-foreground/30 group-data-active:border-4 group-data-active:border-foreground" />
              </span>
              <span className="text-xs text-muted-foreground">
                {value === "lan" ? gt`Use the same Wi-Fi or LAN` : gt`Join the same tailnet`}
              </span>
            </Tabs.Tab>
          );
        })}
      </Tabs.List>
      <Tabs.Panel key={route} value={route} className="mt-4 space-y-4">
        {!origin ? (
          missing
        ) : busy || (!grant && !error && !expired && !removed) ? (
          <div className="flex min-h-48 items-center justify-center">
            <Spinner />
          </div>
        ) : error || expired || removed ? (
          <div
            className="flex min-h-48 flex-col items-center justify-center gap-3 text-sm"
            role="status"
          >
            {error ?? gt`This pairing code is no longer valid.`}
            {regenerate}
          </div>
        ) : grant && expiresAt !== null ? (
          <>
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="flex flex-wrap items-center gap-2 text-sm font-medium">
                <T>Waiting for scan</T>
                <Expiry expiresAt={expiresAt} />
              </div>
              {regenerate}
            </div>
            <PairingCode key={grant.id} origin={origin} credential={grant.credential} />
            <div className="flex flex-wrap items-center justify-between gap-2">
              <span className="text-sm font-medium">
                <T>Phone permissions</T>
              </span>
              <ToggleGroup
                aria-label={gt`Permissions`}
                value={[preset]}
                onValueChange={([next]) => {
                  if ((next === "standard" || next === "read-only") && next !== preset)
                    void replace(next);
                }}
              >
                <Toggle value="standard">{gt({
                  context: "standard permission preset",
                })`Standard`}</Toggle>
                <Toggle value="read-only" disabled={!readOnly.length}>
                  <T>Read only</T>
                </Toggle>
              </ToggleGroup>
            </div>
            <p className="text-xs text-muted-foreground">
              {preset === "standard"
                ? gt`Can send messages, edit files and run commands. Keep the code private.`
                : gt`Can view conversations, files and terminal output.`}
            </p>
          </>
        ) : null}
      </Tabs.Panel>
    </Tabs.Root>
  );
}

function Expiry({ expiresAt }: { expiresAt: number }) {
  const gt = useGT();
  const seconds = Math.max(0, Math.floor((expiresAt - useNowSecond()) / 1000));
  const duration = Math.floor(seconds / 60) + ":" + String(seconds % 60).padStart(2, "0");
  return <Badge variant="warning">{gt`Expires in ${{ duration }}`}</Badge>;
}

function PairingCode({ origin, credential }: { origin: string; credential: string }) {
  const gt = useGT();
  const url = resolveDesktopPairingUrl(origin, credential);
  const [fallback, setFallback] = useState<string | null>(null);
  const [copied, setCopied] = useState<string | null>(null);
  const { copyToClipboard, isCopied } = useCopyToClipboard<string>({
    onError: (_, value) => setFallback(value),
    onCopy: (value) => {
      setFallback(null);
      setCopied(value);
    },
  });
  return (
    <div className="flex flex-col items-center gap-4 rounded-xl border border-dashed bg-muted/35 p-4 sm:flex-row">
      <div className="shrink-0 overflow-hidden rounded-xl bg-white shadow-sm">
        <QRCodeSvg
          value={url}
          size={176}
          marginSize={4}
          level="M"
          title={gt`Pairing link. Scan to open on another device`}
        />
      </div>
      <div className="min-w-0 space-y-2 text-center sm:flex-1 sm:text-start">
        <strong className="text-sm">
          <T>Scan with Trima on your phone</T>
        </strong>
        <p className="text-sm text-muted-foreground">
          <T>Open “Add environment”, scan the code, then tap ✓ to confirm.</T>
        </p>
        <div className="select-text wrap-anywhere rounded-lg border bg-background px-2 py-1.5 text-xs">
          {origin}
        </div>
        <div className="flex flex-wrap justify-center gap-1 sm:justify-start">
          <Button size="xs" variant="outline" onClick={() => copyToClipboard(url, url)}>
            <CopyIcon />
            {isCopied && copied === url ? gt`Copied` : gt`Copy link`}
          </Button>
          <Button size="xs" variant="ghost" onClick={() => copyToClipboard(credential, credential)}>
            {isCopied && copied === credential ? gt`Copied` : gt`Copy code only`}
          </Button>
        </div>
        {fallback && <code className="block select-all wrap-anywhere text-xs">{fallback}</code>}
      </div>
    </div>
  );
}

function parseUrl(value: string): URL | null {
  try {
    return new URL(value);
  } catch {
    return null;
  }
}
