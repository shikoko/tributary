import { describe, expect, it } from "vitest";
import { commandsFor, folderName, offeredIn, inAMenu, remoteFor, repositoryFrom, samePath, shownRepository, valuesFor } from "../customCommands";
import { command, notebook } from "../../test/customCommands";

describe("where one is offered", () => {
  it("can be in the menu itself when it's in the commit or branch menu", () => {
    expect(inAMenu(command({ places: ["commit"] }))).toBe(true);
    expect(inAMenu(command({ places: ["branch", "palette"] }))).toBe(true);
    expect(inAMenu(command({ places: ["palette"] }))).toBe(false);
    expect(inAMenu(command({ places: [] }))).toBe(false);
  });

  const everywhere = command({ id: "a", places: ["commit", "branch", "palette"] });
  const notebookOnly = command({ id: "b", places: ["commit"], repositories: ["/work/notebook/"] });
  const elsewhere = command({ id: "c", places: ["commit"], repositories: ["/work/website"] });

  it("is in the places it's set for, in its repository or in every one", () => {
    expect(offeredIn(everywhere, "palette", "/work/website")).toBe(true);
    expect(offeredIn(notebookOnly, "commit", "/work/notebook")).toBe(true);
    expect(offeredIn(notebookOnly, "branch", "/work/notebook")).toBe(false);
    expect(commandsFor([everywhere, notebookOnly, elsewhere], "commit", "/work/notebook").map((one) => one.id)).toEqual(["a", "b"]);
  });

  it("knows a folder written another way", () => {
    expect(samePath("/work/notebook/", "/work/notebook")).toBe(true);
    expect(samePath("C:\\Work\\Notebook", "c:/work/notebook")).toBe(true);
    // Not on a Mac or Linux, where case matters.
    expect(samePath("/work/Notebook", "/work/notebook")).toBe(false);
    expect(folderName("C:\\Work\\Notebook\\")).toBe("Notebook");
  });

  it("is tried in Settings in the open repository when it's offered there, or else the first one it's kept to", () => {
    expect(shownRepository(everywhere, "/work/website")).toBe("/work/website");
    expect(shownRepository(notebookOnly, "/work/notebook")).toBe("/work/notebook");
    // Another repository open: the one it's kept to, never the open one.
    expect(shownRepository(notebookOnly, "/work/website")).toBe("/work/notebook/");
    expect(shownRepository(command({ repositories: ["/work/website", "/work/notebook"] }), "/work/notebook")).toBe("/work/notebook");
    expect(shownRepository(command({ repositories: ["/work/website", "/work/notebook"] }), "/work/shop")).toBe("/work/website");
    // Written another way on Windows.
    expect(shownRepository(command({ repositories: ["D:\\Projects\\Feast"] }), "d:/projects/feast")).toBe("d:/projects/feast");
    // Nothing open.
    expect(shownRepository(everywhere, null)).toBeNull();
    expect(shownRepository(notebookOnly, null)).toBe("/work/notebook/");
  });
});

describe("its values", () => {
  it("come from a repository that isn't open, as read from its folder", () => {
    const read = repositoryFrom("/work/website", { head: "e1e1e1", branch: "main", upstream: "origin/main" }, [{ name: "origin" }, { name: "fork" }]);
    expect(read).toEqual({ path: "/work/website", headCommit: "e1e1e1", headBranch: "main", upstream: "origin/main", remotes: ["origin", "fork"] });
    expect(valuesFor(read, { kind: "head" }, { origin: "git@github.com:acme-studio/website.git" })).toEqual({
      sha: "e1e1e1",
      branch: "main",
      remote: "git@github.com:acme-studio/website.git",
      folder: "/work/website",
      repository: "website",
      asked: {},
    });
    // Not read (yet), or not a repository any more: only its folder.
    expect(valuesFor(repositoryFrom("D:\\Projects\\feast", null, []), { kind: "head" }, {})).toEqual({
      sha: null,
      branch: null,
      remote: null,
      folder: "D:\\Projects\\feast",
      repository: "feast",
      asked: {},
    });
  });

  it("come from the commit picked, with the checked-out branch", () => {
    expect(valuesFor(notebook, { kind: "commit", sha: "e1e1e1" }, { origin: "git@github.com:acme-studio/notebook.git" })).toEqual({
      sha: "e1e1e1",
      branch: "main",
      remote: "git@github.com:acme-studio/notebook.git",
      folder: "/work/notebook",
      repository: "notebook",
      asked: {},
    });
  });

  it("come from the branch picked, with its own remote", () => {
    const picked = valuesFor(notebook, { kind: "branch", branch: "feature/export", sha: "e1e1e1", remote: "upstream" }, { origin: "o", upstream: "u" });
    expect(picked).toMatchObject({ sha: "e1e1e1", branch: "feature/export", remote: "u" });
  });

  it("come from what's checked out, in the command palette", () => {
    expect(valuesFor(notebook, { kind: "head" }, {})).toMatchObject({ sha: notebook.headCommit, branch: "main", remote: "origin" });
    expect(valuesFor({ ...notebook, headBranch: null, headCommit: null }, { kind: "head" }, {})).toMatchObject({ sha: null, branch: null });
  });

  it("use the branch's remote, the checked-out branch's, origin, then the first", () => {
    expect(remoteFor(notebook, { kind: "branch", branch: "x", sha: "s", remote: "upstream" })).toBe("upstream");
    // A remote that's gone: origin.
    expect(remoteFor(notebook, { kind: "branch", branch: "x", sha: "s", remote: "gone" })).toBe("origin");
    expect(remoteFor({ ...notebook, upstream: "upstream/main" }, { kind: "head" })).toBe("upstream");
    // A remote with a slash in its name.
    expect(remoteFor({ ...notebook, remotes: ["origin", "team/eu"], upstream: "team/eu/main" }, { kind: "commit", sha: "s" })).toBe("team/eu");
    expect(remoteFor({ ...notebook, remotes: ["fork", "team"], upstream: null }, { kind: "head" })).toBe("fork");
    expect(remoteFor({ ...notebook, remotes: [], upstream: null }, { kind: "head" })).toBeNull();
  });
});
