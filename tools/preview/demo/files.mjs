// The demo repositories' files that aren't text: pictures, Unreal and Unity assets, a sound, a video, a Blender file, theme icons and a logo, made small and made up.
import { readFileSync } from "node:fs";
import { crc32, deflateSync } from "node:zlib";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { days, now, remote, repository, setUp } from "./common.mjs";

/** A square RGBA PNG, `paint(x, y)` giving each pixel's [r, g, b, a]. */
function png(size, paint) {
  const stride = size * 4 + 1;
  const rows = Buffer.alloc(stride * size);
  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) rows.set(paint(x, y), y * stride + 1 + x * 4);
  }
  const chunk = (type, data) => {
    const body = Buffer.concat([Buffer.from(type), data]);
    const length = Buffer.alloc(4);
    length.writeUInt32BE(data.length);
    const crc = Buffer.alloc(4);
    crc.writeUInt32BE(crc32(body));
    return Buffer.concat([length, body, crc]);
  };
  const header = Buffer.alloc(13);
  header.writeUInt32BE(size, 0);
  header.writeUInt32BE(size, 4);
  header[8] = 8; // bits per channel
  header[9] = 6; // RGBA
  const signature = Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]);
  return Buffer.concat([signature, chunk("IHDR", header), chunk("IDAT", deflateSync(rows)), chunk("IEND", Buffer.alloc(0))]);
}

/**
 * An Unreal asset, as far as Tributary reads one: the package tag, filler standing in for
 * the rest, and the thumbnail Unreal saves in it (a 256 × 256 PNG of `paint`).
 */
export function uasset(filler, paint) {
  const thumbnail = png(256, paint);
  const head = Buffer.alloc(8);
  head.writeUInt32LE(0x9e2a83c1, 0);
  head.writeInt32LE(-8, 4);
  const sizes = Buffer.alloc(12);
  sizes.writeInt32LE(256, 0);
  sizes.writeInt32LE(256, 4);
  sizes.writeInt32LE(thumbnail.length, 8);
  return Buffer.concat([head, Buffer.alloc(filler, 7), sizes, thumbnail, Buffer.alloc(filler, 3)]);
}

/** A wooden tavern chair on the content browser's grey, with a red cushion when `cushion`. */
export function chair(cushion) {
  return (x, y) => {
    const wood = (light) => [118 + light, 76 + light * 0.6, 42 + light * 0.3, 255];
    const back = y >= 40 && y < 128 && (Math.abs(x - 84) <= 8 || Math.abs(x - 172) <= 8);
    const slat = y >= 52 && y < 116 && (y - 52) % 22 < 10 && x >= 84 && x <= 172;
    const seat = y >= 128 && y < 146 && x >= 70 && x <= 186;
    const leg = y >= 146 && y < 224 && [74, 172].some((left) => x >= left && x <= left + 10);
    const pad = cushion && y >= 114 && y < 130 && x >= 76 && x <= 180;
    if (pad) return [176, 44, 40, 255];
    if (seat) return wood(30);
    if (back || leg) return wood(0);
    if (slat) return wood(16);
    if (y >= 222 && y < 230 && Math.abs(x - 128) < 70) return [34, 34, 38, 255];
    const shade = 46 + Math.round((y / 256) * 20);
    return [shade, shade, shade + 4, 255];
  };
}

/** A coin icon: dull bronze, or shiny gold with a glint. */
export function coin(shiny) {
  const [r, g, b] = shiny ? [255, 196, 46] : [168, 112, 62];
  return png(96, (x, y) => {
    const dx = x - 47.5;
    const dy = y - 47.5;
    const distance = Math.hypot(dx, dy);
    const alpha = Math.max(0, Math.min(1, 44 - distance));
    if (alpha === 0) return [0, 0, 0, 0];
    let light = 1 - (dx + dy) / 160 - (distance > 37 ? 0.25 : 0);
    if (shiny) light += Math.max(0, 0.6 - Math.hypot(dx + 16, dy + 16) / 14);
    if (Math.abs(dx) < 4 && Math.abs(dy) < 18 && distance < 37) light -= 0.3;
    const shade = (channel) => Math.max(0, Math.min(255, Math.round(channel * light)));
    return [shade(r), shade(g), shade(b), Math.round(alpha * 255)];
  });
}

