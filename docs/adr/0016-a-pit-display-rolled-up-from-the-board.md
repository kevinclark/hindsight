# 16. A pit display, rolled up from the board, that never says ready

Status: accepted, 2026-12-30.

## Context

Hindsight's screens are read by someone sitting at the laptop. In the pit most people stand two or three metres away and
need three answers: can we go, what do we fix, what's next. A dashboard that lists everything is not readable from there.

## Decision

1. **One picture, nothing to press.** Tools › Pit display opens a window for the pit monitor: a banner, the next match,
   the next battery, one card per part with a problem (worst first), and a small tile for each other part. State is
   always a shape and a word as well as a colour (WCAG 1.4.1); fixes, not readings, are on the card (ISA-18.2).
2. **It judges nothing.** What is open and how serious comes from the board (ADR 4). `src/pit/model.ts` rolls it up;
   the phone can use the same function later.
3. **It never says ready.** It reads logs, so it knows what the last match showed, not what the robot is like now. With
   nothing to fix it says RUN ROBOT CHECK. A ready banner waits for a live check to feed it.
4. **Problems from earlier matches are small.** By the board's rule every open red is due before the next match, so a
   display that followed it would be red all event. A red not seen in the last match, or in a pit run since, is a small
   tile with its match on it, or "later" once it is deferred. A part with an open red never reads as ok, nor does one no
   check could look at in the last log.
5. **The look is one file**, `src/pit/look.ts`: colours, words, sizes, layout, and which problem gets which colour. The
   same text can be changed in the app, live, on one laptop. This table can differ from the board's colours: a brownout
   is a check here and red there. A priority a person sets on the board beats the table.
6. **Any past event replays** as it looked at each moment, to try the display in the shop.

## Consequences

- Between a match and its log being pulled the display is out of date; it says which log it is waiting for.
- Which problem gets which colour is a first guess, tried on one event's 14 matches and 20 pit runs. Lost comms and
  E-stops in pit runs are left out, because unplugging the robot looks the same.
- The battery it suggests is the longest rested with no brownout and no weak match on record. It doesn't know what is charged.
- Not here yet: live readings from the robot, camera video.
