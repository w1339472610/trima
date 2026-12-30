import { useNavigate } from "@tanstack/react-router";
import { T, useGT, useMessages } from "gt-react";
import {
  ChevronLeftIcon,
  ChevronRightIcon,
  MessagesSquareIcon,
  SearchIcon,
  XIcon,
} from "lucide-react";
import { useState } from "react";

import { SettingsSectionIcon } from "../settings/SettingsSidebarNav";
import {
  revealSettingsSearchTarget,
  searchSettings,
  SETTINGS_NAV_LABELS,
  SETTINGS_SECTION_LABELS,
  settingsNavGroups,
  type SettingsPath,
  type SettingsSearchItem,
} from "../settings/settingsSearch";
import {
  useAvailableSettingsSearchItems,
  useHasSecretProvidersEnvironment,
} from "../settings/useAvailableSettingsSearchItems";
import { useCloseAppModal } from "../sidebar/mainAppLocation";
import { setMobileSettingsView } from "./mobileNavStore";

const MOBILE_HIDDEN_SETTINGS_PATHS = new Set<SettingsPath>([
  "/settings/snap-shot",
  "/settings/keybindings",
]);

export function MobileSettingsList() {
  const gt = useGT();
  const m = useMessages();
  const navigate = useNavigate();
  const closeAppModal = useCloseAppModal();
  const [query, setQuery] = useState("");

  const searchableItems = useAvailableSettingsSearchItems().filter(
    (item) => !MOBILE_HIDDEN_SETTINGS_PATHS.has(item.to),
  );
  const navGroups = settingsNavGroups(useHasSecretProvidersEnvironment()).map((group) => ({
    ...group,
    paths: group.paths.filter((path) => !MOBILE_HIDDEN_SETTINGS_PATHS.has(path)),
  }));
  const isSearching = query.trim().length > 0;
  const results = isSearching ? searchSettings(query, searchableItems, m) : [];

  const openSection = (to: SettingsPath) => {
    setMobileSettingsView("detail");
    void navigate({
      to,
      hash: "",
      replace: true,
      hashScrollIntoView: false,
    });
  };

  const openSearchResult = (item: SettingsSearchItem) => {
    const targetId = item.targetId ?? item.id;
    revealSettingsSearchTarget(targetId);
    setMobileSettingsView("detail");
    void navigate({
      to: item.to,
      hash: targetId,
      replace: true,
      hashScrollIntoView: false,
      state: { settingsTargetHighlight: true },
    });
  };

  const openSpaceSettings = () => {
    setMobileSettingsView("detail");
    void navigate({
      to: "/space",
      search: { settings: "1" },
    });
  };

  const closeSettings = () => {
    setMobileSettingsView("detail");
    closeAppModal();
  };

  return (
    <div className="flex h-full min-h-0 flex-1 flex-col bg-background text-foreground">
      <header
        data-inset-managed="true"
        className="mobile-glass-header sticky top-0 z-20 shrink-0 px-4 pb-3"
      >
        <div className="flex h-12 items-center gap-2.5">
          <button
            type="button"
            aria-label={gt`Back`}
            onClick={closeSettings}
            className="mobile-glass-circle flex size-11 shrink-0 items-center justify-center rounded-full text-foreground transition-transform active:scale-95"
          >
            <ChevronLeftIcon className="size-5" />
          </button>
          <h1 className="truncate text-xl font-semibold tracking-tight text-foreground">
            <T>Settings</T>
          </h1>
        </div>
        <div className="mobile-glass-search mt-2.5 flex h-11 items-center gap-2.5 rounded-full px-4">
          <SearchIcon className="size-4 shrink-0 text-muted-foreground" />
          <input
            type="search"
            value={query}
            onChange={(event) => setQuery(event.currentTarget.value)}
            placeholder={gt`Search settings`}
            aria-label={gt`Search settings`}
            className="min-w-0 flex-1 bg-transparent text-base text-foreground placeholder:text-muted-foreground focus:outline-none"
          />
          {query.length > 0 ? (
            <button
              type="button"
              aria-label={gt`Clear search`}
              onClick={() => setQuery("")}
              className="-mr-1.5 flex size-9 items-center justify-center rounded-full text-muted-foreground"
            >
              <XIcon className="size-4" />
            </button>
          ) : null}
        </div>
      </header>

      <div className="min-h-0 flex-1 overflow-y-auto px-4 pt-3 pb-10">
        {isSearching ? (
          results.length === 0 ? (
            <div className="py-16 text-center text-sm text-muted-foreground">
              <T>No matching settings</T>
            </div>
          ) : (
            <div className="mobile-glass-card overflow-hidden rounded-2xl">
              {results.map((item, index) => (
                <div key={item.id}>
                  {index > 0 ? (
                    <div className="ml-12 h-px bg-border/60" aria-hidden="true" />
                  ) : null}
                  <button
                    type="button"
                    onClick={() => openSearchResult(item)}
                    className="flex w-full items-center gap-3 px-4 py-3 text-left transition-colors active:bg-foreground/[0.04]"
                  >
                    <SettingsSectionIcon to={item.to} />
                    <div className="min-w-0 flex-1">
                      <span className="block truncate text-sm font-medium text-foreground">
                        {m(item.title)}
                      </span>
                      <span className="block truncate text-xs text-muted-foreground">
                        {m(SETTINGS_SECTION_LABELS[item.to])}
                      </span>
                    </div>
                    <ChevronRightIcon className="size-4 shrink-0 text-muted-foreground/50" />
                  </button>
                </div>
              ))}
            </div>
          )
        ) : (
          <div className="flex flex-col gap-5">
            <section aria-label={gt`Space`}>
              <div className="mobile-glass-card overflow-hidden rounded-2xl">
                <button
                  type="button"
                  onClick={openSpaceSettings}
                  className="flex w-full items-center gap-3 px-4 py-3 text-left transition-colors active:bg-foreground/[0.04]"
                >
                  <MessagesSquareIcon className="size-4 shrink-0 text-muted-foreground" />
                  <div className="min-w-0 flex-1">
                    <span className="block truncate text-sm font-medium text-foreground">
                      <T>Space & assistants</T>
                    </span>
                    <span className="block truncate text-xs text-muted-foreground">
                      <T>Assistants, memory, and proactive alerts</T>
                    </span>
                  </div>
                  <ChevronRightIcon className="size-4 shrink-0 text-muted-foreground/50" />
                </button>
              </div>
            </section>

            {navGroups
              .filter((group) => group.paths.length > 0)
              .map((group) => (
                <section key={group.heading}>
                  {!group.headingHidden ? (
                    <h2 className="px-2 pb-1.5 text-xs font-medium text-muted-foreground">
                      {m(group.heading)}
                    </h2>
                  ) : null}
                  <div className="mobile-glass-card overflow-hidden rounded-2xl">
                    {group.paths.map((to, index) => (
                      <div key={to}>
                        {index > 0 ? (
                          <div className="ml-11 h-px bg-border/60" aria-hidden="true" />
                        ) : null}
                        <button
                          type="button"
                          onClick={() => openSection(to)}
                          className="flex w-full items-center gap-3 px-4 py-3 text-left transition-colors active:bg-foreground/[0.04]"
                        >
                          <SettingsSectionIcon to={to} />
                          <span className="min-w-0 flex-1 truncate text-sm font-medium text-foreground">
                            {m(SETTINGS_NAV_LABELS[to])}
                          </span>
                          <ChevronRightIcon className="size-4 shrink-0 text-muted-foreground/50" />
                        </button>
                      </div>
                    ))}
                  </div>
                </section>
              ))}
          </div>
        )}
      </div>
    </div>
  );
}
