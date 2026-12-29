import { type Block } from "@blocknote/core";
import { zh } from "@blocknote/core/locales";
import { useCreateBlockNote } from "@blocknote/react";
import { BlockNoteView } from "@blocknote/shadcn";
import "@blocknote/shadcn/style.css";
import { splitMarkdownFrontmatter } from "@t3tools/shared/markdownFrontmatter";
import { useEffect, useEffectEvent, useRef, useState } from "react";

import "./library-blocknote.css";

export interface LibraryHeadingItem {
  readonly id: string;
  readonly level: number;
  readonly text: string;
}

export type LibraryDocTheme = "default" | "feishu" | "serif" | "tech";
export type LibraryDocFontSize = "sm" | "md" | "lg";

export interface LibraryBlockNoteEditorProps {
  readonly defaultValue: string;
  readonly readOnly?: boolean;
  readonly docTheme?: LibraryDocTheme;
  readonly docFontSize?: LibraryDocFontSize;
  readonly onChange: (markdown: string) => void;
  readonly onHeadingsChange?: (headings: ReadonlyArray<LibraryHeadingItem>) => void;
  readonly onSelectionTextChange?: (selectedText: string) => void;
  readonly onSave?: () => void;
}

function extractInlineText(content: unknown): string {
  if (typeof content === "string") return content;
  if (!Array.isArray(content)) return "";
  let text = "";
  for (const part of content) {
    if (typeof part === "string") {
      text += part;
    } else if (typeof part === "object" && part !== null) {
      const record = part as { text?: unknown; content?: unknown };
      if (typeof record.text === "string") {
        text += record.text;
      } else if (record.content !== undefined) {
        text += extractInlineText(record.content);
      }
    }
  }
  return text.trim();
}

function extractHeadingsFromBlocks(
  blocks: ReadonlyArray<Block>,
  out: Array<LibraryHeadingItem> = [],
): ReadonlyArray<LibraryHeadingItem> {
  for (const block of blocks) {
    if (block.type === "heading") {
      const level =
        typeof (block.props as { level?: unknown }).level === "number"
          ? (block.props as { level: number }).level
          : 1;
      const text = extractInlineText(block.content);
      if (text) {
        out.push({ id: block.id, level, text });
      }
    }
    if (Array.isArray(block.children) && block.children.length > 0) {
      extractHeadingsFromBlocks(block.children, out);
    }
  }
  return out;
}

const zhDictionary = {
  ...zh,
  placeholders: {
    ...zh.placeholders,
    default: "输入文本，或输入 / 插入标题、待办、表格和代码块…",
    emptyDocument: "开始写作，输入 / 唤出插入菜单…",
  },
  slash_menu: {
    ...zh.slash_menu,
    check_list: {
      ...zh.slash_menu.check_list,
      title: "待办列表 (Todo)",
      aliases: [
        ...(zh.slash_menu.check_list.aliases ?? []),
        "todo",
        "todolist",
        "task",
        "tasklist",
        "check",
        "checkbox",
        "待办",
        "任务",
      ],
    },
  },
};

function readIsDark(): boolean {
  return typeof document !== "undefined" && document.documentElement.classList.contains("dark");
}

/** @public Retained fallback BlockNote editor component. */
export function LibraryBlockNoteEditor(props: LibraryBlockNoteEditorProps) {
  const initialSplit = splitMarkdownFrontmatter(props.defaultValue);
  const frontmatterRef = useRef(initialSplit.frontmatter);
  const initializedRef = useRef(false);
  const suppressChangeRef = useRef(false);

  const rootRef = useRef<HTMLDivElement | null>(null);
  const emitChange = useEffectEvent((markdown: string) => props.onChange(markdown));
  const emitHeadings = useEffectEvent((headings: ReadonlyArray<LibraryHeadingItem>) =>
    props.onHeadingsChange?.(headings),
  );
  const emitSelectionText = useEffectEvent((selectedText: string) =>
    props.onSelectionTextChange?.(selectedText),
  );
  const emitSave = useEffectEvent(() => props.onSave?.());

  const [isDark, setIsDark] = useState(readIsDark);

  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- subscribes to root `.dark` class mutations for live BlockNote theme sync
  useEffect(() => {
    const observer = new MutationObserver(() => {
      setIsDark(readIsDark());
    });
    observer.observe(document.documentElement, {
      attributes: true,
      attributeFilter: ["class"],
    });
    return () => observer.disconnect();
  }, []);

  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- tracks non-empty text selection inside BlockNote for inline comment quoting
  useEffect(() => {
    const handleSelection = () => {
      const root = rootRef.current;
      const sel = window.getSelection();
      if (!root || !sel || sel.isCollapsed || !sel.anchorNode || !root.contains(sel.anchorNode)) {
        return;
      }
      const text = sel.toString().replace(/\s+/g, " ").trim();
      if (text.length > 0) {
        emitSelectionText(text.slice(0, 300));
      }
    };
    document.addEventListener("selectionchange", handleSelection);
    return () => document.removeEventListener("selectionchange", handleSelection);
  }, []);

  const editor = useCreateBlockNote({
    dictionary: zhDictionary,
  });

  // Load initial markdown once per mounted doc (parent keys by docId + editorMountKey)
  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- hydrates BlockNote document from initial markdown on mount
  useEffect(() => {
    if (initializedRef.current) return;
    initializedRef.current = true;
    const body = initialSplit.body;
    suppressChangeRef.current = true;
    try {
      if (body.trim() !== "") {
        const blocks = editor.tryParseMarkdownToBlocks(body);
        if (blocks.length > 0) {
          editor.replaceBlocks(editor.document, blocks);
        }
      }
      emitHeadings(extractHeadingsFromBlocks(editor.document as ReadonlyArray<Block>));
    } finally {
      suppressChangeRef.current = false;
    }
  }, [editor, initialSplit.body]);

  return (
    <div
      ref={rootRef}
      data-blocknote-root=""
      data-doc-theme={props.docTheme ?? "default"}
      data-doc-size={props.docFontSize ?? "md"}
      onKeyDownCapture={(event) => {
        if ((event.metaKey || event.ctrlKey) && event.key.toLowerCase() === "s") {
          event.preventDefault();
          event.stopPropagation();
          emitSave();
        }
      }}
      onKeyDown={(event) => {
        if (event.key === "Escape") {
          event.stopPropagation();
        }
      }}
    >
      <BlockNoteView
        // BlockNote's default block schema omits `| undefined` on optional props under TS exactOptionalPropertyTypes.
        editor={editor as never}
        editable={!props.readOnly}
        theme={isDark ? "dark" : "light"}
        onChange={() => {
          const headings = extractHeadingsFromBlocks(editor.document as ReadonlyArray<Block>);
          emitHeadings(headings);
          if (suppressChangeRef.current || props.readOnly) return;
          const bodyMd = editor.blocksToMarkdownLossy(editor.document);
          emitChange(`${frontmatterRef.current}${bodyMd}`);
        }}
      />
    </div>
  );
}
