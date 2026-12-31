export interface PackFile {
  path: string;
  bytes: Buffer;
}

function fileMap(files: PackFile[]): Map<string, PackFile> {
  return new Map(files.map((file) => [file.path, file]));
}

function parseJson(file: PackFile | undefined): Record<string, unknown> | null {
  if (!file) return null;
  try {
    const parsed = JSON.parse(file.bytes.toString("utf8")) as unknown;
    if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) return null;
    return parsed as Record<string, unknown>;
  } catch {
    return null;
  }
}

function appPuppet(files: PackFile[]): boolean {
  const puppet = parseJson(files.find((file) => file.path === "puppet.json"));
  const views = puppet?.views;
  if (!views || typeof views !== "object" || Array.isArray(views)) return false;
  return Object.values(views as Record<string, unknown>).some((view) => {
    if (!view || typeof view !== "object" || Array.isArray(view)) return false;
    return Array.isArray((view as { layers?: unknown }).layers);
  });
}

function hasFactoryViews(files: PackFile[], prefix = ""): boolean {
  const root = prefix ? `${prefix}/` : "";
  return files.some((file) => file.path === `${root}views/front/view.json` || file.path === `${root}views/left/view.json`);
}

function under(files: PackFile[], prefix: string): PackFile[] {
  if (!prefix) return files;
  const root = `${prefix}/`;
  return files.filter((file) => file.path.startsWith(root)).map((file) => ({ path: file.path.slice(root.length), bytes: file.bytes }));
}

function copyView(source: Map<string, PackFile>, factoryView: string, destView: string, out: PackFile[]): Record<string, unknown> | null {
  const viewFile = source.get(`views/${factoryView}/view.json`);
  const view = parseJson(viewFile);
  if (!view || !Array.isArray(view.layers)) return null;
  const prefix = `views/${factoryView}/`;
  for (const [path, file] of source) {
    if (!path.startsWith(prefix) || path.endsWith("/view.json") || path === `views/${factoryView}/view.json`) continue;
    out.push({ path: `layers/${destView}/${path.slice(prefix.length)}`, bytes: file.bytes });
  }
  return {
    canvas: view.canvas,
    base: `layers/${destView}/`,
    layers: view.layers,
    visemes: view.visemes ?? {},
    ...(view.expressions ? { expressions: view.expressions } : {}),
    ...(view.eyeRig ? { eyeRig: view.eyeRig } : {}),
    ...(view.fx ? { fx: view.fx } : {}),
    ...(view.mouthQA ? { mouthQA: view.mouthQA } : {}),
    ...(view.humanEyes ? { humanEyes: view.humanEyes } : {}),
    ...(view.headPivot ? { headPivot: view.headPivot } : {}),
  };
}

function gallery(source: Map<string, PackFile>, from: string, to: string, out: PackFile[]): void {
  const file = source.get(from);
  if (file) out.push({ path: to, bytes: file.bytes });
}

function convertOne(files: PackFile[], options: { name: string; profileOnly?: boolean }): PackFile[] {
  const source = fileMap(files);
  const out: PackFile[] = [];
  const views: Record<string, unknown> = {};
  if (options.profileOnly) {
    const profile = copyView(source, "front", "profile", out) ?? copyView(source, "left", "profile", out);
    if (profile) views.profile = profile;
    gallery(source, "character.png", "views/profile.png", out);
  } else {
    const front = copyView(source, "front", "front", out);
    const left = copyView(source, "left", "three-quarter", out);
    const right = copyView(source, "right", "three-quarter-right", out);
    if (front) views.front = front;
    if (left) views["three-quarter"] = left;
    if (right) views["three-quarter-right"] = right;
    gallery(source, "character.png", "views/front.png", out);
  }
  const emotion = source.get("emotion_sheet.png") ?? source.get("emotion-sheet.png");
  if (emotion) out.push({ path: "emotion-sheet.png", bytes: emotion.bytes });
  const persona = source.get("persona.txt");
  if (persona) out.push({ path: "persona.txt", bytes: persona.bytes });
  const character = parseJson(source.get("character.json"));
  const matrixFile = source.get("matrix.json");
  const matrix = parseJson(matrixFile);
  const id = typeof character?.id === "string" && character.id ? character.id : undefined;
  const puppet = {
    ...(id ? { id } : {}),
    name: typeof character?.name === "string" && character.name ? character.name : options.name,
    views,
    emotionSheet: emotion ? "emotion-sheet.png" : undefined,
    ...(character?.qa ? { qa: character.qa } : {}),
    ...(matrix ? { matrix } : {}),
  };
  if (matrixFile) out.push({ path: "matrix.json", bytes: matrixFile.bytes });
  out.unshift({ path: "puppet.json", bytes: Buffer.from(JSON.stringify(puppet, null, 2)) });
  return out;
}

