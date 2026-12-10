import {itemArtwork, roleArtwork} from "./art.js?v=3";
import {
  roles, sizes, objects, directions, maxValue, cellKey, isLock, emptyLevel, validate,
  TestRun, gameplayParts, contentHash, importLevel
} from "./level.js";

const get = id => document.getElementById(id);
const board = get("board");
const palette = get("palette");
const tray = get("roles");
const jsonDialog = get("json-dialog");
const lockDialog = get("lock-dialog");
const brushLabels = {void: "无格", white: "白格", black: "黑格", ...objects};
const desktopBrushes = ["void", "white", "black", "gold", "black_point", "white_point", "purple", "red", "door", "protection"];
const homeStatus = "点按放置 · 滑动连画 · 长按清除";
const fieldNames = {
  "level-id": "id", "level-category": "category", "level-name": "name",
  "initial-points": "initial_points", "level-hint": "hint", "level-note": "design_note"
};
let level = emptyLevel();
let viewport = {size: "4×6", x: 0, y: 0};
let brush = "white";
let undoStack = [];
let redoStack = [];
let run = null;
let testBox = null;
let gesture = null;
let jsonMode = "";
let lockCell = null;
let generating = false;

function element(tag, className, text = "") {
  const node = document.createElement(tag);
  node.className = className;
  node.textContent = text;
  return node;
}

function status(message = homeStatus, error = false) {
  get("status").textContent = message;
  get("status").classList.toggle("error", error);
}

function jsonStatus(message = "", error = false) {
  get("json-status").textContent = message;
  get("json-status").classList.toggle("error", error);
}

function draftSnapshot() {
  return {level: structuredClone(level), viewport: {...viewport}};
}

function recordChange(before, keepSolution = false) {
  if (JSON.stringify(before.level) === JSON.stringify(level) &&
      JSON.stringify(before.viewport) === JSON.stringify(viewport)) return false;
  if (!keepSolution && level.solution && JSON.stringify(gameplayParts(before.level)) !== JSON.stringify(gameplayParts(level))) {
    delete level.solution;
  }
  undoStack.push(before);
  redoStack = [];
  return true;
}

function change(callback, message, keepSolution = false) {
  const before = draftSnapshot();
  callback();
  recordChange(before, keepSolution);
  render();
  status(message);
}

function restore(from, to) {
  if (!from.length) return;
  to.push(draftSnapshot());
  const saved = from.pop();
  level = saved.level;
  viewport = saved.viewport;
  syncFields();
  render();
  status();
}

function bounds(tiles) {
  if (!tiles.length) return {x: 0, y: 0, cols: 1, rows: 1};
  let minX = tiles[0].x, maxX = minX, minY = tiles[0].y, maxY = minY;
  for (const {x, y} of tiles) {
    minX = Math.min(minX, x);
    maxX = Math.max(maxX, x);
    minY = Math.min(minY, y);
    maxY = Math.max(maxY, y);
  }
  return {x: minX, y: minY, cols: maxX - minX + 1, rows: maxY - minY + 1};
}

function frame() {
  if (run) {
    const selected = run.state.characters.get(run.state.selected);
    if (selected) {
      const [x, y] = selected.split(",").map(Number);
      if (x < testBox.x || x >= testBox.x + testBox.cols || y < testBox.y || y >= testBox.y + testBox.rows) {
        const area = bounds(level.tiles);
        testBox.x = Math.min(Math.max(area.x, x - Math.floor(testBox.cols / 2)), area.x + area.cols - testBox.cols);
        testBox.y = Math.min(Math.max(area.y, y - Math.floor(testBox.rows / 2)), area.y + area.rows - testBox.rows);
      }
    }
    return testBox;
  }
  const [cols, rows] = sizes[viewport.size];
  return {...viewport, cols, rows};
}

