import "~/index.css";

import { describe, expect, it, vi } from "vite-plus/test";

import { render } from "../../../test/render";
import { LibraryMilkdownEditor } from "./LibraryMilkdownEditor";

const MERMAID_DOC = `# Mermaid E2E

\`\`\`mermaid
flowchart LR
  A[开始] --> B[处理]
  B --> C[完成]
\`\`\`
`;

describe("LibraryMilkdownEditor Mermaid split editor", () => {
  it("supports split view, 视图 mode switching, 模板 switching, and live editing", async () => {
    const onChange = vi.fn();
    const { container } = await render(
      <LibraryMilkdownEditor defaultValue={MERMAID_DOC} onChange={onChange} />,
    );

    const mermaidBlock = await vi.waitFor(
      () => {
        const el = container.querySelector('.doc-code[data-language="mermaid"]');
        expect(el).not.toBeNull();
        return el!;
      },
      { timeout: 4000 },
    );

    const splitWrap = mermaidBlock.querySelector(".doc-mermaid-split") as HTMLElement;
    const sourceArea = mermaidBlock.querySelector("textarea") as HTMLTextAreaElement;
    const previewEl = mermaidBlock.querySelector(".doc-code-preview") as HTMLElement;

    // 1. Default split view shows both code textarea and rendered SVG
    expect(splitWrap.getAttribute("data-view")).toBe("split");
    expect(getComputedStyle(sourceArea.parentElement!).display).not.toBe("none");
    expect(getComputedStyle(previewEl).display).not.toBe("none");
    expect(sourceArea.value).toContain("flowchart LR");

    await vi.waitFor(
      () => {
        expect(previewEl.querySelector("svg")).not.toBeNull();
      },
      { timeout: 4000 },
    );

    // 2. Switch to 仅展示代码 via 视图 dropdown
    const viewBtn = Array.from(mermaidBlock.querySelectorAll("button")).find(
      (b) => b.textContent?.trim() === "视图",
    )!;
    viewBtn.click();
    const codeOnlyOpt = await vi.waitFor(() => {
      const opt = Array.from(mermaidBlock.querySelectorAll(".doc-code-langs-row")).find((b) =>
        b.textContent?.includes("仅展示代码"),
      ) as HTMLButtonElement | undefined;
      expect(opt).toBeDefined();
      return opt!;
    });
    codeOnlyOpt.click();

    await vi.waitFor(() => {
      expect(splitWrap.getAttribute("data-view")).toBe("code");
      expect(getComputedStyle(previewEl).display).toBe("none");
    });

    // 3. Switch to 仅展示图表 via 视图 dropdown
    viewBtn.click();
    const previewOnlyOpt = await vi.waitFor(() => {
      const opt = Array.from(mermaidBlock.querySelectorAll(".doc-code-langs-row")).find((b) =>
        b.textContent?.includes("仅展示图表"),
      ) as HTMLButtonElement | undefined;
      expect(opt).toBeDefined();
      return opt!;
    });
    previewOnlyOpt.click();

    await vi.waitFor(() => {
      expect(splitWrap.getAttribute("data-view")).toBe("preview");
      expect(getComputedStyle(sourceArea.parentElement!).display).toBe("none");
    });

    // 4. Switch back to 展示代码和图表
    viewBtn.click();
    const splitOpt = await vi.waitFor(() => {
      const opt = Array.from(mermaidBlock.querySelectorAll(".doc-code-langs-row")).find((b) =>
        b.textContent?.includes("展示代码和图表"),
      ) as HTMLButtonElement | undefined;
      expect(opt).toBeDefined();
      return opt!;
    });
    splitOpt.click();

    await vi.waitFor(() => {
      expect(splitWrap.getAttribute("data-view")).toBe("split");
    });

    // 5. Switch template via 模板 dropdown -> 时序图
    const tplBtn = Array.from(mermaidBlock.querySelectorAll("button")).find(
      (b) => b.textContent?.trim() === "模板",
    )!;
    tplBtn.click();
    const seqOpt = await vi.waitFor(() => {
      const opt = Array.from(mermaidBlock.querySelectorAll(".doc-code-langs-row")).find((b) =>
        b.textContent?.includes("时序图"),
      ) as HTMLButtonElement | undefined;
      expect(opt).toBeDefined();
      return opt!;
    });
    seqOpt.click();

    await vi.waitFor(
      () => {
        expect(sourceArea.value).toContain("sequenceDiagram");
        expect(onChange).toHaveBeenCalled();
        const lastMd = onChange.mock.calls.at(-1)?.[0] as string;
        expect(lastMd).toContain("sequenceDiagram");
      },
      { timeout: 3000 },
    );

    // 6. Live typing inside textarea updates onChange and re-renders SVG
    sourceArea.focus();
    sourceArea.value = "flowchart TD\n  X[输入] --> Y[输出]";
    sourceArea.dispatchEvent(new Event("input", { bubbles: true }));
    await vi.waitFor(
      () => {
        expect(
          onChange.mock.calls.some(
            (call) => typeof call[0] === "string" && call[0].includes("X[输入] --> Y[输出]"),
          ),
        ).toBe(true);
      },
      { timeout: 3000 },
    );
    const afterTypeMd = onChange.mock.calls.at(-1)?.[0] as string;
    expect(afterTypeMd).toContain("X[输入] --> Y[输出]");
    await vi.waitFor(
      () => {
        expect(previewEl.querySelector("svg")).not.toBeNull();
      },
      { timeout: 5000 },
    );

    // 7. Fullscreen toggle enter & Escape exit (re-query live node after previous edits!)
    const liveMermaid = container.querySelector('.doc-code[data-language="mermaid"]')!;
    const fsBtn = Array.from(liveMermaid.querySelectorAll("button")).find(
      (b) => b.textContent?.trim() === "全屏",
    )!;
    expect(fsBtn).toBeDefined();
    fsBtn.click();
    const fsOverlay = await vi.waitFor(() => {
      const el = document.querySelector("[data-mermaid-fs-overlay]") as HTMLElement | null;
      expect(el).not.toBeNull();
      return el!;
    });
    const fsRect = fsOverlay.getBoundingClientRect();
    expect(fsRect.width).toBeGreaterThanOrEqual(window.innerWidth - 2);
    expect(fsRect.height).toBeGreaterThanOrEqual(window.innerHeight - 2);
    expect(fsOverlay.querySelector("textarea")).not.toBeNull();
    await vi.waitFor(
      () => {
        expect(fsOverlay.querySelector("svg")).not.toBeNull();
      },
      { timeout: 5000 },
    );

    window.dispatchEvent(new KeyboardEvent("keydown", { key: "Escape", bubbles: true }));
    await vi.waitFor(() => {
      expect(document.querySelector("[data-mermaid-fs-overlay]")).toBeNull();
    });
    expect(liveMermaid.isConnected).toBe(true);
    expect(fsBtn.textContent).toBe("全屏");
  });
});
