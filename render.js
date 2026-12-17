import {
  buildResolvedMap,
  getBoundaryEdges,
  getBounds,
  groupBoundaryRuns,
  rotateXY
} from "./board.js";
import { formatFeatureLabel } from "./feature-meta.js";

function isMiniOverlayPiece(piece) {
  return piece?.kind === "overlay";
}

function getOccupiedOffsets(piece, rotation = 0) {
  if (!(piece?.tiles || []).length) {
    const width = rotation === 90 || rotation === 270 ? piece.height : piece.width;
    const height = rotation === 90 || rotation === 270 ? piece.width : piece.height;
    const offsets = [];

    for (let y = 0; y < height; y += 1) {
      for (let x = 0; x < width; x += 1) {
        offsets.push({ x, y });
      }
    }

    return offsets;
  }

  return piece.tiles.map((tile) => rotateXY(tile.x, tile.y, piece.width, piece.height, rotation));
}

function drawTileContour(ctx, absoluteTiles, bounds, tileSize, margin) {
  const tileSet = new Set(absoluteTiles.map(({ x, y }) => `${x},${y}`));
  const edges = [];

  for (const tile of absoluteTiles) {
    const left = margin + (tile.x - bounds.minX) * tileSize;
    const top = margin + (tile.y - bounds.minY) * tileSize;
    const right = left + tileSize;
    const bottom = top + tileSize;

    if (!tileSet.has(`${tile.x},${tile.y - 1}`)) {
      edges.push([[left, top], [right, top]]);
    }
    if (!tileSet.has(`${tile.x + 1},${tile.y}`)) {
      edges.push([[right, top], [right, bottom]]);
    }
    if (!tileSet.has(`${tile.x},${tile.y + 1}`)) {
      edges.push([[left, bottom], [right, bottom]]);
    }
    if (!tileSet.has(`${tile.x - 1},${tile.y}`)) {
      edges.push([[left, top], [left, bottom]]);
    }
  }

  ctx.beginPath();
  for (const [[x1, y1], [x2, y2]] of edges) {
    ctx.moveTo(x1, y1);
    ctx.lineTo(x2, y2);
  }
  ctx.stroke();
}

function drawGrid(ctx, bounds, tileSize, margin) {
  const width = bounds.maxX - bounds.minX + 1;
  const height = bounds.maxY - bounds.minY + 1;

  ctx.save();
  ctx.strokeStyle = "#d0d0d0";
  ctx.lineWidth = 1;

  for (let x = 0; x <= width; x++) {
    const px = margin + x * tileSize;
    ctx.beginPath();
    ctx.moveTo(px, margin);
    ctx.lineTo(px, margin + height * tileSize);
    ctx.stroke();
  }

  for (let y = 0; y <= height; y++) {
    const py = margin + y * tileSize;
    ctx.beginPath();
    ctx.moveTo(margin, py);
    ctx.lineTo(margin + width * tileSize, py);
    ctx.stroke();
  }

  ctx.restore();
}

function drawFootprints(ctx, footprints, pieces, bounds, tileSize, margin) {
  function measurePieceLabel(label, x, y, styles) {
    ctx.save();
    ctx.font = "bold 14px sans-serif";
    const textWidth = ctx.measureText(label).width;
    const labelHeight = 18;
    const labelX = x + 6;
    const labelY = y + (styles.offsetY ?? 6);
    ctx.restore();

    return {
      left: labelX - 4,
      top: labelY - 2,
      right: labelX - 4 + textWidth + 8,
      bottom: labelY - 2 + labelHeight,
      textWidth,
      labelX,
      labelY,
      labelHeight
    };
  }

  function drawPieceLabel(label, x, y, styles) {
    const rect = measurePieceLabel(label, x, y, styles);

    ctx.save();
    ctx.font = "bold 14px sans-serif";

    ctx.fillStyle = styles.background;
    ctx.fillRect(rect.left, rect.top, rect.textWidth + 8, rect.labelHeight);
    ctx.fillStyle = styles.color;
    ctx.fillText(label, rect.labelX, rect.labelY + 12);
    ctx.restore();

    return rect;
  }

  function rectsOverlap(a, b) {
    return a.left < b.right && a.right > b.left && a.top < b.bottom && a.bottom > b.top;
  }

  const mainLabelRects = [];

  ctx.save();
  for (const fp of footprints) {
    if (fp.kind === "overlay") {
      continue;
    }
    const x = margin + (fp.x - bounds.minX) * tileSize;
    const y = margin + (fp.y - bounds.minY) * tileSize;
    const w = fp.width * tileSize;
    const h = fp.height * tileSize;

    ctx.fillStyle = "rgba(80, 80, 80, 0.06)";
    ctx.fillRect(x, y, w, h);

    ctx.strokeStyle = "#444";
    ctx.lineWidth = 2;
    ctx.strokeRect(x, y, w, h);

    const piece = pieces[fp.id];
    const label = piece?.name ?? fp.id;
    mainLabelRects.push(drawPieceLabel(label, x, y, {
      background: "rgba(17, 24, 31, 0.58)",
      color: "rgba(248, 251, 255, 0.98)"
    }));
  }

  for (const fp of footprints) {
    if (fp.kind !== "overlay") {
      continue;
    }

    const x = margin + (fp.x - bounds.minX) * tileSize;
    const y = margin + (fp.y - bounds.minY) * tileSize;
    const piece = pieces[fp.id];
    if (isMiniOverlayPiece(piece)) {
      continue;
    }
    const label = piece?.name ?? fp.id;

    const overlayStyles = {
      background: "rgba(111, 201, 236, 0.55)",
      color: "rgba(9, 30, 39, 0.96)"
    };

    const defaultRect = measurePieceLabel(label, x, y, overlayStyles);
    const shouldOffset = mainLabelRects.some((rect) => rectsOverlap(rect, defaultRect));
    drawPieceLabel(label, x, y, shouldOffset ? { ...overlayStyles, offsetY: 32 } : overlayStyles);
  }
  ctx.restore();
}

function buildOutlineFootprintTiles(footprints) {
  const tiles = new Set();

  for (const footprint of footprints) {
    if (footprint.kind === "overlay") {
      continue;
    }

    for (let y = footprint.y; y < footprint.y + footprint.height; y += 1) {
      for (let x = footprint.x; x < footprint.x + footprint.width; x += 1) {
        tiles.add(`${x},${y}`);
      }
    }
  }

  return tiles;
}

function drawOverlayGlows(ctx, overlayPlacements, pieces, bounds, tileSize, margin, boardCount) {
  ctx.save();
  const glowScale = 1 + Math.max(0, boardCount - 2) * 0.14;
  for (const placement of overlayPlacements || []) {
    const piece = pieces[placement.pieceId];
    if (!piece) {
      continue;
    }
    const drawX = margin + (placement.x - bounds.minX) * tileSize;
    const drawY = margin + (placement.y - bounds.minY) * tileSize;
    // Energon cubes are not tokens: their own marker, no token glow.
    if (piece.cube) {
      continue;
    }
    if (isMiniOverlayPiece(piece)) {
      const absoluteTiles = getOccupiedOffsets(piece, placement.rotation ?? 0).map((offset) => ({
        x: placement.x + offset.x,
        y: placement.y + offset.y
      }));
      ctx.shadowColor = "rgba(218, 52, 45, 0.72)";
      ctx.shadowBlur = 12 * glowScale;
      ctx.strokeStyle = "rgba(199, 31, 24, 0.92)";
      ctx.lineWidth = 2.25 * glowScale;
      ctx.lineJoin = "round";
      drawTileContour(ctx, absoluteTiles, bounds, tileSize, margin);
      continue;
    }

    const drawW = piece.width * tileSize;
    const drawH = piece.height * tileSize;
    ctx.shadowColor = "rgba(88, 190, 255, 0.6)";
    ctx.shadowBlur = 14 * glowScale;
    ctx.strokeStyle = "rgba(88, 190, 255, 0.82)";
    ctx.lineWidth = 2.75 * glowScale;
    ctx.strokeRect(drawX + 1, drawY + 1, drawW - 2, drawH - 2);
  }
  ctx.restore();
}

let featureFocusShadeCanvas = null;

// revealPoints: further single spaces kept bright (reboot tokens, and the fixed
// starting spaces of No Docks / Virtual Bots). Their markers sit inside the tile,
// so cutting the tile out of the shade is enough; no redraw is needed.
function drawFeatureFocusShade(ctx, goals, overlayPlacements, pieces, bounds, tileSize, margin, boardCount, revealPoints = []) {
  const miniOverlayPlacements = (overlayPlacements || []).filter((placement) => (
    isMiniOverlayPiece(pieces[placement.pieceId])
  ));
  const visibleGoals = goals || [];
  if (!visibleGoals.length && !miniOverlayPlacements.length && !revealPoints.length) {
    return;
  }

  if (!featureFocusShadeCanvas) {
    featureFocusShadeCanvas = document.createElement("canvas");
  }
  if (
    featureFocusShadeCanvas.width !== ctx.canvas.width ||
    featureFocusShadeCanvas.height !== ctx.canvas.height
  ) {
    featureFocusShadeCanvas.width = ctx.canvas.width;
    featureFocusShadeCanvas.height = ctx.canvas.height;
  }

  const shadeCtx = featureFocusShadeCanvas.getContext("2d");
  shadeCtx.clearRect(0, 0, featureFocusShadeCanvas.width, featureFocusShadeCanvas.height);

  const boardWidth = (bounds.maxX - bounds.minX + 1) * tileSize;
  const boardHeight = (bounds.maxY - bounds.minY + 1) * tileSize;
  shadeCtx.fillStyle = "rgba(8, 12, 15, 0.55)";
  shadeCtx.fillRect(margin, margin, boardWidth, boardHeight);

  // Punch target tiles out of the shade on the offscreen surface rather than
  // erasing the already-rendered board. This behaves identically in photo and
  // icon views and avoids redrawing feature ownership from resolved map state.
  shadeCtx.globalCompositeOperation = "destination-out";
  const revealPadding = Math.max(2, tileSize * 0.06);
  const revealTile = (x, y) => {
    const left = margin + (x - bounds.minX) * tileSize;
    const top = margin + (y - bounds.minY) * tileSize;
    shadeCtx.fillRect(
      left - revealPadding,
      top - revealPadding,
      tileSize + revealPadding * 2,
      tileSize + revealPadding * 2
    );
  };

  for (const goal of visibleGoals) {
    revealTile(goal.x, goal.y);
  }

  for (const point of revealPoints) {
    revealTile(point.x, point.y);
  }

  for (const placement of miniOverlayPlacements) {
    const piece = pieces[placement.pieceId];
    for (const offset of getOccupiedOffsets(piece, placement.rotation ?? 0)) {
      revealTile(placement.x + offset.x, placement.y + offset.y);
    }
  }

  shadeCtx.globalCompositeOperation = "source-over";
  ctx.drawImage(featureFocusShadeCanvas, 0, 0);

  // The ordinary overlay glow was drawn before the shade. Reapply only the mini
  // overlay glow so tile overlays stay conspicuous while overlay boards remain dim.
  if (miniOverlayPlacements.length) {
    drawOverlayGlows(ctx, miniOverlayPlacements, pieces, bounds, tileSize, margin, boardCount);
  }
}

