import { Crepe, CrepeFeature } from "@milkdown/crepe";
import "@milkdown/crepe/theme/common/style.css";
import { serializerCtx } from "@milkdown/kit/core";
import { Plugin } from "@milkdown/kit/prose/state";
import { $prose } from "@milkdown/kit/utils";
import { useEffect, useEffectEvent, useRef } from "react";

import "./library-crepe.css";

export interface LibraryMilkdownEditorProps {
  readonly defaultValue: string;
  readonly readOnly?: boolean;
  readonly placeholder?: string;
  readonly onChange: (markdown: string) => void;
  readonly onSave?: () => void;
}

/**
 * Milkdown Crepe WYSIWYG Markdown editor.
 * Markdown is the single source of truth; changes emit synchronously via ProseMirror's
 * view.update (bypassing Crepe's 200ms markdownUpdated debounce so switching docs or
 * pressing Cmd+S never drops the last keystrokes).
 */
export function LibraryMilkdownEditor(props: LibraryMilkdownEditorProps) {
  const rootRef = useRef<HTMLDivElement | null>(null);
  const emitChange = useEffectEvent((markdown: string) => props.onChange(markdown));
  const emitSave = useEffectEvent(() => props.onSave?.());

  const initialValueRef = useRef(props.defaultValue);
  const readOnlyRef = useRef(props.readOnly === true);
  const placeholderRef = useRef(props.placeholder ?? "开始写作，输入 / 唤出插入菜单…");

  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- imperative Milkdown Crepe lifecycle bound to mount/unmount (parent keys by docId)
  useEffect(() => {
    const root = rootRef.current;
    if (!root) return;

    const crepe = new Crepe({
      root,
      defaultValue: initialValueRef.current,
      featureConfigs: {
        [CrepeFeature.Placeholder]: {
          text: placeholderRef.current,
          mode: "doc",
        },
      },
    });

    let alive = true;
    crepe.editor.use(
      $prose(
        (ctx) =>
          new Plugin({
            view: () => ({
              update: (view, previous) => {
                if (alive && !readOnlyRef.current && !view.state.doc.eq(previous.doc)) {
                  const nextMarkdown = ctx.get(serializerCtx)(view.state.doc);
                  emitChange(nextMarkdown);
                }
              },
            }),
          }),
      ),
    );

    void crepe
      .create()
      .then(() => {
        if (!alive) {
          void crepe.destroy().catch(() => undefined);
          return;
        }
        if (readOnlyRef.current) {
          crepe.setReadonly(true);
        }
      })
      .catch(() => undefined);

    return () => {
      alive = false;
      void crepe.destroy().catch(() => undefined);
    };
  }, []);

  return (
    <div
      ref={rootRef}
      data-crepe-root=""
      data-readonly={props.readOnly ? "true" : undefined}
      onKeyDownCapture={(event) => {
        if ((event.metaKey || event.ctrlKey) && event.key.toLowerCase() === "s") {
          event.preventDefault();
          event.stopPropagation();
          emitSave();
        }
      }}
      onKeyDown={(event) => {
        // Keep Escape inside Milkdown (closes slash menu / language picker / link tooltip)
        // instead of bubbling up to AppRouteModal and dismissing the entire Library view.
        if (event.key === "Escape") {
          event.stopPropagation();
        }
      }}
    />
  );
}
