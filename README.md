# Wildfire Command

A 3D game about a fire you can't put out. You direct crews, bulldozers, engines and aircraft over a real landscape, and choose what to save.

**Play it: https://zach-shirley.github.io/wildfire-command/**

![A forest fire above a village](docs/night.jpg)

## Status

Finished and playable: eight missions, a daily fire and random fires. It has been tested by scripted players and by AI agents in a real browser. No person has played it through yet, so the difficulty is measured, not felt.

## How to play

1. Choose a unit, then tap where it should go.
2. To cut a line, press **Cut line** and draw it on the ground. Time stops while you draw, and the label tells you if the fire will get there first. The red path is how the fire can still get in; keep going until it is gone.
3. Turn on the **Forecast** and slide it forward to see where the fire will be.
4. Get people out, close your lines, and pull crews back before they are cut off.

| | Mouse and keyboard | Touch |
|---|---|---|
| Move | Drag, or WASD | Drag |
| Zoom | Wheel | Pinch |
| Turn | Right-drag, or Q and E | Twist |
| Choose a unit | Click, or 1 to 9 | Tap |
| Pause, forecast | Space, F | Buttons |

## The fire is honest

The same rules apply to every fire, and the forecast runs those same rules forward.

- Fire runs with the wind and uphill. A 40% slope pushes like an 18 km/h wind.
- Grass burns fast and cool, brush faster than forest, and forest hottest and longest.
- Bare ground stops it: a finished line, rock, water, or land that has already burned. Roads only stop small flames.
- Above 18 km/h, burning brush and forest throw embers over lines. An ember smoulders for seven minutes before it spreads.
- The wind stays within 14° and 4 km/h of the forecast. A change of wind can come up to 8 minutes early or late.

In the rules check, the 30-minute forecast has 14% of its cells wrong and the 60-minute one 20%. A finished line was never crossed without an ember.

## Pictures

| | |
|---|---|
| ![The red path slips past the end of a line](docs/line.jpg) | ![The forecast](docs/forecast.jpg) |
| ![Fire on a ridge above the coast](docs/coast.jpg) | ![A phone](docs/phone.jpg) |

## Run it yourself

No build step and nothing to install. Serve the folder and open it:

```
node tools/serve.mjs 8080
```

## What was tested

- `tests/rules.mjs`: the fire model and forecast (figures above).
- `tests/play.mjs`: whole missions by scripted players, six runs each. Doing nothing lost all 48. A casual player, who looks every nine minutes and gives two orders, won 23 of 24 in the first four missions, 3 of 6 in "Fire with fire", 6 of 6 in "Help from above", 2 of 6 in "Two valleys" and 1 of 6 in "The long night".
- `tests/solve.mjs`: the intended answer to each mission, written as plain orders. All eight can be won.
- `tests/replay.mjs`: an unfinished fire is saved as its orders, and playing them back gives the same fire, cell for cell.
- `tests/wild.mjs`: generated fires. Doing nothing lost all 18 tried. Scripted players beat 14 of them.
- `tests/days.mjs`: picks each daily fire ahead of time. Until 21 March 2027, every one was beaten by a scripted player and lost by doing nothing.
- `tests/reopen.mjs`: a half-finished fire survives a page reload exactly, and how loud each sound is.
- `tests/orders.mjs`: every kind of order given with real clicks on the last mission: burnout, two-tap line, water, retardant, evacuation, pulling out.
- `tests/pullout.mjs`: pulls out every team that gets a fire warning, then leaves it alone, three runs of each mission. Of 87 pulled out, none was hurt later and 7 were warned again after arriving. It also sends teams right up to the fire and pulls them out at the first red warning. Over six fires in every mission that was 0 of 364 hurt or lost; before the way out allowed for heat it was 4 of 364, all on the lake.
- `tests/window.mjs`: clicking into another window stops time, the click that comes back only starts it again, and "no safe way out" is said when a team is ordered out.
- `tests/danger.mjs`: the pause says it is a pause, Pull out shows where a team is going, and the result says why a team was hurt.
- `tests/dayscheck.mjs`: checks the daily fires again after a rule change.
- `tests/alert.mjs`: a fire warning goes away as soon as it stops being true.
- `tests/page.mjs`: the first mission played in a browser with real mouse and touch input, including a reload.
- `tests/way.mjs`: the red path. A scripted beginner who only cuts straight across it held the first farm in 9 of 9 winds. The same beginner stopping after two lines held it in none. Looking at the path never changes the fire.
- `tests/path.mjs`: the path on the page at desktop, 1024x600 and phone size.
- `tests/crash.mjs`: lost graphics, a drawing error, a killed tab and a browser without 3D. The game says what happened and goes back to the fire. A killed tab lost at most ten fire minutes.
- `tests/stress.mjs`: 90 fires in one ten-minute sitting, with orders, resizing, menus and leaving half way. No crash, and memory stayed level. An earlier run showed about eight shapes left behind per fire; that is fixed.
- One AI tester played it cold and reported what confused it. Its main points were fixed.
- Screens looked at on desktop, 1024x600, 375x812 and 812x375.

## Known limits

- On built-in graphics, the Auto setting lowers the sharpness of the picture to stay near 40 to 45 frames a second at full HD. A real phone has not been tested, only a phone-sized browser.
- Pulled-out teams go to burned or clear ground and move again by themselves if the fire turns, but no spot is certain: about 1 in 12 were warned again. If no way out is safe enough, the game says so and the team is not sent.
- Teams nobody orders out look after themselves badly on purpose: they run late and by the nearest way. A burnout can also hurt the crew that lit it without a red warning first.
- The red path and the forecast are only as good as the wind forecast, and they do not count embers or burnouts still to be lit.
- The pull-out test wants fewer than 5% of teams warned again after arriving. It gets 8% (7 of 87), so it is reported as failed.
- Random fires vary in difficulty and are not checked in advance, so a few may not be winnable. Daily fires are.
- Sound was made from filtered noise and its levels were measured, but nobody has listened to it yet.

## How it was made

Designed and built by AI agents (Claude) working for Zach Shirley, in one evening. The rules came first, without any drawing, and were proven by scripted players before the 3D view was made. Every model, texture and sound is made in code; there are no outside art or audio files. The 3D library is [three.js](https://threejs.org) (MIT licence, included in `vendor/`).

All rights reserved; source is public to read.
