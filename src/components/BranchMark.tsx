import { useProtected } from "../lib/protectedBranches";
import { BranchIcon, ShieldIcon } from "./Icons";

/** A local branch's icon: a shield when it's protected. */
export function BranchMark({ branch, size }: { branch: string | null; size: number }) {
  return useProtected(branch) ? <ShieldIcon size={size} /> : <BranchIcon size={size} />;
}