/** A flat Photoshop file (no layers), `paint(x, y)` giving each pixel's [r, g, b]. */
export function psd(size, paint) {
  const header = Buffer.alloc(26);
  header.write("8BPS", 0);
  header.writeUInt16BE(1, 4); // version
  header.writeUInt16BE(3, 12); // channels
  header.writeUInt32BE(size, 14);
  header.writeUInt32BE(size, 18);
  header.writeUInt16BE(8, 22); // bits per channel
  header.writeUInt16BE(3, 24); // RGB
  const planes = [0, 1, 2].map(() => Buffer.alloc(size * size));
  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) paint(x, y).forEach((value, channel) => (planes[channel][y * size + x] = value));
  }
  // No colour mode data, image resources or layers; the picture uncompressed.
  return Buffer.concat([header, Buffer.alloc(4), Buffer.alloc(4), Buffer.alloc(4), Buffer.alloc(2), ...planes]);
}

/** An uncompressed 32-bit Targa, top row first. */
export function tga(size, paint) {
  const header = Buffer.alloc(18);
  header[2] = 2; // true colour
  header.writeUInt16LE(size, 12);
  header.writeUInt16LE(size, 14);
  header[16] = 32;
  header[17] = 0x28; // 8 bits of alpha, top-left origin
  const pixels = Buffer.alloc(size * size * 4);
  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      const [r, g, b] = paint(x, y);
      pixels.set([b, g, r, 255], (y * size + x) * 4);
    }
  }
  return Buffer.concat([header, pixels]);
}

/** The tavern's sign: wooden planks in a dark frame, and (later) a mug of ale painted on. */
export function sign(mug) {
  return (x, y) => {
    const frame = x < 10 || y < 10 || x > 245 || y > 245;
    if (frame) return [46, 30, 20];
    const seam = y % 59 < 3;
    const grain = Math.sin(x / 9 + Math.sin(y / 23) * 3) * 14 + Math.sin(y * 1.7) * 6;
    let [r, g, b] = seam ? [70, 44, 28] : [150 + grain, 98 + grain * 0.7, 56 + grain * 0.4];
    // A red disc, the tavern's mark.
    if (Math.hypot(x - 84, y - 128) < 34) [r, g, b] = [178, 42, 36];
    if (mug) {
      const body = x >= 150 && x <= 196 && y >= 104 && y <= 172;
      const foam = x >= 146 && x <= 200 && y >= 90 && y < 104 && Math.sin(x / 4) * 4 + 98 < y + 6;
      const handle = Math.abs(Math.hypot(x - 198, y - 136) - 16) < 5 && x > 198;
      if (foam) [r, g, b] = [246, 240, 222];
      else if (body) [r, g, b] = x < 158 || x > 188 ? [196, 128, 24] : [232, 166, 38];
      else if (handle) [r, g, b] = [196, 128, 24];
    }
    return [r, g, b].map((value) => Math.max(0, Math.min(255, Math.round(value))));
  };
}

/**
 * An actor saved in its own file by Unreal Engine (World Partition), as far as Tributary
 * reads one: a name table that lists "ActorLabel", then the asset registry's object, class
 * and tags. The rest of a real package is left out (filler stands in for it).
 */
export function actorPackage(label, classPath, seed) {
  const string = (text) => {
    const bytes = Buffer.from(`${text}\0`, "latin1");
    const length = Buffer.alloc(4);
    length.writeInt32LE(bytes.length);
    return Buffer.concat([length, bytes]);
  };
  const count = Buffer.alloc(4);
  count.writeInt32LE(3);
  const filler = Buffer.alloc(600 + (seed % 7) * 40, seed % 251);
  return Buffer.concat([
    Buffer.from([0xc1, 0x83, 0x2a, 0x9e]),
    string("ActorLabel"),
    Buffer.from([0x9f, 0x8b, 0xf8, 0x12]),
    filler,
    string(`${classPath.split(".").pop()}_UAID_${seed}`),
    string(classPath),
    count,
    string("ActorLabel"),
    string(label),
    string("ActorMetaData"),
    string("BAAAAIHVfWmrQU/m7FFKqii2t753AAAAtwZMW"),
    string("ActorMetaDataClass"),
    string(classPath),
    Buffer.alloc(64, seed % 13),
  ]);
}

/** Where Unreal saves an actor of `level`: two folders and a name, all from a hash. */
export function actorPath(level, seed) {
  const letters = "0123456789ABCDEFGHIJKLMNOPQRSTUVWXYZ";
  let state = seed * 2654435761;
  const next = () => {
    state = (state * 1103515245 + 12345) % 2147483648;
    return letters[state % letters.length];
  };
  const hash = Array.from({ length: 25 }, next).join("");
  return `Content/__ExternalActors__/${level}/${hash[0]}/${hash.slice(1, 3)}/${hash.slice(3)}.uasset`;
}

