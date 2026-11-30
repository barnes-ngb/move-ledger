# ADR-0010: A plan page inside the move

Status: accepted
Date: 2026-11-29

## Context

Two weeks are left before the container is loaded, and the house is not packed. Both people packing have ADHD. What they asked for is a page that says what today is for, who has it, what dinner is, and when to stop, so that nobody has to decide what comes next. One of them has limited energy and fixed appointments, so each day needs a smaller version to fall back to. They want to check lines off and see each other's marks.

The Thanksgiving trip page under `public/trip/` did a similar job for one day. It is public, and it keeps marks in the browser, so one phone never sees the other's. Neither holds here. This plan names appointments and the dates the house will stand empty, which is the same class of information ADR-0006 kept out of `public/` and out of the bundle.

`AGENTS.md` lists what the app does not grow into without a record. A day plan is not on that list by name, and it is not a box either, so it gets a record.

Non-negotiable constraints: nothing about the household's days is committed to this repository; the page reads nothing that is not behind sign-in; it works offline; the data is exportable; marking a line is one tap; two phones marking the same day do not undo each other.

## Decision

Add a `plan` subcollection under the move, one document per day or standing list, readable and writable by members only, and a `Plan` screen under the move overview that opens on today. The plan is written elsewhere and pasted in. A mark is a single-field update on the entry, not a rewrite of it, and so are the low-energy switch and adding or removing one task. Only a paste writes an entry whole.

## Alternatives considered

**A second static page under `public/`, like the trip page.** Lost because the URL is public and the marks would stay on one phone, which is the one thing that was asked for.

**A JSON module in `src/` behind the signed-in route.** Lost for the reason ADR-0006 gave: the bundle is a public asset.

**A shared document or a calendar outside the app.** Lost because the people packing already open this app with a box in one hand. A calendar reminder still points at the page; it does not replace it.

**Whole-entry writes for a mark, as the care team does.** Lost because two people mark the same day in the same hour, often with one phone offline in the basement. Last write wins would erase marks. A care card is edited by one person at a time; a day is not.

**A general task manager: recurring tasks, assignments by account, carry-over of unfinished work.** Lost under ADR-0002. The plan covers one move and ends with it. `who` is a label the household writes, not a member reference, so a helper or a hired crew can be named without an account.

## Consequences

Easy: either person opens one link, sees today, and marks a line. The other sees the mark. A hard day is switched to its low-energy version with one tap, and the other person sees that too. Correcting the plan is pasting it again; marks on tasks that survive are kept.

Hard: the plan has to be written in the import format. The app edits a day only by adding or removing a task. Moving a task to another day means removing it and adding it.

Impossible without a new record: anyone but a move member reading the plan; reminders or notifications from the app; the app writing or rescheduling the plan itself.

The export rule is met on the page (Copy as text), as on the care team, because the move export bundle is the box record and the plan is not part of it.

A link ending in `?plan` opens the screen directly once a person is signed in. The query is dropped after use. This is the only deep link in the app and does not add a router.

## Revisit when

The household wants the app to move unfinished tasks forward on its own, or wants the plan after the move is marked complete.
