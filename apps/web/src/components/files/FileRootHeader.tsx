import { useAtomValue } from "@effect/atom-react";
import type { EnvironmentId } from "@t3tools/contracts";
import { normalizeProjectPathForComparison } from "@t3tools/shared/path";
import { T, useGT } from "gt-react";
import { CheckIcon, ChevronsUpDownIcon, FolderIcon, FolderOpenIcon } from "lucide-react";

import { Button } from "~/components/ui/button";
import {
  Menu,
  MenuGroup,
  MenuGroupLabel,
  MenuItem,
  MenuItemDetail,
  MenuItemLabel,
  MenuPopup,
  MenuSeparator,
  MenuTrigger,
} from "~/components/ui/menu";
import { SharedTooltipTrigger } from "~/components/ui/shared-tooltip";
import { readLocalApi } from "~/localApi";
import type { FileSurfaceWorkspace } from "~/rightPanelStore";
import { useProjects } from "~/state/entities";
import { usePrimaryEnvironmentId } from "~/state/environments";
import { hostEnvironmentIdAtom } from "~/state/primaryEnvironment";

import {
  buildFilesRootOptions,
  canPickLocalFilesRoot,
  resolveFilesRootDisplayName,
  type FilesRootOption,
} from "./filesRootPreference";
import { FILE_SURFACE_SUBHEADER_CLASS } from "./fileSurfaceChrome";

async function pickFolderPath(initialPath?: string): Promise<string | null> {
  const api = readLocalApi();
  if (!api) return null;
  const picked = await api.dialogs
    .pickFolder(initialPath ? { initialPath } : undefined)
    .catch(() => null);
  return picked?.trim() || null;
}

function isSameRoot(left: string | null | undefined, right: string): boolean {
  if (!left) return false;
  return normalizeProjectPathForComparison(left) === normalizeProjectPathForComparison(right);
}

function RootOptionMenuItems(props: {
  readonly options: ReadonlyArray<FilesRootOption>;
  readonly currentWorkspaceRoot: string | null;
  readonly onSelect: (workspace: FileSurfaceWorkspace) => void;
}) {
  return props.options.map((option) => {
    const selected = isSameRoot(props.currentWorkspaceRoot, option.workspace.workspaceRoot);
    return (
      <MenuItem key={option.id} onClick={() => props.onSelect(option.workspace)}>
        <FolderIcon className="size-3.5 shrink-0 text-muted-foreground" />
        <span className="flex min-w-0 flex-1 flex-col">
          <MenuItemLabel>
            <span className="block truncate">{option.label}</span>
          </MenuItemLabel>
          <MenuItemDetail>
            <span className="block truncate font-mono text-3xs">
              {option.workspace.workspaceRoot}
            </span>
          </MenuItemDetail>
        </span>
        {selected ? <CheckIcon className="size-3.5 shrink-0 text-foreground" /> : null}
      </MenuItem>
    );
  });
}

export function FileRootHeader(props: {
  readonly environmentId: EnvironmentId;
  readonly workspaceRoot: string;
  readonly projectName: string;
  readonly onChangeRoot: (workspace: FileSurfaceWorkspace) => void;
}) {
  const gt = useGT();
  const projects = useProjects();
  const primaryEnvironmentId = usePrimaryEnvironmentId();
  const hostEnvironmentId = useAtomValue(hostEnvironmentIdAtom);
  const { userProjects, botWorkspacesRoot, botProjects } = buildFilesRootOptions(
    projects,
    props.environmentId,
  );
  const canPickFolder = canPickLocalFilesRoot({
    environmentId: props.environmentId,
    primaryEnvironmentId,
    hostEnvironmentId,
  });
  const displayName = resolveFilesRootDisplayName(props.workspaceRoot, props.projectName);
  const hasBotSection = botWorkspacesRoot !== null || botProjects.length > 0;
  const botOptions = botWorkspacesRoot ? [botWorkspacesRoot, ...botProjects] : botProjects;

  const handleChooseFolder = () => {
    void pickFolderPath(props.workspaceRoot).then((picked) => {
      if (!picked) return;
      props.onChangeRoot({
        workspaceRoot: picked,
        projectName: resolveFilesRootDisplayName(picked),
      });
    });
  };

  return (
    <div className={FILE_SURFACE_SUBHEADER_CLASS} data-surface-subheader data-file-root-header>
      <Menu>
        <SharedTooltipTrigger
          render={
            <MenuTrigger
              render={
                <Button
                  type="button"
                  variant="ghost"
                  size="xs"
                  aria-label={gt`Files root folder: ${{ name: displayName }}`}
                />
              }
            />
          }
          label={props.workspaceRoot}
          side="bottom"
        >
          <FolderOpenIcon className="size-3.5 shrink-0 text-muted-foreground" />
          <span className="max-w-48 truncate">{displayName}</span>
          <ChevronsUpDownIcon className="size-3 shrink-0 text-muted-foreground" />
        </SharedTooltipTrigger>
        <MenuPopup align="start" className="w-72">
          {userProjects.length > 0 ? (
            <MenuGroup>
              <MenuGroupLabel>
                <T>Projects</T>
              </MenuGroupLabel>
              <RootOptionMenuItems
                options={userProjects}
                currentWorkspaceRoot={props.workspaceRoot}
                onSelect={props.onChangeRoot}
              />
            </MenuGroup>
          ) : null}
          {userProjects.length > 0 && hasBotSection ? <MenuSeparator /> : null}
          {hasBotSection ? (
            <MenuGroup>
              <MenuGroupLabel>
                <T>Bot workspaces</T>
              </MenuGroupLabel>
              <RootOptionMenuItems
                options={botOptions}
                currentWorkspaceRoot={props.workspaceRoot}
                onSelect={props.onChangeRoot}
              />
            </MenuGroup>
          ) : null}
          {!userProjects.length && !hasBotSection && !canPickFolder ? (
            <MenuItem disabled>
              <T>No other folders available.</T>
            </MenuItem>
          ) : null}
          {canPickFolder ? (
            <>
              {userProjects.length > 0 || hasBotSection ? <MenuSeparator /> : null}
              <MenuItem onClick={handleChooseFolder}>
                <FolderOpenIcon className="size-3.5 shrink-0 text-muted-foreground" />
                <MenuItemLabel>
                  <T>Choose folder…</T>
                </MenuItemLabel>
              </MenuItem>
            </>
          ) : null}
        </MenuPopup>
      </Menu>
      <SharedTooltipTrigger
        render={
          <span className="min-w-0 flex-1 truncate font-mono text-2xs text-muted-foreground" />
        }
        label={props.workspaceRoot}
        side="bottom"
      >
        {props.workspaceRoot}
      </SharedTooltipTrigger>
    </div>
  );
}

