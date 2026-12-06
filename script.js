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
    player: { x: 480, y: 465, width: 38, height: 59, invulnerable: 0 },
    hazards: [],
    stars: [],
    rain: [],
    distance: 0,
    score: 0,
    bumps: 3,
    spawnClock: 0,
    starClock: 0,
    roadOffset: 0,
    lastTime: 0,
    keys: new Set(),
    touchDirection: 0,
    shake: 0,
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
    game.player.x = canvas.width / 2;
    game.player.invulnerable = 0;
    game.hazards = [];
    game.stars = [];
    game.distance = 0;
    game.score = 0;
    game.bumps = 3;
    game.spawnClock = 0.5;
    game.starClock = 1.7;
    game.roadOffset = 0;
    game.shake = 0;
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
  }

  function showResult(won) {
    $("#message-eyebrow").textContent = won ? "MADE IT HOME" : "A LITTLE DETOUR";
    $("#message-title").innerHTML = won ? "Home, sweet home<span>.</span>" : "The road got bumpy<span>.</span>";
    $("#message-copy").textContent = won
      ? `You made it through ${game.route.name.toLowerCase()} with ${game.score} good finds. Put the kettle on.`
      : `You made it ${Math.floor(game.distance)} metres with ${game.score} good finds. Fancy another try?`;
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
    ctx.fillStyle = "#586f70";
    ctx.fillRect(0, 0, width, height);
    const sky = ctx.createLinearGradient(0, 0, 0, height * .52);
    sky.addColorStop(0, "#354e61");
    sky.addColorStop(1, "#72827a");
    ctx.fillStyle = sky;
    ctx.fillRect(0, 0, width, height * .48);
    ctx.fillStyle = "rgba(241, 203, 141, .45)";
    ctx.beginPath();
    ctx.arc(765, 145, 57, 0, Math.PI * 2);
    ctx.fill();
    ctx.fillStyle = "rgba(241, 203, 141, .15)";
    ctx.beginPath();
    ctx.arc(765, 145, 90, 0, Math.PI * 2);
    ctx.fill();
    drawSkyline();
    const roadLeft = 205;
    const roadRight = 755;
    ctx.fillStyle = "#34434a";
    ctx.fillRect(roadLeft - 52, height * .38, 52, height * .62);
    ctx.fillRect(roadRight, height * .38, 52, height * .62);
    ctx.fillStyle = "#26343b";
    ctx.fillRect(roadLeft, height * .38, roadRight - roadLeft, height * .62);
    ctx.fillStyle = "rgba(228, 209, 159, .65)";
    ctx.fillRect(roadLeft, height * .38, 3, height * .62);
    ctx.fillRect(roadRight - 3, height * .38, 3, height * .62);
    const horizonScale = (y) => .25 + (y / height) * .75;
    [roadLeft + (roadRight - roadLeft) / 3, roadLeft + (roadRight - roadLeft) * 2 / 3].forEach((x) => {
      for (let y = -50 + game.roadOffset % 92; y < height; y += 92) {
        const scale = horizonScale(y);
        ctx.fillStyle = `rgba(215, 222, 204, ${.42 * scale})`;
        ctx.fillRect(x - 2 * scale, y, 4 * scale, 32 * scale);
      }
    });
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

  function drawSkyline() {
    const buildings = [
      [0, 210, 96, 188], [80, 175, 103, 223], [165, 226, 74, 172], [235, 159, 102, 239],
      [337, 211, 94, 187], [430, 168, 115, 230], [545, 202, 90, 196], [635, 152, 100, 246],
      [735, 211, 103, 187], [838, 178, 122, 220],
    ];
    buildings.forEach(([x, y, width, height], index) => {
      ctx.fillStyle = index % 2 ? "#52646a" : "#495c64";
      ctx.fillRect(x, y, width, height);
      ctx.fillStyle = "rgba(229, 197, 138, .42)";
      for (let wx = x + 12; wx < x + width - 8; wx += 23) {
        for (let wy = y + 15; wy < y + height - 12; wy += 28) {
          if ((wx + wy + index) % 3 !== 0) ctx.fillRect(wx, wy, 5, 8);
        }
      }
    });
    ctx.fillStyle = "#43565a";
    ctx.fillRect(0, 377, canvas.width, 7);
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
