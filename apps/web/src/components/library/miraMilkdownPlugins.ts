import type { Node as ProseMirrorNode } from "@milkdown/prose/model";
import { Plugin, PluginKey } from "@milkdown/prose/state";
import {
  Decoration,
  DecorationSet,
  type EditorView,
  type NodeView,
  type ViewMutationRecord,
} from "@milkdown/prose/view";
import { $mark } from "@milkdown/utils";
import katex from "katex";

import type { LibraryHeadingItem } from "./LibraryBlockNoteEditor";

const CALLOUT_PREFIX_RE = /^\[!(NOTE|TIP|IMPORTANT|WARNING|CAUTION)\][ \t]*/i;

const CODE_LANGUAGES: ReadonlyArray<{ readonly value: string; readonly label: string }> = [
  { value: "", label: "Plain Text" },
  { value: "typescript", label: "TypeScript" },
  { value: "javascript", label: "JavaScript" },
  { value: "tsx", label: "TSX" },
  { value: "jsx", label: "JSX" },
  { value: "json", label: "JSON" },
  { value: "markdown", label: "Markdown" },
  { value: "html", label: "HTML" },
  { value: "css", label: "CSS" },
  { value: "bash", label: "Bash / Shell" },
  { value: "python", label: "Python" },
  { value: "rust", label: "Rust" },
  { value: "go", label: "Go" },
  { value: "sql", label: "SQL" },
  { value: "yaml", label: "YAML" },
  { value: "mermaid", label: "Mermaid 图表" },
  { value: "math", label: "LaTeX 数学公式" },
];

const DIAGRAM_LANGS = new Set(["mermaid"]);
const MATH_LANGS = new Set(["math", "latex", "katex"]);

let mermaidPromise: Promise<typeof import("mermaid").default> | null = null;
let mermaidCounter = 0;

function loadMermaid() {
  if (!mermaidPromise) {
    mermaidPromise = import("mermaid").then((mod) => {
      const m = mod.default;
      m.initialize({
        startOnLoad: false,
        securityLevel: "strict",
        theme: document.documentElement.classList.contains("dark") ? "dark" : "default",
      });
      return m;
    });
  }
  return mermaidPromise;
}

export function extractHeadingsFromDoc(doc: ProseMirrorNode): ReadonlyArray<LibraryHeadingItem> {
  const headings: Array<LibraryHeadingItem> = [];
  let idx = 0;
  doc.descendants((node) => {
    if (node.type.name === "heading") {
      const level = typeof node.attrs.level === "number" ? node.attrs.level : 1;
      const text = node.textContent.trim();
      if (text) {
        headings.push({
          id: `mira-h-${idx}`,
          level,
          text,
        });
      }
      idx += 1;
      return false;
    }
    return true;
  });
  return headings;
}

function buildCalloutDecorations(doc: ProseMirrorNode): DecorationSet {
  const decorations: Array<Decoration> = [];
  doc.descendants((node, pos) => {
    if (node.type.name !== "blockquote") return true;
    const first = node.firstChild;
    if (!first || !first.isTextblock) return false;
    const match = CALLOUT_PREFIX_RE.exec(first.textContent);
    if (!match) return false;
    const kind = match[1]?.toLowerCase() ?? "note";
    decorations.push(
      Decoration.node(pos, pos + node.nodeSize, {
        class: `mira-callout mira-callout--${kind}`,
        "data-tone": kind,
      }),
    );
    return false;
  });
  return decorations.length > 0 ? DecorationSet.create(doc, decorations) : DecorationSet.empty;
}

function buildHeadingIdDecorations(doc: ProseMirrorNode): DecorationSet {
  const decorations: Array<Decoration> = [];
  let idx = 0;
  doc.descendants((node, pos) => {
    if (node.type.name !== "heading") return true;
    decorations.push(
      Decoration.node(pos, pos + node.nodeSize, {
        "data-id": `mira-h-${idx}`,
      }),
    );
    idx += 1;
    return false;
  });
  return decorations.length > 0 ? DecorationSet.create(doc, decorations) : DecorationSet.empty;
}

export const miraCalloutPlugin = new Plugin({
  key: new PluginKey("miraCallout"),
  props: {
    decorations(state) {
      return buildCalloutDecorations(state.doc);
    },
  },
});

export const miraHeadingIdPlugin = new Plugin({
  key: new PluginKey("miraHeadingId"),
  props: {
    decorations(state) {
      return buildHeadingIdDecorations(state.doc);
    },
  },
});

function findTaskItemAtPointer(view: EditorView, event: MouseEvent) {
  const target = event.target instanceof HTMLElement ? event.target : null;
  if (!target) return null;
  const li = target.closest('li[data-item-type="task"]');
  if (!(li instanceof HTMLElement)) return null;
  const rect = li.getBoundingClientRect();
  // Custom 16x16 checkbox sits in the left gutter (left: 0, top: 5px)
  if (event.clientX < rect.left - 6 || event.clientX > rect.left + 22) return null;
  if (event.clientY < rect.top - 4 || event.clientY > rect.top + 30) return null;
  try {
    const domPos = view.posAtDOM(li, 0);
    const $pos = view.state.doc.resolve(domPos);
    for (let d = $pos.depth; d >= 0; d -= 1) {
      const ancestor = $pos.node(d);
      if (ancestor.type.name === "list_item") {
        return { pos: $pos.before(d), node: ancestor };
      }
    }
  } catch {
    return null;
  }
  return null;
}

