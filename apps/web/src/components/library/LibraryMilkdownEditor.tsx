import {
  defaultValueCtx,
  Editor,
  editorViewCtx,
  editorViewOptionsCtx,
  rootCtx,
} from "@milkdown/core";
import { clipboard } from "@milkdown/plugin-clipboard";
import { cursor } from "@milkdown/plugin-cursor";
import { history } from "@milkdown/plugin-history";
import { listener, listenerCtx } from "@milkdown/plugin-listener";
import {
  commonmark,
  toggleEmphasisCommand,
  toggleInlineCodeCommand,
  toggleLinkCommand,
  toggleStrongCommand,
  wrapInHeadingCommand,
} from "@milkdown/preset-commonmark";
import {
  addColAfterCommand,
  addColBeforeCommand,
  addRowAfterCommand,
  addRowBeforeCommand,
  gfm,
  insertTableCommand,
  moveColCommand,
  moveRowCommand,
  selectColCommand,
  selectRowCommand,
  selectTableCommand,
  toggleStrikethroughCommand,
} from "@milkdown/preset-gfm";
import { NodeSelection, TextSelection } from "@milkdown/prose/state";
import {
  CellSelection,
  columnResizing,
  deleteColumn,
  deleteRow,
  deleteTable,
  TableMap,
} from "@milkdown/prose/tables";
import type { EditorView } from "@milkdown/prose/view";
import { $prose, callCommand } from "@milkdown/utils";
import { splitMarkdownFrontmatter } from "@t3tools/shared/markdownFrontmatter";
import {
  AlertCircleIcon,
  ArrowDownIcon,
  ArrowDownToLineIcon,
  ArrowLeftToLineIcon,
  ArrowRightToLineIcon,
  ArrowUpIcon,
  ArrowUpToLineIcon,
  BoldIcon,
  CheckSquareIcon,
  Code2Icon,
  CodeIcon,
  CopyIcon,
  GripVerticalIcon,
  Heading1Icon,
  Heading2Icon,
  Heading3Icon,
  Heading4Icon,
  ItalicIcon,
  Link2Icon,
  ListIcon,
  ListOrderedIcon,
  MessageSquarePlusIcon,
  MinusIcon,
  PilcrowIcon,
  PlusIcon,
  QuoteIcon,
  RemoveFormattingIcon,
  SigmaIcon,
  StrikethroughIcon,
  Table2Icon,
  Trash2Icon,
  WorkflowIcon,
} from "lucide-react";
import { type ComponentType, useEffect, useEffectEvent, useRef, useState } from "react";

import type {
  LibraryDocFontSize,
  LibraryDocTheme,
  LibraryHeadingItem,
} from "./LibraryBlockNoteEditor";
import {
  type CommentAnchor,
  createMiraCommentHighlightPlugin,
  extractHeadingsFromDoc,
  miraCalloutPlugin,
  miraCodeBlockPlugin,
  miraColorMark,
  miraCommentHighlightKey,
  miraEmptyHintPlugin,
  miraHeadingIdPlugin,
  miraTaskTogglePlugin,
} from "./miraMilkdownPlugins";

import "./library-milkdown.css";

export type { CommentAnchor, LibraryDocFontSize, LibraryDocTheme, LibraryHeadingItem };

export interface LibraryMilkdownEditorProps {
  readonly defaultValue: string;
  readonly readOnly?: boolean;
  readonly docFontSize?: LibraryDocFontSize;
  readonly commentAnchors?: ReadonlyArray<CommentAnchor>;
  readonly activeCommentId?: string | null;
  readonly draftCommentQuote?: string | null;
  readonly onCommentClick?: (commentId: string) => void;
  readonly onChange: (markdown: string) => void;
  readonly onHeadingsChange?: (headings: ReadonlyArray<LibraryHeadingItem>) => void;
  readonly onSelectionTextChange?: (selectedText: string) => void;
  readonly onRequestComment?: (selectedText: string, anchorTop?: number) => void;
  readonly onSave?: () => void;
}

interface SlashItem {
  readonly id: string;
  readonly section: string;
  readonly label: string;
  readonly hint: string;
  readonly keywords: string;
  readonly icon: ComponentType<{ className?: string }>;
  readonly run: (editor: Editor, from: number, to: number) => void;
}

const FG_COLORS: ReadonlyArray<{
  readonly id: string | null;
  readonly label: string;
  readonly preview: string;
}> = [
  { id: null, label: "默认", preview: "var(--fs-text)" },
  { id: "gray", label: "灰色", preview: "#8f959e" },
  { id: "red", label: "红色", preview: "#d83931" },
  { id: "orange", label: "橙色", preview: "#de7802" },
  { id: "yellow", label: "黄色", preview: "#b88a00" },
  { id: "green", label: "绿色", preview: "#2ea121" },
  { id: "blue", label: "蓝色", preview: "#1456f0" },
  { id: "purple", label: "紫色", preview: "#7048e8" },
];

const BG_COLORS: ReadonlyArray<{
  readonly id: string | null;
  readonly label: string;
  readonly preview: string;
}> = [
  { id: null, label: "无", preview: "transparent" },
  { id: "light-gray", label: "浅灰", preview: "#f2f3f5" },
  { id: "light-red", label: "浅红", preview: "#fbdede" },
  { id: "light-orange", label: "浅橙", preview: "#fde6cd" },
  { id: "light-yellow", label: "浅黄", preview: "#fbf1be" },
  { id: "light-green", label: "浅绿", preview: "#d9f3d9" },
  { id: "light-blue", label: "浅蓝", preview: "#e1ecff" },
  { id: "light-purple", label: "浅紫", preview: "#ece5ff" },
];

function replaceRangeWithBlock(
  editor: Editor,
  from: number,
  to: number,
  insertFn: (view: EditorView) => void,
) {
  editor.action((ctx) => {
    const view = ctx.get(editorViewCtx);
    view.dispatch(view.state.tr.delete(from, to));
    insertFn(view);
    view.focus();
  });
}

const SLASH_ITEMS: ReadonlyArray<SlashItem> = [
  {
    id: "h1",
    section: "基础块",
    label: "一级标题",
    hint: "大号文档标题",
    keywords: "h1 heading title bt1 标题",
    icon: Heading1Icon,
    run: (editor, from, to) => {
      editor.action((ctx) => {
        const view = ctx.get(editorViewCtx);
        view.dispatch(view.state.tr.delete(from, to));
        view.focus();
      });
      editor.action(callCommand(wrapInHeadingCommand.key, 1));
    },
  },
  {
    id: "h2",
    section: "基础块",
    label: "二级标题",
    hint: "章节标题",
    keywords: "h2 heading bt2 标题",
    icon: Heading2Icon,
    run: (editor, from, to) => {
      editor.action((ctx) => {
        const view = ctx.get(editorViewCtx);
        view.dispatch(view.state.tr.delete(from, to));
        view.focus();
      });
      editor.action(callCommand(wrapInHeadingCommand.key, 2));
    },
  },
  {
    id: "h3",
    section: "基础块",
    label: "三级标题",
    hint: "小节标题",
    keywords: "h3 heading bt3 标题",
    icon: Heading3Icon,
    run: (editor, from, to) => {
      editor.action((ctx) => {
        const view = ctx.get(editorViewCtx);
        view.dispatch(view.state.tr.delete(from, to));
        view.focus();
      });
      editor.action(callCommand(wrapInHeadingCommand.key, 3));
    },
  },
  {
    id: "h4",
    section: "基础块",
    label: "四级标题",
    hint: "细项标题",
    keywords: "h4 heading bt4 标题",
    icon: Heading4Icon,
    run: (editor, from, to) => {
      editor.action((ctx) => {
        const view = ctx.get(editorViewCtx);
        view.dispatch(view.state.tr.delete(from, to));
        view.focus();
      });
      editor.action(callCommand(wrapInHeadingCommand.key, 4));
    },
  },
  {
    id: "bullet",
    section: "列表与任务",
    label: "无序列表",
    hint: "项目符号列表",
    keywords: "ul bullet list lb 列表 无序",
    icon: ListIcon,
    run: (editor, from, to) => {
      replaceRangeWithBlock(editor, from, to, (view) => {
        const { schema } = view.state;
        const bulletType = schema.nodes.bullet_list;
        const itemType = schema.nodes.list_item;
        const pType = schema.nodes.paragraph;
        if (!bulletType || !itemType || !pType) return;
        const node = bulletType.create(null, itemType.create(null, pType.create()));
        view.dispatch(view.state.tr.replaceSelectionWith(node));
      });
    },
  },
  {
    id: "ordered",
    section: "列表与任务",
    label: "有序列表",
    hint: "数字编号列表",
    keywords: "ol ordered list number 列表 有序",
    icon: ListOrderedIcon,
    run: (editor, from, to) => {
      replaceRangeWithBlock(editor, from, to, (view) => {
        const { schema } = view.state;
        const listType = schema.nodes.ordered_list;
        const itemType = schema.nodes.list_item;
        const pType = schema.nodes.paragraph;
        if (!listType || !itemType || !pType) return;
        const node = listType.create(null, itemType.create(null, pType.create()));
        view.dispatch(view.state.tr.replaceSelectionWith(node));
      });
    },
  },
  {
    id: "task",
    section: "列表与任务",
    label: "待办列表 (Todo)",
    hint: "可勾选任务清单",
    keywords: "todo task checklist checkbox 待办 任务",
    icon: CheckSquareIcon,
    run: (editor, from, to) => {
      replaceRangeWithBlock(editor, from, to, (view) => {
        const { schema } = view.state;
        const bulletType = schema.nodes.bullet_list;
        const itemType = schema.nodes.list_item;
        const pType = schema.nodes.paragraph;
        if (!bulletType || !itemType || !pType) return;
        const node = bulletType.create(null, itemType.create({ checked: false }, pType.create()));
        view.dispatch(view.state.tr.replaceSelectionWith(node));
      });
    },
  },
  {
    id: "quote",
    section: "内容块",
    label: "引用",
    hint: "高亮引用段落",
    keywords: "quote blockquote yy 引用",
    icon: QuoteIcon,
    run: (editor, from, to) => {
      replaceRangeWithBlock(editor, from, to, (view) => {
        const { schema } = view.state;
        const bqType = schema.nodes.blockquote;
        const pType = schema.nodes.paragraph;
        if (!bqType || !pType) return;
        view.dispatch(view.state.tr.replaceSelectionWith(bqType.create(null, pType.create())));
      });
    },
  },
  {
    id: "callout-note",
    section: "内容块",
    label: "提示卡片 (Note)",
    hint: "蓝色信息提示框",
    keywords: "callout note info tip 提示 卡片",
    icon: AlertCircleIcon,
    run: (editor, from, to) => {
      replaceRangeWithBlock(editor, from, to, (view) => {
        const { schema } = view.state;
        const bqType = schema.nodes.blockquote;
        const pType = schema.nodes.paragraph;
        if (!bqType || !pType) return;
        const text = schema.text("[!NOTE] 在这里输入提示内容…");
        view.dispatch(
          view.state.tr.replaceSelectionWith(bqType.create(null, pType.create(null, text))),
        );
      });
    },
  },
  {
    id: "callout-warning",
    section: "内容块",
    label: "警告卡片 (Warning)",
    hint: "琥珀色注意事项框",
    keywords: "callout warning warn 警告 注意",
    icon: AlertCircleIcon,
    run: (editor, from, to) => {
      replaceRangeWithBlock(editor, from, to, (view) => {
        const { schema } = view.state;
        const bqType = schema.nodes.blockquote;
        const pType = schema.nodes.paragraph;
        if (!bqType || !pType) return;
        const text = schema.text("[!WARNING] 在这里输入警告内容…");
        view.dispatch(
          view.state.tr.replaceSelectionWith(bqType.create(null, pType.create(null, text))),
        );
      });
    },
  },
  {
    id: "code",
    section: "技术与图表",
    label: "代码块",
    hint: "带语言选择与复制按钮",
    keywords: "code codeblock pre dm 代码",
    icon: Code2Icon,
    run: (editor, from, to) => {
      replaceRangeWithBlock(editor, from, to, (view) => {
        const { schema } = view.state;
        const codeType = schema.nodes.code_block;
        if (!codeType) return;
        view.dispatch(
          view.state.tr.replaceSelectionWith(codeType.create({ language: "typescript" })),
        );
      });
    },
  },
  {
    id: "mermaid",
    section: "技术与图表",
    label: "Mermaid 图表",
    hint: "流程图 / 时序图实时渲染",
    keywords: "mermaid diagram chart flow 图表 流程图",
    icon: WorkflowIcon,
    run: (editor, from, to) => {
      replaceRangeWithBlock(editor, from, to, (view) => {
        const { schema } = view.state;
        const codeType = schema.nodes.code_block;
        if (!codeType) return;
        const sample = schema.text("flowchart LR\n  A[开始] --> B[处理]\n  B --> C[完成]");
        view.dispatch(
          view.state.tr.replaceSelectionWith(codeType.create({ language: "mermaid" }, sample)),
        );
      });
    },
  },
  {
    id: "math",
    section: "技术与图表",
    label: "数学公式 (KaTeX)",
    hint: "块级 LaTeX 公式渲染",
    keywords: "math latex katex formula 公式",
    icon: SigmaIcon,
    run: (editor, from, to) => {
      replaceRangeWithBlock(editor, from, to, (view) => {
        const { schema } = view.state;
        const codeType = schema.nodes.code_block;
        if (!codeType) return;
        const sample = schema.text("E = mc^2");
        view.dispatch(
          view.state.tr.replaceSelectionWith(codeType.create({ language: "math" }, sample)),
        );
      });
    },
  },
  {
    id: "table",
    section: "技术与图表",
    label: "表格 (3×3)",
    hint: "插入 GFM Markdown 表格",
    keywords: "table grid bg 表格",
    icon: Table2Icon,
    run: (editor, from, to) => {
      editor.action((ctx) => {
        const view = ctx.get(editorViewCtx);
        view.dispatch(view.state.tr.delete(from, to));
        view.focus();
      });
      editor.action(callCommand(insertTableCommand.key, { row: 3, col: 3 }));
    },
  },
  {
    id: "divider",
    section: "内容块",
    label: "分割线",
    hint: "水平分隔线",
    keywords: "hr divider line fgx 分割线",
    icon: MinusIcon,
    run: (editor, from, to) => {
      replaceRangeWithBlock(editor, from, to, (view) => {
        const { schema } = view.state;
        const hrType = schema.nodes.hr;
        if (!hrType) return;
        view.dispatch(view.state.tr.replaceSelectionWith(hrType.create()));
      });
    },
  },
];

