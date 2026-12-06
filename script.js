"use strict";

(() => {
  const canvas = document.querySelector("#game-canvas");
  const ctx = canvas.getContext("2d");
  const screens = [...document.querySelectorAll("[data-screen]")];
  const message = document.querySelector("#game-message");
  const routes = [
    { name: "CITY DRIZZLE", distance: 600, speed: 184, spawnEvery: 1.15 },
    { name: "MARKET RUSH", distance: 900, speed: 210, spawnEvery: 0.94 },
    { name: "HILLTOP HOME", distance: 1200, speed: 235, spawnEvery: 0.78 },
  ];
  const game = {
    state: "menu",
    route: routes[0],
    routeIndex: 0,
    player: { x: 80, y: 0, width: 34, height: 58, velocityY: 0, grounded: true, facing: 1, walkTime: 0, interactTime: 0, invulnerable: 0 },
    hazards: [],
    stars: [],
    switches: [],
    rain: [],
    cameraX: 0,
    worldLength: 0,
    distance: 0,
    score: 0,
    bumps: 3,
    spawnClock: 0,
    starClock: 0,
    roadOffset: 0,
    worldTime: 0,
    lastTime: 0,
    keys: new Set(),
    touchDirection: 0,
    shake: 0,
    jumpRequested: false,
    interactRequested: false,
  };

  const GROUND_Y = 486;
  const $ = (selector) => document.querySelector(selector);
  const clamp = (value, min, max) => Math.min(max, Math.max(min, value));
  const random = (min, max) => min + Math.random() * (max - min);

  function setState(nextState) {
    game.state = nextState;
    const activeScreen = nextState === "menu" ? "menu"
      : nextState === "levels" ? "levels"
        : nextState === "instructions" ? "instructions" : "game";
    screens.forEach((screen) => { screen.hidden = screen.dataset.screen !== activeScreen; });
    message.hidden = !["paused", "gameover", "complete"].includes(nextState);
    if (activeScreen === "game" && nextState === "playing") {
      requestAnimationFrame(() => drawGame(0));
    }
    if (["paused", "gameover", "complete"].includes(nextState)) game.lastTime = 0;
  }

  function startRoute(index) {
    game.routeIndex = clamp(index, 0, routes.length - 1);
    game.route = routes[game.routeIndex];
    game.worldLength = game.route.distance * 3.2;
    game.cameraX = 0;
    game.player.x = 80;
    game.player.y = GROUND_Y - game.player.height;
    game.player.velocityY = 0;
    game.player.grounded = true;
    game.player.walkTime = 0;
    game.player.interactTime = 0;
    game.player.invulnerable = 0;
    game.hazards = [];
    game.stars = [];
    game.switches = [0.24, 0.51, 0.76].map((progress, switchIndex) => ({
      x: game.worldLength * progress,
      activated: false,
      gateX: game.worldLength * progress + 110,
      index: switchIndex,
    }));
    game.distance = 0;
    game.score = 0;
    game.bumps = 3;
    game.spawnClock = 0.5;
    game.starClock = 1.7;
    game.roadOffset = 0;
    game.worldTime = 0;
    game.shake = 0;
    game.jumpRequested = false;
    game.interactRequested = false;
    buildLevel();
    updateHud();
    $("#hud-route-name").textContent = game.route.name;
    $("#hud-target").textContent = game.route.distance;
    setState("playing");
  }

  function updateHud() {
    const travelled = Math.min(game.route.distance, Math.floor(game.distance));
    $("#hud-distance").textContent = travelled;
    $("#hud-score").textContent = String(game.score).padStart(4, "0");
    $("#hud-hearts").textContent = `${"♥ ".repeat(game.bumps)}${"♡ ".repeat(3 - game.bumps)}`.trim();
    $("#hud-hearts").setAttribute("aria-label", `${game.bumps} bumps remaining`);
    $("#progress-fill").style.width = `${Math.min(100, (travelled / game.route.distance) * 100)}%`;
    $("#hud-switches").textContent = `${game.switches.filter((mechanism) => mechanism.activated).length} / ${game.switches.length}`;
  }

  function showResult(won) {
    $("#message-eyebrow").textContent = won ? "MADE IT HOME" : "A LITTLE DETOUR";
    $("#message-title").innerHTML = won ? "Home, sweet home<span>.</span>" : "The road got bumpy<span>.</span>";
    $("#message-copy").textContent = won
      ? `You powered all three commutators and made it through ${game.route.name.toLowerCase()}. Your score: ${game.score}.`
      : `You reached ${Math.floor(game.distance)} metres and found ${game.score} good things. Fancy another try?`;
    $("[data-action='resume']").hidden = true;
    setState(won ? "complete" : "gameover");
    $("#announcer").textContent = won ? "Route complete. You made it home." : "Ride over. You ran out of bumps.";
  }

  function pauseGame() {
    if (game.state !== "playing") return;
    $("#message-eyebrow").textContent = "JUST A LITTLE BREAK";
    $("#message-title").innerHTML = "Take a breather<span>.</span>";
    $("#message-copy").textContent = "The rain will wait. Your route is right where you left it.";
    $("[data-action='resume']").hidden = false;
    setState("paused");
  }

  function handleAction(action) {
    if (action === "home") {
      $("[data-action='resume']").hidden = false;
      setState("menu");
    } else if (action === "levels") {
      $("[data-action='resume']").hidden = false;
      setState("levels");
    } else if (action === "instructions") {
      setState("instructions");
    } else if (action === "pause") {
      pauseGame();
    } else if (action === "resume") {
      if (game.state === "paused") setState("playing");
    } else if (action === "restart") {
      startRoute(game.routeIndex);
    }
  }

  function roundRect(context, x, y, width, height, radius) {
    const r = Math.min(radius, width / 2, height / 2);
    context.beginPath();
    context.moveTo(x + r, y);
    context.arcTo(x + width, y, x + width, y + height, r);
    context.arcTo(x + width, y + height, x, y + height, r);
    context.arcTo(x, y + height, x, y, r);
    context.arcTo(x, y, x + width, y, r);
    context.closePath();
  }

  function seedRain() {
    game.rain = Array.from({ length: 85 }, () => ({
      x: random(0, canvas.width), y: random(0, canvas.height),
      length: random(8, 24), speed: random(90, 210),
    }));
  }

  function drawBackground(dt) {
    const width = canvas.width;
    const height = canvas.height;
    game.worldTime += dt;
    const sky = ctx.createLinearGradient(0, 0, 0, height * .53);
    sky.addColorStop(0, "#718d9b");
    sky.addColorStop(.52, "#b2c5bd");
    sky.addColorStop(1, "#d5cba7");
    ctx.fillStyle = sky;
    ctx.fillRect(0, 0, width, height);
    drawCloud(125 - (game.worldTime * 5 % 1120), 86, .86, .67);
    drawCloud(510 - (game.worldTime * 8 % 1120), 125, 1.15, .55);
    drawCloud(950 - (game.worldTime * 4 % 1120), 66, .72, .62);
    drawHills();
    drawTerraces();
    drawPaddyDetails();
    const roadLeft = 205;
    const roadRight = 755;
    ctx.fillStyle = "#788b57";
    ctx.fillRect(roadLeft - 52, height * .38, 52, height * .62);
    ctx.fillRect(roadRight, height * .38, 52, height * .62);
    ctx.fillStyle = "#957d59";
    ctx.fillRect(roadLeft - 6, height * .38, 10, height * .62);
    ctx.fillRect(roadRight - 4, height * .38, 10, height * .62);
    ctx.fillStyle = "#544f43";
    ctx.fillRect(roadLeft, height * .38, roadRight - roadLeft, height * .62);
    ctx.fillStyle = "#756a54";
    ctx.fillRect(roadLeft + 5, height * .38, roadRight - roadLeft - 10, height * .62);
    ctx.fillStyle = "rgba(197, 194, 154, .46)";
    ctx.fillRect(roadLeft + 5, height * .38, 2, height * .62);
    ctx.fillRect(roadRight - 7, height * .38, 2, height * .62);
    const horizonScale = (y) => .25 + (y / height) * .75;
    [roadLeft + (roadRight - roadLeft) / 3, roadLeft + (roadRight - roadLeft) * 2 / 3].forEach((x) => {
      for (let y = -50 + game.roadOffset % 92; y < height; y += 92) {
        const scale = horizonScale(y);
        ctx.fillStyle = `rgba(215, 205, 164, ${.4 * scale})`;
        ctx.fillRect(x - 2 * scale, y, 4 * scale, 32 * scale);
      }
    });
    drawRoadDebris();
    game.rain.forEach((drop) => {
      drop.y += drop.speed * dt;
      drop.x -= 36 * dt;
      if (drop.y > height) { drop.y = -drop.length; drop.x = random(0, width); }
      if (drop.x < 0) drop.x = width;
      ctx.strokeStyle = "rgba(206, 228, 230, .29)";
      ctx.lineWidth = 1;
      ctx.beginPath();
      ctx.moveTo(drop.x, drop.y);
      ctx.lineTo(drop.x - 3, drop.y + drop.length);
      ctx.stroke();
    });
  }

  function drawCloud(x, y, scale, opacity) {
    const wrappedX = ((x + 1240) % 1240) - 140;
    ctx.save();
    ctx.translate(wrappedX, y);
    ctx.scale(scale, scale);
    ctx.fillStyle = `rgba(237, 244, 235, ${opacity})`;
    ctx.beginPath();
    ctx.ellipse(0, 14, 43, 13, 0, 0, Math.PI * 2);
    ctx.ellipse(-23, 8, 22, 16, 0, 0, Math.PI * 2);
    ctx.ellipse(1, -2, 27, 24, 0, 0, Math.PI * 2);
    ctx.ellipse(26, 8, 23, 17, 0, 0, Math.PI * 2);
    ctx.fill();
    ctx.fillStyle = `rgba(143, 166, 168, ${opacity * .24})`;
    ctx.beginPath();
    ctx.ellipse(2, 16, 38, 8, 0, 0, Math.PI);
    ctx.fill();
    ctx.restore();
  }

  function drawHills() {
    const sway = Math.sin(game.worldTime * .13) * 13;
    ctx.fillStyle = "#829c84";
    ctx.beginPath();
    ctx.moveTo(0, 295);
    ctx.bezierCurveTo(95, 183 + sway, 164, 222, 275, 273);
    ctx.bezierCurveTo(375, 194, 439, 176, 543, 255);
    ctx.bezierCurveTo(655, 171, 736, 202, 835, 272);
    ctx.bezierCurveTo(882, 222, 920, 203, 960, 217);
    ctx.lineTo(960, 380);
    ctx.lineTo(0, 380);
    ctx.closePath();
    ctx.fill();

    ctx.fillStyle = "#64866e";
    ctx.beginPath();
    ctx.moveTo(0, 321);
    ctx.bezierCurveTo(100, 252, 176, 250, 286, 309);
    ctx.bezierCurveTo(365, 250, 433, 221, 543, 293);
    ctx.bezierCurveTo(634, 230, 713, 246, 820, 310);
    ctx.bezierCurveTo(870, 271, 915, 266, 960, 284);
    ctx.lineTo(960, 390);
    ctx.lineTo(0, 390);
    ctx.closePath();
    ctx.fill();

    ctx.fillStyle = "rgba(220, 228, 196, .36)";
    for (let i = 0; i < 7; i += 1) {
      const x = ((i * 167 + game.worldTime * 3) % 1100) - 80;
      const y = 260 + (i % 3) * 18;
      ctx.beginPath();
      ctx.ellipse(x, y, 27, 3 + (i % 2), -.12, 0, Math.PI * 2);
      ctx.fill();
    }
  }

  function drawTerraces() {
    const drift = (game.roadOffset * .16) % 88;
    ctx.fillStyle = "#738d56";
    ctx.fillRect(0, 270, 205, 330);
    ctx.fillRect(755, 270, 205, 330);

    for (let y = 246 + drift; y < 650; y += 82) {
      const depth = Math.max(.45, (y - 195) / 390);
      [-1, 1].forEach((side) => {
        const edge = side < 0 ? 205 : 755;
        const outer = side < 0 ? 0 : 960;
        ctx.beginPath();
        ctx.moveTo(edge, y - 10 * depth);
        ctx.quadraticCurveTo((edge + outer) / 2, y + 11 * depth, outer, y + 5 * depth);
        ctx.lineTo(outer, y + 31 * depth);
        ctx.quadraticCurveTo((edge + outer) / 2, y + 39 * depth, edge, y + 19 * depth);
        ctx.closePath();
        ctx.fillStyle = y % 164 < 85 ? "#789557" : "#64884f";
        ctx.fill();

        ctx.beginPath();
        ctx.moveTo(edge, y + 19 * depth);
        ctx.quadraticCurveTo((edge + outer) / 2, y + 39 * depth, outer, y + 31 * depth);
        ctx.strokeStyle = "rgba(126, 202, 191, .77)";
        ctx.lineWidth = 3.8 * depth;
        ctx.stroke();
        ctx.beginPath();
        ctx.moveTo(edge, y + 24 * depth);
        ctx.quadraticCurveTo((edge + outer) / 2, y + 44 * depth, outer, y + 36 * depth);
        ctx.strokeStyle = "rgba(211, 228, 176, .44)";
        ctx.lineWidth = 1.2 * depth;
        ctx.stroke();
      });
    }
  }

  function drawRicePatch(x, y, scale, phase) {
    ctx.save();
    ctx.translate(x, y);
    ctx.scale(scale, scale);
    ctx.strokeStyle = "#aec96c";
    ctx.lineWidth = 1.8;
    for (let i = 0; i < 4; i += 1) {
      const sway = Math.sin(game.worldTime * 2.2 + phase + i) * 2;
      ctx.beginPath();
      ctx.moveTo(i * 5 - 8, 8);
      ctx.quadraticCurveTo(i * 5 - 9 + sway, 0, i * 5 - 12 + sway, -5 - (i % 2) * 3);
      ctx.stroke();
      ctx.beginPath();
      ctx.moveTo(i * 5 - 8, 8);
      ctx.quadraticCurveTo(i * 5 - 4 + sway, 1, i * 5 - 1 + sway, -5);
      ctx.stroke();
    }
    ctx.restore();
  }

  function drawTree(x, y, scale, phase) {
    const sway = Math.sin(game.worldTime * 1.4 + phase) * 3;
    ctx.save();
    ctx.translate(x, y);
    ctx.scale(scale, scale);
    ctx.fillStyle = "#6b533e";
    ctx.fillRect(-4, -26, 8, 34);
    ctx.strokeStyle = "#6b533e";
    ctx.lineWidth = 4;
    ctx.beginPath();
    ctx.moveTo(0, -18);
    ctx.lineTo(-13, -32);
    ctx.moveTo(1, -18);
    ctx.lineTo(14, -34);
    ctx.stroke();
    ctx.fillStyle = "#496f4c";
    [[0 + sway, -42, 18], [-13 + sway, -31, 14], [13 + sway, -31, 15], [2 + sway, -24, 13]].forEach(([cx, cy, radius]) => {
      ctx.beginPath();
      ctx.arc(cx, cy, radius, 0, Math.PI * 2);
      ctx.fill();
    });
    ctx.fillStyle = "rgba(165, 188, 117, .65)";
    ctx.beginPath();
    ctx.arc(-5 + sway, -45, 7, 0, Math.PI * 2);
    ctx.arc(7 + sway, -38, 6, 0, Math.PI * 2);
    ctx.fill();
    ctx.restore();
  }

  function drawBridge(x, y, scale, flip) {
    ctx.save();
    ctx.translate(x, y);
    ctx.scale(flip ? -scale : scale, scale);
    ctx.fillStyle = "rgba(39, 50, 42, .24)";
    ctx.fillRect(-40, 4, 80, 10);
    ctx.fillStyle = "#8c6745";
    ctx.fillRect(-38, -7, 76, 8);
    ctx.fillStyle = "#c29a66";
    for (let plank = -31; plank <= 31; plank += 11) ctx.fillRect(plank, -7, 2, 8);
    ctx.strokeStyle = "#805e42";
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.moveTo(-38, -8);
    ctx.quadraticCurveTo(0, -24, 38, -8);
    ctx.moveTo(-34, -3);
    ctx.lineTo(-34, -12);
    ctx.moveTo(34, -3);
    ctx.lineTo(34, -12);
    ctx.stroke();
    ctx.restore();
  }

  function drawSluice(x, y, scale) {
    ctx.save();
    ctx.translate(x, y);
    ctx.scale(scale, scale);
    ctx.fillStyle = "#705d43";
    ctx.fillRect(-16, -24, 5, 34);
    ctx.fillRect(11, -24, 5, 34);
    ctx.fillStyle = "#9e855b";
    ctx.fillRect(-13, -21, 26, 5);
    ctx.fillStyle = "#5b5140";
    ctx.fillRect(-10, -14, 20, 20);
    ctx.fillStyle = "#83c7bd";
    ctx.fillRect(-7, -11, 14, 13);
    ctx.fillStyle = "rgba(221, 244, 220, .8)";
    ctx.fillRect(-6, -8, 12, 2);
    ctx.strokeStyle = "#d4b77a";
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.moveTo(0, -17);
    ctx.lineTo(0, -28);
    ctx.arc(0, -30, 3, .1, Math.PI * 1.9);
    ctx.stroke();
    ctx.restore();
  }

  function drawRock(x, y, scale) {
    ctx.save();
    ctx.translate(x, y);
    ctx.scale(scale, scale);
    ctx.fillStyle = "rgba(46, 61, 43, .22)";
    ctx.beginPath();
    ctx.ellipse(0, 8, 23, 6, 0, 0, Math.PI * 2);
    ctx.fill();
    ctx.fillStyle = "#788078";
    ctx.beginPath();
    ctx.moveTo(-19, 6);
    ctx.lineTo(-15, -5);
    ctx.lineTo(-5, -12);
    ctx.lineTo(7, -10);
    ctx.lineTo(18, -1);
    ctx.lineTo(20, 7);
    ctx.closePath();
    ctx.fill();
    ctx.fillStyle = "rgba(210, 216, 193, .56)";
    ctx.beginPath();
    ctx.moveTo(-12, -3);
    ctx.lineTo(-4, -10);
    ctx.lineTo(4, -9);
    ctx.lineTo(-1, -4);
    ctx.closePath();
    ctx.fill();
    ctx.restore();
  }

  function drawPaddyDetails() {
    const drift = game.roadOffset * .16;
    const patches = [
      [37, 327, .62, 1], [116, 367, .8, 3], [49, 433, 1.02, 4], [151, 492, 1.13, 6],
      [804, 318, .63, 2], [901, 364, .78, 4], [825, 442, 1, 7], [925, 516, 1.1, 8],
      [84, 548, 1.15, 5], [876, 568, 1.15, 2],
    ];
    patches.forEach(([x, baseY, scale, phase]) => {
      const y = 285 + ((baseY - 285 + drift * .52) % 340);
      drawRicePatch(x, y, scale, phase);
    });

    const landmarks = [
      { x: 74, y: 306, type: "tree", scale: .88, phase: 1 },
      { x: 887, y: 293, type: "tree", scale: .97, phase: 2 },
      { x: 122, y: 373, type: "bridge", scale: .84, flip: false },
      { x: 839, y: 411, type: "bridge", scale: .92, flip: true },
      { x: 39, y: 455, type: "sluice", scale: .83 },
      { x: 922, y: 493, type: "sluice", scale: .91 },
      { x: 180, y: 536, type: "rock", scale: .75 },
      { x: 787, y: 559, type: "rock", scale: .85 },
      { x: 45, y: 583, type: "tree", scale: .73, phase: 4 },
      { x: 921, y: 584, type: "tree", scale: .77, phase: 5 },
    ];
    landmarks.forEach((landmark) => {
      const y = 270 + ((landmark.y - 270 + drift) % 360);
      if (landmark.type === "tree") drawTree(landmark.x, y, landmark.scale, landmark.phase);
      else if (landmark.type === "bridge") drawBridge(landmark.x, y, landmark.scale, landmark.flip);
      else if (landmark.type === "sluice") drawSluice(landmark.x, y, landmark.scale);
      else drawRock(landmark.x, y, landmark.scale);
    });
  }

  function drawRoadDebris() {
    const offset = game.roadOffset % 147;
    for (let i = 0; i < 8; i += 1) {
      const y = ((i * 147 + offset) % 610) + 225;
      const x = i % 2 === 0 ? 222 : 739;
      ctx.fillStyle = "rgba(186, 168, 126, .55)";
      ctx.beginPath();
      ctx.ellipse(x, y, 3 + i % 3, 1.5, -.2, 0, Math.PI * 2);
      ctx.fill();
    }
  }

  function drawScooter() {
    const { x, y, width, height, invulnerable } = game.player;
    if (invulnerable > 0 && Math.floor(invulnerable * 12) % 2 === 0) return;
    ctx.save();
    ctx.translate(x, y);
    ctx.fillStyle = "rgba(8, 17, 24, .38)";
    ctx.beginPath();
    ctx.ellipse(0, height * .38, width * .8, 10, 0, 0, Math.PI * 2);
    ctx.fill();
    ctx.fillStyle = "#18252b";
    ctx.beginPath();
    ctx.ellipse(-11, 21, 8, 11, 0, 0, Math.PI * 2);
    ctx.ellipse(11, 21, 8, 11, 0, 0, Math.PI * 2);
    ctx.fill();
    ctx.fillStyle = "#adc3bb";
    ctx.beginPath();
    ctx.ellipse(-11, 21, 3, 6, 0, 0, Math.PI * 2);
    ctx.ellipse(11, 21, 3, 6, 0, 0, Math.PI * 2);
    ctx.fill();
    ctx.fillStyle = "#7ec7a8";
    ctx.beginPath();
    ctx.moveTo(-17, 5);
    ctx.quadraticCurveTo(-15, -12, -9, -17);
    ctx.quadraticCurveTo(0, -23, 9, -17);
    ctx.quadraticCurveTo(16, -9, 17, 5);
    ctx.lineTo(12, 12);
    ctx.lineTo(-13, 12);
    ctx.closePath();
    ctx.fill();
    ctx.fillStyle = "#e9c79e";
    ctx.beginPath();
    ctx.arc(0, -24, 10, 0, Math.PI * 2);
    ctx.fill();
    ctx.fillStyle = "#354653";
    ctx.beginPath();
    ctx.arc(0, -28, 11, Math.PI, Math.PI * 2);
    ctx.lineTo(11, -25);
    ctx.lineTo(-11, -25);
    ctx.fill();
    ctx.fillStyle = "#f4d791";
    ctx.beginPath();
    ctx.ellipse(0, 10, 5, 3, 0, 0, Math.PI * 2);
    ctx.fill();
    ctx.restore();
  }

  function drawHazard(hazard) {
    ctx.save();
    ctx.translate(hazard.x, hazard.y);
    if (hazard.type === "puddle") {
      ctx.fillStyle = "rgba(135, 192, 197, .58)";
      ctx.beginPath();
      ctx.ellipse(0, 0, hazard.width * .55, hazard.height * .43, -.08, 0, Math.PI * 2);
      ctx.fill();
      ctx.strokeStyle = "rgba(221, 241, 226, .55)";
      ctx.lineWidth = 2;
      ctx.beginPath();
      ctx.ellipse(-5, -2, hazard.width * .27, hazard.height * .2, -.08, Math.PI, Math.PI * 1.8);
      ctx.stroke();
    } else {
      ctx.fillStyle = "rgba(7, 14, 18, .28)";
      ctx.beginPath();
      ctx.ellipse(0, hazard.height * .38, hazard.width * .63, 9, 0, 0, Math.PI * 2);
      ctx.fill();
      ctx.fillStyle = hazard.color;
      roundRect(ctx, -hazard.width / 2, -hazard.height / 2, hazard.width, hazard.height, 12);
      ctx.fill();
      ctx.fillStyle = "rgba(196, 220, 219, .52)";
      roundRect(ctx, -hazard.width * .35, -hazard.height * .32, hazard.width * .7, hazard.height * .27, 7);
      ctx.fill();
      ctx.fillStyle = "#e2b875";
      ctx.fillRect(-hazard.width * .42, hazard.height * .24, 7, 5);
      ctx.fillRect(hazard.width * .29, hazard.height * .24, 7, 5);
    }
    ctx.restore();
  }

  function drawStar(star) {
    ctx.save();
    ctx.translate(star.x, star.y);
    const pulse = 1 + Math.sin(star.pulse) * .12;
    ctx.scale(pulse, pulse);
    ctx.shadowColor = "#f4d78e";
    ctx.shadowBlur = 18;
    ctx.fillStyle = "#f4d78e";
    ctx.beginPath();
    for (let i = 0; i < 10; i += 1) {
      const radius = i % 2 === 0 ? 13 : 6;
      const angle = -Math.PI / 2 + i * Math.PI / 5;
      const x = Math.cos(angle) * radius;
      const y = Math.sin(angle) * radius;
      if (i === 0) ctx.moveTo(x, y);
      else ctx.lineTo(x, y);
    }
    ctx.closePath();
    ctx.fill();
    ctx.restore();
  }

  function addHazard() {
    const laneCenters = [296, 480, 664];
    const lane = Math.floor(Math.random() * laneCenters.length);
    const isPuddle = Math.random() < .36;
    const width = isPuddle ? random(58, 84) : random(45, 55);
    const height = isPuddle ? random(30, 43) : random(64, 77);
    game.hazards.push({
      x: laneCenters[lane] + random(-12, 12), y: 365, width, height,
      type: isPuddle ? "puddle" : "car",
      color: ["#cb8f7e", "#c5a36d", "#8ba6a2", "#ac91aa"][Math.floor(Math.random() * 4)],
      speed: game.route.speed * random(.8, 1.05), hit: false,
    });
  }

  function collides(a, b, padding = 0) {
    return Math.abs(a.x - b.x) < (a.width + b.width) / 2 - padding
      && Math.abs(a.y - b.y) < (a.height + b.height) / 2 - padding;
  }

  function update(dt) {
    if (game.state !== "playing") return;
    const { player } = game;
    const right = game.keys.has("ArrowRight") || game.keys.has("d") || game.touchDirection === 1;
    const left = game.keys.has("ArrowLeft") || game.keys.has("a") || game.touchDirection === -1;
    player.x = clamp(player.x + (Number(right) - Number(left)) * 345 * dt, 232, 728);
    player.invulnerable = Math.max(0, player.invulnerable - dt);
    game.roadOffset += game.route.speed * dt;
    game.distance += game.route.speed * dt * .34;
    game.spawnClock -= dt;
    game.starClock -= dt;
    game.shake = Math.max(0, game.shake - dt * 25);
    if (game.spawnClock <= 0) {
      addHazard();
      game.spawnClock = game.route.spawnEvery * random(.76, 1.24);
    }
    if (game.starClock <= 0) {
      game.stars.push({ x: [296, 480, 664][Math.floor(Math.random() * 3)], y: 355, width: 22, height: 22, pulse: 0, speed: game.route.speed });
      game.starClock = random(1.7, 2.7);
    }
    game.hazards.forEach((hazard) => {
      hazard.y += hazard.speed * dt;
      if (!hazard.hit && player.invulnerable <= 0 && collides(player, hazard, hazard.type === "puddle" ? 9 : 12)) {
        hazard.hit = true;
        game.bumps -= 1;
        player.invulnerable = 1.3;
        game.shake = 7;
        $("#announcer").textContent = `${game.bumps} bumps remaining.`;
        if (game.bumps <= 0) showResult(false);
      }
    });
    game.stars.forEach((star) => {
      star.y += star.speed * dt;
      star.pulse += dt * 5;
      if (!star.collected && collides(player, star, 5)) {
        star.collected = true;
        game.score += 100;
      }
    });
    game.hazards = game.hazards.filter((hazard) => hazard.y < canvas.height + 70);
    game.stars = game.stars.filter((star) => !star.collected && star.y < canvas.height + 30);
    updateHud();
    if (game.distance >= game.route.distance && game.state === "playing") {
      game.distance = game.route.distance;
      game.score += game.bumps * 50;
      updateHud();
      showResult(true);
    }
  }

  function drawGame(timestamp) {
    if (game.state !== "playing") return;
    const dt = game.lastTime ? Math.min((timestamp - game.lastTime) / 1000, .035) : 0;
    game.lastTime = timestamp;
    update(dt);
    ctx.save();
    if (game.shake > 0) ctx.translate(random(-game.shake, game.shake), random(-game.shake, game.shake));
    drawBackground(dt);
    game.stars.forEach(drawStar);
    game.hazards.forEach(drawHazard);
    drawScooter();
    ctx.restore();
    requestAnimationFrame(drawGame);
  }

  document.addEventListener("click", (event) => {
    const actionButton = event.target.closest("[data-action]");
    if (actionButton) {
      event.preventDefault();
      handleAction(actionButton.dataset.action);
      return;
    }
    const levelButton = event.target.closest("[data-level]");
    if (levelButton) startRoute(Number(levelButton.dataset.level));
  });
  document.addEventListener("keydown", (event) => {
    const key = event.key.length === 1 ? event.key.toLowerCase() : event.key;
    if (["ArrowLeft", "ArrowRight", " "].includes(key)) event.preventDefault();
    if (key === " " && game.state === "playing") { pauseGame(); return; }
    if (key === " " && game.state === "paused") { setState("playing"); return; }
    game.keys.add(key);
  });
  document.addEventListener("keyup", (event) => {
    game.keys.delete(event.key.length === 1 ? event.key.toLowerCase() : event.key);
  });
  window.addEventListener("blur", () => {
    game.keys.clear();
    game.touchDirection = 0;
    if (game.state === "playing") pauseGame();
  });
  document.querySelectorAll("[data-steer]").forEach((button) => {
    const startSteering = (event) => {
      event.preventDefault();
      game.touchDirection = button.dataset.steer === "left" ? -1 : 1;
      if (button.setPointerCapture && event.pointerId !== undefined) button.setPointerCapture(event.pointerId);
    };
    const stopSteering = () => { game.touchDirection = 0; };
    button.addEventListener("pointerdown", startSteering);
    button.addEventListener("pointerup", stopSteering);
    button.addEventListener("pointercancel", stopSteering);
    button.addEventListener("lostpointercapture", stopSteering);
  });
  seedRain();
  drawBackground(0);
})();
