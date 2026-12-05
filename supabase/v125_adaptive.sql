-- v125: Adaptive (multistage) mocks, like the real Digital SAT.
--
-- module_number 3 = the EASIER version of Module 2 ("2-modul, oson").
-- module_number 2 stays the standard / harder Module 2. A section that has
-- module-3 rows is adaptive: after Module 1 the student is routed to the
-- harder (2) or the easier (3) Module 2 by their Module 1 result.
alter table questions drop constraint if exists questions_module_number_check;
alter table questions add constraint questions_module_number_check check (module_number in (1, 2, 3));

-- The routing decided on the server after Module 1: {"reading":"hard","math":"easy"}.
alter table mock_starts add column if not exists routes jsonb;

-- Per-mock routing threshold (how many Module 1 questions correct → harder Module 2):
-- {"reading": 15, "math": 12}. null = default (see lib/scoring.ts DEFAULT_THRESHOLD).
alter table test_configs add column if not exists adaptive_threshold jsonb;