// Walls rest against the owning square's border, inside that square, so a wall
// listed on one side of a border never paints over its neighbour (e.g. a red
// wall facing a green wall shows both).
function drawWalls(ctx, sides, x, y, tileSize, options = {}) {
  ctx.save();
  ctx.strokeStyle = options.strokeStyle ?? "#111";
  ctx.lineWidth = options.lineWidth ?? 3;
  const half = ctx.lineWidth / 2;

  const left = x;
  const top = y;
  const right = x + tileSize;
  const bottom = y + tileSize;

  for (const side of sides || []) {
    ctx.beginPath();
    if (side === "N") {
      ctx.moveTo(left, top + half);
      ctx.lineTo(right, top + half);
    } else if (side === "E") {
      ctx.moveTo(right - half, top);
      ctx.lineTo(right - half, bottom);
    } else if (side === "S") {
      ctx.moveTo(left, bottom - half);
      ctx.lineTo(right, bottom - half);
    } else if (side === "W") {
      ctx.moveTo(left + half, top);
      ctx.lineTo(left + half, bottom);
    }
    ctx.stroke();
  }

  ctx.restore();
}

function directionToAngle(dir) {
  switch (dir) {
    case "N":
      return -Math.PI / 2;
    case "E":
      return 0;
    case "S":
      return Math.PI / 2;
    case "W":
      return Math.PI;
    case "NE":
      return -Math.PI / 4;
    case "SE":
      return Math.PI / 4;
    case "SW":
      return (3 * Math.PI) / 4;
    case "NW":
      return (-3 * Math.PI) / 4;
    default:
      return 0;
  }
}

function drawDirectionArrow(ctx, cx, cy, size, dir, color = "#ffffff") {
  ctx.save();
  ctx.translate(cx, cy);
  ctx.rotate(directionToAngle(dir));
  ctx.fillStyle = color;
  ctx.font = `bold ${Math.max(13, Math.round(size * 1.14))}px sans-serif`;
  ctx.textAlign = "center";
  ctx.textBaseline = "middle";
  ctx.fillText("➜", 0, 0);
  ctx.restore();
}

function drawTurnConveyorIcon(ctx, cx, cy, size, exitDir, turn, color = "#eff8ff") {
  const glyph = "↳";
  const fontSize = Math.max(18, Math.round(size * (turn === "both" ? 0.5 : 0.66)));

  const drawGlyph = (offsetY, flipY = 1) => {
    ctx.save();
    ctx.translate(0, offsetY);
    ctx.scale(1, flipY);
    ctx.font = `bold ${fontSize}px sans-serif`;
    ctx.textAlign = "center";
    ctx.textBaseline = "middle";
    ctx.fillText(glyph, 0, 0);
    ctx.restore();
  };

  ctx.save();
  ctx.translate(cx, cy);
  ctx.rotate(directionToAngle(exitDir));
  ctx.fillStyle = color;

  if (turn === "both") {
    drawGlyph(-size * 0.12, 1);
    drawGlyph(size * 0.12, -1);
  } else {
    drawGlyph(0, turn === "right" ? -1 : 1);
  }

  ctx.restore();
}

function drawIconBadge(ctx, left, top, size, options = {}) {
  ctx.save();
  ctx.fillStyle = options.fill ?? "#3d4c57";
  ctx.strokeStyle = options.stroke ?? "rgba(0, 0, 0, 0.28)";
  ctx.lineWidth = Math.max(1, size * 0.08);
  ctx.beginPath();
  ctx.roundRect(left, top, size, size, Math.max(3, size * 0.24));
  ctx.fill();
  ctx.stroke();
  ctx.restore();
}

function getCheckpointGleam(timeMs, seed = 0) {
  const cycleMs = 5200;
  const phase = ((timeMs + seed * 380) % cycleMs) / cycleMs;
  const sweep = Math.max(0, 1 - Math.abs(phase - 0.5) / 0.22);
  const pulse = (Math.sin(((timeMs + seed * 380) / cycleMs) * Math.PI * 2) + 1) / 2;
  return {
    phase,
    intensity: sweep * sweep,
    pulse
  };
}

function drawBadgeText(ctx, text, left, top, size, options = {}) {
  if (!text) {
    return;
  }

  ctx.save();
  ctx.fillStyle = options.color ?? "#ffffff";
  ctx.font = `${options.bold ? "bold " : ""}${Math.max(7, Math.round(size * 0.38))}px sans-serif`;
  ctx.textAlign = options.align ?? "center";
  ctx.textBaseline = "middle";
  ctx.fillText(
    text,
    options.x ?? (left + size / 2),
    options.y ?? (top + size / 2)
  );
  ctx.restore();
}

function drawBadgeTiming(ctx, timing, left, top, size, options = {}) {
  if (!timing?.length) {
    return;
  }

  ctx.save();
  ctx.fillStyle = options.fill ?? "rgba(17, 23, 28, 0.82)";
  ctx.strokeStyle = options.stroke ?? "rgba(255, 255, 255, 0.3)";
  ctx.lineWidth = 1;
  const width = Math.min(size - 4, Math.max(size * 0.38, 7 + timing.join("").length * 4));
  const height = Math.max(7, size * 0.3);
  ctx.beginPath();
  ctx.roundRect(left + size - width - 2, top + size - height - 2, width, height, 4);
  ctx.fill();
  ctx.stroke();
  ctx.restore();

  drawBadgeText(ctx, timing.join(""), left, top, size, {
    color: "#ffffff",
    bold: true,
    x: left + size - width / 2 - 2,
    y: top + size - height / 2 - 2
  });
}