export const miraTaskTogglePlugin = new Plugin({
  key: new PluginKey("miraTaskToggle"),
  props: {
    handleDOMEvents: {
      mousedown(view, event) {
        if (!view.editable || event.button !== 0) return false;
        const found = findTaskItemAtPointer(view, event);
        if (!found) return false;
        event.preventDefault();
        event.stopPropagation();
        const nextChecked = !found.node.attrs.checked;
        view.dispatch(
          view.state.tr.setNodeMarkup(found.pos, undefined, {
            ...found.node.attrs,
            checked: nextChecked,
          }),
        );
        return true;
      },
      click(view, event) {
        if (!view.editable) return false;
        const found = findTaskItemAtPointer(view, event);
        if (!found) return false;
        event.preventDefault();
        event.stopPropagation();
        return true;
      },
    },
  },
});

const MERMAID_TEMPLATES: ReadonlyArray<{ readonly label: string; readonly code: string }> = [
  {
    label: "流程图",
    code: "flowchart LR\n  A([注册/登录]) --> B[输入手机号]\n  B --> C{是否已注册?}\n  C -->|是| D[输入密码]\n  C -->|否| E[输入验证码]\n  D --> F([登录成功])\n  E --> F",
  },
  {
    label: "时序图",
    code: "sequenceDiagram\n  participant 用户\n  participant 系统\n  用户->>系统: 发起请求\n  系统-->>用户: 返回结果",
  },
  {
    label: "状态图",
    code: "stateDiagram-v2\n  [*] --> 待处理\n  待处理 --> 进行中\n  进行中 --> 已完成\n  已完成 --> [*]",
  },
  {
    label: "类图",
    code: "classDiagram\n  class Document {\n    +string title\n    +string content\n    +save()\n  }",
  },
  {
    label: "ER 图",
    code: "erDiagram\n  USER ||--o{ DOC : creates\n  DOC ||--o{ COMMENT : has",
  },
  {
    label: "甘特图",
    code: "gantt\n  title 项目进度\n  dateFormat YYYY-MM-DD\n  section 开发\n  核心实现 :a1, 2026-01-01, 5d\n  联调验收 :after a1, 3d",
  },
];

function openMermaidLightbox(svgHtml: string) {
  const isDark = document.documentElement.classList.contains("dark");
  let rotation = 0;

  const overlay = document.createElement("div");
  overlay.setAttribute("data-mermaid-lightbox", "true");
  overlay.style.cssText =
    "position:fixed;inset:0;z-index:10000;display:flex;align-items:center;justify-content:center;background:rgba(0,0,0,0.75);backdrop-filter:blur(2px);";

  const closeBtn = document.createElement("button");
  closeBtn.type = "button";
  closeBtn.textContent = "×";
  closeBtn.setAttribute("aria-label", "关闭放大预览");
  closeBtn.style.cssText =
    "position:fixed;top:20px;right:24px;z-index:10002;width:36px;height:36px;border:0;border-radius:999px;background:rgba(30,32,36,0.88);color:#fff;font-size:20px;line-height:1;cursor:pointer;display:flex;align-items:center;justify-content:center;";

  // Scrollable viewport container so zoomed SVG genuinely expands its visible/scrollable area
  const viewport = document.createElement("div");
  viewport.style.cssText =
    "width:92vw;height:82vh;overflow:auto;display:flex;align-items:center;justify-content:center;padding:24px;";

  const card = document.createElement("div");
  card.style.cssText = `flex:none;display:inline-flex;align-items:center;justify-content:center;padding:24px 32px;border-radius:10px;background:${isDark ? "#1e2025" : "#ffffff"};box-shadow:0 24px 64px -12px rgba(0,0,0,0.5);`;
  card.innerHTML = svgHtml;

  const svgEl = card.querySelector("svg");
  let baseW = 640;
  let baseH = 360;
  if (svgEl) {
    svgEl.style.maxWidth = "none";
    svgEl.style.maxHeight = "none";
    svgEl.style.display = "block";
    const vb = svgEl.viewBox?.baseVal;
    if (vb && vb.width > 0 && vb.height > 0) {
      baseW = vb.width;
      baseH = vb.height;
    } else {
      const r = svgEl.getBoundingClientRect();
      if (r.width > 0 && r.height > 0) {
        baseW = r.width;
        baseH = r.height;
      }
    }
  }

  // Start fitted neatly to viewport
  const fitScale = Math.min(
    (window.innerWidth * 0.82) / Math.max(1, baseW),
    (window.innerHeight * 0.68) / Math.max(1, baseH),
    1.5,
  );
  let scale = Math.max(0.5, Number(fitScale.toFixed(2)));

  viewport.appendChild(card);

  const bar = document.createElement("div");
  bar.style.cssText =
    "position:fixed;bottom:28px;left:50%;transform:translateX(-50%);z-index:10002;display:inline-flex;align-items:center;gap:4px;height:40px;padding:0 10px;border-radius:10px;background:rgba(24,26,30,0.92);color:#f3f4f6;font-size:13px;box-shadow:0 8px 24px rgba(0,0,0,0.35);user-select:none;";

  const makeBarBtn = (label: string, aria: string, onClick: () => void) => {
    const b = document.createElement("button");
    b.type = "button";
    b.textContent = label;
    b.setAttribute("aria-label", aria);
    b.style.cssText =
      "height:28px;min-width:28px;padding:0 7px;border:0;border-radius:6px;background:transparent;color:#f3f4f6;font-size:13px;cursor:pointer;";
    b.addEventListener("mouseenter", () => {
      b.style.background = "rgba(255,255,255,0.14)";
    });
    b.addEventListener("mouseleave", () => {
      b.style.background = "transparent";
    });
    b.addEventListener("click", (e) => {
      e.stopPropagation();
      onClick();
    });
    return b;
  };

  const pctLabel = document.createElement("span");
  pctLabel.style.cssText =
    "min-width:48px;text-align:center;font-variant-numeric:tabular-nums;font-size:12.5px;";

  const applyScale = () => {
    const w = Math.round(baseW * scale);
    const h = Math.round(baseH * scale);
    if (svgEl) {
      svgEl.setAttribute("width", String(w));
      svgEl.setAttribute("height", String(h));
      svgEl.style.width = `${w}px`;
      svgEl.style.height = `${h}px`;
    }
    card.style.transform = rotation === 0 ? "none" : `rotate(${rotation}deg)`;
    pctLabel.textContent = `${Math.round(scale * 100)}%`;
  };
  applyScale();

  bar.appendChild(
    makeBarBtn("−", "缩小", () => {
      scale = Math.max(0.25, Number((scale - 0.2).toFixed(2)));
      applyScale();
    }),
  );
  bar.appendChild(pctLabel);
  bar.appendChild(
    makeBarBtn("+", "放大", () => {
      scale = Math.min(4, Number((scale + 0.2).toFixed(2)));
      applyScale();
    }),
  );
  bar.appendChild(
    makeBarBtn("1:1", "重置缩放", () => {
      scale = 1;
      rotation = 0;
      applyScale();
    }),
  );
  bar.appendChild(
    makeBarBtn("↻", "旋转 90°", () => {
      rotation = (rotation + 90) % 360;
      applyScale();
    }),
  );

  const onKey = (e: KeyboardEvent) => {
    if (e.key === "Escape") {
      e.preventDefault();
      e.stopPropagation();
      close();
    }
  };
  const onWheel = (e: WheelEvent) => {
    e.preventDefault();
    const delta = e.deltaY < 0 ? 0.12 : -0.12;
    scale = Math.max(0.25, Math.min(4, Number((scale + delta).toFixed(2))));
    applyScale();
  };
  const close = () => {
    window.removeEventListener("keydown", onKey, true);
    overlay.removeEventListener("wheel", onWheel);
    overlay.remove();
  };

  closeBtn.addEventListener("click", close);
  overlay.addEventListener("click", (e) => {
    if (e.target === overlay || e.target === viewport) close();
  });
  overlay.addEventListener("wheel", onWheel, { passive: false });
  window.addEventListener("keydown", onKey, true);

  overlay.appendChild(viewport);
  overlay.appendChild(closeBtn);
  overlay.appendChild(bar);
  document.body.appendChild(overlay);
}

