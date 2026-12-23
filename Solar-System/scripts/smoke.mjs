import { readdir, readFile, stat } from "node:fs/promises";
import path from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import { execFileSync } from "node:child_process";
import { createHash } from "node:crypto";

const solarDir = path.resolve(fileURLToPath(new URL("..", import.meta.url)));
const texturesDir = path.join(solarDir, "textures");
const htmlPath = path.join(solarDir, "index.html");
const dataPath = path.join(solarDir, "data/solar-system.json");
const workerPath = path.join(solarDir, "src/simulation/workers/orbitWorker.js");
const orbitalRuntimePath = path.join(solarDir, "src/simulation/orbitalRuntime.js");

const requiredDomIds = [
  "main",
  "loadingScreen",
  "errorOverlay",
  "menuContainer",
  "menuToggle",
  "controlSurface",
  "controls",
  "speedSlider",
  "speedValue",
  "speedRate",
  "togglePlaybackBtn",
  "resetSpeedBtn",
  "planetNavContainer",
  "planetNav",
  "moonNavContainer",
  "moonNav",
  "datePickerContainer",
  "datePicker",
  "datePickerHint",
  "additionalControls",
  "resetCameraBtn",
  "topDownBtn",
  "toggleOrbitsBtn",
  "toggleAsteroidBeltBtn",
  "highlightAsteroidBeltBtn",
  "togglePlanetLabelsBtn",
  "toggleMoonLabelsBtn",
  "toggleScaleModeBtn",
  "toggleFocusModeBtn",
  "planesCheckbox",
  "shadowsCheckbox",
  "info",
  "info-title",
  "info-type-badge",
  "info-distance",
  "info-size",
  "info-body-type",
  "info-physical",
  "info-orbital",
  "cool-facts-section",
  "info-cool-facts",
  "info-details",
  "simMetadata",
  "metadataDock",
  "modelAssumptions",
  "epochLabel",
  "frameLabel",
  "dayCounter",
  "propagationStatus",
  "propagationMode",
  "scaleIndicator",
  "ephemerisSource",
  "ephemerisRange",
  "clockTime",
  "flightCard",
  "flightProgress",
  "flightStops",
];

const planetFields = {
  name: "string",
  actualRadius: "number",
  scaledRadius: "number",
  orbitRadiusAU: "number",
  baseOrbitSpeedFactor: "number",
  gravityStrength: "number",
  initialAngle: "number",
  rotationPeriod: "number",
  retrograde: "boolean",
  axialTilt: "number",
  atmosphere: "object",
  moons: "array",
  kepler: "object",
  info: "object",
  ephemeris: "object",
  textureUrl: "string",
};

const moonFields = {
  name: "string",
  actualRadius: "number",
  orbitRadiusKm: "number",
  orbitReference: "string",
  orbitalEccentricity: "number",
  orbitalInclinationDeg: "number",
  orbitalPeriod: "number",
  rotationPeriod: "number",
  retrograde: "boolean",
  textureUrl: "string",
};

const errors = [];

function check(condition, message) {
  if (!condition) errors.push(message);
}

function assertType(value, type) {
  if (type === "array") return Array.isArray(value);
  if (type === "object") return value && typeof value === "object" && !Array.isArray(value);
  if (type === "number") return typeof value === "number" && Number.isFinite(value);
  return typeof value === type;
}

function validateFields(owner, value, schema) {
  if (!assertType(value, "object")) {
    errors.push(`${owner} must be an object`);
    return;
  }

  for (const [field, type] of Object.entries(schema)) {
    check(Object.hasOwn(value, field), `${owner} is missing required field '${field}'`);
    if (Object.hasOwn(value, field)) {
      check(assertType(value[field], type), `${owner}.${field} must be ${type}`);
    }
  }
}

function extractDomIds(html) {
  return new Set([...html.matchAll(/\bid\s*=\s*["']([^"']+)["']/g)].map((match) => match[1]));
}