function drawFeatureIcon(ctx, feature, left, top, size) {
  const cx = left + size / 2;
  const cy = top + size / 2;
  const timeMs = performance.now();

  switch (feature.type) {
    case "belt":
      drawIconBadge(ctx, left, top, size, feature.speed > 1
        ? { fill: "#2f7fb8", stroke: "#13456d" }
        : { fill: "#3d9850", stroke: "#1f5b2b" });
      if (feature.turn) {
        drawTurnConveyorIcon(ctx, cx, cy, size, feature.dir, feature.turn, "#eff8ff");
      } else {
        drawDirectionArrow(ctx, cx, cy, size * 0.52, feature.dir, "#eff8ff");
      }
      return;
    case "laser":
      drawIconBadge(ctx, left, top, size, { fill: "#d95d2a", stroke: "#7e2d12" });
      drawBadgeText(ctx, "L", left, top, size, { color: "#fff6df", bold: true });
      return;
    case "trapdoor":
      drawIconBadge(ctx, left, top, size, { fill: "#5c4a40", stroke: "#241812" });
      ctx.save();
      ctx.strokeStyle = "#f2e0ce";
      ctx.lineWidth = Math.max(1.1, size * 0.08);
      ctx.strokeRect(left + size * 0.24, top + size * 0.24, size * 0.52, size * 0.52);
      ctx.beginPath();
      ctx.moveTo(left + size * 0.24, top + size * 0.24);
      ctx.lineTo(left + size * 0.76, top + size * 0.76);
      ctx.moveTo(left + size * 0.76, top + size * 0.24);
      ctx.lineTo(left + size * 0.24, top + size * 0.76);
      ctx.stroke();
      ctx.restore();
      drawBadgeTiming(ctx, feature.timing, left, top, size);
      return;
    case "pit":
      drawIconBadge(ctx, left, top, size, { fill: "#2d2d2d", stroke: "#0f0f0f" });
      ctx.save();
      ctx.fillStyle = "#0f0f0f";
      ctx.beginPath();
      ctx.ellipse(cx, cy, size * 0.22, size * 0.3, 0, 0, Math.PI * 2);
      ctx.fill();
      ctx.restore();
      return;
    case "gear":
      drawIconBadge(ctx, left, top, size, { fill: "#8d97a0", stroke: "#48545d" });
      ctx.save();
      ctx.translate(cx, cy);
      ctx.fillStyle = "#e9eef1";
      for (let index = 0; index < 8; index += 1) {
        ctx.rotate(Math.PI / 4);
        ctx.fillRect(size * 0.16, -size * 0.05, size * 0.12, size * 0.1);
      }
      ctx.beginPath();
      ctx.arc(0, 0, size * 0.18, 0, Math.PI * 2);
      ctx.fill();
      ctx.strokeStyle = "#e9eef1";
      ctx.lineWidth = Math.max(1, size * 0.08);
      const normalizedRotation = String(feature.rotation ?? "cw").toLowerCase();
      const counterClockwise = normalizedRotation === "ccw";
      const arcStart = counterClockwise ? Math.PI * 0.12 : Math.PI * 1.12;
      const arcEnd = counterClockwise ? Math.PI * 1.18 : Math.PI * 2.18;
      ctx.beginPath();
      ctx.arc(0, 0, size * 0.3, arcStart, arcEnd);
      ctx.stroke();

      const arrowAngle = counterClockwise ? arcEnd : arcStart;
      const arrowX = Math.cos(arrowAngle) * size * 0.3;
      const arrowY = Math.sin(arrowAngle) * size * 0.3;
      ctx.save();
      ctx.translate(arrowX, arrowY);
      ctx.rotate(arrowAngle + (counterClockwise ? Math.PI / 2 : -Math.PI / 2));
      ctx.beginPath();
      ctx.moveTo(size * 0.07, 0);
      ctx.lineTo(-size * 0.07, -size * 0.06);
      ctx.lineTo(-size * 0.03, 0);
      ctx.lineTo(-size * 0.07, size * 0.06);
      ctx.closePath();
      ctx.fill();
      ctx.restore();
      ctx.restore();
      drawBadgeText(ctx, counterClockwise ? "CC" : "CW", left, top, size, {
        color: "#1e2a31",
        bold: true,
        y: top + size * 0.8
      });
      return;
    case "push":
      drawIconBadge(ctx, left, top, size, { fill: "#f0a33d", stroke: "#8c5310" });
      drawDirectionArrow(ctx, cx, cy, size * 0.46, feature.dir, "#3a240a");
      drawBadgeTiming(ctx, feature.timing, left, top, size, { fill: "rgba(58, 36, 10, 0.82)" });
      return;
    case "flamethrower":
      drawIconBadge(ctx, left, top, size, { fill: "#ee7b30", stroke: "#95340a" });
      ctx.save();
      ctx.fillStyle = "#fff0ba";
      ctx.beginPath();
      ctx.moveTo(cx, top + size * 0.18);
      ctx.quadraticCurveTo(left + size * 0.82, top + size * 0.46, cx, top + size * 0.82);
      ctx.quadraticCurveTo(left + size * 0.18, top + size * 0.46, cx, top + size * 0.18);
      ctx.fill();
      ctx.restore();
      drawDirectionArrow(ctx, cx, cy, size * 0.32, feature.dir, "#6e2100");
      drawBadgeTiming(ctx, feature.timing, left, top, size, { fill: "rgba(106, 36, 9, 0.82)" });
      return;
    case "crusher":
      drawIconBadge(ctx, left, top, size, { fill: "#6d7780", stroke: "#303a42" });
      ctx.save();
      ctx.fillStyle = "#e8edf0";
      ctx.fillRect(left + size * 0.18, top + size * 0.24, size * 0.2, size * 0.52);
      ctx.fillRect(left + size * 0.62, top + size * 0.24, size * 0.2, size * 0.52);
      ctx.restore();
      drawBadgeTiming(ctx, feature.timing, left, top, size);
      return;
    case "portal":
      drawIconBadge(ctx, left, top, size, { fill: "#4b6b74", stroke: "#203a40" });
      ctx.save();
      ctx.strokeStyle = "#d8f6ff";
      ctx.lineWidth = Math.max(1.4, size * 0.1);
      ctx.beginPath();
      ctx.arc(cx, cy, size * 0.24, 0, Math.PI * 2);
      ctx.stroke();
      ctx.restore();
      drawBadgeText(ctx, String(feature.id ?? ""), left, top, size, {
        color: "#d8f6ff",
        bold: true,
        x: left + size * 0.76,
        y: top + size * 0.28
      });
      return;
    case "teleporter":
      drawIconBadge(ctx, left, top, size, { fill: "#4f96a8", stroke: "#1e4f5d" });
      ctx.save();
      ctx.strokeStyle = "#ebfbff";
      ctx.lineWidth = Math.max(1.2, size * 0.08);
      ctx.beginPath();
      ctx.arc(cx, cy, size * 0.25, 0, Math.PI * 2);
      ctx.stroke();
      ctx.beginPath();
      ctx.arc(cx, cy, size * 0.12, 0, Math.PI * 2);
      ctx.stroke();
      ctx.restore();
      if (feature.power) {
        drawBadgeText(ctx, String(feature.power), left, top, size, {
          color: "#ffffff",
          bold: true,
          x: left + size * 0.24,
          y: top + size * 0.28
        });
      }
      return;
    case "randomizer":
      drawIconBadge(ctx, left, top, size, { fill: "#8b98a4", stroke: "#43505b" });
      drawBadgeText(ctx, "?", left, top, size, { color: "#ffffff", bold: true });
      return;
    case "radiation":
      drawIconBadge(ctx, left, top, size, { fill: "#b7cf48", stroke: "#586b14" });
      drawBadgeText(ctx, "☢", left, top, size, { color: "#1e2508", bold: true });
      return;
    case "radioactiveWaste":
      drawIconBadge(ctx, left, top, size, { fill: "#789638", stroke: "#344716" });
      drawBadgeText(ctx, "RW", left, top, size, { color: "#f6ffd8", bold: true });
      return;
    case "water":
      drawIconBadge(ctx, left, top, size, { fill: "#5aa9d6", stroke: "#245b7b" });
      ctx.save();
      ctx.strokeStyle = "#eef9ff";
      ctx.lineWidth = Math.max(1.1, size * 0.08);
      for (const row of [0.36, 0.58]) {
        ctx.beginPath();
        ctx.moveTo(left + size * 0.18, top + size * row);
        ctx.quadraticCurveTo(left + size * 0.34, top + size * (row - 0.09), left + size * 0.5, top + size * row);
        ctx.quadraticCurveTo(left + size * 0.66, top + size * (row + 0.09), left + size * 0.82, top + size * row);
        ctx.stroke();
      }
      ctx.restore();
      return;
    case "oil":
      drawIconBadge(ctx, left, top, size, { fill: "#353b42", stroke: "#13171b" });
      ctx.save();
      ctx.fillStyle = "#f1f4f6";
      ctx.beginPath();
      ctx.moveTo(cx, top + size * 0.2);
      ctx.quadraticCurveTo(left + size * 0.72, top + size * 0.44, cx, top + size * 0.78);
      ctx.quadraticCurveTo(left + size * 0.28, top + size * 0.44, cx, top + size * 0.2);
      ctx.fill();
      ctx.restore();
      return;
    case "ramp":
      drawIconBadge(ctx, left, top, size, { fill: "#b68a50", stroke: "#69451c" });
      drawDirectionArrow(ctx, cx, cy, size * 0.44, feature.dir, "#fff3d6");
      return;
    case "checkpoint":
      drawIconBadge(ctx, left, top, size, { fill: "#f0c23b", stroke: "#936500" });
      {
        const gleam = getCheckpointGleam(timeMs, Number(feature.id ?? 0));
        ctx.save();
        ctx.strokeStyle = `rgba(255, 246, 188, ${0.34 + gleam.pulse * 0.34})`;
        ctx.lineWidth = Math.max(1.6, size * 0.1) + gleam.pulse * Math.max(0.6, size * 0.04);
        ctx.shadowColor = `rgba(255, 233, 120, ${0.26 + gleam.pulse * 0.26})`;
        ctx.shadowBlur = 4 + gleam.pulse * 6;
        ctx.beginPath();
        ctx.roundRect(left + size * 0.05, top + size * 0.05, size * 0.9, size * 0.9, Math.max(3, size * 0.22));
        ctx.stroke();
        ctx.restore();
      }
      ctx.save();
      ctx.strokeStyle = "#312100";
      ctx.lineWidth = Math.max(1.1, size * 0.08);
      ctx.beginPath();
      ctx.moveTo(left + size * 0.28, top + size * 0.2);
      ctx.lineTo(left + size * 0.28, top + size * 0.78);
      ctx.stroke();
      ctx.fillStyle = "#312100";
      ctx.beginPath();
      ctx.moveTo(left + size * 0.3, top + size * 0.22);
      ctx.lineTo(left + size * 0.72, top + size * 0.34);
      ctx.lineTo(left + size * 0.3, top + size * 0.46);
      ctx.closePath();
      ctx.fill();
      ctx.restore();
      drawBadgeText(ctx, String(feature.id ?? ""), left, top, size, {
        color: "#312100",
        bold: true,
        x: left + size * 0.72,
        y: top + size * 0.72
      });
      return;
    case "battery":
      drawIconBadge(ctx, left, top, size, { fill: "#58a463", stroke: "#25572d" });
      ctx.save();
      ctx.strokeStyle = "#f2fff1";
      ctx.lineWidth = Math.max(1.2, size * 0.08);
      ctx.strokeRect(left + size * 0.24, top + size * 0.28, size * 0.46, size * 0.4);
      ctx.fillStyle = "#f2fff1";
      ctx.fillRect(left + size * 0.7, top + size * 0.4, size * 0.08, size * 0.16);
      ctx.fillRect(left + size * 0.38, top + size * 0.38, size * 0.08, size * 0.2);
      ctx.fillRect(left + size * 0.32, top + size * 0.44, size * 0.2, size * 0.08);
      ctx.restore();
      return;
    case "chopShop":
      drawIconBadge(ctx, left, top, size, { fill: "#4d9d6a", stroke: "#1d5a38" });
      drawBadgeText(ctx, "CS", left, top, size, { color: "#f3fff4", bold: true });
      return;
    case "jumpRamp":
      drawIconBadge(ctx, left, top, size, { fill: "#d9a521", stroke: "#7a5608" });
      drawDirectionArrow(ctx, cx, cy, size * 0.62, feature.dir, "#2b1d00");
      return;
    case "pitStop":
      drawIconBadge(ctx, left, top, size, { fill: "#3a6fb0", stroke: "#173a66" });
      drawBadgeText(ctx, "PS", left, top, size, { color: "#ffffff", bold: true });
      return;
    case "mine":
      drawIconBadge(ctx, left, top, size, { fill: "#2a2a2a", stroke: "#b3261e" });
      drawBadgeText(ctx, "M", left, top, size, { color: "#ff7a6e", bold: true });
      return;
    case "spaceBridge": {
      const bridgeColor = getSpaceBridgeColor(feature.id);
      drawIconBadge(ctx, left, top, size, { fill: bridgeColor, stroke: "#1b1b1b" });
      drawBadgeText(ctx, "SB", left, top, size, { color: "#ffffff", bold: true });
      return;
    }
    case "energon":
      drawIconBadge(ctx, left, top, size, { fill: "#c43ea8", stroke: "#5e1250" });
      drawBadgeText(ctx, "E", left, top, size, { color: "#fff0fb", bold: true });
      return;
    case "homingMissile":
      drawIconBadge(ctx, left, top, size, { fill: "#7d2f2f", stroke: "#461414" });
      ctx.save();
      ctx.strokeStyle = "#fff4dc";
      ctx.lineWidth = Math.max(1.2, size * 0.08);
      ctx.beginPath();
      ctx.arc(cx, cy, size * 0.23, 0, Math.PI * 2);
      ctx.stroke();
      ctx.beginPath();
      ctx.moveTo(cx, top + size * 0.16);
      ctx.lineTo(cx, top + size * 0.34);
      ctx.moveTo(cx, top + size * 0.66);
      ctx.lineTo(cx, top + size * 0.84);
      ctx.moveTo(left + size * 0.16, cy);
      ctx.lineTo(left + size * 0.34, cy);
      ctx.moveTo(left + size * 0.66, cy);
      ctx.lineTo(left + size * 0.84, cy);
      ctx.stroke();
      ctx.restore();
      return;
    default:
      drawIconBadge(ctx, left, top, size);
      drawBadgeText(ctx, feature.type.slice(0, 2).toUpperCase(), left, top, size, { color: "#ffffff", bold: true });
  }
}

