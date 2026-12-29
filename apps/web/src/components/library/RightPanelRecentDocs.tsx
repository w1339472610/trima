import type { BotLibraryDoc, EnvironmentId } from "@t3tools/contracts";
import { ArrowLeftIcon, FileTextIcon, Loader2Icon, SearchIcon } from "lucide-react";
import {
  type KeyboardEvent as ReactKeyboardEvent,
  useEffect,
  useEffectEvent,
  useRef,
  useState,
} from "react";

import { cn } from "~/lib/utils";
import { serverEnvironment } from "~/state/server";
import { useAtomCommand } from "~/state/use-atom-command";

export interface RecentLibraryDocChoice {
  readonly docId: string;
  readonly title: string;
}

const EMPTY_DOCS: ReadonlyArray<BotLibraryDoc> = [];

export function filterRecentLibraryDocs(
  docs: ReadonlyArray<BotLibraryDoc>,
  query: string,
): ReadonlyArray<BotLibraryDoc> {
  const active = docs.filter((doc) => !doc.deletedAt);
  const trimmed = query.trim().toLowerCase();
  if (!trimmed) return active;
  return active.filter((doc) => {
    if (doc.title.toLowerCase().includes(trimmed)) return true;
    if (doc.channelName?.toLowerCase().includes(trimmed)) return true;
    if (doc.folder?.toLowerCase().includes(trimmed)) return true;
    if (doc.excerpt?.toLowerCase().includes(trimmed)) return true;
    return false;
  });
}

function formatRecentDocTime(iso: string): string {
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return "";
  const month = String(date.getMonth() + 1).padStart(2, "0");
  const day = String(date.getDate()).padStart(2, "0");
  const hh = String(date.getHours()).padStart(2, "0");
  const mm = String(date.getMinutes()).padStart(2, "0");
  return `${month}-${day} ${hh}:${mm}`;
}

export function recentDocSourceLabel(doc: BotLibraryDoc): string {
  if (doc.sourceKind === "channel_doc")
    return doc.channelName ? `# ${doc.channelName}` : "频道文档";
  if (doc.sourceKind === "attachment")
    return doc.channelName ? `附件 · ${doc.channelName}` : "聊天附件";
  if (doc.sourceKind === "workspace_file")
    return doc.channelName ? `引用 · ${doc.channelName}` : "工作区文档";
  return doc.folder ? `分组 · ${doc.folder}` : "个人文档";
}

export function useRecentLibraryDocs(
  environmentId: EnvironmentId | null,
  active: boolean,
): {
  readonly docs: ReadonlyArray<BotLibraryDoc>;
  readonly loading: boolean;
} {
  const runList = useAtomCommand(serverEnvironment.botLibraryList, {
    label: "load recent library docs for right panel",
    reportFailure: false,
  });
  const [state, setState] = useState<{
    readonly environmentId: EnvironmentId | null;
    readonly docs: ReadonlyArray<BotLibraryDoc>;
    readonly resolvedSeq: number;
  }>({
    environmentId: null,
    docs: EMPTY_DOCS,
    resolvedSeq: 0,
  });
  const [requestedSeq, setRequestedSeq] = useState(0);
  const seqRef = useRef(0);

  const fetchDocs = useEffectEvent((targetEnvId: EnvironmentId) => {
    const seq = (seqRef.current += 1);
    void runList({ environmentId: targetEnvId, input: {} }).then((res) => {
      if (seqRef.current !== seq) return;
      setRequestedSeq(seq);
      if (res._tag === "Success") {
        setState({
          environmentId: targetEnvId,
          docs: res.value.docs.filter((doc) => !doc.deletedAt),
          resolvedSeq: seq,
        });
      } else {
        setState((prev) => ({
          environmentId: targetEnvId,
          docs: prev.environmentId === targetEnvId ? prev.docs : EMPTY_DOCS,
          resolvedSeq: seq,
        }));
      }
    });
  });

  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- loads recent library docs whenever the picker opens or environment changes
  useEffect(() => {
    if (!active || environmentId === null) {
      seqRef.current += 1;
      return;
    }
    fetchDocs(environmentId);
  }, [active, environmentId]);

  if (environmentId === null || state.environmentId !== environmentId) {
    return { docs: EMPTY_DOCS, loading: active && environmentId !== null };
  }
  return { docs: state.docs, loading: active && state.resolvedSeq < requestedSeq };
}

