// Cell artwork follows the normalized geometry in AfterTrace's ui/board.gd.
const darkInk = "#252529";
const lightInk = "#fcfcfc";
const roleColors = {A: darkInk, B: "#a6a6af", C: "#ffffff", D: "#777781"};
const rolePolygons = {
  A: [[[-.145, .03], [.145, .03], [0, .205]]],
  B: [
    [[-.085, -.205], [.085, -.205], [.085, -.035], [-.085, -.035]],
    [[-.09, .035], [.09, .035], [.15, .205], [-.15, .205]]
  ],
  C: [[[-.145, -.03], [0, -.205], [.145, -.03]]],
  D: [
    [[-.15, -.205], [.15, -.205], [.09, -.035], [-.09, -.035]],
    [[-.085, .035], [.085, .035], [.085, .205], [-.085, .205]]
  ]
};
const protectionOpenings = [
  [[0, .30], [0, .08], [.08, 0], [.30, 0]],
  [[0, .55], [.55, 0], [.89, 0], [0, .89]],
  [[.11, 1], [1, .11], [1, .45], [.45, 1]],
  [[.70, 1], [1, .70], [1, .92], [.92, 1]]
];
const star = Array.from({length: 10}, (_, index) => {
  const angle = -Math.PI / 2 + index * Math.PI / 5;
  const radius = index % 2 === 0 ? 1 : .45;
  return [Math.cos(angle) * radius, Math.sin(angle) * radius];
});
const cache = new Map();
const resolution = 144;

function sprite(key, className, paint) {
  if (!cache.has(key)) {
    const canvas = document.createElement("canvas");
    canvas.width = resolution;
    canvas.height = resolution;
    const ink = canvas.getContext("2d");
    ink.scale(resolution, resolution);
    ink.lineJoin = "round";
    paint(ink);
    if (cache.size >= 256) cache.delete(cache.keys().next().value);
    cache.set(key, canvas.toDataURL());
  }
  const image = document.createElement("img");
  image.className = className;
  image.alt = "";
  image.draggable = false;
  image.src = cache.get(key);
  return image;
}

function rect(ink, x, y, width, height, {fill, stroke, lineWidth}) {
  if (fill) {
    ink.fillStyle = fill;
    ink.fillRect(x, y, width, height);
  }
  if (stroke) {
    ink.strokeStyle = stroke;
    ink.lineWidth = lineWidth;
    const half = lineWidth / 2;
    ink.strokeRect(x + half, y + half, width - lineWidth, height - lineWidth);
  }
}

function polygon(ink, vertices, {fill, stroke, lineWidth}) {
  ink.beginPath();
  for (const [x, y] of vertices) ink.lineTo(x, y);
  ink.closePath();
  if (fill) {
    ink.fillStyle = fill;
    ink.fill();
  }
  if (stroke) {
    ink.strokeStyle = stroke;
    ink.lineWidth = lineWidth;
    ink.stroke();
  }
}

function circle(ink, x, y, radius, color) {
  ink.beginPath();
  ink.arc(x, y, radius, 0, Math.PI * 2);
  ink.fillStyle = color;
  ink.fill();
}

export function roleArtwork(role, {dark = role === "C" || role === "D", selected = false} = {}) {
  return sprite(`role:${role}:${dark}:${selected}`, `role-symbol role-${role}`, ink => {
    const fill = roleColors[role];
    const outline = dark ? lightInk : darkInk;
    const outlined = role === "B" || role === "D";
    const edge = outlined ? {stroke: outline, lineWidth: .025} : {};

    if (selected) rect(ink, .185, .175, .63, .63, {stroke: fill, lineWidth: .025});
    if (role === "A" || role === "C") {
      const offset = role === "A" ? -.12 : .12;
      circle(ink, .5, .49 + offset * 1.28, .085 * 1.28, fill);
    }
    for (const shape of rolePolygons[role]) {
      const vertices = shape.map(([x, y]) => [.5 + x * 1.28, .49 + y * 1.28]);
      polygon(ink, vertices, {fill, ...edge});
    }

    // Role identities are letters on the web because there are no number-key shortcuts.
    ink.font = `${resolution * .16}px system-ui`;
    ink.textAlign = "center";
    ink.save();
    ink.scale(1 / resolution, 1 / resolution);
    if (outlined) {
      ink.strokeStyle = outline;
      ink.lineWidth = resolution * .014;
      ink.strokeText(role, .5 * resolution, .92 * resolution);
    }
    ink.fillStyle = fill;
    ink.fillText(role, .5 * resolution, .92 * resolution);
    ink.restore();
  });
}