type MermaidViewMode = "split" | "code" | "preview";

class MiraCodeBlockNodeView implements NodeView {
  dom: HTMLDivElement;
  contentDOM: HTMLElement;
  private bar: HTMLDivElement;
  private langBtn: HTMLButtonElement;
  private templateBtn: HTMLButtonElement;
  private toggleBtn: HTMLButtonElement;
  private fullscreenBtn: HTMLButtonElement;
  private copyBtn: HTMLButtonElement;
  private dropdown: HTMLDivElement | null = null;
  private splitWrapEl: HTMLDivElement;
  private previewEl: HTMLDivElement;
  private sourceWrapEl: HTMLDivElement;
  private sourceArea: HTMLTextAreaElement;
  private preEl: HTMLPreElement;
  private node: ProseMirrorNode;
  private view: EditorView;
  private getPos: () => number | undefined;
  private showSource = false;
  private viewMode: MermaidViewMode = "split";
  private fullscreen = false;
  private fsOverlay: HTMLDivElement | null = null;
  private fsSourceArea: HTMLTextAreaElement | null = null;
  private fsPreviewEl: HTMLDivElement | null = null;
  private escListener: ((e: KeyboardEvent) => void) | null = null;
  private copyTimer: number | null = null;
  private outsideListener: ((event: MouseEvent) => void) | null = null;
  private syncTimer: number | null = null;