function renderBoard() {
  const {x, y, cols, rows} = frame();
  const state = run?.state;
  const tiles = state?.tiles ?? new Map(level.tiles.map(tile => [cellKey(tile), tile.color]));
  const items = state?.items ?? new Map(level.objects.map(item => [cellKey(item), item]));
  const occupants = new Map(state
    ? Array.from(state.characters, ([role, key]) => [key, role])
    : level.characters.map(role => [cellKey(role), role.id]));
  board.style.setProperty("--cols", cols);
  board.style.setProperty("--rows", rows);
  board.style.setProperty("--board-width", `${cols * 54}px`);
  const viewKey = [x, y, cols, rows].join(",");
  if (board.dataset.view !== viewKey) {
    const cells = document.createDocumentFragment();
    for (let row = y; row < y + rows; row++) {
      for (let col = x; col < x + cols; col++) {
        const node = element("button", "cell");
        node.type = "button";
        node.dataset.x = col;
        node.dataset.y = row;
        cells.append(node);
      }
    }
    board.replaceChildren(cells);
    board.dataset.view = viewKey;
  }
  for (const node of board.children) {
    const key = `${node.dataset.x},${node.dataset.y}`;
    const color = tiles.get(key) ?? "void";
    const item = items.get(key);
    const role = occupants.get(key);
    const selected = role && role === state?.selected;
    const points = state?.points ?? level.initial_points;
    const open = item?.type === "purple" && points >= item.required;
    const contents = JSON.stringify([color, item, role, selected, open]);
    if (node.dataset.contents === contents) continue;
    node.dataset.contents = contents;
    node.className = `cell ${color}${role ? " occupied" : ""}${selected ? " selected" : ""}`;
    const features = [];
    const dark = color === "black";
    if (item) features.push(itemArtwork(item, {dark, open, occupied: Boolean(role)}));
    if (role) features.push(roleArtwork(role, {dark, selected}));
    node.replaceChildren(...features);
    node.setAttribute("aria-label", [
      `(${key})`, brushLabels[color], item && objects[item.type], isLock(item?.type) && item.required,
      role && `角色 ${role}`, selected && "当前主控"
    ].filter(part => part !== false && part !== undefined).join(" "));
  }
  get("map-info").textContent = `${rows} × ${cols}`;
}

function render() {
  renderBoard();
  board.parentElement.classList.toggle("playing", Boolean(run));
  get("editor-toolbar").hidden = Boolean(run);
  get("editor-controls").hidden = Boolean(run);
  get("test-toolbar").hidden = !run;
  get("test-controls").hidden = !run;
  get("map-title").textContent = run ? (level.name?.trim() || "关卡测试") : "关卡画布";
  get("undo").disabled = undoStack.length === 0;
  get("redo").disabled = redoStack.length === 0;
  for (const button of [...palette.children, ...tray.children]) {
    const tool = button.dataset.tool;
    button.setAttribute("aria-pressed", String(brush === tool));
    if (roles.includes(tool)) button.classList.toggle("placed", level.characters.some(role => role.id === tool));
  }
  if (run) {
    const {characters, selected, points} = run.state;
    get("points").textContent = points;
    get("steps").textContent = run.history.length;
    get("next-role").textContent = characters.has(selected) ? `切换角色 · ${selected}` : "切换角色";
    get("next-role").disabled = characters.size === 0 ||
      (characters.size === 1 && characters.has(selected));
    get("test-undo").disabled = run.history.length === 0;
    get("make-solution").hidden = !run.won;
    get("make-solution").disabled = generating;
  }
}

function setTestStatus() {
  if (run.won) status("测试通过，可以生成题解。");
  else if (!run.state.characters.size) status("所有角色已消失，可以撤回或重置。");
  else if (!run.state.characters.has(run.state.selected)) status("当前角色已消失，请切换角色。");
  else status(level.hint?.trim() || "点击棋盘上的角色也可切换主控。");
}

function syncFields() {
  for (const [id, field] of Object.entries(fieldNames)) get(id).value = level[field] ?? "";
  get("map-size").value = viewport.size;
  get("origin-x").value = viewport.x;
  get("origin-y").value = viewport.y;
}

// Row 1 is Godot's brush_preview strip, row 2 contains the role_preview tray.
function desktopIcon(column, row = 0) {
  const icon = element("span", "desktop-icon");
  icon.setAttribute("aria-hidden", "true");
  icon.style.backgroundPosition = `${column * 100 / (desktopBrushes.length - 1)}% ${row * 100}%`;
  return icon;
}

desktopBrushes.forEach((tool, index) => {
  const button = element("button", "", "");
  button.dataset.tool = tool;
  button.setAttribute("aria-label", brushLabels[tool]);
  const label = element("span", "brush-caption");
  label.append(element("span", "brush-number", index === 0 ? "· / ~" : String(index)),
    element("span", "brush-name", brushLabels[tool]));
  button.append(desktopIcon(index), label);
  button.addEventListener("click", () => {brush = tool; render();});
  palette.append(button);
});

