# Boardline

Boardline turns board exam dates and unfinished chapters into a daily study plan. [Open Boardline](https://brubeee.github.io/boardline/)

- Choose CBSE Class 10 or 12 subjects to load exam dates and chapter checklists, or add any exam manually.
- Check prepared chapters, flag revision and choose which chapters you want to study today.
- Build, edit and save a daily timetable. Open the CBSE resources page for official sample papers, marking schemes, textbooks and notices.

## AI study tools

**Today → Build my timetable** uses the selected chapters and available time. AI can write focused activities for each block. The same planning flow works with chapter-based suggestions when AI is unavailable.

Use **AI access** to connect your own Gemini Developer API key from a project on the Free tier. Boardline uses Gemini 3.5 Flash-Lite and keeps the key in the current browser tab. Disconnect it from the same menu. The Gemini API tier is managed separately from a Google AI Pro subscription. [Gemini Developer API pricing](https://ai.google.dev/gemini-api/docs/pricing)

Boardline can also use Chrome’s built-in model when it is ready on the device. The planner and standard study tools work without an AI connection. Planner data, pasted syllabuses and recent AI drafts are saved on the device. After the first successful visit, the site can reopen offline.

## Google Calendar deployment

Set the public Web application client ID in the `google-calendar-client-id` meta element. Authorize the site origin in Google Auth Platform, enable the Calendar API and configure the `calendar.events.owned` scope. The published consent screen can link to `privacy.html`. The user authorizes the first upload; Boardline sends only the daily study and revision blocks. Without an OAuth client ID, the timetable offers individual prefilled Google Calendar events.

## Local development

Run `python -m http.server 4173 --bind 127.0.0.1` and open `http://127.0.0.1:4173/`. Run the suites with `node --test boardline.test.mjs boardline-day.test.mjs boardline-calendar.test.mjs`.