function extractImportMap(html) {
  const match = html.match(/<script\b[^>]*\btype\s*=\s*["']importmap["'][^>]*>([\s\S]*?)<\/script>/i);
  check(match, "index.html must include a script[type=importmap]");
  if (!match) return {};

  try {
    return JSON.parse(match[1]);
  } catch (error) {
    errors.push(`import map JSON does not parse: ${error.message}`);
    return {};
  }
}

function stripImportMaps(html) {
  return html.replace(/<script\b[^>]*\btype\s*=\s*["']importmap["'][^>]*>[\s\S]*?<\/script>/gi, "");
}

async function readSolarFiles(dir = solarDir) {
  const entries = await readdir(dir, { withFileTypes: true });
  const files = [];

  for (const entry of entries) {
    if (entry.name === "textures" || entry.name === "node_modules") continue;

    const entryPath = path.join(dir, entry.name);
    if (entry.isDirectory()) {
      files.push(...(await readSolarFiles(entryPath)));
    } else if (/\.(?:html|js|mjs)$/.test(entry.name)) {
      files.push(entryPath);
    }
  }

  return files;
}

function validateNoStaleThreeImports(filePath, source) {
  const relativePath = path.relative(solarDir, filePath);
  const content = relativePath === "index.html" ? stripImportMaps(source) : source;
  const disallowedPatterns = [
    {
      pattern: /["'`](?:\.\.?\/)*vendor\/[^"'`]*three[^"'`]*/i,
      reason: "local vendor three path",
    },
    {
      pattern: /(?:from|import\s*\()\s*["']https?:\/\/[^"']*three[^"']*["']/i,
      reason: "direct remote three import outside import map",
    },
    {
      pattern: /(?:from|import\s*\()\s*["'][^"']*three(?:\.module|\.webgpu)?\.js["']/i,
      reason: "direct three module file import outside import map",
    },
  ];

  for (const { pattern, reason } of disallowedPatterns) {
    check(!pattern.test(content), `${relativePath} contains stale ${reason}`);
  }
}

function normalizeTextureUrl(textureUrl) {
  if (typeof textureUrl !== "string" || textureUrl.trim() === "") return null;
  if (/^[a-z][a-z0-9+.-]*:/i.test(textureUrl) || textureUrl.startsWith("/")) return null;

  const normalized = path.posix.normalize(textureUrl);
  if (normalized.startsWith("../") || normalized === "..") return null;
  return normalized;
}

async function fileExists(filePath) {
  try {
    const info = await stat(filePath);
    return info.isFile();
  } catch {
    return false;
  }
}

function addSurfaceMapRefs(refs, owner, body) {
  for (const [kind, file] of Object.entries(body?.surfaceMaps ?? {})) {
    check(["normal", "night", "water"].includes(kind), `${owner} has an unknown surface map '${kind}'`);
    addTextureRef(refs, `${owner} ${kind} map`, file);
  }
}

function addTextureRef(refs, owner, textureUrl, textureNote, allowReuseWithoutNote = false) {
  if (typeof textureUrl !== "string" || textureUrl.trim() === "") return;
  refs.push({
    owner,
    textureUrl,
    textureNote,
    allowReuseWithoutNote,
  });
}

// *.jpg is git-ignored repo-wide, so a texture can exist locally yet never be committed.
function listTrackedTextures() {
  try {
    const output = execFileSync("git", ["ls-files", "-z", "--", "."], { cwd: texturesDir, encoding: "utf8" });
    return new Set(output.split("\0").filter(Boolean));
  } catch {
    return null; // Not a git checkout; skip the tracking check.
  }
}

// Bodies load WebP copies built by scripts/build_textures.py: 1024 px first, and 4096 px up
// close when the original is larger. The sky and the detail/ maps only load at full size.
const loadsFullSize = (normalized) => normalized === "starmap_2020_4k.jpg" || normalized.startsWith("detail/");
const scaledCopyPath = (normalized, size) => `${size}/${normalized.replace(/\.[^./]+$/, ".webp")}`;

async function validateScaledCopy(ref, normalized, tracked, sizes, hashes) {
  const fix = "run scripts/build_textures.py";
  check(Array.isArray(sizes[normalized]), `${ref.owner} texture '${normalized}' has no recorded size; ${fix}`);
  for (const size of Math.max(...(sizes[normalized] ?? [0])) > 4096 ? [1024, 4096] : [1024]) {
    const copy = scaledCopyPath(normalized, size);
    const exists = await fileExists(path.join(texturesDir, copy));
    check(exists, `${ref.owner} texture '${normalized}' has no ${size} px copy; ${fix}`);
    check(!exists || !tracked || tracked.has(copy), `${ref.owner} texture copy '${copy}' is not tracked by git (git add it)`);
  }
  if (!hashes[normalized]) return;
  const digest = createHash("sha256").update(await readFile(path.join(texturesDir, normalized))).digest("hex");
  check(digest.startsWith(hashes[normalized]), `${ref.owner} texture '${normalized}' changed since its copy was built; ${fix}`);
}

async function validateTextures(textureRefs) {
  const bodyTextureGroups = new Map();
  const tracked = listTrackedTextures();
  const { ORIGINAL_TEXTURE_SIZES: sizes, SOURCE_TEXTURE_HASHES: hashes } = await import(
    pathToFileURL(path.join(solarDir, "src/rendering/textureSizes.js"))
  );

  for (const ref of textureRefs) {
    const normalized = normalizeTextureUrl(ref.textureUrl);
    const hasNote = typeof ref.textureNote === "string" && ref.textureNote.trim().length > 0;
    check(normalized, `${ref.owner} textureUrl must be a relative path under textures: ${ref.textureUrl}`);

    if (!normalized) {
      check(hasNote, `${ref.owner} non-local textureUrl must include textureNote`);
      continue;
    }

    const absoluteTexturePath = path.join(texturesDir, normalized);
    const exists = await fileExists(absoluteTexturePath);
    check(exists || hasNote, `${ref.owner} texture '${normalized}' is missing and needs textureNote`);
    check(!exists || !tracked || tracked.has(normalized),
      `${ref.owner} texture '${normalized}' exists locally but is not tracked by git (git add it)`);
    if (exists && !loadsFullSize(normalized)) {
      await validateScaledCopy(ref, normalized, tracked, sizes, hashes);
    }

    if (!ref.allowReuseWithoutNote) {
      const group = bodyTextureGroups.get(normalized) ?? [];
      group.push({ ...ref, normalized, hasNote });
      bodyTextureGroups.set(normalized, group);
    }
  }

  for (const [textureUrl, refs] of bodyTextureGroups) {
    if (refs.length < 2) continue;
    const unannotated = refs.filter((ref) => !ref.hasNote);
    check(
      unannotated.length <= 1,
      `texture '${textureUrl}' is reused by ${refs.map((ref) => ref.owner).join(", ")}; reused placeholders need textureNote`
    );
  }
}

async function validateModuleGraph(sourceFiles) {
  const graph = new Map();
  for (const file of sourceFiles.filter((file) => file.startsWith(path.join(solarDir, "src") + path.sep))) {
    const source = (await readFile(file, "utf8"))
      .replace(/^\s*\/\/.*$/gm, "")
      .replace(/\/\*[\s\S]*?\*\//g, "");
    const dependencies = [];
    const references = source.matchAll(/(?:from\s*|import\s*\(\s*|new URL\(\s*)["'](\.[^"']+)["']/g);
    for (const [, reference] of references) {
      const target = path.resolve(path.dirname(file), reference);
      // Texture URLs name directories; imports, workers and data URLs name files.
      if (reference.endsWith("/")) continue;
      check(await fileExists(target), `${path.relative(solarDir, file)} references missing ${reference}`);
      if (target.endsWith(".js")) dependencies.push(target);
      if (file.includes(`${path.sep}simulation${path.sep}`)) {
        check(!/[/\\](?:ui|rendering|navigation|app)[/\\]/.test(path.relative(path.join(solarDir, "src"), target)),
          `simulation must not depend on presentation code: ${reference}`);
      }
    }
    graph.set(file, dependencies);
  }
  const visiting = new Set();
  const visited = new Set();
  function visit(file) {
    if (visiting.has(file)) {
      check(false, `circular module dependency at ${path.relative(solarDir, file)}`);
      return;
    }
    if (visited.has(file)) return;
    visiting.add(file);
    for (const dependency of graph.get(file) ?? []) visit(dependency);
    visiting.delete(file);
    visited.add(file);
  }
  for (const file of graph.keys()) visit(file);
}

async function main() {
  const html = await readFile(htmlPath, "utf8");
  const domIds = extractDomIds(html);
  for (const id of requiredDomIds) {
    check(domIds.has(id), `index.html is missing required DOM id '${id}'`);
  }

  const importMap = extractImportMap(html);
  check(importMap.imports?.three, "import map must include 'three'");
  check(importMap.imports?.["three/addons/"], "import map must include 'three/addons/'");
  check(
    /import\(["']\.\/src\/app\/entry\.js["']\)/.test(html),
    "index.html must load the application entry point"
  );
  check(/aria-controls=["']controlSurface["']/.test(html), "menu toggle must identify its controlled surface");
  check(/Simulation date/.test(html), "metadata must distinguish the live simulation date");
  check(/NASA\/JPL Horizons/.test(html), "model notes must disclose the ephemeris source");

  const workerSource = await readFile(workerPath, "utf8");
  check(/import\s*\{\s*getPlanetPositionAU\s*\}\s*from\s*["']\.\.\/positions\.js["']/.test(workerSource),
    "orbit worker must use the shared position solver");
  check(!/function\s+(?:getOrbitalState|eccentricAnomaly)\s*\(/.test(workerSource),
    "orbit worker must not duplicate orbital math");

  const sourceFiles = await readSolarFiles();
  await validateModuleGraph(sourceFiles);
  for (const sourcePath of sourceFiles) {
    validateNoStaleThreeImports(sourcePath, await readFile(sourcePath, "utf8"));
  }

  let planets;
  try {
    planets = JSON.parse(await readFile(dataPath, "utf8"));
  } catch (error) {
    errors.push(`data/solar-system.json does not parse: ${error.message}`);
    planets = [];
  }

  check(Array.isArray(planets), "data/solar-system.json must contain a top-level array");

  const bodyNames = new Set();
  const textureRefs = [];

  if (Array.isArray(planets)) {
    for (const [planetIndex, planet] of planets.entries()) {
      const planetName = typeof planet?.name === "string" ? planet.name : `planet[${planetIndex}]`;
      validateFields(planetName, planet, planetFields);

      check(!bodyNames.has(planetName), `duplicate body name '${planetName}'`);
      bodyNames.add(planetName);
      addTextureRef(textureRefs, planetName, planet?.textureUrl, planet?.textureNote);
      addSurfaceMapRefs(textureRefs, planetName, planet);
      addTextureRef(
        textureRefs,
        `${planetName} cloud layer`,
        planet?.cloudTextureUrl,
        planet?.cloudTextureNote,
        true
      );

      if (planet?.rings?.textureUrl) {
        addTextureRef(
          textureRefs,
          `${planetName} rings`,
          planet.rings.textureUrl,
          planet.rings.textureNote
        );
      }

      for (const [moonIndex, moon] of (planet?.moons ?? []).entries()) {
        const moonName = typeof moon?.name === "string" ? moon.name : `${planetName}.moons[${moonIndex}]`;
        validateFields(moonName, moon, moonFields);

        check(!bodyNames.has(moonName), `duplicate body name '${moonName}'`);
        bodyNames.add(moonName);
        addTextureRef(textureRefs, moonName, moon?.textureUrl, moon?.textureNote);
        addSurfaceMapRefs(textureRefs, moonName, moon);
      }
    }
  }

  // The sky map and Sun texture are referenced from src/rendering/, not the data file.
  addTextureRef(textureRefs, "Sky", "starmap_2020_4k.jpg", null, true);
  addTextureRef(textureRefs, "Sun", "sun.jpg", null, true);

  if (Array.isArray(planets) && planets.length > 0) {
    const { getEphemerisRangeJD, getInterpolatedEphemerisPositionAU } = await import(
      pathToFileURL(orbitalRuntimePath)
    );
    const earth = planets.find((planet) => planet?.name === "Earth");
    const samples = earth?.ephemeris?.samples ?? [];
    const epochJD = earth?.kepler?.epochJD;
    const range = getEphemerisRangeJD(earth, epochJD);
    check(samples.length >= 2, "Earth ephemeris must contain interpolation samples");
    check(range?.minJD === samples[0]?.jd, "shared ephemeris range must start at the first sample");
    check(range?.maxJD === samples.at(-1)?.jd, "shared ephemeris range must end at the last sample");

    if (samples.length >= 2 && Number.isFinite(epochJD)) {
      const first = samples[0];
      const atFirst = getInterpolatedEphemerisPositionAU(earth, first.jd - epochJD, epochJD);
      const positionError = atFirst
        ? Math.max(
            Math.abs(atFirst.x - first.x),
            Math.abs(atFirst.y - first.y),
            Math.abs(atFirst.z - first.z)
          )
        : Infinity;
      check(positionError < 1e-12, "shared ephemeris interpolation must reproduce exact samples");
      check(
        getInterpolatedEphemerisPositionAU(earth, range.maxJD - epochJD + 1, epochJD) === null,
        "shared ephemeris interpolation must report dates outside its valid range"
      );
    }
  }

  const { getPlanetPositionAU, angleAtDays, initialMoonPhase } = await import(pathToFileURL(path.join(solarDir, "src/simulation/positions.js")));
  const circular = { orbitRadiusAU: 1, info: { orbitalEccentricity: 0 }, kepler: {} };
  const quarterYear = 2 * Math.PI / Math.sqrt(0.01720209895 ** 2) / 4;
  const quarter = getPlanetPositionAU(circular, quarterYear);
  check(Math.abs(quarter.x) < 1e-10 && Math.abs(quarter.y - 1) < 1e-10,
    "shared solver advances a circular orbit by a quarter revolution");
  const reverse = getPlanetPositionAU(circular, -quarterYear);
  check(Math.abs(reverse.y + 1) < 1e-10, "shared solver supports dates before the epoch");
  check(Math.abs(angleAtDays(7, 28) - Math.PI / 2) < 1e-10, "moon phase uses the configured period in days");
  check(Math.abs(angleAtDays(-7, 28) - 3 * Math.PI / 2) < 1e-10, "moon phase supports reverse time");
  check(angleAtDays(7, 28) === angleAtDays(35, 28), "moon phase repeats after one orbit");
  check(initialMoonPhase({ name: "Moon" }) === initialMoonPhase({ name: "Moon" }), "illustrative moon epoch phase is repeatable");

  await validateTextures(textureRefs);

  if (errors.length) {
    console.error(`Solar-System smoke failed with ${errors.length} issue(s):`);
    for (const error of errors) console.error(`- ${error}`);
    process.exitCode = 1;
    return;
  }

  console.log("Solar-System smoke checks passed");
}

main().catch((error) => {
  console.error(error);
  process.exitCode = 1;
});