  constructor(node: ProseMirrorNode, view: EditorView, getPos: () => number | undefined) {
    this.node = node;
    this.view = view;
    this.getPos = getPos;

    this.dom = document.createElement("div");
    this.dom.className = "doc-code";

    this.bar = document.createElement("div");
    this.bar.className = "doc-code-bar";
    this.bar.contentEditable = "false";

    this.langBtn = document.createElement("button");
    this.langBtn.type = "button";
    this.langBtn.className = "doc-code-lang";
    this.langBtn.disabled = !view.editable;
    this.langBtn.addEventListener("mousedown", (e) => {
      e.preventDefault();
      e.stopPropagation();
    });
    this.langBtn.addEventListener("click", (e) => {
      e.preventDefault();
      e.stopPropagation();
      this.toggleDropdown();
    });

    const actions = document.createElement("div");
    actions.className = "doc-code-actions";

    this.templateBtn = document.createElement("button");
    this.templateBtn.type = "button";
    this.templateBtn.className = "doc-code-toggle";
    this.templateBtn.textContent = "模板";
    this.templateBtn.addEventListener("mousedown", (e) => {
      e.preventDefault();
      e.stopPropagation();
    });
    this.templateBtn.addEventListener("click", (e) => {
      e.preventDefault();
      e.stopPropagation();
      this.toggleTemplateDropdown();
    });

    this.toggleBtn = document.createElement("button");
    this.toggleBtn.type = "button";
    this.toggleBtn.className = "doc-code-toggle";
    this.toggleBtn.addEventListener("mousedown", (e) => {
      e.preventDefault();
      e.stopPropagation();
    });
    this.toggleBtn.addEventListener("click", (e) => {
      e.preventDefault();
      e.stopPropagation();
      if (DIAGRAM_LANGS.has(this.language)) {
        this.toggleViewDropdown();
      } else {
        this.togglePreviewMode();
      }
    });

    this.copyBtn = document.createElement("button");
    this.copyBtn.type = "button";
    this.copyBtn.className = "doc-code-copy";
    this.copyBtn.textContent = "复制";
    this.copyBtn.addEventListener("mousedown", (e) => {
      e.preventDefault();
      e.stopPropagation();
    });
    this.copyBtn.addEventListener("click", (e) => {
      e.preventDefault();
      e.stopPropagation();
      void navigator.clipboard?.writeText(this.node.textContent);
      this.copyBtn.textContent = "已复制";
      this.copyBtn.classList.add("is-copied");
      if (this.copyTimer !== null) window.clearTimeout(this.copyTimer);
      this.copyTimer = window.setTimeout(() => {
        this.copyBtn.textContent = "复制";
        this.copyBtn.classList.remove("is-copied");
        this.copyTimer = null;
      }, 1500);
    });

    this.fullscreenBtn = document.createElement("button");
    this.fullscreenBtn.type = "button";
    this.fullscreenBtn.className = "doc-code-toggle";
    this.fullscreenBtn.textContent = "全屏";
    this.fullscreenBtn.setAttribute("aria-label", "全屏编辑 Mermaid 图表");
    this.fullscreenBtn.addEventListener("mousedown", (e) => {
      e.preventDefault();
      e.stopPropagation();
    });
    this.fullscreenBtn.addEventListener("click", (e) => {
      e.preventDefault();
      e.stopPropagation();
      this.setFullscreen(!this.fullscreen);
    });

    actions.appendChild(this.templateBtn);
    actions.appendChild(this.toggleBtn);
    actions.appendChild(this.fullscreenBtn);
    actions.appendChild(this.copyBtn);
    this.bar.appendChild(this.langBtn);
    this.bar.appendChild(actions);

    this.previewEl = document.createElement("div");
    this.previewEl.className = "doc-code-preview";
    this.previewEl.contentEditable = "false";
    this.previewEl.style.display = "none";
    this.previewEl.addEventListener("dblclick", (e) => {
      if (!this.view.editable) return;
      e.preventDefault();
      e.stopPropagation();
      if (!this.showSource) {
        this.setShowSource(true);
      }
    });

    // Dedicated Mira/Feishu split pane for Mermaid & KaTeX
    this.splitWrapEl = document.createElement("div");
    this.splitWrapEl.contentEditable = "false";
    this.splitWrapEl.className = "doc-mermaid-split";
    this.splitWrapEl.setAttribute("data-view", "split");

    this.sourceWrapEl = document.createElement("div");
    this.sourceWrapEl.contentEditable = "false";
    this.sourceWrapEl.className = "doc-mermaid-source-pane";

    this.sourceArea = document.createElement("textarea");
    this.sourceArea.spellcheck = false;
    this.sourceArea.style.width = "100%";
    this.sourceArea.style.minHeight = "150px";
    this.sourceArea.style.resize = "vertical";
    this.sourceArea.style.border = "0";
    this.sourceArea.style.background = "transparent";
    this.sourceArea.style.color = "var(--fs-text, #1f2329)";
    this.sourceArea.style.fontFamily = "var(--fs-mono, ui-monospace, monospace)";
    this.sourceArea.style.fontSize = "13px";
    this.sourceArea.style.lineHeight = "1.65";
    this.sourceArea.style.outline = "none";
    this.sourceArea.addEventListener("input", () => {
      const nextText = this.sourceArea.value;
      if (this.syncTimer !== null) window.clearTimeout(this.syncTimer);
      this.syncTimer = window.setTimeout(() => {
        this.syncTimer = null;
        this.syncSourceToDoc(nextText);
      }, 60);
    });
    this.sourceArea.addEventListener("blur", () => {
      if (this.syncTimer !== null) {
        window.clearTimeout(this.syncTimer);
        this.syncTimer = null;
      }
      this.syncSourceToDoc(this.sourceArea.value);
    });
    this.sourceArea.addEventListener("keydown", (e) => {
      e.stopPropagation();
      if ((e.metaKey || e.ctrlKey) && e.key === "Enter") {
        e.preventDefault();
        this.syncSourceToDoc(this.sourceArea.value);
        if (DIAGRAM_LANGS.has(this.language)) {
          this.viewMode = "preview";
          this.syncMode();
        } else {
          this.setShowSource(false);
        }
      }
    });
    this.sourceWrapEl.appendChild(this.sourceArea);

    this.preEl = document.createElement("pre");
    this.contentDOM = document.createElement("code");
    this.preEl.appendChild(this.contentDOM);

    this.splitWrapEl.appendChild(this.sourceWrapEl);
    this.splitWrapEl.appendChild(this.previewEl);

    this.dom.appendChild(this.bar);
    this.dom.appendChild(this.splitWrapEl);
    this.dom.appendChild(this.preEl);

    this.syncMeta();
  }

  private get language(): string {
    return String(this.node.attrs.language ?? "")
      .trim()
      .toLowerCase();
  }

  private get isRenderable(): boolean {
    return DIAGRAM_LANGS.has(this.language) || MATH_LANGS.has(this.language);
  }

  private syncMeta() {
    const lang = this.language;
    const found = CODE_LANGUAGES.find((l) => l.value === lang);
    this.langBtn.textContent = found ? found.label : lang || "Plain Text";
    this.langBtn.disabled = !this.view.editable;
    this.dom.setAttribute("data-language", lang);
    this.syncMode();
  }

  private syncSourceToDoc(nextText: string) {
    if (nextText === this.node.textContent) return;
    const pos = this.getPos();
    if (pos === undefined) return;
    const { schema } = this.view.state;
    const content = nextText.length > 0 ? schema.text(nextText) : undefined;
    const tr = this.view.state.tr.replaceWith(
      pos + 1,
      pos + this.node.nodeSize - 1,
      content ? [content] : [],
    );
    this.view.dispatch(tr);
  }

  private setShowSource(next: boolean) {
    if (!next && this.showSource) {
      this.syncSourceToDoc(this.sourceArea.value);
    }
    this.showSource = next;
    if (next) {
      this.sourceArea.value = this.node.textContent;
      this.syncMode();
      window.requestAnimationFrame(() => {
        this.sourceArea.focus();
      });
    } else {
      this.syncMode();
    }
  }

