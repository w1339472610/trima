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

  it("expands wide tables horizontally with scroll and clears selection after adding a column", async () => {
    const tableMd = `# 方案对照

| 方案 | 免费/开源 | 需要自建服务器吗 | 提交内容是否公开 | 软件作者如何收到反馈 | 接入方式与提交门槛 | 备注一 | 备注二 |
| --- | --- | --- | --- | --- | --- | --- | --- |
| Tally | 商业托管服务；有免费版，不是开源自建产品。免费档不限表单和提交次数，但受公平使用政策约束。 | 不需要 | 普通表单不会自动形成公开反馈列表；由创建者查看结果 | 免费提供 Self email notifications，在表单设置开启 | 直接跳转发布链接即可；也可嵌入。可让用户不注册就填写。 | 补充说明 | 补充说明 |
| Google Forms | 个人 Google 账号可免费使用；不是开源产品 | 不需要 | 可仅作者查看 | Responses 三点菜单开启邮件通知 | 直接跳转表单链接即可 | 补充说明 | 补充说明 |
`;
    const onChange = vi.fn();
    const { container } = await render(
      <div style={{ width: 720, height: 600, overflow: "auto" }}>
        <LibraryMilkdownEditor defaultValue={tableMd} onChange={onChange} />
      </div>,
    );

    const tableEl = await vi.waitFor(
      () => {
        const el = container.querySelector("table") as HTMLTableElement | null;
        expect(el).not.toBeNull();
        return el!;
      },
      { timeout: 4000 },
    );

    const wrapper = tableEl.closest(".tableWrapper") as HTMLElement;
    expect(wrapper).not.toBeNull();

    // Wide table grows beyond the 720px viewport so users can scroll horizontally
    expect(wrapper.scrollWidth).toBeGreaterThan(wrapper.clientWidth);
    expect(tableEl.getBoundingClientRect().width).toBeGreaterThan(wrapper.clientWidth);
    expect(tableEl.rows[0]!.cells.length).toBe(8);
    expect(tableEl.rows[0]!.cells[0]!.getBoundingClientRect().width).toBeGreaterThanOrEqual(119);

    // Hover table to reveal Feishu table chrome, then click right-edge + button
    const tRect = tableEl.getBoundingClientRect();
    const editorRoot = container.querySelector("[data-doc-editor]")!;
    editorRoot.dispatchEvent(
      new MouseEvent("mousemove", {
        clientX: tRect.left + 40,
        clientY: tRect.top + 20,
        bubbles: true,
      }),
    );

    const addColBtn = await vi.waitFor(
      () => {
        const btn = container.querySelector(
          'button[aria-label="右侧添加一列"]',
        ) as HTMLButtonElement | null;
        expect(btn).not.toBeNull();
        return btn!;
      },
      { timeout: 3000 },
    );

    addColBtn.click();

    await vi.waitFor(
      () => {
        expect(tableEl.rows[0]!.cells.length).toBe(9);
      },
      { timeout: 3000 },
    );

    // No lingering full-column .selectedCell highlight after inserting a column
    expect(tableEl.querySelectorAll(".selectedCell").length).toBe(0);
    await vi.waitFor(() => {
      expect(onChange).toHaveBeenCalled();
    });

    // Horizontal scrolling keeps chrome inside the visible wrapper viewport
    wrapper.scrollLeft = 240;
    wrapper.dispatchEvent(new Event("scroll", { bubbles: true }));
    await vi.waitFor(() => {
      const wrapperRect = wrapper.getBoundingClientRect();
      const segs = Array.from(container.querySelectorAll("[data-dt-seg]"));
      expect(segs.length).toBeGreaterThan(0);
      for (const seg of segs) {
        const sRect = seg.getBoundingClientRect();
        // Top column segments must be clipped inside wrapperRect
        if (sRect.height <= 12) {
          expect(sRect.left).toBeGreaterThanOrEqual(wrapperRect.left - 1);
          expect(sRect.right).toBeLessThanOrEqual(wrapperRect.right + 1);
        }
      }
    });
  });

  it("renders Feishu-aligned table column selection styling without inner blue borders", async () => {
    const tableMd = `# 表格选中样式

| A | B | C |
| --- | --- | --- |
| 1 | 2 | 3 |
| 4 | 5 | 6 |
`;
    const { container } = await render(
      <div style={{ width: 720, height: 480, padding: 64 }}>
        <LibraryMilkdownEditor defaultValue={tableMd} onChange={vi.fn()} />
      </div>,
    );

    const tableEl = await vi.waitFor(
      () => {
        const el = container.querySelector("table") as HTMLTableElement | null;
        expect(el).not.toBeNull();
        return el!;
      },
      { timeout: 4000 },
    );

    const tRect = tableEl.getBoundingClientRect();
    const editorRoot = container.querySelector("[data-doc-editor]")!;
    editorRoot.dispatchEvent(
      new MouseEvent("mousemove", {
        clientX: tRect.left + 40,
        clientY: tRect.top + 20,
        bubbles: true,
      }),
    );

    const col3Seg = await vi.waitFor(
      () => {
        const btn = container.querySelector(
          'button[aria-label^="第 3 列"]',
        ) as HTMLButtonElement | null;
        expect(btn).not.toBeNull();
        return btn!;
      },
      { timeout: 3000 },
    );

    // Unselected bar uses continuous #eff0f1 with no white divider shadow
    expect(getComputedStyle(col3Seg).backgroundColor).toBe("rgb(239, 240, 241)");
    expect(getComputedStyle(col3Seg).boxShadow).toBe("none");

    // Select column 3
    col3Seg.dispatchEvent(new MouseEvent("mousedown", { button: 0, bubbles: true }));
    window.dispatchEvent(new MouseEvent("mouseup", { button: 0, bubbles: true }));

    await vi.waitFor(() => {
      expect(col3Seg.getAttribute("data-on")).toBe("true");
      expect(getComputedStyle(col3Seg).backgroundColor).toBe("rgb(44, 89, 234)");
      const selectedCells = Array.from(tableEl.querySelectorAll(".selectedCell"));
      expect(selectedCells.length).toBe(3);
      for (const cell of selectedCells) {
        expect(getComputedStyle(cell).backgroundColor).toBe("rgb(217, 225, 251)");
        expect(getComputedStyle(cell).boxShadow).toBe("none");
      }
      const overlay = container.querySelector("[data-dt-select-box]");
      if (overlay) {
        expect(getComputedStyle(overlay).backgroundColor).toBe("rgba(0, 0, 0, 0)");
      }
    });
  });
});
