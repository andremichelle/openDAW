# Interactive tutorials

Goal: a tutorial runs inside the studio. A voice explains, the control is highlighted, the user does it, the next step follows. At the end the user has a real project.

## How it works
1. A tutorial is a small text file with a list of steps, plus one short voice file per step. Five minutes of speech is about 1.2 MB (Opus at 32 kbit/s).
2. A step has a text, a voice file, a control to highlight and a result to wait for.
3. It waits for the result, not for the click. "Add an instrument" is done when the instrument exists, so shortcuts and other ways count too.
4. Controls are found by a fixed name, never by position or label. The studio tour already does this for 19 areas (`ui/tour/TourAnchors.ts`), and its card and highlight are reused. The tour itself stays as it is.
5. Knobs are named by device and parameter, so all automatable controls are covered in one place.
6. A control inside a closed menu, panel or screen: the highlight first shows what to open.
7. Later steps can refer to things made earlier, like "the synth from step 2".
8. The file holds only data and no code, so loading one is safe.

## Setting a value
1. Exact (the default): the user double-clicks the control and types the value. The step is done when the value is reached, also by turning. The first such step in a tutorial teaches the double-click.
2. Explore: the user plays with the control for as long as they like and presses "Move on". Whatever they chose stays in their project.
3. You pick one of the two per step in the story board. An explore step can suggest a value to start from.
4. Later steps never depend on the value chosen in an explore step.

## Making a tutorial
1. Start a new project and build, for instance, a dub techno loop. There is no recorder, the undo history already holds every step. A knob movement counts once, with its final value, and undone steps are not in it.
2. Connect Claude Code through "Connect Agent..." and ask for a tutorial. Claude reads the steps with the tool `get_history`, in plain words. This has to happen before the project is closed or the page is reloaded, the history starts empty after that.
   - Playback, recording and arming a track are not in the history. You tell Claude where they belong.
3. Claude groups the actions into steps and describes them in plain English, on your subscription.
   - Every step is an instruction in the present tense that names the musical goal: "Draw a C minor chord", never "four notes were added".
   - The single actions stay inside the step as its smaller steps: "Double-click the region to open the editor", "Draw a C at bar 1", and so on.
4. Claude writes only the words and the grouping. The control and the result to wait for come from the recording, so they cannot be made up.
5. The story board shows one card per step. You edit the text, join, split, reorder or delete steps, and ask Claude to rewrite one. If a new order cannot work, the card says so.
6. "Test from here" plays the tutorial in the studio from any step, spoken by the browser's speech API.

## Voice
1. The final voice is rendered by ElevenLabs with a script on your computer. The key stays there and never reaches the studio.
2. One voice file per step, and only steps with changed text are rendered again.
3. The text is always visible, so a tutorial works muted and can be translated.
4. The voice is silent while the user records.

## For the user
1. A floating card stays on screen for the whole tutorial and can be moved. Buttons: Back, Repeat, Skip, "I don't know how", "Show me" (the studio does the step) and Stop.
   - "I don't know how" extends the tutorial on the spot: the step opens into its smaller steps and continues with the next one afterwards. They come from the recording, so this needs no AI while the user follows the tutorial.
   - Stop works at any point. The project stays open exactly as it is and belongs to the user.
2. The studio stays fully usable. The tutorial takes no keys and undo works as usual.
3. A tutorial starts in a new project or in one it brings along, never in the user's open project.

