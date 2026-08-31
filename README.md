# ScriptSmith

### Auditable CSV repair through generated transformation scripts

ScriptSmith is an agentic workflow that repairs messy tabular data without asking an LLM to rewrite the dataset. The agent generates JavaScript, executes it, verifies the result, and records every attempt.

> **Core idea:** generate a reusable repair program, not a newly hallucinated copy of the data.

## At a glance

| | Direct LLM baseline | ScriptSmith agent |
|---|---|---|
| Model output | Complete cleaned CSV | JavaScript repair script |
| Large-file behavior | Limited by response size | Script processes all rows locally |
| Unrequested changes | Difficult to detect | Measured through preservation scoring |
| Missing data | May be fabricated | Must remain empty when unrecoverable |
| Verification | None | Deterministic invariant checks |
| Audit artifact | Final CSV only | Script, CSV, metadata, and trajectory |

## Problem

**Intended users:** data analysts and operations teams handling CSV exports.

**Common failures:**

- inconsistent dates and categorical values;
- numeric values containing text or currency symbols;
- incorrect calculated totals;
- exact duplicate transactions;
- destroyed values represented by sentinels such as `N/A`;
- plausible unit errors, such as pounds stored under a kilograms header.

**Why a direct LLM prompt is insufficient:**

- the complete dataset must fit through the model input and output;
- correct cells can be silently modified;
- missing values can be replaced with plausible inventions;
- the repair is not reusable or independently auditable.

## Workflow

```mermaid
flowchart LR
    A[Messy CSV] --> B[Deterministic profile]
    B --> C[Gemini writes JavaScript]
    C --> D[Pre-execution guards]
    D --> E[Child-process execution]
    E --> F[Deterministic verification]
    F -->|Issues found| C
    F -->|Pass or round limit| G[Repaired CSV]
    G --> H[Script + metadata + trajectory]
```

### Deterministic verification

The verifier reports:

- duplicate `txn_id` values;
- non-numeric quantity, price, weight, or total values;
- invalid `YYYY-MM-DD` dates;
- negative quantities;
- totals that differ from `quantity × unit_price_usd`;
- product-level `weight_kg ÷ quantity` outliers.

Generated scripts are rejected before execution if they use incompatible module syntax or embed row-specific transaction IDs.

## Technology

| Component | Choice |
|---|---|
| Runtime | Node.js 22, plain ESM JavaScript |
| CSV parsing | Papa Parse |
| Model | Gemini 2.5 Flash via `@google/genai` |
| Execution | Node child process with a 30-second timeout |
| Evidence | JSON trajectories, metadata, scores, and Markdown report |
| Data | Deterministic synthetic transactions |

No database, web framework, build step, or private dataset is required.

## Quick start

### Prerequisites

- Node.js 22.x
- npm 10.x
- Gemini API key from Google AI Studio

### Installation

```bash
git clone <repository-url>
cd hackathon-project
npm install
cp .env.example .env
```

Add the key to `.env`:

```text
GEMINI_API_KEY=your_key_here
```

Never commit `.env`.

### Validate and generate cases

```bash
npm run validate
npm run generate
```

Expected validation result:

```text
HARNESS OK
```

The harness proves that:

| Input | Required score |
|---|---:|
| Unrepaired messy CSV | `0.000` |
| Ground-truth oracle repair | `1.000` |

## Run the experiment

### Single case

```bash
npm run baseline -- --case 1
npm run agent -- --case 1
npm run report
```

### All ten cases

```bash
npm run baseline
npm run agent
npm run report
```

### Score an output directly

```bash
node src/score.js \
  --repaired results/agent_case1.csv \
  --truth data/truth_case1.json
```

## Evaluation design

| Property | Value |
|---|---|
| Cases | 10 deterministic datasets |
| Clean rows per case | 300 |
| Known corruptions per case | 48 |
| Error categories | 8 |
| Hard cases | Cases 2 and 7 oversample unit errors |
| Primary metric | Exact fraction of injected errors repaired |
| Safety metrics | Preservation rate, fabricated values, unexpected rows |
| Operational metrics | Runtime, rounds, input/output tokens |

