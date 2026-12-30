import { createFileRoute, redirect } from "@tanstack/react-router";

export const Route = createFileRoute("/agent-dock")({
  beforeLoad: () => {
    throw redirect({ to: "/", replace: true });
  },
});