## Phases
1. First iteration, for us only: Claude reads the history, story board, and the player with the speech API. Done when the tutorial of your dub techno loop is written, edited and can be followed from a blank project to the same loop, apart from the values the user chose in explore steps.
2. It is built in this order and you try each part: ~~`get_history`~~, then the player with a hand-written tutorial, then the story board.
   - The tutorial is a dub techno loop (`/tutorials/dub-techno`), written from the history of "Tutorial-1". It is a JSON file (`content/dub-techno.json`), checked by `TutorialFile.parse` before it starts. It has chapters with short steps and covers instruments, presets, effects, regions, notes, loops, values, choices, names and listening.
   - The player reads the project all the time and shows the first step that is not fulfilled. After a wrong turn or an undo the card says how to repair it, there is no state of its own that could be wrong.
   - Still missing: voice, Back, Repeat, Skip, "I don't know how", "Show me", explore steps, moving the card, and continuing after the page was reloaded.
   - The studio needs a window about 740 pixels high to show timeline, editor and devices together. Below that the card asks for a taller window or to zoom out.
3. Second iteration: ElevenLabs voice, "Show me" and the automatic run.
4. Tutorials on the community, see below.

## Tutorials on the community (built on both sides, not deployed)
1. ~~A tutorial is a new kind next to scripts, presets and templates, built the way templates are (`opendaw-community/plans/23-project-templates.md`): "Tutorials" in the sidebar with a list, a page per tutorial at `/@handle/tutorials/<name>`, likes, comments, report and hide.~~ See `opendaw-community/plans/39-tutorials.md`.
2. ~~The page shows the name, a description, the estimated duration (`TutorialDuration`, calculated from the steps for a beginner, not measured yet), the parts, the instruments and effects used, and a player with the end result that can loop. "Start tutorial" opens the studio at `/tutorials/<id>`.~~
3. ~~The preview is audio, rendered by the studio from the finished project between the loop markers. The end of the loop carries the tail of the last round, so it repeats without a gap.~~
4. Upload: the agent has the tool `publish_tutorial` in the studio connection. It takes the tutorial file, checks it, checks that the open project is its end result, renders the preview from it and sends both with the connection the studio already has to the community. The answer is the address of a draft, which the member looks at and publishes.
   - Uploads are limited to @andremichelle at first. Anyone else gets a refusal that says why.
5. ~~The community checks the file again on upload and refuses unknown fields. The studio checks it once more before it starts.~~
6. ~~The dashboard gets a "Tutorials" tab that lists all published tutorials for everyone, connected or not. It reads an index like the one for templates.~~
7. Dub techno is the first one uploaded. After that the built-in copy goes.
   - What the studio expects from the community:
     - `POST /api/publish/chunk` as for a track: `mixdown` is the preview (FLAC, one round of the loop), `bundle` is JSON `{version: 1, tutorial, description, minutes, replaces?}`.
     - `POST /api/publish/tutorial/finish` answers `{url}`, the address of the draft.
     - `GET /api/publish/tutorials/index.json` answers `{version: 1, tutorials: [{uuid, name, description, author: {handle, displayName}, parts, minutes, page, file, preview, modified}]}`.
     - `file` and `preview` lie below `/api/publish/tutorials/` on the same address.
8. ~~A tutorial can use an instrument or effect that an older studio does not have. The studio then says that it needs an update instead of starting.~~
9. ~~The last card asks "Enjoyed this tutorial? Give it a like" and links to the tutorial's page. The built-in copy has no page, so it does not ask.~~

## Surviving UI changes
1. The type check fails when a named control is removed from the list while the built-in tutorials still use it.
2. An automatic run plays every tutorial with "Show me" and reports the step that no longer works.
3. If a control is missing for a user, the step still shows its text and can be skipped.

## Risks
1. Drawing notes and dragging regions are harder to record, highlight and check than buttons. A dub techno loop needs notes, so we find out early.
2. Controls without a fixed name are recorded as "unnamed", so the first recording shows which ones still need a name.
3. The card must stay visible above dialogs and in separate windows.
4. Your subscription is for our own use. If the community gets the recorder, Claude's part needs another solution.

## Decided
1. We make the tutorials first.
2. Claude on your subscription for the descriptions, the speech API for testing, ElevenLabs for the final voice.
3. Values are typed in exactly, and a step can optionally let the user explore and move on.
