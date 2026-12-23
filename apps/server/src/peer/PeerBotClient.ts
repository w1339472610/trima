import {
  type BotRemoteAssistant,
  type BotRemotePeer,
  type EnvironmentId,
  makeRemoteAssistantId,
  PEER_LINK_BOT_ASK_ROUTE,
  PEER_LINK_BOT_ROSTER_ROUTE,
  PEER_LINK_BOT_STOP_ROUTE,
  PeerBotAskInput,
  PeerBotAskResult,
  PeerBotRosterResult,
  PeerBotStopInput,
  PeerBotStopResult,
  PeerLinkBotError,
  type PeerLinkError,
  type PeerLinkSummary,
} from "@t3tools/contracts";
import * as Context from "effect/Context";
import * as DateTime from "effect/DateTime";
import * as Duration from "effect/Duration";
import * as Effect from "effect/Effect";
import * as Layer from "effect/Layer";
import * as Option from "effect/Option";
import * as Schema from "effect/Schema";
import type * as Scope from "effect/Scope";
import * as HttpBody from "effect/http/HttpBody";
import * as HttpClient from "effect/http/HttpClient";
import * as HttpClientRequest from "effect/http/HttpClientRequest";

import * as McpInvocationContext from "../mcp/McpInvocationContext.ts";
import * as PeerLinks from "./PeerLinks.ts";

/** Per-peer timeout when reading bot rosters so an offline peer never stalls the list. */
const ROSTER_READ_TIMEOUT = Duration.seconds(4);

const decodeRoster = Schema.decodeUnknownEffect(PeerBotRosterResult);
const decodeAskResult = Schema.decodeUnknownEffect(PeerBotAskResult);
const decodeStopResult = Schema.decodeUnknownEffect(PeerBotStopResult);
const encodeAskInput = Schema.encodeUnknownEffect(PeerBotAskInput);
const encodeStopInput = Schema.encodeUnknownEffect(PeerBotStopInput);
const decodeRefusal = Schema.decodeUnknownOption(Schema.Struct({ error: Schema.String }));

export interface PeerBotRostersSnapshot {
  readonly assistants: ReadonlyArray<BotRemoteAssistant>;
  readonly peers: ReadonlyArray<BotRemotePeer>;
}

const fromLinkError = (error: PeerLinkError, label: string): PeerLinkBotError =>
  new PeerLinkBotError({
    reason:
      error.reason === "unknown_link" ||
      error.reason === "expired" ||
      error.reason === "incompatible"
        ? error.reason
        : "unreachable",
    label,
    message: error.message,
    cause: error,
  });

const fromStatus = (status: number, code: string | undefined, label: string): PeerLinkBotError => {
  if (status === 404 && code === "assistant_not_found") {
    return new PeerLinkBotError({
      reason: "assistant_not_found",
      label,
      message: `${label} 上找不到这个助手。`,
    });
  }
  if (status === 404) {
    return new PeerLinkBotError({
      reason: "incompatible",
      label,
      message: `${label} 的版本还不支持跨机器助手，请升级对端后再试。`,
    });
  }
  if (status === 401 || status === 403) {
    return new PeerLinkBotError({
      reason: "rejected",
      label,
      message:
        code === "linked_environments_off"
          ? `${label} 未开启 Linked environments。`
          : code === "read_only_link"
            ? `与 ${label} 的链接是只读权限，不能委派任务。`
            : `${label} 拒绝了请求，链接可能已在对端撤销。`,
    });
  }
  return new PeerLinkBotError({
    reason: "failed",
    label,
    message: code ? `${label} 返回错误：${code}` : `${label} 返回 HTTP ${status}。`,
  });
};

/**
 * Calls linked peer environments' bot routes (`/api/links/bot/*`) over their existing peer link
 * sessions to discover remote assistants and dispatch/stop remote bot turns.
 */
export class PeerBotClient extends Context.Service<
  PeerBotClient,
  {
    /** Reads every linked peer's local bot roster in parallel; unreachable peers do not fail the call. */
    readonly readRosters: () => Effect.Effect<PeerBotRostersSnapshot>;
    /** Starts or continues a turn on a specific assistant in a linked peer environment. */
    readonly ask: (
      environmentId: EnvironmentId,
      input: PeerBotAskInput,
    ) => Effect.Effect<PeerBotAskResult, PeerLinkBotError>;
    /** Interrupts a running remote bot thread on a linked peer environment. */
    readonly stop: (
      environmentId: EnvironmentId,
      input: PeerBotStopInput,
    ) => Effect.Effect<PeerBotStopResult, PeerLinkBotError>;
  }