function getFeatureIconLayer(feature) {
  switch (feature.type) {
    case "water":
    case "oil":
    case "pit":
    case "road":
    case "building":
    case "firePit":
      return "background";
    case "jumpRamp":
      return "middle";
    case "belt":
    case "trapdoor":
    case "gear":
    case "portal":
    case "teleporter":
    case "randomizer":
    case "ramp":
    case "ledge":
      return "middle";
    case "laser":
      return "laser";
    default:
      return "overlay";
  }
}

function getLayerSlots(count, x, y, tileSize, size) {
  const centerX = x + tileSize / 2;
  const centerY = y + tileSize / 2;
  const offset = tileSize * 0.18;

  if (count <= 1) {
    return [{ left: centerX - size / 2, top: centerY - size / 2 }];
  }
  if (count === 2) {
    return [
      { left: centerX - size - offset * 0.25, top: centerY - size / 2 },
      { left: centerX + offset * 0.25, top: centerY - size / 2 }
    ];
  }
  if (count === 3) {
    return [
      { left: centerX - size / 2, top: centerY - size - offset * 0.12 },
      { left: centerX - size - offset * 0.25, top: centerY + offset * 0.15 },
      { left: centerX + offset * 0.25, top: centerY + offset * 0.15 }
    ];
  }
  return [
    { left: centerX - size - offset * 0.2, top: centerY - size - offset * 0.2 },
    { left: centerX + offset * 0.2, top: centerY - size - offset * 0.2 },
    { left: centerX - size - offset * 0.2, top: centerY + offset * 0.2 },
    { left: centerX + offset * 0.2, top: centerY + offset * 0.2 }
  ];
}

// Space bridge colours: the id is the colour name when it is one, otherwise a
// stable pick from a small palette.
const SPACE_BRIDGE_COLORS = {
  red: "#c0392b",
  blue: "#2d6fc4",
  green: "#2f9a52",
  yellow: "#c9a015",
  purple: "#7d3cb5",
  orange: "#d4721c"
};

function getSpaceBridgeColor(id) {
  const key = String(id ?? "").toLowerCase();
  if (SPACE_BRIDGE_COLORS[key]) return SPACE_BRIDGE_COLORS[key];
  const palette = Object.values(SPACE_BRIDGE_COLORS);
  const hash = [...key].reduce((sum, char) => sum + char.charCodeAt(0), 0);
  return palette[hash % palette.length];
}

// Building square: a solid block whose edges are drawn except at doorways.
function drawBuildingFeature(ctx, feature, x, y, tileSize) {
  const doorways = feature.sides || [];
  ctx.save();
  ctx.fillStyle = "rgba(92, 84, 76, 0.78)";
  ctx.fillRect(x + 1, y + 1, tileSize - 2, tileSize - 2);
  const edge = Math.max(2, tileSize * 0.08);
  ctx.fillStyle = "#2c2622";
  for (const side of ["N", "E", "S", "W"]) {
    if (doorways.includes(side)) continue;
    if (side === "N") ctx.fillRect(x, y, tileSize, edge);
    else if (side === "S") ctx.fillRect(x, y + tileSize - edge, tileSize, edge);
    else if (side === "W") ctx.fillRect(x, y, edge, tileSize);
    else ctx.fillRect(x + tileSize - edge, y, edge, tileSize);
  }
  ctx.fillStyle = "#e8c35a";
  for (const side of doorways) {
    const span = tileSize * 0.4;
    const start = (tileSize - span) / 2;
    if (side === "N") ctx.fillRect(x + start, y, span, edge * 0.6);
    else if (side === "S") ctx.fillRect(x + start, y + tileSize - edge * 0.6, span, edge * 0.6);
    else if (side === "W") ctx.fillRect(x, y + start, edge * 0.6, span);
    else if (side === "E") ctx.fillRect(x + tileSize - edge * 0.6, y + start, edge * 0.6, span);
  }
  ctx.restore();
}

function drawBackgroundFeature(ctx, feature, x, y, tileSize) {
  const cx = x + tileSize / 2;
  const cy = y + tileSize / 2;

  switch (feature.type) {
    case "road":
      ctx.save();
      ctx.fillStyle = "rgba(78, 82, 88, 0.62)";
      ctx.fillRect(x + 1, y + 1, tileSize - 2, tileSize - 2);
      ctx.restore();
      drawDirectionArrow(ctx, cx, cy, tileSize * 0.42, feature.dir, "rgba(245, 245, 240, 0.95)");
      if (feature.turn) {
        drawBadgeText(ctx, feature.turn === "left" ? "L" : "R", x + tileSize * 0.62, y + tileSize * 0.04, tileSize * 0.34, {
          color: "#f4d35e",
          bold: true
        });
      }
      return;
    case "building":
      drawBuildingFeature(ctx, feature, x, y, tileSize);
      return;
    case "firePit":
      ctx.save();
      ctx.fillStyle = "rgba(226, 88, 34, 0.55)";
      ctx.beginPath();
      ctx.arc(cx, cy, tileSize * 0.38, 0, Math.PI * 2);
      ctx.fill();
      ctx.fillStyle = "rgba(255, 196, 64, 0.9)";
      ctx.beginPath();
      ctx.moveTo(cx, y + tileSize * 0.26);
      ctx.quadraticCurveTo(x + tileSize * 0.7, cy, cx, y + tileSize * 0.74);
      ctx.quadraticCurveTo(x + tileSize * 0.3, cy, cx, y + tileSize * 0.26);
      ctx.fill();
      ctx.restore();
      return;
    case "water":
      ctx.save();
      ctx.fillStyle = "rgba(90, 169, 214, 0.38)";
      ctx.fillRect(x + 1, y + 1, tileSize - 2, tileSize - 2);
      ctx.strokeStyle = "rgba(238, 249, 255, 0.92)";
      ctx.lineWidth = Math.max(1.1, tileSize * 0.05);
      for (const row of [0.28, 0.48, 0.68]) {
        ctx.beginPath();
        ctx.moveTo(x + tileSize * 0.12, y + tileSize * row);
        ctx.quadraticCurveTo(x + tileSize * 0.28, y + tileSize * (row - 0.08), x + tileSize * 0.44, y + tileSize * row);
        ctx.quadraticCurveTo(x + tileSize * 0.6, y + tileSize * (row + 0.08), x + tileSize * 0.76, y + tileSize * row);
        ctx.quadraticCurveTo(x + tileSize * 0.88, y + tileSize * (row - 0.04), x + tileSize * 0.92, y + tileSize * row);
        ctx.stroke();
      }
      ctx.restore();
      return;
    case "oil":
      ctx.save();
      ctx.fillStyle = "rgba(33, 39, 44, 0.72)";
      ctx.beginPath();
      ctx.ellipse(cx, cy, tileSize * 0.26, tileSize * 0.18, -0.25, 0, Math.PI * 2);
      ctx.fill();
      ctx.fillStyle = "rgba(241, 244, 246, 0.9)";
      ctx.beginPath();
      ctx.moveTo(cx, y + tileSize * 0.22);
      ctx.quadraticCurveTo(x + tileSize * 0.7, y + tileSize * 0.46, cx, y + tileSize * 0.74);
      ctx.quadraticCurveTo(x + tileSize * 0.3, y + tileSize * 0.46, cx, y + tileSize * 0.22);
      ctx.fill();
      ctx.restore();
      return;
    case "pit":
      ctx.save();
      ctx.fillStyle = "rgba(22, 22, 22, 0.22)";
      ctx.fillRect(x + 1, y + 1, tileSize - 2, tileSize - 2);
      ctx.fillStyle = "#0f0f0f";
      ctx.beginPath();
      ctx.ellipse(cx, cy, tileSize * 0.26, tileSize * 0.34, 0, 0, Math.PI * 2);
      ctx.fill();
      ctx.strokeStyle = "rgba(255, 255, 255, 0.16)";
      ctx.lineWidth = Math.max(1, tileSize * 0.04);
      ctx.beginPath();
      ctx.ellipse(cx, cy, tileSize * 0.2, tileSize * 0.27, 0, 0, Math.PI * 2);
      ctx.stroke();
      ctx.restore();
  }
}