function drawPoint(ink, type, dark, occupied) {
  const center = occupied ? .828 : .5;
  const diameter = .65 * (occupied ? .35 : 1);
  let scaleX = diameter * .36;
  let scaleY = scaleX;
  let y = center;
  let style;
  if (type === "gold") {
    const lineWidth = diameter * .036 / .65;
    const lowerTip = Math.cos(Math.PI / 5);
    scaleX = (diameter - lineWidth) / (2 * Math.cos(Math.PI / 10));
    scaleY = (diameter - lineWidth) / (1 + lowerTip);
    y += (1 - lowerTip) * scaleY / 2;
    style = {stroke: dark ? "#ffd15c" : "#bc8315", lineWidth};
  } else {
    const isBlackPoint = type === "black_point";
    circle(ink, center, center, diameter / 2, isBlackPoint ? darkInk : lightInk);
    style = {fill: isBlackPoint ? lightInk : darkInk};
  }
  polygon(ink, star.map(([x, dy]) => [center + x * scaleX, y + dy * scaleY]), style);
}

function drawLock(ink, type, required, open, occupied) {
  const color = type === "red" ? "#d94c59" : "#9452ba";
  const compact = open && occupied;
  const label = String(required);
  const badgeWidth = Math.min(.88, Math.max(.39, .18 + label.length * .105));
  const badgeHeight = compact ? .13 : .18;
  const badgeY = compact ? .10 : .165;
  const frame = open ? {fill: "#dfc6f3c2", stroke: "#6d448c", lineWidth: .019} : {fill: color};
  rect(ink, (.5 - badgeWidth / 2), badgeY - badgeHeight / 2, badgeWidth, badgeHeight, frame);
  ink.fillStyle = open ? "#6d448c" : "#ffffff";
  ink.textAlign = "center";
  ink.textBaseline = "middle";
  ink.save();
  ink.scale(1 / resolution, 1 / resolution);
  const fontSize = badgeHeight * .92 * resolution;
  ink.font = `${fontSize}px system-ui`;
  const maxWidth = badgeWidth * .87 * resolution;
  ink.font = `${fontSize * Math.min(1, maxWidth / ink.measureText(label).width)}px system-ui`;
  ink.fillText(label, .5 * resolution, badgeY * resolution);
  ink.restore();
  if (open) return;

  const lineWidth = .026;
  const stroke = {stroke: color, lineWidth};
  rect(ink, .276, .394, .448, .452, {fill: `${color}29`, ...stroke});
  ink.beginPath();
  ink.arc(.5, .595, .083, Math.PI, Math.PI * 2);
  ink.strokeStyle = color;
  ink.lineWidth = lineWidth;
  ink.stroke();
  rect(ink, .38, .595, .24, .16, stroke);
  circle(ink, .5, .657, .021, color);
  ink.beginPath();
  ink.moveTo(.5, .66);
  ink.lineTo(.5, .706);
  ink.lineCap = "round";
  ink.stroke();
}

function drawProtection(ink, dark) {
  ink.fillStyle = dark ? "#48484c" : "#dcdce0";
  ink.beginPath();
  const min = .06;
  const max = .94;
  const radius = .055;
  ink.moveTo(min + radius, min);
  ink.arcTo(max, min, max, max, radius);
  ink.arcTo(max, max, min, max, radius);
  ink.arcTo(min, max, min, min, radius);
  ink.arcTo(min, min, max, min, radius);
  ink.closePath();
  ink.fill();
  const size = .88 * .74;
  const style = {fill: dark ? "#303033" : "#f2f2f4"};
  for (const shape of protectionOpenings) {
    polygon(ink, shape.map(([x, y]) => [.5 - size / 2 + x * size, .5 - size / 2 + y * size]), style);
  }
}

export function itemArtwork({type, required = 0}, {dark = false, open = false, occupied = false} = {}) {
  return sprite(`item:${type}:${required}:${dark}:${open}:${occupied}`,
    `feature ${type}${open ? " open" : ""}`, ink => {
      switch (type) {
        case "door":
          rect(ink, .055, .055, .89, .89,
            {fill: "#3595ff42", stroke: "#3595ff", lineWidth: occupied ? .038 : .025});
          break;
        case "gold":
        case "black_point":
        case "white_point":
          drawPoint(ink, type, dark, occupied);
          break;
        case "purple":
        case "red":
          drawLock(ink, type, required, open, occupied);
          break;
        case "protection":
          drawProtection(ink, dark);
          break;
      }
    });
}
