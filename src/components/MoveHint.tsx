import { useEffect, useState } from "react";
import type { BranchMove } from "../api";
import { checkMove, describeKeep, describeMove, describePush } from "../lib/branchMoves";
import { t } from "../i18n";

/**
 * A menu item's second line about moving `branch` to commit `to`, worked out by git: how far
 * it goes ("move"), what pushing it does to its remote branch ("push"), or for the checked-out
 * branch, the commits that come off it ("keep"). "Checking…" holds the line's place meanwhile,
 * so the menu doesn't grow under the pointer.
 */
export function MoveHint({ repo, branch, to, at, kind }: { repo: string; branch: string; to: string; at: string; kind: "move" | "push" | "keep" }) {
  const [check, setCheck] = useState<BranchMove | null | "failed">(null);
  useEffect(() => {
    let current = true;
    checkMove(repo, branch, to, at)
      .then((found) => current && setCheck(found))
      .catch(() => current && setCheck("failed"));
    return () => {
      current = false;
    };
  }, [repo, branch, to, at]);
  if (check === null) return <span>{t("branchMoves.checking")}</span>;
  const said = check === "failed" ? null : kind === "move" ? describeMove(check) : kind === "push" ? (check.push ? describePush(check.push) : null) : describeKeep(check, branch);
  if (!said) return <span>{t("branchMoves.couldntCheck")}</span>;
  return <span className={said.tone}>{said.text}</span>;
}
