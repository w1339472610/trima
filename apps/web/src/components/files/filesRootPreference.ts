import { BOT_PROJECT_ID_PREFIX, type EnvironmentId, type ProjectId } from "@t3tools/contracts";
import {
  isWindowsAbsolutePath,
  normalizeProjectPathForComparison,
  normalizeProjectPathForDispatch,
} from "@t3tools/shared/path";
import * as Schema from "effect/Schema";

import type { FileSurfaceWorkspace } from "~/rightPanelStore";

export const FILES_ROOT_STORAGE_KEY = "t3code:global-files-root";

export const PreferredFilesRootSchema = Schema.Struct({
  workspaceRoot: Schema.String,
  projectName: Schema.optionalKey(Schema.String),
  projectId: Schema.optionalKey(Schema.String),
});

export type PreferredFilesRoot = typeof PreferredFilesRootSchema.Type;

export const FilesRootPreferenceMapSchema = Schema.Record(Schema.String, PreferredFilesRootSchema);

export type FilesRootPreferenceMap = typeof FilesRootPreferenceMapSchema.Type;

export interface ProjectRootCandidate {
  readonly id: ProjectId;
  readonly environmentId: EnvironmentId;
  readonly title: string;
  readonly workspaceRoot: string;
}

export interface FilesRootOption {
  readonly id: string;
  readonly label: string;
  readonly workspace: FileSurfaceWorkspace;
}

function isBotProject(project: Pick<ProjectRootCandidate, "id">): boolean {
  return project.id.startsWith(BOT_PROJECT_ID_PREFIX);
}

export function resolveFilesRootDisplayName(
  workspaceRoot: string,
  projectName?: string | null,
): string {
  const trimmedName = projectName?.trim();
  if (trimmedName) return trimmedName;
  const normalized = normalizeProjectPathForDispatch(workspaceRoot);
  if (!normalized) return workspaceRoot;
  const separator = isWindowsAbsolutePath(normalized) ? /[\\/]/ : "/";
  const parts = normalized.split(separator).filter(Boolean);
  return parts.at(-1) ?? normalized;
}

export function parentDirectoryOf(filePath: string): string | undefined {
  const normalized = normalizeProjectPathForDispatch(filePath);
  if (!normalized) return undefined;
  const windows = isWindowsAbsolutePath(normalized);
  const index = windows
    ? Math.max(normalized.lastIndexOf("\\"), normalized.lastIndexOf("/"))
    : normalized.lastIndexOf("/");
  if (index < 0) return undefined;
  if (index === 0) return "/";
  const parent = normalized.slice(0, index);
  return /^[a-zA-Z]:$/.test(parent) ? `${parent}\\` : parent;
}

export function deriveBotWorkspacesRoot(
  projects: ReadonlyArray<Pick<ProjectRootCandidate, "id" | "workspaceRoot">>,
): string | null {
  for (const project of projects) {
    if (!isBotProject(project)) continue;
    const normalized = project.workspaceRoot.replaceAll("\\", "/");
    const markerIndex = normalized.lastIndexOf("/bot/workspaces/");
    if (markerIndex < 0) continue;
    const raw = project.workspaceRoot.slice(0, markerIndex + "/bot/workspaces".length);
    return normalizeProjectPathForDispatch(raw);
  }
  return null;
}

export function buildFilesRootOptions(
  projects: ReadonlyArray<ProjectRootCandidate>,
  environmentId: EnvironmentId,
): {
  readonly userProjects: FilesRootOption[];
  readonly botWorkspacesRoot: FilesRootOption | null;
  readonly botProjects: FilesRootOption[];
} {
  const envProjects = projects.filter((project) => project.environmentId === environmentId);
  const seenUserRoots = new Set<string>();
  const userProjects: FilesRootOption[] = [];
  const seenBotRoots = new Set<string>();
  const botProjects: FilesRootOption[] = [];

  for (const project of envProjects) {
    const key = normalizeProjectPathForComparison(project.workspaceRoot);
    if (!key) continue;
    const workspace: FileSurfaceWorkspace = {
      workspaceRoot: project.workspaceRoot,
      projectName: project.title,
      projectId: project.id,
    };
    if (isBotProject(project)) {
      if (seenBotRoots.has(key)) continue;
      seenBotRoots.add(key);
      botProjects.push({
        id: `bot:${project.id}`,
        label: resolveFilesRootDisplayName(project.workspaceRoot, project.title),
        workspace,
      });
      continue;
    }
    if (seenUserRoots.has(key)) continue;
    seenUserRoots.add(key);
    userProjects.push({
      id: `project:${project.id}`,
      label: resolveFilesRootDisplayName(project.workspaceRoot, project.title),
      workspace,
    });
  }

  const botRootPath = deriveBotWorkspacesRoot(envProjects);
  const botWorkspacesRoot: FilesRootOption | null = botRootPath
    ? {
        id: `bot-root:${botRootPath}`,
        label: resolveFilesRootDisplayName(botRootPath),
        workspace: {
          workspaceRoot: botRootPath,
          projectName: resolveFilesRootDisplayName(botRootPath),
        },
      }
    : null;

  return { userProjects, botWorkspacesRoot, botProjects };
}

export function resolvePreferredFilesWorkspace(
  preferences: FilesRootPreferenceMap,
  environmentId: EnvironmentId | null,
  envProjects: ReadonlyArray<ProjectRootCandidate>,
): FileSurfaceWorkspace | undefined {
  if (environmentId === null) return undefined;
  const saved = preferences[environmentId];
  if (!saved?.workspaceRoot.trim()) return undefined;
  if (saved.projectId) {
    const matched = envProjects.find((project) => project.id === saved.projectId);
    if (matched) {
      return {
        workspaceRoot: matched.workspaceRoot,
        projectName: matched.title,
        projectId: matched.id,
      };
    }
  }
  const normalizedRoot = normalizeProjectPathForDispatch(saved.workspaceRoot);
  return {
    workspaceRoot: normalizedRoot,
    projectName: resolveFilesRootDisplayName(normalizedRoot, saved.projectName),
  };
}

export function serializeFilesRootPreference(workspace: FileSurfaceWorkspace): PreferredFilesRoot {
  const workspaceRoot = normalizeProjectPathForDispatch(workspace.workspaceRoot);
  return {
    workspaceRoot,
    ...(workspace.projectName ? { projectName: workspace.projectName } : {}),
    ...(workspace.projectId ? { projectId: workspace.projectId } : {}),
  };
}

export function canPickLocalFilesRoot(input: {
  readonly environmentId: string;
  readonly primaryEnvironmentId: string | null;
  readonly hostEnvironmentId: string | null;
}): boolean {
  if (typeof window === "undefined" || !window.desktopBridge?.pickFolder) return false;
  return (
    input.environmentId === input.hostEnvironmentId ||
    input.environmentId === input.primaryEnvironmentId
  );
}
