// What Copy Diagnostics shows.
import { invoke } from "./invoke";
import type { Diagnostics, ThirdPartyNotices } from "./generated";
export type { Diagnostics, ThirdPartyNotices };

export function diagnostics(path: string | null): Promise<Diagnostics> {
  return invoke("diagnostics", { path });
}

/**
 * Keep a problem with the interface (an error that stopped it) in the problems log, to send
 * with a report later. Where the log is, once the app knows.
 */
export function reportProblem(what: string): Promise<string | null> {
  return invoke("report_problem", { what });
}

/** Whether the window was loaded again, as the process its page runs in stopped: said once. */
export function takeLoadedAgain(): Promise<boolean> {
  return invoke("take_loaded_again");
}

export function thirdPartyNotices(): Promise<ThirdPartyNotices> {
  return invoke("third_party_notices");
}