  private togglePreviewMode() {
    this.setShowSource(!this.showSource);
  }

  private toggleTemplateDropdown() {
    if (this.dropdown) {
      this.closeDropdown();
      return;
    }
    const menu = document.createElement("div");
    menu.className = "doc-code-langs";
    menu.style.left = "auto";
    menu.style.right = "72px";
    menu.style.width = "144px";
    for (const tpl of MERMAID_TEMPLATES) {
      const btn = document.createElement("button");
      btn.type = "button";
      btn.className = "doc-code-langs-row";
      btn.textContent = tpl.label;
      btn.addEventListener("mousedown", (e) => {
        e.preventDefault();
        e.stopPropagation();
      });
      btn.addEventListener("click", (e) => {
        e.preventDefault();
        e.stopPropagation();
        this.sourceArea.value = tpl.code;
        this.syncSourceToDoc(tpl.code);
        this.closeDropdown();
        this.renderPreview();
      });
      menu.appendChild(btn);
    }
    this.dropdown = menu;
    this.dom.appendChild(menu);
    this.outsideListener = (e: MouseEvent) => {
      if (!menu.contains(e.target as Node) && e.target !== this.templateBtn) {
        this.closeDropdown();
      }
    };
    window.setTimeout(() => {
      if (this.outsideListener) document.addEventListener("mousedown", this.outsideListener);
    }, 0);
  }

  private toggleViewDropdown() {
    if (this.dropdown) {
      this.closeDropdown();
      return;
    }
    const menu = document.createElement("div");
    menu.className = "doc-code-langs";
    menu.style.left = "auto";
    menu.style.right = "8px";
    menu.style.width = "156px";
    const modes: ReadonlyArray<{ readonly id: MermaidViewMode; readonly label: string }> = [
      { id: "split", label: "展示代码和图表" },
      { id: "code", label: "仅展示代码" },
      { id: "preview", label: "仅展示图表" },
    ];
    for (const m of modes) {
      const btn = document.createElement("button");
      btn.type = "button";
      btn.className = "doc-code-langs-row";
      btn.textContent = this.viewMode === m.id ? `${m.label}  ✓` : m.label;
      if (this.viewMode === m.id) btn.setAttribute("data-on", "true");
      btn.addEventListener("mousedown", (e) => {
        e.preventDefault();
        e.stopPropagation();
      });
      btn.addEventListener("click", (e) => {
        e.preventDefault();
        e.stopPropagation();
        this.viewMode = m.id;
        this.syncMode();
        this.closeDropdown();
      });
      menu.appendChild(btn);
    }
    this.dropdown = menu;
    this.dom.appendChild(menu);
    this.outsideListener = (e: MouseEvent) => {
      if (!menu.contains(e.target as Node) && e.target !== this.toggleBtn) {
        this.closeDropdown();
      }
    };
    window.setTimeout(() => {
      if (this.outsideListener) document.addEventListener("mousedown", this.outsideListener);
    }, 0);
  }