// A ledge is listed on its lower square (the wall face exists only there). Draw
// it as a cliff edge: a bar against the border with short teeth pointing down
// into the lower square, so up and down read at a glance.
function drawLedgeFeature(ctx, feature, x, y, tileSize) {
  const barWidth = Math.max(3, tileSize * 0.1);
  const toothLength = tileSize * 0.16;
  const toothCount = 4;
  ctx.save();
  ctx.strokeStyle = "#5b4128";
  ctx.lineCap = "butt";

  for (const side of feature.sides || []) {
    ctx.save();
    // Local frame: the border runs along y = 0 from x = 0 to tileSize, and +y
    // points into the lower (owning) square.
    if (side === "N") {
      ctx.translate(x, y);
    } else if (side === "E") {
      ctx.translate(x + tileSize, y);
      ctx.rotate(Math.PI / 2);
    } else if (side === "S") {
      ctx.translate(x + tileSize, y + tileSize);
      ctx.rotate(Math.PI);
    } else if (side === "W") {
      ctx.translate(x, y + tileSize);
      ctx.rotate(-Math.PI / 2);
    } else {
      ctx.restore();
      continue;
    }

    ctx.lineWidth = barWidth;
    ctx.beginPath();
    ctx.moveTo(0, barWidth / 2);
    ctx.lineTo(tileSize, barWidth / 2);
    ctx.stroke();

    ctx.lineWidth = Math.max(1.5, tileSize * 0.045);
    ctx.beginPath();
    for (let index = 0; index < toothCount; index += 1) {
      const toothX = (tileSize * (index + 0.5)) / toothCount;
      ctx.moveTo(toothX, barWidth);
      ctx.lineTo(toothX, barWidth + toothLength);
    }
    ctx.stroke();
    ctx.restore();
  }

  ctx.restore();
}

function drawRampFeature(ctx, feature, x, y, tileSize) {
  const size = tileSize * 0.34;
  let left = x + (tileSize - size) / 2;
  let top = y + (tileSize - size) / 2;

  if (feature.dir === "N") {
    top = y + 2;
  } else if (feature.dir === "S") {
    top = y + tileSize - size - 2;
  } else if (feature.dir === "E") {
    left = x + tileSize - size - 2;
  } else if (feature.dir === "W") {
    left = x + 2;
  }

  drawIconBadge(ctx, left, top, size, { fill: "#b68a50", stroke: "#69451c" });

  const cx = left + size / 2;
  const cy = top + size / 2;
  ctx.save();
  ctx.translate(cx, cy);
  ctx.rotate(directionToAngle(feature.dir));
  ctx.fillStyle = "#fff3d6";
  ctx.beginPath();
  ctx.moveTo(size * 0.24, 0);
  ctx.lineTo(-size * 0.18, -size * 0.22);
  ctx.lineTo(-size * 0.18, size * 0.22);
  ctx.closePath();
  ctx.fill();
  ctx.fillStyle = "rgba(105, 69, 28, 0.72)";
  ctx.fillRect(-size * 0.22, -size * 0.1, size * 0.12, size * 0.2);
  ctx.restore();
}

// Drawn in a frame rotated to the laser's direction, so diagonal lasers (the
// Robo Rally Dice boards) run corner to corner instead of falling back to East.
function drawLaserFeature(ctx, feature, x, y, tileSize) {
  const beamCount = Math.max(1, Math.min(3, feature.damage ?? 1));
  const inset = tileSize * 0.16;
  const spacing = tileSize * 0.1;
  const offsets = beamCount === 1
    ? [0]
    : beamCount === 2
      ? [-spacing / 2, spacing / 2]
      : [-spacing, 0, spacing];
  const lengthScale = String(feature.dir ?? "").length === 2 ? Math.SQRT2 : 1;
  const halfLength = (tileSize / 2 - inset) * lengthScale;

  ctx.save();
  ctx.translate(x + tileSize / 2, y + tileSize / 2);
  ctx.rotate(directionToAngle(feature.dir));
  ctx.strokeStyle = "rgba(212, 66, 24, 0.96)";
  ctx.lineWidth = Math.max(1.3, tileSize * 0.06);
  ctx.lineCap = "round";
  ctx.fillStyle = "rgba(255, 244, 209, 0.96)";

  offsets.forEach((offset) => {
    ctx.beginPath();
    ctx.moveTo(-halfLength, offset);
    ctx.lineTo(halfLength, offset);
    ctx.stroke();
  });

  const arrowSize = tileSize * 0.12;
  const tip = (tileSize / 2 - inset * 0.55) * lengthScale;
  const base = halfLength - arrowSize;
  ctx.beginPath();
  ctx.moveTo(tip, 0);
  ctx.lineTo(base, -arrowSize);
  ctx.lineTo(base, arrowSize);
  ctx.closePath();
  ctx.fill();
  ctx.restore();
}

function drawTileFeatureIcons(ctx, features, x, y, tileSize) {
  const visibleFeatures = features.filter((feature) => feature.type !== "wall" && feature.type !== "repulsor");
  if (!visibleFeatures.length) {
    return;
  }

  const backgroundFeatures = visibleFeatures.filter((feature) => getFeatureIconLayer(feature) === "background");
  const ledgeFeatures = visibleFeatures.filter((feature) => feature.type === "ledge");
  const rampFeatures = visibleFeatures.filter((feature) => feature.type === "ramp");
  const middleFeatures = visibleFeatures.filter((feature) => {
    const layer = getFeatureIconLayer(feature);
    return layer === "middle" && feature.type !== "ledge" && feature.type !== "ramp";
  });
  const overlayFeatures = visibleFeatures.filter((feature) => getFeatureIconLayer(feature) === "overlay");
  const laserFeatures = visibleFeatures.filter((feature) => getFeatureIconLayer(feature) === "laser");

  backgroundFeatures.forEach((feature) => {
    drawBackgroundFeature(ctx, feature, x, y, tileSize);
  });

  ledgeFeatures.forEach((feature) => {
    drawLedgeFeature(ctx, feature, x, y, tileSize);
  });

  rampFeatures.forEach((feature) => {
    drawRampFeature(ctx, feature, x, y, tileSize);
  });

  const middleSize = middleFeatures.length > 1 ? tileSize * 0.36 : tileSize * 0.5;
  getLayerSlots(Math.min(middleFeatures.length, 4), x, y, tileSize, middleSize)
    .forEach((slot, index) => {
      const feature = middleFeatures[index];
      if (feature) {
        drawFeatureIcon(ctx, feature, slot.left, slot.top, middleSize);
      }
    });

  const overlaySize = overlayFeatures.length > 2 ? tileSize * 0.27 : tileSize * 0.31;
  getLayerSlots(Math.min(overlayFeatures.length, 4), x, y, tileSize, overlaySize)
    .forEach((slot, index) => {
      const feature = overlayFeatures[index];
      if (feature) {
        drawFeatureIcon(ctx, feature, slot.left, slot.top, overlaySize);
      }
    });

  if (overlayFeatures.length > 4) {
    const badgeSize = tileSize * 0.24;
    const left = x + tileSize - badgeSize - 2;
    const top = y + 2;
    drawIconBadge(ctx, left, top, badgeSize, { fill: "#11181d", stroke: "#4a5963" });
    drawBadgeText(ctx, `+${overlayFeatures.length - 4}`, left, top, badgeSize, {
      color: "#ffffff",
      bold: true
    });
  }

  laserFeatures.forEach((feature) => {
    drawLaserFeature(ctx, feature, x, y, tileSize);
  });
}

function drawFeatures(
  ctx,
  tileMap,
  bounds,
  tileSize,
  margin,
  showLabels = true,
  showWalls = true,
  visibleFeatureTypes = null,
  showFeatureIcons = false
) {
  ctx.save();
  ctx.font = "10px monospace";

  for (const tile of tileMap.values()) {
    const px = margin + (tile.x - bounds.minX) * tileSize;
    const py = margin + (tile.y - bounds.minY) * tileSize;
    const filteredFeatures = tile.features.filter((feature) => (
      !visibleFeatureTypes || visibleFeatureTypes.has(feature.type)
    ));

    if (showWalls) {
      filteredFeatures
        .filter((feature) => feature.type === "wall")
        .forEach((feature) => {
          drawWalls(ctx, feature.sides, px, py, tileSize);
        });
      filteredFeatures
        .filter((feature) => feature.type === "repulsor")
        .forEach((feature) => {
          drawWalls(ctx, feature.sides, px, py, tileSize, {
            strokeStyle: "#41d9ff",
            lineWidth: 2
          });
        });
      filteredFeatures
        .filter((feature) => feature.type === "redWall")
        .forEach((feature) => {
          drawWalls(ctx, feature.sides, px, py, tileSize, {
            strokeStyle: "#d72f2f",
            lineWidth: 4
          });
        });
      filteredFeatures
        .filter((feature) => feature.type === "greenWall")
        .forEach((feature) => {
          drawWalls(ctx, feature.sides, px, py, tileSize, {
            strokeStyle: "#36a852",
            lineWidth: 4
          });
        });
    }

    if (showFeatureIcons) {
      drawTileFeatureIcons(
        ctx,
        filteredFeatures.filter((feature) => feature.type !== "redWall" && feature.type !== "greenWall"),
        px,
        py,
        tileSize
      );
      continue;
    }

    if (!showLabels) {
      continue;
    }

    let line = 0;
    for (const feature of filteredFeatures) {
      if (
        feature.type === "wall" ||
        feature.type === "redWall" ||
        feature.type === "greenWall"
      ) {
        continue;
      }

      const label = formatFeatureLabel(feature, { compact: true });

      ctx.fillStyle = "#111";
      ctx.fillText(label, px + 2, py + 11 + line * 10);
      line += 1;
    }
  }

  ctx.restore();
}

function drawBlockedStartCross(ctx, left, top, size) {
  ctx.save();
  ctx.lineCap = "round";
  for (const [width, colour] of [[size * 0.34, "#8c1f17"], [size * 0.22, "rgba(232, 92, 62, 0.96)"]]) {
    ctx.strokeStyle = colour;
    ctx.lineWidth = width;
    ctx.beginPath();
    ctx.moveTo(left, top);
    ctx.lineTo(left + size, top + size);
    ctx.moveTo(left + size, top);
    ctx.lineTo(left, top + size);
    ctx.stroke();
  }
  ctx.restore();
}

