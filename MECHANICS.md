# Mechanics and implementation

## Simulation and lifecycle

The simulation advances at **60 ticks per second**. `src/runtime.js` queues timestamped inputs and advances fixed ticks; rendered positions interpolate between the last two ticks. Pause stops simulation progress and clears held inputs. Restart clears the round's projectiles, stun, damage, and movement state. Browser focus loss pauses play.

A match is first to **two round wins**. Draws replay without awarding points. Advancing a round resets combat and inputs while retaining the score and arena; Restart starts a fresh match. A round lasts up to **60 seconds**. Health reaching zero ends it early; when time expires, higher health wins and equal health is a draw. `src/main.js` owns the match lifecycle; `src/input.js`, `src/graphics.js`, `src/hud.js`, and `src/dialog.js` own input devices, Three.js, the HUD, and the dialogs.

## Combat

Each fighter starts with **100 health**. A bite deals **20 damage**, staggers, and leaves both fighters on the stick. A second bite within 120 ticks, or any bite on a netted fighter, breaks their grip. It has 14 windup ticks, 5 active ticks, and 13 recovery ticks. The attacker steps in 0.25 units during the last 5 windup ticks. Fang-tip contact with the opponent's head patch determines a hit; retreating during the windup still evades it. See `src/bite-profile.js` for the shared animation/contact geometry and `src/combat.js` for phases and hit resolution.

A bite freezes the contact pose for 6 ticks. A fighter whose grip breaks is thrown away from the attacker. Attacks slow walking instead of stopping it, and landing one cuts recovery to 4 ticks. Lethal contact ends the round. A lunge has 10 startup ticks, 9 active moving ticks, and 20 recovery ticks, and freezes contact for 9 ticks. It deals 30 damage once on fang contact. Its active phase evades web projectiles, but bites can interrupt it; startup and recovery remain exposed. It commits to its initial direction; attached fighters cannot walk through each other.

Web shots have 14 windup ticks, 2 release ticks, and 8 recovery ticks. A hit causes 40 ticks of web stun without direct damage. The 120-tick cooldown prevents continuous shooting, and holding the button does not repeat shots. The projectile travels at 11 game units per second and has a 3-unit range; retreat beyond that range or drop below its path to evade. See `src/web-attack.js` for the current range and sweep rules and `src/web-effects.js` for visual effects.

## Falling and silk return

Drop is available while attached and idle. Silk can be cast while falling or grounded. The line is thrown ahead of the spider's motion. During the 4 deployment ticks its anchor follows the spinneret, and while steering it stays slack until 1.35 units long; the anchor stays fixed after deployment. The silk retains momentum as the spider swings, with gravity and directional input shaping its arc. A taut line cancels speed along the rope, so holding a direction through the catch redirects up to half of that lost speed into the swing, never exceeding the arrival speed.

The winch engages on the upswing or after a short motionless hang, easing over 6 ticks toward **5.2 game units per second**. The return corridor is **4.2 × MAP_SCALE** game units; it is not an unlimited lateral movement area. If the opponent blocks the ascent, steer toward the open side shown by the hint. Silk that caught a higher twig than the one beside the spider gives way after 90 ticks without progress back, so it can fall and cast again. Reattachment lasts 8 ticks and preserves the swing's landing position. **Holding a direction keeps swinging** for up to 210 ticks. Pressing web lets go and flings the spider with its speed; web again throws the next line, so arcs chain. Easing off grabs a twig in reach or starts the climb. Arriving at 4.5 units per second or more slams into a fighter on the stick for **15 damage** and knocks them off. Nobody can otherwise attack an airborne fighter, and two airborne fighters pass each other. The fighter still on a twig can move meanwhile but not bite, shoot, or lunge; they cannot step into the landing space of someone climbing on silk. See `src/aerial.js`, `src/silk.js`, and `src/hanging-pose.js`.