roles.forEach((role, index) => {
  const button = element("button", "", "");
  button.dataset.tool = role;
  button.setAttribute("aria-label", `角色 ${role}`);
  button.append(desktopIcon(index, 1));
  button.addEventListener("pointerdown", event => startGesture(event, null, role));
  button.addEventListener("click", event => {
    if (event.detail === 0) {brush = role; render();}
  });
  tray.append(button);
});

for (const label of Object.keys(sizes)) get("map-size").add(new Option(label, label));
get("map-size").addEventListener("change", event => {
  change(() => {
    viewport.size = event.target.value;
    level.editor_canvas = viewport.size;
  });
});
for (const axis of ["x", "y"]) {
  get(`origin-${axis}`).addEventListener("change", event => {
    const value = event.target.valueAsNumber;
    if (!Number.isInteger(value) || Math.abs(value) > maxValue) {
      syncFields();
      status("原点须是有效的整数坐标。", true);
      return;
    }
    change(() => {viewport[axis] = value;});
  });
}
for (const [id, field] of Object.entries(fieldNames)) {
  get(id).addEventListener("change", event => {
    const input = event.target;
    let value = input.value;
    if (input.type === "number") {
      value = input.valueAsNumber;
      if (!Number.isSafeInteger(value) || (field === "initial_points" && (value < 0 || value > maxValue))) {
        syncFields();
        status(field === "id" ? "关卡 ID 须为安全整数。" : "初始积分须为有效的非负整数。", true);
        return;
      }
    }
    change(() => {level[field] = value;});
  });
}
get("undo").addEventListener("click", () => restore(undoStack, redoStack));
get("redo").addEventListener("click", () => restore(redoStack, undoStack));

function pointFrom(node) {
  return node?.classList.contains("cell") ? {x: Number(node.dataset.x), y: Number(node.dataset.y)} : null;
}

function atScreen(x, y) {
  const node = document.elementFromPoint(x, y)?.closest(".cell");
  return node?.parentElement === board ? pointFrom(node) : null;
}

function itemAt(point) {
  return level.objects.find(entry => cellKey(entry) === cellKey(point));
}

function erase(point) {
  const key = cellKey(point);
  for (const layer of ["tiles", "objects", "characters"]) {
    level[layer] = level[layer].filter(entry => cellKey(entry) !== key);
  }
  if (!level.characters.some(role => role.id === level.initial_selected)) delete level.initial_selected;
}

function placeRole(role, point) {
  const key = cellKey(point);
  const tile = level.tiles.find(entry => cellKey(entry) === key);
  if (!tile) return "先铺好地块，再放置角色。";
  if ((role === "A" && tile.color !== "white") || (role === "C" && tile.color !== "black")) {
    return `角色 ${role} 的起点底色无效。`;
  }
  if (level.characters.some(entry => entry.id !== role && cellKey(entry) === key)) return "这个格子已有其他角色。";
  const item = itemAt(point);
  if (item && !["door", "protection"].includes(item.type) &&
      !(item.type === "purple" && item.required <= level.initial_points)) {
    return "角色不能从这个物体上起步。";
  }
  if (level.characters.some(entry => entry.id === role && cellKey(entry) === key)) return "";
  level.characters = level.characters.filter(entry => entry.id !== role);
  level.characters.push({id: role, ...point});
  return "";
}

function paint(point, tool) {
  const key = cellKey(point);
  if (tool === "void") {
    erase(point);
    return "";
  }
  if (roles.includes(tool)) return placeRole(tool, point);
  const ground = level.tiles.find(entry => cellKey(entry) === key);
  if (tool === "white" || tool === "black") {
    if (ground) ground.color = tool;
    else level.tiles.push({...point, color: tool});
    return "";
  }
  if (!ground) return "先铺好地块，再放置元素。";
  const existing = itemAt(point);
  if (existing?.type === tool) return "";
  if (existing) level.objects = level.objects.filter(entry => cellKey(entry) !== key);
  const item = {...point, type: tool};
  if (isLock(tool)) item.required = 0;
  level.objects.push(item);
  return "";
}

function line(from, to) {
  const distance = Math.max(Math.abs(to.x - from.x), Math.abs(to.y - from.y));
  if (!distance) return [to];
  return Array.from({length: distance + 1}, (_, step) => ({
    x: Math.round(from.x + (to.x - from.x) * step / distance),
    y: Math.round(from.y + (to.y - from.y) * step / distance)
  }));
}

function applyStroke(point) {
  for (const next of line(gesture.last ?? gesture.start, point)) {
    if (cellKey(next) === gesture.painted || isLock(itemAt(next)?.type)) continue;
    gesture.painted = cellKey(next);
    gesture.error = paint(next, gesture.tool) || gesture.error;
  }
  gesture.last = point;
  renderBoard();
}

