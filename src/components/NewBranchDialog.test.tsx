// @vitest-environment happy-dom
import { beforeEach, describe, expect, it, vi } from "vitest";
import { AppError, myIssues, runAction, type Issue, type Tracker } from "../api";
import { IssueTrackerContext } from "../lib/issues";
import { commitRow, later, person, render, screen } from "../test/interface";
import { NewBranchDialog } from "./NewBranchDialog";

vi.mock("../api", async (original) => ({ ...(await original<typeof import("../api")>()), runAction: vi.fn(), myIssues: vi.fn() }));
const run = vi.mocked(runAction);
const issues = vi.mocked(myIssues);
const REPO = "/home/maya/notebook";
const COMMIT = commitRow("Add the welcome tour");
const JIRA: Tracker = { kind: "jira", site: "studio.atlassian.net", keys: ["FEAST"] } as Tracker;

function draw(more: Partial<Parameters<typeof NewBranchDialog>[0]> = {}, tracker: Tracker | null = null) {
  const onDone = vi.fn();
  render(
    <IssueTrackerContext.Provider value={{ repoPath: REPO, tracker, remote: undefined }}>
      <NewBranchDialog repoPath={REPO} target={COMMIT} canCheckout onCancel={() => {}} onDone={onDone} {...more} />
    </IssueTrackerContext.Provider>,
  );
  return { onDone, name: screen.getByRole("textbox", { name: "Name" }), checkout: screen.getByRole("checkbox", { name: "Check out the new branch" }) as HTMLInputElement };
}

beforeEach(() => {
  run.mockReset();
  issues.mockReset();
});

describe("making a branch", () => {
  it("says where it starts, and checks it out unless asked not to", async () => {
    const you = person();
    run.mockResolvedValue("Created feature/tour");
    const { name, checkout, onDone } = draw({ from: "main" });
    expect(screen.getByRole("alertdialog", { name: "New branch" }).querySelector("p")?.textContent).toBe("Starting at main, e261439 Add the welcome tour");
    expect(checkout.checked).toBe(true);
    await you.click(checkout);
    await you.type(name, " feature/tour {Enter}");
    expect(run).toHaveBeenCalledWith(REPO, { kind: "createBranch", name: "feature/tour", id: COMMIT.id, checkout: false });
    await vi.waitFor(() => expect(onDone).toHaveBeenCalledWith("Created feature/tour"));
  });

  it("doesn't offer checking out where it can't be done", () => {
    const { checkout } = draw({ canCheckout: false });
    expect(checkout.checked).toBe(false);
    expect(checkout.disabled).toBe(true);
  });

  it("offers to stash changes in the way of checking it out, and creates it around them", async () => {
    const you = person();
    run.mockImplementationOnce(async () => {
      throw new AppError("Your changes to 2 files would be overwritten by checkout.", { kind: "changesInTheWay", files: 2, untracked: true });
    });
    run.mockResolvedValueOnce("Created feature/tour, with your changes stashed and put back");
    const { name, onDone } = draw();
    await you.type(name, "feature/tour{Enter}");
    expect(await screen.findByText("Your changes to 2 files would be overwritten by checkout.")).toBeTruthy();
    await you.click(screen.getByRole("button", { name: "Stash changes and retry" }));
    expect(run).toHaveBeenLastCalledWith(REPO, {
      kind: "stashAndRetry",
      action: { kind: "createBranch", name: "feature/tour", id: COMMIT.id, checkout: true },
      includeUntracked: true,
    });
    await vi.waitFor(() => expect(onDone).toHaveBeenCalledWith("Created feature/tour, with your changes stashed and put back"));
  });

  it("offers no stash for other errors", async () => {
    const you = person();
    run.mockImplementation(async () => {
      throw new AppError("A branch named feature/tour already exists.");
    });
    const { name } = draw();
    await you.type(name, "feature/tour{Enter}");
    await screen.findByText("A branch named feature/tour already exists.");
    expect(screen.queryByRole("button", { name: "Stash changes and retry" })).toBeNull();
  });

  it("names it after one of your issues, picked from the tracker's", async () => {
    const you = person();
    const found = later<Issue[]>();
    issues.mockReturnValue(found.promise);
    const { name } = draw({}, JIRA);
    expect(issues).toHaveBeenCalledWith(REPO, JIRA);
    expect(screen.getByText("Looking for your issues…")).toBeTruthy();
    found.resolve([
      { key: "FEAST-12", title: "Welcome tour for new notebooks", status: "In progress", done: false, url: "https://studio.atlassian.net/browse/FEAST-12" },
      { key: "FEAST-14", title: "Sync stops on a rename", status: null, done: false, url: "https://studio.atlassian.net/browse/FEAST-14" },
    ]);
    const pick = await screen.findByRole("combobox", { name: "From an issue" });
    expect([...(pick as HTMLSelectElement).options].map((option) => option.textContent)).toEqual([
      "None: name it yourself",
      "FEAST-12 Welcome tour for new notebooks (In progress)",
      "FEAST-14 Sync stops on a rename",
    ]);
    await you.selectOptions(pick, "FEAST-12");
    expect((name as HTMLInputElement).value).toBe("FEAST-12-welcome-tour-for-new-notebooks");
  });

  it("says when you have no open issues", async () => {
    issues.mockResolvedValueOnce([]);
    draw({}, JIRA);
    expect(await screen.findByText("No open issues are assigned to you.")).toBeTruthy();
  });

  it("says why your issues couldn't be listed", async () => {
    issues.mockImplementationOnce(async () => {
      throw new AppError("Jira didn't answer.");
    });
    draw({}, JIRA);
    expect(await screen.findByText("Jira didn't answer.")).toBeTruthy();
  });
});
