// @vitest-environment happy-dom
import { beforeEach, describe, expect, it, vi } from "vitest";
import type { CheckLog } from "../api/generated";
import { person, render, screen, waitFor } from "../test/interface";
import { CheckWhy, type WhyCheck } from "./CheckWhy";

const api = vi.hoisted(() => ({ checkLog: vi.fn(), rerunJob: vi.fn() }));
vi.mock("../api", () => api);

const FAILED: CheckLog = {
  steps: [
    { name: "Set up job", state: "success", startedAt: null, finishedAt: null },
    { name: "Unit tests", state: "failure", startedAt: null, finishedAt: null },
  ],
  step: "Unit tests",
  lines: [
    { text: "Testing the lantern", kind: "plain" },
    { text: "The lantern went out", kind: "error" },
  ],
  cut: false,
  missing: null,
  canRerun: true,
  signedIn: true,
};

/** A job's page on a Forgejo server of a studio's own, and on Codeberg. */
const OWN = "https://git.studio.example/maya/lantern/actions/runs/7/jobs/1";
const CODEBERG = "https://codeberg.org/maya/lantern/actions/runs/7/jobs/1";

beforeEach(() => {
  api.checkLog.mockReset().mockResolvedValue(FAILED);
  api.rerunJob.mockReset().mockResolvedValue("Running the job again");
});

async function draw(url: string, forge: Parameters<typeof CheckWhy>[0]["forge"], more: Partial<WhyCheck> = {}) {
  const props = { openUrl: vi.fn(), notify: vi.fn(), onClose: vi.fn() };
  render(<CheckWhy repoPath="/lantern" forge={forge} check={{ name: "test", url, state: "failure", ...more }} {...props} />);
  await waitFor(() => expect(screen.queryByText("Getting the log")).toBeNull());
  return props;
}

const rerun = () => screen.getByRole("button", { name: /Re-run job|Run pipeline again/ }) as HTMLButtonElement;

describe("why a check failed", () => {
  it("shows a Forgejo job's steps and log, and runs the job again", async () => {
    const you = person();
    const { notify, onClose } = await draw(CODEBERG, "forgejo");
    expect(api.checkLog).toHaveBeenCalledWith("/lantern", CODEBERG);
    expect(screen.getByRole("log", { name: "Last lines of the log for Unit tests" }).textContent).toBe("Testing the lanternThe lantern went out");
    expect(screen.getByRole("list", { name: "Job steps" }).querySelector(".failed-here")?.textContent).toBe("Unit tests");
    await you.click(rerun());
    expect(api.rerunJob).toHaveBeenCalledWith("/lantern", CODEBERG);
    expect(notify).toHaveBeenCalledWith("Running the job again: test");
    expect(onClose).toHaveBeenCalled();
  });

  it("names the site its page is on, a server of its own by the repository's kind of site", async () => {
    const names: [string, Parameters<typeof draw>[1], string][] = [
      [CODEBERG, "forgejo", "Codeberg"],
      [OWN, "forgejo", "git.studio.example"],
      ["https://git.studio.example/maya/lantern/-/jobs/9", "gitlab", "GitLab"],
      ["https://git.studio.example/maya/lantern/-/jobs/9", null, "GitLab"],
      ["https://github.com/maya/lantern/actions/runs/7/job/9", "github", "GitHub"],
      ["https://bitbucket.org/maya/lantern/pipelines/results/4", "bitbucket", "Bitbucket"],
    ];
    for (const [url, forge, site] of names) {
      const { openUrl } = await draw(url, forge);
      const open = screen.getByRole("button", { name: `Open on ${site}` });
      await person().click(open);
      expect(openUrl).toHaveBeenCalledWith(url);
      expect(rerun().textContent).toBe(forge === "bitbucket" ? "Run pipeline again" : "Re-run job");
      document.body.innerHTML = "";
    }
  });

  it("says how to run it again when it can't be from here: signing in, or on an older server's own site", async () => {
    api.checkLog.mockResolvedValue({ ...FAILED, canRerun: false, signedIn: false });
    await draw(OWN, "forgejo");
    expect(rerun().disabled).toBe(true);
    expect(rerun().title).toBe("Sign in to git.studio.example to run it again");
    document.body.innerHTML = "";

    api.checkLog.mockResolvedValue({ ...FAILED, steps: [], step: null, lines: [], missing: "Its log is on git.studio.example: open it there.", canRerun: false, signedIn: true });
    await draw(OWN, "forgejo");
    expect(screen.getByText("Its log is on git.studio.example: open it there.")).toBeTruthy();
    expect(rerun().disabled).toBe(true);
    expect(rerun().title).toBe("Tributary can't run git.studio.example's jobs again yet: run it there.");
  });

  it("says what went wrong when the site doesn't run it again, and stays open", async () => {
    api.rerunJob.mockRejectedValue("Codeberg didn't let you run it again");
    const { onClose } = await draw(CODEBERG, "forgejo", { state: "cancelled" });
    expect(screen.getByRole("alertdialog", { name: "test was cancelled" })).toBeTruthy();
    await person().click(rerun());
    expect(await screen.findByText("Codeberg didn't let you run it again")).toBeTruthy();
    expect(onClose).not.toHaveBeenCalled();
    expect(rerun().disabled).toBe(false);
  });
});