>()("t3/peer/PeerBotClient") {}

const make = Effect.gen(function* () {
  const links = yield* PeerLinks.PeerLinks;
  const httpClient = yield* HttpClient.HttpClient;

  const callPeerJson = Effect.fn("PeerBotClient.callPeerJson")(
    function* <A>(input: {
      readonly environmentId: EnvironmentId;
      readonly method: "GET" | "POST";
      readonly route: string;
      readonly body?: unknown;
      readonly timeoutOverride?: Duration.Duration;
      readonly decode: (body: unknown) => Effect.Effect<A, Schema.SchemaError>;
    }): Effect.fn.Return<A, PeerLinkBotError, Scope.Scope> {
      if (!(yield* links.enabled)) {
        return yield* new PeerLinkBotError({
          reason: "disabled",
          label: null,
          message: PeerLinks.LINKED_ENVIRONMENTS_OFF,
        });
      }
      const link = yield* links.get(input.environmentId).pipe(
        Effect.mapError(
          (error) =>
            new PeerLinkBotError({
              reason: "unreachable",
              label: null,
              message: "无法读取互联环境列表。",
              cause: error,
            }),
        ),
      );
      if (Option.isNone(link)) {
        return yield* new PeerLinkBotError({
          reason: "unknown_link",
          label: null,
          message: "该远端环境未链接或已被移除。",
        });
      }
      const { label } = link.value;
      const resolved = yield* links
        .resolve(input.environmentId)
        .pipe(Effect.mapError((error) => fromLinkError(error, label)));
      if (resolved.capabilities.linkBot !== true) {
        return yield* fromStatus(404, undefined, label);
      }
      const timeout = input.timeoutOverride ?? PeerLinks.probeTimeout(resolved.url);
      let request =
        input.method === "GET"
          ? HttpClientRequest.get(`${resolved.url}${input.route}`)
          : HttpClientRequest.post(`${resolved.url}${input.route}`);
      request = request.pipe(
        HttpClientRequest.setHeaders({ authorization: `Bearer ${resolved.token}` }),
      );
      if (input.body !== undefined) {
        request = HttpClientRequest.setBody(request, HttpBody.jsonUnsafe(input.body));
      }
      const response = yield* HttpClient.withScope(httpClient)
        .execute(request)
        .pipe(
          Effect.timeout(timeout),
          Effect.mapError(
            (error) =>
              new PeerLinkBotError({
                reason: "unreachable",
                label,
                message: `${label} 未响应。`,
                cause: error,
              }),
          ),
        );
      if (response.status !== 200) {
        const refusal = yield* response.json.pipe(
          Effect.timeout(timeout),
          Effect.map(decodeRefusal),
          Effect.orElseSucceed(() => Option.none()),
        );
        const failure = fromStatus(response.status, Option.getOrUndefined(refusal)?.error, label);
        yield* links.recordOutcome(input.environmentId, {
          error: failure.reason === "assistant_not_found" ? null : failure.message,
        });
        return yield* failure;
      }
      yield* links.recordOutcome(input.environmentId, { error: null });
      const renewed = Option.flatMap(
        Option.fromNullishOr(response.headers[McpInvocationContext.LINK_EXPIRES_AT_HEADER]),
        DateTime.make,
      );
      if (Option.isSome(renewed)) yield* links.recordExpiry(input.environmentId, renewed.value);
      const rawJson = yield* response.json.pipe(
        Effect.timeout(timeout),
        Effect.mapError(
          (error) =>
            new PeerLinkBotError({
              reason: "unreachable",
              label,
              message: `${label} 响应中断。`,
              cause: error,
            }),
        ),
      );
      return yield* input.decode(rawJson).pipe(
        Effect.mapError(
          (error) =>
            new PeerLinkBotError({
              reason: "incompatible",
              label,
              message: `${label} 返回了无法识别的助手数据。`,
              cause: error,
            }),
        ),
      );
    },
    (effect) => Effect.scoped(effect),
  );

  const readRosters = Effect.fn("PeerBotClient.readRosters")(function* () {
    const enabled = yield* links.enabled.pipe(Effect.orElseSucceed(() => false));
    if (!enabled) {
      return { assistants: [], peers: [] } satisfies PeerBotRostersSnapshot;
    }
    const summaries = yield* links.list.pipe(
      Effect.orElseSucceed((): ReadonlyArray<PeerLinkSummary> => []),
    );
    if (summaries.length === 0) {
      return { assistants: [], peers: [] } satisfies PeerBotRostersSnapshot;
    }
    const results = yield* Effect.forEach(
      summaries,
      (summary) =>
        Effect.gen(function* () {
          if (summary.status === "expired") {
            return {
              assistants: [] as BotRemoteAssistant[],
              peer: {
                environmentId: summary.environmentId,
                label: summary.label,
                status: "expired" as const,
                assistantCount: 0,
                error: "链接已过期",
              } satisfies BotRemotePeer,
            };
          }
          const fetched = yield* callPeerJson({
            environmentId: summary.environmentId,
            method: "GET",
            route: PEER_LINK_BOT_ROSTER_ROUTE,
            timeoutOverride: ROSTER_READ_TIMEOUT,
            decode: decodeRoster,
          }).pipe(Effect.result);
          if (fetched._tag === "Failure") {
            const err = fetched.failure;
            const status =
              err.reason === "expired"
                ? ("expired" as const)
                : err.reason === "incompatible"
                  ? ("incompatible" as const)
                  : ("unreachable" as const);
            return {
              assistants: [] as BotRemoteAssistant[],
              peer: {
                environmentId: summary.environmentId,
                label: summary.label,
                status,
                assistantCount: 0,
                error: err.message,
              } satisfies BotRemotePeer,
            };
          }
          const assistants: BotRemoteAssistant[] = fetched.success.assistants.map((entry) => ({
            id: makeRemoteAssistantId(summary.environmentId, entry.id),
            remoteAssistantId: entry.id,
            environmentId: summary.environmentId,
            environmentLabel: summary.label,
            status: "reachable",
            name: entry.name,
            tagline: entry.tagline,
            ...(entry.avatarInk === undefined ? {} : { avatarInk: entry.avatarInk }),
            ...(entry.avatarShape === undefined ? {} : { avatarShape: entry.avatarShape }),
            ...(entry.avatarEyes === undefined ? {} : { avatarEyes: entry.avatarEyes }),
            ...(entry.avatarEmoji === undefined ? {} : { avatarEmoji: entry.avatarEmoji }),
            ...(entry.avatarImage === undefined ? {} : { avatarImage: entry.avatarImage }),
            canDispatch: entry.canDispatch,
            workspaceRoot: entry.workspaceRoot,
            runtimeMode: entry.runtimeMode,
          }));
          return {
            assistants,
            peer: {
              environmentId: summary.environmentId,
              label: summary.label,
              status: "reachable" as const,
              assistantCount: assistants.length,
            } satisfies BotRemotePeer,
          };
        }),
      { concurrency: "unbounded" },
    );
    return {
      assistants: results.flatMap((item) => item.assistants),
      peers: results.map((item) => item.peer),
    } satisfies PeerBotRostersSnapshot;
  });

  const ask = Effect.fn("PeerBotClient.ask")(function* (
    environmentId: EnvironmentId,
    input: PeerBotAskInput,
  ) {
    const encoded = yield* encodeAskInput(input).pipe(
      Effect.mapError(
        (cause) =>
          new PeerLinkBotError({
            reason: "failed",
            label: null,
            message: "远程助手请求参数无效。",
            cause,
          }),
      ),
    );
    return yield* callPeerJson({
      environmentId,
      method: "POST",
      route: PEER_LINK_BOT_ASK_ROUTE,
      body: encoded,
      decode: decodeAskResult,
    });
  });

  const stop = Effect.fn("PeerBotClient.stop")(function* (
    environmentId: EnvironmentId,
    input: PeerBotStopInput,
  ) {
    const encoded = yield* encodeStopInput(input).pipe(
      Effect.mapError(
        (cause) =>
          new PeerLinkBotError({
            reason: "failed",
            label: null,
            message: "停止远程助手的参数无效。",
            cause,
          }),
      ),
    );
    return yield* callPeerJson({
      environmentId,
      method: "POST",
      route: PEER_LINK_BOT_STOP_ROUTE,
      body: encoded,
      decode: decodeStopResult,
    });
  });

  return {
    readRosters,
    ask,
    stop,
  };
});

export const layer = Layer.effect(PeerBotClient, make);
