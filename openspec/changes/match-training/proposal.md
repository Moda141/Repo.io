
## As built — fix of 2026-12-15 (first training on the trial VM)

The first run on the VM's 880k customers gave m that did not add up to 1 per comparison (Name 1.55, territories 1.5)
and a prior of 1.05e-10. Causes: Splink averages a comparison's m over the EM sessions, and a level a session never saw
kept its starting m beside learned ones; the prior came from deterministic rules (identifiers, first phone) that find
almost no pairs among C4C customers. Fixed (approved by Mohamed):
- each EM session runs in a linker of its own; a comparison takes the m of the sessions that learned all its levels,
  adding up to 1, else keeps its starting m (and says so in the notes); no level's m is below 0.01, so no level vetoes
  a match alone;
- the prior is the share of pairs inside the golden records the sample belongs to now, scaled to the domain; with
  fewer than 20 such pairs the configured prior stays;
- weights under which two records with the same name and phone, agreeing on every must-agree attribute, would score
  under the auto-merge threshold are not saved;
- the screen shows the prior, that score, the notes, and when the weights were not saved.
