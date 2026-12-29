import { useLocation, useNavigate } from "@tanstack/react-router";
import { BookOpenIcon } from "lucide-react";

import { cn } from "~/lib/utils";
import { SidebarMenuItem, useSidebarMobile } from "../ui/sidebar";
import { Tooltip, TooltipPopup, TooltipTrigger } from "../ui/tooltip";

export function SidebarLibraryButton() {
  const pathname = useLocation({ select: (location) => location.pathname });
  const navigate = useNavigate();
  const { isMobile, setOpenMobile } = useSidebarMobile();
  const open = pathname === "/library";
  const label = "资料库";

  return (
    <SidebarMenuItem className="shrink-0">
      <Tooltip>
        <TooltipTrigger
          render={
            <button
              type="button"
              aria-label={label}
              aria-pressed={open}
              data-testid="sidebar-library-button"
              onClick={() => {
                if (isMobile) setOpenMobile(false);
                void navigate({ to: "/library" });
              }}
              className={cn(
                "relative inline-flex size-8 items-center justify-center rounded-full outline-hidden ring-ring transition-all focus-visible:ring-2 focus-visible:ring-inset cursor-pointer",
                open
                  ? "bg-primary/15 text-primary ring-1 ring-primary/30"
                  : "text-(--sidebar-icon-color) hover:bg-sidebar-row-hover hover:text-sidebar-foreground",
              )}
            >
              <BookOpenIcon className={cn("size-4 shrink-0", open && "text-primary")} />
            </button>
          }
        />
        <TooltipPopup side="top" align="end">
          {label}
        </TooltipPopup>
      </Tooltip>
    </SidebarMenuItem>
  );
}
