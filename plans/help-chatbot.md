# Help chatbot for openDAW

Status: parked, nothing implemented.

Goal: users ask a question in plain words and get an answer from the manual, with links to the pages.

## Ruled out
1. Model in the browser: the download of roughly 1 to 2 GB is a blocker.
2. Rented model at an outside provider: not wanted.

## Findings
1. No training is needed. The search picks the matching manual sections and a small open model answers only from those, so answers follow every manual update.
2. The manual is small enough for this, about 72,000 words.
3. The source code is not: 21 MB, and small models misread code. Use it beforehand to find features the manual does not explain, and write those sections.
4. The manual search already exists (`packages/app/manual/src/ManualSearch.ts`), but every typed word must be on the page and a result shows only the page name.
5. Spotlight opens the manual but does not search its text.

## Phase 1: better manual search, no AI
1. Accept whole questions: ignore filler words, match similar words, best match first.
2. Show the matching section with its text and jump straight to it.
3. Offer the same search in Spotlight.
4. Fill the manual gaps found in the source code.

## Phase 2: test a small model on Hetzner
1. Get the server size: `nproc; free -h; lscpu | grep "Model name"; uptime`
2. Pick a small open model that fits, with a licence that allows this use.
3. Try about 30 real user questions, check the answers and measure the time to the first word.
4. Stop here if the answers are wrong too often or too slow.

## Phase 3: chat window in the studio
1. The answer appears while it is written, with links to the manual pages.
2. It says so when the manual has no answer, instead of guessing.
3. If the server is busy or down, the user gets the matching sections from phase 1.
4. Questions are queued and limited per user.

## Risks
1. Without a GPU, expect several seconds before an answer starts, and a queue when several people ask. Not measured yet.
2. The current server also runs the live rooms and their calls, so the model could disturb them.

## Open decisions
1. Current server with a strict limit, or a second small server (recommended)?
2. Are questions stored to improve the manual, or never kept?
