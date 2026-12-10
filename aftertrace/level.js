export const roles = ["A", "B", "C", "D"];
export const sizes = {"4×6": [6, 4], "6×8": [8, 6], "8×11": [11, 8], "10×14": [14, 10]};
export const objects = {
  door: "门", gold: "金星", black_point: "黑星", white_point: "白星",
  purple: "紫锁", red: "红锁", protection: "保护套"
};
export const directions = {up: [0, -1], down: [0, 1], left: [-1, 0], right: [1, 0]};
export const maxValue = 2147483647;
export const cellKey = ({x, y}) => `${x},${y}`;
export const isLock = type => type === "purple" || type === "red";

const record = value => value !== null && typeof value === "object" && !Array.isArray(value);
const integer = (value, min = 0) => Number.isInteger(value) && value >= min && value <= maxValue;
const cell = value => record(value) && integer(value.x, -maxValue) && integer(value.y, -maxValue);
const point = ({x, y}) => `(${x}, ${y})`;

export function emptyLevel() {
  return {
    schema_version: 1, id: -1, category: "basic", name: "", design_note: "", hint: "",
    initial_points: 0, tiles: [], characters: [], objects: []
  };
}

// Mirrors the Godot level loader, including the shared tile and object constraints.
export function validate(level) {
  if (!record(level) || level.schema_version !== 1) throw Error("关卡的 schema_version 必须为 1。");
  if (!Number.isSafeInteger(level.id)) throw Error("关卡 ID 必须是安全整数。");
  if (!["basic", "extra", "challenge"].includes(level.category) || typeof level.design_note !== "string") {
    throw Error("类别须为 basic、extra 或 challenge，design_note 须为文本。");
  }
  for (const field of ["name", "hint"]) {
    if (Object.hasOwn(level, field) && typeof level[field] !== "string") throw Error(`${field} 须为文本。`);
  }
  if (!integer(level.initial_points)) throw Error("初始积分须为非负整数。");
  if (![level.tiles, level.characters, level.objects].every(Array.isArray)) {
    throw Error("tiles、characters 和 objects 须为数组。");
  }

  const tiles = new Map();
  const items = new Map();
  const characters = new Map();
  let doors = 0;
  for (const entry of level.tiles) {
    if (!cell(entry) || !["white", "black"].includes(entry.color)) throw Error("地块须含整数坐标及黑白底色。");
    if (tiles.has(cellKey(entry))) throw Error(`格子 ${point(entry)} 重复。`);
    tiles.set(cellKey(entry), entry.color);
  }
  for (const item of level.objects) {
    if (!cell(item) || !Object.hasOwn(objects, item.type)) throw Error("物体类型或坐标无效。");
    const key = cellKey(item);
    const color = tiles.get(key);
    if (!color || items.has(key)) throw Error(`${point(item)} 的物体重叠或没有地块。`);
    if ((item.type === "black_point" && color !== "white") || (item.type === "white_point" && color !== "black")) {
      throw Error(`${point(item)} 的积分星需要相反的底色。`);
    }
    if (isLock(item.type) && !integer(item.required)) throw Error(`锁 ${point(item)} 的需求须为非负整数。`);
    if (item.type === "door") doors++;
    items.set(key, item);
  }
  const occupied = new Set();
  for (const role of level.characters) {
    if (!cell(role) || !roles.includes(role.id)) throw Error("角色编号或坐标无效。");
    const key = cellKey(role);
    const color = tiles.get(key);
    if (!color || occupied.has(key) || characters.has(role.id)) throw Error(`角色 ${role.id} 重复、重叠或没有地块。`);
    if ((role.id === "A" && color !== "white") || (role.id === "C" && color !== "black")) {
      throw Error(`角色 ${role.id} 的起点底色无效。`);
    }
    const item = items.get(key);
    if (item && !["door", "protection"].includes(item.type) &&
        !(item.type === "purple" && item.required <= level.initial_points)) {
      throw Error(`角色 ${role.id} 不能从该物体所在格起步。`);
    }
    occupied.add(key);
    characters.set(role.id, key);
  }
  if (doors < 1 || doors > characters.size) throw Error("门至少要有一扇，且数量不能超过角色数。");
  const selection = Object.hasOwn(level, "initial_selected") ? level.initial_selected : "";
  if (selection !== "" && !characters.has(selection)) throw Error("初始主控须为空或本关存在的角色。");
  return {
    tiles, items, characters, points: level.initial_points,
    selected: selection || roles.find(id => characters.has(id))
  };
}

