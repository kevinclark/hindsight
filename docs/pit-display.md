# The pit display

**Tools › Pit display › Open the display.** With a second monitor plugged in, the desktop app opens it there, full screen,
and keeps the screen awake. Otherwise drag the window over and press F. Close it from the laptop, or with Alt+F4 / Cmd+W.

It shows what the last match's log showed, so pull each log when the robot is back (Now › Pull from the robot).

| Banner | Means |
|---|---|
| ✕ NOT READY | the last match, or a pit run since, showed a fault |
| ▲ CHECK FIRST | nothing broken that it can see, but something to check |
| – RUN ROBOT CHECK | nothing to fix from the last match; run Robot check before you queue |
| – NO MATCH LOG YET | no match log from today |

A small ▲ tile with a match number is a red still open on the Board from that match ("later": it was deferred). A gray – tile is a part the last log
couldn't check. To clear a card, change it on the
Board (Session › Board): "Check next match" turns it to FIXED? CHECK, and closing it takes it off.

## Try it without a robot

Choose an event under **Replay a past event** (**Load the latest event** if none is listed), then step with **Next log**
or press **Play**. It shows only what was known at that moment.

## Change how it looks

Open **Change the look** under the preview. Colours and sizes have their own boxes; everything else goes in **Your
changes**, and the display follows as you type. Changes stay on that laptop. To make them everyone's, copy them into
`src/pit/look.ts`, where every setting is explained.

| To | Write |
|---|---|
| Put the cards on the left | `{"layout": {"columns": "1fr 730px", "areas": ["banner banner", "cards match", "cards battery", "tiles cameras", "foot foot"]}}` |
| Leave the cameras out | `{"layout": {"areas": ["banner banner", "match cards", "battery cards", "battery tiles", "foot foot"]}}` |
| Make brownouts a fault | `{"checks": {"power/brownout": {"state": "fault"}}}` |
| Change what a card says | `{"checks": {"power/brownout": {"say": "Brownouts: {brownout onsets}", "do": "Swap the battery."}}}` |
| Show a problem it leaves out | `{"checks": {"loop/overrun": {"state": "check", "say": "Code ran slow"}}}` |

A check's name is on its finding in Match review. If the text or cards get too big, the whole picture shrinks to fit.

To picture every moment of an event: `scripts/pit-shots.ts` (its header says how).