export function FileRootEmptyState(props: {
  readonly environmentId: EnvironmentId;
  readonly onChangeRoot: (workspace: FileSurfaceWorkspace) => void;
}) {
  const projects = useProjects();
  const primaryEnvironmentId = usePrimaryEnvironmentId();
  const hostEnvironmentId = useAtomValue(hostEnvironmentIdAtom);
  const { userProjects, botWorkspacesRoot, botProjects } = buildFilesRootOptions(
    projects,
    props.environmentId,
  );
  const canPickFolder = canPickLocalFilesRoot({
    environmentId: props.environmentId,
    primaryEnvironmentId,
    hostEnvironmentId,
  });
  const botOptions = botWorkspacesRoot ? [botWorkspacesRoot, ...botProjects] : botProjects;
  const hasAnyOption = userProjects.length > 0 || botOptions.length > 0;

  const handleChooseFolder = () => {
    void pickFolderPath().then((picked) => {
      if (!picked) return;
      props.onChangeRoot({
        workspaceRoot: picked,
        projectName: resolveFilesRootDisplayName(picked),
      });
    });
  };

  return (
    <div
      className="scrollbar-gutter-both flex min-h-0 flex-1 flex-col overflow-y-auto bg-background px-4 py-6"
      data-file-root-empty
    >
      <div className="mx-auto flex w-full max-w-sm flex-col gap-4">
        <div className="flex flex-col gap-1">
          <div className="flex items-center gap-2 text-sm font-medium text-foreground">
            <FolderOpenIcon className="size-4 shrink-0 text-muted-foreground" />
            <T>Choose a folder to browse</T>
          </div>
          <p className="text-xs leading-relaxed text-muted-foreground">
            <T>Select a project or local folder as the root for this Files tab.</T>
          </p>
        </div>

        {canPickFolder ? (
          <div>
            <Button type="button" variant="outline" size="sm" onClick={handleChooseFolder}>
              <FolderOpenIcon className="size-3.5" />
              <T>Choose folder…</T>
            </Button>
          </div>
        ) : null}

        {userProjects.length > 0 ? (
          <div className="flex flex-col gap-1">
            <div className="px-2 text-2xs font-medium text-muted-foreground">
              <T>Projects</T>
            </div>
            <div className="flex flex-col gap-0.5">
              {userProjects.map((option) => (
                <Button
                  key={option.id}
                  type="button"
                  variant="ghost"
                  size="sm"
                  onClick={() => props.onChangeRoot(option.workspace)}
                >
                  <FolderIcon className="size-3.5 shrink-0 text-muted-foreground" />
                  <span className="min-w-0 flex-1 truncate text-left">{option.label}</span>
                </Button>
              ))}
            </div>
          </div>
        ) : null}

        {botOptions.length > 0 ? (
          <div className="flex flex-col gap-1">
            <div className="px-2 text-2xs font-medium text-muted-foreground">
              <T>Bot workspaces</T>
            </div>
            <div className="flex flex-col gap-0.5">
              {botOptions.map((option) => (
                <Button
                  key={option.id}
                  type="button"
                  variant="ghost"
                  size="sm"
                  onClick={() => props.onChangeRoot(option.workspace)}
                >
                  <FolderIcon className="size-3.5 shrink-0 text-muted-foreground" />
                  <span className="min-w-0 flex-1 truncate text-left">{option.label}</span>
                </Button>
              ))}
            </div>
          </div>
        ) : null}

        {!hasAnyOption && !canPickFolder ? (
          <p className="text-xs text-muted-foreground">
            <T>No projects or folders are available in this environment yet.</T>
          </p>
        ) : null}
      </div>
    </div>
  );
}