function showRoleDrag(event) {
  if (!gesture.ghost) {
    gesture.ghost = desktopIcon(roles.indexOf(gesture.role), 1);
    gesture.ghost.classList.add("drag-role");
    document.body.append(gesture.ghost);
  }
  gesture.ghost.style.left = `${event.clientX}px`;
  gesture.ghost.style.top = `${event.clientY}px`;
}

function startGesture(event, point, fromTray = "") {
  if (gesture || event.button !== 0 || run) return;
  const role = fromTray || (point && level.characters.find(entry => cellKey(entry) === cellKey(point))?.id);
  const owner = fromTray ? event.currentTarget : board;
  gesture = {
    id: event.pointerId, owner, start: point, fromTray, role, tool: brush,
    x: event.clientX, y: event.clientY, before: draftSnapshot()
  };
  owner.setPointerCapture(event.pointerId);
  if (point) {
    gesture.hold = setTimeout(() => {
      if (!gesture || gesture.id !== event.pointerId) return;
      erase(point);
      gesture.cleared = true;
      renderBoard();
    }, 475);
  }
}

function moveGesture(event) {
  if (!gesture || event.pointerId !== gesture.id || gesture.cleared) return;
  const point = atScreen(event.clientX, event.clientY);
  if (!gesture.dragged &&
      Math.hypot(event.clientX - gesture.x, event.clientY - gesture.y) < 7 &&
      (!point || !gesture.start || cellKey(point) === cellKey(gesture.start))) return;
  clearTimeout(gesture.hold);
  gesture.dragged = true;
  if (gesture.role) showRoleDrag(event);
  else if (point && !roles.includes(gesture.tool)) applyStroke(point);
}

function finishGesture(event, canceled = false) {
  if (!gesture || event.pointerId !== gesture.id) return;
  const active = gesture;
  clearTimeout(active.hold);
  const target = atScreen(event.clientX, event.clientY);
  let error = active.error;
  let editLock = null;
  if (!canceled && !active.cleared) {
    if (active.role && active.dragged && target) {
      error = placeRole(active.role, target);
      brush = active.role;
    } else if (active.fromTray && !active.dragged) {
      brush = active.fromTray;
    } else if (active.start && !active.dragged && target && cellKey(target) === cellKey(active.start)) {
      const item = itemAt(target);
      if (isLock(item?.type)) editLock = item;
      else error = paint(target, active.tool);
    } else if (active.dragged && !active.role && target && !roles.includes(active.tool)) {
      applyStroke(target);
      error = active.error;
    }
  }
  gesture = null;
  active.ghost?.remove();
  if (active.owner.hasPointerCapture(event.pointerId)) active.owner.releasePointerCapture(event.pointerId);
  recordChange(active.before);
  render();
  status(error || (active.cleared ? "已清除这格。" : homeStatus), Boolean(error));
  if (editLock) openLock(editLock);
}

board.addEventListener("pointerdown", event => {
  const point = pointFrom(event.target.closest(".cell"));
  if (point) startGesture(event, point);
});
for (const target of [board, tray]) {
  target.addEventListener("pointermove", moveGesture);
  target.addEventListener("pointerup", finishGesture);
  target.addEventListener("pointercancel", event => finishGesture(event, true));
  target.addEventListener("lostpointercapture", event => finishGesture(event, true));
  target.addEventListener("contextmenu", event => event.preventDefault());
}
board.addEventListener("click", event => {
  const point = pointFrom(event.target.closest(".cell"));
  if (!point) return;
  if (run) {
    const selected = roles.find(role => run.state.characters.get(role) === cellKey(point));
    if (selected) run.select(selected);
    render();
    setTestStatus();
  } else if (event.detail === 0) {
    const item = itemAt(point);
    if (isLock(item?.type)) openLock(item);
    else {
      let error;
      change(() => {error = paint(point, brush);});
      if (error) status(error, true);
    }
  }
});

function openLock(item) {
  lockCell = cellKey(item);
  get("lock-title").textContent = objects[item.type];
  get("lock-value").value = item.required;
  lockDialog.showModal();
}

get("lock-form").addEventListener("submit", event => {
  event.preventDefault();
  const value = get("lock-value").valueAsNumber;
  const item = level.objects.find(entry => cellKey(entry) === lockCell);
  if (!item || !Number.isInteger(value) || value < 0 || value > maxValue) return;
  change(() => {item.required = value;});
  lockDialog.close();
});

