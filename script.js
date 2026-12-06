"use strict";

(() => {
  const canvas = document.querySelector("#game-canvas");
  const ctx = canvas.getContext("2d");
  const screens = [...document.querySelectorAll("[data-screen]")];
  const message = document.querySelector("#game-message");
  const routes = [
    { name: "LOWER VALLEY", distance: 600, worldLength: 1750, speed: 220 },
    { name: "WATERMILL PATH", distance: 900, worldLength: 2250, speed: 235 },
    { name: "CLOUDSTEP RIDGE", distance: 1200, worldLength: 2750, speed: 250 },
  ];
  const game = {
    state: "menu",
    route: routes[0],
    routeIndex: 0,
    player: { x: 70, y: 448, width: 32, height: 52, velocityY: 0, grounded: false, facing: 1, walkTime: 0, interactionTime: 0 },
    platforms: [],
    obstacles: [],
    mechanisms: [],
    rain: [],
    distance: 0,
    score: 0,
    roadOffset: 0,
    worldTime: 0,
    lastTime: 0,
    keys: new Set(),
    touchDirection: 0,
    touchJump: false,
    touchInteract: false,
    cameraX: 0,
  };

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
    game.player = { x: 70, y: 448, width: 32, height: 52, velocityY: 0, grounded: false, facing: 1, walkTime: 0, interactionTime: 0 };
    game.platforms = [
      { x: game.route.worldLength * .19, width: 170, y: 418 },
      { x: game.route.worldLength * .43, width: 190, y: 385 },
      { x: game.route.worldLength * .68, width: 180, y: 420 },
    ];
    game.obstacles = [
      { x: game.route.worldLength * .37, y: 464, width: 48, height: 36 },
      { x: game.route.worldLength * .64, y: 454, width: 58, height: 46 },
      { x: game.route.worldLength * .88, y: 466, width: 45, height: 34 },
    ];
    game.mechanisms = [.27, .56, .8].map((fraction, index) => ({
      x: game.route.worldLength * fraction,
      y: 500,
      active: false,
      phase: index * 1.6,
    }));
    game.distance = 0;
    game.score = 0;
    game.roadOffset = 0;
    game.worldTime = 0;
    game.cameraX = 0;
    game.pendingMechanism = null;
    updateHud();
    $("#hud-route-name").textContent = game.route.name;
    $("#hud-target").textContent = game.route.distance;
    setState("playing");
  }

  function updateHud() {
    const travelled = Math.min(game.route.distance, Math.floor(game.player.x / game.route.worldLength * game.route.distance));
    $("#hud-distance").textContent = travelled;
    $("#hud-score").textContent = `${game.score} / ${game.mechanisms.length}`;
    $("#progress-fill").style.width = `${Math.min(100, (travelled / game.route.distance) * 100)}%`;
  }

  function showResult(won) {
    $("#message-eyebrow").textContent = won ? "THE WATER IS FLOWING" : "A LITTLE PAUSE";
    $("#message-title").innerHTML = won ? "The valley is alive<span>.</span>" : "Take a breather<span>.</span>";
    $("#message-copy").textContent = won
      ? `You powered all three commutators on ${game.route.name.toLowerCase()}. The terraces are glowing again.`
      : `You have powered ${game.score} of 3 commutators. Your progress is saved for this ride.`;
    $("[data-action='resume']").hidden = true;
    setState(won ? "complete" : "gameover");
    $("#announcer").textContent = won ? "Route complete. All three commutators are active." : "You paused before the route was complete.";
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
    drawCloud(125 - (game.worldTime * 5 % 1120) - game.cameraX * .035, 86, .86, .67);
    drawCloud(510 - (game.worldTime * 8 % 1120) - game.cameraX * .055, 125, 1.15, .55);
    drawCloud(950 - (game.worldTime * 4 % 1120) - game.cameraX * .025, 66, .72, .62);
    drawHills();
    drawTerraces();
    drawPaddyDetails();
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
    ctx.save();
    ctx.translate(-game.cameraX * .025, 0);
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
    ctx.restore();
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
        for (let glint = 0; glint < 4; glint += 1) {
          const span = Math.abs(edge - outer);
          const travel = (game.worldTime * (18 + glint * 5) + glint * 61 + y * .2) % span;
          const gx = side < 0 ? edge - travel : edge + travel;
          const gy = y + 28 * depth + Math.sin(travel * .025) * 5 * depth;
          ctx.strokeStyle = `rgba(218, 243, 206, ${.55 * depth})`;
          ctx.lineWidth = Math.max(.7, 1.4 * depth);
          ctx.beginPath();
          ctx.moveTo(gx, gy);
          ctx.lineTo(gx + (side < 0 ? -7 : 7) * depth, gy + 2 * depth);
          ctx.stroke();
        }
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

  function drawPlatforms(cameraX) {
    ctx.fillStyle = "#667b4c";
    ctx.fillRect(0, 500, canvas.width, 100);
    ctx.fillStyle = "#526448";
    ctx.fillRect(0, 524, canvas.width, 76);
    ctx.fillStyle = "#a5b86b";
    ctx.fillRect(0, 496, canvas.width, 5);
    ctx.fillStyle = "#d2ca91";
    ctx.fillRect(0, 496, canvas.width, 1);

    game.platforms.forEach((platform) => {
      const x = platform.x - cameraX;
      if (x + platform.width < -10 || x > canvas.width + 10) return;
      ctx.fillStyle = "#765f43";
      ctx.fillRect(x, platform.y, platform.width, 29);
      ctx.fillStyle = "#8b704b";
      ctx.fillRect(x, platform.y + 13, platform.width, 5);
      ctx.fillStyle = "#91a85d";
      ctx.fillRect(x - 4, platform.y - 5, platform.width + 8, 8);
      ctx.fillStyle = "#cad08b";
      ctx.fillRect(x - 4, platform.y - 5, platform.width + 8, 2);
      for (let tuft = 10; tuft < platform.width; tuft += 23) {
        ctx.strokeStyle = "#b5c778";
        ctx.lineWidth = 1.5;
        ctx.beginPath();
        ctx.moveTo(x + tuft, platform.y - 3);
        ctx.lineTo(x + tuft - 2, platform.y - 9);
        ctx.moveTo(x + tuft + 2, platform.y - 3);
        ctx.lineTo(x + tuft + 5, platform.y - 8);
        ctx.stroke();
      }
    });
  }

  function drawRockObstacle(obstacle, cameraX) {
    const x = obstacle.x - cameraX;
    if (x + obstacle.width < -30 || x - obstacle.width > canvas.width + 30) return;
    drawRock(x, obstacle.y + obstacle.height * .63, obstacle.width / 42);
  }

  function drawMechanism(mechanism, cameraX) {
    const x = mechanism.x - cameraX;
    if (x < -60 || x > canvas.width + 60) return;
    const y = mechanism.y;
    const wheelY = y - 41;
    const rotation = game.worldTime * (mechanism.active ? 2.5 : .48) + mechanism.phase;
    if (mechanism.active) {
      ctx.fillStyle = "rgba(247, 215, 137, .13)";
      ctx.beginPath();
      ctx.arc(x, wheelY, 42 + Math.sin(game.worldTime * 5 + mechanism.phase) * 3, 0, Math.PI * 2);
      ctx.fill();
    }
    ctx.fillStyle = "#514c3c";
    ctx.fillRect(x - 26, y - 23, 52, 23);
    ctx.fillStyle = mechanism.active ? "#77c9ac" : "#b98b55";
    ctx.fillRect(x - 20, y - 19, 40, 15);
    ctx.fillStyle = "#5f5545";
    ctx.fillRect(x - 4, y - 70, 8, 48);
    ctx.strokeStyle = "#72563d";
    ctx.lineWidth = 7;
    ctx.beginPath();
    ctx.moveTo(x - 16, y - 21);
    ctx.lineTo(x - 16, y - 75);
    ctx.moveTo(x + 16, y - 21);
    ctx.lineTo(x + 16, y - 75);
    ctx.stroke();
    ctx.strokeStyle = "#cfab70";
    ctx.lineWidth = 4;
    ctx.beginPath();
    ctx.arc(x, wheelY, 22, 0, Math.PI * 2);
    ctx.stroke();
    ctx.strokeStyle = mechanism.active ? "#baf0d2" : "#ebd09a";
    ctx.lineWidth = 3;
    ctx.beginPath();
    ctx.arc(x, wheelY, 15, 0, Math.PI * 2);
    ctx.stroke();
    ctx.save();
    ctx.translate(x, wheelY);
    ctx.rotate(rotation);
    ctx.strokeStyle = mechanism.active ? "#a4e2ca" : "#dfc08a";
    ctx.lineWidth = 3;
    for (let spoke = 0; spoke < 4; spoke += 1) {
      ctx.rotate(Math.PI / 2);
      ctx.beginPath();
      ctx.moveTo(0, 0);
      ctx.lineTo(0, -19);
      ctx.stroke();
    }
    ctx.fillStyle = mechanism.active ? "#f5e29b" : "#f1d39a";
    ctx.beginPath();
    ctx.arc(0, 0, 5, 0, Math.PI * 2);
    ctx.fill();
    ctx.restore();
    if (mechanism.active) {
      for (let spark = 0; spark < 3; spark += 1) {
        const sparkY = y - 77 - ((game.worldTime * 35 + spark * 23 + mechanism.phase * 9) % 48);
        ctx.fillStyle = spark % 2 ? "#b8efca" : "#f1d78f";
        ctx.fillRect(x + Math.sin(game.worldTime * 4 + spark) * 10, sparkY, 3, 3);
      }
    }
  }

  function drawPlayer(cameraX) {
    const player = game.player;
    const x = player.x - cameraX;
    const y = player.y;
    const walking = player.grounded && Math.abs(player.velocityX || 0) > 0;
    const legSwing = walking ? Math.sin(player.walkTime * 13) * 6 : 0;
    const armSwing = walking ? Math.sin(player.walkTime * 13 + Math.PI) * 4 : 0;
    const interactPose = player.interactionTime > 0;

    ctx.save();
    ctx.translate(x, y);
    ctx.scale(player.facing, 1);
    ctx.fillStyle = "rgba(40, 55, 39, .24)";
    ctx.beginPath();
    ctx.ellipse(0, player.height + 3, 17, 4, 0, 0, Math.PI * 2);
    ctx.fill();

    ctx.strokeStyle = "#354b43";
    ctx.lineWidth = 5;
    ctx.lineCap = "round";
    ctx.beginPath();
    ctx.moveTo(-5, 37);
    ctx.lineTo(-6 + legSwing, 49);
    ctx.lineTo(-9 + legSwing, 51);
    ctx.moveTo(5, 37);
    ctx.lineTo(7 - legSwing, 48);
    ctx.lineTo(10 - legSwing, 51);
    ctx.stroke();

    ctx.fillStyle = "#cc8768";
    ctx.beginPath();
    ctx.arc(0, 12, 10, 0, Math.PI * 2);
    ctx.fill();
    ctx.fillStyle = "#413d37";
    ctx.beginPath();
    ctx.ellipse(-1, 7, 11, 6, -.15, Math.PI, Math.PI * 2);
    ctx.fill();
    ctx.fillStyle = "#e2bb8b";
    ctx.fillRect(-10, 5, 20, 3);
    ctx.fillStyle = "#2f433c";
    roundRect(ctx, -12, 22, 24, 20, 6);
    ctx.fill();
    ctx.fillStyle = "#d8bc8a";
    ctx.fillRect(-10, 37, 20, 3);

    ctx.strokeStyle = "#cc8768";
    ctx.lineWidth = 5;
    ctx.beginPath();
    ctx.moveTo(-10, 26);
    ctx.lineTo(-14 + armSwing, 36);
    ctx.moveTo(10, 26);
    ctx.lineTo(14 + (interactPose ? 6 : -armSwing), interactPose ? 17 : 35);
    ctx.stroke();
    ctx.fillStyle = "#d5b985";
    ctx.fillRect(-12, 51, 9, 3);
    ctx.fillRect(7, 51, 9, 3);
    if (interactPose) {
      ctx.strokeStyle = "#f1d78f";
      ctx.lineWidth = 2;
      ctx.beginPath();
      ctx.arc(20, 19, 7 + Math.sin(game.worldTime * 18) * 2, 0, Math.PI * 2);
      ctx.stroke();
    }
    ctx.restore();
  }

  function drawInteractionPrompt(cameraX) {
    const nearest = game.mechanisms.find((mechanism) => !mechanism.active && Math.abs(mechanism.x - game.player.x) < 82);
    if (!nearest) return;
    const x = nearest.x - cameraX;
    const y = nearest.y - 111;
    ctx.fillStyle = "rgba(26, 42, 43, .9)";
    roundRect(ctx, x - 65, y - 8, 130, 27, 6);
    ctx.fill();
    ctx.fillStyle = "#f4eedc";
    ctx.font = "12px 'DM Sans', sans-serif";
    ctx.textAlign = "center";
    ctx.fillText(game.player.interactionTime > 0 ? "Turning the wheel..." : "E  Turn commutator", x, y + 10);
  }

  function tryInteract() {
    if (game.state !== "playing" || game.player.interactionTime > 0) return;
    const player = game.player;
    if (!player.grounded) return;
    const mechanism = game.mechanisms
      .filter((item) => !item.active && Math.abs(item.x - player.x) < 80 && Math.abs(item.y - (player.y + player.height)) < 18)
      .sort((a, b) => Math.abs(a.x - player.x) - Math.abs(b.x - player.x))[0];
    if (!mechanism) return;
    player.facing = mechanism.x >= player.x ? 1 : -1;
    player.interactionTime = .62;
    game.pendingMechanism = mechanism;
  }

  function jump() {
    if (game.state !== "playing" || !game.player.grounded || game.player.interactionTime > 0) return;
    game.player.velocityY = -565;
    game.player.grounded = false;
  }

  function update(dt) {
    if (game.state !== "playing") return;
    const player = game.player;
    const right = game.keys.has("ArrowRight") || game.keys.has("d") || game.touchDirection === 1;
    const left = game.keys.has("ArrowLeft") || game.keys.has("a") || game.touchDirection === -1;
    const movement = Number(right) - Number(left);
    player.velocityX = movement * game.route.speed;
    if (movement !== 0) {
      player.facing = Math.sign(movement);
      player.walkTime += dt;
    }
    if (player.interactionTime > 0) {
      player.interactionTime = Math.max(0, player.interactionTime - dt);
      if (player.interactionTime === 0 && game.pendingMechanism) {
        game.pendingMechanism.active = true;
        game.pendingMechanism = null;
        game.score += 1;
        $("#announcer").textContent = `${game.score} of 3 commutators powered.`;
      }
    }

    const previousX = player.x;
    const finishBoundary = game.score === game.mechanisms.length
      ? game.route.worldLength - player.width / 2
      : game.route.worldLength - 105;
    player.x = clamp(player.x + player.velocityX * dt, player.width / 2, finishBoundary);
    game.obstacles.forEach((obstacle) => {
      const overlapsY = player.y < obstacle.y + obstacle.height && player.y + player.height > obstacle.y;
      const overlapsX = Math.abs(player.x - obstacle.x) < (player.width + obstacle.width) / 2;
      if (overlapsY && overlapsX) {
        player.x = movement > 0
          ? obstacle.x - obstacle.width / 2 - player.width / 2
          : obstacle.x + obstacle.width / 2 + player.width / 2;
      }
    });
    player.x = clamp(player.x, player.width / 2, game.route.worldLength - player.width / 2);
    if (player.x !== previousX && player.interactionTime > 0) {
      player.interactionTime = 0;
      game.pendingMechanism = null;
    }

    const previousBottom = player.y + player.height;
    player.velocityY += 1450 * dt;
    player.y += player.velocityY * dt;
    player.grounded = false;
    const platforms = [{ x: 0, width: game.route.worldLength, y: 500 }, ...game.platforms];
    if (player.velocityY >= 0) {
      const landing = platforms
        .filter((platform) => player.x + player.width / 2 > platform.x
          && player.x - player.width / 2 < platform.x + platform.width
          && previousBottom <= platform.y + 2
          && player.y + player.height >= platform.y)
        .sort((a, b) => a.y - b.y)[0];
      if (landing) {
        player.y = landing.y - player.height;
        player.velocityY = 0;
        player.grounded = true;
      }
    } else {
      const ceiling = game.platforms.find((platform) => player.x + player.width / 2 > platform.x
        && player.x - player.width / 2 < platform.x + platform.width
        && previousBottom - player.height >= platform.y + 29
        && player.y <= platform.y + 29);
      if (ceiling) {
        player.y = ceiling.y + 29;
        player.velocityY = 0;
      }
    }

    game.cameraX = clamp(player.x - canvas.width * .38, 0, game.route.worldLength - canvas.width);
    game.roadOffset = game.cameraX;
    updateHud();

    if (player.x >= game.route.worldLength - 35 && game.score === game.mechanisms.length) showResult(true);
  }

  function drawGame(timestamp) {
    if (game.state !== "playing") return;
    const dt = game.lastTime ? Math.min((timestamp - game.lastTime) / 1000, .035) : 0;
    game.lastTime = timestamp;
    update(dt);
    drawBackground(dt);
    drawPlatforms(game.cameraX);
    game.obstacles.forEach((obstacle) => drawRockObstacle(obstacle, game.cameraX));
    game.mechanisms.forEach((mechanism) => drawMechanism(mechanism, game.cameraX));
    drawPlayer(game.cameraX);
    drawInteractionPrompt(game.cameraX);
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
    if (["ArrowLeft", "ArrowRight", "ArrowUp", " ", "Enter"].includes(key)) event.preventDefault();
    if (["Escape", "p"].includes(key) && game.state === "playing") { pauseGame(); return; }
    if (["Escape", "p"].includes(key) && game.state === "paused") { setState("playing"); return; }
    if (event.repeat) return;
    if (["ArrowUp", "w", " "].includes(key)) { jump(); return; }
    if (["e", "Enter"].includes(key)) { tryInteract(); return; }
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
  document.querySelectorAll("[data-control]").forEach((button) => {
    button.addEventListener("pointerdown", (event) => {
      event.preventDefault();
      if (button.dataset.control === "jump") jump();
      else tryInteract();
    });
  });
  seedRain();
  drawBackground(0);
})();