/** A door's creak as a mono 16-bit WAV: a wobbling tone that falls, `seconds` long. */
export function creak(seconds, wobble) {
  const rate = 22050;
  const samples = Math.round(rate * seconds);
  const data = Buffer.alloc(samples * 2);
  let phase = 0;
  for (let i = 0; i < samples; i++) {
    const t = i / rate;
    const pitch = 420 - 260 * (t / seconds) + 40 * Math.sin(2 * Math.PI * wobble * t);
    phase += (2 * Math.PI * pitch) / rate;
    const envelope = Math.min(1, t * 20) * Math.min(1, (seconds - t) * 6) * (0.55 + 0.45 * Math.sin(2 * Math.PI * 3 * t));
    data.writeInt16LE(Math.round(Math.sin(phase) * envelope * 0.5 * 32767), i * 2);
  }
  const header = Buffer.alloc(44);
  header.write("RIFF", 0);
  header.writeUInt32LE(36 + data.length, 4);
  header.write("WAVEfmt ", 8);
  header.writeUInt32LE(16, 16);
  header.writeUInt16LE(1, 20); // PCM
  header.writeUInt16LE(1, 22); // mono
  header.writeUInt32LE(rate, 24);
  header.writeUInt32LE(rate * 2, 28);
  header.writeUInt16LE(2, 32);
  header.writeUInt16LE(16, 34);
  header.write("data", 36);
  header.writeUInt32LE(data.length, 40);
  return Buffer.concat([header, data]);
}

/** A binary glTF (GLB) model made of boxes: [x, y, z, width, height, depth] for each. */
function boxes(list) {
  const positions = [];
  const normals = [];
  const indices = [];
  const faces = [
    [[1, 0, 0], [[1, -1, -1], [1, 1, -1], [1, 1, 1], [1, -1, 1]]],
    [[-1, 0, 0], [[-1, -1, 1], [-1, 1, 1], [-1, 1, -1], [-1, -1, -1]]],
    [[0, 1, 0], [[-1, 1, -1], [-1, 1, 1], [1, 1, 1], [1, 1, -1]]],
    [[0, -1, 0], [[-1, -1, 1], [-1, -1, -1], [1, -1, -1], [1, -1, 1]]],
    [[0, 0, 1], [[-1, -1, 1], [1, -1, 1], [1, 1, 1], [-1, 1, 1]]],
    [[0, 0, -1], [[1, -1, -1], [-1, -1, -1], [-1, 1, -1], [1, 1, -1]]],
  ];
  for (const [x, y, z, w, h, d] of list) {
    for (const [normal, corners] of faces) {
      const start = positions.length / 3;
      for (const [cx, cy, cz] of corners) {
        positions.push(x + (cx * w) / 2, y + (cy * h) / 2, z + (cz * d) / 2);
        normals.push(...normal);
      }
      indices.push(start, start + 1, start + 2, start, start + 2, start + 3);
    }
  }
  const floats = (values) => Buffer.from(new Float32Array(values).buffer);
  const positionBytes = floats(positions);
  const normalBytes = floats(normals);
  const indexBytes = Buffer.from(new Uint16Array(indices).buffer);
  const pad = (buffer, fill) => Buffer.concat([buffer, Buffer.alloc((4 - (buffer.length % 4)) % 4, fill)]);
  const bin = pad(Buffer.concat([positionBytes, normalBytes, indexBytes]), 0);
  const min = [0, 1, 2].map((axis) => Math.min(...positions.filter((_, i) => i % 3 === axis)));
  const max = [0, 1, 2].map((axis) => Math.max(...positions.filter((_, i) => i % 3 === axis)));
  const json = {
    asset: { version: "2.0", generator: "Tributary demo" },
    scene: 0,
    scenes: [{ nodes: [0] }],
    nodes: [{ mesh: 0 }],
    meshes: [{ primitives: [{ attributes: { POSITION: 0, NORMAL: 1 }, indices: 2, material: 0 }] }],
    materials: [{ pbrMetallicRoughness: { baseColorFactor: [0.62, 0.42, 0.26, 1], metallicFactor: 0, roughnessFactor: 0.8 } }],
    buffers: [{ byteLength: bin.length }],
    bufferViews: [
      { buffer: 0, byteOffset: 0, byteLength: positionBytes.length, target: 34962 },
      { buffer: 0, byteOffset: positionBytes.length, byteLength: normalBytes.length, target: 34962 },
      { buffer: 0, byteOffset: positionBytes.length + normalBytes.length, byteLength: indexBytes.length, target: 34963 },
    ],
    accessors: [
      { bufferView: 0, componentType: 5126, count: positions.length / 3, type: "VEC3", min, max },
      { bufferView: 1, componentType: 5126, count: normals.length / 3, type: "VEC3" },
      { bufferView: 2, componentType: 5123, count: indices.length, type: "SCALAR" },
    ],
  };
  const jsonChunk = pad(Buffer.from(JSON.stringify(json)), 0x20);
  const chunk = (type, data) => {
    const header = Buffer.alloc(8);
    header.writeUInt32LE(data.length, 0);
    header.write(type, 4);
    return Buffer.concat([header, data]);
  };
  const body = Buffer.concat([chunk("JSON", jsonChunk), chunk("BIN\0", bin)]);
  const header = Buffer.alloc(12);
  header.write("glTF", 0);
  header.writeUInt32LE(2, 4);
  header.writeUInt32LE(12 + body.length, 8);
  return Buffer.concat([header, body]);
}