function openJson(mode, solution = false) {
  jsonMode = mode;
  const importing = mode === "import";
  const input = get("json-text");
  get("json-title").textContent = importing ? "导入关卡" : solution ? "关卡题解已生成" : "导出关卡";
  get("json-label").textContent = importing ? "粘贴关卡 JSON" : "关卡 JSON";
  get("json-action").textContent = importing ? "导入" : "复制 JSON";
  get("json-action").disabled = false;
  input.readOnly = !importing;
  input.value = importing ? "" : JSON.stringify(level, null, 2);
  jsonStatus();
  if (!importing) {
    try {validate(level);}
    catch (error) {jsonStatus(`草稿尚未通过校验：${error.message}`, true);}
  }
  jsonDialog.showModal();
  if (importing) input.focus();
  else get("json-action").focus();
}

get("json-form").addEventListener("submit", async event => {
  event.preventDefault();
  const input = get("json-text");
  const action = get("json-action");
  if (jsonMode === "export") {
    try {
      await navigator.clipboard.writeText(input.value);
      jsonStatus("已复制关卡 JSON。");
    } catch {
      input.focus();
      input.select();
      input.setSelectionRange(0, input.value.length);
      jsonStatus("已选中文本，请使用系统的复制菜单。");
    }
    return;
  }

  action.disabled = true;
  const source = input.value;
  try {
    const imported = await importLevel(source);
    if (!jsonDialog.open || jsonMode !== "import" || input.value !== source) return;
    change(() => {
      level = imported;
      const area = bounds(imported.tiles);
      const preset = Object.keys(sizes).find(label => area.cols <= sizes[label][0] && area.rows <= sizes[label][1]);
      viewport = {size: Object.hasOwn(sizes, imported.editor_canvas) ? imported.editor_canvas : preset || "10×14", x: area.x, y: area.y};
      syncFields();
    }, "关卡已导入。", true);
    jsonDialog.close();
  } catch (error) {
    jsonStatus(error.message, true);
  } finally {
    action.disabled = false;
  }
});
for (const button of document.querySelectorAll("[data-close]")) {
  button.addEventListener("click", () => get(button.dataset.close).close());
}
get("import").addEventListener("click", () => openJson("import"));
get("export").addEventListener("click", () => openJson("export"));

get("test").addEventListener("click", () => {
  try {run = new TestRun(level);}
  catch (error) {status(error.message, true); return;}
  const area = bounds(level.tiles);
  testBox = {...area, cols: Math.min(area.cols, 14), rows: Math.min(area.rows, 10)};
  render();
  setTestStatus();
});
get("back").addEventListener("click", () => {
  run = null;
  render();
  status();
});

function testAction(action) {
  if (!run) return;
  action();
  render();
  setTestStatus();
}
for (const button of document.querySelectorAll("[data-direction]")) {
  button.addEventListener("click", () => testAction(() => run.move(button.dataset.direction)));
}
get("next-role").addEventListener("click", () => testAction(() => run.nextRole()));
get("test-undo").addEventListener("click", () => testAction(() => run.undo()));
get("test-reset").addEventListener("click", () => testAction(() => run.reset()));

get("make-solution").addEventListener("click", async () => {
  if (!run?.won || generating) return;
  const finished = run;
  const steps = finished.history.map(({step}) => ({...step}));
  generating = true;
  render();
  try {
    const hash = await contentHash(level);
    if (run !== finished) return;
    const before = draftSnapshot();
    level.solution = {content_hash: hash, steps};
    recordChange(before);
    status("题解已写入关卡，可复制完整 JSON。");
    openJson("export", true);
  } catch {
    status("无法生成题解，请在支持安全连接的浏览器中打开编辑器。", true);
  } finally {
    generating = false;
    render();
  }
});

const moveKeys = {ArrowUp: "up", ArrowDown: "down", ArrowLeft: "left", ArrowRight: "right"};
document.addEventListener("keydown", event => {
  if (jsonDialog.open || lockDialog.open || event.target.matches("input, select, textarea")) return;
  if (run && Object.hasOwn(moveKeys, event.key)) {
    event.preventDefault();
    testAction(() => run.move(moveKeys[event.key]));
  } else if (!run && (event.ctrlKey || event.metaKey) && ["z", "y"].includes(event.key.toLowerCase())) {
    event.preventDefault();
    if (event.shiftKey || event.key.toLowerCase() === "y") restore(redoStack, undoStack);
    else restore(undoStack, redoStack);
  }
});

syncFields();
render();