// Energon squares (one Energy cube each at setup): the orange square that marks
// a cube on the table.
function drawEnergonCubes(ctx, overlayPlacements, pieces, bounds, tileSize, margin) {
  ctx.save();
  for (const placement of overlayPlacements || []) {
    if (!pieces[placement.pieceId]?.cube) continue;
    const px = margin + (placement.x - bounds.minX) * tileSize;
    const py = margin + (placement.y - bounds.minY) * tileSize;
    const size = tileSize * 0.46;
    const left = px + (tileSize - size) / 2;
    const top = py + (tileSize - size) / 2;
    ctx.fillStyle = "rgba(232, 92, 62, 0.9)";
    ctx.fillRect(left, top, size, size);
    ctx.strokeStyle = "#8c1f17";
    ctx.lineWidth = 1.8;
    ctx.strokeRect(left, top, size, size);
  }
  ctx.restore();
}

function drawStarts(
  ctx,
  starts,
  bounds,
  tileSize,
  margin,
  unusableStartIndices = new Set(),
  showFacing = true,
  visibleFeatureTypes = null,
  showAllStartMarkers = false,
  startLabels = [],
  selectedStartIndices = new Set(),
  startEnergyCosts = [],
  startLateEnergyCosts = [],
  startEarlyUnavailable = [],
  startLateUnavailable = [],
  startEnergyIsSubsidy = false,
  noDockStarts = false,
  hideUnusableStarts = false,
  showPlayableStartMarkers = false,
  startEnergyDirections = [],
  blockedStartsAsCross = false
) {
  if (visibleFeatureTypes && !visibleFeatureTypes.has("start")) {
    return;
  }

  ctx.save();

  starts.forEach((s, index) => {
    if (hideUnusableStarts && unusableStartIndices.has(index)) {
      return;
    }
    const px = margin + (s.x - bounds.minX) * tileSize;
    const py = margin + (s.y - bounds.minY) * tileSize;
    const badgeSize = tileSize * 0.46;
    const badgeLeft = px + (tileSize - badgeSize) / 2;
    const badgeTop = py + (tileSize - badgeSize) / 2;
    const badgeCenterX = badgeLeft + badgeSize / 2;
    const badgeCenterY = badgeTop + badgeSize / 2;

    const rawEnergyCost = startEnergyCosts[index];
    const energyCost = Number(rawEnergyCost);
    const hasEnergyCost = rawEnergyCost !== null && rawEnergyCost !== undefined && Number.isFinite(energyCost);
    const rawLateEnergyCost = startLateEnergyCosts[index];
    const lateEnergyCost = Number(rawLateEnergyCost);
    const earlyUnavailable = Boolean(startEarlyUnavailable[index]);
    const lateUnavailable = Boolean(startLateUnavailable[index]);
    const hasDistinctLateEnergyCost = (
      rawLateEnergyCost !== null &&
      rawLateEnergyCost !== undefined &&
      Number.isFinite(lateEnergyCost) &&
      lateEnergyCost !== energyCost
    );
    const hasSecondaryCostDisplay = earlyUnavailable || lateUnavailable || hasDistinctLateEnergyCost;
    // Signed start pricing (Pay to Win and Subsidized Starts together): each
    // start has its own direction; "−n" pays, "+n" receives, colours follow.
    const energyDirection = startEnergyDirections[index] ?? null;
    const startReceivesEnergy = energyDirection ? energyDirection === "subsidy" : startEnergyIsSubsidy;
    const formatEnergyValue = (value) => {
      if (!energyDirection && startEnergyIsSubsidy) return `+${value}`;
      if (Number(value) === 0) return "0";
      // Pay to Win alone has no per-start direction: every price is a payment.
      if (!energyDirection) return `−${value}`;
      return energyDirection === "subsidy" ? `+${value}` : `\u2212${value}`;
    };
    const energyCostLabel = hasEnergyCost
      ? earlyUnavailable && lateUnavailable
        ? "—/—"
        : earlyUnavailable
          ? Number.isFinite(lateEnergyCost) ? `—/${formatEnergyValue(lateEnergyCost)}` : "—"
          : lateUnavailable
            ? `${formatEnergyValue(energyCost)}/—`
            : hasDistinctLateEnergyCost
              ? `${formatEnergyValue(energyCost)}/${formatEnergyValue(lateEnergyCost)}`
              : formatEnergyValue(energyCost)
      : "";
    const explicitStartLabel = startLabels[index];
    const hasExplicitStartLabel = explicitStartLabel !== null && explicitStartLabel !== undefined && explicitStartLabel !== "";
    const startIsUnusable = unusableStartIndices.has(index);
    const devPayToWinStart = hasEnergyCost && hasExplicitStartLabel && !startIsUnusable;

    if (startIsUnusable && blockedStartsAsCross) {
      // Energon courses: the orange square marks an Energon cube, so a blocked
      // start is an orange X (it still takes a cube at setup).
      drawBlockedStartCross(ctx, badgeLeft, badgeTop, badgeSize);
    } else if (startIsUnusable) {
      // Unusable/pruned starts stay red squares in every view.
      ctx.fillStyle = "rgba(232, 92, 62, 0.9)";
      ctx.fillRect(badgeLeft, badgeTop, badgeSize, badgeSize);
      ctx.strokeStyle = "#8c1f17";
      ctx.lineWidth = 1.8;
      ctx.strokeRect(badgeLeft, badgeTop, badgeSize, badgeSize);
    } else if (devPayToWinStart) {
      // In dev view, a Pay to Win starting space is a blue circle carrying
      // the normal start-space number. Its energy price is drawn separately.
      ctx.fillStyle = "rgba(52, 120, 246, 0.9)";
      ctx.strokeStyle = "#113a78";
      ctx.lineWidth = 1.25;
      ctx.beginPath();
      ctx.arc(badgeCenterX, badgeCenterY, badgeSize / 2, 0, Math.PI * 2);
      ctx.fill();
      ctx.stroke();
    } else if (hasEnergyCost) {
      // Pay to Win remains green; Subsidized Starts uses light blue so the two
      // inverse setup mechanisms are visually distinct at a glance.
      ctx.fillStyle = startReceivesEnergy
        ? "rgba(91, 169, 214, 0.94)"
        : "rgba(21, 132, 86, 0.92)";
      ctx.fillRect(badgeLeft, badgeTop, badgeSize, badgeSize);
      ctx.strokeStyle = startReceivesEnergy ? "#245b7b" : "#0c4f35";
      ctx.lineWidth = 1.35;
      ctx.strokeRect(badgeLeft, badgeTop, badgeSize, badgeSize);
    } else if (noDockStarts || (showPlayableStartMarkers && !showAllStartMarkers)) {
      // Player-facing available starts are white circles: dockless setups,
      // and dock starts in icon view (photos have them printed on the dock).
      ctx.fillStyle = "rgba(255, 255, 255, 0.96)";
      ctx.strokeStyle = "#111111";
      ctx.lineWidth = 1.8;
      ctx.beginPath();
      ctx.arc(badgeCenterX, badgeCenterY, badgeSize / 2, 0, Math.PI * 2);
      ctx.fill();
      ctx.stroke();
    } else if (showAllStartMarkers) {
      // Keep the existing non-Pay-to-Win dev start marker appearance.
      ctx.fillStyle = "rgba(52, 120, 246, 0.9)";
      ctx.beginPath();
      ctx.roundRect(badgeLeft, badgeTop, badgeSize, badgeSize, 8);
      ctx.fill();
      ctx.strokeStyle = "#113a78";
      ctx.lineWidth = 1.25;
      ctx.stroke();
    }

    if (selectedStartIndices.has(index) && !startIsUnusable) {
      ctx.save();
      ctx.strokeStyle = "#ffd43b";
      ctx.lineWidth = 4;
      ctx.beginPath();
      ctx.arc(badgeCenterX, badgeCenterY, badgeSize * 0.68, 0, Math.PI * 2);
      ctx.stroke();
      ctx.restore();
    }

    const startLabel = hasExplicitStartLabel
      ? explicitStartLabel
      : hasEnergyCost && !startIsUnusable
        ? energyCostLabel
        : showAllStartMarkers && !startIsUnusable
          ? "S"
          : "";

    if (startLabel) {
      ctx.fillStyle = (noDockStarts || showPlayableStartMarkers) && !hasEnergyCost && !startIsUnusable
        ? "#111111"
        : "#ffffff";
      ctx.font = hasEnergyCost && !hasExplicitStartLabel && hasSecondaryCostDisplay
        ? "bold 9px sans-serif"
        : "bold 12px sans-serif";
      ctx.textAlign = "center";
      ctx.textBaseline = "middle";
      ctx.fillText(String(startLabel), badgeCenterX, badgeCenterY + 0.5);
      ctx.textAlign = "start";
      ctx.textBaseline = "alphabetic";
    }

    if (devPayToWinStart) {
      // In dev view, keep the normal start as a blue circle and draw the
      // Energy adjustment separately: green for P2W, light blue for subsidy.
      const costSize = tileSize * 0.32;
      const costLeft = px + tileSize - costSize - 3;
      const costTop = py + 3;

      ctx.fillStyle = startReceivesEnergy
        ? "rgba(91, 169, 214, 0.97)"
        : "rgba(21, 132, 86, 0.96)";
      ctx.fillRect(costLeft, costTop, costSize, costSize);
      ctx.strokeStyle = startReceivesEnergy ? "#245b7b" : "#0c4f35";
      ctx.lineWidth = 1.2;
      ctx.strokeRect(costLeft, costTop, costSize, costSize);

      ctx.fillStyle = "#ffffff";
      ctx.font = hasSecondaryCostDisplay ? "bold 7px sans-serif" : "bold 9px sans-serif";
      ctx.textAlign = "center";
      ctx.textBaseline = "middle";
      ctx.fillText(energyCostLabel, costLeft + costSize / 2, costTop + costSize / 2 + 0.5);
      ctx.textAlign = "start";
      ctx.textBaseline = "alphabetic";
    }

    if (showFacing) {
      ctx.fillStyle = "#1f1815";
      ctx.font = "10px sans-serif";
      ctx.fillText(s.facing ?? "", px + 2, py + tileSize - 4);
    }
  });

  ctx.restore();
}