### Error categories

1. Date formatting
2. Quantity containing text
3. Currency-formatted unit price
4. Country capitalization
5. Incorrect calculated total
6. Pounds recorded as kilograms
7. Missing-value sentinel
8. Duplicate row

## Current evidence

The repository contains a completed case-1 smoke test and all currently available baseline runs.

| Metric | Direct baseline | ScriptSmith agent |
|---|---:|---:|
| Exact repair score, case 1 | `0.000` | `0.625` |
| Preserved non-target cells | `0.000` | `0.998` |
| Output rows | Malformed/truncated | `300` |
| Known errors fixed | `0 / 48` | `30 / 48` |

These are preliminary results, not a claim about the complete ten-case evaluation. See [`results/summary.md`](results/summary.md) for completed cases and [`CHANGELOG.md`](CHANGELOG.md) for the experiment history.

## Ablations

Use the same cases and model for each comparison:

```bash
npm run agent -- --case 1 --no-profile
npm run agent -- --case 1 --no-verify
npm run agent -- --case 1 --max-rounds 1
```

| Flag | Question tested |
|---|---|
| `--no-profile` | Does deterministic context improve the repair? |
| `--no-verify` | Does feedback catch failures before delivery? |
| `--max-rounds 1` | What is the value of iterative rewriting? |

Running an ablation with an existing case number overwrites that case's final agent artifacts. Preserve evidence before doing so.

## Output artifacts

| Path | Description |
|---|---|
| `results/baseline_caseN.csv` | Direct-prompt baseline output |
| `results/agent_caseN.csv` | Final delivered agent output |
| `results/repair_caseN.js` | Generated transformation used for delivery |
| `results/trajectory_caseN.json` | Profile, scripts, failures, and verifier feedback |
| `results/*_caseN.meta` | Model, runtime, rounds, and token counts |
| `results/*_caseN.score.json` | Detailed per-error score |
| `results/summary.md` | Aggregated comparison table |

## Repository structure

```text
.
├── src/
│   ├── csv.js              # Lossless CSV read/write utilities
│   ├── makeClean.js        # Synthetic clean dataset
│   ├── corrupt.js          # Eight deterministic error injectors
│   ├── score.js            # Exact repair and safety metrics
│   ├── oracle.js           # Perfect hidden-ground-truth repair
│   ├── validate.js         # Harness self-test
│   ├── gemini.js           # Model calls, usage, and retry handling
│   ├── runBaseline.js      # Fair direct-prompt baseline
│   ├── runAgent.js         # Profile → generate → execute → verify loop
│   └── summarise.js        # Markdown experiment report
├── results/                # Evidence and final artifacts
├── CHANGELOG.md            # Improvement history and lessons
└── package.json            # Reproduction commands
```

## Rate limits and resuming

The runners:

- wait five seconds between cases;
- retry HTTP 429 and transient network failures with exponential backoff;
- preserve completed cases;
- continue the batch after a case exhausts its retries.

The observed development account allowed 20 Gemini 2.5 Flash requests per day. A baseline needs one request per case, while the agent can need up to three. Resume incomplete cases individually after quota reset:

```bash
npm run baseline -- --case 8
npm run agent -- --case 8
```

Use the same model and flags across all reported cases.

## Safety and limitations

- Generated scripts run in a separate process with a timeout, not a hardened OS sandbox.
- Only synthetic or explicitly approved data should be used.
- A human should review generated scripts and repaired data before consequential use.
- The current agent result is imperfect and reports fabricated and collateral changes.
- Model behavior can vary; trajectories and metadata make each run inspectable.

## Reproducibility checklist

- [x] Dependency versions locked
- [x] Synthetic data generated deterministically
- [x] Baseline and agent use identical cases
- [x] Scorer validated at `0.000` and `1.000`
- [x] Prompts and verifier code included
- [x] Representative trajectory included
- [x] Runtime and token usage recorded
- [ ] Complete final ten-case agent evaluation

## Key insight

> A plausible value is not necessarily a correct value. Reliable repair comes from combining model judgment with deterministic, cross-row evidence and verification.

## License

MIT
# hackthon-micro
