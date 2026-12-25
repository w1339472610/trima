import { BOT_PROJECT_ID_PREFIX, EnvironmentId, ProjectId } from "@t3tools/contracts";
import { describe, expect, it } from "vite-plus/test";

import {
  buildFilesRootOptions,
  deriveBotWorkspacesRoot,
  parentDirectoryOf,
  resolveFilesRootDisplayName,
  resolvePreferredFilesWorkspace,
  serializeFilesRootPreference,
  type ProjectRootCandidate,
} from "./filesRootPreference";

const ENV_A = EnvironmentId.make("env-a");
const ENV_B = EnvironmentId.make("env-b");

function makeProject(
  id: string,
  workspaceRoot: string,
  title: string,
  environmentId = ENV_A,
): ProjectRootCandidate {
  return {
    id: ProjectId.make(id),
    environmentId,
    title,
    workspaceRoot,
  };
}

describe("filesRootPreference", () => {
  it("resolves display names from explicit title or path basename", () => {
    expect(resolveFilesRootDisplayName("/work/my-app", "My App")).toBe("My App");
    expect(resolveFilesRootDisplayName("/work/my-app/", "  ")).toBe("my-app");
    expect(resolveFilesRootDisplayName("C:\\Users\\me\\notes\\")).toBe("notes");
    expect(resolveFilesRootDisplayName("/")).toBe("/");
  });

  it("returns parent directories across POSIX and Windows paths", () => {
    expect(parentDirectoryOf("/Users/me/docs/plan.md")).toBe("/Users/me/docs");
    expect(parentDirectoryOf("/plan.md")).toBe("/");
    expect(parentDirectoryOf("C:\\docs\\plan.md")).toBe("C:\\docs");
    expect(parentDirectoryOf("C:\\plan.md")).toBe("C:\\");
    expect(parentDirectoryOf("plan.md")).toBeUndefined();
  });

  it("derives the shared bot workspaces root from bot projects", () => {
    expect(
      deriveBotWorkspacesRoot([
        makeProject("user-1", "/work/app", "app"),
        makeProject(`${BOT_PROJECT_ID_PREFIX}dev:1`, "/Users/me/.t3/bot/workspaces/dev", "dev"),
      ]),
    ).toBe("/Users/me/.t3/bot/workspaces");
    expect(deriveBotWorkspacesRoot([makeProject("user-1", "/work/app", "app")])).toBeNull();
  });

  it("separates user projects, bot workspaces root, and bot projects by environment", () => {
    const options = buildFilesRootOptions(
      [
        makeProject("user-1", "/work/app", "App"),
        makeProject("user-dup", "/work/app/", "App Dup"),
        makeProject("other-env", "/other/repo", "Other", ENV_B),
        makeProject(`${BOT_PROJECT_ID_PREFIX}dev:1`, "/Users/me/.t3/bot/workspaces/dev", "Dev"),
      ],
      ENV_A,
    );
    expect(options.userProjects.map((entry) => entry.label)).toEqual(["App"]);
    expect(options.botWorkspacesRoot?.workspace.workspaceRoot).toBe("/Users/me/.t3/bot/workspaces");
    expect(options.botProjects.map((entry) => entry.label)).toEqual(["Dev"]);
  });

  it("resolves saved preferences against current projects or custom folders", () => {
    const projects = [makeProject("user-1", "/work/renamed-app", "Renamed App")];
    const savedProject = serializeFilesRootPreference({
      workspaceRoot: "/work/old-app",
      projectName: "Old App",
      projectId: ProjectId.make("user-1"),
    });
    expect(resolvePreferredFilesWorkspace({ [ENV_A]: savedProject }, ENV_A, projects)).toEqual({
      workspaceRoot: "/work/renamed-app",
      projectName: "Renamed App",
      projectId: ProjectId.make("user-1"),
    });

    const savedFolder = serializeFilesRootPreference({
      workspaceRoot: "/Users/me/notes/",
    });
    expect(resolvePreferredFilesWorkspace({ [ENV_A]: savedFolder }, ENV_A, projects)).toEqual({
      workspaceRoot: "/Users/me/notes",
      projectName: "notes",
    });

    expect(resolvePreferredFilesWorkspace({}, ENV_A, projects)).toBeUndefined();
  });
});