function drawGoals(ctx, goals, bounds, tileSize, margin) {
  for (const [index, goal] of (goals || []).entries()) {
    const left = margin + (goal.x - bounds.minX) * tileSize;
    const top = margin + (goal.y - bounds.minY) * tileSize;
    const py = top + tileSize / 2;

    ctx.save();
    const gleam = getCheckpointGleam(performance.now(), index + 1);
    ctx.fillStyle = "#fff06a";
    ctx.strokeStyle = "#b98500";
    ctx.lineWidth = 2;
    ctx.shadowColor = "rgba(255, 226, 92, 0.72)";
    ctx.shadowBlur = 10 + gleam.pulse * 10;
    ctx.beginPath();
    ctx.moveTo(left + tileSize * 0.26, top + tileSize * 0.22);
    ctx.lineTo(left + tileSize * 0.26, top + tileSize * 0.78);
    ctx.lineTo(left + tileSize * 0.84, py);
    ctx.closePath();
    ctx.fill();
    ctx.stroke();
    ctx.save();
    ctx.strokeStyle = `rgba(255, 248, 198, ${0.38 + gleam.pulse * 0.34})`;
    ctx.lineWidth = 1.8 + gleam.pulse * 2.2;
    ctx.shadowColor = `rgba(255, 240, 150, ${0.24 + gleam.pulse * 0.26})`;
    ctx.shadowBlur = 3 + gleam.pulse * 8;
    ctx.beginPath();
    ctx.moveTo(left + tileSize * 0.3, top + tileSize * 0.25);
    ctx.lineTo(left + tileSize * 0.3, top + tileSize * 0.75);
    ctx.lineTo(left + tileSize * 0.78, py);
    ctx.closePath();
    ctx.stroke();
    ctx.restore();
    ctx.fillStyle = "#111";
    ctx.font = "bold 12px sans-serif";
    ctx.fillText(String(index + 1), left + tileSize * 0.4, py + 4);
    ctx.restore();
  }
}

function drawMovingTargetPaths(ctx, timelines = [], bounds, tileSize, margin, options = {}) {
  const active = (timelines || []).filter((timeline) => (
    timeline?.positions?.length > 1 || timeline?.displayPositions?.length > 1
  ));
  if (!active.length) {
    return;
  }

  const showDetails = Boolean(options.showDetails);
  if (!showDetails) {
    return;
  }

  ctx.save();
  ctx.lineCap = "round";
  ctx.lineJoin = "round";

  for (const timeline of active) {
    const displayPositions = timeline.displayPositions?.length
      ? timeline.displayPositions
      : timeline.positions || [];
    const timedPositions = timeline.positions || [];

    if (showDetails && timedPositions.length > 1) {
      ctx.strokeStyle = "rgba(43, 122, 214, 0.42)";
      ctx.lineWidth = 3;
      ctx.setLineDash([5, 5]);
      ctx.beginPath();
      timedPositions.forEach((point, index) => {
        const px = margin + (point.x - bounds.minX) * tileSize + tileSize / 2;
        const py = margin + (point.y - bounds.minY) * tileSize + tileSize / 2;
        if (index === 0) {
          ctx.moveTo(px, py);
        } else {
          ctx.lineTo(px, py);
        }
      });
      ctx.stroke();
      ctx.setLineDash([]);
    }

    displayPositions.forEach((point, index) => {
      const cx = margin + (point.x - bounds.minX) * tileSize + tileSize / 2;
      const cy = margin + (point.y - bounds.minY) * tileSize + tileSize / 2;
      const radius = tileSize * 0.18;
      ctx.fillStyle = "rgba(255, 255, 255, 0.92)";
      ctx.strokeStyle = "rgba(18, 63, 122, 0.92)";
      ctx.lineWidth = 1.7;
      ctx.beginPath();
      ctx.arc(cx, cy, radius, 0, Math.PI * 2);
      ctx.fill();
      ctx.stroke();

      ctx.fillStyle = "#123f7a";
      ctx.font = "bold 9px sans-serif";
      ctx.textAlign = "center";
      ctx.textBaseline = "middle";
      ctx.fillText(String(index + 1), cx, cy);
    });
  }

  ctx.restore();
}
function drawReentryMarkers(ctx, markers, bounds, tileSize, margin) {
  for (const marker of markers || []) {
    const left = margin + (marker.x - bounds.minX) * tileSize;
    const top = margin + (marker.y - bounds.minY) * tileSize;
    const badgeHeight = tileSize * 0.34;
    const label = marker.label ?? "R";

    ctx.save();
    ctx.font = "bold 9px sans-serif";
    const textWidth = ctx.measureText(label).width;
    const badgeWidth = Math.max(tileSize * 0.5, textWidth + 8);
    ctx.fillStyle = "rgba(43, 122, 214, 0.96)";
    ctx.strokeStyle = "#123f7a";
    ctx.lineWidth = 1.5;
    ctx.beginPath();
    ctx.roundRect(left + tileSize - badgeWidth - 3, top + 3, badgeWidth, badgeHeight, 7);
    ctx.fill();
    ctx.stroke();

    ctx.fillStyle = "#ffffff";
    ctx.fillText(
      label,
      left + tileSize - badgeWidth + 2,
      top + 3 + badgeHeight * 0.72
    );
    ctx.restore();
  }
}

function drawVirtualBotEntry(ctx, entry, bounds, tileSize, margin, showFacing = false) {
  if (!entry) return;

  const left = margin + (entry.x - bounds.minX) * tileSize;
  const top = margin + (entry.y - bounds.minY) * tileSize;
  const size = tileSize * 0.46;
  const inset = (tileSize - size) / 2;

  ctx.save();
  // Match the player-facing No Docks start marker: Virtual Bots now use a
  // shared starting space rather than borrowing the board's reboot token.
  ctx.fillStyle = "rgba(255, 255, 255, 0.96)";
  ctx.strokeStyle = "#111111";
  ctx.lineWidth = 1.8;
  ctx.beginPath();
  ctx.arc(left + tileSize / 2, top + tileSize / 2, size / 2, 0, Math.PI * 2);
  ctx.fill();
  ctx.stroke();

  if (showFacing && entry.dir) {
    ctx.fillStyle = "#1f1815";
    ctx.font = "10px sans-serif";
    ctx.fillText(entry.dir, left + 2, top + tileSize - 4);
  }

  ctx.restore();
}

function drawRebootTokens(ctx, rebootTokens, bounds, tileSize, margin) {
  for (const token of rebootTokens || []) {
    const left = margin + (token.x - bounds.minX) * tileSize;
    const top = margin + (token.y - bounds.minY) * tileSize;
    const size = tileSize * 0.72;
    const inset = (tileSize - size) / 2;
    const cx = left + tileSize / 2;
    const cy = top + tileSize / 2;

    ctx.save();
    ctx.fillStyle = "#73c53d";
    ctx.strokeStyle = "#2f7e1c";
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.roundRect(left + inset, top + inset, size, size, 10);
    ctx.fill();
    ctx.stroke();

    ctx.translate(cx, cy);
    const rotation = {
      N: 0,
      E: Math.PI / 2,
      S: Math.PI,
      W: -Math.PI / 2
    }[token.dir] ?? 0;
    ctx.rotate(rotation);

    ctx.fillStyle = "rgba(255,255,255,0.96)";
    ctx.beginPath();
    ctx.moveTo(0, -tileSize * 0.23);
    ctx.lineTo(tileSize * 0.14, -tileSize * 0.02);
    ctx.lineTo(tileSize * 0.06, -tileSize * 0.02);
    ctx.lineTo(tileSize * 0.06, tileSize * 0.2);
    ctx.lineTo(-tileSize * 0.06, tileSize * 0.2);
    ctx.lineTo(-tileSize * 0.06, -tileSize * 0.02);
    ctx.lineTo(-tileSize * 0.14, -tileSize * 0.02);
    ctx.closePath();
    ctx.fill();
    ctx.restore();
  }
}

function drawRoutes(ctx, analysis, bounds, tileSize, margin, options = {}) {
  if (!analysis) return;

  const palette = ["#0d6efd", "#198754", "#dc3545", "#6f42c1", "#fd7e14", "#20c997"];

  ctx.save();
  ctx.lineCap = "round";
  ctx.lineJoin = "round";

  const routeEntries = Array.isArray(analysis.routes)
    ? analysis.routes.map((route, index) => ({
        index: route.startIndex ?? route.traceIndex ?? index,
        route
      }))
    : analysis.starts
      .filter((startAnalysis) => startAnalysis.routes.length)
      .map((startAnalysis) => ({
        index: startAnalysis.index,
        route: startAnalysis.selectedRoute ?? startAnalysis.routes[0]
      }));

  for (const entry of routeEntries) {
    const color = palette[entry.index % palette.length];
    const selectedRoute = entry.route;

    ctx.strokeStyle = color;
    ctx.lineWidth = 4;
    ctx.beginPath();

    selectedRoute.path.forEach((point, index) => {
      const px = margin + (point.x - bounds.minX) * tileSize + tileSize / 2;
      const py = margin + (point.y - bounds.minY) * tileSize + tileSize / 2;

      if (index === 0 || point.jump) {
        ctx.moveTo(px, py);
      } else {
        ctx.lineTo(px, py);
      }
    });

    ctx.stroke();

    ctx.fillStyle = color;
    ctx.font = "11px monospace";
    selectedRoute.transitions.forEach((transition) => {
      const label = `${transition.action[0]}:${transition.to.facing ?? ""}`;
      const px = margin + (transition.to.x - bounds.minX) * tileSize + 3;
      const py = margin + (transition.to.y - bounds.minY) * tileSize + tileSize - 6;
      ctx.fillText(label, px, py);
    });

    if (options.showMovingTargetHits && selectedRoute.hitTarget && selectedRoute.movingTarget) {
      const hx = margin + (selectedRoute.hitTarget.x - bounds.minX) * tileSize + tileSize / 2;
      const hy = margin + (selectedRoute.hitTarget.y - bounds.minY) * tileSize + tileSize / 2;
      ctx.save();
      ctx.strokeStyle = color;
      ctx.fillStyle = "rgba(255, 255, 255, 0.92)";
      ctx.lineWidth = 2.5;
      ctx.beginPath();
      ctx.arc(hx, hy, tileSize * 0.28, 0, Math.PI * 2);
      ctx.fill();
      ctx.stroke();
      ctx.fillStyle = color;
      ctx.font = "bold 10px sans-serif";
      ctx.textAlign = "center";
      ctx.textBaseline = "middle";
      ctx.fillText(
        selectedRoute.movingTarget.space
          ? String(selectedRoute.movingTarget.space)
          : `H${selectedRoute.movingTarget.checkpointId ?? ""}`,
        hx,
        hy
      );
      ctx.restore();
    }
  }

  ctx.restore();
}

