# Connect Boardline to Lovable

Copy `boardline.mjs` and `boardline.d.mts` to `src/lib/` in the Lovable app. The engine uses browser local storage and runs without packages, a server, or API keys. The declaration file describes every input and output. Initialize the store once in browser code on HTTPS or localhost.

```tsx
import { useEffect, useState, useSyncExternalStore } from "react";
import { createBoardlineStore, deriveDashboard } from "@/lib/boardline.mjs";

export const boardline = createBoardlineStore();

export function useBoardline() {
  const state = useSyncExternalStore(boardline.subscribe, boardline.getSnapshot);
  const [clock, setClock] = useState(Date.now);

  useEffect(() => {
    const timer = window.setInterval(() => setClock(Date.now()), 1_000);
    function syncClock() { setClock(Date.now()); }
    document.addEventListener("visibilitychange", syncClock);
    return () => {
      window.clearInterval(timer);
      document.removeEventListener("visibilitychange", syncClock);
    };
  }, []);

  return { state, dashboard: deriveDashboard(state, Math.max(clock, Date.now())) };
}
```

## Screen bindings

| Screen or action | Engine |
| --- | --- |
| Today and countdowns | `dashboard.nextExam`, `dashboard.recommendations`, `dashboard.warnings`, `dashboard.completedTodayMinutes`, `dashboard.scheduledMinutes` |
| Daily study budget | `state.dailyBudgetMinutes`, `boardline.setDailyBudget(45)` |
| Exams and important dates | `dashboard.exams`, `dashboard.milestones`, and the corresponding add, update, and remove methods |
| CBSE import | `CBSE_PRESET`, `CBSE_DATE_SHEET`, `boardline.importCbsePapers(["041", "086"])` |
| Subject prep | `dashboard.subjects`, topic add, update, remove, and `boardline.setTopicDone(topicId, true)`. Pass `false` to reopen. |
| Partial study | Call `boardline.logStudyMinutes(topicId, minutes)`. Show `minutesStudied` and `remainingMinutes` on topic rows and label recommendations with `resumed: true` as “Continue.” |
| Study resources | Call `getStudyResources(exam)` on each subject. Use the returned provider and label. Manual subjects get a labeled video search and textbook index. |
| Schedule export | `buildCalendarFile(state)` downloads all exams and milestones. |

Pass date input values as `YYYY-MM-DD` and time input values as 24-hour `HH:mm`. Display times as IST. Pass milestone types `practical`, `admit-card`, `pre-board`, or `result`. All timestamps returned as numbers are milliseconds since the Unix epoch.

Show a started exam separately from upcoming exams. Show an empty progress state when `progressPercent === null`. If Today has pending topics but no recommendations, the student's budget or remaining time may be used up. Give partial recommendations a study action, with completion available once the whole topic is done. Show errors from invalid form input or storage near the action. Confirm exam removal in the UI because it removes the exam's topics.

```ts
const examId = boardline.addExam({
  subject: "Physics", date: "2027-02-20", time: "10:30",
});
const topicId = boardline.addTopic(examId, {
  title: "Light and reflection", targetDate: "2027-02-18", minutes: 30,
});
boardline.setTopicDone(topicId, true);
```

## Calendar actions

Let students choose a start time in IST for today's recommended study blocks and optionally enter break minutes. Recompute the schedule after budget or completion changes. Show a validation message if sessions would extend past midnight or beyond their exam start time.

```ts
import { scheduleStudyBlocks, buildStudyCalendarFile } from "@/lib/boardline.mjs";

const blocks = scheduleStudyBlocks(dashboard, { startTime: chosenTime, gapMinutes: 5 });
const ics = buildStudyCalendarFile(blocks);
```

Use each block's `googleCalendarUrl` for an **Add to Google Calendar** link. Google displays a prefilled event for the student to save. Offer **Download today's plan (.ics)** to import the full schedule as a batch. Both calendar builders return text for a `text/calendar;charset=utf-8` Blob. Suggested names are `boardline-study-plan.ics` and `boardline-exam-schedule.ics`. Calendar entries represent the plan at the time of export. [Google Calendar import instructions](https://support.google.com/calendar/answer/37118?hl=en)

## AI study tools

Put `boardline-ai.mjs` in the server-side function alongside the Lovable AI provider call. Call `generateStudyDraft(request, generateJson)`, where `generateJson({ instructions, payload })` uses the project's managed AI provider and returns parsed JSON. Send instructions as a system message and the JSON-encoded payload as user data. Keep credentials server-side. Show a retryable error if the provider rejects the request, times out, or returns invalid output. Do not fake output or change the study schedule on failure.

- **Draft topics from a syllabus.** The student selects an existing exam and pastes syllabus text. Send `{mode: "syllabus", subject, syllabus}` only when the student asks to generate. Show returned `{topics: [{title, minutes}]}` in an editable review list with date fields. Default each date to the day before the exam or today if the exam is today. Reject dates after the exam. Only on explicit confirmation call `boardline.addTopics(examId, confirmedRows)` once. Filter against existing topic titles in that exam following case-insensitive matching. Show the empty-result state without touching existing topics.
- **Plan this session.** On a Today recommendation, send `{mode: "session", subject, topic: title, minutes}`. Show the returned `{steps: [{title, minutes}]}` alongside the session. Generating steps neither completes the topic nor logs time. Keep the existing “Log study time” and “Mark done” actions.
- **Budget and progress.** Logged time survives refresh and reduces Today’s available budget. Explicitly logged minutes are counted only once. If a student uses the whole estimate and the chapter is still open, Boardline recommends a 15-minute follow-up. Only “Mark done” changes chapter completion. Reopening retains the study log.

Run the engine suite from the NYPO folder with `node --test boardline.test.mjs`.