interface SlashMenuState {
  readonly open: boolean;
  readonly query: string;
  readonly from: number;
  readonly to: number;
  readonly top: number;
  readonly left: number;
  readonly activeIndex: number;
}

interface ActiveMarksState {
  readonly bold: boolean;
  readonly italic: boolean;
  readonly strike: boolean;
  readonly code: boolean;
  readonly headingLevel: number;
  readonly fg: string | null;
  readonly bg: string | null;
}

interface BubbleState {
  readonly open: boolean;
  readonly top: number;
  readonly left: number;
  readonly showLinkInput: boolean;
  readonly showColorPanel: boolean;
  readonly linkUrl: string;
  readonly active: ActiveMarksState;
}

interface BlockHandleState {
  readonly visible: boolean;
  readonly top: number;
  readonly left: number;
  readonly blockIndex: number;
  readonly menuOpen: boolean;
}

interface DropLineState {
  readonly visible: boolean;
  readonly top: number;
  readonly left: number;
  readonly width: number;
  readonly targetIndex: number;
}

interface TableSegRect {
  readonly index: number;
  readonly left: number;
  readonly top: number;
  readonly width: number;
  readonly height: number;
}

interface TableMenuState {
  readonly kind: "row" | "col" | "table";
  readonly start: number;
  readonly end: number;
  readonly top: number;
  readonly left: number;
}

interface TableChromeState {
  readonly visible: boolean;
  readonly tableLeft: number;
  readonly tableTop: number;
  readonly tableWidth: number;
  readonly tableHeight: number;
  readonly clipLeft: number;
  readonly clipRight: number;
  readonly cols: ReadonlyArray<TableSegRect>;
  readonly rows: ReadonlyArray<TableSegRect>;
  readonly menu: TableMenuState | null;
}

const CLOSED_SLASH: SlashMenuState = {
  open: false,
  query: "",
  from: 0,
  to: 0,
  top: 0,
  left: 0,
  activeIndex: 0,
};

const EMPTY_ACTIVE: ActiveMarksState = {
  bold: false,
  italic: false,
  strike: false,
  code: false,
  headingLevel: 0,
  fg: null,
  bg: null,
};

const CLOSED_BUBBLE: BubbleState = {
  open: false,
  top: 0,
  left: 0,
  showLinkInput: false,
  showColorPanel: false,
  linkUrl: "",
  active: EMPTY_ACTIVE,
};

const HIDDEN_HANDLE: BlockHandleState = {
  visible: false,
  top: 0,
  left: 0,
  blockIndex: -1,
  menuOpen: false,
};

const HIDDEN_DROP: DropLineState = {
  visible: false,
  top: 0,
  left: 0,
  width: 0,
  targetIndex: -1,
};

const HIDDEN_TABLE_CHROME: TableChromeState = {
  visible: false,
  tableLeft: 0,
  tableTop: 0,
  tableWidth: 0,
  tableHeight: 0,
  clipLeft: 0,
  clipRight: 0,
  cols: [],
  rows: [],
  menu: null,
};

function measureTableChrome(tableEl: HTMLTableElement): TableChromeState {
  const tableRect = tableEl.getBoundingClientRect();
  const wrapper = tableEl.closest(".tableWrapper");
  const clipRect = wrapper instanceof HTMLElement ? wrapper.getBoundingClientRect() : tableRect;
  const clipLeft = Math.max(clipRect.left, 0);
  const clipRight = Math.min(clipRect.right, window.innerWidth);
  const anchorLeft = Math.max(tableRect.left, clipRect.left);
  const rows: Array<TableSegRect> = [];
  const trs = Array.from(tableEl.rows);
  for (let r = 0; r < trs.length; r += 1) {
    const tr = trs[r];
    if (!tr) continue;
    const rect = tr.getBoundingClientRect();
    rows.push({
      index: r,
      left: anchorLeft - 15,
      top: rect.top,
      width: 11,
      height: rect.height,
    });
  }
  const cols: Array<TableSegRect> = [];
  const firstRow = trs[0];
  if (firstRow) {
    const cells = Array.from(firstRow.cells);
    for (let c = 0; c < cells.length; c += 1) {
      const cell = cells[c];
      if (!cell) continue;
      const rect = cell.getBoundingClientRect();
      cols.push({
        index: c,
        left: rect.left,
        top: tableRect.top - 15,
        width: rect.width,
        height: 11,
      });
    }
  }
  return {
    visible: true,
    tableLeft: tableRect.left,
    tableTop: tableRect.top,
    tableWidth: tableRect.width,
    tableHeight: tableRect.height,
    clipLeft,
    clipRight,
    cols,
    rows,
    menu: null,
  };
}

function getTopLevelPos(view: EditorView, index: number): { pos: number; nodeSize: number } | null {
  const { doc } = view.state;
  if (index < 0 || index >= doc.childCount) return null;
  let pos = 0;
  for (let i = 0; i < index; i += 1) {
    pos += doc.child(i).nodeSize;
  }
  return { pos, nodeSize: doc.child(index).nodeSize };
}

function readActiveMarks(view: EditorView): ActiveMarksState {
  const { state } = view;
  const { from, to, $from, empty } = state.selection;
  const marks = empty ? (state.storedMarks ?? $from.marks()) : [];
  const hasMark = (name: string): boolean => {
    const type = state.schema.marks[name];
    if (!type) return false;
    if (empty) return Boolean(type.isInSet(marks));
    return state.doc.rangeHasMark(from, to, type);
  };
  let fg: string | null = null;
  let bg: string | null = null;
  const colorType = state.schema.marks.miraColor;
  if (colorType) {
    const activeColor = empty
      ? colorType.isInSet(marks)
      : state.doc.rangeHasMark(from, to, colorType)
        ? colorType.isInSet($from.marks())
        : null;
    if (activeColor) {
      fg = typeof activeColor.attrs.fg === "string" ? activeColor.attrs.fg : null;
      bg = typeof activeColor.attrs.bg === "string" ? activeColor.attrs.bg : null;
    }
  }
  const headingLevel =
    $from.parent.type.name === "heading" && typeof $from.parent.attrs.level === "number"
      ? $from.parent.attrs.level
      : 0;
  return {
    bold: hasMark("strong"),
    italic: hasMark("emphasis"),
    strike: hasMark("strike_through"),
    code: hasMark("inlineCode"),
    headingLevel,
    fg,
    bg,
  };
}

