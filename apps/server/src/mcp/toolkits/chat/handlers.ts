import { BotError, OrchestratorMcpFailure } from "@t3tools/contracts";
import * as Effect from "effect/Effect";

import * as Bot from "../../../bot/Bot.ts";
import * as McpInvocationContext from "../../McpInvocationContext.ts";
import * as McpToolAccess from "../../McpToolAccess.ts";
import { ChatToolkit } from "./tools.ts";

const toFailure = (error: BotError) =>
  new OrchestratorMcpFailure({ code: "invalid_request", message: error.message });

/** The calling thread is who speaks; a client signed in from outside a thread is no one. */
const speaker = McpInvocationContext.McpInvocationContext.pipe(
  Effect.filterOrFail(
    (scope) => scope.thread !== undefined,
    () =>
      new OrchestratorMcpFailure({
        code: "thread_credential_required",
        message: "This tool speaks for an assistant in a space, so it needs an agent thread.",
      }),
  ),
  Effect.map((scope) => scope.thread?.threadId ?? ""),
);

const speaks = <P, R>(
  handle: (threadId: string, params: P) => Effect.Effect<string, BotError, R>,
) =>
  McpToolAccess.reads((params: P) =>
    Effect.flatMap(speaker, (threadId) =>
      handle(threadId, params).pipe(Effect.mapError(toFailure)),
    ),
  );

export const layer = McpToolAccess.toLayer(ChatToolkit, {
  chat_reply: speaks((threadId, { text }) =>
    Effect.flatMap(Bot.Bot, (bot) => bot.reply(threadId, text)),
  ),
  chat_report: speaks((threadId, { text, wakeRequester }) =>
    Effect.flatMap(Bot.Bot, (bot) => bot.reportTask(threadId, text, wakeRequester)),
  ),
  chat_card: speaks((threadId, { title, options }) =>
    Effect.flatMap(Bot.Bot, (bot) => bot.postCard(threadId, title, options)),
  ),
  chat_search: speaks((threadId, { query, limit }) =>
    Effect.flatMap(Bot.Bot, (bot) => bot.searchHistory(threadId, query, limit)),
  ),
  chat_start_task: speaks((threadId, input) =>
    Effect.flatMap(Bot.Bot, (bot) => bot.startTask(threadId, input)),
  ),
  chat_tell_task: speaks((threadId, { task, text }) =>
    Effect.flatMap(Bot.Bot, (bot) => bot.tellTask(threadId, task, text)),
  ),
  chat_stop: speaks((threadId, { task }) =>
    Effect.flatMap(Bot.Bot, (bot) => bot.stopTask(threadId, task)),
  ),
  chat_retry: speaks((threadId, { task }) =>
    Effect.flatMap(Bot.Bot, (bot) => bot.retryTask(threadId, task)),
  ),
  chat_archive_task: speaks((threadId, input) =>
    Effect.flatMap(Bot.Bot, (bot) => bot.archiveTasksFromThread(threadId, input)),
  ),
  chat_tasks: speaks((threadId, { filter }) =>
    Effect.flatMap(Bot.Bot, (bot) => bot.tasksText(threadId, filter)),
  ),
  chat_history: speaks((threadId, { channel, topic, limit }) =>
    Effect.flatMap(Bot.Bot, (bot) => bot.historyText(threadId, channel, limit, topic)),
  ),
  rules_add: speaks((threadId, { rule }) =>
    Effect.flatMap(Bot.Bot, (bot) => bot.addRule(threadId, rule)),
  ),
  rules_remove: speaks((threadId, { index }) =>
    Effect.flatMap(Bot.Bot, (bot) => bot.removeRule(threadId, index)),
  ),
  memory_read: speaks((threadId) => Effect.flatMap(Bot.Bot, (bot) => bot.readMemory(threadId))),
  memory_add: speaks((threadId, { kind, text }) =>
    Effect.flatMap(Bot.Bot, (bot) => bot.addMemory(threadId, kind, text)),
  ),
  memory_forget: speaks((threadId, { match }) =>
    Effect.flatMap(Bot.Bot, (bot) => bot.forgetMemory(threadId, match)),
  ),
  chat_assistants: speaks((threadId) =>
    Effect.flatMap(Bot.Bot, (bot) => bot.assistantsText(threadId)),
  ),
  chat_save_assistant: speaks((threadId, input) =>
    Effect.flatMap(Bot.Bot, (bot) =>
      bot.saveAssistantFromThread(threadId, {
        id: input.id,
        name: input.name,
        tagline: input.tagline ?? "",
        job: input.job ?? "",
        ...(input.ways !== undefined && input.ways.length > 0 ? { ways: input.ways } : {}),
        ...(input.rules !== undefined && input.rules.length > 0 ? { rules: input.rules } : {}),
        ...(input.needs !== undefined && input.needs !== "" ? { needs: input.needs } : {}),
        ...(input.maxConcurrency !== undefined ? { maxConcurrency: input.maxConcurrency } : {}),
        ...(input.memoryEnabled !== undefined ? { memoryEnabled: input.memoryEnabled } : {}),
        canDispatch: input.canDispatch ?? false,
        workspaceRoot: input.workspaceRoot ?? "",
        modelSelection: input.modelSelection ?? null,
        runtimeMode: input.runtimeMode ?? "approval-required",
      }),
    ),
  ),
  chat_delete_assistant: speaks((threadId, { id }) =>
    Effect.flatMap(Bot.Bot, (bot) => bot.deleteAssistantFromThread(threadId, id)),
  ),
  chat_create_channel: speaks((threadId, { name }) =>
    Effect.flatMap(Bot.Bot, (bot) => bot.createChannelFromThread(threadId, name)),
  ),
  chat_channels: speaks((threadId) => Effect.flatMap(Bot.Bot, (bot) => bot.channelsText(threadId))),
  chat_mention: speaks((threadId, input) =>
    Effect.flatMap(Bot.Bot, (bot) => bot.mentionAssistant(threadId, input)),
  ),
  chat_post: speaks((threadId, input) =>
    Effect.flatMap(Bot.Bot, (bot) => bot.postToChannel(threadId, input)),
  ),
  chat_update_channel_notice: speaks((threadId, input) =>
    Effect.flatMap(Bot.Bot, (bot) => bot.updateChannelNoticeFromThread(threadId, input)),
  ),
  chat_routines: speaks((threadId) => Effect.flatMap(Bot.Bot, (bot) => bot.routinesText(threadId))),
  chat_save_routine: speaks((threadId, input) =>
    Effect.flatMap(Bot.Bot, (bot) => bot.saveRoutineFromThread(threadId, input)),
  ),
  chat_delete_routine: speaks((threadId, { routine }) =>
    Effect.flatMap(Bot.Bot, (bot) => bot.deleteRoutineFromThread(threadId, routine)),
  ),
  chat_doc_comments: speaks((threadId, { doc }) =>
    Effect.flatMap(Bot.Bot, (bot) => bot.docCommentsText(threadId, doc)),
  ),
  chat_doc_comment: speaks((threadId, input) =>
    Effect.flatMap(Bot.Bot, (bot) => bot.docCommentFromThread(threadId, input)),
  ),
});