Ground impact deals 10 damage once. Remaining on the pavement costs 5 health every 60 grounded ticks; lifting off resets that interval. Ground damage uses the normal round result flow, including simultaneous draws, and does not prevent silk recovery. Detached spiders rotate upright about the spinneret and ease back into the inverted grip.

## Arenas, camera, and opponent

The arenas offer one twig, twin level twigs, Terraces at heights 0 and +1.25, and the retained Stepped sticks at -0.9 and +0.9. Both raised layouts remain selectable. Fighter and silk heights use the arena frame. Casts select an eligible twig above the spider; climb and grip finish at that height. Body contact and bites require the same twig. Twig geometry, available space, contact, and return rules share the stage definition in `src/stage.js`. The follow camera moves in while both fighters hold a twig and opens down to the pavement when one drops; `src/camera.js` contains framing rules.

The bot observes world state rather than player input. It uses seeded decision timing for repeatability, responds to exposed attack phases, and uses aerial controls to return after a drop or knock-off. The exact delays and tactical choices are defined in `src/ai.js`.

The articulated legs have 25% longer intermediate reach while retaining calibrated body, fang contact and planted toe targets. Three seconds without input triggers the retained subtle idle bounce.

## Input and presentation

`src/input-buffer.js` holds the newest action pressed up to 8 ticks early and fires it on the first legal tick. Presses during an impact freeze are kept, including silk for a fighter about to be knocked off. Being hit, stunned, pausing, or restarting clears it.

`src/controller.js` reads browser-standard controllers once per frame. Left face bites, top face shoots, bottom face lunges, and right face casts silk. The D-pad or horizontal left stick moves; D-pad down drops and Start pauses. In menus, D-pad/left stick navigates, left/right adjusts a choice, bottom face activates, and right face returns. Each action triggers once per press. Neutral-release guards prevent held menu inputs becoming combat actions. Keyboard, touch, and controller direction contributions combine, with opposite directions cancelling.

`src/feedback.js` chooses contextual hints. Visual hints sit near each spider, with a screen-reader live-region fallback. The pause dialog can disable hints; storage access is guarded so blocked browser storage does not prevent play.

Optional coaching waits for movement before allowing the bot to act, then teaches web shots and bites. Actual action starts advance the steps; completion or skipping is saved through guarded browser storage. Two-player touch keeps pointer ownership separate for each fighter.

Hits add render-only camera shake scaled by damage, particles and impact rings (`src/fight-effects.js`), floating damage numbers, and health-bar emphasis. Every surface is procedural: `src/surface.js` adds shader noise to standard materials, `src/spider-skin.js` grows the animals over the model's joints, `src/silk.js` and `src/strands.js` draw each thread, `src/den.js` holds the set and lights, and `src/film.js` grades the picture. Slow devices drop the grade first, then resolution. `src/follow-through.js` eases poses at the display rate. Reduced-motion preferences suppress moving effects; these effects never change simulation state.

`src/audio.js` synthesizes gameplay sounds through Web Audio after a user gesture and provides mute control. No downloaded audio files are bundled.

After three seconds without gameplay input, an attached, resting spider gently bounces with its feet anchored to the stick; pausing freezes the motion, and combat restores both spiders to their calibrated pose.

## Release checks and limits

`npm test` exercises simulation and input rules. `npm run build` creates the static production files. `node scripts/check-deployment.mjs` checks nested-path asset serving over HTTP, including the GLB header; it cannot establish rendered appearance, browser Gamepad behavior, or successful hosting.

CI also requires production Chromium smoke tests against root and nested paths before a main-branch Pages deployment. The browser suite has been run locally in Chrome with software rendering; set `PLAYWRIGHT_CHANNEL=chrome` to use an installed Chrome. `npm run format` formats source and tests; `npm run format:check` checks them. Pull requests cannot deploy. Deployment still depends on repository Pages configuration and GitHub environment permissions. Live visual playtesting, physical two-controller checks, and publication must be verified separately.
