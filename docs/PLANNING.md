# Smart planning, calendar export and locked projects

Atlas OS spreads your open tasks over the coming days, in the order you ranked your projects,
without missing a deadline it can still meet and without loading a day beyond what you set.
Everything is computed on your computer; nothing leaves it unless you turn on an external
calendar yourself.

- Where: **Calendar › Planning** (also `/calendar?view=plan`). The **Month**, **Week** and **Day**
  views show the same blocks, with their hours, next to the deadlines and reminders.
- The assistant answers "What should I do today?" from the same plan, with or without Ollama.

## How the plan is made

Code: [`src/domain/planner.ts`](../src/domain/planner.ts) (pure, tested in `planner.test.ts`).

1. **Project order.** You rank projects with ↑ / ↓ (main project, secondary, no. 3…). The rank is
   stored on the project (`plan_rank`). Projects you never ranked come after, by priority
   (critical → low), then target date, then name.
2. **Tasks.** Every open task (draft or active) is planned. A task split into sub-tasks is planned
   through its sub-tasks. A task's length is its _effort_ in hours (1 = one hour); without effort
   it counts as one hour. Its deadline is its own due date, or else the nearest target date above
   it (sub-project, project).
3. **Filling a day**, up to your "work per day" (4 h by default), on your working days only
   (Monday–Friday by default):
   1. what is overdue or due that day;
   2. what is _tight_: the work due by a date, earliest first, already takes 80 % or more of the
      time left before that date, so it cannot wait;
   3. everything else, by project order, then due date, then name.

   A task waits for the tasks it _depends on_. A task longer than what is left of a day continues
   the next day ("part 2"). What does not fit in the next 28 days is listed as "does not fit yet".

4. **Intensity.** A task is light, medium (default) or heavy (`task_details.intensity`). A day holds
   at most `heavyPerDay` heavy tasks (1 by default, up to 3, or 0 = no limit, under **Your days**);
   the rest of the day goes to light and medium ones, still in project order. A long heavy task
   counts on each day it runs. Deadlines come before this rule: what is overdue, due that day or
   tight goes over the limit, and if the limit alone would make a task miss its deadline (the plan
   with no limit keeps it), the heavy tasks involved are freed from it. Such a block says why it is
   over the limit. A day can stay partly empty when only heavy work is left.

5. **Not finished.** A task left unfinished (`resume_note`, `remaining_effort`, `resume_after` on
   `task_details`) is planned again on the first working day after `resume_after`, for
   `remaining_effort` hours (`effort` keeps the first estimate), after overdue and tight work but
   before the ordinary project order, until it is done or its note is removed. The plan is still not
   stored: this state is on the task. The proposed time left is `effort` minus the minutes timed on
   the task ([`src/domain/unfinished.ts`](../src/domain/unfinished.ts)); timed sessions know a task by
   its title and project, so two tasks with the same title in one project share them. Notes go to the
   .ics file and the phone with their block, never for a locked project, and never to an external
   calendar.

The plan is **never stored**. It is recomputed from your data every time, so changing a rank, a
priority, a due date or the daily load re-plans immediately, in the Planning view and in the
assistant.

## The padlock (locked projects)

Code: [`src/domain/privacy.ts`](../src/domain/privacy.ts), applied on the server in
[`src/domain/plan-export.ts`](../src/domain/plan-export.ts).

A locked project (or sub-project) is still planned **on your computer** (you still have the work to
do), but it never appears in anything that leaves it: the ICS file, an external calendar, and later
the phone. Concretely, these are held back:

- the locked project or sub-project itself;
- everything inside it, at any depth (sub-projects, tasks, events…);
- anything _linked_ to it that does not belong to another, unlocked project (an event or a note
  about it, for example);
- every link between it and other projects. The other projects themselves stay visible, without
  any trace of the link.

