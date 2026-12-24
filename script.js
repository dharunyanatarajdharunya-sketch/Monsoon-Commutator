"use strict";

(() => {
  const canvas = document.querySelector("#game-canvas");
  const ctx = canvas.getContext("2d");
  const screens = [...document.querySelectorAll("[data-screen]")];
  const message = document.querySelector("#game-message");
  const mechanismPanel = document.querySelector("#mechanism-panel"); 
  const progressStorageKey = "monsoon-commute-progress-v1";
  const stableCurrentTarget = 3;
  const levelOneTimeLimit = 90;
  const levelFourTimeLimit = 145;
  const routes = [
    { name: "THE FIRST CURRENT", distance: 600, worldLength: 1650, speed: 220, mechanismCount: 1, laneCount: 1 },
    { name: "THE SPLIT CURRENT", distance: 900, worldLength: 2250, speed: 235, mechanismCount: 2, laneCount: 2 },
    { name: "THE MONSOON OVERFLOW", distance: 1200, worldLength: 2750, speed: 250, mechanismCount: 3, laneCount: 3 },
    { name: "THE GRAND RESERVOIR", distance: 1600, worldLength: 3300, speed: 262, mechanismCount: 4, laneCount: 3 },
  ];
  const game = {
    state: "menu",
    route: routes[0],
    routeIndex: 0,
    player: { x: 70, y: 448, width: 32, height: 52, velocityY: 0, grounded: false, facing: 1, walkTime: 0, interactionTime: 0 },
    platforms: [],
    lanes: [],
    obstacles: [],
    conveyor: null,
    mechanisms: [],
    boss: null,
    health: 3,
    damageCooldown: 0,
    validActivations: 0,
    stormFlash: 0,
    windForce: 0,
    windGustUntil: 0,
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
    frameRunning: false,
    waterCooldown: 0,
    floodHits: 0,
    tutorialStep: -1,
    checkpoint: null,
    soundEnabled: true,
    audio: { context: null, noiseBuffer: null, sources: [] },
    completedLevels: [],
    bestScores: {},
    stableCurrentTime: 0,
    levelElapsed: 0,
  };

  const $ = (selector) => document.querySelector(selector);
  const clamp = (value, min, max) => Math.min(max, Math.max(min, value));
  const random = (min, max) => min + Math.random() * (max - min);

  function emptyProgress() {
    return { completedLevels: [], bestScores: {} };
  }

  function loadProgress() {
    let serialized;
    try {
      serialized = window.localStorage.getItem(progressStorageKey);
    } catch (error) {
      console.error("Could not read saved game progress.", error);
      $("#announcer").textContent = "Saved progress is unavailable in this browser.";
      return emptyProgress();
    }
    if (!serialized) return emptyProgress();

    let progress;
    try {
      progress = JSON.parse(serialized);
    } catch (error) {
      console.error("Saved game progress is not valid JSON.", error);
      $("#announcer").textContent = "Saved progress could not be read; completing Route 01 will save a fresh record.";
      return emptyProgress();
    }
    if (!progress || !Array.isArray(progress.completedLevels)
      || !progress.completedLevels.every((level) => Number.isInteger(level) && level >= 0 && level < routes.length)) {
      const error = new TypeError("Saved game progress has an unexpected shape.");
      console.error("Saved game progress is invalid.", error);
      $("#announcer").textContent = "Saved progress could not be read; completing Route 01 will save a fresh record.";
      return emptyProgress();
    }
    const bestScores = progress.bestScores && typeof progress.bestScores === "object" && !Array.isArray(progress.bestScores)
      && Object.entries(progress.bestScores).every(([level, score]) => Number.isInteger(Number(level))
        && Number(level) >= 0 && Number(level) < routes.length && Number.isFinite(score) && score >= 0)
      ? progress.bestScores : {};
    return { completedLevels: [...new Set(progress.completedLevels)], bestScores };
  }

  function saveProgress() {
    try {
      window.localStorage.setItem(progressStorageKey, JSON.stringify({
        completedLevels: game.completedLevels,
        bestScores: game.bestScores,
      }));
      return true;
    } catch (error) {
      console.error("Could not save game progress.", error);
      $("#announcer").textContent = "Route complete, but browser storage could not save your unlock.";
      return false;
    }
  }

  function refreshLevelUnlocks() {
    [
      { button: $("[data-level='1']"), note: $("#level-2-lock"), unlocked: game.completedLevels.includes(0) },
      { button: $("[data-level='2']"), note: $("#level-3-lock"), unlocked: game.completedLevels.includes(1) },
      { button: $("[data-level='3']"), note: $("#level-4-lock"), unlocked: game.completedLevels.includes(2) },
    ].forEach(({ button, note, unlocked }) => {
      if (!button || !note) return;
      button.disabled = !unlocked;
      button.classList.toggle("is-locked", !unlocked);
      note.hidden = unlocked;
    });
    document.querySelectorAll(".level-card[data-level]").forEach((card) => {
      const levelIndex = Number(card.dataset.level);
      const completed = game.completedLevels.includes(levelIndex);
      const best = game.bestScores[levelIndex];
      card.classList.toggle("is-complete", completed);
      let badge = card.querySelector(".level-badge");
      if (completed || best) {
        if (!badge) {
          badge = document.createElement("span");
          badge.className = "level-badge";
          card.appendChild(badge);
        }
        badge.textContent = best ? `✓ ${Number(best).toLocaleString()}` : "✓ DONE";
      } else if (badge) {
        badge.remove();
      }
    });
  }

  function updateSoundButton() {
    const button = $(".sound-toggle");
    if (!button) return;
    button.textContent = game.soundEnabled ? "♫ Sound on" : "♫ Sound off";
    button.setAttribute("aria-pressed", String(game.soundEnabled));
    button.setAttribute("aria-label", game.soundEnabled ? "Mute environmental sounds" : "Enable environmental sounds");
  }

  function createNoiseBuffer(context) {
    const buffer = context.createBuffer(1, context.sampleRate * 2, context.sampleRate);
    const samples = buffer.getChannelData(0);
    for (let index = 0; index < samples.length; index += 1) samples[index] = Math.random() * 2 - 1;
    return buffer;
  }

  function startAmbientAudio() {
    if (!game.soundEnabled) return;
    const AudioContextType = window.AudioContext || window.webkitAudioContext;
    if (!AudioContextType) {
      game.soundEnabled = false;
      updateSoundButton();
      $("#announcer").textContent = "Environmental sounds are not supported by this browser.";
      $(".sound-toggle").disabled = true;
      return;
    }

    const audio = game.audio;
    if (!audio.context) {
      audio.context = new AudioContextType();
      audio.noiseBuffer = createNoiseBuffer(audio.context);
      [
        { type: "lowpass", frequency: 850, volume: .012 },
        { type: "bandpass", frequency: 310, volume: .005 },
      ].forEach((layer) => {
        const source = audio.context.createBufferSource();
        const filter = audio.context.createBiquadFilter();
        const gain = audio.context.createGain();
        source.buffer = audio.noiseBuffer;
        source.loop = true;
        filter.type = layer.type;
        filter.frequency.value = layer.frequency;
        gain.gain.value = layer.volume;
        source.connect(filter);
        filter.connect(gain);
        gain.connect(audio.context.destination);
        source.start();
        audio.sources.push(source);
      });
    }
    if (audio.context.state === "suspended") {
      audio.context.resume().catch(() => {
        $("#announcer").textContent = "Sound could not start. Use the sound button to try again.";
      });
    }
  }

  function pauseAmbientAudio() {
    if (game.audio.context && game.audio.context.state === "running") {
      game.audio.context.suspend().catch(() => {
        $("#announcer").textContent = "Environmental sounds could not be paused.";
      });
    }
  }

  function playTone(startFrequency, endFrequency, duration, waveform, volume) {
    const context = game.audio.context;
    if (!game.soundEnabled || !context || context.state !== "running") return;
    const oscillator = context.createOscillator();
    const gain = context.createGain();
    const now = context.currentTime;
    oscillator.type = waveform;
    oscillator.frequency.setValueAtTime(startFrequency, now);
    oscillator.frequency.exponentialRampToValueAtTime(Math.max(1, endFrequency), now + duration);
    gain.gain.setValueAtTime(.0001, now);
    gain.gain.exponentialRampToValueAtTime(volume, now + .02);
    gain.gain.exponentialRampToValueAtTime(.0001, now + duration);
    oscillator.connect(gain);
    gain.connect(context.destination);
    oscillator.start(now);
    oscillator.stop(now + duration);
  }

  function playSwitchSound(correct) {
    playTone(correct ? 560 : 260, correct ? 760 : 180, .09, "triangle", .025);
  }

  function playSparkSound() {
    playTone(320, 920, .14, "sawtooth", .018);
  }

  function playWaterSplash() {
    const context = game.audio.context;
    if (!game.soundEnabled || !context || context.state !== "running" || !game.audio.noiseBuffer) return;
    const source = context.createBufferSource();
    const filter = context.createBiquadFilter();
    const gain = context.createGain();
    const now = context.currentTime;
    source.buffer = game.audio.noiseBuffer;
    filter.type = "lowpass";
    filter.frequency.setValueAtTime(1200, now);
    filter.frequency.exponentialRampToValueAtTime(260, now + .24);
    gain.gain.setValueAtTime(.0001, now);
    gain.gain.exponentialRampToValueAtTime(.04, now + .025);
    gain.gain.exponentialRampToValueAtTime(.0001, now + .25);
    source.connect(filter);
    filter.connect(gain);
    gain.connect(context.destination);
    source.start(now);
    source.stop(now + .26);
  }

  function startGameLoop() {
    if (game.frameRunning) return;
    game.frameRunning = true;
    requestAnimationFrame(drawGame);
  }

  function setState(nextState) {
    game.state = nextState;
    const activeScreen = nextState === "menu" ? "menu"
      : nextState === "levels" ? "levels"
        : nextState === "instructions" ? "instructions" : "game";
    screens.forEach((screen) => { screen.hidden = screen.dataset.screen !== activeScreen; });
    message.hidden = !["paused", "gameover", "complete"].includes(nextState);
    mechanismPanel.hidden = nextState !== "puzzle";
    if (activeScreen === "game" && ["playing", "puzzle"].includes(nextState)) startGameLoop();
    if (game.soundEnabled && ["playing", "puzzle"].includes(nextState)) startAmbientAudio();
    else pauseAmbientAudio();
    if (["paused", "gameover", "complete", "puzzle"].includes(nextState)) game.lastTime = 0;
  }

  function startRoute(index) {
    if (index > 0 && !game.completedLevels.includes(index - 1)) {
      $("#announcer").textContent = `Complete Route ${String(index).padStart(2, "0")} to unlock ${routes[index].name.toLowerCase()}.`;
      setState("levels");
      return;
    }
    game.routeIndex = clamp(index, 0, routes.length - 1);
    game.route = routes[game.routeIndex];
    message.classList.remove("is-complete");
    $("#completion-summary").hidden = true;
    $("#unlock-level-2").hidden = true;
    $("#retry-checkpoint").hidden = true;
    $("[data-action='resume']").hidden = false;
    game.player = { x: 70, y: 448, width: 32, height: 52, velocityY: 0, grounded: false, facing: 1, walkTime: 0, interactionTime: 0, laneIndex: 0, groundPlatform: null };
    const laneHeights = game.routeIndex === 0 ? [500] : game.routeIndex === 1 ? [500, 372] : [500, 405, 310];
    game.lanes = laneHeights.map((y, index) => ({ index, y }));
    game.platforms = game.routeIndex === 0
      ? [
        { x: game.route.worldLength * .18, width: 190, y: 425 },
        { x: game.route.worldLength * .69, width: 210, y: 420 },
      ]
      : game.routeIndex === 1
        ? [
          { x: game.route.worldLength * .19, width: 170, y: 420, laneIndex: 0 },
          { x: game.route.worldLength * .45, width: 150, y: 300, laneIndex: 1, kind: "moving", minX: game.route.worldLength * .42, maxX: game.route.worldLength * .55, speed: 46, direction: 1 },
          { x: game.route.worldLength * .72, width: 170, y: 424, laneIndex: 0 },
          { x: game.route.worldLength * .82, width: 150, y: 300, laneIndex: 1, kind: "moving", minX: game.route.worldLength * .77, maxX: game.route.worldLength * .88, speed: 42, direction: -1 },
        ]
        : game.routeIndex === 2
          ? [
            { x: game.route.worldLength * .2, width: 155, y: 335, laneIndex: 1, kind: "collapsing", collapsed: false, collapseAt: 0 },
            { x: game.route.worldLength * .43, width: 145, y: 240, laneIndex: 2, kind: "slippery" },
            { x: game.route.worldLength * .67, width: 155, y: 335, laneIndex: 1, kind: "collapsing", collapsed: false, collapseAt: 0 },
            { x: game.route.worldLength * .84, width: 150, y: 240, laneIndex: 2, kind: "slippery" },
          ]
          : [
            { x: game.route.worldLength * .14, width: 145, y: 420, laneIndex: 0, kind: "slippery" },
            { x: game.route.worldLength * .29, width: 140, y: 330, laneIndex: 1, kind: "moving", minX: game.route.worldLength * .25, maxX: game.route.worldLength * .35, speed: 54, direction: 1 },
            { x: game.route.worldLength * .45, width: 150, y: 242, laneIndex: 2, kind: "collapsing", collapsed: false, collapseAt: 0, respawnAt: 0 },
            { x: game.route.worldLength * .61, width: 145, y: 330, laneIndex: 1, kind: "moving", minX: game.route.worldLength * .56, maxX: game.route.worldLength * .66, speed: 60, direction: -1 },
            { x: game.route.worldLength * .74, width: 145, y: 242, laneIndex: 2, kind: "slippery" },
            { x: game.route.worldLength * .85, width: 150, y: 330, laneIndex: 1, kind: "collapsing", collapsed: false, collapseAt: 0, respawnAt: 0 },
          ];
    game.obstacles = game.routeIndex === 0
      ? [{ x: game.route.worldLength * .3, y: 464, width: 42, height: 36, laneIndex: 0 }]
      : game.routeIndex === 1
        ? [
          { x: game.route.worldLength * .36, y: 464, width: 48, height: 36, laneIndex: 0 },
          { x: game.route.worldLength * .56, y: 336, width: 50, height: 36, laneIndex: 1 },
          { x: game.route.worldLength * .88, y: 336, width: 45, height: 34, laneIndex: 1 },
        ]
        : game.routeIndex === 2
          ? [
            { x: game.route.worldLength * .32, y: 464, width: 55, height: 36, laneIndex: 0 },
            { x: game.route.worldLength * .49, y: 369, width: 59, height: 36, laneIndex: 1 },
            { x: game.route.worldLength * .7, y: 274, width: 55, height: 36, laneIndex: 2 },
            { x: game.route.worldLength * .9, y: 369, width: 52, height: 36, laneIndex: 1 },
          ]
          : [
            { x: game.route.worldLength * .18, y: 464, width: 52, height: 36, laneIndex: 0 },
            { x: game.route.worldLength * .35, y: 369, width: 56, height: 36, laneIndex: 1 },
            { x: game.route.worldLength * .52, y: 274, width: 56, height: 36, laneIndex: 2 },
            { x: game.route.worldLength * .67, y: 464, width: 58, height: 36, laneIndex: 0 },
            { x: game.route.worldLength * .79, y: 369, width: 54, height: 36, laneIndex: 1 },
            { x: game.route.worldLength * .88, y: 274, width: 50, height: 36, laneIndex: 2 },
          ];
    game.conveyor = game.routeIndex === 0
      ? { x: game.route.worldLength * .42, width: 190, y: 500, speed: 48, direction: 1 }
      : game.routeIndex === 1
        ? { x: game.route.worldLength * .52, width: 190, y: laneHeights[1], laneIndex: 1, speed: 56, direction: 1, minX: game.route.worldLength * .44, maxX: game.route.worldLength * .6, reversals: 0 }
        : game.routeIndex === 3
          ? { x: game.route.worldLength * .4, width: 220, y: laneHeights[0], laneIndex: 0, speed: 66, direction: -1, minX: game.route.worldLength * .31, maxX: game.route.worldLength * .5, reversals: 0 }
          : null;
    const mechanismFractions = game.routeIndex === 0 ? [.57] : game.routeIndex === 1 ? [.34, .74] : game.routeIndex === 2 ? [.26, .53, .8] : [.22, .42, .63, .83];
    const mechanismLanes = game.routeIndex === 0 ? [0] : game.routeIndex === 1 ? [0, 1] : game.routeIndex === 2 ? [0, 1, 2] : [0, 1, 2, 1];
    const hardSequences = [
      [{ positive: 1, negative: 0 }, { positive: 0, negative: 1 }, { positive: 1, negative: 1 }, { positive: 0, negative: 0 }],
      [{ positive: 0, negative: 1 }, { positive: 1, negative: 1 }, { positive: 1, negative: 0 }, { positive: 0, negative: 0 }],
      [{ positive: 1, negative: 1 }, { positive: 0, negative: 0 }, { positive: 0, negative: 1 }, { positive: 1, negative: 0 }],
    ];
    const finaleSequences = [
      [{ positive: 1, negative: 0 }, { positive: 1, negative: 1 }, { positive: 0, negative: 1 }, { positive: 0, negative: 0 }, { positive: 1, negative: 0 }],
      [{ positive: 0, negative: 1 }, { positive: 0, negative: 0 }, { positive: 1, negative: 1 }, { positive: 1, negative: 0 }, { positive: 0, negative: 1 }],
      [{ positive: 1, negative: 1 }, { positive: 0, negative: 1 }, { positive: 1, negative: 0 }, { positive: 0, negative: 0 }, { positive: 1, negative: 1 }],
      [{ positive: 0, negative: 0 }, { positive: 1, negative: 0 }, { positive: 1, negative: 1 }, { positive: 0, negative: 1 }, { positive: 0, negative: 0 }],
    ];
    game.mechanisms = mechanismFractions.map((fraction, index) => {
      const phaseSequence = game.routeIndex === 3 ? finaleSequences[index]
        : game.routeIndex === 2 ? hardSequences[index]
          : [{ positive: 1, negative: 0 }, { positive: 0, negative: 1 }];
      return {
        x: game.route.worldLength * fraction,
        y: laneHeights[mechanismLanes[index]],
        laneIndex: mechanismLanes[index],
        active: false,
        phase: index * 1.6,
        brushes: { positive: 0, negative: 0 },
        required: { ...phaseSequence[0] },
        phaseSequence,
        phaseIndex: 0,
        feedback: "",
        feedbackUntil: 0,
        currentOn: false,
        commutatorPhase: 0,
        phasePeriod: game.routeIndex === 0 ? 8.5 : game.routeIndex === 1 ? 7.2 : game.routeIndex === 2 ? 5.2 : 4.8,
        minPhasePeriod: game.routeIndex === 0 ? 6.3 : game.routeIndex === 1 ? 5.4 : game.routeIndex === 2 ? 3.8 : 3.4,
        nextPhaseAt: 0,
        phaseTransitionUntil: 0,
        transitionOldPhase: 0,
        transitionResolved: false,
        timingFlips: 0,
        waterLevel: game.routeIndex === 3 ? .26 : .2,
        gateOpening: game.routeIndex === 0 ? .35 : game.routeIndex === 1 ? .66 : game.routeIndex === 2 ? .95 : .88,
        pressure: .3,
        overflowing: false,
        splashStartedAt: 0,
        splashUntil: 0,
        surgeUntil: 0,
      };
    });
    game.health = 3;
    game.damageCooldown = 0;
    game.validActivations = 0;
    game.boss = game.routeIndex === 2 ? {
      name: "THE MONSOON BREAKER",
      health: 100,
      maxHealth: 100,
      timeRemaining: 110,
      attackIndex: 0,
      nextAttackAt: 7,
      attackType: "",
      attackAt: 0,
      attackUntil: 0,
      attackApplied: false,
      attackLane: 0,
      attackX: 0,
    } : game.routeIndex === 3 ? {
      name: "THE DYNAMO WARDEN",
      health: 120,
      maxHealth: 120,
      timeRemaining: levelFourTimeLimit,
      attackIndex: 0,
      nextAttackAt: 6,
      attackType: "",
      attackAt: 0,
      attackUntil: 0,
      attackApplied: false,
      attackLane: 0,
      attackX: 0,
      attackDirection: -1,
    } : null;
    game.stormFlash = 0;
    game.windForce = 0;
    game.windGustUntil = 0;
    game.lossReason = "";
    game.distance = 0;
    game.score = 0;
    game.roadOffset = 0;
    game.worldTime = 0;
    game.levelElapsed = 0;
    game.stableCurrentTime = 0;
    game.cameraX = 0;
    game.waterCooldown = 0;
    game.floodHits = 0;
    seedRain();
    updateHud();
    $("#hud-route-name").textContent = game.route.name;
    $("#hud-target").textContent = game.route.distance;
    setTutorialStep(game.routeIndex === 0 ? 0 : -1);
    saveCheckpoint();
    setState("playing");
  }

  function setTutorialStep(step) {
    game.tutorialStep = step;
    const card = $("#tutorial-card");
    card.hidden = step < 0;
    document.querySelectorAll(".tutorial-highlight").forEach((item) => item.classList.remove("tutorial-highlight"));
    if (step < 0) return;
    const lessons = [
      ["Walk the terraces", "Use ← → or A / D to follow the trail. Move toward the glowing copper wheel.", "Move left or right to continue."],
      ["Jump the rocks", "Press ↑, W, or Space to jump. The little stones are solid, but the high platforms are safe.", "Jump once to continue."],
      ["Find the commutator", "Stand close to the wheel and press E or Enter. On touch screens, tap the ⚡ button.", "Open the glowing mechanism to continue."],
      ["Flip the brush contacts", "Match each brush to its highlighted segment. A correct pair closes the direct-current circuit.", "Flip a brush contact to continue."],
      ["Test the current", "When both contacts match, test the current. A wrong connection interrupts power and raises pressure.", "Connect the current to continue."],
      ["Control the water", "Use the sluice slider to lower pressure. If power drops, the channel rises faster.", "Adjust the gate to continue."],
      ["Keep the rotor in time", "Your first turn is slow. Flip both brushes during FLIP NOW; each clean reversal speeds the rotor a little.", "Catch one rotor reversal to finish the guide."],
      ["You’re ready", "Hold direct current steady for three seconds with no overflow, then reach the finish flag. Your checkpoints save each repaired wheel.", "Tutorial complete."],
    ];
    const [title, copy, prompt] = lessons[Math.min(step, lessons.length - 1)];
    $("#tutorial-step-label").textContent = step === 7 ? "GUIDE COMPLETE" : `GUIDE ${step + 1} / 7`;
    $("#tutorial-title").textContent = title;
    $("#tutorial-copy").textContent = step === 7 ? copy : `${copy} ${prompt}`;
    $("#tutorial-progress-fill").style.width = `${Math.min(100, (step / 7) * 100)}%`;
    card.classList.toggle("is-complete", step === 7);
    const highlights = {
      0: [".control-button[data-steer='left']", ".control-button[data-steer='right']"],
      1: ["[data-control='jump']"],
      2: ["[data-control='interact']"],
      3: [".brush-toggle[data-brush='positive']", ".brush-toggle[data-brush='negative']"],
      4: [".circuit-check"],
      5: ["#sluice-control"],
      6: [".rotor-timing", ".synchronized-flip"],
    };
    (highlights[step] || []).forEach((selector) => {
      document.querySelectorAll(selector).forEach((item) => item.classList.add("tutorial-highlight"));
    });
  }

  function advanceTutorial(from, to) {
    if (game.routeIndex === 0 && game.tutorialStep === from) setTutorialStep(to);
  }

  function saveCheckpoint() {
    game.checkpoint = {
      x: game.player.x,
      laneIndex: game.player.laneIndex,
      score: game.score,
      tutorialStep: game.tutorialStep,
      stableCurrentTime: game.stableCurrentTime,
      levelElapsed: game.levelElapsed,
      health: game.health,
      validActivations: game.validActivations,
      conveyor: game.conveyor ? { x: game.conveyor.x, direction: game.conveyor.direction, reversals: game.conveyor.reversals || 0 } : null,
      boss: game.boss ? { health: game.boss.health, timeRemaining: game.boss.timeRemaining } : null,
      platforms: game.platforms.map((platform) => ({
        x: platform.x,
        direction: platform.direction || 1,
        collapsed: Boolean(platform.collapsed),
        collapseAt: platform.collapseAt || 0,
        respawnAt: platform.respawnAt || 0,
      })),
      mechanisms: game.mechanisms.map((mechanism) => ({
        active: mechanism.active,
        currentOn: mechanism.currentOn,
        brushes: { ...mechanism.brushes },
        commutatorPhase: mechanism.commutatorPhase,
        timingFlips: mechanism.timingFlips,
        phasePeriod: mechanism.phasePeriod,
        waterLevel: mechanism.waterLevel,
        gateOpening: mechanism.gateOpening,
        pressure: mechanism.pressure,
        overflowing: mechanism.overflowing,
        nextPhaseIn: Math.max(0, mechanism.nextPhaseAt - game.worldTime),
      })),
    };
  }

  function retryCheckpoint() {
    const checkpoint = game.checkpoint;
    if (!checkpoint) return;
    const savedLane = game.lanes[checkpoint.laneIndex];
    game.player = {
      ...game.player,
      x: checkpoint.x,
      y: savedLane.y - game.player.height,
      laneIndex: checkpoint.laneIndex,
      velocityY: 0,
      velocityX: 0,
      grounded: true,
      groundPlatform: null,
      interactionTime: 0,
    };
    game.score = checkpoint.score;
    game.stableCurrentTime = checkpoint.stableCurrentTime;
    game.levelElapsed = checkpoint.levelElapsed;
    game.health = checkpoint.health;
    game.validActivations = checkpoint.validActivations;
    if (game.conveyor && checkpoint.conveyor) Object.assign(game.conveyor, checkpoint.conveyor);
    game.platforms.forEach((platform, index) => Object.assign(platform, checkpoint.platforms[index]));
    if (game.boss && checkpoint.boss) {
      Object.assign(game.boss, checkpoint.boss, {
        attackType: "",
        attackApplied: false,
        nextAttackAt: game.worldTime + 3,
      });
    }
    game.floodHits = 0;
    game.waterCooldown = 0;
    game.keys.clear();
    game.mechanisms.forEach((mechanism, index) => {
      const saved = checkpoint.mechanisms[index];
      Object.assign(mechanism, saved, {
        brushes: { ...saved.brushes },
        required: { ...phasePattern(mechanism, saved.commutatorPhase) },
        nextPhaseAt: saved.currentOn ? game.worldTime + Math.max(2, saved.nextPhaseIn) : 0,
        phaseTransitionUntil: 0,
        transitionResolved: true,
      });
    });
    setTutorialStep(checkpoint.tutorialStep);
    $("#retry-checkpoint").hidden = true;
    game.cameraX = clamp(game.player.x - canvas.width * .38, 0, game.route.worldLength - canvas.width);
    game.roadOffset = game.cameraX;
    updateHud();
    setState("playing");
  }

  function updateHud() {
    const travelled = Math.min(game.route.distance, Math.floor(game.player.x / game.route.worldLength * game.route.distance));
    $("#hud-distance").textContent = travelled;
    const liveCount = game.mechanisms.filter((mechanism) => mechanism.currentOn).length;
    $("#hud-score").textContent = `${liveCount}/${game.mechanisms.length} ON`;
    const pressure = Math.max(0, ...game.mechanisms.map((mechanism) => mechanism.pressure));
    const overflow = game.mechanisms.some((mechanism) => mechanism.overflowing);
    $("#hud-water").textContent = overflow ? "OVERFLOW" : pressure > .86 ? "HIGH" : pressure > .56 ? "RISING" : "LOW";
    $("#hud-lane").textContent = `LANE ${game.player.laneIndex + 1} / ${game.lanes.length}`;
    $("#hud-hearts").textContent = `${"♥ ".repeat(game.health).trim()}${"♡ ".repeat(3 - game.health).trim()}`.trim();
    $("#hud-hearts").setAttribute("aria-label", `${game.health} of 3 health`);
    $("#progress-fill").style.width = `${Math.min(100, (travelled / game.route.distance) * 100)}%`;
    $(".control-lane").hidden = game.lanes.length < 2;
    $("#boss-hud").hidden = !game.boss;
    if (game.boss) {
      const bossName = game.boss.name || "THE MONSOON BREAKER";
      const isWarden = game.routeIndex === 3;
      $("#boss-name").textContent = bossName;
      $("#boss-countdown").textContent = formatClock(Math.ceil(game.boss.timeRemaining));
      $("#boss-health-fill").style.width = `${(game.boss.health / game.boss.maxHealth) * 100}%`;
      const attackMessage = game.boss.attackType === "surge" ? "Water surge warning — open each gate."
        : game.boss.attackType === "blackout" ? "Electrical failure warning — prepare to reconnect a current."
          : game.boss.attackType === "crosswind" ? "Gale crosswind warning — brace against the wind."
            : game.boss.attackType === "lightning" ? `Lightning targeting lane ${game.boss.attackLane + 1} — change lanes or jump.`
              : game.boss.health <= 0
                ? isWarden ? "The Warden is quiet. Reach the dam with all four currents stable." : "The Breaker is down. Keep all three currents stable and reach the finish."
                : isWarden ? "Restore all four currents to overload the Warden." : "Restore all three currents to weaken the Breaker.";
      $("#boss-warning").textContent = attackMessage;
    }
  }

  function formatClock(seconds) {
    const minutes = Math.floor(seconds / 60);
    const remainder = seconds % 60;
    return `${minutes}:${String(remainder).padStart(2, "0")}`;
  }

  function updateFinalObjective(dt) {
    game.damageCooldown = Math.max(0, game.damageCooldown - dt);
    const banner = $("#objective-banner");
    banner.hidden = game.routeIndex !== 0;
    if (game.routeIndex !== 0) return;

    game.levelElapsed += dt;
    const mechanism = game.mechanisms[0];
    const stable = mechanism.currentOn && mechanism.timingFlips > 0 && !mechanism.overflowing;
    game.stableCurrentTime = stable
      ? Math.min(stableCurrentTarget, game.stableCurrentTime + dt)
      : 0;

    let instruction = "Restore the commutator to start the current.";
    if (mechanism.active && !mechanism.currentOn) instruction = "Reconnect the brushes; interrupted current cannot count as stable.";
    else if (mechanism.currentOn && mechanism.timingFlips === 0) instruction = "Catch one rotor reversal, then hold the current steady.";
    else if (mechanism.overflowing) instruction = "Open the sluice gate and clear the overflow.";
    else if (game.stableCurrentTime < stableCurrentTarget) {
      instruction = `Keep current steady and water below overflow for ${Math.ceil(stableCurrentTarget - game.stableCurrentTime)} more seconds.`;
    } else instruction = "Current stable and sluice clear. Reach the finish flag.";

    const copy = $("#objective-copy");
    if (copy.textContent !== instruction) copy.textContent = instruction;
    const remaining = Math.max(0, Math.ceil(levelOneTimeLimit - game.levelElapsed));
    const clock = $("#objective-clock");
    const timeLabel = formatClock(remaining);
    if (clock.textContent !== timeLabel) clock.textContent = timeLabel;
    $("#objective-progress-fill").style.width = `${(game.stableCurrentTime / stableCurrentTarget) * 100}%`;
  }

  function routeRequirementsMet() {
    const circuitsReady = game.mechanisms.every((mechanism) => mechanism.currentOn
      && (game.routeIndex === 0
        ? mechanism.timingFlips > 0 && !mechanism.overflowing && game.stableCurrentTime >= stableCurrentTarget
        : mechanism.timingFlips > 0));
    const needsBoss = game.routeIndex === 2 || game.routeIndex === 3;
    return circuitsReady && (!needsBoss || Boolean(game.boss && game.boss.health <= 0));
  }

  function calculateCompletionScore() {
    const powered = game.mechanisms.filter((mechanism) => mechanism.currentOn).length;
    const base = powered * 1000;
    const stability = game.routeIndex === 0
      ? Math.round(game.stableCurrentTime * 100)
      : game.boss && game.boss.health <= 0 ? (game.routeIndex === 3 ? 1000 : 600) : 0;
    const water = game.mechanisms.filter((mechanism) => !mechanism.overflowing).length * 250;
    const remainingSeconds = game.routeIndex === 0
      ? Math.max(0, Math.ceil(levelOneTimeLimit - game.levelElapsed))
      : game.boss ? Math.max(0, Math.ceil(game.boss.timeRemaining)) : 0;
    const time = remainingSeconds * 25;
    return { base, stability, water, time, remainingSeconds, total: base + stability + water + time };
  }

  function showResult(won) {
    const isLevelOne = game.routeIndex === 0;
    const isFinale = game.routeIndex === routes.length - 1;
    const stormDefeat = !won && (game.routeIndex === 2 || game.routeIndex === 3);
    $("#message-eyebrow").textContent = won
      ? isFinale ? "ALL FOUR WATERWAYS RESTORED" : "THE WATER IS FLOWING"
      : stormDefeat ? "THE STORM TOOK THE TRAIL" : "CHANNEL OVERFLOW";
    $("#message-title").innerHTML = won
      ? isLevelOne ? "Current steady<span>.</span>" : isFinale ? "The reservoir sings<span>.</span>" : "The valley is alive<span>.</span>"
      : stormDefeat ? "Ride out the storm<span>.</span>" : "The water got ahead<span>.</span>";
    $("#message-copy").textContent = won
      ? isLevelOne
        ? "You held direct current steady, kept the sluice below overflow, and completed The First Current."
        : isFinale
          ? "You calmed the Dynamo Warden and restored every commutator from Lower Valley to The Grand Reservoir."
          : `You powered every commutator on ${game.route.name.toLowerCase()}. The terraces are glowing again.`
      : game.lossReason || `Your last checkpoint is safe. Retry there with ${game.score} of ${game.mechanisms.length} commutators still powered.`;
    message.classList.toggle("is-complete", won);
    $("#completion-summary").hidden = !won;
    $("#unlock-level-2").hidden = !(won && game.routeIndex < routes.length - 1);
    let progressSaved = true;
    if (won) {
      const score = calculateCompletionScore();
      const previousBest = game.bestScores[game.routeIndex] || 0;
      game.bestScores[game.routeIndex] = Math.max(previousBest, score.total);
      $("#completion-score").textContent = `${score.total.toLocaleString()}${score.total >= previousBest ? " · NEW BEST" : ""}`;
      $("#completion-base").textContent = `+${score.base.toLocaleString()}`;
      $("#completion-stability").textContent = `+${score.stability.toLocaleString()}`;
      $("#completion-water").textContent = `+${score.water.toLocaleString()}`;
      $("#completion-time").textContent = `${formatClock(score.remainingSeconds)} · +${score.time.toLocaleString()}`;
      $("#unlock-level-2 span").textContent = `Level ${game.routeIndex + 2} unlocked — continue`;
      if (!game.completedLevels.includes(game.routeIndex)) game.completedLevels.push(game.routeIndex);
      progressSaved = saveProgress();
      refreshLevelUnlocks();
    }
    $("[data-action='resume']").hidden = true;
    $("#retry-checkpoint").hidden = won;
    setState(won ? "complete" : "gameover");
    $("#announcer").textContent = won
      ? isLevelOne
        ? progressSaved ? "Route one complete. Level two is unlocked and saved." : "Route one complete. Level two is unlocked for this visit, but could not be saved."
        : progressSaved ? "Route complete. Progress and score saved." : "Route complete, but progress could not be saved."
      : game.lossReason || "Channel overflow. Retry from your last checkpoint.";
  }

  function pauseGame() {
    if (game.state !== "playing") return;
    message.classList.remove("is-complete");
    $("#completion-summary").hidden = true;
    $("#unlock-level-2").hidden = true;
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
    } else if (action === "retry-checkpoint") {
      retryCheckpoint();
    } else if (action === "skip-tutorial") {
      setTutorialStep(-1);
      if (game.checkpoint) game.checkpoint.tutorialStep = -1;
    } else if (action === "puzzle-close") {
      if (game.state === "puzzle") {
        game.puzzleMechanism = null;
        setState("playing");
      }
    } else if (action === "check-current") {
      checkCurrent();
    } else if (action === "flip-brushes") {
      flipBrushesTogether();
    } else if (action === "unlock-level-2") {
      startRoute(game.routeIndex + 1);
    } else if (action === "sound-toggle") {
      game.soundEnabled = !game.soundEnabled;
      updateSoundButton();
      if (game.soundEnabled && ["playing", "puzzle"].includes(game.state)) startAmbientAudio();
      else pauseAmbientAudio();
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
    const count = game.routeIndex === 3 ? 210 : game.routeIndex === 2 ? 165 : game.routeIndex === 1 ? 110 : 85;
    game.rain = Array.from({ length: count }, () => ({
      x: random(0, canvas.width), y: random(0, canvas.height),
      length: random(8, game.routeIndex === 3 ? 29 : 24), speed: random(90, game.routeIndex === 3 ? 250 : 210),
    }));
  }

  function lerpChannel(from, to, t) {
    return Math.round(from + (to - from) * clamp(t, 0, 1));
  }

  function drawBackground(dt) {
    const width = canvas.width;
    const height = canvas.height;
    game.worldTime += dt;
    const sky = ctx.createLinearGradient(0, 0, 0, height * .53);
    if (game.routeIndex === 3) {
      const liveRatio = game.mechanisms.length
        ? game.mechanisms.filter((mechanism) => mechanism.currentOn).length / game.mechanisms.length
        : 0;
      const cleared = game.boss && game.boss.health <= 0 ? 1 : liveRatio * .72;
      sky.addColorStop(0, `rgb(${lerpChannel(38, 72, cleared)}, ${lerpChannel(54, 118, cleared)}, ${lerpChannel(84, 134, cleared)})`);
      sky.addColorStop(.52, `rgb(${lerpChannel(68, 152, cleared)}, ${lerpChannel(88, 184, cleared)}, ${lerpChannel(112, 174, cleared)})`);
      sky.addColorStop(1, `rgb(${lerpChannel(124, 236, cleared)}, ${lerpChannel(128, 206, cleared)}, ${lerpChannel(138, 154, cleared)})`);
    } else {
      sky.addColorStop(0, "#718d9b");
      sky.addColorStop(.52, "#b2c5bd");
      sky.addColorStop(1, "#d5cba7");
    }
    ctx.fillStyle = sky;
    ctx.fillRect(0, 0, width, height);
    if (game.routeIndex === 3) {
      const glowStrength = game.boss && game.boss.health <= 0 ? .58 : .24;
      const horizonGlow = ctx.createRadialGradient(width * .78, height * .34, 18, width * .78, height * .34, 240);
      horizonGlow.addColorStop(0, `rgba(244, 209, 138, ${glowStrength})`);
      horizonGlow.addColorStop(1, "rgba(244, 209, 138, 0)");
      ctx.fillStyle = horizonGlow;
      ctx.fillRect(0, 0, width, height * .65);
    }
    drawCloud(125 - (game.worldTime * 5 % 1120) - game.cameraX * .035, 86, .86, .67);
    drawCloud(510 - (game.worldTime * 8 % 1120) - game.cameraX * .055, 125, 1.15, .55);
    drawCloud(950 - (game.worldTime * 4 % 1120) - game.cameraX * .025, 66, .72, .62);
    drawHills();
    drawTerraces();
    drawPaddyDetails();
    const rainMultiplier = game.routeIndex === 3 ? 1.95 : game.routeIndex === 2 ? 1.7 : 1;
    const windSlant = game.routeIndex === 3 ? -82 - (game.windForce || 0) * .25 : -36;
    game.rain.forEach((drop) => {
      drop.y += drop.speed * dt * rainMultiplier;
      drop.x += windSlant * dt;
      if (drop.y > height) { drop.y = -drop.length; drop.x = random(0, width); }
      if (drop.x < 0) drop.x = width;
      if (drop.x > width) drop.x = 0;
      ctx.strokeStyle = game.routeIndex === 3 ? "rgba(202, 228, 244, .5)"
        : game.routeIndex === 2 ? "rgba(215, 231, 238, .48)" : "rgba(206, 228, 230, .29)";
      ctx.lineWidth = game.routeIndex === 3 ? 1.15 : 1;
      ctx.beginPath();
      ctx.moveTo(drop.x, drop.y);
      ctx.lineTo(drop.x + (game.routeIndex === 3 ? -6 : -3), drop.y + drop.length);
      ctx.stroke();
    });
    if (game.stormFlash > 0) {
      ctx.fillStyle = `rgba(222, 239, 255, ${Math.min(.42, game.stormFlash * 1.3)})`;
      ctx.fillRect(0, 0, width, height);
    }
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

  function drawWaterChannels(cameraX) {
    game.mechanisms.forEach((mechanism) => {
      const x = mechanism.x - cameraX;
      if (x < -150 || x > canvas.width + 150) return;
      const spill = Math.max(0, mechanism.waterLevel - .58) * 78;
      const waterDepth = 7 + mechanism.waterLevel * 15 + spill;
      const channelBottom = mechanism.y;
      const surfaceY = channelBottom - waterDepth;
      ctx.fillStyle = "#4b5943";
      roundRect(ctx, x - 88, channelBottom - 22, 176, 25, 4);
      ctx.fill();

      const water = ctx.createLinearGradient(0, surfaceY, 0, channelBottom + 1);
      water.addColorStop(0, mechanism.overflowing ? "#7ed6cc" : "#62bdb7");
      water.addColorStop(.24, "#428f91");
      water.addColorStop(1, "#315d67");
      ctx.fillStyle = water;
      ctx.beginPath();
      ctx.moveTo(x - 86, surfaceY + Math.sin(game.worldTime * 2 + mechanism.phase) * 2);
      for (let point = 0; point <= 16; point += 1) {
        const px = x - 86 + point * 10.75;
        const py = surfaceY + Math.sin(game.worldTime * (2.5 + mechanism.pressure) + point * .8 + mechanism.phase) * (1.5 + mechanism.pressure * 1.7);
        ctx.lineTo(px, py);
      }
      ctx.lineTo(x + 86, channelBottom + 1);
      ctx.lineTo(x - 86, channelBottom + 1);
      ctx.closePath();
      ctx.fill();

      ctx.strokeStyle = mechanism.overflowing ? "rgba(231, 252, 221, .95)" : "rgba(190, 239, 218, .8)";
      ctx.lineWidth = mechanism.overflowing ? 2.5 : 1.5;
      ctx.beginPath();
      for (let point = 0; point <= 16; point += 1) {
        const px = x - 86 + point * 10.75;
        const py = surfaceY + Math.sin(game.worldTime * (2.5 + mechanism.pressure) + point * .8 + mechanism.phase) * (1.5 + mechanism.pressure * 1.7);
        if (point === 0) ctx.moveTo(px, py);
        else ctx.lineTo(px, py);
      }
      ctx.stroke();

      for (let glint = 0; glint < 4; glint += 1) {
        const glintX = x - 70 + ((game.worldTime * (24 + mechanism.pressure * 36) + glint * 47 + mechanism.phase * 11) % 140);
        const glintY = surfaceY + 5 + Math.sin(glintX * .09 + game.worldTime * 3) * 2;
        ctx.strokeStyle = `rgba(218, 251, 221, ${.55 + mechanism.pressure * .2})`;
        ctx.lineWidth = 1.3;
        ctx.beginPath();
        ctx.moveTo(glintX, glintY);
        ctx.lineTo(glintX + 8, glintY - 1);
        ctx.stroke();
      }

      if (game.worldTime < mechanism.splashUntil) {
        const splashProgress = clamp((game.worldTime - mechanism.splashStartedAt) / .68, 0, 1);
        ctx.strokeStyle = `rgba(222, 250, 225, ${1 - splashProgress})`;
        ctx.lineWidth = 1.5;
        ctx.beginPath();
        ctx.ellipse(x, surfaceY + 4, 8 + splashProgress * 38, 2 + splashProgress * 4, 0, 0, Math.PI * 2);
        ctx.stroke();
        for (let drop = 0; drop < 6; drop += 1) {
          const direction = drop % 2 ? 1 : -1;
          const travel = splashProgress * (15 + (drop % 3) * 6);
          const dropY = surfaceY - Math.sin(splashProgress * Math.PI) * (20 + (drop % 3) * 5);
          ctx.fillStyle = `rgba(225, 251, 230, ${1 - splashProgress})`;
          ctx.beginPath();
          ctx.ellipse(x + direction * travel, dropY, 1.5, 3, direction * .3, 0, Math.PI * 2);
          ctx.fill();
        }
      }

      const gateY = channelBottom - 12 - mechanism.gateOpening * 13;
      ctx.fillStyle = "#796246";
      ctx.fillRect(x - 51, gateY - 4, 5, 25);
      ctx.fillRect(x + 46, gateY - 4, 5, 25);
      ctx.fillStyle = "#b28a58";
      ctx.fillRect(x - 47, gateY, 93, 5);
      for (let slat = -36; slat <= 36; slat += 18) {
        ctx.fillStyle = "#d0aa70";
        ctx.fillRect(x + slat, gateY + 5, 4, Math.max(3, 12 - mechanism.gateOpening * 9));
      }

      if (spill > 10) {
        ctx.fillStyle = mechanism.overflowing ? "rgba(177, 235, 220, .66)" : "rgba(96, 188, 180, .42)";
        ctx.beginPath();
        ctx.ellipse(x, channelBottom - 3, 66, 4 + spill * .08, 0, 0, Math.PI * 2);
        ctx.fill();
      }
      if (mechanism.overflowing) {
        for (let drop = 0; drop < 5; drop += 1) {
          const dx = x - 52 + ((game.worldTime * 42 + drop * 26 + mechanism.phase * 9) % 104);
          const dy = channelBottom - 14 + Math.sin(game.worldTime * 7 + drop) * 6;
          ctx.fillStyle = "rgba(197, 244, 224, .86)";
          ctx.beginPath();
          ctx.ellipse(dx, dy, 2, 4, -.35, 0, Math.PI * 2);
          ctx.fill();
        }
      }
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

    game.lanes.slice(1).forEach((lane) => {
      ctx.fillStyle = "#745e44";
      ctx.fillRect(0, lane.y, canvas.width, 25);
      ctx.fillStyle = "#8fa85e";
      ctx.fillRect(0, lane.y - 5, canvas.width, 8);
      ctx.fillStyle = "#d1d08b";
      ctx.fillRect(0, lane.y - 5, canvas.width, 2);
      ctx.fillStyle = "rgba(54, 68, 51, .42)";
      for (let support = 60; support < canvas.width; support += 145) {
        ctx.fillRect(support - 3, lane.y + 25, 6, Math.max(0, game.lanes[lane.index - 1].y - lane.y - 25));
      }
    });

    game.platforms.forEach((platform) => {
      const x = platform.x - cameraX;
      if (x + platform.width < -10 || x > canvas.width + 10) return;
      if (platform.collapsed) {
        if (platform.respawnAt) {
          ctx.save();
          ctx.strokeStyle = "rgba(186, 214, 212, .35)";
          ctx.setLineDash([6, 6]);
          ctx.lineWidth = 2;
          ctx.strokeRect(x, platform.y - 3, platform.width, 22);
          ctx.restore();
        }
        return;
      }
      ctx.fillStyle = platform.kind === "collapsing" ? "#8c6745" : platform.kind === "slippery" ? "#4e6270" : "#765f43";
      ctx.fillRect(x, platform.y, platform.width, 29);
      ctx.fillStyle = platform.kind === "moving" ? "#9fc9a2" : platform.kind === "slippery" ? "#8fc1d4" : "#8b704b";
      ctx.fillRect(x, platform.y + 13, platform.width, 5);
      ctx.fillStyle = platform.kind === "collapsing" ? "#b98b5e" : platform.kind === "slippery" ? "#7ea8b5" : "#91a85d";
      ctx.fillRect(x - 4, platform.y - 5, platform.width + 8, 8);
      ctx.fillStyle = platform.kind === "slippery" ? "#d5f0f7" : "#cad08b";
      ctx.fillRect(x - 4, platform.y - 5, platform.width + 8, 2);
      if (platform.kind === "collapsing" && platform.collapseAt) {
        const crack = clamp(1 - (platform.collapseAt - game.worldTime) / 1.8, 0, 1);
        ctx.strokeStyle = `rgba(46, 39, 31, ${crack})`;
        ctx.lineWidth = 2;
        ctx.beginPath();
        ctx.moveTo(x + platform.width * .45, platform.y - 4);
        ctx.lineTo(x + platform.width * .5, platform.y + 7);
        ctx.lineTo(x + platform.width * .43, platform.y + 15);
        ctx.stroke();
      }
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

  function drawConveyor(cameraX) {
    if (!game.conveyor) return;
    const belt = game.conveyor;
    const x = belt.x - cameraX;
    if (x + belt.width < 0 || x > canvas.width) return;
    const y = belt.y;
    ctx.fillStyle = "#544c3c";
    roundRect(ctx, x, y - 10, belt.width, 12, 4);
    ctx.fill();
    ctx.fillStyle = "#b5925e";
    ctx.fillRect(x + 5, y - 8, belt.width - 10, 3);
    ctx.fillStyle = "#756347";
    ctx.fillRect(x + 8, y + 3, 5, 14);
    ctx.fillRect(x + belt.width - 13, y + 3, 5, 14);
    ctx.fillStyle = "#dfc084";
    ctx.beginPath();
    ctx.arc(x + 5, y - 4, 5, 0, Math.PI * 2);
    ctx.arc(x + belt.width - 5, y - 4, 5, 0, Math.PI * 2);
    ctx.fill();
    ctx.save();
    ctx.beginPath();
    ctx.rect(x + 8, y - 8, belt.width - 16, 5);
    ctx.clip();
    const offset = (game.worldTime * 62 * game.conveyor.direction % 25 + 25) % 25;
    ctx.strokeStyle = "#efdaa2";
    ctx.lineWidth = 2;
    for (let mark = -25; mark < belt.width + 25; mark += 25) {
      ctx.beginPath();
      ctx.moveTo(x + mark + offset, y - 8);
      ctx.lineTo(x + mark + offset + 8, y - 4);
      ctx.stroke();
    }
    ctx.restore();
  }

  function drawReservoirDam(cameraX) {
    if (game.routeIndex !== 3) return;
    const x = game.route.worldLength - 68 - cameraX;
    if (x < -190 || x > canvas.width + 190) return;
    const ready = routeRequirementsMet();
    ctx.save();
    ctx.fillStyle = "#3a4c5e";
    roundRect(ctx, x - 48, 225, 118, 275, 8);
    ctx.fill();
    ctx.fillStyle = "#2b3b4b";
    roundRect(ctx, x - 34, 245, 28, 255, 4);
    ctx.fill();
    roundRect(ctx, x + 28, 245, 28, 255, 4);
    ctx.fill();
    const spillway = ctx.createLinearGradient(0, 260, 0, 500);
    spillway.addColorStop(0, ready ? "#a4e2ca" : "#649ab0");
    spillway.addColorStop(1, ready ? "#4d9d9c" : "#2f576c");
    ctx.fillStyle = spillway;
    ctx.fillRect(x - 28, 260, 16, 238);
    ctx.fillRect(x + 34, 260, 16, 238);
    ctx.fillStyle = "#d4b77a";
    ctx.fillRect(x - 54, 220, 130, 8);
    ctx.fillStyle = ready ? "#f2df9c" : "#8098ab";
    if (ready) {
      ctx.shadowColor = "#f0d48f";
      ctx.shadowBlur = 24;
    }
    ctx.beginPath();
    ctx.arc(x + 11, 204, 15, 0, Math.PI * 2);
    ctx.fill();
    ctx.shadowBlur = 0;
    ctx.strokeStyle = "#f0d48f";
    ctx.lineWidth = 2.5;
    ctx.beginPath();
    ctx.arc(x + 11, 204, 22, Math.PI, Math.PI * 2);
    ctx.stroke();
    ctx.fillStyle = "#eef5f2";
    ctx.font = "8px 'DM Mono', monospace";
    ctx.textAlign = "center";
    ctx.fillText(ready ? "RESERVOIR ONLINE" : "GRAND RESERVOIR", x + 11, 174);
    ctx.restore();
  }

  function drawRouteMarkers(cameraX) {
    drawReservoirDam(cameraX);
    const levelOneMechanism = game.routeIndex === 0 ? game.mechanisms[0] : null;
    const finishLabel = levelOneMechanism && levelOneMechanism.active
      ? !levelOneMechanism.timingFlips ? "SYNC"
        : levelOneMechanism.overflowing ? "FLOW"
          : game.stableCurrentTime < stableCurrentTarget ? "HOLD" : "FINISH"
      : game.routeIndex === 3 && !routeRequirementsMet()
        ? game.boss && game.boss.health > 0 ? "BOSS" : "SYNC"
        : "FINISH";
    const markers = [
      { x: 130, label: "START", color: "#a4e2ca" },
      { x: game.route.worldLength - 48, label: finishLabel, color: "#f0d48f" },
    ];
    markers.forEach((marker) => {
      const x = marker.x - cameraX;
      if (x < -40 || x > canvas.width + 40) return;
      const highlighted = (game.tutorialStep === 0 && marker.label === "START")
        || (game.tutorialStep === 7 && marker.label === "FINISH");
      if (highlighted) {
        ctx.strokeStyle = "rgba(240, 212, 143, .9)";
        ctx.shadowColor = "#f0d48f";
        ctx.shadowBlur = 18;
        ctx.lineWidth = 3;
        ctx.strokeRect(x - 6, 395, 57, 57);
        ctx.shadowBlur = 0;
      }
      ctx.strokeStyle = "#745d43";
      ctx.lineWidth = 4;
      ctx.beginPath();
      ctx.moveTo(x, 497);
      ctx.lineTo(x, 427);
      ctx.stroke();
      ctx.fillStyle = marker.color;
      ctx.beginPath();
      ctx.moveTo(x + 2, 428);
      ctx.lineTo(x + 35, 438);
      ctx.lineTo(x + 2, 448);
      ctx.closePath();
      ctx.fill();
      ctx.fillStyle = "rgba(25, 42, 42, .85)";
      roundRect(ctx, x - 21, 400, marker.label === "FINISH" ? 65 : 56, 20, 4);
      ctx.fill();
      ctx.fillStyle = "#f3eee0";
      ctx.font = "9px 'DM Mono', monospace";
      ctx.textAlign = "center";
      ctx.fillText(marker.label, x + (marker.label === "FINISH" ? 11 : 7), 413);
    });
  }

  function drawRockObstacle(obstacle, cameraX) {
    const x = obstacle.x - cameraX;
    if (x + obstacle.width < -30 || x - obstacle.width > canvas.width + 30) return;
    if (game.tutorialStep === 1 && obstacle === game.obstacles[0]) {
      ctx.strokeStyle = "rgba(240, 212, 143, .9)";
      ctx.shadowColor = "#f0d48f";
      ctx.shadowBlur = 17;
      ctx.lineWidth = 3;
      ctx.beginPath();
      ctx.ellipse(x, obstacle.y + obstacle.height * .63, obstacle.width * .78, obstacle.height * .7, 0, 0, Math.PI * 2);
      ctx.stroke();
      ctx.shadowBlur = 0;
    }
    drawRock(x, obstacle.y + obstacle.height * .63, obstacle.width / 42);
  }

  function drawMechanism(mechanism, cameraX) {
    const x = mechanism.x - cameraX;
    if (x < -60 || x > canvas.width + 60) return;
    const y = mechanism.y;
    const wheelY = y - 41;
    const rotation = game.worldTime * (Math.PI * 2 / (mechanism.currentOn ? mechanism.phasePeriod : 12)) + mechanism.phase;
    if (game.tutorialStep === 2 && !mechanism.active) {
      ctx.strokeStyle = "rgba(240, 212, 143, .95)";
      ctx.shadowColor = "#f0d48f";
      ctx.shadowBlur = 22;
      ctx.lineWidth = 3;
      ctx.beginPath();
      ctx.arc(x, wheelY, 34 + Math.sin(game.worldTime * 4) * 2, 0, Math.PI * 2);
      ctx.stroke();
      ctx.shadowBlur = 0;
    }
    ctx.save();
    ctx.strokeStyle = mechanism.currentOn ? "#9de8c5" : "#786847";
    ctx.lineWidth = mechanism.currentOn ? 3 : 2;
    ctx.lineCap = "round";
    ctx.setLineDash(mechanism.currentOn ? [8, 7] : []);
    ctx.lineDashOffset = -game.worldTime * 28;
    if (mechanism.currentOn) {
      ctx.shadowColor = "#8fffd0";
      ctx.shadowBlur = 10;
    }
    ctx.beginPath();
    ctx.moveTo(x - 100, y - 17);
    ctx.lineTo(x - 29, y - 17);
    ctx.lineTo(x - 22, y - 42);
    ctx.moveTo(x + 100, y - 17);
    ctx.lineTo(x + 29, y - 17);
    ctx.lineTo(x + 22, y - 42);
    ctx.stroke();
    ctx.restore();
    if (mechanism.currentOn) {
      ctx.fillStyle = "rgba(247, 215, 137, .13)";
      ctx.beginPath();
      ctx.arc(x, wheelY, 42 + Math.sin(game.worldTime * 5 + mechanism.phase) * 3, 0, Math.PI * 2);
      ctx.fill();
    }
    ctx.fillStyle = "#514c3c";
    ctx.fillRect(x - 26, y - 23, 52, 23);
    ctx.fillStyle = mechanism.currentOn ? "#77c9ac" : "#b98b55";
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
    ctx.strokeStyle = mechanism.currentOn ? "#baf0d2" : "#ebd09a";
    ctx.lineWidth = 3;
    ctx.beginPath();
    ctx.arc(x, wheelY, 15, 0, Math.PI * 2);
    ctx.stroke();
    const positiveAngle = mechanism.brushes.positive ? Math.PI * .72 : -Math.PI * .72;
    const negativeAngle = mechanism.brushes.negative ? Math.PI * .28 : Math.PI * 1.28;
    [positiveAngle, negativeAngle].forEach((angle, index) => {
      const brushX = x + Math.cos(angle) * 23;
      const brushY = wheelY + Math.sin(angle) * 23;
      ctx.fillStyle = mechanism.currentOn ? "#a4e2ca" : index === 0 ? "#e4bd7b" : "#9bc5d5";
      ctx.save();
      ctx.translate(brushX, brushY);
      ctx.rotate(angle);
      roundRect(ctx, -8, -3, 16, 6, 2);
      ctx.fill();
      ctx.restore();
    });
    ctx.save();
    ctx.translate(x, wheelY);
    ctx.rotate(rotation);
    ctx.strokeStyle = mechanism.currentOn ? "#a4e2ca" : "#dfc08a";
    ctx.lineWidth = 3;
    for (let spoke = 0; spoke < 4; spoke += 1) {
      ctx.rotate(Math.PI / 2);
      ctx.beginPath();
      ctx.moveTo(0, 0);
      ctx.lineTo(0, -19);
      ctx.stroke();
    }
    ctx.fillStyle = mechanism.currentOn ? "#f5e29b" : "#f1d39a";
    ctx.beginPath();
    ctx.arc(0, 0, 5, 0, Math.PI * 2);
    ctx.fill();
    ctx.restore();
    if (mechanism.currentOn) {
      for (let spark = 0; spark < 3; spark += 1) {
        const sparkY = y - 77 - ((game.worldTime * 35 + spark * 23 + mechanism.phase * 9) % 48);
        ctx.fillStyle = spark % 2 ? "#b8efca" : "#f1d78f";
        ctx.fillRect(x + Math.sin(game.worldTime * 4 + spark) * 10, sparkY, 3, 3);
      }
      if (Math.sin(game.worldTime * 17 + mechanism.phase) > .35) {
        ctx.save();
        ctx.strokeStyle = "#edffd0";
        ctx.shadowColor = "#8fffd0";
        ctx.shadowBlur = 10;
        ctx.lineWidth = 1.5;
        ctx.beginPath();
        ctx.moveTo(x + 24, wheelY - 11);
        ctx.lineTo(x + 31, wheelY - 17);
        ctx.lineTo(x + 27, wheelY - 23);
        ctx.lineTo(x + 35, wheelY - 29);
        ctx.stroke();
        ctx.restore();
      }
      const currentX = x - 96 + ((game.worldTime * 85 + mechanism.phase * 17) % 66);
      ctx.fillStyle = "#d5f6b0";
      ctx.shadowColor = "#8fffd0";
      ctx.shadowBlur = 12;
      ctx.beginPath();
      ctx.arc(currentX, y - 17, 3, 0, Math.PI * 2);
      ctx.fill();
    }
  }

  function drawBoss(cameraX) {
    if (!game.boss) return;
    const bossX = game.route.worldLength - 175 - cameraX;
    const bossLane = game.lanes[Math.min(1, game.lanes.length - 1)];
    const bossY = bossLane.y - 113;
    if (bossX < -130 || bossX > canvas.width + 130) return;

    if (game.boss.name === "THE DYNAMO WARDEN") {
      const spin = game.worldTime * (game.boss.health > 0 ? 3.2 : .35);
      ctx.save();
      ctx.globalAlpha = game.boss.health > 0 ? 1 : .42;
      ctx.fillStyle = "#263649";
      ctx.strokeStyle = game.boss.attackType ? "#9fd3f0" : "#d9be83";
      ctx.lineWidth = 4;
      ctx.shadowColor = game.boss.attackType ? "#9fd3f0" : "#f0c77e";
      ctx.shadowBlur = game.boss.attackType ? 24 : 12;
      ctx.beginPath();
      ctx.arc(bossX, bossY - 8, 42, 0, Math.PI * 2);
      ctx.fill();
      ctx.stroke();
      ctx.shadowBlur = 0;
      ctx.save();
      ctx.translate(bossX, bossY - 8);
      ctx.rotate(spin);
      ctx.strokeStyle = "#f0d48f";
      ctx.lineWidth = 4;
      for (let blade = 0; blade < 6; blade += 1) {
        ctx.rotate(Math.PI / 3);
        ctx.beginPath();
        ctx.moveTo(0, 0);
        ctx.lineTo(0, -34);
        ctx.stroke();
      }
      ctx.restore();
      ctx.fillStyle = game.boss.attackType ? "#a4e2ca" : "#f0c77e";
      ctx.beginPath();
      ctx.arc(bossX, bossY - 8, 10, 0, Math.PI * 2);
      ctx.fill();
      ctx.fillStyle = "#cce8f5";
      ctx.font = "9px 'DM Mono', monospace";
      ctx.textAlign = "center";
      ctx.fillText("THE DYNAMO WARDEN", bossX, bossY + 52);
      ctx.restore();
    } else {
      ctx.save();
      ctx.globalAlpha = game.boss.health > 0 ? 1 : .45;
      ctx.fillStyle = "#344453";
      ctx.shadowColor = game.boss.attackType ? "#c18e9d" : "#899db4";
      ctx.shadowBlur = game.boss.attackType ? 22 : 12;
      ctx.beginPath();
      ctx.ellipse(bossX, bossY, 62, 25, 0, 0, Math.PI * 2);
      ctx.ellipse(bossX - 28, bossY - 12, 31, 23, 0, 0, Math.PI * 2);
      ctx.ellipse(bossX + 8, bossY - 23, 37, 31, 0, 0, Math.PI * 2);
      ctx.ellipse(bossX + 37, bossY - 10, 30, 23, 0, 0, Math.PI * 2);
      ctx.fill();
      ctx.shadowBlur = 0;
      ctx.fillStyle = "#f0d48f";
      ctx.beginPath();
      ctx.arc(bossX - 10, bossY - 2, 4, 0, Math.PI * 2);
      ctx.arc(bossX + 12, bossY - 2, 4, 0, Math.PI * 2);
      ctx.fill();
      ctx.fillStyle = "#f2cdb0";
      ctx.font = "9px 'DM Mono', monospace";
      ctx.textAlign = "center";
      ctx.fillText("THE MONSOON BREAKER", bossX, bossY + 43);
      ctx.restore();
    }

    if (game.boss.attackType === "lightning") {
      const strikeX = game.boss.attackX - cameraX;
      const laneY = game.lanes[game.boss.attackLane].y;
      const striking = game.worldTime >= game.boss.attackAt;
      ctx.save();
      ctx.strokeStyle = striking ? "#f5edbd" : "rgba(241, 199, 126, .78)";
      ctx.shadowColor = "#b9dfff";
      ctx.shadowBlur = striking ? 22 : 7;
      ctx.lineWidth = striking ? 4 : 2;
      ctx.beginPath();
      ctx.moveTo(strikeX, 75);
      ctx.lineTo(strikeX - 10, 110);
      ctx.lineTo(strikeX + 8, 131);
      ctx.lineTo(strikeX - 5, 159);
      ctx.lineTo(strikeX + 4, laneY - 3);
      ctx.stroke();
      ctx.restore();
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
    const nearest = game.mechanisms.find((mechanism) => mechanism.laneIndex === game.player.laneIndex && Math.abs(mechanism.x - game.player.x) < 82);
    if (!nearest) return;
    const x = nearest.x - cameraX;
    const y = nearest.y - 111;
    ctx.fillStyle = "rgba(26, 42, 43, .9)";
    roundRect(ctx, x - 65, y - 8, 130, 27, 6);
    ctx.fill();
    ctx.fillStyle = "#f4eedc";
    ctx.font = "12px 'DM Sans', sans-serif";
    ctx.textAlign = "center";
    ctx.fillText(nearest.currentOn ? "E  Tune brush contacts" : "E  Repair commutator", x, y + 10);
  }

  function updatePuzzlePanel() {
    const mechanism = game.puzzleMechanism;
    if (!mechanism) return;
    $(".circuit-rotor").style.animationDuration = `${mechanism.phasePeriod}s`;
    const connected = brushesMatchPhase(mechanism, mechanism.commutatorPhase);
    const oldPhaseConnected = mechanism.phaseTransitionUntil > game.worldTime
      && brushesMatchPhase(mechanism, mechanism.transitionOldPhase);
    const board = $(".circuit-board");
    board.classList.toggle("is-live", mechanism.currentOn);
    board.classList.toggle("is-ready", connected && !mechanism.currentOn);
    board.classList.toggle("is-error", mechanism.active && !mechanism.currentOn || !connected && mechanism.feedback === "incorrect");
    $("[data-contact='positive']").classList.toggle("is-flipped", mechanism.brushes.positive === 1);
    $("[data-contact='negative']").classList.toggle("is-flipped", mechanism.brushes.negative === 1);
    const required = phasePattern(mechanism, mechanism.commutatorPhase);
    $("#positive-position").textContent = `Segment ${mechanism.brushes.positive ? "B" : "A"}`;
    $("#negative-position").textContent = `Segment ${mechanism.brushes.negative ? "B" : "A"}`;
    $("#positive-target").textContent = `POSITIVE · TARGET ${required.positive ? "B" : "A"}`;
    $("#negative-target").textContent = `NEGATIVE · TARGET ${required.negative ? "B" : "A"}`;
    const feedback = $("#circuit-feedback");
    feedback.className = `circuit-feedback${mechanism.currentOn || connected ? " is-good" : mechanism.feedback === "incorrect" || mechanism.active ? " is-error" : ""}`;
    if (mechanism.currentOn) {
      feedback.textContent = mechanism.phaseTransitionUntil > game.worldTime
        ? "Current steady. Flip both contacts before the rotor reversal ends."
        : "Direct current is steady. Watch for the rotor reversal.";
    } else if (mechanism.active) {
      feedback.textContent = "Current interrupted. Realign the brushes and test the current to restore flow.";
    } else if (connected || oldPhaseConnected) {
      feedback.textContent = "Brushes aligned. Test the current to start the rotor.";
    } else {
      feedback.textContent = "Connection mismatch: set the positive and negative brushes to the marked segments.";
    }
    const readout = $(".electrical-readout");
    readout.classList.toggle("is-live", mechanism.currentOn);
    readout.classList.toggle("is-error", mechanism.active && !mechanism.currentOn);
    $("#current-status").textContent = mechanism.currentOn ? "STEADY · ON" : mechanism.active ? "INTERRUPTED" : "NOT CONNECTED";
    const remaining = mechanism.active && mechanism.nextPhaseAt
      ? Math.max(0, mechanism.nextPhaseAt - game.worldTime) : null;
    const timing = $(".rotor-timing");
    const timingLabel = $("#rotor-countdown");
    timing.classList.toggle("is-warning", remaining !== null && (remaining <= 2 || mechanism.phaseTransitionUntil > game.worldTime));
    if (mechanism.phaseTransitionUntil > game.worldTime) timingLabel.textContent = "FLIP NOW";
    else timingLabel.textContent = remaining === null ? "--" : `${remaining.toFixed(1)} s`;
    const progress = remaining === null ? 0 : (1 - remaining / mechanism.phasePeriod) * 100;
    $("#rotor-timing-fill").style.width = `${clamp(progress, 0, 100)}%`;
    $(".synchronized-flip").hidden = !mechanism.active || mechanism.phaseTransitionUntil <= game.worldTime;
    $(".circuit-check").hidden = mechanism.currentOn;
    $(".circuit-check span").textContent = mechanism.active ? "Restore direct current" : "Test the current";
    $(".circuit-close").hidden = !mechanism.active;
    updateWaterDisplay(mechanism);
  }

  function brushesMatchPhase(mechanism, phase) {
    const required = phasePattern(mechanism, phase);
    return mechanism.brushes.positive === required.positive && mechanism.brushes.negative === required.negative;
  }

  function phasePattern(mechanism, phase) {
    return mechanism.phaseSequence[phase % mechanism.phaseSequence.length];
  }

  function updateWaterDisplay(mechanism) {
    const opening = Math.round(mechanism.gateOpening * 100);
    const level = Math.round(mechanism.waterLevel * 100);
    const pressure = Math.round(mechanism.pressure * 100);
    $("#sluice-control").value = opening;
    $("#sluice-opening-label").textContent = `${opening}%`;
    $("#water-level-label").textContent = mechanism.overflowing ? "OVERFLOW" : level > 68 ? "HIGH" : level > 40 ? "RISING" : "LOW";
    $("#water-pressure-label").textContent = `${pressure}%`;
    $("#water-level-fill").style.width = `${Math.min(100, level)}%`;
    $(".water-level-track").classList.toggle("is-high", mechanism.overflowing || level > 72);
    $("#overflow-warning").hidden = !mechanism.overflowing;
  }

  function updateWater(dt) {
    game.mechanisms.forEach((mechanism) => {
      const wasOverflowing = mechanism.overflowing;
      const speed = game.routeIndex === 3 ? 1.68 : game.routeIndex === 2 ? 1.55 : game.routeIndex === 1 ? 1.15 : 1;
      const inflow = (mechanism.currentOn ? .1 : .24) * speed;
      const drainRate = (mechanism.currentOn ? .32 : .28) * (game.routeIndex === 3 ? 1.2 : game.routeIndex === 2 ? 1.12 : 1);
      mechanism.waterLevel = clamp(mechanism.waterLevel + (inflow - mechanism.gateOpening * drainRate) * dt, .08, 1.18);
      mechanism.pressure = clamp(.18 + mechanism.waterLevel * .76 + (1 - mechanism.gateOpening) * .32, 0, 1.25);
      mechanism.overflowing = mechanism.waterLevel >= .96;
      if (mechanism.overflowing && !wasOverflowing) {
        mechanism.splashStartedAt = game.worldTime;
        mechanism.splashUntil = game.worldTime + .68;
        playWaterSplash();
        $("#announcer").textContent = "A terrace channel is overflowing. Open its sluice gate to bring the water down.";
      }
      if (game.puzzleMechanism === mechanism) updateWaterDisplay(mechanism);
    });
    game.waterCooldown = Math.max(0, game.waterCooldown - dt);
  }

  function interruptCurrent(mechanism, reason) {
    mechanism.currentOn = false;
    mechanism.waterLevel = clamp(mechanism.waterLevel + .12, .08, 1.18);
    mechanism.pressure = clamp(mechanism.pressure + .18, 0, 1.25);
    mechanism.feedback = "incorrect";
    $("#announcer").textContent = reason;
  }

  function recordValidActivation() {
    game.validActivations += 1;
    if ((game.routeIndex === 1 || game.routeIndex === 3) && game.conveyor && game.validActivations % 3 === 0) {
      game.conveyor.direction *= -1;
      game.conveyor.reversals += 1;
      playSwitchSound(true);
      $("#announcer").textContent = game.routeIndex === 3
        ? "Three clean activations! The reservoir sluice conveyor reversed."
        : "Three clean activations! The split-lane conveyor has reversed.";
    }
  }

  function damageBoss(amount) {
    if (!game.boss || game.boss.health <= 0) return;
    game.boss.health = Math.max(0, game.boss.health - amount);
    if (game.boss.health === 0) {
      game.boss.attackType = "";
      game.windGustUntil = 0;
      const bossTitle = game.boss.name === "THE DYNAMO WARDEN" ? "The Dynamo Warden" : "The Monsoon Breaker";
      $("#announcer").textContent = `${bossTitle} is defeated. Reach the finish with all currents stable.`;
      playSparkSound();
    }
  }

  function damagePlayer(reason) {
    if (game.damageCooldown > 0 || game.health <= 0) return false;
    game.damageCooldown = .8;
    game.health = Math.max(0, game.health - 1);
    $("#announcer").textContent = reason;
    playWaterSplash();
    if (game.health === 0) {
      game.lossReason = reason;
      showResult(false);
    }
    updateHud();
    return true;
  }

  function updateBoss(dt) {
    const boss = game.boss;
    if (!boss) return true;
    game.stormFlash = Math.max(0, game.stormFlash - dt);
    if (boss.health <= 0) return true;
    boss.timeRemaining = Math.max(0, boss.timeRemaining - dt);
    if (boss.timeRemaining === 0) {
      game.lossReason = boss.name === "THE DYNAMO WARDEN"
        ? "The Dynamo Warden held back the reservoir until time ran out. Retry from your checkpoint."
        : "The Monsoon Breaker outlasted the storm countdown. Retry from your checkpoint.";
      showResult(false);
      return false;
    }

    if (!boss.attackType && game.worldTime >= boss.nextAttackAt) {
      const patterns = game.routeIndex === 3 ? ["surge", "crosswind", "blackout", "lightning"] : ["surge", "blackout", "lightning"];
      boss.attackType = patterns[boss.attackIndex % patterns.length];
      boss.attackIndex += 1;
      boss.attackAt = game.worldTime + 1.35;
      boss.attackApplied = false;
      boss.attackLane = boss.attackIndex % game.lanes.length;
      boss.attackDirection = boss.attackIndex % 2 === 0 ? -1 : 1;
      boss.attackX = clamp(game.player.x + 64, 80, game.route.worldLength - 80);
      $("#announcer").textContent = boss.attackType === "surge" ? "Water surge incoming — open the sluice gates."
        : boss.attackType === "blackout" ? "An electrical pulse is disrupting a circuit — prepare to reconnect."
          : boss.attackType === "crosswind" ? "A reservoir gale is building — brace against the wind."
            : `Lightning is targeting lane ${boss.attackLane + 1}. Change lanes or jump before the strike.`;
      return true;
    }

    if (boss.attackType && !boss.attackApplied && game.worldTime >= boss.attackAt) {
      boss.attackApplied = true;
      boss.attackUntil = game.worldTime + (boss.attackType === "crosswind" ? 2.4 : .58);
      if (boss.attackType === "surge") {
        game.mechanisms.forEach((mechanism) => {
          mechanism.waterLevel = clamp(mechanism.waterLevel + (game.routeIndex === 3 ? .16 : .14), .08, 1.18);
          mechanism.splashStartedAt = game.worldTime;
          mechanism.splashUntil = game.worldTime + .68;
          mechanism.overflowing = mechanism.waterLevel >= .96;
        });
        playWaterSplash();
      } else if (boss.attackType === "crosswind") {
        game.windForce = boss.attackDirection * 115;
        game.windGustUntil = boss.attackUntil;
        playWaterSplash();
      } else if (boss.attackType === "blackout") {
        const target = game.mechanisms.find((mechanism) => mechanism.currentOn);
        if (target) interruptCurrent(target, "An electrical pulse interrupted a current.");
        playSparkSound();
      } else {
        game.stormFlash = .32;
        const laneSurface = game.lanes[boss.attackLane].y;
        if (game.player.laneIndex === boss.attackLane && Math.abs(game.player.x - boss.attackX) < 70
          && game.player.y + game.player.height > laneSurface - 24) {
          damagePlayer("A lightning strike caught you! Change lanes or jump when the warning appears.");
          if (game.health === 0) return false;
        }
      }
    }

    if (boss.attackType && boss.attackApplied && game.worldTime >= boss.attackUntil) {
      boss.attackType = "";
      boss.nextAttackAt = game.worldTime + (game.routeIndex === 3 ? 6.6 : 7.5);
    }
    return true;
  }

  function updateElectrical() {
    game.mechanisms.forEach((mechanism) => {
      if (!mechanism.active || !mechanism.currentOn) return;
      if (game.worldTime >= mechanism.nextPhaseAt) {
        mechanism.transitionOldPhase = mechanism.commutatorPhase;
        mechanism.commutatorPhase = (mechanism.commutatorPhase + 1) % mechanism.phaseSequence.length;
        mechanism.transitionResolved = false;
        mechanism.required = { ...phasePattern(mechanism, mechanism.commutatorPhase) };
        mechanism.phaseTransitionUntil = game.worldTime + 1.6;
        mechanism.nextPhaseAt = game.worldTime + mechanism.phasePeriod;
        $("#announcer").textContent = "Rotor reversing. Flip both brush contacts before the timing window closes.";
      } else if (mechanism.phaseTransitionUntil > 0 && game.worldTime >= mechanism.phaseTransitionUntil) {
        mechanism.phaseTransitionUntil = 0;
        if (!brushesMatchPhase(mechanism, mechanism.commutatorPhase)) {
          interruptCurrent(mechanism, "Rotor reversal missed. Current interrupted and water pressure is rising.");
        }
      }
    });
  }

  function waterHazardAt(player) {
    const playerLeft = player.x - player.width / 2;
    const playerRight = player.x + player.width / 2;
    const playerBottom = player.y + player.height;
    return game.mechanisms.find((mechanism) => {
      if (mechanism.laneIndex !== player.laneIndex) return false;
      const depth = Math.max(0, (mechanism.waterLevel - .62) * 115);
      if (depth < 8) return false;
      const hazard = { left: mechanism.x - 72, right: mechanism.x + 72, top: mechanism.y - depth };
      return playerRight > hazard.left && playerLeft < hazard.right && playerBottom > hazard.top && player.y < mechanism.y;
    }) || null;
  }

  function openPuzzle(mechanism) {
    if (!mechanism) return;
    game.puzzleMechanism = mechanism;
    game.player.interactionTime = .42;
    mechanism.feedback = "";
    const rotorName = game.routeIndex === 3 ? "reservoir turbine" : game.routeIndex === 1 ? "watermill" : "waterwheel";
    $("#mechanism-title").innerHTML = mechanism.active
      ? `Keep the ${rotorName} current steady<span>.</span>`
      : `Bring the ${rotorName} to life<span>.</span>`;
    $(".circuit-check").hidden = false;
    $(".circuit-close").hidden = true;
    updatePuzzlePanel();
    setState("puzzle");
    advanceTutorial(2, 3);
    $(".mechanism-close").focus();
  }

  function checkCurrent() {
    const mechanism = game.puzzleMechanism;
    if (!mechanism) return;
    const connected = brushesMatchPhase(mechanism, mechanism.commutatorPhase);
    mechanism.feedback = connected ? "correct" : "incorrect";
    mechanism.feedbackUntil = game.worldTime + 1.5;
    if (connected) {
      playSparkSound();
      const newlyPowered = !mechanism.active;
      if (newlyPowered) {
        mechanism.active = true;
        game.score += 1;
        recordValidActivation();
        damageBoss(20);
      }
      mechanism.currentOn = true;
      mechanism.phaseTransitionUntil = 0;
      mechanism.transitionResolved = true;
      mechanism.nextPhaseAt = game.worldTime + mechanism.phasePeriod;
      $("#announcer").textContent = `Correct connection. ${game.score} of ${game.mechanisms.length} commutators powered.`;
      if (newlyPowered) {
        advanceTutorial(4, 5);
        saveCheckpoint();
      }
    } else {
      playSwitchSound(false);
      interruptCurrent(mechanism, "Incorrect switching interrupted current and increased water pressure.");
    }
    updatePuzzlePanel();
    updateHud();
  }

  function flipBrushesTogether() {
    const mechanism = game.puzzleMechanism;
    if (!mechanism || !mechanism.active || mechanism.phaseTransitionUntil <= game.worldTime) return;
    mechanism.brushes.positive = 1 - mechanism.brushes.positive;
    mechanism.brushes.negative = 1 - mechanism.brushes.negative;
    mechanism.feedback = "";
    if (brushesMatchPhase(mechanism, mechanism.commutatorPhase)) {
      mechanism.currentOn = true;
      resolveRotorFlip(mechanism);
    }
    updatePuzzlePanel();
    updateHud();
  }

  function resolveRotorFlip(mechanism) {
    if (mechanism.phaseTransitionUntil <= game.worldTime || mechanism.transitionResolved) return;
    mechanism.transitionResolved = true;
    mechanism.timingFlips += 1;
    mechanism.phasePeriod = Math.max(mechanism.minPhasePeriod, mechanism.phasePeriod - .45);
    mechanism.nextPhaseAt = Math.max(game.worldTime + 2.6, mechanism.nextPhaseAt - .45);
    recordValidActivation();
    damageBoss(20);
    playSparkSound();
    $("#announcer").textContent = `Good timing. Rotor speed increased a little; reversal now every ${mechanism.phasePeriod.toFixed(1)} seconds.`;
    advanceTutorial(6, 7);
    saveCheckpoint();
  }

  function tryInteract() {
    if (game.state !== "playing") return;
    const player = game.player;
    if (!player.grounded) return;
    const mechanism = game.mechanisms
      .filter((item) => item.laneIndex === player.laneIndex && Math.abs(item.x - player.x) < 80 && Math.abs(item.y - (player.y + player.height)) < 18)
      .sort((a, b) => Math.abs(a.x - player.x) - Math.abs(b.x - player.x))[0];
    if (!mechanism) return;
    player.facing = mechanism.x >= player.x ? 1 : -1;
    openPuzzle(mechanism);
  }

  function jump() {
    if (game.state !== "playing" || !game.player.grounded || game.player.interactionTime > 0) return;
    game.player.velocityY = -565;
    game.player.grounded = false;
    advanceTutorial(1, 2);
  }

  function switchLane() {
    if (game.state !== "playing" || game.lanes.length < 2) return;
    const nextLaneIndex = (game.player.laneIndex + 1) % game.lanes.length;
    const lane = game.lanes[nextLaneIndex];
    const blocked = game.obstacles.some((obstacle) => obstacle.laneIndex === nextLaneIndex
      && Math.abs(obstacle.x - game.player.x) < (obstacle.width + game.player.width) / 2);
    if (blocked) {
      $("#announcer").textContent = "That lane is blocked by a rock. Move or jump, then switch again.";
      return;
    }
    game.player.laneIndex = nextLaneIndex;
    game.player.y = lane.y - game.player.height;
    game.player.velocityY = 0;
    game.player.grounded = true;
    game.player.groundPlatform = null;
    $("#announcer").textContent = `Moved to lane ${nextLaneIndex + 1} of ${game.lanes.length}.`;
  }

  function updateMovingPlatforms(dt) {
    game.platforms.forEach((platform) => {
      if (platform.collapsed || platform.kind !== "moving") return;
      const oldX = platform.x;
      platform.x += platform.speed * platform.direction * dt;
      if (platform.x < platform.minX || platform.x > platform.maxX) {
        platform.x = clamp(platform.x, platform.minX, platform.maxX);
        platform.direction *= -1;
      }
      if (game.player.groundPlatform === platform) game.player.x += platform.x - oldX;
    });

    if (game.conveyor && (game.routeIndex === 1 || game.routeIndex === 3)) {
      game.conveyor.x += game.conveyor.speed * game.conveyor.direction * dt;
      if (game.conveyor.x < game.conveyor.minX || game.conveyor.x > game.conveyor.maxX) {
        game.conveyor.x = clamp(game.conveyor.x, game.conveyor.minX, game.conveyor.maxX);
        game.conveyor.direction *= -1;
      }
    }

    game.platforms.forEach((platform) => {
      if (platform.kind !== "collapsing") return;
      if (platform.collapsed) {
        if (platform.respawnAt && game.worldTime >= platform.respawnAt) {
          platform.collapsed = false;
          platform.collapseAt = 0;
          platform.respawnAt = 0;
        }
        return;
      }
      if (!platform.collapseAt || game.worldTime < platform.collapseAt) return;
      platform.collapsed = true;
      if (game.routeIndex === 3) platform.respawnAt = game.worldTime + 4.5;
      if (game.player.groundPlatform === platform) {
        game.player.groundPlatform = null;
        game.player.grounded = false;
      }
    });
  }

  function updateWind() {
    if (game.routeIndex !== 3) {
      game.windForce = 0;
      return;
    }
    if (game.boss && game.boss.health <= 0) {
      game.windForce *= .92;
      return;
    }
    if (game.windGustUntil > game.worldTime) return;
    game.windForce = Math.sin(game.worldTime * .52) * 34;
  }

  function drawFireflies() {
    if (game.routeIndex !== 3) return;
    const liveCount = game.mechanisms.filter((mechanism) => mechanism.currentOn).length;
    const count = 8 + liveCount * 5;
    ctx.save();
    for (let index = 0; index < count; index += 1) {
      const fx = ((index * 137 + game.worldTime * (12 + (index % 3) * 4) - game.cameraX * .22) % (canvas.width + 60) + canvas.width + 60) % (canvas.width + 60) - 30;
      const fy = 180 + (index * 53 % 290) + Math.sin(game.worldTime * 1.9 + index * 1.3) * 14;
      const alpha = .32 + (Math.sin(game.worldTime * 2.8 + index) * .5 + .5) * .48;
      ctx.fillStyle = index % 3 === 0 ? `rgba(164, 226, 202, ${alpha})` : `rgba(244, 214, 140, ${alpha})`;
      ctx.beginPath();
      ctx.arc(fx, fy, index % 4 === 0 ? 2.4 : 1.7, 0, Math.PI * 2);
      ctx.fill();
    }
    ctx.restore();
  }

  function drawWindStreaks() {
    if (game.routeIndex !== 3 || Math.abs(game.windForce) < 16) return;
    const strength = clamp(Math.abs(game.windForce) / 110, .18, .65);
    const direction = Math.sign(game.windForce) || -1;
    ctx.save();
    ctx.strokeStyle = `rgba(214, 240, 248, ${strength * .55})`;
    ctx.lineWidth = 1.4;
    for (let streak = 0; streak < 7; streak += 1) {
      const y = 105 + streak * 64 + Math.sin(game.worldTime * 2 + streak) * 8;
      const span = 55 + (streak % 3) * 28;
      const travel = ((game.worldTime * 260 * Math.abs(strength + .4) + streak * 165) % (canvas.width + span));
      const x = direction > 0 ? travel - span : canvas.width - travel;
      ctx.beginPath();
      ctx.moveTo(x, y);
      ctx.quadraticCurveTo(x + span * .5 * direction, y - 4, x + span * direction, y + 1);
      ctx.stroke();
    }
    ctx.restore();
  }

  function update(dt) {
    if (game.state !== "playing") return;
    updateElectrical();
    updateWater(dt);
    updateWind();
    updateFinalObjective(dt);
    if (!updateBoss(dt)) return;
    updateMovingPlatforms(dt);
    const player = game.player;
    const right = game.keys.has("ArrowRight") || game.keys.has("d") || game.touchDirection === 1;
    const left = game.keys.has("ArrowLeft") || game.keys.has("a") || game.touchDirection === -1;
    const movement = Number(right) - Number(left);
    if (movement !== 0) advanceTutorial(0, 1);
    player.wading = Boolean(waterHazardAt(player));
    const conveyorPush = game.conveyor && player.grounded
      && player.laneIndex === (game.conveyor.laneIndex || 0)
      && player.x > game.conveyor.x && player.x < game.conveyor.x + game.conveyor.width
      ? game.conveyor.speed * game.conveyor.direction : 0;
    const slippery = game.routeIndex === 2 || game.routeIndex === 3;
    const targetVelocity = movement * game.route.speed * (player.wading ? .58 : 1) + conveyorPush + game.windForce;
    player.velocityX = slippery ? player.velocityX * .9 + targetVelocity * .18 : targetVelocity;
    if (movement !== 0) {
      player.facing = Math.sign(movement);
      player.walkTime += dt;
    }
    if (player.interactionTime > 0) player.interactionTime = Math.max(0, player.interactionTime - dt);

    const previousX = player.x;
    const finishBoundary = routeRequirementsMet()
      ? game.route.worldLength - player.width / 2
      : game.route.worldLength - 105;
    player.x = clamp(player.x + player.velocityX * dt, player.width / 2, finishBoundary);
    let obstacleHit = false;
    game.obstacles.forEach((obstacle) => {
      if (obstacle.laneIndex !== player.laneIndex) return;
      const overlapsY = player.y < obstacle.y + obstacle.height && player.y + player.height > obstacle.y;
      const overlapsX = Math.abs(player.x - obstacle.x) < (player.width + obstacle.width) / 2;
      if (overlapsY && overlapsX) {
        obstacleHit = true;
        player.x = movement > 0
          ? obstacle.x - obstacle.width / 2 - player.width / 2
          : obstacle.x + obstacle.width / 2 + player.width / 2;
      }
    });
    if (obstacleHit && (game.routeIndex === 2 || game.routeIndex === 3)) {
      damagePlayer(game.routeIndex === 3
        ? "A reservoir boulder struck you. Jump over it or switch lanes."
        : "A storm rock struck you. Watch the rocks or change lanes.");
      if (game.health <= 0) return;
    }
    player.x = clamp(player.x, player.width / 2, finishBoundary);
    if (player.x !== previousX && player.interactionTime > 0) {
      player.interactionTime = 0;
    }

    const previousBottom = player.y + player.height;
    player.velocityY += 1450 * dt;
    player.y += player.velocityY * dt;
    player.grounded = false;
    const platforms = [
      { x: 0, width: game.route.worldLength, y: game.lanes[player.laneIndex].y, laneIndex: player.laneIndex },
      ...game.platforms.filter((platform) => !platform.collapsed && (platform.laneIndex || 0) === player.laneIndex),
    ];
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
        if (landing.kind === "collapsing" && !landing.collapseAt) landing.collapseAt = game.worldTime + 1.8;
        player.groundPlatform = landing.kind === "moving" || landing.kind === "collapsing" ? landing : null;
      }
    } else {
      const ceiling = game.platforms.find((platform) => !platform.collapsed && (platform.laneIndex || 0) === player.laneIndex
        && player.x + player.width / 2 > platform.x
        && player.x - player.width / 2 < platform.x + platform.width
        && previousBottom - player.height >= platform.y + 29
        && player.y <= platform.y + 29);
      if (ceiling) {
        player.y = ceiling.y + 29;
        player.velocityY = 0;
      }
    }

    const floodCollision = waterHazardAt(player);
    player.wading = Boolean(floodCollision);
    if (floodCollision && floodCollision.overflowing && game.waterCooldown <= 0) {
      player.x = clamp(player.x - (movement || player.facing) * 30, player.width / 2, game.route.worldLength - player.width / 2);
      player.velocityY = -190;
      player.grounded = false;
      game.waterCooldown = 1.05;
      game.floodHits += 1;
      floodCollision.splashStartedAt = game.worldTime;
      floodCollision.splashUntil = game.worldTime + .68;
      playWaterSplash();
      damagePlayer("Overflow! The current pushed you back. Open the sluice before returning.");
      if (game.health <= 0) return;
    }

    game.cameraX = clamp(player.x - canvas.width * .38, 0, game.route.worldLength - canvas.width);
    game.roadOffset = game.cameraX;
    updateHud();

    if (player.x >= game.route.worldLength - 35 && routeRequirementsMet()) showResult(true);
  }

  function drawGame(timestamp) {
    if (!["playing", "puzzle"].includes(game.state)) {
      game.frameRunning = false;
      game.lastTime = 0;
      return;
    }
    const dt = game.lastTime ? Math.min((timestamp - game.lastTime) / 1000, .035) : 0;
    game.lastTime = timestamp;
    if (game.state === "playing") update(dt);
    else {
      updateElectrical();
      updateWater(dt);
      updateFinalObjective(dt);
      updateBoss(dt);
      updateHud();
      updatePuzzlePanel();
    }
    drawBackground(dt);
    drawPlatforms(game.cameraX);
    drawWaterChannels(game.cameraX);
    drawConveyor(game.cameraX);
    drawRouteMarkers(game.cameraX);
    game.obstacles.forEach((obstacle) => drawRockObstacle(obstacle, game.cameraX));
    game.mechanisms.forEach((mechanism) => drawMechanism(mechanism, game.cameraX));
    drawBoss(game.cameraX);
    drawPlayer(game.cameraX);
    drawFireflies();
    drawWindStreaks();
    drawInteractionPrompt(game.cameraX);
    requestAnimationFrame(drawGame);
  }

  document.addEventListener("click", (event) => {
    const brushButton = event.target.closest("[data-brush]");
    if (brushButton && game.puzzleMechanism) {
      const contact = brushButton.dataset.brush;
      const mechanism = game.puzzleMechanism;
      mechanism.brushes[contact] = 1 - mechanism.brushes[contact];
      mechanism.feedback = "";
      const connected = brushesMatchPhase(mechanism, mechanism.commutatorPhase);
      playSwitchSound(connected);
      const inTimingWindow = mechanism.phaseTransitionUntil > game.worldTime;
      if (mechanism.active && mechanism.currentOn && !connected && !inTimingWindow) {
        interruptCurrent(mechanism, "Incorrect switching interrupted current and increased water pressure.");
      }
      updatePuzzlePanel();
      updateHud();
      advanceTutorial(3, 4);
      if (inTimingWindow && connected) resolveRotorFlip(mechanism);
      return;
    }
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
    const targetTag = event.target && event.target.tagName;
    if (["ArrowLeft", "ArrowRight", "ArrowUp", " "].includes(key)
      || (key === "Enter" && game.state === "playing" && targetTag !== "BUTTON")) {
      event.preventDefault();
    }
    if (key === "Escape" && game.state === "puzzle") { handleAction("puzzle-close"); return; }
    if (["Escape", "p"].includes(key) && game.state === "playing") { pauseGame(); return; }
    if (["Escape", "p"].includes(key) && game.state === "paused") { setState("playing"); return; }
    if (event.repeat) return;
    if (key === "q") { switchLane(); return; }
    if (["ArrowUp", "w", " "].includes(key)) { jump(); return; }
    if (key === "e" || (key === "Enter" && game.state === "playing" && targetTag !== "BUTTON")) { tryInteract(); return; }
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
      else if (button.dataset.control === "lane") switchLane();
      else tryInteract();
    });
  });
  $("#sluice-control").addEventListener("input", (event) => {
    if (!game.puzzleMechanism) return;
    game.puzzleMechanism.gateOpening = Number(event.target.value) / 100;
    updateWaterDisplay(game.puzzleMechanism);
    advanceTutorial(5, 6);
  });
  const savedProgress = loadProgress();
  game.completedLevels = savedProgress.completedLevels;
  game.bestScores = savedProgress.bestScores;
  refreshLevelUnlocks();
  updateSoundButton();
  seedRain();
  drawBackground(0);
})();
