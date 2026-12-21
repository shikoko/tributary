// The studio demo (a game with lockable assets, big files, a lost commit and a branch per pull request) and the assets remote stored with Git LFS.
import { execFileSync } from "node:child_process";
import { rmSync } from "node:fs";
import { join } from "node:path";
import { days, gitEnv, hasGitLfs, now, remote, repository, setUp } from "./common.mjs";
import { actorPackage, actorPath, blend, chair, coin, creak, doorVideo, psd, sign, stool, tga, uasset } from "./files.mjs";

export function buildStudio(root, configFile, { lockServer = "http://127.0.0.1:4174/lfs" } = {}) {
  const folder = join(root, "studio");
  setUp(folder, configFile);
  const repo = repository(folder, { configFile, start: now() - days(5) });
  const { run, binary, write } = repo;
  const commit = (message, who, hours = 1.5) => {
    run(["add", "-A"]);
    run(["commit", "-q", "-m", message], { who, hours });
  };
  run(["config", "lfs.url", lockServer]);
  const origin = remote(root, "studio", configFile);
  run(["remote", "add", "origin", origin]);

  write(".gitattributes", "*.uasset lockable\n*.umap lockable\n", { append: false });
  // Who reviews what: suggested when opening a pull request, and shown with each file.
  write(
    ".github/CODEOWNERS",
    "# Everything, unless a line below says otherwise\n*                      @maya\n/Content/Characters/   @rosa\n/Content/Textures/     @rosa\n/Content/Props/        @theo @rosa\n/Source/               @theo\n",
    { append: false },
  );
  write("Config/DefaultGame.ini", "[/Script/EngineSettings.GeneralProjectSettings]\nProjectName=Feast of the Forgotten\n", { append: false });
  write("Source/Feast/FeastGameMode.cpp", "// Game mode\n", { append: false });
  binary("Content/Characters/Barber.uasset", 2000);
  binary("Content/Maps/Tavern.umap", 2000);
  binary("Content/UI/MainMenu.uasset", 2000);
  binary("Content/Characters/Innkeeper.uasset", 1500);
  write("Content/UI/Icons/Coin.png", coin(false), { append: false });
  commit("Set up the project", "maya", 0);
  binary("Content/Characters/Barber.uasset", 2100);
  commit("Rig the barber", "rosa");
  write("Source/Feast/FeastGameMode.cpp", "// Spawn rules\n");
  commit("Spawn guests at the door", "theo");
  binary("Content/Maps/Tavern.umap", 2200);
  commit("Light the tavern", "rosa");
  binary("Content/Characters/Barber.uasset", 2300);
  commit("Give the barber a coat", "maya");
  run(["push", "-q", "origin", "main"]);

  run(["switch", "-q", "-c", "art/barber-v2"]);
  binary("Content/Characters/Barber.uasset", 2400);
  write("Config/DefaultGame.ini", "ProjectVersion=0.3\n");
  binary("Content/Characters/Innkeeper.uasset", 1600);
  commit("Barber v2: new hair and apron", "rosa");
  binary("Content/Characters/Barber.uasset", 2500);
  commit("Barber v2: fix the scissors socket", "rosa");
  run(["push", "-q", "origin", "art/barber-v2"]);
  run(["switch", "-q", "main"]);
  binary("Content/Characters/Barber.uasset", 2450);
  run(["rm", "-q", "Content/Characters/Innkeeper.uasset"]);
  commit("Barber: shorter beard, drop the old innkeeper", "maya");
  write("Source/Feast/FeastGameMode.cpp", "// Seating\n");
  commit("Seat guests by the fire", "theo");
  write("Content/UI/Icons/Coin.png", coin(true), { append: false });
  commit("Shinier coins for the tip jar", "rosa");
  // Textures the window can't show by itself: a Photoshop source and the Targa exported from it.
  write("Content/Textures/TavernSign.psd", psd(256, sign(false)), { append: false });
  write("Content/Textures/T_TavernSign.tga", tga(256, sign(false)), { append: false });
  commit("Paint the tavern sign", "rosa");
  write("Content/Textures/TavernSign.psd", psd(256, sign(true)), { append: false });
  write("Content/Textures/T_TavernSign.tga", tga(256, sign(true)), { append: false });
  commit("Sign: paint a mug of ale next to the mark", "rosa");
  // The tavern level, saved one actor per file (World Partition).
  const actors = [
    ["BP_Fireplace", "/Game/Blueprints/BP_Fireplace.BP_Fireplace_C"],
    ["SM_Table_Round3", "/Script/Engine.StaticMeshActor"],
    ["SM_Bench_Old", "/Script/Engine.StaticMeshActor"],
    ["PointLight_Hearth", "/Script/Engine.PointLight"],
    ["BP_BarberChair", "/Game/Blueprints/BP_BarberChair.BP_BarberChair_C"],
  ];
  actors.forEach(([label, classPath], index) => write(actorPath("Maps/Tavern", index + 1), actorPackage(label, classPath, index + 1), { append: false }));
  commit("Furnish the tavern", "theo");
  write(actorPath("Maps/Tavern", 1), actorPackage("BP_Fireplace", "/Game/Blueprints/BP_Fireplace.BP_Fireplace_C", 11), { append: false });
  write(actorPath("Maps/Tavern", 4), actorPackage("PointLight_Hearth", "/Script/Engine.PointLight", 14), { append: false });
  run(["rm", "-q", actorPath("Maps/Tavern", 3)]);
  write(actorPath("Maps/Tavern", 6), actorPackage("SM_Bench_Long", "/Script/Engine.StaticMeshActor", 6), { append: false });
  commit("Move the fireplace to the back wall, and swap the old bench for a long one", "theo");
  // A sound, a video and a 3D model, each changed once.
  write("Content/Audio/DoorCreak.wav", creak(0.9, 6), { append: false });
  write("Content/Cinematics/DoorOpen.webm", doorVideo(1), { append: false });
  write("Content/Props/Stool.glb", stool(false), { append: false });
  write("Content/Props/Stool.blend", blend(false), { append: false });
  commit("Record the tavern door, and model a stool", "theo");
  write("Content/Audio/DoorCreak.wav", creak(1.6, 11), { append: false });
  write("Content/Cinematics/DoorOpen.webm", doorVideo(2), { append: false });
  write("Content/Props/Stool.glb", stool(true), { append: false });
  write("Content/Props/Stool.blend", blend(true), { append: false });
  commit("A slower door with a longer creak, and a stool with a back", "rosa");
  // A huge commit, like an engine's import: thousands of small generated files.
  for (let level = 1; level <= 4; level++) {
    for (let i = 0; i < 600; i++) {
      const name = `Content/Generated/Level0${level}/Instance_${String(i).padStart(4, "0")}.json`;
      write(name, `{ "level": ${level}, "instance": ${i}, "seed": ${(level * 7919 + i * 104729) % 65536} }\n`, { append: false });
    }
  }
  commit("Import the generated level instances", "theo");
  run(["push", "-q", "origin", "main"]);

  run(["switch", "-q", "-c", "fix/door"]);
  write("Source/Feast/FeastGameMode.cpp", "// Door creaks\n");
  commit("Make the door creak", "theo");
  run(["push", "-q", "-u", "origin", "fix/door"]);
  run(["switch", "-q", "main"]);
  // A branch a teammate rewrote and force-pushed after it was fetched here: "What changed
  // when origin/fix/stool was force-pushed" shows the difference.
  const stoolCode = (wobble, more = "") => `// Stool\nfloat Wobble = ${wobble};\nfloat Height = 45.0f;\nfloat Seat = 30.0f;\n${more}`;
  run(["switch", "-q", "-c", "fix/stool"]);
  write("Source/Feast/Stool.cpp", stoolCode("0.4f"), { append: false });
  commit("Stop the stool wobbling", "theo");
  write("Source/Feast/Stool.cpp", stoolCode("0.4f", "bool HasBack = true;\n"), { append: false });
  commit("Give the stool a back", "theo");
  run(["push", "-q", "-u", "origin", "fix/stool"]);
  run(["reset", "-q", "--hard", "HEAD~2"]);
  write("Source/Feast/Stool.cpp", stoolCode("0.0f"), { append: false });
  commit("Stop the stool wobbling", "theo");
  write("Source/Feast/Stool.cpp", stoolCode("0.0f", "bool HasBack = true;\n"), { append: false });
  commit("Give the stool a back", "theo");
  write("Source/Feast/Stool.cpp", stoolCode("0.0f", "bool HasBack = true;\nfloat Padding = 2.0f;\n"), { append: false });
  commit("Pad the stool's seat", "rosa");
  // Pushed from elsewhere (by address, so this copy's origin/fix/stool doesn't move), then fetched.
  run(["push", "-q", "--force", origin, "fix/stool:refs/heads/fix/stool"]);
  run(["fetch", "-q", "origin"]);
  run(["switch", "-q", "main"]);
  run(["branch", "-q", "-D", "fix/stool"]);
  write("Content/Props/Chair.uasset", uasset(1800, chair(false)), { append: false });
  commit("Add a tavern chair", "rosa");
  run(["push", "-q", "origin", "main"]);
  run(["branch", "-q", "-u", "origin/main"]);
  // A pull request from a fork, #21. Priya made its commit in her fork, so it isn't here,
  // and its branch isn't on origin: GitHub keeps its commits there under refs/pull/21/head.
  const fork = join(root, "remotes", "studio-fork");
  rmSync(fork, { recursive: true, force: true });
  execFileSync("git", ["clone", "-q", origin, fork], { env: gitEnv(configFile) });
  const priya = repository(fork, { configFile, start: now() - 7200 });
  priya.write("Config/DefaultGame.ini", "LanternFlicker=0.3\n");
  priya.write("Source/Feast/Lantern.cpp", "// Lanterns flicker by the fire\nfloat Flicker = 0.3f;\n", { append: false });
  priya.run(["add", "-A"]);
  priya.run(["commit", "-q", "-m", "Lanterns that flicker by the fire"], { who: "priya" });
  priya.run(["push", "-q", "origin", "HEAD:refs/pull/21/head"]);
  // A commit that a reset threw away, to find again with Recover.
  write("Source/Feast/FeastGameMode.cpp", "// Experimental lighting\n");
  commit("Try volumetric fog in the tavern", "maya");
  run(["reset", "-q", "--hard", "HEAD~1"]);
  // A GitHub address, for pull request badges. It's never fetched from.
  run(["remote", "add", "github", "https://github.com/example/feast.git"]);
  run(["config", "remote.github.skipFetchAll", "true"]);

  // Uncommitted work: big files that aren't in LFS, changed lockable assets, a log file.
  binary("Content/Cinematics/Intro.mp4", 12_500_000);
  binary("Content/Audio/Theme.wav", 15_200_000);
  run(["add", "Content/Audio/Theme.wav"]);
  write("Content/Props/Chair.uasset", uasset(1900, chair(true)), { append: false });
  binary("Content/Characters/Barber.uasset", 2700);
  write("Saved/Logs/editor.log", "LogInit: Display: Engine started\n", { append: false });
  return folder;
}

/**
 * A remote whose artwork and audio are stored with Git LFS, to try cloning without
 * them (and downloading them afterwards). Needs Git LFS: without it, there's none.
 */
export function buildAssets(root, configFile) {
  if (!hasGitLfs()) return null;
  const origin = remote(root, "assets", configFile);
  const folder = join(root, "remotes", "assets-work");
  setUp(folder, configFile);
  const repo = repository(folder, { configFile, start: now() - days(3) });
  const { run, binary } = repo;
  run(["lfs", "install", "--local"]);
  run(["lfs", "track", "*.psd", "*.wav"]);
  binary("Concept/hero.psd", 320_000);
  binary("Concept/village.psd", 280_000);
  repo.write("README.md", "Artwork and audio for Feast of the Forgotten.\n", { append: false });
  run(["add", "-A"]);
  run(["commit", "-q", "-m", "Add the first concept art"], { who: "rosa" });
  binary("Audio/theme.wav", 450_000);
  run(["add", "-A"]);
  run(["commit", "-q", "-m", "Add the main theme"], { who: "theo", hours: 5 });
  run(["remote", "add", "origin", origin]);
  run(["push", "-q", "origin", "main"]);
  return origin;
}
