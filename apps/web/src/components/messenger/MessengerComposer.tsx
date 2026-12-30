import {
  type ChatAttachment,
  type EnvironmentId,
  PROVIDER_SEND_TURN_MAX_FILE_BYTES,
  ProviderDriverKind,
  ProviderInstanceId,
} from "@t3tools/contracts";
import { splitBotMentions } from "@t3tools/shared/botMentions";
import { useGT } from "gt-react";
import { PaperclipIcon, XIcon } from "lucide-react";
import { useEffect, useId, useRef, useState } from "react";

import type { ChatComposerHandle } from "~/components/chat/ChatComposer";
import {
  ComposerSpeechButton,
  ComposerSpeechRecordingPill,
} from "~/components/chat/ComposerSpeechButton";
import { ComposerSurface } from "~/components/chat/ComposerSurface";
import { PierreEntryIcon } from "~/components/chat/PierreEntryIcon";
import { VoiceInputSetup } from "~/components/chat/VoiceInputSetup";
import {
  StageBackdropButtonArt,
  useSidebarStageBackdropVariant,
} from "~/components/SidebarStageBackdrop";
import type { ComposerFileAttachment, ComposerImageAttachment } from "~/composerDraftStore";
import { useComposerHandleContext } from "~/composerHandleContext";
import {
  getUploadedAttachments,
  releaseDraftAttachment,
  retryAttachmentUpload,
  startAttachmentUpload,
  useAttachmentUploadStore,
} from "~/lib/attachmentUploadQueue";
import { useEnvironmentIdentificationMode } from "~/hooks/useSettings";
import { useStableCallback } from "~/hooks/useStableCallback";
import { useTheme } from "~/hooks/useTheme";
import { Button } from "~/components/ui/button";
import { useDictationShortcut } from "~/speech/useDictationShortcut";
import { useEnvironmentSpeechInput } from "~/speech/useEnvironmentSpeechInput";
import { formatBytes } from "~/lib/formatBytes";
import { observeResize } from "~/lib/observeResize";
import { cn } from "~/lib/utils";
import { useAtomValue } from "@effect/atom-react";
import { primaryServerKeybindingsAtom } from "~/state/server";

import { prepareImages, sortAttachmentFiles, toFileAttachment } from "./composerInput";
import { MentionPicker } from "./MentionPicker";
import {
  MessengerPromptEditor,
  type ActiveEditorMention,
  type MessengerPromptEditorHandle,
} from "./MessengerPromptEditor";
import {
  composerDraftKey,
  getMessengerComposerDraft,
  patchMessengerComposerDraft,
  type MessengerComposerFileRef,
} from "./messengerDraftStore";
import { useFlash } from "./messengerContext";
import {
  ME,
  assistantOf,
  oneLine,
  speakerName,
  type MxActions,
  type MxAssistant,
  type MxMessage,
  type MxOutgoingAttachment,
  type MxRoom,
  type MxSpace,
} from "./messengerModel";
import {
  assistantMentions,
  docMentions,
  matchMentions,
  topicMentions,
  type MentionItem,
} from "./mentions";
import { useMentionDocs } from "./useMentionDocs";

/** Keys that move the caret away from the `@` someone was typing. */
const CARET_KEYS = new Set(["Home", "End"]);
const FILE_REF_INSERT_PATTERN = /^@文件\[([^\]\n]+)\]\s*$/;

type MentionPickerState = {
  readonly mention: ActiveEditorMention | null;
  readonly picked: number;
};

const EMPTY_MENTION_PICKER: MentionPickerState = {
  mention: null,
  picked: -1,
};

function fileRefName(filePath: string): string {
  const normalized = filePath.replace(/[/\\]+$/, "");
  const parts = normalized.split(/[/\\]/);
  return parts.at(-1) || filePath;
}

/** What the demo sends instead of an upload: the shape alone, nothing stored. */
function localAttachment(item: ComposerImageAttachment | ComposerFileAttachment): ChatAttachment {
  return item.type === "image"
    ? {
        type: "image",
        id: item.id,
        name: item.name,
        mimeType: item.mimeType,
        sizeBytes: item.sizeBytes,
      }
    : {
        type: "file",
        id: item.id,
        name: item.name,
        mimeType: item.mimeType,
        sizeBytes: item.sizeBytes,
      };
}