/** A stool: a seat on four legs, and with `back`, a back to lean on. */
export function stool(back) {
  const legs = [-0.35, 0.35].flatMap((x) => [-0.35, 0.35].map((z) => [x, 0.4, z, 0.08, 0.8, 0.08]));
  const parts = [[0, 0.84, 0, 0.9, 0.08, 0.9], ...legs];
  if (back) parts.push([0, 1.35, -0.41, 0.9, 0.9, 0.08], [-0.35, 1.05, -0.41, 0.08, 0.5, 0.08], [0.35, 1.05, -0.41, 0.08, 0.5, 0.08]);
  return boxes(parts);
}

/** A short video of the tavern door, from the files kept next to this script. */
export const doorVideo = (version) => readFileSync(join(dirname(fileURLToPath(import.meta.url)), "..", "fixtures", `door-open-v${version}.webm`));

/**
 * A Blender file, as far as Tributary reads one: the header, a render block, the preview
 * picture Blender saves (128 × 128, RGBA, bottom row first), and the end. A stool on a grey
 * backdrop, with a back when `back`.
 */
export function blend(back) {
  const size = 128;
  const paint = (x, y) => {
    const shade = 58 + Math.round((y / size) * 30);
    const wood = (light) => [128 + light, 84 + light * 0.6, 48 + light * 0.3];
    const seat = y >= 62 && y <= 70 && x >= 34 && x <= 94;
    const leg = y > 70 && y <= 112 && [38, 50, 78, 90].some((left) => x >= left && x <= left + 5);
    const rung = y >= 94 && y <= 97 && x >= 38 && x <= 95;
    const post = back && y >= 20 && y < 62 && (Math.abs(x - 40) <= 3 || Math.abs(x - 88) <= 3);
    const rail = back && ((y >= 22 && y <= 28) || (y >= 38 && y <= 42)) && x >= 37 && x <= 91;
    if (seat) return [...wood(28), 255];
    if (leg || post) return [...wood(0), 255];
    if (rung || rail) return [...wood(14), 255];
    // The stool's shadow on the floor.
    if (y > 110 && y < 117 && Math.abs(x - 64) < 34) return [40, 40, 44, 255];
    return [shade, shade, shade + 6, 255];
  };
  const pixels = Buffer.alloc(size * size * 4);
  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      // Bottom row first.
      pixels.set(paint(x, y), ((size - 1 - y) * size + x) * 4);
    }
  }
  const block = (code, data) => {
    const head = Buffer.alloc(24);
    head.write(code, 0, "latin1");
    head.writeUInt32LE(data.length, 4);
    head.writeUInt32LE(1, 20);
    return Buffer.concat([head, data]);
  };
  const sides = Buffer.alloc(8);
  sides.writeUInt32LE(size, 0);
  sides.writeUInt32LE(size, 4);
  return Buffer.concat([
    Buffer.from("BLENDER-v405", "latin1"),
    block("REND", Buffer.alloc(72)),
    block("TEST", Buffer.concat([sides, pixels])),
    block("GLOB", Buffer.alloc(16)),
    block("ENDB", Buffer.alloc(0)),
  ]);
}

