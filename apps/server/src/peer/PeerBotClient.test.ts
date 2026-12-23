import * as NodeHttpServer from "@effect/platform-node/NodeHttpServer";
import {
  BotError,
  makeRemoteAssistantId,
  PEER_LINK_BOT_ROSTER_ROUTE,
  ProjectId,
  RunId,
  ThreadId,
} from "@t3tools/contracts";
import { expect, it } from "@effect/vitest";
import * as Context from "effect/Context";
import * as Effect from "effect/Effect";
import * as Layer from "effect/Layer";
import * as FetchHttpClient from "effect/http/FetchHttpClient";
import * as HttpClient from "effect/http/HttpClient";
import * as HttpClientRequest from "effect/http/HttpClientRequest";

import * as Bot from "../bot/Bot.ts";
import * as LinkBotHttp from "./linkBotHttp.ts";
import * as PeerBotClient from "./PeerBotClient.ts";
import * as PeerLinks from "./PeerLinks.ts";
import { descriptorOf, layerLinkingEnvironment, linkTo, servePeer } from "./PeerLinks.testkit.ts";

const laptop = descriptorOf("environment-laptop", "Laptop");
const box = descriptorOf("environment-box", "Box", { linkBot: true, linkThreadStream: true });
const oldBox = descriptorOf("environment-old", "OldBox", { linkThreadStream: true });

const serveBoxWithBot = (options?: { readonly failAsk?: string }) =>
  Effect.gen(function* () {
    const asked: Array<{
      readonly assistantId: string;
      readonly prompt: string;
      readonly threadId?: string | undefined;
      readonly access?: string | undefined;
    }> = [];
    const stopped: Array<{ readonly threadId: string }> = [];
    const botLayer = Layer.mock(Bot.Bot)({
      getLocalRoster: () =>
        Effect.succeed([
          {
            id: "ops",
            name: "运维助手",
            tagline: "管理 Linux 服务器与部署",
            canDispatch: false,
            workspaceRoot: "/srv/app",
            runtimeMode: "full-access",
          },
        ]),
      runRemoteAsk: (input) => {
        if (options?.failAsk !== undefined) {
          return Effect.fail(new BotError({ message: options.failAsk }));
        }
        asked.push({
          assistantId: input.assistantId,
          prompt: input.prompt,
          threadId: input.threadId,
          access: input.linkOrigin.access,
        });
        return Effect.succeed({
          threadId: input.threadId ?? ThreadId.make("thread:remote-ops-1"),
          projectId: ProjectId.make("project:remote-ops"),
          runId: RunId.make("run:remote-ops-1"),
          afterSequence: 0,
        });
      },
      stopRemoteAsk: (input) => {
        stopped.push({ threadId: input.threadId });
        return Effect.succeed({ stopped: true });
      },
    });
    const peer = yield* servePeer(box, Layer.empty, LinkBotHttp.layer).pipe(
      Effect.provide(botLayer),
    );
    return { ...peer, asked, stopped };
  });

const makeLaptop = Effect.gen(function* () {
  const linking = yield* layerLinkingEnvironment(laptop).pipe(Layer.build);
  const clientCtx = yield* PeerBotClient.layer.pipe(
    Layer.provide(Layer.succeedContext(linking)),
    Layer.provide(FetchHttpClient.layer),
    Layer.build,
  );
  return {
    links: Context.get(linking, PeerLinks.PeerLinks),
    client: Context.get(clientCtx, PeerBotClient.PeerBotClient),
  };
});

it.effect("discovers remote bots from a linked peer", () =>
  Effect.scoped(
    Effect.gen(function* () {
      const peerBox = yield* serveBoxWithBot();
      const a = yield* makeLaptop;
      yield* linkTo(a.links, peerBox, "auto");

      const rosters = yield* a.client.readRosters();

      expect(rosters.assistants).toHaveLength(1);
      expect(rosters.assistants[0]).toMatchObject({
        id: makeRemoteAssistantId(box.environmentId, "ops"),
        remoteAssistantId: "ops",
        environmentId: box.environmentId,
        environmentLabel: "Box",
        status: "reachable",
        name: "运维助手",
        workspaceRoot: "/srv/app",
      });
      expect(rosters.peers).toEqual([
        expect.objectContaining({
          environmentId: box.environmentId,
          status: "reachable",
          assistantCount: 1,
        }),
      ]);
    }),
  ).pipe(Effect.provide(NodeHttpServer.layerTest)),
);

it.effect("marks a peer without linkBot capability as incompatible without failing", () =>
  Effect.scoped(
    Effect.gen(function* () {
      const peerOld = yield* servePeer(oldBox, Layer.empty);
      const a = yield* makeLaptop;
      yield* linkTo(a.links, peerOld, "auto");

      const rosters = yield* a.client.readRosters();

      expect(rosters.assistants).toHaveLength(0);
      expect(rosters.peers).toEqual([
        expect.objectContaining({
          environmentId: oldBox.environmentId,
          status: "incompatible",
          assistantCount: 0,
        }),
      ]);
    }),
  ).pipe(Effect.provide(NodeHttpServer.layerTest)),
);

it.effect("dispatches ask and stop to a linked peer bot, and rejects read-only links", () =>
  Effect.scoped(
    Effect.gen(function* () {
      const peerBox = yield* serveBoxWithBot();
      const a = yield* makeLaptop;
      yield* linkTo(a.links, peerBox, "auto");

      const asked = yield* a.client.ask(box.environmentId, {
        assistantId: "ops",
        prompt: "检查一下磁盘空间",
      });
      const stopped = yield* a.client.stop(box.environmentId, {
        threadId: asked.threadId,
        runId: asked.runId,
      });

      expect(asked.threadId).toBe("thread:remote-ops-1");
      expect(stopped.stopped).toBe(true);
      expect(peerBox.asked).toEqual([
        {
          assistantId: "ops",
          prompt: "检查一下磁盘空间",
          threadId: undefined,
          access: "auto",
        },
      ]);
      expect(peerBox.stopped).toEqual([{ threadId: "thread:remote-ops-1" }]);

      // Read-only link can read roster, but cannot ask.
      const readOnlyLaptop = yield* makeLaptop;
      yield* linkTo(readOnlyLaptop.links, peerBox, "read-only");
      const roster = yield* readOnlyLaptop.client.readRosters();
      expect(roster.assistants).toHaveLength(1);
      const readOnlyFailure = yield* readOnlyLaptop.client
        .ask(box.environmentId, { assistantId: "ops", prompt: "hello" })
        .pipe(Effect.flip);
      expect(readOnlyFailure.reason).toBe("rejected");
    }),
  ).pipe(Effect.provide(NodeHttpServer.layerTest)),
);

it.effect("refuses browser-origin requests to /api/links/bot/roster", () =>
  Effect.scoped(
    Effect.gen(function* () {
      const peerBox = yield* serveBoxWithBot();
      const status = yield* HttpClient.execute(
        HttpClientRequest.get(`${peerBox.url}${PEER_LINK_BOT_ROSTER_ROUTE}`).pipe(
          HttpClientRequest.setHeaders({ origin: "https://evil.example" }),
        ),
      ).pipe(
        Effect.map((response) => response.status),
        Effect.provide(FetchHttpClient.layer),
      );
      expect(status).toBe(403);
    }),
  ).pipe(Effect.provide(NodeHttpServer.layerTest)),
);
