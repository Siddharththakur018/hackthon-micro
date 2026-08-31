# Improvement Changelog

Fill the evidence columns after running all ten cases. Do not invent results.

| Stage | What we tried and why | Evidence | Decision / learning |
|---|---|---|---|
| Baseline | One direct prompt asks Gemini to clean and return the CSV. This represents a competent first attempt. | Run `npm run baseline`, then `npm run report`. | Establishes the fair starting point. |
| Iteration 1: code generation | The model emits a reusable JavaScript transformation instead of rewriting cells itself. | Compare agent and baseline exact-repair scores. | Tests whether code is safer and scalable beyond the prompt context. |
| Iteration 2: deterministic profile | Supply row counts, duplicates, numeric counts, samples, and low-cardinality values. | Compare the default agent with `--no-profile`. | Shows whether grounded context improves repair decisions. |
| Iteration 3: verification loop | Execute the script, check invariants, and feed issues back for a rewrite. | Compare the default agent with `--no-verify`; inspect trajectories. | Shows whether feedback catches failures before delivery. |
| Final | Combine code generation, profiling, sandboxed execution, and verification. | Report the ten-case average and cases 2/7 separately. | Identify which workflow choice contributes most. |

## Main failure mode and hot take

Single-row plausibility is not enough for reliable data repair. A pounds value under a kilograms header can look valid alone; repeated relationships across rows expose it. The practical lesson is that agents become more trustworthy when deterministic structure—not a longer prompt—provides evidence and checks their work.

## Development evidence (case 1 smoke test)

- The direct baseline returned only six data rows from a 306-row messy input and scored `0.000`, demonstrating the output-limit failure of direct CSV rewriting.
- The first agent workflow preserved the dataset scale and scored `0.500`, but retries exposed ESM/CommonJS incompatibilities and row-specific hard-coding.
- Adding pre-execution guards rejected `require()` and embedded transaction IDs. Capping Gemini's thinking budget prevented truncated repair scripts.
- The current case-1 smoke result scores `0.625`. This is preliminary evidence only; the final submission must use all ten cases and retain failed trajectories.
- A ten-case baseline batch reached the observed 20-request daily free-tier quota. Exponential 429 retry worked and the runner continued to later cases instead of killing the batch; missing cases must be resumed in another quota window.