  private setFullscreen(next: boolean) {
    if (this.fullscreen === next) return;
    this.fullscreen = next;
    this.fullscreenBtn.textContent = next ? "退出全屏" : "全屏";
    this.fullscreenBtn.setAttribute("aria-label", next ? "退出全屏" : "全屏编辑 Mermaid 图表");

    if (next) {
      const isDark = document.documentElement.classList.contains("dark");
      const bgPage = isDark ? "#1a1b1f" : "#f5f6f7";
      const bgCard = isDark ? "#222429" : "#ffffff";
      const borderCol = isDark ? "#3e4148" : "#dee0e3";
      const textCol = isDark ? "#ebebeb" : "#1f2329";
      const mutedCol = isDark ? "#a6a6a6" : "#646a73";

      const overlay = document.createElement("div");
      overlay.setAttribute("data-mermaid-fs-overlay", "true");
      overlay.style.cssText = `position:fixed;inset:0;z-index:9999;display:flex;flex-direction:column;background:${bgPage};color:${textCol};`;

      // Top header bar (× 退出 | 文本绘图 | 复制)
      const header = document.createElement("div");
      header.style.cssText = `display:flex;height:52px;align-items:center;justify-content:space-between;padding:0 20px;background:${bgCard};border-bottom:1px solid ${borderCol};flex-shrink:0;`;

      const leftGroup = document.createElement("div");
      leftGroup.style.cssText = "display:flex;align-items:center;gap:14px;";

      const exitBtn = document.createElement("button");
      exitBtn.type = "button";
      exitBtn.textContent = "× 退出";
      exitBtn.setAttribute("aria-label", "退出全屏");
      exitBtn.style.cssText = `height:30px;padding:0 10px;border:0;border-radius:6px;background:transparent;color:${textCol};font-size:13px;font-weight:500;cursor:pointer;`;
      exitBtn.addEventListener("click", () => this.setFullscreen(false));

      const title = document.createElement("span");
      title.textContent = "文本绘图 (Mermaid)";
      title.style.cssText = `font-size:14px;font-weight:600;color:${textCol};`;

      leftGroup.appendChild(exitBtn);
      leftGroup.appendChild(title);

      const copyBtn = document.createElement("button");
      copyBtn.type = "button";
      copyBtn.textContent = "复制代码";
      copyBtn.style.cssText = `height:30px;padding:0 10px;border:1px solid ${borderCol};border-radius:6px;background:transparent;color:${mutedCol};font-size:12px;cursor:pointer;`;
      copyBtn.addEventListener("click", () => {
        void navigator.clipboard?.writeText(this.fsSourceArea?.value ?? this.node.textContent);
        copyBtn.textContent = "已复制";
        window.setTimeout(() => {
          copyBtn.textContent = "复制代码";
        }, 1400);
      });

      header.appendChild(leftGroup);
      header.appendChild(copyBtn);

      // Two-column split workspace
      const body = document.createElement("div");
      body.style.cssText =
        "flex:1;min-height:0;display:grid;grid-template-columns:1fr 1fr;gap:16px;padding:16px;";

      const leftCard = document.createElement("div");
      leftCard.style.cssText = `display:flex;flex-direction:column;min-height:0;border-radius:12px;border:1px solid ${borderCol};background:${bgCard};overflow:hidden;`;
      const leftHead = document.createElement("div");
      leftHead.textContent = "代码";
      leftHead.style.cssText = `padding:10px 16px;border-bottom:1px solid ${borderCol};font-size:13px;font-weight:500;color:${mutedCol};`;
      const fsTextarea = document.createElement("textarea");
      fsTextarea.spellcheck = false;
      fsTextarea.value = this.sourceArea.value || this.node.textContent;
      fsTextarea.style.cssText = `flex:1;width:100%;min-height:0;border:0;outline:none;resize:none;padding:16px 20px;background:transparent;color:${textCol};font-family:ui-monospace,SFMono-Regular,Menlo,Monaco,Consolas,monospace;font-size:13.5px;line-height:1.7;`;
      fsTextarea.addEventListener("input", () => {
        const val = fsTextarea.value;
        this.sourceArea.value = val;
        if (this.syncTimer !== null) window.clearTimeout(this.syncTimer);
        this.syncTimer = window.setTimeout(() => {
          this.syncTimer = null;
          this.syncSourceToDoc(val);
        }, 60);
        void this.renderInto(this.fsPreviewEl, val);
      });
      leftCard.appendChild(leftHead);
      leftCard.appendChild(fsTextarea);

      const rightCard = document.createElement("div");
      rightCard.style.cssText = `display:flex;flex-direction:column;min-height:0;border-radius:12px;border:1px solid ${borderCol};background:${bgCard};overflow:hidden;`;
      const rightHead = document.createElement("div");
      rightHead.textContent = "图表";
      rightHead.style.cssText = `padding:10px 16px;border-bottom:1px solid ${borderCol};font-size:13px;font-weight:500;color:${mutedCol};`;
      const fsPreview = document.createElement("div");
      fsPreview.style.cssText =
        "flex:1;min-height:0;overflow:auto;display:flex;align-items:center;justify-content:center;padding:24px;";
      rightCard.appendChild(rightHead);
      rightCard.appendChild(fsPreview);

      body.appendChild(leftCard);
      body.appendChild(rightCard);
      overlay.appendChild(header);
      overlay.appendChild(body);
      document.body.appendChild(overlay);

      this.fsOverlay = overlay;
      this.fsSourceArea = fsTextarea;
      this.fsPreviewEl = fsPreview;
      void this.renderInto(fsPreview, fsTextarea.value);

      this.escListener = (e: KeyboardEvent) => {
        if (e.key === "Escape") {
          e.preventDefault();
          e.stopPropagation();
          this.setFullscreen(false);
        }
      };
      window.addEventListener("keydown", this.escListener, true);
      window.requestAnimationFrame(() => fsTextarea.focus());
    } else {
      if (this.escListener) {
        window.removeEventListener("keydown", this.escListener, true);
        this.escListener = null;
      }
      if (this.fsSourceArea) {
        const finalText = this.fsSourceArea.value;
        this.sourceArea.value = finalText;
        this.syncSourceToDoc(finalText);
      }
      this.fsOverlay?.remove();
      this.fsOverlay = null;
      this.fsSourceArea = null;
      this.fsPreviewEl = null;
      this.syncMode();
    }
  }

  private async renderInto(targetEl: HTMLDivElement | null, rawSource: string) {
    if (!targetEl) return;
    const source = rawSource.trim();
    if (!source) {
      targetEl.innerHTML = "";
      return;
    }
    const renderId = `mira-mermaid-fs-${++mermaidCounter}`;
    try {
      const mermaid = await loadMermaid();
      const isDark = document.documentElement.classList.contains("dark");
      mermaid.initialize({
        startOnLoad: false,
        securityLevel: "strict",
        theme: isDark ? "dark" : "default",
      });
      const { svg } = await mermaid.render(renderId, source);
      if (targetEl.isConnected) {
        targetEl.innerHTML = svg;
        targetEl.style.color = "";
        const svgEl = targetEl.querySelector("svg");
        if (svgEl) {
          svgEl.style.cursor = "zoom-in";
          svgEl.addEventListener("click", (e) => {
            e.stopPropagation();
            openMermaidLightbox(svg);
          });
        }
      }
    } catch (err: unknown) {
      document.getElementById(`d${renderId}`)?.remove();
      document.getElementById(renderId)?.remove();
      if (targetEl.isConnected) {
        targetEl.style.color = "#dc2626";
        targetEl.textContent = `语法待完善：${err instanceof Error ? err.message : String(err)}`;
      }
    }
  }