The plan is computed with the locked work in it and then filtered, so the times of the other
blocks are exactly what Atlas OS shows; the locked work only leaves an unexplained gap.

The filter runs on the server from the stored data: a request cannot ask for a locked project to be
included. Tests: `src/domain/privacy.test.ts`, `src/domain/ics.test.ts`, `tests/api/planning.test.ts`.

The Month, Week and Day views of the Calendar draw the blocks of `exportablePlan`, the function the
ICS file, the external calendars and the phone use: locked work is not drawn there either (the
deadlines and reminders of a locked project still are, as before). The Planning view alone lists the
locked blocks, with a padlock.

## ICS export

**Calendar › Planning › Download the calendar (.ics)**, or `GET /api/calendar/ics`. The file
follows RFC 5545 and opens in Google Calendar, Outlook, Apple Calendar, Thunderbird and phone
calendar apps. Planned blocks use floating local time (09:00 stays 09:00 wherever it is opened);
deadlines are all-day events. Event identifiers are stable, so re-importing updates instead of
duplicating (in apps that support it).

## External calendars (optional, off by default)

Atlas OS can write your plan into a dedicated **"Atlas OS"** calendar at Google or Microsoft. It is
**off** until you turn it on, and turning it on shows a warning that data then leaves your
computer. It is one-way (Atlas OS never reads your other calendars) and locked projects are never
sent. Disconnecting forgets the access (and revokes it at Google).

Atlas OS has no server and no shared account, so **you use your own OAuth app**. This is a one-time
setup of about ten minutes.

### Google Calendar

1. Open the [Google Cloud console](https://console.cloud.google.com/), create a project.
2. _APIs & Services › Library_: enable the **Google Calendar API**.
3. _OAuth consent screen_: user type "External", add yourself as a test user. Scope:
   `https://www.googleapis.com/auth/calendar.app.created` (Atlas OS can only see the calendars it
   creates itself).
4. _Credentials › Create credentials › OAuth client ID_, type **Desktop app**.
5. Copy the **client ID** and **client secret** into Atlas OS (Planning › External calendars ›
   Google › Turn on…), tick the box, sign in.

### Microsoft (Outlook, Microsoft 365)

1. Open [Microsoft Entra › App registrations](https://entra.microsoft.com/) › _New registration_.
   Supported accounts: "Accounts in any organizational directory and personal Microsoft accounts".
2. _Authentication › Add a platform › Mobile and desktop applications_, redirect URI
   `http://127.0.0.1` (any port is accepted on the loopback address).
3. _API permissions_: Microsoft Graph, delegated, `Calendars.ReadWrite` and `offline_access`.
4. Copy the **Application (client) ID** into Atlas OS (no secret), tick the box, sign in.

### How the connection works

- Sign-in uses OAuth 2.0 with PKCE. The browser comes back to
  `http://127.0.0.1:<port>/api/calendar-sync/<provider>/callback`, accepted only on the loopback
  address and only with the one-time `state` Atlas OS created.
- The refresh token is stored in your local database (`calendar_connections`), nowhere else.
- "Sync now" replaces the events in the "Atlas OS" calendar from today to the end of the plan.
- Code: [`src/server/calendar-sync/`](../src/server/calendar-sync/). The provider adapters are
  tested against fakes (`tests/api/planning.test.ts`); they were not run against live Google or
  Microsoft accounts in the automated tests.

## API

```
GET    /api/calendar/ics?today=&offset=&dailyMinutes=&workDays=&horizonDays=&dayStart=&lang=
GET    /api/calendar-sync                        status of both providers (off by default)
POST   /api/calendar-sync/:provider              { clientId, clientSecret?, consent: true } → { authUrl }
GET    /api/calendar-sync/:provider/callback     OAuth return (loopback + one-time state only)
POST   /api/calendar-sync/:provider/sync?tz=…    write the plan (same query as the ICS route)
DELETE /api/calendar-sync/:provider              forget the connection
```