/** A library the notebook keeps as a submodule, with three versions. Resolves to its address and commits. */
export function buildEditorKit(root, configFile) {
  const remoteFolder = remote(root, "editor-kit", configFile);
  const folder = join(root, "remotes", "editor-kit-work");
  setUp(folder, configFile);
  const kit = repository(folder, { configFile, start: now() - days(9) });
  const versions = [
    ["Editor kit: a basic toolbar", "diego", "export const toolbar = [\"bold\", \"italic\"];\n"],
    ["Add a Markdown preview", "priya", "export const preview = (text: string) => render(text);\n"],
    ["Render long notes faster", "diego", "export const chunkSize = 4096;\n"],
  ];
  const ids = versions.map(([message, who, line]) => {
    kit.write("src/index.ts", line);
    kit.run(["add", "-A"]);
    kit.run(["commit", "-q", "-m", message], { who, hours: 20 });
    return kit.run(["rev-parse", "HEAD"]);
  });
  kit.run(["remote", "add", "origin", remoteFolder]);
  kit.run(["push", "-q", "origin", "main"]);
  return { url: remoteFolder, ids };
}

/** The notebook's storage code, before and after it learned to open large notebooks quickly. */
/** The theme picker's icons, 32 × 32: a sun for light, a moon for dark, half and half for high contrast. */
function themeIcon(kind, outlined = false) {
  return png(32, (x, y) => {
    const dx = x - 15.5;
    const dy = y - 15.5;
    const distance = Math.hypot(dx, dy);
    const edge = (radius) => Math.max(0, Math.min(1, radius - distance));
    if (kind === "sun") {
      const ray = distance > 10 && distance < 15 && Math.abs(Math.sin(Math.atan2(dy, dx) * 4)) < 0.25;
      const disc = edge(8);
      if (outlined && distance > 6.5 && distance < 8.5) return [196, 84, 0, 255];
      if (disc > 0) return [250, 190, 40, Math.round(disc * 255)];
      return ray ? (outlined ? [196, 84, 0, 255] : [250, 170, 40, 255]) : [0, 0, 0, 0];
    }
    if (kind === "moon") {
      const cut = Math.hypot(dx - 5, dy + 4) < 9;
      const disc = edge(11);
      return disc > 0 && !cut ? [150, 170, 230, Math.round(disc * 255)] : [0, 0, 0, 0];
    }
    const disc = edge(12);
    if (disc === 0) return [0, 0, 0, 0];
    return distance > 10.5 || x >= 16 ? [10, 10, 10, Math.round(disc * 255)] : [255, 255, 255, 255];
  });
}

/** The stylesheet with the theme picker's icons in it, as data: URLs. */
export function themeIcons(contrast) {
  const url = (bytes) => `data:image/png;base64,${bytes.toString("base64")}`;
  const tick = (colour) => `data:image/svg+xml,${encodeURIComponent(`<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 16 16"><path d="M3 8.5l3 3 7-7" fill="none" stroke="${colour}" stroke-width="${contrast ? 3 : 2}" stroke-linecap="round"/></svg>`)}`;
  return [
    "/* The theme picker's icons. */",
    ".theme-icon.light {",
    `  background: url("${url(themeIcon("sun", contrast))}") center / 16px no-repeat;`,
    "}",
    "",
    ".theme-icon.dark {",
    `  background: url("${url(themeIcon("moon"))}") center / 16px no-repeat;`,
    "}",
    "",
    ...(contrast ? [".theme-icon.contrast {", `  background: url("${url(themeIcon("contrast"))}") center / 16px no-repeat;`, "}", ""] : []),
    ".theme-option.selected::after {",
    `  content: url("${tick(contrast ? "#000" : "#2f7d6d")}");`,
    "}",
    "",
  ].join("\n");
}

/** The notebook's logo, as an SVG: a notebook with a ribbon, and darker and bolder for high contrast. */
export function logo(contrast) {
  const [cover, ribbon, lines] = contrast ? ["#0b3d35", "#c2001b", "#ffffff"] : ["#2f7d6d", "#e4572e", "#d8efe9"];
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 64 64" width="64" height="64">
  <rect x="12" y="6" width="40" height="52" rx="5" fill="${cover}"/>
  <rect x="12" y="6" width="7" height="52" rx="3" fill="#00000033"/>
  <path d="M40 6v20l5-4 5 4V6z" fill="${ribbon}"/>
  <path d="M25 34h20M25 41h20M25 48h12" stroke="${lines}" stroke-width="${contrast ? 3 : 2}" stroke-linecap="round"/>
</svg>
`;
}