  private syncMode() {
    if (!this.isRenderable) {
      this.templateBtn.style.display = "none";
      this.toggleBtn.style.display = "none";
      this.fullscreenBtn.style.display = "none";
      this.splitWrapEl.style.display = "none";
      this.preEl.style.display = "block";
      this.dom.classList.remove("is-previewing");
      return;
    }

    this.preEl.style.display = "none";
    this.toggleBtn.style.display = "inline-flex";

    // Feishu split-view Mermaid editor
    if (DIAGRAM_LANGS.has(this.language)) {
      this.templateBtn.style.display = this.view.editable ? "inline-flex" : "none";
      this.fullscreenBtn.style.display = "inline-flex";
      this.toggleBtn.textContent = "视图";
      this.splitWrapEl.style.display = "grid";
      this.splitWrapEl.setAttribute("data-view", this.viewMode);
      this.sourceWrapEl.style.display = this.viewMode === "preview" ? "none" : "flex";
      this.previewEl.style.display = this.viewMode === "code" ? "none" : "flex";
      if (this.syncTimer === null && document.activeElement !== this.sourceArea) {
        this.sourceArea.value = this.node.textContent;
      }
      if (this.viewMode !== "code" && this.node.textContent.trim().length > 0) {
        this.renderPreview();
      }
      return;
    }

    // KaTeX math block toggle
    this.templateBtn.style.display = "none";
    this.fullscreenBtn.style.display = "none";
    this.splitWrapEl.style.display = "grid";
    if (!this.showSource && this.node.textContent.trim().length > 0) {
      this.toggleBtn.textContent = "源码";
      this.splitWrapEl.setAttribute("data-view", "preview");
      this.sourceWrapEl.style.display = "none";
      this.previewEl.style.display = "flex";
      this.renderPreview();
    } else {
      this.toggleBtn.textContent = "预览";
      this.splitWrapEl.setAttribute("data-view", "code");
      this.sourceWrapEl.style.display = "flex";
      this.previewEl.style.display = "none";
      if (this.syncTimer === null && document.activeElement !== this.sourceArea) {
        this.sourceArea.value = this.node.textContent;
      }
    }
  }

  private renderPreview() {
    const lang = this.language;
    const source = this.node.textContent.trim();
    this.previewEl.classList.remove("is-error");

    if (MATH_LANGS.has(lang)) {
      try {
        this.previewEl.innerHTML = katex.renderToString(source, {
          displayMode: true,
          throwOnError: false,
        });
      } catch (err) {
        this.previewEl.classList.add("is-error");
        this.previewEl.textContent = err instanceof Error ? err.message : String(err);
      }
      return;
    }

    if (DIAGRAM_LANGS.has(lang)) {
      const renderId = `mira-mermaid-${++mermaidCounter}`;
      void loadMermaid()
        .then(async (mermaid) => {
          const isDark = document.documentElement.classList.contains("dark");
          mermaid.initialize({
            startOnLoad: false,
            securityLevel: "strict",
            theme: isDark ? "dark" : "default",
          });
          const { svg } = await mermaid.render(renderId, source);
          if (this.isRenderable && !this.showSource && this.node.textContent.trim() === source) {
            this.previewEl.innerHTML = svg;
            const svgEl = this.previewEl.querySelector("svg");
            if (svgEl) {
              svgEl.style.cursor = "zoom-in";
              svgEl.addEventListener("click", (e) => {
                e.preventDefault();
                e.stopPropagation();
                openMermaidLightbox(svg);
              });
            }
          }
        })
        .catch((err: unknown) => {
          document.getElementById(`d${renderId}`)?.remove();
          document.getElementById(renderId)?.remove();
          if (this.isRenderable && !this.showSource) {
            this.previewEl.classList.add("is-error");
            this.previewEl.textContent = `语法待完善：${err instanceof Error ? err.message : String(err)}`;
          }
        });
    }
  }

  private closeDropdown() {
    if (this.dropdown) {
      this.dropdown.remove();
      this.dropdown = null;
    }
    if (this.outsideListener) {
      document.removeEventListener("mousedown", this.outsideListener);
      this.outsideListener = null;
    }
  }

  private toggleDropdown() {
    if (this.dropdown) {
      this.closeDropdown();
      return;
    }
    const menu = document.createElement("div");
    menu.className = "doc-code-langs";
    const current = this.language;
    for (const item of CODE_LANGUAGES) {
      const btn = document.createElement("button");
      btn.type = "button";
      btn.className = "doc-code-langs-row";
      btn.textContent = item.label;
      if (item.value === current) {
        btn.setAttribute("data-on", "true");
      }
      btn.addEventListener("mousedown", (e) => {
        e.preventDefault();
        e.stopPropagation();
      });
      btn.addEventListener("click", (e) => {
        e.preventDefault();
        e.stopPropagation();
        const pos = this.getPos();
        if (pos !== undefined) {
          this.view.dispatch(
            this.view.state.tr.setNodeMarkup(pos, undefined, {
              ...this.node.attrs,
              language: item.value,
            }),
          );
        }
        this.closeDropdown();
      });
      menu.appendChild(btn);
    }
    this.dropdown = menu;
    this.dom.appendChild(menu);
    this.outsideListener = (e: MouseEvent) => {
      if (!menu.contains(e.target as Node) && e.target !== this.langBtn) {
        this.closeDropdown();
      }
    };
    window.setTimeout(() => {
      if (this.outsideListener) {
        document.addEventListener("mousedown", this.outsideListener);
      }
    }, 0);
  }

  update(node: ProseMirrorNode) {
    if (node.type !== this.node.type) return false;
    this.node = node;
    this.syncMeta();
    return true;
  }

  stopEvent(event: Event) {
    const target = event.target as HTMLElement | null;
    if (!target) return false;
    return (
      this.bar.contains(target) ||
      this.splitWrapEl.contains(target) ||
      Boolean(this.dropdown?.contains(target))
    );
  }

  ignoreMutation(mutation: ViewMutationRecord) {
    if (mutation.type === "selection") return false;
    if (mutation.type === "attributes" && mutation.target === this.dom) return true;
    if (
      this.bar.contains(mutation.target) ||
      this.splitWrapEl.contains(mutation.target) ||
      this.dropdown?.contains(mutation.target) ||
      (mutation.target instanceof HTMLElement && mutation.target.closest(".doc-code-langs")) ||
      Array.from(mutation.addedNodes).some(
        (n) => n instanceof HTMLElement && n.classList.contains("doc-code-langs"),
      ) ||
      Array.from(mutation.removedNodes).some(
        (n) => n instanceof HTMLElement && n.classList.contains("doc-code-langs"),
      )
    ) {
      return true;
    }
    return false;
  }

