// What's shown over the commit list: Team activity, your forks or a pull request, which take
// the same place (one opening closes the others), and the View panel under the column headings.
import { useCallback, useState } from "react";
import type { PullRequest } from "../api";

/** The panels over the commit list. `forksShown`: whether your forks are shown at all (Settings → Forks). */
export function usePanels(forksShown: boolean) {
  /** The team activity view, over the commit list. */
  const [teamOpen, setTeamOpen] = useState(false);
  const closeTeam = useCallback(() => setTeamOpen(false), []);
  /** Your forks on GitHub, over the commit list, when they're shown at all (Settings → Forks). */
  const [forksWanted, setForksOpen] = useState(false);
  const forksOpen = forksWanted && forksShown;
  const closeForks = useCallback(() => setForksOpen(false), []);
  /** The View panel: how the window looks, under the View button at the end of the column headings. */
  const [viewOpen, setViewOpen] = useState(false);
  const closeView = useCallback(() => setViewOpen(false), []);
  const toggleView = useCallback(() => setViewOpen((open) => !open), []);
  /** A pull request shown over the commit list. */
  const [shownRequest, setShownRequest] = useState<PullRequest | null>(null);
  const closeRequest = useCallback(() => setShownRequest(null), []);
  const showRequest = useCallback((pr: PullRequest) => {
    setTeamOpen(false);
    setForksOpen(false);
    setShownRequest(pr);
  }, []);
  // Team activity and your forks take the same place: one opening closes the other.
  const toggleTeam = useCallback(() => {
    setForksOpen(false);
    setTeamOpen((open) => !open);
  }, []);
  const toggleForks = useCallback(() => {
    setTeamOpen(false);
    setShownRequest(null);
    setForksOpen((open) => !open);
  }, []);
  /** Your forks, from a sync that found something to show. */
  const showForks = useCallback(() => {
    setTeamOpen(false);
    setShownRequest(null);
    setForksOpen(true);
  }, []);
  return { teamOpen, closeTeam, toggleTeam, forksOpen, closeForks, toggleForks, showForks, viewOpen, closeView, toggleView, shownRequest, showRequest, closeRequest };
}
