import { createFileRoute } from "@tanstack/react-router";

import { LibraryPage } from "../components/library/LibraryPage";

interface LibraryRouteSearch {
  readonly doc?: string;
}

function validateLibrarySearch(search: Record<string, unknown>): LibraryRouteSearch {
  return typeof search.doc === "string" && search.doc.trim() !== ""
    ? { doc: search.doc.trim() }
    : {};
}

function LibraryRoute() {
  const search = Route.useSearch();
  return <LibraryPage initialDocId={search.doc} />;
}

export const Route = createFileRoute("/_chat/library")({
  validateSearch: validateLibrarySearch,
  component: LibraryRoute,
});