  destroy() {
    if (this.fullscreen) {
      this.setFullscreen(false);
    }
    if (this.escListener) {
      window.removeEventListener("keydown", this.escListener, true);
      this.escListener = null;
    }
    this.closeDropdown();
    if (this.syncTimer !== null) {
      window.clearTimeout(this.syncTimer);
      this.syncTimer = null;
    }
    if (this.copyTimer !== null) {
      window.clearTimeout(this.copyTimer);
      this.copyTimer = null;
    }
  }
}

export const miraCodeBlockPlugin = new Plugin({
  key: new PluginKey("miraCodeBlock"),
  props: {
    nodeViews: {
      code_block(node, view, getPos) {
        return new MiraCodeBlockNodeView(node, view, getPos);
      },
    },
  },
});

export const miraEmptyHintPlugin = new Plugin({
  key: new PluginKey("miraEmptyHint"),
  props: {
    decorations(state) {
      const { doc } = state;
      if (
        doc.childCount === 1 &&
        doc.firstChild?.type.name === "paragraph" &&
        doc.firstChild.content.size === 0
      ) {
        return DecorationSet.create(doc, [
          Decoration.node(0, doc.firstChild.nodeSize, {
            class: "is-empty-hint",
            "data-placeholder": "输入文本，或输入 / 插入标题、待办、表格、代码块和图表…",
          }),
        ]);
      }
      return DecorationSet.empty;
    },
  },
});

export interface CommentAnchor {
  readonly id: string;
  readonly quote: string;
}

export interface CommentHighlightState {
  readonly anchors: ReadonlyArray<CommentAnchor>;
  readonly activeId: string | null;
  readonly draftQuote?: string | null;
}

export const miraCommentHighlightKey = new PluginKey<CommentHighlightState>("miraCommentHighlight");

function buildCommentDecorations(doc: ProseMirrorNode, meta: CommentHighlightState): DecorationSet {
  const { anchors, activeId, draftQuote } = meta;
  const effectiveAnchors: ReadonlyArray<CommentAnchor & { readonly isDraft?: boolean }> =
    draftQuote && draftQuote.trim()
      ? [...anchors, { id: "__draft__", quote: draftQuote.trim(), isDraft: true }]
      : anchors;
  if (effectiveAnchors.length === 0) return DecorationSet.empty;
  const decorations: Array<Decoration> = [];

  for (const anchor of effectiveAnchors) {
    const q = anchor.quote.trim();
    if (!q) continue;
    let matched = false;
    doc.descendants((node, pos) => {
      if (matched || !node.isTextblock) return !matched;
      const text = node.textContent;
      const idx = text.indexOf(q);
      if (idx !== -1) {
        const from = pos + 1 + idx;
        const to = from + q.length;
        const cls =
          activeId === anchor.id || anchor.isDraft
            ? "mira-comment-mark is-active"
            : "mira-comment-mark";
        decorations.push(
          Decoration.inline(from, to, {
            class: cls,
            "data-comment-id": anchor.id,
          }),
        );
        matched = true;
      }
      return false;
    });
  }

  return decorations.length > 0 ? DecorationSet.create(doc, decorations) : DecorationSet.empty;
}

export function createMiraCommentHighlightPlugin(onCommentClick: (commentId: string) => void) {
  return new Plugin<CommentHighlightState>({
    key: miraCommentHighlightKey,
    state: {
      init: () => ({ anchors: [], activeId: null }),
      apply(tr, prev) {
        const next = tr.getMeta(miraCommentHighlightKey) as CommentHighlightState | undefined;
        return next ?? prev;
      },
    },
    props: {
      decorations(state) {
        const meta = miraCommentHighlightKey.getState(state);
        if (!meta) return DecorationSet.empty;
        return buildCommentDecorations(state.doc, meta);
      },
      handleDOMEvents: {
        click(_view, event) {
          const target = event.target instanceof HTMLElement ? event.target : null;
          if (!target) return false;
          const markEl = target.closest("[data-comment-id]");
          if (!(markEl instanceof HTMLElement)) return false;
          const id = markEl.getAttribute("data-comment-id");
          if (!id) return false;
          onCommentClick(id);
          return false;
        },
      },
    },
  });
}

export const miraColorMark = $mark("miraColor", () => ({
  attrs: {
    fg: { default: null as string | null },
    bg: { default: null as string | null },
  },
  parseDOM: [
    {
      tag: "span[data-fg], span[data-bg]",
      getAttrs: (dom) => {
        if (!(dom instanceof HTMLElement)) return false;
        const fg = dom.getAttribute("data-fg");
        const bg = dom.getAttribute("data-bg");
        if (!fg && !bg) return false;
        return { fg, bg };
      },
    },
  ],
  toDOM: (mark) => {
    const attrs: Record<string, string> = {};
    if (typeof mark.attrs.fg === "string" && mark.attrs.fg) attrs["data-fg"] = mark.attrs.fg;
    if (typeof mark.attrs.bg === "string" && mark.attrs.bg) attrs["data-bg"] = mark.attrs.bg;
    return ["span", attrs, 0];
  },
  parseMarkdown: {
    match: () => false,
    runner: () => {},
  },
  toMarkdown: {
    match: (mark) => mark.type.name === "miraColor",
    runner: (state, mark) => {
      const fg = typeof mark.attrs.fg === "string" && mark.attrs.fg ? mark.attrs.fg : "";
      const bg = typeof mark.attrs.bg === "string" && mark.attrs.bg ? mark.attrs.bg : "";
      const attrs = [fg ? `data-fg="${fg}"` : "", bg ? `data-bg="${bg}"` : ""]
        .filter(Boolean)
        .join(" ");
      state.openNode("html", undefined, { value: `<span ${attrs}>` });
      state.closeNode();
    },
  },
}));