function drawBoardEdgeOutline(ctx, footprints, bounds, tileSize, margin, color = "#f2c230") {
  const footprintTiles = buildOutlineFootprintTiles(footprints);
  const boundaryRuns = groupBoundaryRuns(getBoundaryEdges(footprintTiles));

  if (!boundaryRuns.length) {
    return;
  }

  ctx.save();
  ctx.strokeStyle = color;
  ctx.lineWidth = 5;

  for (const run of boundaryRuns) {
    ctx.beginPath();

    if (run.orientation === "horizontal") {
      const y = margin + (run.line - bounds.minY) * tileSize;
      const startX = margin + (run.start - bounds.minX) * tileSize;
      const endX = margin + (run.end - bounds.minX) * tileSize;
      ctx.moveTo(startX, y);
      ctx.lineTo(endX, y);
    } else {
      const x = margin + (run.line - bounds.minX) * tileSize;
      const startY = margin + (run.start - bounds.minY) * tileSize;
      const endY = margin + (run.end - bounds.minY) * tileSize;
      ctx.moveTo(x, startY);
      ctx.lineTo(x, endY);
    }

    ctx.stroke();
  }

  ctx.restore();
}

function drawPieceImages(ctx, placements, pieces, imageMap, bounds, tileSize, margin) {
  for (const placement of placements) {
    const piece = pieces[placement.pieceId];
    const img = imageMap[piece.id];
    if (!img) continue;

    const drawX = margin + (placement.x - bounds.minX) * tileSize;
    const drawY = margin + (placement.y - bounds.minY) * tileSize;

    ctx.save();
    ctx.translate(drawX, drawY);

    const wTiles = piece.width;
    const hTiles = piece.height;
    const drawW = wTiles * tileSize;
    const drawH = hTiles * tileSize;
    const shouldMaskToTiles = isMiniOverlayPiece(piece) && (piece.tiles || []).length;

    if (placement.rotation === 0) {
      if (shouldMaskToTiles) {
        ctx.beginPath();
        for (const tile of piece.tiles) {
          ctx.rect(tile.x * tileSize, tile.y * tileSize, tileSize, tileSize);
        }
        ctx.clip();
      }
      ctx.drawImage(img, 0, 0, drawW, drawH);
    } else {
      const rot = placement.rotation * Math.PI / 180;

      if (placement.rotation === 90) {
        ctx.translate(hTiles * tileSize, 0);
      } else if (placement.rotation === 180) {
        ctx.translate(wTiles * tileSize, hTiles * tileSize);
      } else if (placement.rotation === 270) {
        ctx.translate(0, wTiles * tileSize);
      }

      ctx.rotate(rot);
      if (shouldMaskToTiles) {
        ctx.beginPath();
        for (const tile of piece.tiles) {
          ctx.rect(tile.x * tileSize, tile.y * tileSize, tileSize, tileSize);
        }
        ctx.clip();
      }
      ctx.drawImage(img, 0, 0, drawW, drawH);
    }

    ctx.restore();
  }
}

export function render(canvas, pieces, imageMap = {}, options = {}) {
  const ctx = canvas.getContext("2d", { willReadFrequently: true });
  const placements = options.placements || [
    { pieceId: "cactus", x: 5, y: 5, rotation: 0 },
    { pieceId: "docking-bay-a", x: 2, y: 5, rotation: 0 }
  ];
  const resolved = buildResolvedMap(placements, pieces);
  const tileMap = options.tileMap ?? resolved.tileMap;
  const starts = options.starts ?? resolved.starts;
  const footprints = resolved.footprints;
  const overlayPlacements = placements.filter((placement) => placement.overlay);
  const boardCount = placements.filter((placement) => {
    const piece = pieces[placement.pieceId];
    return piece?.kind !== "dock" && !placement.overlay;
  }).length;
  const movingTargetPoints = (options.movingTargetTimelines || [])
    .flatMap((timeline) => [
      ...(timeline?.positions || []),
      ...(timeline?.displayPositions || [])
    ]);
  const bounds = getBounds(
    footprints,
    starts,
    [...(options.goals || (options.goal ? [options.goal] : [])), ...movingTargetPoints]
  );
  const unusableStartIndices = new Set(options.unusableStartIndices || []);
  const showBoardLabels = options.showBoardLabels ?? true;
  const showStartFacing = options.showStartFacing ?? true;
  const showWalls = options.showWalls ?? true;
  const showPieceImages = options.showPieceImages ?? true;
  const showFootprints = options.showFootprints ?? true;
  const showFeatureIcons = options.showFeatureIcons ?? false;
  const showAllStartMarkers = options.showAllStartMarkers ?? (showFeatureIcons || !showPieceImages);
  const startLabels = options.startLabels ?? [];
  const selectedStartIndices = new Set(options.selectedStartIndices ?? []);
  const startEnergyCosts = options.startEnergyCosts ?? [];
  const startLateEnergyCosts = options.startLateEnergyCosts ?? [];
  const startEarlyUnavailable = options.startEarlyUnavailable ?? [];
  const startLateUnavailable = options.startLateUnavailable ?? [];
  const startEnergyIsSubsidy = Boolean(options.startEnergyIsSubsidy);
  const startEnergyDirections = options.startEnergyDirections ?? [];
  const noDockStarts = Boolean(options.noDockStarts);
  const hideUnusableStarts = Boolean(options.hideUnusableStarts);
  const showPlayableStartMarkers = Boolean(options.showPlayableStartMarkers);
  const edgeOutlineColor = options.edgeOutlineColor ?? null;
  const visibleFeatureTypes = options.visibleFeatureTypes
    ? new Set(options.visibleFeatureTypes)
    : null;

  const tileSize = 40;
  const margin = 30;

  const gridWidth = bounds.maxX - bounds.minX + 1;
  const gridHeight = bounds.maxY - bounds.minY + 1;
  canvas.__roborallyRenderState = { bounds, tileSize, margin };

  canvas.width = gridWidth * tileSize + margin * 2;
  canvas.height = gridHeight * tileSize + margin * 2;

  ctx.clearRect(0, 0, canvas.width, canvas.height);

  ctx.fillStyle = "#ffffff";
  ctx.fillRect(0, 0, canvas.width, canvas.height);

  if (showPieceImages) {
    drawPieceImages(ctx, placements, pieces, imageMap, bounds, tileSize, margin);
  }
  drawOverlayGlows(ctx, overlayPlacements, pieces, bounds, tileSize, margin, boardCount);
  if (showFootprints) {
    drawFootprints(ctx, footprints, pieces, bounds, tileSize, margin);
  }
  drawGrid(ctx, bounds, tileSize, margin);
  drawFeatures(ctx, tileMap, bounds, tileSize, margin, showBoardLabels, showWalls, visibleFeatureTypes, showFeatureIcons);
  drawEnergonCubes(ctx, overlayPlacements, pieces, bounds, tileSize, margin);
  drawStarts(
    ctx,
    starts,
    bounds,
    tileSize,
    margin,
    unusableStartIndices,
    showStartFacing,
    visibleFeatureTypes,
    showAllStartMarkers,
    startLabels,
    selectedStartIndices,
    startEnergyCosts,
    startLateEnergyCosts,
    startEarlyUnavailable,
    startLateUnavailable,
    startEnergyIsSubsidy,
    noDockStarts,
    hideUnusableStarts,
    showPlayableStartMarkers,
    startEnergyDirections,
    overlayPlacements.some((placement) => pieces[placement.pieceId]?.cube)
  );
  drawRebootTokens(ctx, options.rebootTokens || [], bounds, tileSize, margin);
  drawVirtualBotEntry(ctx, options.virtualBotEntry || null, bounds, tileSize, margin, showStartFacing);
  drawMovingTargetPaths(ctx, options.movingTargetTimelines || [], bounds, tileSize, margin, {
    showDetails: options.showMovingTargetDetails
  });
  drawRoutes(ctx, options.analysis, bounds, tileSize, margin, {
    showMovingTargetHits: options.showMovingTargetHits
  });
  const renderedGoals = options.goals || (options.goal ? [options.goal] : []);
  drawGoals(ctx, renderedGoals, bounds, tileSize, margin);
  drawReentryMarkers(ctx, options.reentryMarkers || [], bounds, tileSize, margin);
  if (edgeOutlineColor) {
    drawBoardEdgeOutline(ctx, footprints, bounds, tileSize, margin, edgeOutlineColor);
  }
  if (options.highlightMapFeatures) {
    const fixedStarts = noDockStarts
      ? starts.filter((start, index) => !unusableStartIndices.has(index))
      : [];
    drawFeatureFocusShade(
      ctx,
      renderedGoals,
      overlayPlacements,
      pieces,
      bounds,
      tileSize,
      margin,
      boardCount,
      [
        ...(options.rebootTokens || []),
        ...fixedStarts,
        ...(options.virtualBotEntry ? [options.virtualBotEntry] : [])
      ]
    );
    // Redraw checkpoints after the shade so the flag and its glow remain fully
    // bright. Everything else stays visible underneath the dimmed board.
    drawGoals(ctx, renderedGoals, bounds, tileSize, margin);
  }
}