export function LibraryMilkdownEditor(props: LibraryMilkdownEditorProps) {
  const initialSplit = splitMarkdownFrontmatter(props.defaultValue);
  const frontmatterRef = useRef(initialSplit.frontmatter);
  const initialBodyRef = useRef(initialSplit.body);
  const readOnlyRef = useRef(props.readOnly);
  const commentAnchorsRef = useRef(props.commentAnchors);
  const activeCommentIdRef = useRef(props.activeCommentId);
  const draftCommentQuoteRef = useRef(props.draftCommentQuote);
  const mountRef = useRef<HTMLDivElement | null>(null);
  const rootRef = useRef<HTMLDivElement | null>(null);
  const editorRef = useRef<Editor | null>(null);
  const dragFromRef = useRef<number>(-1);
  const dragTargetRef = useRef<number>(-1);

  const emitChange = useEffectEvent((markdown: string) => props.onChange(markdown));
  const emitHeadings = useEffectEvent((headings: ReadonlyArray<LibraryHeadingItem>) =>
    props.onHeadingsChange?.(headings),
  );
  const emitSelectionText = useEffectEvent((selectedText: string) =>
    props.onSelectionTextChange?.(selectedText),
  );
  const emitSave = useEffectEvent(() => props.onSave?.());
  const emitCommentClick = useEffectEvent((commentId: string) => props.onCommentClick?.(commentId));

  const [slash, setSlash] = useState<SlashMenuState>(CLOSED_SLASH);
  const [bubble, setBubble] = useState<BubbleState>(CLOSED_BUBBLE);
  const [handle, setHandle] = useState<BlockHandleState>(HIDDEN_HANDLE);
  const [dropLine, setDropLine] = useState<DropLineState>(HIDDEN_DROP);
  const [tableChrome, setTableChrome] = useState<TableChromeState>(HIDDEN_TABLE_CHROME);
  const [tableGuide, setTableGuide] = useState<{
    readonly kind: "row" | "col";
    readonly x: number;
    readonly y: number;
    readonly size: number;
  } | null>(null);
  const [tableGhost, setTableGhost] = useState<{
    readonly kind: "row" | "col";
    readonly left: number;
    readonly top: number;
    readonly width: number;
    readonly height: number;
    readonly label: string;
  } | null>(null);
  const [tableHeadRow, setTableHeadRow] = useState(true);
  const [tableHeadCol, setTableHeadCol] = useState(false);
  const activeTableElRef = useRef<HTMLTableElement | null>(null);
  const bubbleTimerRef = useRef<number | null>(null);

  const q = slash.query.trim().toLowerCase();
  const filteredSlashItems = !q
    ? SLASH_ITEMS
    : SLASH_ITEMS.filter(
        (item) =>
          item.label.toLowerCase().includes(q) ||
          item.hint.toLowerCase().includes(q) ||
          item.keywords.toLowerCase().includes(q),
      );

  const updateOverlays = useEffectEvent(() => {
    const editor = editorRef.current;
    if (!editor || props.readOnly) {
      setSlash(CLOSED_SLASH);
      setBubble(CLOSED_BUBBLE);
      setTableChrome(HIDDEN_TABLE_CHROME);
      return;
    }

    editor.action((ctx) => {
      const view = ctx.get(editorViewCtx);
      const { state } = view;
      const { selection, $from } = { selection: state.selection, $from: state.selection.$from };

      // Check if cursor is inside a table for Mira-style edge chrome
      let tablePos: number | null = null;
      for (let d = $from.depth; d >= 0; d -= 1) {
        if ($from.node(d).type.name === "table") {
          tablePos = $from.before(d);
          break;
        }
      }
      if (tablePos !== null) {
        const dom = view.nodeDOM(tablePos);
        const tableEl =
          dom instanceof HTMLTableElement
            ? dom
            : dom instanceof HTMLElement
              ? dom.querySelector("table")
              : null;
        if (tableEl instanceof HTMLTableElement) {
          activeTableElRef.current = tableEl;
          setTableHeadRow(tableEl.getAttribute("data-feishu-head-row") !== "off");
          setTableHeadCol(tableEl.getAttribute("data-feishu-head-col") === "on");
          setTableChrome((prev) => {
            const next = measureTableChrome(tableEl);
            return { ...next, menu: prev.menu };
          });
        } else {
          activeTableElRef.current = null;
          setTableChrome(HIDDEN_TABLE_CHROME);
        }
      } else {
        activeTableElRef.current = null;
        setTableChrome(HIDDEN_TABLE_CHROME);
      }

      // Selection bubble toolbar — debounced 220ms so continuous dragging never jitters
      if (bubbleTimerRef.current !== null) {
        window.clearTimeout(bubbleTimerRef.current);
        bubbleTimerRef.current = null;
      }
      if (!selection.empty && view.hasFocus()) {
        const text = state.doc.textBetween(selection.from, selection.to, " ").trim();
        if (text.length > 0) {
          emitSelectionText(text.slice(0, 300));
          const selFrom = selection.from;
          const selTo = selection.to;
          bubbleTimerRef.current = window.setTimeout(() => {
            bubbleTimerRef.current = null;
            const liveEditor = editorRef.current;
            if (!liveEditor) return;
            liveEditor.action((liveCtx) => {
              const liveView = liveCtx.get(editorViewCtx);
              if (liveView.state.selection.empty || !liveView.hasFocus()) {
                setBubble(CLOSED_BUBBLE);
                return;
              }
              try {
                const start = liveView.coordsAtPos(selFrom);
                const end = liveView.coordsAtPos(selTo);
                const midX = (start.left + end.right) / 2;
                const left = Math.max(12, Math.min(window.innerWidth - 360, midX - 160));
                const top = Math.max(12, start.top - 48);
                const active = readActiveMarks(liveView);
                setBubble((prev) => ({
                  open: true,
                  top,
                  left,
                  showLinkInput: prev.open ? prev.showLinkInput : false,
                  showColorPanel: prev.open ? prev.showColorPanel : false,
                  linkUrl: prev.open ? prev.linkUrl : "",
                  active,
                }));
              } catch {
                setBubble(CLOSED_BUBBLE);
              }
            });
          }, 220);
          setSlash(CLOSED_SLASH);
          return;
        }
      }

      setBubble(CLOSED_BUBBLE);

      // Slash menu detection
      if (selection.empty && selection.$from.parent.isTextblock) {
        const textBefore = selection.$from.parent.textBetween(
          0,
          selection.$from.parentOffset,
          "\n",
          "\ufffc",
        );
        const match = /(?:^|\s)\/([^\s/]*)$/.exec(textBefore);
        if (match && selection.$from.parent.type.name !== "code_block") {
          const query = match[1] ?? "";
          const matchLen = query.length + 1;
          const from = selection.from - matchLen;
          const to = selection.from;
          try {
            const coords = view.coordsAtPos(selection.from);
            const top =
              coords.bottom + 320 > window.innerHeight
                ? Math.max(12, coords.top - 320)
                : coords.bottom + 6;
            const left = Math.max(12, Math.min(window.innerWidth - 280, coords.left));
            setSlash((prev) => ({
              open: true,
              query,
              from,
              to,
              top,
              left,
              activeIndex: prev.open && prev.query === query ? prev.activeIndex : 0,
            }));
            return;
          } catch {
            // ignore coords error
          }
        }
      }

      setSlash(CLOSED_SLASH);
    });
  });

  // Track read-only updates dynamically without remounting
  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- pushes editable prop changes into the imperative ProseMirror EditorView
  useEffect(() => {
    readOnlyRef.current = props.readOnly;
    const editor = editorRef.current;
    if (!editor) return;
    editor.action((ctx) => {
      const view = ctx.get(editorViewCtx);
      view.setProps({ editable: () => !props.readOnly });
    });
  }, [props.readOnly]);

  // Push comment highlight anchors & active/draft comment state into ProseMirror decorations
  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- syncs comment highlight decorations into the imperative ProseMirror EditorView
  useEffect(() => {
    commentAnchorsRef.current = props.commentAnchors;
    activeCommentIdRef.current = props.activeCommentId;
    draftCommentQuoteRef.current = props.draftCommentQuote;
    const editor = editorRef.current;
    if (!editor) return;
    editor.action((ctx) => {
      const view = ctx.get(editorViewCtx);
      const tr = view.state.tr.setMeta(miraCommentHighlightKey, {
        anchors: props.commentAnchors ?? [],
        activeId: props.activeCommentId ?? null,
        draftQuote: props.draftCommentQuote ?? null,
      });
      view.dispatch(tr);
    });
  }, [props.commentAnchors, props.activeCommentId, props.draftCommentQuote]);

  // Mount Milkdown headless editor once per document key
  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- creates and destroys the imperative Milkdown Editor instance on the DOM mount node
  useEffect(() => {
    const mountEl = mountRef.current;
    if (!mountEl) return;

    let destroyed = false;
    const body = initialBodyRef.current;
    const headingPlugin = $prose(() => miraHeadingIdPlugin);
    const calloutPlugin = $prose(() => miraCalloutPlugin);
    const codeBlockPlugin = $prose(() => miraCodeBlockPlugin);
    const taskTogglePlugin = $prose(() => miraTaskTogglePlugin);
    const emptyHintPlugin = $prose(() => miraEmptyHintPlugin);
    const commentHighlightPlugin = $prose(() =>
      createMiraCommentHighlightPlugin((id) => emitCommentClick(id)),
    );
    const tableResizePlugin = $prose(() => columnResizing({ cellMinWidth: 120 }));

    const createPromise = Editor.make()
      .config((ctx) => {
        ctx.set(rootCtx, mountEl);
        ctx.set(defaultValueCtx, body);
        ctx.update(editorViewOptionsCtx, (prev) => ({
          ...prev,
          editable: () => !readOnlyRef.current,
          attributes: {
            class: "doc-prose",
            spellcheck: "true",
          },
        }));
        ctx.get(listenerCtx).mounted((mCtx) => {
          if (destroyed) return;
          const view = mCtx.get(editorViewCtx);
          emitHeadings(extractHeadingsFromDoc(view.state.doc));
        });
        ctx.get(listenerCtx).markdownUpdated((mCtx, markdown, prevMarkdown) => {
          if (destroyed || markdown === prevMarkdown) return;
          const view = mCtx.get(editorViewCtx);
          emitHeadings(extractHeadingsFromDoc(view.state.doc));
          if (!readOnlyRef.current) {
            emitChange(`${frontmatterRef.current}${markdown}`);
          }
        });
        ctx.get(listenerCtx).updated(() => {
          if (!destroyed) {
            updateOverlays();
          }
        });
        ctx.get(listenerCtx).selectionUpdated(() => {
          if (!destroyed) {
            updateOverlays();
          }
        });
        ctx.get(listenerCtx).blur(() => {
          window.setTimeout(() => {
            if (!destroyed) {
              const active = document.activeElement;
              if (rootRef.current?.contains(active)) return;
              setSlash(CLOSED_SLASH);
              setBubble(CLOSED_BUBBLE);
            }
          }, 120);
        });
      })
      .use(commonmark)
      .use(gfm)
      .use(tableResizePlugin)
      .use(miraColorMark)
      .use(clipboard)
      .use(cursor)
      .use(history)
      .use(listener)
      .use(headingPlugin)
      .use(calloutPlugin)
      .use(codeBlockPlugin)
      .use(taskTogglePlugin)
      .use(emptyHintPlugin)
      .use(commentHighlightPlugin)
      .create();

    void createPromise.then((editor) => {
      if (destroyed) {
        void editor.destroy();
        return;
      }
      editorRef.current = editor;
      editor.action((ctx) => {
        const view = ctx.get(editorViewCtx);
        view.dispatch(
          view.state.tr.setMeta(miraCommentHighlightKey, {
            anchors: commentAnchorsRef.current ?? [],
            activeId: activeCommentIdRef.current ?? null,
            draftQuote: draftCommentQuoteRef.current ?? null,
          }),
        );
      });
    });

    return () => {
      destroyed = true;
      if (bubbleTimerRef.current !== null) {
        window.clearTimeout(bubbleTimerRef.current);
        bubbleTimerRef.current = null;
      }
      const current = editorRef.current;
      editorRef.current = null;
      if (current) {
        void current.destroy();
      } else {
        mountEl.innerHTML = "";
      }
    };
  }, []);

  const handleMouseMove = (event: React.MouseEvent<HTMLDivElement>) => {
    if (props.readOnly || handle.menuOpen || dragFromRef.current >= 0) return;
    const editor = editorRef.current;
    if (!editor) return;
    const prose = rootRef.current?.querySelector(".doc-prose");
    if (!(prose instanceof HTMLElement)) return;

    // 1. Hover-to-show Mira table chrome (with generous outer margin so controls never flicker)
    const tables = Array.from(prose.querySelectorAll("table"));
    let hoveredTable: HTMLTableElement | null = null;
    for (const t of tables) {
      const rect = t.getBoundingClientRect();
      if (
        event.clientX >= rect.left - 24 &&
        event.clientX <= rect.right + 28 &&
        event.clientY >= rect.top - 24 &&
        event.clientY <= rect.bottom + 28
      ) {
        hoveredTable = t;
        break;
      }
    }

    if (hoveredTable) {
      activeTableElRef.current = hoveredTable;
      const next = measureTableChrome(hoveredTable);
      setTableChrome((prev) => ({
        ...next,
        menu: prev.menu,
      }));
      // Hide generic block handle while interacting with table chrome to avoid overlapping row bars
      setHandle(HIDDEN_HANDLE);
      return;
    }

    // Only clear table chrome on mouse leave if no table menu/selection is open and cursor isn't in a table
    setTableChrome((prev) => {
      if (prev.menu) return prev;
      let cursorInTable = false;
      editor.action((ctx) => {
        const view = ctx.get(editorViewCtx);
        const { $from } = view.state.selection;
        for (let d = $from.depth; d >= 0; d -= 1) {
          if ($from.node(d).type.name === "table") {
            cursorInTable = true;
            break;
          }
        }
      });
      if (cursorInTable) return prev;
      activeTableElRef.current = null;
      return HIDDEN_TABLE_CHROME;
    });

    // 2. Track generic block handle for non-table blocks
    const children = Array.from(prose.children);
    const y = event.clientY;
    let foundIndex = -1;
    let foundRect: DOMRect | null = null;
    let foundEl: Element | null = null;
    for (let i = 0; i < children.length; i += 1) {
      const child = children[i];
      if (!(child instanceof HTMLElement)) continue;
      const rect = child.getBoundingClientRect();
      if (y >= rect.top - 4 && y <= rect.bottom + 4) {
        foundIndex = i;
        foundRect = rect;
        foundEl = child;
        break;
      }
    }
    if (
      foundIndex >= 0 &&
      foundRect &&
      foundEl &&
      foundEl.tagName !== "TABLE" &&
      !foundEl.classList.contains("tableWrapper") &&
      !foundEl.querySelector("table")
    ) {
      const proseRect = prose.getBoundingClientRect();
      setHandle({
        visible: true,
        top: Math.max(8, foundRect.top + Math.min(2, Math.max(0, (foundRect.height - 28) / 2))),
        left: Math.max(6, proseRect.left + 8),
        blockIndex: foundIndex,
        menuOpen: false,
      });
    } else {
      setHandle(HIDDEN_HANDLE);
    }
  };

  const handleMouseLeave = () => {
    if (!handle.menuOpen && dragFromRef.current < 0) {
      setHandle(HIDDEN_HANDLE);
    }
    setTableChrome((prev) => {
      if (prev.menu) return prev;
      return HIDDEN_TABLE_CHROME;
    });
  };

  const insertBelowAndOpenSlash = () => {
    const editor = editorRef.current;
    if (!editor || handle.blockIndex < 0) return;
    const idx = handle.blockIndex;
    setHandle(HIDDEN_HANDLE);
    editor.action((ctx) => {
      const view = ctx.get(editorViewCtx);
      const info = getTopLevelPos(view, idx);
      if (!info) return;
      const pType = view.state.schema.nodes.paragraph;
      if (!pType) return;
      const insertPos = info.pos + info.nodeSize;
      const tr = view.state.tr.insert(insertPos, pType.create());
      tr.setSelection(TextSelection.create(tr.doc, insertPos + 1));
      view.dispatch(tr);
      view.focus();
      try {
        const coords = view.coordsAtPos(insertPos + 1);
        setSlash({
          open: true,
          query: "",
          from: insertPos + 1,
          to: insertPos + 1,
          top:
            coords.bottom + 320 > window.innerHeight
              ? Math.max(12, coords.top - 320)
              : coords.bottom + 6,
          left: Math.max(12, Math.min(window.innerWidth - 280, coords.left)),
          activeIndex: 0,
        });
      } catch {
        // ignore
      }
    });
  };

  const runBlockAction = (action: "moveUp" | "moveDown" | "duplicate" | "delete") => {
    const editor = editorRef.current;
    const idx = handle.blockIndex;
    setHandle(HIDDEN_HANDLE);
    if (!editor || idx < 0) return;
    editor.action((ctx) => {
      const view = ctx.get(editorViewCtx);
      const { doc } = view.state;
      const info = getTopLevelPos(view, idx);
      if (!info) return;
      const node = doc.child(idx);
      if (action === "delete") {
        view.dispatch(view.state.tr.delete(info.pos, info.pos + info.nodeSize));
      } else if (action === "duplicate") {
        view.dispatch(view.state.tr.insert(info.pos + info.nodeSize, node.copy(node.content)));
      } else if (action === "moveUp" && idx > 0) {
        const prevInfo = getTopLevelPos(view, idx - 1);
        if (!prevInfo) return;
        const tr = view.state.tr.delete(info.pos, info.pos + info.nodeSize);
        tr.insert(prevInfo.pos, node);
        view.dispatch(tr);
      } else if (action === "moveDown" && idx < doc.childCount - 1) {
        const nextInfo = getTopLevelPos(view, idx + 1);
        if (!nextInfo) return;
        const tr = view.state.tr.delete(info.pos, info.pos + info.nodeSize);
        const mappedPos = nextInfo.pos + nextInfo.nodeSize - info.nodeSize;
        tr.insert(mappedPos, node);
        view.dispatch(tr);
      }
      view.focus();
    });
  };

  const convertBlock = (
    kind: "paragraph" | "h1" | "h2" | "h3" | "quote" | "code" | "bullet" | "ordered",
  ) => {
    const editor = editorRef.current;
    const idx = handle.blockIndex;
    setHandle(HIDDEN_HANDLE);
    if (!editor || idx < 0) return;
    editor.action((ctx) => {
      const view = ctx.get(editorViewCtx);
      const info = getTopLevelPos(view, idx);
      if (!info) return;
      const { schema, doc } = view.state;
      const node = doc.child(idx);
      const text = node.textContent;
      const inlineContent = text ? schema.text(text) : undefined;
      let nextNode = node;
      if (kind === "paragraph" && schema.nodes.paragraph) {
        nextNode = schema.nodes.paragraph.create(null, inlineContent);
      } else if (kind === "h1" && schema.nodes.heading) {
        nextNode = schema.nodes.heading.create({ level: 1 }, inlineContent);
      } else if (kind === "h2" && schema.nodes.heading) {
        nextNode = schema.nodes.heading.create({ level: 2 }, inlineContent);
      } else if (kind === "h3" && schema.nodes.heading) {
        nextNode = schema.nodes.heading.create({ level: 3 }, inlineContent);
      } else if (kind === "quote" && schema.nodes.blockquote && schema.nodes.paragraph) {
        nextNode = schema.nodes.blockquote.create(
          null,
          schema.nodes.paragraph.create(null, inlineContent),
        );
      } else if (kind === "code" && schema.nodes.code_block) {
        nextNode = schema.nodes.code_block.create({ language: "" }, inlineContent);
      } else if (
        kind === "bullet" &&
        schema.nodes.bullet_list &&
        schema.nodes.list_item &&
        schema.nodes.paragraph
      ) {
        nextNode = schema.nodes.bullet_list.create(
          null,
          schema.nodes.list_item.create(null, schema.nodes.paragraph.create(null, inlineContent)),
        );
      } else if (
        kind === "ordered" &&
        schema.nodes.ordered_list &&
        schema.nodes.list_item &&
        schema.nodes.paragraph
      ) {
        nextNode = schema.nodes.ordered_list.create(
          null,
          schema.nodes.list_item.create(null, schema.nodes.paragraph.create(null, inlineContent)),
        );
      }
      view.dispatch(view.state.tr.replaceWith(info.pos, info.pos + info.nodeSize, nextNode));
      view.focus();
    });
  };

  const startDrag = (event: React.MouseEvent<HTMLButtonElement>) => {
    if (event.button !== 0 || handle.blockIndex < 0) return;
    const fromIdx = handle.blockIndex;
    const startY = event.clientY;
    let moved = false;

    const onMove = (e: MouseEvent) => {
      if (!moved && Math.abs(e.clientY - startY) < 5) return;
      if (!moved) {
        moved = true;
        dragFromRef.current = fromIdx;
        setHandle((prev) => ({ ...prev, menuOpen: false }));
      }
      const prose = rootRef.current?.querySelector(".doc-prose");
      if (!(prose instanceof HTMLElement)) return;
      const children = Array.from(prose.children);
      let targetIdx = children.length;
      let lineTop = 0;
      const proseRect = prose.getBoundingClientRect();
      for (let i = 0; i < children.length; i += 1) {
        const child = children[i];
        if (!(child instanceof HTMLElement)) continue;
        const rect = child.getBoundingClientRect();
        if (e.clientY < rect.top + rect.height / 2) {
          targetIdx = i;
          lineTop = rect.top - 2;
          break;
        }
        lineTop = rect.bottom + 2;
      }
      dragTargetRef.current = targetIdx;
      setDropLine({
        visible: true,
        top: lineTop,
        left: proseRect.left + 56,
        width: Math.max(120, proseRect.width - 100),
        targetIndex: targetIdx,
      });
    };

    const onUp = () => {
      window.removeEventListener("mousemove", onMove);
      window.removeEventListener("mouseup", onUp);
      if (!moved) {
        // Short click toggles the block action menu
        setHandle((prev) => ({ ...prev, menuOpen: !prev.menuOpen }));
        return;
      }
      const from = dragFromRef.current;
      const target = dragTargetRef.current;
      dragFromRef.current = -1;
      dragTargetRef.current = -1;
      setDropLine(HIDDEN_DROP);
      setHandle(HIDDEN_HANDLE);

      const editor = editorRef.current;
      if (!editor || from < 0 || target < 0 || target === from || target === from + 1) return;
      editor.action((ctx) => {
        const view = ctx.get(editorViewCtx);
        const { doc } = view.state;
        const fromInfo = getTopLevelPos(view, from);
        if (!fromInfo) return;
        const node = doc.child(from);
        let tr = view.state.tr.delete(fromInfo.pos, fromInfo.pos + fromInfo.nodeSize);
        const adjustedTarget = target > from ? target - 1 : target;
        let insertPos = 0;
        for (let i = 0; i < Math.min(adjustedTarget, tr.doc.childCount); i += 1) {
          insertPos += tr.doc.child(i).nodeSize;
        }
        tr = tr.insert(insertPos, node);
        view.dispatch(tr);
        view.focus();
      });
    };

    window.addEventListener("mousemove", onMove);
    window.addEventListener("mouseup", onUp);
  };

  const applyColor = (patch: { fg?: string | null; bg?: string | null }) => {
    const editor = editorRef.current;
    if (!editor) return;
    editor.action((ctx) => {
      const view = ctx.get(editorViewCtx);
      const { state } = view;
      const colorType = state.schema.marks.miraColor;
      if (!colorType) return;
      const { from, to } = state.selection;
      if (from === to) return;
      const current = readActiveMarks(view);
      const nextFg = patch.fg !== undefined ? patch.fg : current.fg;
      const nextBg = patch.bg !== undefined ? patch.bg : current.bg;
      let tr = state.tr.removeMark(from, to, colorType);
      if (nextFg || nextBg) {
        tr = tr.addMark(from, to, colorType.create({ fg: nextFg, bg: nextBg }));
      }
      view.dispatch(tr);
      view.focus();
      setBubble((prev) => ({
        ...prev,
        active: { ...prev.active, fg: nextFg, bg: nextBg },
      }));
    });
  };

  const runSlashItem = (item: SlashItem) => {
    const editor = editorRef.current;
    if (!editor) return;
    const { from, to } = slash;
    setSlash(CLOSED_SLASH);
    item.run(editor, from, to);
  };

  const applyLink = () => {
    const editor = editorRef.current;
    const href = bubble.linkUrl.trim();
    if (!editor || !href) {
      setBubble((prev) => ({ ...prev, showLinkInput: false, linkUrl: "" }));
      return;
    }
    editor.action(callCommand(toggleLinkCommand.key, { href }));
    setBubble(CLOSED_BUBBLE);
    editor.action((ctx) => ctx.get(editorViewCtx).focus());
  };

  const clearMarks = () => {
    const editor = editorRef.current;
    if (!editor) return;
    editor.action((ctx) => {
      const view = ctx.get(editorViewCtx);
      const { from, to } = view.state.selection;
      let tr = view.state.tr;
      for (const mark of Object.values(view.state.schema.marks)) {
        tr = tr.removeMark(from, to, mark);
      }
      view.dispatch(tr);
      view.focus();
    });
    setBubble((prev) => ({
      ...prev,
      showColorPanel: false,
      active: { ...EMPTY_ACTIVE, headingLevel: prev.active.headingLevel },
    }));
  };

  const focusInsideActiveTable = (editor: Editor): boolean => {
    const tableEl = activeTableElRef.current;
    if (!tableEl || !tableEl.isConnected) return false;
    let ok = false;
    editor.action((ctx) => {
      const view = ctx.get(editorViewCtx);
      try {
        const firstCell = tableEl.querySelector("th, td") ?? tableEl;
        const domPos = view.posAtDOM(firstCell, 0);
        const $pos = view.state.doc.resolve(domPos);
        // Check if current selection is already inside this exact table
        let curTablePos: number | null = null;
        for (let d = view.state.selection.$from.depth; d >= 0; d -= 1) {
          if (view.state.selection.$from.node(d).type.name === "table") {
            curTablePos = view.state.selection.$from.before(d);
            break;
          }
        }
        let targetTablePos: number | null = null;
        for (let d = $pos.depth; d >= 0; d -= 1) {
          if ($pos.node(d).type.name === "table") {
            targetTablePos = $pos.before(d);
            break;
          }
        }
        if (targetTablePos !== null && curTablePos !== targetTablePos) {
          const tr = view.state.tr.setSelection(TextSelection.near($pos));
          view.dispatch(tr);
        }
        ok = targetTablePos !== null;
      } catch {
        ok = false;
      }
    });
    return ok;
  };

  const selectTableRegion = (kind: "row" | "col" | "table", index: number) => {
    const editor = editorRef.current;
    if (!editor || !focusInsideActiveTable(editor)) return;
    if (kind === "col") {
      editor.action(callCommand(selectColCommand.key, { index }));
    } else if (kind === "row") {
      editor.action(callCommand(selectRowCommand.key, { index }));
    } else {
      editor.action(callCommand(selectTableCommand.key));
    }
    editor.action((ctx) => ctx.get(editorViewCtx).focus());
  };

  const startTableSegInteraction = (
    event: React.MouseEvent<HTMLButtonElement>,
    kind: "row" | "col",
    index: number,
  ) => {
    if (event.button !== 0) return;
    event.preventDefault();
    event.stopPropagation();

    const startX = event.clientX;
    const startY = event.clientY;
    const isMultiKey = event.shiftKey || event.metaKey || event.ctrlKey;
    let dragging = false;
    let targetIndex = index;

    const onMove = (e: MouseEvent) => {
      const dist = kind === "col" ? Math.abs(e.clientX - startX) : Math.abs(e.clientY - startY);
      if (!dragging && dist < 5) return;
      dragging = true;
      document.body.style.cursor = "grabbing";

      if (kind === "col") {
        const cols = tableChrome.cols;
        let nextTarget = Math.max(0, cols.length - 1);
        let guideX = cols[cols.length - 1]
          ? cols[cols.length - 1]!.left + cols[cols.length - 1]!.width
          : tableChrome.tableLeft;
        for (let i = 0; i < cols.length; i += 1) {
          const c = cols[i];
          if (!c) continue;
          if (e.clientX < c.left + c.width / 2) {
            nextTarget = i;
            guideX = c.left;
            break;
          }
          guideX = c.left + c.width;
        }
        targetIndex = Math.min(Math.max(0, cols.length - 1), nextTarget);
        const draggedCol = cols[index];
        if (draggedCol) {
          setTableGhost({
            kind: "col",
            left: e.clientX - Math.min(84, draggedCol.width) / 2,
            top: tableChrome.tableTop + 14,
            width: Math.max(76, Math.min(110, draggedCol.width)),
            height: Math.max(72, tableChrome.tableHeight),
            label: "共 1 列",
          });
        }
        setTableGuide({
          kind: "col",
          x: guideX,
          y: tableChrome.tableTop,
          size: tableChrome.tableHeight,
        });
      } else {
        const rows = tableChrome.rows;
        let nextTarget = Math.max(0, rows.length - 1);
        let guideY = rows[rows.length - 1]
          ? rows[rows.length - 1]!.top + rows[rows.length - 1]!.height
          : tableChrome.tableTop;
        for (let i = 0; i < rows.length; i += 1) {
          const r = rows[i];
          if (!r) continue;
          if (e.clientY < r.top + r.height / 2) {
            nextTarget = i;
            guideY = r.top;
            break;
          }
          guideY = r.top + r.height;
        }
        targetIndex = Math.min(Math.max(0, rows.length - 1), nextTarget);
        const draggedRow = rows[index];
        if (draggedRow) {
          setTableGhost({
            kind: "row",
            left: tableChrome.tableLeft + 14,
            top: e.clientY - Math.max(36, draggedRow.height) / 2,
            width: Math.max(120, tableChrome.tableWidth * 0.65),
            height: Math.max(38, draggedRow.height),
            label: "共 1 行",
          });
        }
        setTableGuide({
          kind: "row",
          x: tableChrome.tableLeft,
          y: guideY,
          size: tableChrome.tableWidth,
        });
      }
    };

    const onUp = () => {
      window.removeEventListener("mousemove", onMove);
      window.removeEventListener("mouseup", onUp);
      document.body.style.cursor = "";
      setTableGuide(null);
      setTableGhost(null);

      if (!dragging) {
        // Short click: single or Shift/Cmd+Click multi-select rows/cols
        selectTableRegion(kind, index);
        setTableChrome((prev) => {
          const prevSameKind = prev.menu?.kind === kind;
          if (isMultiKey && prevSameKind && prev.menu) {
            const nextStart = Math.min(prev.menu.start, index);
            const nextEnd = Math.max(prev.menu.end, index);
            const firstSeg = kind === "col" ? prev.cols[nextStart] : prev.rows[nextStart];
            return {
              ...prev,
              menu: {
                kind,
                start: nextStart,
                end: nextEnd,
                top:
                  kind === "col"
                    ? (firstSeg?.top ?? prev.tableTop - 15) + 22
                    : Math.max(12, (firstSeg?.top ?? prev.tableTop) - 42),
                left:
                  kind === "col"
                    ? Math.max(
                        12,
                        Math.min(window.innerWidth - 220, firstSeg?.left ?? prev.tableLeft),
                      )
                    : prev.tableLeft + 4,
              },
            };
          }
          const isSameSingle =
            prevSameKind && prev.menu?.start === index && prev.menu?.end === index;
          if (isSameSingle) return { ...prev, menu: null };
          const seg = kind === "col" ? prev.cols[index] : prev.rows[index];
          return {
            ...prev,
            menu:
              kind === "col"
                ? {
                    kind: "col",
                    start: index,
                    end: index,
                    top: (seg?.top ?? prev.tableTop - 15) + 22,
                    left: Math.max(
                      12,
                      Math.min(window.innerWidth - 220, seg?.left ?? prev.tableLeft),
                    ),
                  }
                : {
                    kind: "row",
                    start: index,
                    end: index,
                    top: Math.max(12, (seg?.top ?? prev.tableTop) - 42),
                    left: prev.tableLeft + 4,
                  },
          };
        });
        return;
      }

      const editor = editorRef.current;
      if (!editor || targetIndex === index) return;
      if (!focusInsideActiveTable(editor)) return;
      if (kind === "col") {
        editor.action(callCommand(moveColCommand.key, { from: index, to: targetIndex }));
      } else {
        editor.action(callCommand(moveRowCommand.key, { from: index, to: targetIndex }));
      }
      setTableChrome((prev) => ({ ...prev, menu: null }));
      editor.action((ctx) => ctx.get(editorViewCtx).focus());
      window.requestAnimationFrame(() => updateOverlays());
    };

    window.addEventListener("mousemove", onMove);
    window.addEventListener("mouseup", onUp);
  };

  const runTableCommand = (
    action:
      | "addRowBefore"
      | "addRowAfter"
      | "addColBefore"
      | "addColAfter"
      | "delRow"
      | "delCol"
      | "delTable"
      | "appendRow"
      | "appendCol",
    startIdx = 0,
    endIdx = startIdx,
  ) => {
    const editor = editorRef.current;
    if (!editor || !focusInsideActiveTable(editor)) return;
    const minIdx = Math.min(startIdx, endIdx);
    const maxIdx = Math.max(startIdx, endIdx);
    setTableChrome((prev) => ({ ...prev, menu: null }));

    const focusCellAt = (targetRow: number, targetCol: number) => {
      editor.action((ctx) => {
        const view = ctx.get(editorViewCtx);
        const { $from } = view.state.selection;
        let tableNode = null;
        let tableStart = -1;
        for (let d = $from.depth; d >= 0; d -= 1) {
          if ($from.node(d).type.name === "table") {
            tableNode = $from.node(d);
            tableStart = $from.start(d);
            break;
          }
        }
        if (!tableNode || tableStart < 0) return;
        const map = TableMap.get(tableNode);
        const row = Math.max(0, Math.min(map.height - 1, targetRow));
        const col = Math.max(0, Math.min(map.width - 1, targetCol));
        const cellPos = tableStart + map.positionAt(row, col, tableNode);
        const tr = view.state.tr.setSelection(
          TextSelection.near(view.state.doc.resolve(cellPos + 1)),
        );
        view.dispatch(tr);
      });
    };

    if (action === "appendRow") {
      const lastIdx = Math.max(0, tableChrome.rows.length - 1);
      editor.action(callCommand(selectRowCommand.key, { index: lastIdx }));
      editor.action(callCommand(addRowAfterCommand.key));
      focusCellAt(lastIdx + 1, 0);
    } else if (action === "appendCol") {
      const lastIdx = Math.max(0, tableChrome.cols.length - 1);
      editor.action(callCommand(selectColCommand.key, { index: lastIdx }));
      editor.action(callCommand(addColAfterCommand.key));
      focusCellAt(0, lastIdx + 1);
    } else if (action === "addRowBefore") {
      editor.action(callCommand(selectRowCommand.key, { index: minIdx }));
      editor.action(callCommand(addRowBeforeCommand.key));
      focusCellAt(minIdx, 0);
    } else if (action === "addRowAfter") {
      editor.action(callCommand(selectRowCommand.key, { index: maxIdx }));
      editor.action(callCommand(addRowAfterCommand.key));
      focusCellAt(maxIdx + 1, 0);
    } else if (action === "addColBefore") {
      editor.action(callCommand(selectColCommand.key, { index: minIdx }));
      editor.action(callCommand(addColBeforeCommand.key));
      focusCellAt(0, minIdx);
    } else if (action === "addColAfter") {
      editor.action(callCommand(selectColCommand.key, { index: maxIdx }));
      editor.action(callCommand(addColAfterCommand.key));
      focusCellAt(0, maxIdx + 1);
    } else if (action === "delRow") {
      const totalRows = tableChrome.rows.length;
      if (maxIdx - minIdx + 1 >= totalRows) {
        editor.action((ctx) => {
          const view = ctx.get(editorViewCtx);
          deleteTable(view.state, view.dispatch);
        });
        setTableChrome(HIDDEN_TABLE_CHROME);
      } else {
        editor.action((ctx) => {
          const view = ctx.get(editorViewCtx);
          const tableEl = activeTableElRef.current;
          if (!tableEl || !tableEl.isConnected) return;
          const { $from } = view.state.selection;
          let tableNode = null;
          let tableStart = -1;
          for (let d = $from.depth; d >= 0; d -= 1) {
            if ($from.node(d).type.name === "table") {
              tableNode = $from.node(d);
              tableStart = $from.start(d);
              break;
            }
          }
          if (!tableNode || tableStart < 0) return;
          const map = TableMap.get(tableNode);
          const clampedMin = Math.max(0, Math.min(map.height - 1, minIdx));
          const clampedMax = Math.max(clampedMin, Math.min(map.height - 1, maxIdx));
          const anchorPos = tableStart + map.positionAt(clampedMin, 0, tableNode);
          const headPos = tableStart + map.positionAt(clampedMax, map.width - 1, tableNode);
          const sel = CellSelection.rowSelection(
            view.state.doc.resolve(anchorPos),
            view.state.doc.resolve(headPos),
          );
          view.dispatch(view.state.tr.setSelection(sel));
          deleteRow(view.state, view.dispatch);
        });
      }
    } else if (action === "delCol") {
      const totalCols = tableChrome.cols.length;
      if (maxIdx - minIdx + 1 >= totalCols) {
        editor.action((ctx) => {
          const view = ctx.get(editorViewCtx);
          deleteTable(view.state, view.dispatch);
        });
        setTableChrome(HIDDEN_TABLE_CHROME);
      } else {
        editor.action((ctx) => {
          const view = ctx.get(editorViewCtx);
          const { $from } = view.state.selection;
          let tableNode = null;
          let tableStart = -1;
          for (let d = $from.depth; d >= 0; d -= 1) {
            if ($from.node(d).type.name === "table") {
              tableNode = $from.node(d);
              tableStart = $from.start(d);
              break;
            }
          }
          if (!tableNode || tableStart < 0) return;
          const map = TableMap.get(tableNode);
          const clampedMin = Math.max(0, Math.min(map.width - 1, minIdx));
          const clampedMax = Math.max(clampedMin, Math.min(map.width - 1, maxIdx));
          const anchorPos = tableStart + map.positionAt(0, clampedMin, tableNode);
          const headPos = tableStart + map.positionAt(map.height - 1, clampedMax, tableNode);
          const sel = CellSelection.colSelection(
            view.state.doc.resolve(anchorPos),
            view.state.doc.resolve(headPos),
          );
          view.dispatch(view.state.tr.setSelection(sel));
          deleteColumn(view.state, view.dispatch);
        });
      }
    } else if (action === "delTable") {
      editor.action((ctx) => {
        const view = ctx.get(editorViewCtx);
        deleteTable(view.state, view.dispatch);
      });
      setTableChrome(HIDDEN_TABLE_CHROME);
    }
    editor.action((ctx) => {
      const view = ctx.get(editorViewCtx);
      if (view.state.selection instanceof NodeSelection) {
        view.dispatch(view.state.tr.deleteSelection());
      }
      view.focus();
    });
    window.requestAnimationFrame(() => updateOverlays());
  };

  // Re-measure table chrome when scrolling the container
  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- keeps fixed-position Mira table chrome aligned during container scroll and window resize
  useEffect(() => {
    const sync = () => {
      const el = activeTableElRef.current;
      if (!el || !el.isConnected) return;
      setTableChrome((prev) => {
        if (!prev.visible) return prev;
        return { ...measureTableChrome(el), menu: prev.menu };
      });
    };
    window.addEventListener("scroll", sync, true);
    window.addEventListener("resize", sync);
    return () => {
      window.removeEventListener("scroll", sync, true);
      window.removeEventListener("resize", sync);
    };
  }, []);

  const handleEditorAreaClick = (event: React.MouseEvent<HTMLDivElement>) => {
    if (props.readOnly) return;
    const editor = editorRef.current;
    const prose = rootRef.current?.querySelector(".doc-prose");
    if (!editor || !(prose instanceof HTMLElement)) return;
    const lastChild = prose.lastElementChild;
    if (!(lastChild instanceof HTMLElement)) return;
    const lastRect = lastChild.getBoundingClientRect();
    // Clicking in the empty bottom whitespace below the last block inserts/focuses a trailing paragraph
    if (event.clientY > lastRect.bottom + 4) {
      editor.action((ctx) => {
        const view = ctx.get(editorViewCtx);
        const { doc, schema } = view.state;
        const lastNode = doc.lastChild;
        const pType = schema.nodes.paragraph;
        if (!pType) return;
        if (lastNode && lastNode.type.name === "paragraph" && lastNode.content.size === 0) {
          const targetPos = Math.max(0, doc.content.size - 1);
          view.dispatch(view.state.tr.setSelection(TextSelection.near(doc.resolve(targetPos))));
          view.focus();
          return;
        }
        const insertPos = doc.content.size;
        const tr = view.state.tr.insert(insertPos, pType.create());
        tr.setSelection(TextSelection.create(tr.doc, insertPos + 1));
        view.dispatch(tr);
        view.focus();
      });
    }
  };

  return (
    <div
      ref={rootRef}
      data-milkdown-root=""
      data-doc-size={props.docFontSize ?? "md"}
      onClick={handleEditorAreaClick}
      onMouseMove={handleMouseMove}
      onMouseLeave={handleMouseLeave}
      onKeyDownCapture={(event) => {
        if ((event.metaKey || event.ctrlKey) && event.key.toLowerCase() === "s") {
          event.preventDefault();
          event.stopPropagation();
          emitSave();
          return;
        }
        if (slash.open) {
          const items = filteredSlashItems;
          if (event.key === "ArrowDown") {
            event.preventDefault();
            event.stopPropagation();
            setSlash((prev) => ({
              ...prev,
              activeIndex: items.length > 0 ? (prev.activeIndex + 1) % items.length : 0,
            }));
          } else if (event.key === "ArrowUp") {
            event.preventDefault();
            event.stopPropagation();
            setSlash((prev) => ({
              ...prev,
              activeIndex:
                items.length > 0 ? (prev.activeIndex - 1 + items.length) % items.length : 0,
            }));
          } else if (event.key === "Enter") {
            const chosen = items[slash.activeIndex];
            if (chosen) {
              event.preventDefault();
              event.stopPropagation();
              runSlashItem(chosen);
            }
          } else if (event.key === "Escape") {
            event.preventDefault();
            event.stopPropagation();
            setSlash(CLOSED_SLASH);
          }
        }
      }}
      onKeyDown={(event) => {
        if (event.key === "Escape") {
          setHandle((prev) => ({ ...prev, menuOpen: false }));
          setBubble((prev) => ({ ...prev, showColorPanel: false, showLinkInput: false }));
          event.stopPropagation();
        }
      }}
    >
      <div data-doc-editor="" className={["doc-editor", "is-feishu"].join(" ")}>
        <div ref={mountRef} />
      </div>

      {/* Block Handle ([data-doc-handle]) */}
      {!props.readOnly && handle.visible && (
        <div
          data-doc-handle=""
          data-open={handle.menuOpen ? "true" : "false"}
          style={{ top: handle.top, left: handle.left }}
          onMouseDown={(e) => e.preventDefault()}
        >
          <button
            type="button"
            data-doc-handle-plus=""
            aria-label="在下方插入块"
            onClick={insertBelowAndOpenSlash}
          >
            <PlusIcon className="size-3.5" />
          </button>
          <button
            type="button"
            data-doc-handle-pill=""
            aria-label="拖拽排序或打开块菜单"
            onMouseDown={startDrag}
          >
            <GripVerticalIcon className="size-3.5" />
          </button>
        </div>
      )}

      {/* Drag Drop Indicator Line */}
      {dropLine.visible && (
        <div
          data-doc-drop-line=""
          style={{ top: dropLine.top, left: dropLine.left, width: dropLine.width }}
        />
      )}

      {/* Block Action Menu ([data-doc-block-menu]) */}
      {!props.readOnly && handle.visible && handle.menuOpen && (
        <div
          data-doc-block-menu=""
          style={{
            top: Math.min(window.innerHeight - 280, handle.top + 28),
            left: handle.left,
          }}
          onMouseDown={(e) => e.preventDefault()}
        >
          <div data-doc-turn-grid="">
            <button
              type="button"
              data-doc-turn-btn=""
              aria-label="正文"
              onClick={() => convertBlock("paragraph")}
            >
              <PilcrowIcon className="size-3.5" />
            </button>
            <button
              type="button"
              data-doc-turn-btn=""
              aria-label="一级标题"
              onClick={() => convertBlock("h1")}
            >
              <Heading1Icon className="size-3.5" />
            </button>
            <button
              type="button"
              data-doc-turn-btn=""
              aria-label="二级标题"
              onClick={() => convertBlock("h2")}
            >
              <Heading2Icon className="size-3.5" />
            </button>
            <button
              type="button"
              data-doc-turn-btn=""
              aria-label="三级标题"
              onClick={() => convertBlock("h3")}
            >
              <Heading3Icon className="size-3.5" />
            </button>
            <button
              type="button"
              data-doc-turn-btn=""
              aria-label="引用"
              onClick={() => convertBlock("quote")}
            >
              <QuoteIcon className="size-3.5" />
            </button>
            <button
              type="button"
              data-doc-turn-btn=""
              aria-label="代码块"
              onClick={() => convertBlock("code")}
            >
              <Code2Icon className="size-3.5" />
            </button>
            <button
              type="button"
              data-doc-turn-btn=""
              aria-label="无序列表"
              onClick={() => convertBlock("bullet")}
            >
              <ListIcon className="size-3.5" />
            </button>
            <button
              type="button"
              data-doc-turn-btn=""
              aria-label="有序列表"
              onClick={() => convertBlock("ordered")}
            >
              <ListOrderedIcon className="size-3.5" />
            </button>
          </div>
          <div data-doc-menu-divider="" />
          <button type="button" data-doc-menu-row="" onClick={() => runBlockAction("moveUp")}>
            <ArrowUpIcon className="size-3.5" />
            <span>上移</span>
          </button>
          <button type="button" data-doc-menu-row="" onClick={() => runBlockAction("moveDown")}>
            <ArrowDownIcon className="size-3.5" />
            <span>下移</span>
          </button>
          <button type="button" data-doc-menu-row="" onClick={() => runBlockAction("duplicate")}>
            <CopyIcon className="size-3.5" />
            <span>创建副本</span>
          </button>
          <div data-doc-menu-divider="" />
          <button
            type="button"
            data-doc-menu-row=""
            data-danger="true"
            onClick={() => runBlockAction("delete")}
          >
            <Trash2Icon className="size-3.5" />
            <span>删除</span>
          </button>
        </div>
      )}

      {/* Feishu-style Table Edge Chrome ([data-dt-*]) */}
      {!props.readOnly &&
        tableChrome.visible &&
        (() => {
          const visibleLeft = Math.max(tableChrome.tableLeft, tableChrome.clipLeft);
          const visibleRight = Math.min(
            tableChrome.tableLeft + tableChrome.tableWidth,
            tableChrome.clipRight,
          );
          const visibleWidth = Math.max(0, visibleRight - visibleLeft);
          return (
            <>
              {/* Top-left Feishu pill button (green table icon + grip dots) */}
              <button
                type="button"
                data-dt-corner=""
                data-on={tableChrome.menu?.kind === "table" ? "true" : "false"}
                aria-label="表格菜单"
                style={{
                  left: visibleLeft - 46,
                  top: tableChrome.tableTop - 30,
                }}
                onMouseDown={(e) => e.preventDefault()}
                onClick={() => {
                  selectTableRegion("table", 0);
                  setTableChrome((prev) => ({
                    ...prev,
                    menu:
                      prev.menu?.kind === "table"
                        ? null
                        : {
                            kind: "table",
                            start: 0,
                            end: 0,
                            top: prev.tableTop - 2,
                            left: Math.max(12, Math.max(prev.tableLeft, prev.clipLeft) - 180),
                          },
                  }));
                }}
              >
                <span data-dt-corner-icon="">
                  <Table2Icon className="size-3.5" />
                </span>
                <GripVerticalIcon className="size-3" />
              </button>

              {/* Top flush column bar (Feishu style), clipped to visible horizontal scroll viewport */}
              {tableChrome.cols.map((col, idx) => {
                const segLeft = Math.max(col.left, visibleLeft);
                const segRight = Math.min(col.left + col.width, visibleRight);
                const segWidth = segRight - segLeft;
                if (segWidth <= 1) return null;
                return (
                  <button
                    key={`dt-col-${col.index}`}
                    type="button"
                    data-dt-seg=""
                    data-edge={
                      idx === 0 && col.left >= visibleLeft - 1
                        ? "first-col"
                        : idx === tableChrome.cols.length - 1 &&
                            col.left + col.width <= visibleRight + 1
                          ? "last-col"
                          : undefined
                    }
                    data-on={
                      tableChrome.menu?.kind === "table" ||
                      (tableChrome.menu?.kind === "col" &&
                        col.index >= tableChrome.menu.start &&
                        col.index <= tableChrome.menu.end)
                        ? "true"
                        : "false"
                    }
                    aria-label={`第 ${col.index + 1} 列，点击选中（Shift+点击多选），拖动调整列顺序`}
                    style={{
                      left: segLeft,
                      top: tableChrome.tableTop - 10,
                      width: segWidth,
                      height: 10,
                      boxShadow:
                        idx < tableChrome.cols.length - 1 && col.left + col.width <= visibleRight
                          ? "inset -1px 0 0 rgba(255,255,255,0.75)"
                          : undefined,
                    }}
                    onMouseDown={(e) => startTableSegInteraction(e, "col", col.index)}
                  />
                );
              })}

              {/* Top inter-column dots floating cleanly above the flush bar */}
              {Array.from({ length: tableChrome.cols.length + 1 }, (_, boundaryIdx) => {
                const prevCol = tableChrome.cols[boundaryIdx - 1];
                const nextCol = tableChrome.cols[boundaryIdx];
                const x = prevCol ? prevCol.left + prevCol.width : nextCol ? nextCol.left : 0;
                if (x < visibleLeft - 2 || x > visibleRight + 2) return null;
                const y = tableChrome.tableTop - 20;
                return (
                  <button
                    key={`dt-col-ins-${boundaryIdx}`}
                    type="button"
                    data-dt-ins=""
                    aria-label="在此处插入列"
                    style={{ left: x - 6, top: y - 6 }}
                    onMouseEnter={() =>
                      setTableGuide({
                        kind: "col",
                        x,
                        y: tableChrome.tableTop,
                        size: tableChrome.tableHeight,
                      })
                    }
                    onMouseLeave={() => setTableGuide(null)}
                    onMouseDown={(e) => e.preventDefault()}
                    onClick={() => {
                      setTableGuide(null);
                      if (boundaryIdx === 0) {
                        runTableCommand("addColBefore", 0);
                      } else {
                        runTableCommand("addColAfter", boundaryIdx - 1);
                      }
                    }}
                  >
                    <span data-dt-ins-dot="" />
                    <span data-dt-ins-plus="">+</span>
                  </button>
                );
              })}

              {/* Left flush row bar (Feishu style) */}
              {tableChrome.rows.map((row, idx) => (
                <button
                  key={`dt-row-${row.index}`}
                  type="button"
                  data-dt-seg=""
                  data-edge={
                    idx === 0
                      ? "first-row"
                      : idx === tableChrome.rows.length - 1
                        ? "last-row"
                        : undefined
                  }
                  data-on={
                    tableChrome.menu?.kind === "table" ||
                    (tableChrome.menu?.kind === "row" &&
                      row.index >= tableChrome.menu.start &&
                      row.index <= tableChrome.menu.end)
                      ? "true"
                      : "false"
                  }
                  aria-label={`第 ${row.index + 1} 行，点击选中（Shift+点击多选），拖动调整行顺序`}
                  style={{
                    left: visibleLeft - 10,
                    top: row.top,
                    width: 10,
                    height: row.height,
                    boxShadow:
                      idx < tableChrome.rows.length - 1
                        ? "inset 0 -1px 0 rgba(255,255,255,0.75)"
                        : undefined,
                  }}
                  onMouseDown={(e) => startTableSegInteraction(e, "row", row.index)}
                />
              ))}

              {/* Left inter-row dots floating cleanly left of the flush bar */}
              {Array.from({ length: tableChrome.rows.length + 1 }, (_, boundaryIdx) => {
                const prevRow = tableChrome.rows[boundaryIdx - 1];
                const nextRow = tableChrome.rows[boundaryIdx];
                const y = prevRow ? prevRow.top + prevRow.height : nextRow ? nextRow.top : 0;
                const x = visibleLeft - 20;
                return (
                  <button
                    key={`dt-row-ins-${boundaryIdx}`}
                    type="button"
                    data-dt-ins=""
                    aria-label="在此处插入行"
                    style={{ left: x - 6, top: y - 6 }}
                    onMouseEnter={() =>
                      setTableGuide({
                        kind: "row",
                        x: visibleLeft,
                        y,
                        size: visibleWidth,
                      })
                    }
                    onMouseLeave={() => setTableGuide(null)}
                    onMouseDown={(e) => e.preventDefault()}
                    onClick={() => {
                      setTableGuide(null);
                      if (boundaryIdx === 0) {
                        runTableCommand("addRowBefore", 0);
                      } else {
                        runTableCommand("addRowAfter", boundaryIdx - 1);
                      }
                    }}
                  >
                    <span data-dt-ins-dot="" />
                    <span data-dt-ins-plus="">+</span>
                  </button>
                );
              })}

              {/* Full-row / full-col / full-table blue selection highlight */}
              {tableChrome.menu &&
                (() => {
                  if (tableChrome.menu.kind === "table") {
                    return (
                      <div
                        data-dt-select-box=""
                        style={{
                          left: visibleLeft,
                          top: tableChrome.tableTop,
                          width: visibleWidth,
                          height: tableChrome.tableHeight,
                        }}
                      />
                    );
                  }
                  if (tableChrome.menu.kind === "row") {
                    const firstRow = tableChrome.rows[tableChrome.menu.start];
                    const lastRow = tableChrome.rows[tableChrome.menu.end];
                    if (!firstRow || !lastRow) return null;
                    return (
                      <div
                        data-dt-select-box=""
                        style={{
                          left: visibleLeft,
                          top: firstRow.top,
                          width: visibleWidth,
                          height: lastRow.top + lastRow.height - firstRow.top,
                        }}
                      />
                    );
                  }
                  const firstCol = tableChrome.cols[tableChrome.menu.start];
                  const lastCol = tableChrome.cols[tableChrome.menu.end];
                  if (!firstCol || !lastCol) return null;
                  const boxLeft = Math.max(firstCol.left, visibleLeft);
                  const boxRight = Math.min(lastCol.left + lastCol.width, visibleRight);
                  if (boxRight <= boxLeft) return null;
                  return (
                    <div
                      data-dt-select-box=""
                      style={{
                        left: boxLeft,
                        top: tableChrome.tableTop,
                        width: boxRight - boxLeft,
                        height: tableChrome.tableHeight,
                      }}
                    />
                  );
                })()}

              {/* Smooth Feishu-style floating drag ghost card (蓝顶/蓝左帽 + 共 1 列/行) */}
              {tableGhost && (
                <div
                  data-dt-ghost=""
                  data-kind={tableGhost.kind}
                  style={{
                    left: tableGhost.left,
                    top: tableGhost.top,
                    width: tableGhost.width,
                    height: tableGhost.height,
                  }}
                >
                  <span>{tableGhost.label}</span>
                </div>
              )}

              {/* Full-span blue insertion guide line on dot hover or drag */}
              {tableGuide && (
                <div
                  data-dt-guide=""
                  style={
                    tableGuide.kind === "col"
                      ? {
                          left: tableGuide.x - 1,
                          top: tableGuide.y,
                          width: 2,
                          height: tableGuide.size,
                        }
                      : {
                          left: tableGuide.x,
                          top: tableGuide.y - 1,
                          width: tableGuide.size,
                          height: 2,
                        }
                  }
                />
              )}

              {/* Right edge + column strip */}
              <button
                type="button"
                data-dt-add=""
                aria-label="右侧添加一列"
                style={{
                  left: visibleRight + 4,
                  top: tableChrome.tableTop,
                  width: 18,
                  height: tableChrome.tableHeight,
                }}
                onMouseDown={(e) => e.preventDefault()}
                onClick={() => runTableCommand("appendCol")}
              >
                +
              </button>

              {/* Bottom edge + row strip */}
              <button
                type="button"
                data-dt-add=""
                aria-label="底部添加一行"
                style={{
                  left: visibleLeft,
                  top: tableChrome.tableTop + tableChrome.tableHeight + 4,
                  width: visibleWidth,
                  height: 18,
                }}
                onMouseDown={(e) => e.preventDefault()}
                onClick={() => runTableCommand("appendRow")}
              >
                +
              </button>

              {/* Contextual menu for selected row / col / table (Feishu style) */}
              {tableChrome.menu && tableChrome.menu.kind === "table" && (
                <div
                  data-doc-block-menu=""
                  style={{
                    top: Math.min(window.innerHeight - 220, tableChrome.menu.top),
                    left: tableChrome.menu.left,
                    width: 196,
                  }}
                  onMouseDown={(e) => e.preventDefault()}
                >
                  <button
                    type="button"
                    data-doc-menu-row=""
                    onClick={() => {
                      const el = activeTableElRef.current;
                      if (!el) return;
                      const nextOn = el.getAttribute("data-feishu-head-row") === "off";
                      el.setAttribute("data-feishu-head-row", nextOn ? "on" : "off");
                      setTableHeadRow(nextOn);
                    }}
                  >
                    <Table2Icon className="size-3.5" />
                    <span>标题行</span>
                    <span data-dt-switch="" data-on={tableHeadRow ? "true" : "false"} />
                  </button>
                  <button
                    type="button"
                    data-doc-menu-row=""
                    onClick={() => {
                      const el = activeTableElRef.current;
                      if (!el) return;
                      const nextOn = el.getAttribute("data-feishu-head-col") !== "on";
                      el.setAttribute("data-feishu-head-col", nextOn ? "on" : "off");
                      setTableHeadCol(nextOn);
                    }}
                  >
                    <Table2Icon className="size-3.5" />
                    <span>标题列</span>
                    <span data-dt-switch="" data-on={tableHeadCol ? "true" : "false"} />
                  </button>
                  <button
                    type="button"
                    data-doc-menu-row=""
                    onClick={() => {
                      const el = activeTableElRef.current;
                      if (!el) return;
                      const next = el.getAttribute("data-feishu-equal") === "on" ? "off" : "on";
                      el.setAttribute("data-feishu-equal", next);
                      window.requestAnimationFrame(() => updateOverlays());
                    }}
                  >
                    <span>均分列宽</span>
                  </button>
                  <div data-doc-menu-divider="" />
                  <button
                    type="button"
                    data-doc-menu-row=""
                    data-danger="true"
                    onClick={() => runTableCommand("delTable")}
                  >
                    <Trash2Icon className="size-3.5" />
                    <span>删除表格</span>
                  </button>
                </div>
              )}

              {/* Horizontal floating selection toolbar pill for rows/cols */}
              {tableChrome.menu && tableChrome.menu.kind !== "table" && (
                <div
                  data-dt-toolbar=""
                  style={{ top: tableChrome.menu.top, left: tableChrome.menu.left }}
                  onMouseDown={(e) => e.preventDefault()}
                >
                  {tableChrome.menu.kind === "col" && (
                    <>
                      <span data-dt-count="">
                        已选 {tableChrome.menu.end - tableChrome.menu.start + 1} 列
                      </span>
                      <span data-doc-tb-divider="" />
                      <button
                        type="button"
                        data-dt-tool-btn=""
                        aria-label="在左侧插入列"
                        onClick={() =>
                          runTableCommand(
                            "addColBefore",
                            tableChrome.menu!.start,
                            tableChrome.menu!.end,
                          )
                        }
                      >
                        <ArrowLeftToLineIcon className="size-4" />
                      </button>
                      <button
                        type="button"
                        data-dt-tool-btn=""
                        aria-label="在右侧插入列"
                        onClick={() =>
                          runTableCommand(
                            "addColAfter",
                            tableChrome.menu!.start,
                            tableChrome.menu!.end,
                          )
                        }
                      >
                        <ArrowRightToLineIcon className="size-4" />
                      </button>
                      <span data-doc-tb-divider="" />
                      <button
                        type="button"
                        data-dt-tool-btn=""
                        data-danger="true"
                        aria-label="删除选中列"
                        onClick={() =>
                          runTableCommand("delCol", tableChrome.menu!.start, tableChrome.menu!.end)
                        }
                      >
                        <Trash2Icon className="size-4" />
                      </button>
                    </>
                  )}
                  {tableChrome.menu.kind === "row" && (
                    <>
                      <span data-dt-count="">
                        已选 {tableChrome.menu.end - tableChrome.menu.start + 1} 行
                      </span>
                      <span data-doc-tb-divider="" />
                      <button
                        type="button"
                        data-dt-tool-btn=""
                        aria-label="在上方插入行"
                        onClick={() =>
                          runTableCommand(
                            "addRowBefore",
                            tableChrome.menu!.start,
                            tableChrome.menu!.end,
                          )
                        }
                      >
                        <ArrowUpToLineIcon className="size-4" />
                      </button>
                      <button
                        type="button"
                        data-dt-tool-btn=""
                        aria-label="在下方插入行"
                        onClick={() =>
                          runTableCommand(
                            "addRowAfter",
                            tableChrome.menu!.start,
                            tableChrome.menu!.end,
                          )
                        }
                      >
                        <ArrowDownToLineIcon className="size-4" />
                      </button>
                      <span data-doc-tb-divider="" />
                      <button
                        type="button"
                        data-dt-tool-btn=""
                        data-danger="true"
                        aria-label="删除选中行"
                        onClick={() =>
                          runTableCommand("delRow", tableChrome.menu!.start, tableChrome.menu!.end)
                        }
                      >
                        <Trash2Icon className="size-4" />
                      </button>
                    </>
                  )}
                </div>
              )}
            </>
          );
        })()}

      {/* Slash Insert Menu ([data-doc-ins]) — Mira layout: 基础 6-col grid + 常用 colored rows */}
      {slash.open && (
        <div
          data-doc-ins=""
          role="listbox"
          style={{ top: slash.top, left: slash.left }}
          onMouseDown={(e) => e.preventDefault()}
        >
          {filteredSlashItems.length === 0 ? (
            <div data-doc-ins-empty="">没有匹配的插入项</div>
          ) : (
            (() => {
              const basicIds = new Set([
                "h1",
                "h2",
                "h3",
                "ordered",
                "bullet",
                "task",
                "code",
                "quote",
                "callout-note",
                "divider",
              ]);
              const basicItems = filteredSlashItems
                .map((item, index) => ({ item, index }))
                .filter(({ item }) => basicIds.has(item.id));
              const commonItems = filteredSlashItems
                .map((item, index) => ({ item, index }))
                .filter(({ item }) => !basicIds.has(item.id));
              const tintFor = (id: string) => {
                if (id === "table") return "green";
                if (id === "mermaid") return "purple";
                if (id === "callout-warning") return "amber";
                if (id === "h4") return "blue";
                return "neutral";
              };
              return (
                <>
                  {basicItems.length > 0 && (
                    <div>
                      <div data-doc-ins-section="">基础</div>
                      <div data-doc-ins-grid="">
                        {basicItems.map(({ item, index }) => {
                          const Icon = item.icon;
                          return (
                            <button
                              key={item.id}
                              type="button"
                              role="option"
                              aria-label={item.label}
                              aria-selected={index === slash.activeIndex}
                              data-active={index === slash.activeIndex}
                              data-doc-ins-tile=""
                              onMouseEnter={() =>
                                setSlash((prev) => ({ ...prev, activeIndex: index }))
                              }
                              onClick={() => runSlashItem(item)}
                            >
                              <Icon className="size-4" />
                            </button>
                          );
                        })}
                      </div>
                    </div>
                  )}
                  {commonItems.length > 0 && (
                    <div>
                      <div data-doc-ins-section="">常用</div>
                      {commonItems.map(({ item, index }) => {
                        const Icon = item.icon;
                        return (
                          <button
                            key={item.id}
                            type="button"
                            role="option"
                            aria-selected={index === slash.activeIndex}
                            data-active={index === slash.activeIndex}
                            data-doc-ins-row=""
                            onMouseEnter={() =>
                              setSlash((prev) => ({ ...prev, activeIndex: index }))
                            }
                            onClick={() => runSlashItem(item)}
                          >
                            <span data-doc-ins-icon="" data-tint={tintFor(item.id)}>
                              <Icon className="size-4" />
                            </span>
                            <span data-doc-ins-label="">{item.label}</span>
                          </button>
                        );
                      })}
                    </div>
                  )}
                </>
              );
            })()
          )}
        </div>
      )}

      {/* Selection Bubble Toolbar ([data-doc-tb]) */}
      {bubble.open && (
        <div
          data-doc-tb=""
          role="toolbar"
          style={{ top: bubble.top, left: bubble.left }}
          onMouseDown={(e) => {
            if (!(e.target instanceof HTMLInputElement)) {
              e.preventDefault();
            }
          }}
        >
          {bubble.showLinkInput ? (
            <form
              data-doc-link-form=""
              onSubmit={(e) => {
                e.preventDefault();
                applyLink();
              }}
            >
              <input
                type="url"
                autoFocus
                data-doc-link-field=""
                placeholder="https://..."
                value={bubble.linkUrl}
                onChange={(e) => setBubble((prev) => ({ ...prev, linkUrl: e.target.value }))}
                onKeyDown={(e) => {
                  if (e.key === "Escape") {
                    e.preventDefault();
                    setBubble((prev) => ({ ...prev, showLinkInput: false, linkUrl: "" }));
                  }
                }}
              />
              <button type="submit" data-doc-link-save="">
                确定
              </button>
            </form>
          ) : (
            <>
              <div data-doc-tb-group="">
                <button
                  type="button"
                  aria-label="一级标题"
                  aria-pressed={bubble.active.headingLevel === 1}
                  data-doc-tb-btn=""
                  onClick={() =>
                    editorRef.current?.action(callCommand(wrapInHeadingCommand.key, 1))
                  }
                >
                  <Heading1Icon className="size-4" />
                </button>
                <button
                  type="button"
                  aria-label="二级标题"
                  aria-pressed={bubble.active.headingLevel === 2}
                  data-doc-tb-btn=""
                  onClick={() =>
                    editorRef.current?.action(callCommand(wrapInHeadingCommand.key, 2))
                  }
                >
                  <Heading2Icon className="size-4" />
                </button>
              </div>
              <span data-doc-tb-divider="" />
              <div data-doc-tb-group="">
                <button
                  type="button"
                  aria-label="加粗 (⌘B)"
                  aria-pressed={bubble.active.bold}
                  data-doc-tb-btn=""
                  onClick={() => editorRef.current?.action(callCommand(toggleStrongCommand.key))}
                >
                  <BoldIcon className="size-4" />
                </button>
                <button
                  type="button"
                  aria-label="斜体 (⌘I)"
                  aria-pressed={bubble.active.italic}
                  data-doc-tb-btn=""
                  onClick={() => editorRef.current?.action(callCommand(toggleEmphasisCommand.key))}
                >
                  <ItalicIcon className="size-4" />
                </button>
                <button
                  type="button"
                  aria-label="删除线"
                  aria-pressed={bubble.active.strike}
                  data-doc-tb-btn=""
                  onClick={() =>
                    editorRef.current?.action(callCommand(toggleStrikethroughCommand.key))
                  }
                >
                  <StrikethroughIcon className="size-4" />
                </button>
                <button
                  type="button"
                  aria-label="行内代码"
                  aria-pressed={bubble.active.code}
                  data-doc-tb-btn=""
                  onClick={() =>
                    editorRef.current?.action(callCommand(toggleInlineCodeCommand.key))
                  }
                >
                  <CodeIcon className="size-4" />
                </button>
                <button
                  type="button"
                  aria-label="文字颜色与高亮"
                  aria-expanded={bubble.showColorPanel}
                  data-doc-tb-btn=""
                  onClick={() =>
                    setBubble((prev) => ({
                      ...prev,
                      showColorPanel: !prev.showColorPanel,
                      showLinkInput: false,
                    }))
                  }
                >
                  <span className="text-xs font-semibold leading-none underline decoration-2 underline-offset-2">
                    A
                  </span>
                </button>
              </div>
              <span data-doc-tb-divider="" />
              <div data-doc-tb-group="">
                <button
                  type="button"
                  aria-label="添加链接"
                  data-doc-tb-btn=""
                  onClick={() =>
                    setBubble((prev) => ({
                      ...prev,
                      showLinkInput: true,
                      showColorPanel: false,
                      linkUrl: "",
                    }))
                  }
                >
                  <Link2Icon className="size-4" />
                </button>
                <button type="button" aria-label="清除格式" data-doc-tb-btn="" onClick={clearMarks}>
                  <RemoveFormattingIcon className="size-4" />
                </button>
              </div>
              {props.onRequestComment && (
                <>
                  <span data-doc-tb-divider="" />
                  <div data-doc-tb-group="">
                    <button
                      type="button"
                      aria-label="添加评论"
                      data-doc-tb-btn=""
                      onClick={() => {
                        const editor = editorRef.current;
                        if (!editor) return;
                        let quote = "";
                        let anchorTop: number | undefined;
                        editor.action((ctx) => {
                          const view = ctx.get(editorViewCtx);
                          const { from, to } = view.state.selection;
                          quote = view.state.doc.textBetween(from, to, " ").trim().slice(0, 300);
                          try {
                            anchorTop = view.coordsAtPos(from).top;
                          } catch {
                            anchorTop = undefined;
                          }
                        });
                        if (quote) {
                          props.onRequestComment?.(quote, anchorTop);
                          setBubble(CLOSED_BUBBLE);
                        }
                      }}
                    >
                      <MessageSquarePlusIcon className="size-4" />
                    </button>
                  </div>
                </>
              )}
            </>
          )}
        </div>
      )}

      {/* 8-column Color Palette Panel ([data-doc-color-panel]) */}
      {bubble.open && bubble.showColorPanel && (
        <div
          data-doc-color-panel=""
          style={{
            top: bubble.top + 46,
            left: Math.max(12, Math.min(window.innerWidth - 268, bubble.left + 80)),
          }}
          onMouseDown={(e) => e.preventDefault()}
        >
          <div data-doc-color-label="">文字颜色</div>
          <div data-doc-color-row="">
            {FG_COLORS.map((c) => (
              <button
                key={c.id ?? "fg-default"}
                type="button"
                aria-label={c.label}
                data-doc-color-swatch=""
                data-on={bubble.active.fg === c.id ? "true" : "false"}
                style={{ color: c.preview }}
                onClick={() => applyColor({ fg: c.id })}
              >
                A
              </button>
            ))}
          </div>
          <div data-doc-color-label="">背景高亮</div>
          <div data-doc-color-row="">
            {BG_COLORS.map((c) => (
              <button
                key={c.id ?? "bg-none"}
                type="button"
                aria-label={c.label}
                data-doc-color-swatch=""
                data-on={bubble.active.bg === c.id ? "true" : "false"}
                style={{ background: c.preview }}
                onClick={() => applyColor({ bg: c.id })}
              >
                {c.id === null ? <span className="text-2xs text-muted-foreground">/</span> : null}
              </button>
            ))}
          </div>
          <button
            type="button"
            data-doc-color-reset=""
            onClick={() => applyColor({ fg: null, bg: null })}
          >
            恢复默认颜色
          </button>
        </div>
      )}
    </div>
  );
}