function settle(state) {
  for (const [role, key] of state.characters) {
    if ((role === "A" && state.tiles.get(key) === "black") || (role === "C" && state.tiles.get(key) === "white")) {
      state.characters.delete(role);
    }
  }
  const occupied = new Set(state.characters.values());
  for (const [key, item] of state.items) {
    const color = state.tiles.get(key);
    if ((item.type === "gold" && occupied.has(key)) ||
        (item.type === "black_point" && color === "black") ||
        (item.type === "white_point" && color === "white")) {
      state.points++;
      state.items.delete(key);
    }
  }
  for (const [role, key] of state.characters) {
    const item = state.items.get(key);
    if (item?.type === "purple" && state.points < item.required) state.characters.delete(role);
  }
}

export class TestRun {
  constructor(level) {
    this.initial = validate(level);
    settle(this.initial);
    this.reset();
  }
  reset() {
    this.state = structuredClone(this.initial);
    this.history = [];
  }
  select(role) {
    if (!this.state.characters.has(role)) return false;
    this.state.selected = role;
    return true;
  }
  nextRole() {
    const current = roles.indexOf(this.state.selected);
    for (let offset = 1; offset <= roles.length; offset++) {
      if (this.select(roles[(current + offset) % roles.length])) return;
    }
  }
  move(direction) {
    const {selected: role, tiles, characters, items, points} = this.state;
    if (!characters.has(role) || !Object.hasOwn(directions, direction)) return false;
    const [x, y] = characters.get(role).split(",").map(Number);
    const [dx, dy] = directions[direction];
    const target = cellKey({x: x + dx, y: y + dy});
    const needsBlack = role === "C" || role === "D";
    if (tiles.get(target) !== (needsBlack ? "black" : "white")) return false;
    const occupant = roles.find(id => characters.get(id) === target);
    if (occupant && !((role === "B" && occupant === "A") || (role === "D" && occupant === "C"))) return false;
    const item = items.get(target);
    if (isLock(item?.type) && points < item.required) return false;

    this.history.push({snapshot: structuredClone(this.state), step: {role, direction}});
    if (item?.type === "red") {
      this.state.points -= item.required;
      items.delete(target);
    }
    characters.set(role, target);
    if ((role === "B" || role === "D") && item?.type !== "protection") {
      tiles.set(target, role === "B" ? "black" : "white");
    }
    if (occupant) characters.delete(occupant);
    settle(this.state);
    return true;
  }
  undo() {
    if (this.history.length) this.state = this.history.pop().snapshot;
  }
  get won() {
    const occupied = new Set(this.state.characters.values());
    for (const [key, item] of this.state.items) {
      if (item.type === "door" && !occupied.has(key)) return false;
    }
    return true;
  }
}

export function gameplayParts(level) {
  return [
    level.initial_points,
    level.tiles.map(tile => `${point(tile)}:${tile.color === "black"}`).sort(),
    level.objects.map(item => `${point(item)}:${item.type}:${isLock(item.type) ? item.required : 0}`).sort(),
    roles.flatMap(id => level.characters.filter(role => role.id === id).map(role => `${id}:${point(role)}`))
  ];
}

async function digest(parts) {
  const bytes = new TextEncoder().encode(JSON.stringify(parts));
  const hash = await crypto.subtle.digest("SHA-256", bytes);
  return Array.from(new Uint8Array(hash), byte => byte.toString(16).padStart(2, "0")).join("");
}

export async function contentHash(level) {
  return digest(gameplayParts(level));
}

export async function importLevel(text) {
  let source;
  try {
    source = JSON.parse(text.trim());
  } catch {
    throw Error("无法解析 JSON，请粘贴完整的关卡文本。");
  }
  const definition = validate(source);
  const level = emptyLevel();
  for (const field of [...Object.keys(level), "initial_selected", "editor_canvas"]) {
    if (Object.hasOwn(source, field)) level[field] = source[field];
  }
  level.tiles = source.tiles.map(({x, y, color}) => ({x, y, color}));
  level.characters = source.characters.map(({id, x, y}) => ({id, x, y}));
  level.objects = source.objects.map(({type, x, y, required}) =>
    isLock(type) ? {type, x, y, required} : {type, x, y});
  const solution = source.solution;
  if (Array.isArray(solution?.steps)) {
    const hash = await contentHash(level);
    let matches = solution.content_hash === hash;
    if (!matches && Object.hasOwn(source, "chapter_id") && Object.hasOwn(source, "level_id")) {
      matches = solution.content_hash === await digest([
        Math.trunc(source.chapter_id), Math.trunc(source.level_id), source.category,
        (source.name ?? "").trim(), (source.hint ?? "").trim(), source.design_note,
        source.initial_points, definition.selected, ...gameplayParts(level).slice(1)
      ]);
    }
    if (matches) {
      const replay = new TestRun(level);
      if (solution.steps.every(step => step && replay.select(step.role) && replay.move(step.direction)) && replay.won) {
        level.solution = {
          content_hash: hash,
          steps: solution.steps.map(({role, direction}) => ({role, direction}))
        };
      }
    }
  }
  return level;
}