export function RightPanelRecentDocsPicker(props: {
  readonly environmentId: EnvironmentId | null;
  readonly onBack: () => void;
  readonly onSelectDoc: (doc: RecentLibraryDocChoice) => void;
}) {
  const [query, setQuery] = useState("");
  const [highlightIndex, setHighlightIndex] = useState(0);
  const { docs, loading } = useRecentLibraryDocs(props.environmentId, true);
  const filteredDocs = filterRecentLibraryDocs(docs, query);
  const safeHighlightIndex =
    filteredDocs.length === 0 ? -1 : Math.min(highlightIndex, filteredDocs.length - 1);

  const handleKeyDown = (event: ReactKeyboardEvent<HTMLDivElement>) => {
    if (event.defaultPrevented || event.metaKey || event.ctrlKey || event.altKey) return;
    if (event.key === "Escape") {
      event.preventDefault();
      event.stopPropagation();
      props.onBack();
      return;
    }
    if (filteredDocs.length === 0) return;
    if (event.key === "ArrowDown") {
      event.preventDefault();
      setHighlightIndex((safeHighlightIndex + 1) % filteredDocs.length);
      return;
    }
    if (event.key === "ArrowUp") {
      event.preventDefault();
      setHighlightIndex(safeHighlightIndex <= 0 ? filteredDocs.length - 1 : safeHighlightIndex - 1);
      return;
    }
    if (event.key === "Enter") {
      const selected = filteredDocs[safeHighlightIndex];
      if (!selected) return;
      event.preventDefault();
      props.onSelectDoc({ docId: selected.id, title: selected.title });
    }
  };

  return (
    <div
      data-testid="right-panel-recent-docs-picker"
      onKeyDown={handleKeyDown}
      className={cn(
        "scrollbar-gutter-both flex min-h-0 flex-1 items-center justify-center overflow-y-auto px-6 outline-none",
        "pb-(--workspace-topbar-height)",
      )}
    >
      <div className="flex w-full max-w-sm flex-col py-6">
        <div className="mb-3 flex items-center gap-2">
          <button
            type="button"
            onClick={props.onBack}
            aria-label="返回打开面板"
            className="inline-flex size-7 shrink-0 cursor-pointer items-center justify-center rounded-md text-muted-foreground transition-colors hover:bg-accent/60 hover:text-foreground"
          >
            <ArrowLeftIcon className="size-4" />
          </button>
          <h3 className="min-w-0 flex-1 truncate font-medium text-foreground text-sm">最近文档</h3>
        </div>

        <div className="relative mb-2.5">
          <SearchIcon className="pointer-events-none absolute top-1/2 left-2.5 size-3.5 -translate-y-1/2 text-muted-foreground" />
          <input
            type="text"
            autoFocus
            value={query}
            onChange={(event) => {
              setQuery(event.target.value);
              setHighlightIndex(0);
            }}
            placeholder="搜索最近文档…"
            aria-label="搜索最近文档"
            className="h-8 w-full rounded-(--control-radius) border border-border/80 bg-background pr-2.5 pl-8 text-xs text-foreground outline-none placeholder:text-muted-foreground focus:border-ring"
          />
        </div>

        <div className="flex max-h-80 flex-col gap-0.5 overflow-y-auto">
          {loading && filteredDocs.length === 0 ? (
            <div className="flex items-center justify-center gap-2 py-8 text-xs text-muted-foreground">
              <Loader2Icon className="size-3.5 animate-spin" />
              <span>正在加载最近文档…</span>
            </div>
          ) : filteredDocs.length === 0 ? (
            <div className="py-8 text-center text-xs text-muted-foreground">
              {query.trim() ? "没有匹配的文档" : "暂无最近文档"}
            </div>
          ) : (
            filteredDocs.map((doc, index) => (
              <button
                key={doc.id}
                type="button"
                onMouseEnter={() => setHighlightIndex(index)}
                onClick={() => props.onSelectDoc({ docId: doc.id, title: doc.title })}
                className={cn(
                  "flex w-full cursor-pointer items-start gap-2.5 rounded-(--control-radius) px-2.5 py-2 text-left transition-colors hover:bg-accent/60",
                  safeHighlightIndex === index && "bg-accent/60",
                )}
              >
                <FileTextIcon className="mt-0.5 size-4 shrink-0 text-muted-foreground" />
                <div className="min-w-0 flex-1">
                  <div className="truncate text-sm font-medium text-foreground">{doc.title}</div>
                  <div className="mt-0.5 flex items-center gap-1.5 text-2xs text-muted-foreground">
                    <span className="truncate">{recentDocSourceLabel(doc)}</span>
                    <span>·</span>
                    <span className="shrink-0 tabular-nums">
                      {formatRecentDocTime(doc.lastOpenedAt ?? doc.updatedAt)}
                    </span>
                  </div>
                </div>
              </button>
            ))
          )}
        </div>
      </div>
    </div>
  );
}
