import {
  PEER_LINK_BOT_ASK_ROUTE,
  PEER_LINK_BOT_ROSTER_ROUTE,
  PEER_LINK_BOT_STOP_ROUTE,
  PeerBotAskInput,
  PeerBotAskResult,
  PeerBotRosterResult,
  PeerBotStopInput,
  PeerBotStopResult,
  type OrchestrationV2LinkOrigin,
} from "@t3tools/contracts";
import * as DateTime from "effect/DateTime";
import * as Effect from "effect/Effect";
import * as Layer from "effect/Layer";
import * as Schema from "effect/Schema";
import { HttpRouter, HttpServerRequest, HttpServerResponse } from "effect/http";

import * as EnvironmentAuth from "../auth/EnvironmentAuth.ts";
import * as Bot from "../bot/Bot.ts";
import * as McpInvocationContext from "../mcp/McpInvocationContext.ts";
import * as ServerSettings from "../serverSettings.ts";

const NO_STORE = { "cache-control": "no-store" };

const decodeAskInput = Schema.decodeUnknownEffect(PeerBotAskInput);
const decodeStopInput = Schema.decodeUnknownEffect(PeerBotStopInput);
const encodeRosterResult = Schema.encodeUnknownEffect(PeerBotRosterResult);
const encodeAskResult = Schema.encodeUnknownEffect(PeerBotAskResult);
const encodeStopResult = Schema.encodeUnknownEffect(PeerBotStopResult);

const refusal = (status: number, error: string) =>
  HttpServerResponse.jsonUnsafe({ error }, { status, headers: NO_STORE });

const withLinkExpiry = (
  response: HttpServerResponse.HttpServerResponse,
  linkExpiresAt: DateTime.Utc | undefined,
) =>
  linkExpiresAt === undefined
    ? response
    : HttpServerResponse.setHeader(
        response,
        McpInvocationContext.LINK_EXPIRES_AT_HEADER,
        DateTime.formatIso(linkExpiresAt),
      );

/**
 * Admits a peer link's session for `/api/links/bot/*`, matching `linkThreadHttp.ts`:
 * no browser origin, valid peer-link bearer token, and Linked environments enabled here.
 */
const admitLink = Effect.gen(function* () {
  const request = yield* HttpServerRequest.HttpServerRequest;
  if (request.headers.origin !== undefined) return refusal(403, "origin_not_allowed");
  const auth = yield* EnvironmentAuth.EnvironmentAuth;
  const settings = yield* ServerSettings.ServerSettingsService;
  const linksEnabled = yield* settings.getSettings.pipe(
    Effect.map((current) => current.linkedEnvironmentsEnabled),
    Effect.orElseSucceed(() => false),
  );
  const client = yield* auth.authenticateMcpClient(request).pipe(Effect.option);
  if (client._tag === "None") return refusal(401, "unauthorized");
  if (!client.value.peerLink) return refusal(403, "not_a_link_session");
  if (!linksEnabled) return refusal(403, "linked_environments_off");
  const linkOrigin: OrchestrationV2LinkOrigin = {
    sessionId: client.value.sessionId,
    label: client.value.label,
    access: client.value.access,
  };
  return {
    request,
    client: client.value,
    linkOrigin,
  };
});

/** Lists only this environment's local assistants (never recurses to other peers). */
const rosterRoute = HttpRouter.add(
  "GET",
  PEER_LINK_BOT_ROSTER_ROUTE,
  Effect.gen(function* () {
    const admitted = yield* admitLink;
    if (HttpServerResponse.isHttpServerResponse(admitted)) return admitted;
    const bot = yield* Bot.Bot;
    const assistants = yield* bot.getLocalRoster();
    const body = yield* encodeRosterResult({ assistants }).pipe(Effect.option);
    if (body._tag === "None") return refusal(500, "roster_encode_failed");
    return withLinkExpiry(
      HttpServerResponse.jsonUnsafe(body.value, { headers: NO_STORE }),
      admitted.client.linkExpiresAt,
    );
  }),
);

/** Starts or continues a turn on one of this environment's local assistants for a peer. */
const askRoute = HttpRouter.add(
  "POST",
  PEER_LINK_BOT_ASK_ROUTE,
  Effect.gen(function* () {
    const admitted = yield* admitLink;
    if (HttpServerResponse.isHttpServerResponse(admitted)) return admitted;
    if (admitted.client.access === "read-only") {
      return refusal(403, "read_only_link");
    }
    const rawBody = yield* admitted.request.json.pipe(Effect.option);
    if (rawBody._tag === "None") return refusal(400, "invalid_request");
    const parsed = yield* decodeAskInput(rawBody.value).pipe(Effect.option);
    if (parsed._tag === "None") return refusal(400, "invalid_request");
    const bot = yield* Bot.Bot;
    const result = yield* bot
      .runRemoteAsk({
        ...parsed.value,
        linkOrigin: admitted.linkOrigin,
      })
      .pipe(Effect.result);
    if (result._tag === "Failure") {
      const msg = result.failure.message;
      const status = msg.includes("找不到") ? 404 : 400;
      const code = status === 404 ? "assistant_not_found" : msg;
      return refusal(status, code);
    }
    const encoded = yield* encodeAskResult(result.success).pipe(Effect.option);
    if (encoded._tag === "None") return refusal(500, "ask_encode_failed");
    return withLinkExpiry(
      HttpServerResponse.jsonUnsafe(encoded.value, { headers: NO_STORE }),
      admitted.client.linkExpiresAt,
    );
  }),
);

/** Interrupts a running remote bot thread on this environment. */
const stopRoute = HttpRouter.add(
  "POST",
  PEER_LINK_BOT_STOP_ROUTE,
  Effect.gen(function* () {
    const admitted = yield* admitLink;
    if (HttpServerResponse.isHttpServerResponse(admitted)) return admitted;
    if (admitted.client.access === "read-only") {
      return refusal(403, "read_only_link");
    }
    const rawBody = yield* admitted.request.json.pipe(Effect.option);
    if (rawBody._tag === "None") return refusal(400, "invalid_request");
    const parsed = yield* decodeStopInput(rawBody.value).pipe(Effect.option);
    if (parsed._tag === "None") return refusal(400, "invalid_request");
    const bot = yield* Bot.Bot;
    const result = yield* bot
      .stopRemoteAsk({
        ...parsed.value,
        linkOrigin: admitted.linkOrigin,
      })
      .pipe(Effect.result);
    if (result._tag === "Failure") {
      return refusal(403, result.failure.message);
    }
    const encoded = yield* encodeStopResult(result.success).pipe(Effect.option);
    if (encoded._tag === "None") return refusal(500, "stop_encode_failed");
    return withLinkExpiry(
      HttpServerResponse.jsonUnsafe(encoded.value, { headers: NO_STORE }),
      admitted.client.linkExpiresAt,
    );
  }),
);

export const layer = Layer.mergeAll(rosterRoute, askRoute, stopRoute);