function bundleRoot(files: PackFile[]): string | null {
  const paths = files.map((file) => file.path);
  if (paths.some((path) => path.startsWith("isaac_newton_front/")) && paths.some((path) => path.startsWith("isaac_newton/"))) return "";
  if (paths.some((path) => path.startsWith("puppets/isaac_newton_front/")) && paths.some((path) => path.startsWith("puppets/isaac_newton/"))) {
    return "puppets";
  }
  return null;
}

function assembleNewton(files: PackFile[], root: string): PackFile[] {
  const prefix = root ? `${root}/` : "";
  const front = under(files, `${prefix}isaac_newton_front`);
  const three = under(files, `${prefix}isaac_newton`);
  const profile = under(files, `${prefix}isaac_newton_profile`);
  const frontMap = fileMap(front);
  const threeMap = fileMap(three);
  const profileMap = fileMap(profile);
  const out: PackFile[] = [];
  const views: Record<string, unknown> = {};
  const frontView = copyView(frontMap, "front", "front", out);
  const leftView = copyView(threeMap, "left", "three-quarter", out) ?? copyView(frontMap, "left", "three-quarter", out);
  const rightView = copyView(threeMap, "right", "three-quarter-right", out) ?? copyView(frontMap, "right", "three-quarter-right", out);
  const profileView = profile.length ? copyView(profileMap, "front", "profile", out) ?? copyView(profileMap, "left", "profile", out) : null;
  if (frontView) views.front = frontView;
  if (leftView) views["three-quarter"] = leftView;
  if (rightView) views["three-quarter-right"] = rightView;
  if (profileView) views.profile = profileView;
  gallery(frontMap, "character.png", "views/front.png", out);
  gallery(threeMap, "character.png", "views/three-quarter.png", out);
  gallery(profileMap, "character.png", "views/profile.png", out);
  const emotion = frontMap.get("emotion_sheet.png") ?? threeMap.get("emotion_sheet.png");
  if (emotion) out.push({ path: "emotion-sheet.png", bytes: emotion.bytes });
  out.push({
    path: "persona.txt",
    bytes: Buffer.from("https://en.wikiquote.org/wiki/Isaac_Newton\n"),
  });
  const character = parseJson(frontMap.get("character.json")) ?? parseJson(threeMap.get("character.json"));
  const puppet = {
    name: "Isaac Newton",
    personaSheetRef: "https://en.wikiquote.org/wiki/Isaac_Newton",
    views,
    emotionSheet: emotion ? "emotion-sheet.png" : undefined,
    ...(character?.qa ? { qa: character.qa } : {}),
  };
  out.unshift({ path: "puppet.json", bytes: Buffer.from(JSON.stringify(puppet, null, 2)) });
  return out;
}

/**
 * Turns a factory puppet folder (views/<view>/view.json) into the app pack
 * the importer already accepts: puppet.json + views/*.png + layers/<view>/.
 * An app pack is left unchanged. The three Newton factory folders become one character.
 */
export function normalizeImportFiles(files: PackFile[]): PackFile[] {
  if (appPuppet(files)) return files;
  const bundle = bundleRoot(files);
  if (bundle !== null) return assembleNewton(files, bundle);
  const nested = ["isaac_newton_front", "isaac_newton", "isaac_newton_profile", "albert_einstein_front", "albert_einstein"].find((name) =>
    hasFactoryViews(files, name),
  );
  if (nested) {
    const profileOnly = nested.endsWith("_profile");
    return convertOne(under(files, nested), { name: profileOnly ? "Isaac Newton" : nested.replaceAll("_", " "), profileOnly });
  }
  if (hasFactoryViews(files)) {
    const puppet = parseJson(files.find((file) => file.path === "puppet.json"));
    const character = parseJson(files.find((file) => file.path === "character.json"));
    const id = typeof character?.id === "string" && character.id
      ? character.id
      : typeof puppet?.character_id === "string"
        ? puppet.character_id
        : "Personagem";
    const name = typeof character?.name === "string" && character.name ? character.name : id.replaceAll("_", " ");
    return convertOne(files, { name, profileOnly: id.includes("profile") });
  }
  return files;
}

