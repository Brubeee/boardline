# Boardline

Boardline turns board exam dates and unfinished chapters into a daily study plan. [Open Boardline](https://brubeee.github.io/boardline/)

- Import CBSE Class 10 papers with editable syllabus topics and target dates, or add any exam manually.
- Track practicals, admit cards, pre-boards and results. Export exam dates and timed study blocks to your calendar.
- Log partial study time, pick up where you left off, and mark topics done when you are ready.

## AI study tools

**Preparation → Paste syllabus** drafts topics for review before saving. **Today → Study steps** drafts a timed session for a recommended topic.

Use **AI access** to connect your own Gemini Developer API key from a project on the Free tier. Boardline uses Gemini 3.5 Flash-Lite and keeps the key in the current browser tab. Disconnect it from the same menu. The Gemini API tier is managed separately from a Google AI Pro subscription. [Gemini Developer API pricing](https://ai.google.dev/gemini-api/docs/pricing)

Boardline can also use Chrome’s built-in model when it is ready on the device. The planner and standard study tools work without an AI connection. Planner data, pasted syllabuses and recent AI drafts are saved on the device. After the first successful visit, the site can reopen offline.

## Local development

Run `python -m http.server 4173 --bind 127.0.0.1` and open `http://127.0.0.1:4173/`. Run the planner suite with `node --test boardline.test.mjs`.