export function MessengerComposer(props: {
  readonly space: MxSpace;
  readonly room: MxRoom;
  readonly actions: MxActions;
  readonly userName: string;
  /** Where pictures and files are uploaded; null while the page runs on made-up content. */
  readonly environmentId?: EnvironmentId | null | undefined;
  /** Nothing is uploaded and the sent message keeps local previews. */
  readonly demo?: boolean;
  /** The message being answered, shown as a strip over the input. */
  readonly replyTo?: MxMessage | null;
  readonly onCancelReply?: () => void;
  /** Writes into a topic. */
  readonly thread?: number;
  /** Overrides the default per-room/per-topic draft persistence key. */
  readonly draftKey?: string;
  /** Quotes someone's highlighted text into this input. */
  readonly onQuoteRef?: (quote: (text: string) => boolean) => void;
  /** Registers the channel composer's assistant-mention callback. */
  readonly onAssistantMentionRef?: (mention: (assistantId: string) => boolean) => void;
  /** Restores recalled message text into this input for editing. */
  readonly onRestoreDraftRef?: (restore: (text: string) => boolean) => void;
  readonly topicRecipient?: string;
  readonly topicSwitchBackRecipient?: string;
  /** True when the target session has an active turn running (allows choosing queue vs steer). */
  readonly sessionBusy?: boolean;
}) {
  const { space, room, actions, onQuoteRef, onAssistantMentionRef, onRestoreDraftRef } = props;
  const gt = useGT();
  const flash = useFlash();
  const pickerId = useId();
  const { resolvedTheme } = useTheme();
  const stageBackdropVariant = useSidebarStageBackdropVariant(useEnvironmentIdentificationMode());
  const draftKey = props.draftKey ?? composerDraftKey(room.id, props.thread);
  const activeDraftKeyRef = useRef(draftKey);
  const [initialDraft] = useState(() => getMessengerComposerDraft(draftKey));
  const [text, setText] = useState(initialDraft.text);
  const [picker, setPicker] = useState<MentionPickerState>(EMPTY_MENTION_PICKER);
  const [images, setImages] = useState<ComposerImageAttachment[]>(() => [...initialDraft.images]);
  const [files, setFiles] = useState<ComposerFileAttachment[]>(() => [...initialDraft.files]);
  const [sending, setSending] = useState(false);
  const [fileRefs, setFileRefs] = useState<ReadonlyArray<MessengerComposerFileRef>>(
    () => initialDraft.fileRefs,
  );
  const trayRef = useRef<HTMLDivElement>(null);
  const editorRef = useRef<MessengerPromptEditorHandle>(null);
  const draftRevision = useRef(0);
  const editorWrapRef = useRef<HTMLDivElement>(null);
  const attachInputRef = useRef<HTMLInputElement>(null);
  const updateDraftImages = (
    targetKey: string,
    updater: (current: ReadonlyArray<ComposerImageAttachment>) => ComposerImageAttachment[],
  ) => {
    const next = updater(getMessengerComposerDraft(targetKey).images);
    patchMessengerComposerDraft(targetKey, { images: next });
    if (activeDraftKeyRef.current === targetKey) {
      setImages(next);
    }
  };
  const updateDraftFiles = (
    targetKey: string,
    updater: (current: ReadonlyArray<ComposerFileAttachment>) => ComposerFileAttachment[],
  ) => {
    const next = updater(getMessengerComposerDraft(targetKey).files);
    patchMessengerComposerDraft(targetKey, { files: next });
    if (activeDraftKeyRef.current === targetKey) {
      setFiles(next);
    }
  };
  const updateDraftFileRefs = (
    targetKey: string,
    updater: (
      current: ReadonlyArray<MessengerComposerFileRef>,
    ) => ReadonlyArray<MessengerComposerFileRef>,
  ) => {
    const next = updater(getMessengerComposerDraft(targetKey).fileRefs);
    patchMessengerComposerDraft(targetKey, { fileRefs: next });
    if (activeDraftKeyRef.current === targetKey) {
      setFileRefs(next);
    }
  };
  const knownAssistants = new Set(space.assistants.map((assistant) => assistant.name));
  const composerHandleRef = useComposerHandleContext();
  const keybindings = useAtomValue(primaryServerKeybindingsAtom);
  const uploadsByImageId = useAttachmentUploadStore((state) => state.uploadsByImageId);
  const environmentId = props.demo === true ? null : (props.environmentId ?? null);
  const uploadsOn = environmentId !== null;
  const staged: ReadonlyArray<ComposerImageAttachment | ComposerFileAttachment> = [
    ...images,
    ...files,
  ];
  const uploadsPending =
    uploadsOn &&
    staged.some((item) => {
      const upload = uploadsByImageId[item.id];
      return upload?.environmentId !== environmentId || upload?.status !== "ready";
    });
  const channelAssistants =
    room.kind === "channel"
      ? space.assistants.filter((assistant) => room.members.includes(assistant.id))
      : space.assistants;
  const chiefInChannel = channelAssistants.find((assistant) => assistant.canDispatch);
  const baseChannelAssistant =
    room.kind === "channel" && props.thread === undefined
      ? ((room.autoReplyAssistantId !== undefined
          ? channelAssistants.find((assistant) => assistant.id === room.autoReplyAssistantId)
          : undefined) ??
        chiefInChannel ??
        channelAssistants[0])
      : undefined;
  const lastChannelAssistant = (() => {
    if (room.kind !== "channel" || props.thread !== undefined) return undefined;
    for (let index = space.messages.length - 1; index >= 0; index -= 1) {
      const message = space.messages[index];
      if (message === undefined || message.roomId !== room.id || message.thread !== undefined) {
        continue;
      }
      if (
        message.kind === "dispatch" ||
        message.kind === "task-mirror" ||
        (message.kind === "text" &&
          message.task !== undefined &&
          message.by !== ME &&
          message.by !== message.task.doerId)
      ) {
        continue;
      }
      if (message.by === ME) {
        const byId = message.mentions
          ?.map((id) => channelAssistants.find((assistant) => assistant.id === id))
          .find((assistant) => assistant !== undefined);
        if (byId !== undefined) return byId;
        for (const part of splitBotMentions(message.text)) {
          if (part.type !== "name") continue;
          const found = channelAssistants.find((assistant) => assistant.name === part.name);
          if (found !== undefined) return found;
        }
        continue;
      }
      const speaker: MxAssistant | undefined = channelAssistants.find(
        (assistant) => assistant.id === message.by,
      );
      if (speaker !== undefined) return speaker;
    }
    return undefined;
  })();
  const replyToChannelAssistant =
    room.kind === "channel" && props.thread === undefined && props.replyTo != null
      ? channelAssistants.find((assistant) => assistant.id === props.replyTo?.by)
      : undefined;
  const activeChannelRecipient =
    room.kind === "channel" && props.thread === undefined
      ? (replyToChannelAssistant ?? lastChannelAssistant ?? baseChannelAssistant)
      : undefined;
  const channelSwitchBackRecipient =
    activeChannelRecipient !== undefined &&
    baseChannelAssistant !== undefined &&
    baseChannelAssistant.id !== activeChannelRecipient.id
      ? baseChannelAssistant
      : undefined;
  const recentDocs = useMentionDocs(environmentId, picker.mention !== null);
  // DM main timeline stays 1v1 for assistants, while recent topics and library docs can always be `@`ed.
  const items: ReadonlyArray<MentionItem> = [
    ...(room.kind === "channel" || props.thread !== undefined
      ? assistantMentions(channelAssistants)
      : []),
    ...topicMentions(space, room.id, props.thread),
    ...docMentions(recentDocs),
  ];
  const open = picker.mention !== null && items.length > 0;
  const rows = open ? matchMentions(items, picker.mention.query) : [];

  const clearMention = () => {
    setPicker(EMPTY_MENTION_PICKER);
  };

  const syncMention = (next: ActiveEditorMention | null, resetHighlight = true) => {
    setPicker((current) => {
      if (next === null) return EMPTY_MENTION_PICKER;
      const fresh = next.from !== current.mention?.from;
      return {
        mention: next,
        picked: fresh || resetHighlight ? 0 : current.picked,
      };
    });
  };

  const handleTextChange = (value: string, next: ActiveEditorMention | null) => {
    draftRevision.current += 1;
    patchMessengerComposerDraft(activeDraftKeyRef.current, { text: value });
    setText(value);
    syncMention(next, true);
  };

  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- swaps the active composer draft when a mounted composer switches channels or topics
  useEffect(() => {
    if (activeDraftKeyRef.current === draftKey) return;
    activeDraftKeyRef.current = draftKey;
    draftRevision.current += 1;
    const next = getMessengerComposerDraft(draftKey);
    setPicker(EMPTY_MENTION_PICKER);
    setText(next.text);
    setImages([...next.images]);
    setFiles([...next.files]);
    setFileRefs(next.fileRefs);
    editorRef.current?.setText(next.text);
  }, [draftKey]);

  const speech = useEnvironmentSpeechInput({
    environmentId,
    ownerKey: draftKey,
    label: room.title,
    disabled: sending,
    readDraft: () => {
      const snapshot = editorRef.current?.readSelection();
      if (!snapshot) {
        return { text, selection: { start: text.length, end: text.length } };
      }
      return {
        text: snapshot.text,
        selection: { start: snapshot.start, end: snapshot.end },
      };
    },
    commitDraft: (nextText, selection) => {
      clearMention();
      draftRevision.current += 1;
      patchMessengerComposerDraft(activeDraftKeyRef.current, { text: nextText });
      setText(nextText);
      editorRef.current?.setText(nextText, selection);
      requestAnimationFrame(() => {
        editorRef.current?.focus();
      });
    },
  });
  const dictationShortcutLabel = useDictationShortcut({
    keybindings,
    speech,
    disabled: sending,
    terminalOpen: false,
    modelPickerOpen: false,
    targetRef: editorWrapRef,
  });

  const takeFiles = async (pickedFiles: ReadonlyArray<File>) => {
    if (pickedFiles.length === 0) return;
    const targetKey = activeDraftKeyRef.current;
    const currentDraft = getMessengerComposerDraft(targetKey);
    const sorted = sortAttachmentFiles(pickedFiles, {
      taken: currentDraft.images.length + currentDraft.files.length,
      fileStagingLimit: PROVIDER_SEND_TURN_MAX_FILE_BYTES,
    });
    if (sorted.problem !== null) flash(sorted.problem);
    if (sorted.files.length > 0) {
      const stagedFiles = sorted.files.map(toFileAttachment);
      updateDraftFiles(targetKey, (current) => [...current, ...stagedFiles]);
      if (environmentId !== null) {
        for (const file of stagedFiles) {
          startAttachmentUpload({ environmentId, image: file });
        }
      }
    }
    if (sorted.images.length > 0) {
      const prepared = await prepareImages(sorted.images);
      if (prepared.problem !== null) flash(prepared.problem);
      if (prepared.images.length > 0) {
        updateDraftImages(targetKey, (current) => [...current, ...prepared.images]);
        if (environmentId !== null) {
          for (const image of prepared.images) {
            startAttachmentUpload({ environmentId, image });
          }
        }
      }
    }
  };

  const removeStaged = (item: ComposerImageAttachment | ComposerFileAttachment) => {
    const targetKey = activeDraftKeyRef.current;
    if (item.type === "image") {
      updateDraftImages(targetKey, (current) => current.filter((image) => image.id !== item.id));
      URL.revokeObjectURL(item.previewUrl);
    } else {
      updateDraftFiles(targetKey, (current) => current.filter((file) => file.id !== item.id));
    }
    releaseDraftAttachment(item);
  };

  const insertTextAtEndStable = useStableCallback(
    (insertion: string, options?: { ensureLeadingBoundary?: boolean }) => {
      if (insertion.length === 0) return false;
      const fileMatch = FILE_REF_INSERT_PATTERN.exec(insertion.trim());
      if (fileMatch?.[1]) {
        const path = fileMatch[1].trim();
        if (path.length === 0) return false;
        updateDraftFileRefs(activeDraftKeyRef.current, (current) =>
          current.some((entry) => entry.path === path)
            ? current
            : [...current, { path, name: fileRefName(path) }],
        );
        requestAnimationFrame(() => {
          editorRef.current?.focus();
        });
        return true;
      }
      clearMention();
      editorRef.current?.insertTextAtEnd(insertion, options);
      return true;
    },
  );

  const takeFilesStable = useStableCallback((pickedFiles: ReadonlyArray<File>) => {
    void takeFiles(pickedFiles);
  });
  const hasPendingStable = useStableCallback(() => staged.length > 0);

  const addQuoteStable = useStableCallback((quote: string) => {
    return editorRef.current?.insertQuote(quote) ?? false;
  });

  const restoreDraftStable = useStableCallback((draftText: string) => {
    if (draftText.trim() === "") return false;
    const currentDraft = editorRef.current?.getText() ?? text;
    const nextText = currentDraft.trim() === "" ? draftText : `${currentDraft}\n\n${draftText}`;
    clearMention();
    draftRevision.current += 1;
    patchMessengerComposerDraft(activeDraftKeyRef.current, { text: nextText });
    setText(nextText);
    editorRef.current?.setText(nextText, { start: nextText.length, end: nextText.length });
    requestAnimationFrame(() => {
      editorRef.current?.focusAtEnd();
    });
    return true;
  });

  const addAssistantMentionStable = useStableCallback((assistantId: string) => {
    if (room.kind !== "channel") return false;
    const assistant = space.assistants.find((candidate) => candidate.id === assistantId);
    if (assistant === undefined) return false;
    const draft = editorRef.current?.getText() ?? text;
    const alreadyMentioned = splitBotMentions(draft).some(
      (part) => part.type === "name" && part.name === assistant.name,
    );
    if (alreadyMentioned) {
      editorRef.current?.focusAtEnd();
      return false;
    }
    editorRef.current?.insertTextAtEnd(`@${assistant.name} `, { ensureLeadingBoundary: true });
    return true;
  });

  const focusAtEndStable = useStableCallback(() => {
    editorRef.current?.focusAtEnd();
  });

  const focusAtStable = useStableCallback((cursor: number) => {
    editorRef.current?.focusAt(cursor);
  });

  const getAttachmentTargetKeyStable = useStableCallback(() => activeDraftKeyRef.current);

  const readSnapshotStable = useStableCallback(() => {
    const snapshot = editorRef.current?.readSelection();
    const value = snapshot?.text ?? text;
    const cursor = snapshot?.start ?? value.length;
    return { value, cursor, expandedCursor: cursor, contextIds: [] };
  });

  const getSendContextStable = useStableCallback(() => ({
    answeringPendingUserInput: false,
    prompt: text,
    images: [],
    files: [],
    terminalContexts: [],
    previewAnnotations: [],
    reviewComments: [],
    threadContexts: [],
    environmentContexts: [],
    selectedPromptEffort: null,
    selectedModelSelection: { instanceId: ProviderInstanceId.make(""), model: "" },
    multipleModelSelections: null,
    providerAvailable: false,
    selectedProvider: ProviderDriverKind.make("codex"),
    selectedModel: "",
    selectedProviderModels: [],
    shownPendingApprovalIds: [],
  }));

  const [composerHandle] = useState<ChatComposerHandle>(() => ({
    focusAtEnd: focusAtEndStable,
    focusAt: focusAtStable,
    addDroppedFiles: (dropped) => takeFilesStable(dropped),
    attachFilesToThread: () => null,
    getAttachmentTargetKey: getAttachmentTargetKeyStable,
    attachmentLimitFor: () => null,
    addDroppedFolders: () => {},
    hasPendingAttachments: hasPendingStable,
    insertTextAtEnd: insertTextAtEndStable,
    pasteTextAtEnd: () => false,
    citeAssistantText: (citation) => addQuoteStable(citation.text),
    replyToResponse: () => false,
    openModelPicker: () => {},
    stepReasoningEffort: () => {},
    toggleModelPicker: () => {},
    openControl: () => {},
    isModelPickerOpen: () => false,
    isCaretAtStart: () => editorRef.current?.isCaretAtStart() ?? true,
    compactContext: () => {},
    readSnapshot: readSnapshotStable,
    resetCursorState: () => {},
    addTerminalContext: (selection) => {
      insertTextAtEndStable(
        `@${selection.terminalLabel}:${selection.lineStart}-${selection.lineEnd} `,
        { ensureLeadingBoundary: true },
      );
    },
    getSendContext: getSendContextStable,
    validateProviderInput: () => false,
    setMultipleModelSelections: () => {},
  }));

  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- registers this Bot composer with ComposerHandleContext so right-panel "Add to chat" inserts into it
  useEffect(() => {
    if (!composerHandleRef) return;
    if (props.thread === undefined || composerHandleRef.current === null) {
      composerHandleRef.current = composerHandle;
    }
    return () => {
      if (composerHandleRef.current === composerHandle) {
        composerHandleRef.current = null;
      }
    };
  }, [composerHandle, composerHandleRef, props.thread]);

  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- publishes the committed quote callback before a text-selection action can read it
  useEffect(() => {
    onQuoteRef?.(addQuoteStable);
  }, [addQuoteStable, onQuoteRef]);

  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- publishes the mention callback before message actions can read it
  useEffect(() => {
    onAssistantMentionRef?.(addAssistantMentionStable);
  }, [addAssistantMentionStable, onAssistantMentionRef]);

  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- publishes the draft-restore callback so recalled messages can return to the composer
  useEffect(() => {
    onRestoreDraftRef?.(restoreDraftStable);
  }, [onRestoreDraftRef, restoreDraftStable]);

  const choose = (index: number, activeMention?: ActiveEditorMention | null) => {
    const item = rows[index];
    const mention = activeMention === undefined ? picker.mention : activeMention;
    if (mention === null || item === undefined) return;
    clearMention();
    editorRef.current?.insertMention(mention.from, mention.to, item);
  };

  const send = async (options?: {
    readonly afterDictation?: boolean;
    readonly queue?: boolean;
  }) => {
    if (sending || uploadsPending) return;
    if (speech.blocksSubmission && options?.afterDictation !== true) {
      speech.submitAfterDictation(() => {
        void send({ afterDictation: true });
      });
      return;
    }
    const draft = editorRef.current?.getText() ?? text;
    const trimmed = draft.trim();
    if (trimmed === "" && staged.length === 0 && fileRefs.length === 0) {
      return;
    }
    const refsPrefix = fileRefs.map((ref) => `@文件[${ref.path}]`).join(" ");
    const body = [refsPrefix, trimmed].filter((part) => part.length > 0).join(" ");
    clearMention();
    let carried: ReadonlyArray<MxOutgoingAttachment>;
    if (environmentId !== null) {
      const uploaded = getUploadedAttachments({ environmentId, images: staged });
      if (uploaded === null) {
        flash("附件还没传完，等一下再发。");
        return;
      }
      carried = uploaded.map((attachment, index) => ({
        attachment,
        ...(staged[index]?.type === "image"
          ? { previewUrl: (staged[index] as ComposerImageAttachment).previewUrl }
          : {}),
      }));
    } else {
      carried = staged.map((item) => ({
        attachment: localAttachment(item),
        ...(item.type === "image" ? { previewUrl: item.previewUrl } : {}),
      }));
    }
    const sentDraftKey = activeDraftKeyRef.current;
    const sentImages = images;
    const sentFiles = files;
    const sentFileRefs = fileRefs;
    let sendPromise: Promise<string | null | undefined>;
    try {
      sendPromise = Promise.resolve(
        actions.send(
          room.id,
          body,
          props.thread,
          carried.length > 0 ? carried : undefined,
          ...(props.sessionBusy === true && options?.queue === true ? ["queue" as const] : []),
        ),
      );
    } catch (error: unknown) {
      sendPromise = Promise.reject(error);
    }
    draftRevision.current += 1;
    const clearedRevision = draftRevision.current;
    patchMessengerComposerDraft(sentDraftKey, { text: "" });
    setText("");
    editorRef.current?.setText("");
    updateDraftImages(sentDraftKey, (current) =>
      current.filter((image) => !sentImages.includes(image)),
    );
    updateDraftFiles(sentDraftKey, (current) =>
      current.filter((file) => !sentFiles.includes(file)),
    );
    updateDraftFileRefs(sentDraftKey, (current) =>
      current.filter((reference) => !sentFileRefs.includes(reference)),
    );
    setSending(true);
    const failure =
      (await sendPromise.catch((error: unknown) =>
        error instanceof Error ? error.message : "发送失败，请稍后再试。",
      )) ?? null;
    setSending(false);
    if (failure !== null) {
      flash(failure);
      const restoreAttachments = () => {
        if (sentImages.length > 0) {
          updateDraftImages(sentDraftKey, (current) => [...sentImages, ...current]);
        }
        if (sentFiles.length > 0) {
          updateDraftFiles(sentDraftKey, (current) => [...sentFiles, ...current]);
        }
        if (sentFileRefs.length > 0) {
          updateDraftFileRefs(sentDraftKey, (current) => [...sentFileRefs, ...current]);
        }
      };
      if (activeDraftKeyRef.current === sentDraftKey) {
        if (draftRevision.current === clearedRevision) {
          draftRevision.current += 1;
          patchMessengerComposerDraft(sentDraftKey, { text: draft });
          setText(draft);
          editorRef.current?.setText(draft, { start: draft.length, end: draft.length });
          restoreAttachments();
        }
      } else if (getMessengerComposerDraft(sentDraftKey).text === "") {
        patchMessengerComposerDraft(sentDraftKey, { text: draft });
        restoreAttachments();
      }
      return;
    }
  };

  const onKeyDown = (event: KeyboardEvent, active: ActiveEditorMention | null): boolean => {
    if (event.isComposing) return false;
    if (active !== null) {
      if (rows.length > 0) {
        if (event.key === "ArrowDown") {
          event.preventDefault();
          setPicker((current) => ({
            ...current,
            mention: active,
            picked: current.picked < 0 ? 0 : (current.picked + 1) % rows.length,
          }));
          return true;
        }
        if (event.key === "ArrowUp") {
          event.preventDefault();
          setPicker((current) => ({
            ...current,
            mention: active,
            picked:
              current.picked < 0
                ? rows.length - 1
                : (current.picked - 1 + rows.length) % rows.length,
          }));
          return true;
        }
        if (event.key === "Enter" || event.key === "Tab") {
          event.preventDefault();
          choose(Math.min(Math.max(picker.picked, 0), rows.length - 1), active);
          return true;
        }
      }
      if (event.key === "Escape") {
        event.preventDefault();
        clearMention();
        return true;
      }
      if (event.key === "ArrowLeft" || event.key === "ArrowRight") {
        clearMention();
        return false;
      }
      if (CARET_KEYS.has(event.key)) clearMention();
    }
    if (event.key === "Escape" && speech.blocksSubmission) {
      event.preventDefault();
      speech.cancel();
      return true;
    }
    return false;
  };

  const effectiveRecipient =
    props.thread !== undefined ? props.topicRecipient : activeChannelRecipient?.name;
  const effectiveSwitchBackRecipient =
    props.thread !== undefined ? props.topicSwitchBackRecipient : channelSwitchBackRecipient?.name;
  const placeholder =
    props.thread !== undefined
      ? effectiveRecipient === undefined
        ? gt`Reply in this topic…`
        : effectiveSwitchBackRecipient !== undefined &&
            effectiveSwitchBackRecipient !== effectiveRecipient
          ? gt`Keep going, ${{ assistant: effectiveRecipient }} will receive it (@${{ previous: effectiveSwitchBackRecipient }} to switch back)…`
          : gt`Keep going, ${{ assistant: effectiveRecipient }} will receive it…`
      : effectiveRecipient !== undefined
        ? effectiveSwitchBackRecipient !== undefined &&
          effectiveSwitchBackRecipient !== effectiveRecipient
          ? gt`Keep going, ${{ assistant: effectiveRecipient }} will receive it (@${{ previous: effectiveSwitchBackRecipient }} to switch back)…`
          : gt`Keep going, ${{ assistant: effectiveRecipient }} will receive it…`
        : `发消息到 ${room.title}`;
  const canSubmit =
    !sending &&
    !uploadsPending &&
    (speech.blocksSubmission || text.trim() !== "" || staged.length > 0 || fileRefs.length > 0);

  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- observes composer tray and message scroll layout to sync composer bounds
  useEffect(() => {
    const tray = trayRef.current;
    const parent = tray?.parentElement;
    if (tray === null || parent === null || parent === undefined) return;
    const layoutRoot = tray.closest<HTMLElement>(".mx-conv-main, .mx-drawer") ?? parent;
    const scroll = layoutRoot.querySelector<HTMLElement>(".mx-scroll");
    const syncLayout = () => {
      const height = Math.ceil(tray.getBoundingClientRect().height);
      if (height > 0) {
        layoutRoot.style.setProperty("--mx-composer-height", `${height}px`);
      }
      if (scroll !== null) {
        const scrollbarSize = Math.max(0, Math.ceil(scroll.offsetWidth - scroll.clientWidth));
        layoutRoot.style.setProperty("--mx-scrollbar-size", `${scrollbarSize}px`);
      }
    };
    syncLayout();
    const unobserve = observeResize(tray, syncLayout);
    const unobserveScroll = scroll === null ? undefined : observeResize(scroll, syncLayout);
    return () => {
      unobserve();
      unobserveScroll?.();
      layoutRoot.style.removeProperty("--mx-composer-height");
      layoutRoot.style.removeProperty("--mx-scrollbar-size");
    };
  }, []);

  return (
    <div className="mx-composer-tray" ref={trayRef}>
      <ComposerSurface.Shell>
        {open && picker.mention !== null && (
          <MentionPicker
            id={pickerId}
            items={rows}
            picked={picker.picked}
            assistantOf={(id) => assistantOf(space, id)}
            onPick={choose}
            onHover={(index) => setPicker((current) => ({ ...current, picked: index }))}
          />
        )}
        <ComposerSurface.Host>
          <div className="mx-composer">
            {props.replyTo !== undefined && props.replyTo !== null && (
              <div className="mx-replying">
                <div className="mx-quote">
                  <b>{speakerName(space, props.replyTo.by, props.userName)}</b>
                  <span>
                    {oneLine(props.replyTo.text) || props.replyTo.task?.title || "[图片]"}
                  </span>
                </div>
                <button type="button" aria-label="取消回复" onClick={props.onCancelReply}>
                  <XIcon />
                </button>
              </div>
            )}
            {fileRefs.length > 0 && (
              <div className="mx-pending-refs" aria-label="已引用文件">
                {fileRefs.map((ref) => (
                  <span
                    key={ref.path}
                    className="mx-file-ref group"
                    data-tip={ref.path}
                    data-tip-pos="above"
                  >
                    <PierreEntryIcon
                      pathValue={ref.path}
                      kind="file"
                      theme={resolvedTheme}
                      className="size-4 shrink-0"
                    />
                    <span className="mx-file-ref-name">{ref.name}</span>
                    <button
                      type="button"
                      className="mx-file-ref-remove"
                      aria-label={`移除引用 ${ref.name}`}
                      onClick={() =>
                        updateDraftFileRefs(activeDraftKeyRef.current, (current) =>
                          current.filter((entry) => entry.path !== ref.path),
                        )
                      }
                    >
                      <XIcon />
                    </button>
                  </span>
                ))}
              </div>
            )}
            {staged.length > 0 && (
              <div className="mx-pending-staged" aria-label="待发送附件">
                {images.map((image) => {
                  const upload = uploadsByImageId[image.id];
                  const failed = upload?.status === "failed";
                  const progress =
                    upload?.status === "uploading" ? Math.round(upload.progress * 100) : null;
                  return (
                    <div
                      key={image.id}
                      className="mx-staged-pic"
                      data-kind={upload?.status}
                      data-tip={failed ? (upload?.reasonMessage ?? "上传失败") : image.name}
                      data-tip-pos="above"
                    >
                      <img src={image.previewUrl} alt={image.name} />
                      {progress !== null && <span className="mx-pic-veil">{progress}%</span>}
                      {failed && environmentId !== null && (
                        <button
                          type="button"
                          className="mx-pic-veil"
                          onClick={() => retryAttachmentUpload({ environmentId, image })}
                        >
                          重试
                        </button>
                      )}
                      <button
                        type="button"
                        className="mx-pic-remove"
                        aria-label={`移除图片 ${image.name}`}
                        onClick={() => removeStaged(image)}
                      >
                        <XIcon />
                      </button>
                    </div>
                  );
                })}
                {files.map((file) => {
                  const upload = uploadsByImageId[file.id];
                  const failed = upload?.status === "failed";
                  const progress =
                    upload?.status === "uploading" ? Math.round(upload.progress * 100) : null;
                  return (
                    <span
                      key={file.id}
                      className="mx-staged-file"
                      data-kind={upload?.status}
                      data-tip={file.name}
                      data-tip-pos="above"
                    >
                      <PierreEntryIcon
                        pathValue={file.name}
                        kind="file"
                        theme={resolvedTheme}
                        className="size-4 shrink-0"
                      />
                      <span className="mx-staged-file-name">{file.name}</span>
                      <span className="mx-staged-file-size">{formatBytes(file.sizeBytes)}</span>
                      {failed && environmentId !== null ? (
                        <button
                          type="button"
                          className="mx-staged-file-retry"
                          onClick={() => retryAttachmentUpload({ environmentId, image: file })}
                        >
                          重试
                        </button>
                      ) : progress !== null ? (
                        <span className="mx-staged-file-state">{progress}%</span>
                      ) : failed ? (
                        <span className="mx-staged-file-state">失败</span>
                      ) : null}
                      <button
                        type="button"
                        className="mx-file-ref-remove"
                        aria-label={`移除文件 ${file.name}`}
                        onClick={() => removeStaged(file)}
                      >
                        <XIcon />
                      </button>
                    </span>
                  );
                })}
              </div>
            )}
            <div ref={editorWrapRef}>
              <MessengerPromptEditor
                ref={editorRef}
                initialText={initialDraft.text}
                knownAssistants={knownAssistants}
                placeholder={placeholder}
                isEmpty={text.length === 0}
                thread={props.thread}
                open={open}
                pickerId={pickerId}
                picked={picker.picked}
                onTextChange={handleTextChange}
                onMentionChange={(next) => syncMention(next, false)}
                onKeyDown={onKeyDown}
                onSend={(queue) => void send(queue ? { queue: true } : undefined)}
                onPasteFiles={(pasted) => void takeFiles(pasted)}
                onDropFiles={(dropped) => void takeFiles(dropped)}
                onFocus={() => {
                  if (composerHandleRef) {
                    composerHandleRef.current = composerHandle;
                  }
                }}
                onBlur={() => clearMention()}
              />
            </div>
            {speech.preview ? (
              <p
                aria-label="实时转写"
                className="mx-3 mb-3 flex max-h-32 flex-col-reverse overflow-y-auto rounded-lg border border-border/60 bg-muted/30 px-3 py-2 text-sm leading-relaxed break-words whitespace-pre-wrap"
              >
                <span>
                  {speech.preview.committed}
                  <span className="text-muted-foreground">{speech.preview.tentative}</span>
                </span>
              </p>
            ) : null}
            <div className="mx-composer-bar">
              <Button
                type="button"
                variant="ghost"
                size="icon-sm"
                aria-label="附件"
                data-tip="附件"
                data-tip-pos="below"
                onPointerDown={(event) => event.preventDefault()}
                onClick={() => attachInputRef.current?.click()}
              >
                <PaperclipIcon className="translate-y-px" />
              </Button>
              <div className="ms-auto flex items-center gap-1">
                {speech.state.phase !== "idle" ? (
                  <ComposerSpeechRecordingPill
                    state={speech.state}
                    progress={null}
                    finishShortcutLabel={dictationShortcutLabel}
                    cancelShortcutLabel="Esc"
                    level={speech.level}
                    recordingStartedAt={speech.recordingStartedAt}
                    disabled={sending}
                    onStart={() => void speech.start()}
                    onStop={() => void speech.stop()}
                    onCancel={speech.cancel}
                    onSkipPostProcessing={speech.skipPostProcessing}
                  />
                ) : null}
                {speech.available ? (
                  <ComposerSpeechButton
                    state={speech.state}
                    shortcutLabel={dictationShortcutLabel}
                    disabled={sending}
                    onStart={() => void speech.start()}
                  />
                ) : null}
                <VoiceInputSetup
                  environmentId={speech.transcriptionEnvironmentId}
                  open={speech.setup.open}
                  step={speech.setup.step}
                  status={speech.status}
                  model={speech.setup.model}
                  language={speech.setup.language}
                  downloading={speech.setup.downloading}
                  error={speech.setup.error}
                  onOpenChange={speech.setup.setOpen}
                  onRetryCatalog={speech.setup.retryCatalog}
                  onDownload={() => void speech.setup.download()}
                  onCancelDownload={() => void speech.setup.cancelDownload()}
                  onStartRecording={() => void speech.setup.startRecording()}
                />
                <button
                  type="button"
                  className={cn(
                    "relative isolate flex h-9 w-9 shrink-0 items-center justify-center overflow-hidden rounded-full shadow-xs transition-all duration-150 enabled:cursor-pointer enabled:inset-shadow-control-highlight hover:scale-105 active:inset-shadow-control-pressed active:shadow-none disabled:pointer-events-none disabled:shadow-none disabled:hover:scale-100 sm:h-8 sm:w-8 [&_svg]:pointer-events-none",
                    stageBackdropVariant
                      ? "bg-transparent text-white enabled:shadow-black/24 enabled:hover:brightness-110 disabled:opacity-64"
                      : "bg-message-action text-message-action-foreground enabled:shadow-message-action/24 hover:bg-message-action-hover disabled:bg-foreground/12 disabled:text-muted-foreground",
                  )}
                  aria-label="发送"
                  {...(props.sessionBusy === true
                    ? { "data-tip": gt`Send (⌘↵ / Ctrl+↵ to queue)`, "data-tip-pos": "below" }
                    : {})}
                  disabled={!canSubmit}
                  onClick={(event) =>
                    void send(event.metaKey || event.ctrlKey ? { queue: true } : undefined)
                  }
                >
                  {stageBackdropVariant ? (
                    <span className="pointer-events-none absolute inset-0 -z-10" aria-hidden="true">
                      <StageBackdropButtonArt variant={stageBackdropVariant} />
                    </span>
                  ) : null}
                  <svg width="14" height="14" viewBox="0 0 14 14" fill="none" aria-hidden="true">
                    <path
                      d="M7 11.5V2.5M7 2.5L3 6.5M7 2.5L11 6.5"
                      stroke="currentColor"
                      strokeWidth="1.8"
                      strokeLinecap="round"
                      strokeLinejoin="round"
                    />
                  </svg>
                </button>
              </div>
            </div>
          </div>
        </ComposerSurface.Host>
      </ComposerSurface.Shell>
      <input
        ref={attachInputRef}
        type="file"
        multiple
        aria-label="选择附件"
        className="hidden"
        tabIndex={-1}
        onChange={(event) => {
          void takeFiles(Array.from(event.target.files ?? []));
          event.target.value = "";
        }}
      />
    </div>
  );
}
