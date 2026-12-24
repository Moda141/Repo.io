# Change · "@" offers names in Feeds

Status: **requested** by Mohamed in chat, 2026-12-24 ("when somebody writes @ in the feed, the users' names should appear").
Target: M4 (ADR-0012: mentions).

1. Typing `@` in a post or a comment lists people who may sign in, name and job title; more letters narrow it, by the name in
   Arabic or English or the user name, hamza and ta marbuta written either way. At most eight; oneself is left out.
2. The focus stays in the text: arrows move, Enter, Tab or a click takes the name, Escape closes; without a match nothing shows.
3. The text gets the name as the page shows it. Two people of one name are written by user name.
4. A mention in a published text opens the person's quick view.
5. Who is told does not change: an active user with the right to the domain (ADR-0012).

Acceptance: a browser test types `@` and part of a name, takes it with Enter, posts, and finds the mention by its name.
