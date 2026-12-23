// A stand-in for gh, for the tests of the scripts that publish betas and releases
// (beta-channel.test.mjs, betas.test.mjs, release.test.mjs): it keeps a repository's releases and its updates branch in a folder, and
// answers as gh does, with GitHub's JSON on stdout, even for an error, which it then says on
// stderr and fails.
//
//   STATE=<folder> node .github/scripts/stand-in-gh.mjs <what gh is given>
//
// The folder has releases.json, each release's files in files/<tag>/, the branch in updates/
// (once it's made), and calls (what gh was asked). errors.json has the errors GitHub answers
// with: { "<part of a call>": <status> }, or a list of them, each given once. When meanwhile.json is there, { path, version }, a
// channel is changed to that version by someone else just after its sha is read.
import { execFileSync } from "node:child_process";
import { createHash } from "node:crypto";
import { appendFileSync, copyFileSync, existsSync, mkdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { basename, dirname, join } from "node:path";

const state = process.env.STATE;
const args = process.argv.slice(2);
const at = (...parts) => join(state, ...parts);
const readJson = (name, otherwise) => (existsSync(at(name)) ? JSON.parse(readFileSync(at(name), "utf8")) : otherwise);
const releases = readJson("releases.json", []);
const save = () => writeFileSync(at("releases.json"), JSON.stringify(releases, null, 2));
const shaOf = (path) => createHash("sha1").update(readFileSync(path)).digest("hex");

function fail(status, message) {
  if (args[0] === "api") process.stdout.write(JSON.stringify({ message, status: String(status) }));
  console.error(`gh: ${message} (HTTP ${status})`);
  process.exit(1);
}

/** When the release `id` was made: each a minute after the one before. */
const createdAt = (id) => new Date(Date.UTC(2026, 11, 1, 0, id)).toISOString();

/** The flags that take a value, the others, and what's left. */
function parse(list, withValue) {
  const flags = {};
  const rest = [];
  for (let i = 0; i < list.length; i++) {
    const [name, inline] = list[i].split(/=(.*)/s);
    if (!list[i].startsWith("-")) rest.push(list[i]);
    else if (inline !== undefined) flags[name] = inline;
    else if (withValue.includes(name)) (flags[name] ??= []).push(list[++i]);
    else flags[name] = true;
  }
  return { flags, rest };
}

/** Prints GitHub's answer, through --jq when it's given. */
function answer(value, jq) {
  const json = JSON.stringify(value);
  if (!jq) return void process.stdout.write(json);
  process.stdout.write(execFileSync("jq", ["-r", jq], { input: json, encoding: "utf8" }));
}

appendFileSync(at("calls"), `${args.join(" ")}\n`);
const errors = readJson("errors.json", {});
for (const part of Object.keys(errors).filter((part) => args.join(" ").includes(part))) {
  const status = Array.isArray(errors[part]) ? errors[part].shift() : errors[part];
  writeFileSync(at("errors.json"), JSON.stringify(errors));
  if (status) fail(status, status === 503 ? "Service Unavailable" : "Refused");
}

function api() {
  const { flags, rest } = parse(args.slice(1), ["-X", "-H", "-f", "--jq", "--input"]);
  const method = flags["-X"]?.[0] ?? "GET";
  const jq = flags["--jq"]?.[0];
  const fields = Object.fromEntries((flags["-f"] ?? []).map((field) => field.split(/=(.*)/s)));
  const body = flags["--input"] ? JSON.parse(readFileSync(0, "utf8")) : fields;
  const path = rest[0].replace("repos/o/r/", "").replace(/\?.*$/, "");
  const call = `${method} ${path}`;
  const release = (tag) => releases.find((other) => other.tag_name === tag && !other.draft) ?? fail(404, "Not Found");

  if (call === "GET releases") return answer([...releases].reverse(), jq);
  if (call === "GET releases/latest") return answer(releases.filter((other) => !other.draft && !other.prerelease).at(-1) ?? fail(404, "Not Found"), jq);
  if (call.startsWith("GET releases/tags/")) return answer(release(path.slice("releases/tags/".length)), jq);
  if (call.startsWith("DELETE releases/")) {
    releases.splice(releases.findIndex((other) => String(other.id) === basename(path)), 1);
    return save();
  }
  if (call === "POST releases/generate-notes") {
    release(fields.previous_tag_name);
    return answer({ body: `## What's Changed\n* since ${fields.previous_tag_name}` }, jq);
  }
  if (call === "GET branches/updates") return existsSync(at("updates")) ? answer({ name: "updates" }, jq) : fail(404, "Branch not found");
  if (path.startsWith("contents/")) {
    const name = path.slice("contents/".length);
    const file = at("updates", name);
    const there = existsSync(file);
    if (method === "PUT") {
      if (!existsSync(at("updates"))) fail(404, "Branch updates not found");
      if (there && !body.sha) fail(422, "\"sha\" wasn't supplied.");
      if ((there ? shaOf(file) : undefined) !== body.sha) fail(409, `${name} does not match ${body.sha}`);
      mkdirSync(dirname(file), { recursive: true });
      writeFileSync(file, Buffer.from(body.content, "base64"));
      appendFileSync(at("commits"), `${body.message}\n`);
      return answer({}, jq);
    }
    if (!there) fail(404, "Not Found");
    if (flags["-H"]?.[0] === "Accept: application/vnd.github.raw") return void process.stdout.write(readFileSync(file));
    answer({ sha: shaOf(file) }, jq);
    const meanwhile = readJson("meanwhile.json");
    if (meanwhile?.path === name) writeFileSync(file, JSON.stringify({ version: meanwhile.version, platforms: {} }));
    return undefined;
  }
  // The branch, made with its first commit.
  if (call === "POST git/blobs") {
    writeFileSync(at("blob"), Buffer.from(body.content, "base64"));
    return answer({ sha: "blob-sha" }, jq);
  }
  if (call === "POST git/trees" || call === "POST git/commits") {
    writeFileSync(at(`${basename(path)}.json`), JSON.stringify(body));
    return answer({ sha: `${basename(path)}-sha` }, jq);
  }
  if (call === "POST git/refs") {
    writeFileSync(at("refs.json"), JSON.stringify(body));
    const file = at("updates", readJson("trees.json").tree[0].path);
    mkdirSync(dirname(file), { recursive: true });
    copyFileSync(at("blob"), file);
    return answer({}, jq);
  }
  return fail(404, `The stand-in doesn't know ${call}`);
}

function releaseCommand() {
  const { flags, rest } = parse(args.slice(2), ["--repo", "--target", "--title", "--notes", "--notes-file", "--notes-start-tag", "--pattern", "--dir"]);
  const [tag, ...files] = rest;
  const release = releases.find((other) => other.tag_name === tag);
  const attach = (to) => {
    mkdirSync(at("files", tag), { recursive: true });
    for (const file of files) {
      const name = basename(file);
      if (!to.assets.some((asset) => asset.name === name)) to.assets.push({ name, browser_download_url: `https://github.com/o/r/releases/download/${tag}/${name}` });
      else if (!flags["--clobber"]) fail(422, `${name} already exists`);
      copyFileSync(file, at("files", tag, name));
    }
    save();
  };
  if (args[1] === "create") {
    const since = flags["--notes-start-tag"]?.[0];
    const written = flags["--notes-file"] ? readFileSync(flags["--notes-file"][0], "utf8") : (flags["--notes"]?.[0] ?? "");
    const id = 1 + Math.max(0, ...releases.map((other) => other.id));
    const made = {
      id,
      tag_name: tag,
      target_commitish: flags["--target"][0],
      draft: Boolean(flags["--draft"]),
      prerelease: Boolean(flags["--prerelease"]),
      created_at: createdAt(id),
      body: flags["--generate-notes"] ? `${written}\n## What's Changed\n* since ${since}` : written,
      assets: [],
    };
    releases.push(made);
    return attach(made);
  }
  if (!release) return fail(404, "release not found");
  if (args[1] === "edit") {
    release.draft = flags["--draft"] !== "false";
    return save();
  }
  if (args[1] === "upload") return attach(release);
  if (args[1] === "delete") {
    releases.splice(releases.indexOf(release), 1);
    rmSync(at("files", tag), { recursive: true, force: true });
    return save();
  }
  if (args[1] === "download") {
    const folder = flags["--dir"][0];
    // The only kind of pattern the scripts give: "*" and how the name ends.
    const ending = flags["--pattern"][0].slice(1);
    mkdirSync(folder, { recursive: true });
    for (const { name } of release.assets) if (name.endsWith(ending)) copyFileSync(at("files", tag, name), join(folder, name));
    return undefined;
  }
  return args[1] === "view" ? undefined : fail(404, `The stand-in doesn't know release ${args[1]}`);
}

if (args[0] === "api") api();
else releaseCommand();
