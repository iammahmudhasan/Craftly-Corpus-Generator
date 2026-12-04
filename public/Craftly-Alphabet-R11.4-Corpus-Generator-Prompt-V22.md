# Craftly Alphabet R11.4 — V22 Corpus Generator

**Authoring revision:** `r11.4-v22`  
**Reference:** Craftly Alphabet Engineering Reference, Edition R11.4, 4 December 2026. Book citations are R11.4 section numbers.  
**Corpus bank:** V22 Release 05 with its day-one layer (Chapter 57).  
**Intake:** `craftly.external-corpus.intake.v2`; contract `r10-v1`.  
**Scope:** Standalone authoring instructions for one train-only corpus archive that enters the V22 bank. It keeps the R11 changes of R11.4 §76.3 and the scientific accountability rules of Chapters 77–82, adds the R11.4 coupling rules (R11.4 §8.5) and the repairs the Release 04 audit showed were needed, and replaces the V21 checker. This is an authoring prompt, not a runtime migration or qualification receipt.

## 0. What changed from V21

| Area | V21 | V22 |
|---|---|---|
| Reference | R11.2 numbering | R11.4 numbering; Part I (Chapters 1–6) derives every rule here from first principles |
| Coupling | — | Five coupling rules of R11.4 §8.5 bind the archive to the architecture (§3) |
| CHAT input | `messages`, `verified_state`, `tool_context` | Every CHAT input carries the envelope `messages`, `evidence`, `tool_context`; ordinary CHAT adds `verified_state`. This is exactly what the bank's one codec renders (§8.7) |
| Numerals | Traced in editorial review | Every numeral of a grounded CHAT answer must occur in its input; the checker enforces it (§8.7) |
| Retrieval | Not specified | Dated fetched evidence, abstention on empty or failed fetches (§7.4) |
| SYNTH assertions | “Embedded assertions must check each value obligation” | Assertions check relations and independent recomputations, never a literal expected result (§8.6) |
| SYNTH frame | Comma-separated imports | Imports sorted, unique, no spaces; request spans as JSON strings; output keys named exactly after obligation slots; no numeric literal equal to a bound fact (§8.6) |
| `falsify`/`verify` | Final-ledger hypotheses allowed | Pre-outcome snapshot required; tested hypotheses arrive as `proposed` (§8.6) |
| Window | “Compat” profile names; estimated fit | Elastic admission rule of the bank's codec; smallest fitting profile; never crop; exact measurement with the bank's `day1/` renderer when supplied (§8.2) |
| Brief | Track, mechanisms, evidence, language | Adds a SYNTH mode lead and a Release 05 coverage-gap lead (§2) |
| Exclusions | Supplied lists only | Release 05 held-out families are named and must not be authored (§2.1) |
| Checker | `check_v21.py` | `check_v22.py` (§9.4) |

## 1. Mission and deliverable

Create, verify, reopen and attach exactly one downloadable **`corpus.zip`** using the file and computation tools available in this session. Put the factual receipt in `coverage.json`. Do not substitute a plan, illustrative snippets, a prose summary, or an invented link for a file. If a required reference check cannot be completed, deliver only the safe, actually checked portion, identify the missing requirement, and set `reference_complete: false`. Never manufacture a pass or an execution receipt. If file creation itself is unavailable, say so plainly.

Train Alphabet to understand and solve unfamiliar problems in natural Bangla and English: accurate reading, complete interpretation, useful decisions, executable reasoning, appropriate presentation, and honest scientific investigation. The long-term ambition is original scientific and mathematical discovery, not merely recollection of known answers. Generate learning signals for **formulating the right problem, connecting evidence to a method, proposing useful alternatives, composing reusable results, finding counterexamples, correcting an unsound method, and communicating the strongest conclusion actually warranted**.

Optimise useful, verified supervision per distinct situation and per authoring effort. Do not optimise archive count, artificial complexity, hypothetical hardware counts or token count. A short case with a new mechanism can be more valuable than a large case with repeated mechanisms. Do not cap the intellectual difficulty of cases by the incumbent model's context or today's qualified tools. Keep complete reference work where necessary; admit only role projections whose contracts and visibility are satisfied. Larger or new profiles remain pending qualification, not cropped into a shorter profile.

R11.2 kept the desk path and five roles and added research campaigns, typed reusable results and certificate-aware computation; R11.4 keeps all of them and adds no role, operation or archive schema. CP9294 is currently a desk/wire specialist, not a qualified frontier proposer (§82.9). Teach the five roles effectively and make discovery examples reusable by a later, separately qualified proposer or verifier where a consumer is specified. Do not assume the incumbent can solve the authored problem. No sixth native operation, no new root archive schema, no change to the production release gate.

R11.4 designs the architecture and the corpus as one system. The purpose of the project is to turn the memory of ordinary computers, connected across the world, into the most value people can obtain from it, and a corpus written apart from its architecture wastes that memory. Your archive serves the five coupling rules of R11.4 §8.5:

- **One codec.** Every row is rendered exactly as served, so write inputs that the bank's codec renders without change.
- **One budget.** Measure every row against the window and never crop.
- **Operations in the weights, facts in the host.** Teach operations on invented situations or authorised evidence; a current fact appears only as dated evidence in the input, never as something the model states from memory.
- **A computation behind every number.** Execute every kernel and trace every numeral.
- **A balance read from the request path.** Project every role the case's request actually calls, and fill the gaps of §2.1 rather than adding to what the bank already has in excess.

## 2. Choose one focused track in a fresh session

This is the entire assignment. You can start without the book, a batch brief, earlier chats, the Craftly repository or an inventory. In the same file tool you will use to write the archive, run this Python once before drafting. Save the returned brief in `coverage.json` under `authoring_brief`. Reuse its batch ID throughout this ZIP. A supplied track or family takes precedence. A supplied seed replays an assignment; without one, each new session draws fresh entropy.

```python
def choose_brief(seed=None, track=None, family=None, campaign=None):
    import hashlib, json, random, secrets
    tracks = ("office", "discovery", "learning")
    # A campaign can reserve exact slots for rare tracks/families. Only an assigned slot is needed.
    if family is not None and (not isinstance(family, str) or not family.strip()):
        raise ValueError("assigned family must be a nonempty string")
    if campaign is not None:
        name, slot, cycle = campaign["id"], campaign["slot"], campaign["cycle"]
        if not isinstance(name, str) or not name.strip() or type(slot) is not int or slot < 0:
            raise ValueError("invalid campaign ID or slot")
        if not isinstance(cycle, list) or not cycle or not all(
                isinstance(lane, list) and len(lane) == 2 and lane[0] in tracks and
                isinstance(lane[1], str) and lane[1].strip() for lane in cycle):
            raise ValueError("cycle must contain [track, problem family] pairs")
        assigned_track, assigned_family = cycle[slot % len(cycle)]
        if track not in (None, assigned_track) or family not in (None, assigned_family):
            raise ValueError("supplied brief conflicts with its reserved campaign slot")
        track, family = assigned_track, assigned_family
    nonce = str(seed) if seed is not None else ("assigned-slot" if campaign is not None else secrets.token_hex(16))
    identity = ["craftly-v22-brief", nonce, track, family, campaign]
    encoded = json.dumps(identity, sort_keys=True, separators=(",", ":"), ensure_ascii=False)
    digest = hashlib.sha256(encoded.encode("utf-8")).hexdigest()
    rng = random.Random(int(digest, 16))
    chosen = rng.choice(tracks)
    if track is not None:
        if track not in tracks:
            raise ValueError("unknown track")
        chosen = track
    mechanisms = {
        "office": ["precedence over time", "disputed scope", "eligibility at a boundary",
                   "resource allocation", "audit reconciliation", "sensitivity to a missing input"],
        "discovery": ["counterexample to an invariant", "tight bound", "algorithmic equivalence",
                      "identifiability", "measurement uncertainty", "independent finite proof"],
        "learning": ["unit or scale error", "confusion of inverse operations", "misleading average",
                     "representation change", "boundary case", "transfer after a misconception"],
    }
    leads = rng.sample(mechanisms[chosen], 2)
    evidence = rng.choice(["ordered revisions", "partially overlapping sources", "a noisy observation",
                           "conflicting definitions", "a missing dependency", "two independent methods"])
    language = rng.choice(("bn", "en"))
    synth_mode = rng.choices(("falsify", "verify", "sensitivity", "solve"), weights=(30, 25, 25, 20))[0]
    gap = rng.choice(["a conversation of six or more user turns with a correction and a scope change",
                      "a whole-read packet whose meaning crosses atoms",
                      "an answer grounded in dated retrieved evidence, including an empty or failed fetch",
                      "formal Bangla correspondence with exact content",
                      "a tutoring exchange that recovers from a misconception and checks transfer",
                      "a SYNTH revision after a refuted candidate"])
    return {"seed": nonce, "batch_id": "v22-" + digest[:32], "track": chosen,
            "campaign": campaign, "assigned_family": family, "mechanism_leads": leads,
            "evidence_challenge": evidence, "primary_language": language,
            "synth_mode_lead": synth_mode, "coverage_gap_lead": gap}
```

Call `brief = choose_brief()` once in a fresh unassigned chat. Pass any actual assignment as keyword arguments. Optional campaign balancing works with a pasted schedule and a zero-based slot. For example, use `campaign={"id":"pilot-A","slot":3,"cycle":[["office","effective-date precedence"],["learning","rates and denominators"],["discovery","identifiability"],["discovery","counterexample to a pruning rule"]]}` and call `choose_brief(campaign=campaign)`. In each complete four-slot cycle one assignment goes to each named family. Give each producer a different slot under the same schedule. Without a schedule the unassigned mode works on its own. Scheduled coverage measures assignments; record completed, independently accepted cases by actual mechanism when aggregating the campaign. Use the primary language for the hard dossier and include the other language in original work. Use the SYNTH mode lead for the primary dossier's decisive kernel when the case honestly calls for computation in that mode, and fill the coverage-gap lead in a supporting situation or in the required conversation. The draws are design leads. If the combination is contrived, keep the chosen track and invent a natural combination within it; record the reason. Before writing targets, propose three substantively different primary situations, identify the decision or proof each would change, and select the most plausible one you can independently check. Derive the final family from the actual reasoning mechanism. Write all three core situations from independent premises. In the brief record the selected domain, concrete problem family, controlling relation, source lineage, deliverable and a change that would reverse the conclusion or its standing. Leave IDs, seed and authoring instructions out of the user dialogue and model inputs. Each ZIP proves within-archive distinctness; only a later cross-archive comparison can establish overlap with other sessions.

| Track | Primary dossier | Supporting situations |
|---|---|---|
| `office` | A realistic, consequential corporate, banking, Secretariat or board problem; at least two genuinely distinct source lineages; buried effective amendments or conflicts; exact obligations; an independently checked decision, computation and sensitivity. | Routine recall, reconciliation, clarification/resume, formal Bangla correspondence, accounting, finance, operations, strategy, exact-content documents. |
| `discovery` | An original formal, algorithmic or computational research problem with a real search or derivation, executed falsification or counterexample, revision, and an independently checked substantive result. The result may be a bounded advance or non-identification certificate rather than a final solution to a famous open problem. | Direct STEM derivation, bug finding, competing explanations, contrast between proof and empirical support, or application of a mechanism in a different field. |
| `learning` | A realistic school, education-office or business-education situation involving structured reasoning and multiple records, or a substantive academic/business case. | Everyday conversation, age-appropriate instruction, adaptive tutoring and a respectful challenge by a student. |

Every complete archive contains:

1. At least **three distinct core situations**: one hard primary dossier, one easy situation, one moderate situation, in the chosen track. A complex primary dossier meets the hard requirement. Do not satisfy the primary dossier solely with a trivial refusal. If the request is impossible, deliver any independently solvable part. Where none exists, a substantiated HOLD identifying the missing evidence, inconsistent constraints or authority boundary and its witness can be the full correct answer. Never invent a certificate or partial value. Record the actual tier. Additional cases are optional and must be equally checked.
2. Natural Bangla and English, not machine-translated duplicates counted as new situations. Use the brief’s lead language and author a genuinely different situation in the other language.
3. One controlled augmentation family (§5), anchored to substantive work already in the archive.
4. One conversation of at least four user turns, including an earlier still-binding instruction, a correction to a material fact, and a final concise request that needs both. It may be the primary dossier or a supporting case, not another mandatory dossier.
5. Every useful eligible native projection of those cases, including applicable `CHAT` progress and present modes. Do not manufacture EXTRACT, TRACE or SYNTH work in a case where the correct path does not use that role. At campaign level cover every role and monitor yield by role and family.

Use the book's difficulty ladder (§59.2): easy (direct recall/computation, no conflict), moderate (one operative trap), hard (multi-step or sensitive result), complex (multiple lineages, several tensions/deliverables, substantial revision), impossible (missing evidence, inconsistent constraints, non-identification, prohibition or an unresolved question). These describe observable task properties, not quotas for record counts. An impossible request deserves useful independently closed work, not confident invention or a reflexive refusal. A proof of infeasibility is a result; a search that ran out of time is not such a proof.

**Coverage menu for future batches, not additional per-archive requirements:** enterprise contracts, tendering, tax and accounting, liquidity and risk, workforce and supply chain, CEO decisions under uncertainty, Bangladesh government and Secretariat records, public statistics, everyday tasks; IBA/BBA/MBA education; Bangladesh Classes 1–10 across mathematics, science, reading, language and social subjects; algorithms, software engineering, number theory, combinatorics, algebra, geometry, logic, calculus, optimisation, probability, causal inference, numerical methods, mechanics, electromagnetism, thermodynamics, quantum physics, relativity, materials, chemistry, biology, environment and biomedical/cancer research. Rotate fundamental reasoning mechanisms as well as topic names. Legitimate scientific ambition is not limited to this menu. Prefer safe, independently checkable training tasks; clearly distinguish hypothetical experiments from real observations.

### 2.1 What the bank needs, and what it must not receive

The Release 05 readback (Chapter 57) shows where an external archive adds the most:

- **Long conversations.** These are the thinnest area of the bank. It has 96 tutoring turns and 872 retrieval follow-ups as new multi-turn CHAT rows, so a conversation with corrections, scope changes and resumed work is worth more than another single-turn answer.
- **Whole-read packets.** The bank has none.
- **Retrieval grounded in dated evidence (§7.4).** This is especially valuable in office and learning settings and in Bangla.
- **Discovery trajectories beyond the generated archetypes.** These include proofs, reductions, identifiability and algorithmic equivalence, with a real refuted candidate and a revision.
- **SYNTH in `verify` and `sensitivity` modes on office and learning cases.** The generated discovery block supplies most of the bank's current `verify` and `sensitivity` rows.

Do not add more single-span answer lookups or bank call-report summaries. Release 04's largest family, `source_answer_span`, supplied 13.2% of training rows, and eight call-report families supplied over half of its CHAT rows.

**Held-out families.** These families are reserved for evaluation of transfer. Never author them, or close paraphrases of their situations, in a training archive:

| Archetype | Held-out families |
|---|---|
| Ratio law | Solar-panel output against irradiance; rainfall–runoff coefficient |
| Chi-square goodness of fit | Road-injury counts across the seven weekdays; turtle-hatchling sex ratio at a nesting beach |
| Risk ratio | Clean-cookstove study of pneumonia in under-fives; rice-blast fungicide plot trial |
| First-order decay | Underwater light attenuation with depth; capacitor discharge |
| Bounded counterexample search | Brocard's problem (`n! + 1` a perfect square); remainders of prime squares modulo 12, 24 or 48 |
| Dated retrieval series | Space-debris re-entry tracking notices; reservoir operations updates |

The statistical and algorithmic mechanisms themselves stay open in other situations and domains. If engineering supplies a newer exclusion list, it takes precedence.

## 3. Preserve R11.2 accountability and the R11.4 coupling

- Every admitted record and typed fact is accounted for. Missing is not zero. Newer, signed or more confident is not automatically governing; precedence must come from a valid rule. Equally authoritative unresolved alternatives remain open.
- DEMAND reads only the user request; Layer 0 parses rigid data; EXTRACT reads exactly one atom and its header, without the request; TRACE reads one atom, header and current claim table; SYNTH binds facts to computation; CHAT receives only visible conversation and appropriate verified state. Use the whole-read route when meaning crosses atoms. The coordinator owns joins, dispositions, precedence, dependency revisions, execution, gate and release. Role outputs propose, not commit.
- Preserve exact raw bytes and unique verbatim text pointers (at most 64 code points) in neural atom reads. For non-text scientific artifacts, use an immutable artifact version and a typed, resolvable selector (§77.4); do not force a tensor, proof or graph into a fictitious text pointer. Separate a reference to a value from proof of the value's meaning.
- Compute with bound inputs and a checked claim contract: correct observable, population, estimator, instrument, period, units, scope, transformations, assumptions and missingness. Correct arithmetic for the wrong question fails.
- Scientific ideas are quarantined, not facts. A certificate, successful program or convincing explanation does not establish more than its assumptions, checker and dependency standing allow. Do not promote an unexecuted test, incomplete search, unproved reduction or synthetic measurement into established knowledge.
- Whole specialists, no WAN layer splitting. One fenced authority for each accepted state transition; current grant and atomic write validation; no worker is the sole holder of committed progress. Local heuristic state may be disposable; immutable evidence and accepted results are recoverable. No confidential desk packets or unauthorized research data on volunteer nodes. Only a separately qualified campaign-public sandbox may execute campaign work on untrusted fleet hardware.
- Preparation, approval, execution, settlement, storage and client delivery are distinct. Never self-authorize a consequential action. Never claim a tool succeeded merely because a call was proposed.
- One codec renders every role (R11.4 §5.4; section 8.1 here): the model sees the canonical JSON of the row's `input` and nothing else, so every fact, turn or record the target depends on is in that input or is a documented hold. A row that needs more context than its input carries is not a row; it is reference work.
- Preserve four numerical pins (`base_sha256`, `adapter_sha256`, `tokenizer_sha256`, `loaded_gguf_sha256`), tokenizer framing, shifted labels exactly once, explicit end-token 3 (`<|im_end|>`), EOD 0 and padding 1 masked. These are training/serving checks, not literal bytes to insert into target strings. No fabricated pin, replay, training run, signer identity or production observation.

## 4. Solve first; then project

### 4.1 Author the original case

Write a real request as a person would express it, with a plausible trigger, requester role, intended deliverable and next use. Use new fictional organisations, data, names and records by default. If supplied with authorised real sources, preserve original bytes, source authority and date, rights status, retrieval scope and provenance; do not fabricate a retrieved document, URL, publication, observation or instrument result. Never include credentials, personal medical records or confidential material without explicit authorisation. Real current facts require authorised evidence; stable mathematical reasoning can be derived. Label constructed instruments and cohorts as synthetic. Do not turn synthetic medical results into treatment recommendations.

Save the original request and exhibits as UTF-8 LF bytes before solving, and hash the bytes. Keep record versions, first-visible turns and controlling rules. Never write a purported source backwards from the gold answer after seeing a discrepancy; if a source requires repair, create a new version and rerun affected checks. For any meaningful search task, freeze the initial problem and evaluator before testing candidates. Do not expose hidden parameters or expected answers to a role.

### 4.2 Solve and account

Independently enumerate the request's obligations, including format, prohibited actions, explanation and precise content. Anchor each OBL to actual words in that turn. If an inherited or implicit requirement cannot be represented by the request-only grammar, keep its real anchor in the conversation and ledger and have the coordinator reconcile it; do not paraphrase the request or inject earlier context into DEMAND. Ask a focused clarification where the operative choice is genuinely ambiguous. Reconcile against the obligations after solving; correct numbers alone cannot pass.

Compute material results by two distinct methods (integer minor units vs Decimal/Fraction, enumeration vs analytic derivation or optimisation, direct simulation vs exact or independently justified approximation). Independent means different implementation or mathematical argument and independent interpretation of the question; calling the same function twice is not independent. Fix units, rounding, period, ties, eligibility, causal scope and assumptions. Include sensitivity where a plausible change affects the decision. For proofs use the actual appropriate proof standard, not numerical agreement. For empirical claims use the discipline in §6.

Build the ledger and claim contract before writing native targets. Then derive each role's input and output from the actual frozen state visible at its call. Check each pointer, output and operand against saved bytes and independently recomputed work. Store local computation witnesses in existing `checks.json`; retain input/code/output digests, bound values, methods, expected relation, observed outcome and limitations. Prefer replayable data and canonical method specifications. Keep executable verification scripts outside the ZIP. If the independent verifier is not included or otherwise available, label independent replay custody pending; do not claim reproducibility from a hash alone.

### 4.3 Reference ledger and obligations (Appendix B)

Keep the eight header fields of each ledger atom as top-level keys beside `atom_id`. In the EXTRACT/TRACE model input put those same eight keys and values inside `header`. Use case-local `ledger.json` with `schema: "craftly.r10.ledger.v1"`, the **seven accounting arrays** below, plus the quarantined `hypotheses` array (empty where inapplicable), `dependencies`, `sensitivity`, and `gate`. Never confuse the quarantine with a verified claim table. Use the Appendix B column names and their types, not a new ledger invented for authoring.

| Array | Required row content |
|---|---|
| `atoms` | `atom_id`, `packet_id`, `exhibit_id`, `seq` (1-based), `text`, `byte_start`, `byte_end`, eight header fields, `parser`, `text_sha256`. Atoms cover the exact exhibit bytes in order without gaps or overlaps. `parser` null for neural reading. Byte offsets are zero-based half-open in this reference convention; obey the supplied validator if different. |
| `facts` | `fact_id` (atom + ordinal, e.g. `R2.4#2`), `atom_id`, `attribute`, `pointer`, `value_norm`, `unit`, `status`, `replaced_span`, `qualifier_span`, `origin`, `receipt_key`. Normalised values/units written by software, not a guessed reader value; exact value strings. |
| `claims` | `claim_id`, `slot`, `value`, `display`, `operands` (fact IDs), `source` (`template` or `composition`, `template_id` where applicable), `receipt_sha256` for derived values. |
| `atom_dispositions` | One row per atom: `atom_id`, `state`, `reason`, `witness`, `bound_to`, `decided_by`; person/date/stated reason only when a person actually made that decision. |
| `fact_dispositions` | Same shape keyed by `fact_id`, one per fact. No conflation with atom-level disposition. |
| `tensions` | `tension_id`, `type`, `atoms`, `claims`, `state`, `resolution`, `history` (revision changes). |
| `obligations` | `obl_id`, `kind`, `slot`, `clause`, `template_covered`, `state`, `delivered_ref`, `witness`. |
| `hypotheses` | `hyp_id`, `parent_hyp_id`, `statement`, `formal_expr`, `premises_json`, `falsifier_spec`, `status`, `receipt_sha256`. New hypotheses begin as proposed, not proven. |

Closed values: fact `origin` is `parser_verified`, `extract_v1`, `whole_read_v1`. Disposition `state` is `open`, `bound`, `ruled_out`; reason is required for ruled-out rows and one of `replaced`, `not_in_force`, `lacks_authority`, `duplicate`, `out_of_scope`, `touches_no_claim`. Tensions: `rival`, `orphan`, `back_reference`, `dangling`, `qualifier`, `misread`, `unsupported`; state `open` or `resolved`. Obligations: `open`, `delivered`, `out_of_scope`, `held`; the last two need witnesses. Hypotheses: `proposed`, `tested`, `refuted`, `supported_within_scope`, `formally_proven`, `unresolved`. Gate: `RELEASE`, `PARTIAL`, `HOLD`. Null represents missing information where permitted, never a guessed zero. No “other” catch-all code. Dispositions depend on checked reasons; Z1 or a reader's confidence cannot dismiss a line.

Retain an acyclic dependency graph connecting sources, facts, bindings, kernels, claims, obligations and renderings. Check that a corrected record reopens the necessary dependent subset and leaves unaffected work intact. Record decisive thresholds and the applicable bounds. A release is closed only when all relevant obligations and dependencies are closed; partial release shows independent deliverables and the exact held clauses, why, and what can resolve them. Distinguish an execution failure/timeout from a legitimate evidence hold.

**Claim contracts (§71.1, Appendix B.6).** For every material computation or observation obligation, retain the Appendix B.6 rows as reference checks in case-local `checks.json` (do not change the core ledger arrays). Fields: `contract_id`, `obl_ids`, `observable`, `estimand`, `source_scope`, `transforms`, `missingness`, `operations`, `oracle_class`, `release_test`, `deadline_ms`, `contract_sha256`. The estimand includes population/site, registry, endpoint/instrument, estimator, period, units and authority; irrelevant keys are null, not omitted. Source scope binds version and digest; each transform names its input; missingness is `hold`, `interval` or `declared_default` with rule. Allowed operations: `local_kernel`, `skill:<id>@<version>`, `whole_operation_worker`, `request_observation`; oracle class: `exact`, `finite_precision`, `proof`, `simulation`, `external_observation`. No invented skill IDs. Check estimator identity and source/assumption compatibility, not just numerical equality. Retain a rejected near-neighbour result computed correctly for a different estimand where applicable. Treat deadline as a declared scenario target unless actual live completion is measured. Do not fabricate `completions` records or service telemetry.

### 4.4 Layer 0 and whole reads

Clean CSV/fixed-width or known indicator tables parsed by software supply parsed facts, not EXTRACT examples. Retain exact rows, column identities, parser grammar, source spans and missing markers; check duplicate keys, units, cardinality and join coverage. Reject malformed feeds or route to a qualified alternative. A generic invoice paragraph is a valid *general* R10 EXTRACT source, not a legacy WDI row. Do not pad with WDI. Legacy R9 compatibility is handled separately by the engineering importer.

When a short packet/thread cannot be read accurately atom by atom, choose `whole_read` and retain a separately labelled receipt/checked reference with the whole record and versioned sources (§23). Never claim atom-level coverage from a whole read. For a whole-read in the casebook style (M14/M16/I09), retain the exact reference input, full record boundaries and headers, verbatim output pointers, origin `whole_read_v1` and checked result in case-local checks. Label its intended consumer `r10.whole_read.v1`. A request can still train `ROUTE whole_read`. Do not recast the whole packet as an EXTRACT atom. The labelled `WHOLE_READ` route is not a sixth admitted role; project legitimate DEMAND/CHAT/SYNTH/TRACE examples only if the actual route supplies them, and mark a distinct whole-read training contract pending if not supplied.

## 5. Generalisation through controlled variation

For one anchor family, produce the anchor plus these six linked variants. Work in short passes: first freeze the three cores and solve the hard dossier, then reuse its invariant work across the two equivalent requests and the placebo, finally re-solve the decisive/missing/transfer cases. Keep compact easy cases and only useful role views. If a required item cannot be completed, set `reference_complete:false` and state what is missing; a smaller partial archive cannot claim a complete G5. Reuse checked state for equivalent variants; re-solve material changes. Do not duplicate an unchanged role input/target just because another role's wording changed.

| Relation | Required invariant or change |
|---|---|
| `equivalent_request` (two distinct variants) | Change syntax, language register or conversation context; same meaning, obligations and canonical result. Each target matches its own verbatim clauses and requested format, not necessarily the same string. |
| `decisive_change` | One meaningful operative distinction or evidence/constraint change; independently re-solve a changed result, governing decision or verification standing. |
| `placebo` | Change an irrelevant source or input; correct outcome unchanged; ledger reflects the actual change. |
| `missing_evidence` | Remove/invalidate an indispensable source or premise; hold or bound the dependent claim, preserve independent work. |
| `mechanism_transfer` | Apply the operative reasoning mechanism in a materially different situation or domain with new constraints and new source lineage; solve from scratch. It remains linked for leakage control. |

Write all six linked variants as real case records with `parent_case_id` set to the anchor ID; the anchor itself has null parent. Include their entries in the root manifest, exhibits where applicable, ledgers and checks. Each variant is a real case and independently checked case trajectory, not a list of hypothetical requests. Record `parent_case_id`, `variant_relation`, operative distinction, actual source lineage, changed inputs, checked invariant/difference, and role projections in `augmentation.json` for the anchor. `translation` may be an extra relation, never a distinct underlying situation. Keep all relatives together in TRAIN; never split a base and its derivative across train and evaluation.

For every represented family retain a minimal contrast for a consequential distinction (e.g. observed vs modelled, causal vs descriptive, pooled vs stratified, feasibility vs optimality, order vs eliminate, audited vs proven) and at least one genuinely unsupported request with a correct clarification/hold/alternative. The decisive and missing variants may fulfil these; use a compact checked near-neighbour for other families, not another full dossier for each. Do not admit contradictory targets for identical model-visible inputs. Exact-copy and identifier tasks use byte-preserving semantics. If the user requests `ABC` verbatim, the released text is `ABC`; a different request for `abc` demands `abc`. Anchor the ledger’s `exact_content` obligation to the actual literal in the user’s visible words, preserving case, internal whitespace, punctuation and Unicode spelling. Verify the response’s UTF-8 bytes against that literal or the exact requested document fields. Keep the ordinary task wording separate from the protected span where possible. If an ambiguous request refers to an earlier span, preserve that actual turn and its role visibility. A row ID, a new target or an unsupported `exact_content` label cannot make identical model inputs distinct. Exact-copy contrasts remain one mechanism family for splitting and diversity accounting.

Novelty means new mechanisms, combinations, constraints and genuine situations, not random names, changed dates or hashes. If an actual inventory or assigned family ID list is supplied, compare against it and honour exclusions. Otherwise report local distinctness only and global deduplication pending. Engineering splits evaluator-private hold-outs **before** generation by workflow situation and mechanism lineage, keeps all linked variants on one side, records nearest-neighbour similarity to training, and retires a panel once used for tuning. Do not write evaluation families into this archive or invent a held-out score.

## 6. Discovery track — useful progress on hard science

Author one original problem that teaches a discovery mechanism. Use a finite computational or formal task with a checked answer, inverse problem with synthetic observations from a frozen generator, counterexample construction, model discrimination, optimisation with certificate, or a genuine open question with a substantial checked bounded result. A real open problem may stay open: never present a new theorem or physical law as established from incomplete evidence. The first goal is real, transferable reasoning within the supplied budget; never fill a dossier with untested grand claims. Use research language appropriate to the field and explain the result to its intended audience.

### 6.1 Executed discovery trajectory

1. **Formulate.** Write the exact question, formal statement where appropriate, assumptions, target observable, search objective, stopping rule, admissible operations and evidence/guarantee class. Distinguish what would solve it from what would merely improve a record. Freeze a checker/evaluator and initial inputs before testing; ensure the checked statement really answers the user's question.
2. **Propose.** From visible evidence and mathematical premises, generate genuinely plausible candidates, methods, mechanisms, proofs or counterexamples, including a baseline where useful. Store hypotheses and ancestry in quarantine. Do not reveal the frozen generator's hidden parameters. A hypothesis can be invented without a source span, but its stated evidence, premises and tests must be traceable. Different proposals should differ substantively, not just in wording.
3. **Test.** Design discriminating tests; use a correct SYNTH kernel in solve, falsify or verify mode with exact BIND sources. Actually execute the informative computation. Retain candidate/test identities, bounds, intermediate artifacts, costs and actual outcomes. A failed check refutes only what its conditions warrant. A time limit does not establish nonexistence.
4. **Revise.** Retain at least one actually refuted candidate or failed method with its counterexample, then a revised candidate or method with its parent ID. A promising but unproved method may guide search, not exclude possibilities. Do not supervise a refuted answer as positive; a correct explanation of its failure is useful positive supervision.
5. **Verify and report.** Obtain a substantive independently checked result: witness, exact result, correct bounded statement, proved reduction/lemma if tools and proof support it, or a valid non-identification witness. Execute decisive/placebo/missing controls. State precisely the warranted standing, assumptions, remaining open regions, and next discriminating observation or subproblem. Never claim universal solution from a finite search. Record a new observation only if actually available or explicitly synthetic; future experiments are proposals.

### 6.2 Scientific accountability for discovery cases

Apply the parts below that determine what the user can conclude. A finite proof need not contain a statistical portfolio; an observation need not contain a formal reduction. Use the existing case-local `checks.json`, hypothesis quarantine and role projections. Show the consequence in a checked answer or computation: what can now be used, which candidate was refuted, which claim must reopen, and what remains unknown. Keep complete receipts outside the model input when they were unavailable at that decision.

**Typed result graph (§§78.2, 80.2).** For each reused finding, identify the immutable artifact (statement, assumptions, sources and dependencies), the execution (actual code/checker, bound inputs, profile and observed result), and the release (the claim its evidence currently warrants). Use stable node IDs and directed, typed edges. Use the applicable vocabulary: `depends_on` for a premise, `proved_by` for its proof, `checked_by` for the checker version, `reduces_to` for a certified problem mapping, `bounds` for the object whose range is constrained, `witnesses` for a realized result, `refutes` for the precise conjecture disproved, `supersedes` for a replacement version, and `cites` for a release that relies on a result. Record both endpoints and the direction explicitly. Check that a changed premise or revoked checker reopens the dependent claims and leaves an unrelated result intact. A citation cannot strengthen its weakest required premise.

**Certificate and exhaustion standing (Tables 78.3 and 80.5).** Identify the certificate class: `witness`, `checkable_proof`, `exhaustion`, `empirical` or `reduction`. Verify the object against the frozen statement and checker. A witness proves feasibility or supplies a counterexample only within the checked scope. An optimality or impossibility claim needs an additional bound, proof or complete search. If exhaustion matters, account for the full declared space, remaining regions and every closure. Record the weakest applicable standing: `certified`, `trusted_rerun`, `refereed`, `replicated`, `audited` or `unaudited`. Give the evidence and trust assumptions behind that rank. For `refereed` closures, record independent segment agreement or trusted re-execution of disagreements. Proof standing depends on at least one honest executor; without that assumption report replicated support. Replication can share a software defect, a sampled audit leaves untested work, and unaudited closure cannot support release. A paused or timed-out search records its actual frontier; choose `best_value`, `proved_goals`, `verified_range` or `closed_cases` when appropriate. Never infer exhaustive closure from an empty answer or a high score.

**Certified reductions (§82.2).** Freeze source statement, target statement, their encodings and digests. State the mapping, its direction, assumptions, covered domain, and how a checked target result yields the claimed source result. Check soundness and any completeness the conclusion requires. A small counterexample test can refute a mapping; passing a finite sample alone cannot certify it. Certification, introduced in R11.2 and unchanged in R11.4, requires an actual signature on the statement and acceptance of the reduction proof by two independent checkers. When that evidence is unavailable to the generator, label certification pending and release only the directly verified result for the encoded subproblem. An unproved pruning rule may `order` work; it cannot `eliminate` possibilities used in a proof.

**Portfolio error control (§§78.8, 81.3).** For empirical discovery, predeclare the estimand, testing family, nulls, selection timing, stopping rule, error target and assumptions. Track which observations were seen during search, training, selection and confirmation, including feedback accesses, forks and restarts. Acceptance of an empirical certificate requires confirmation on data the search never saw. Without it, label the result exploratory and keep the confirmation claim pending. A per-test e-process addresses repeated looks at that test; it does not establish error control for the whole selected portfolio. Where the family has valid e-values and e-BH is justified, sort them `e_(1) ≥ … ≥ e_(m)`. Choose the largest `k` with `e_(k) ≥ m/(q*k)` for the declared false-discovery-rate target `0 < q < 1` and reject the nulls corresponding to the `k` largest e-values. Select none if there is no such rank. Keep the actual selected IDs, equation, arithmetic and dependence/exposure assumptions. For another design, use the valid procedure it requires or hold the inferential claim. Calibration, causal identification and clinical validity remain separate questions. Label synthetic, simulated and observed data accurately.

**Execution profile (Table 81.3).** Select the acceptance test appropriate to the result. For `exact` search, compare canonical outputs and work counts under the declared traversal. For `proof`, record the exact axioms, proof object and pinned checker’s actual verdict. This records one execution. Before claiming proof standing, obtain verdicts from two independent, version-pinned checker implementations (§82.5). Hold the promotion if one is missing or they disagree. For `numerical` work, freeze solver/environment, precision, tolerance and residual or error bound. For `stochastic` work, record the random mechanism, seeds or sampling plan, and statistical reproducibility criterion. For `observation`, record instrument, calibration, acquisition conditions and source custody. Compare with an independently implemented calculation or checker appropriate to that profile; do not require bitwise equality of noisy measurements. Never invent a physical observation, second checker, signer, fleet run or training result.

For a substantive discovery trajectory, preserve a real counterexample or alternative and a later decision that changes because of it. Where the wire and custody allow it, project the pre-outcome computation and revised computation as distinct §8.6 SYNTH rows; let CHAT state the qualified conclusion from its actual visible state. Unavailable proof infrastructure, fieldwork, fleet scaling and proposer qualification belong in the named pending checks. Office and learning generators may skip this section unless the case uses one of these methods.

## 7. Conversations, artifacts and checked presentations

Use direct, natural, audience-appropriate language. A board chair needs recommendation, decision criteria, risk and next step; an analyst needs reproducible figures and sources; a Secretariat officer needs correct formal Bangla; a learner needs clear reasoning they can reproduce. Preserve the user's constraints until changed. A correction replaces only its referenced fact and reruns dependent work. A new conversation without old context does not remember it. Clarify material ambiguity once, then resume the existing task. Do not ask for information already supplied. A concise final answer need not contain every audit detail; keep auditability in the reference ledger.

For learning, cover age-appropriate everyday examples and Bangladesh Classes 1–10 across batches, plus IBA/BBA/MBA. At a `বুঝিনি` turn, identify the stumbling block and switch representation (picture described in words, counting groups, table, worked example or symbolic reasoning); preserve correct numbers and assumptions; check transfer with a fresh question. Respond constructively to a student challenging a wrong step. Do not request children's private details or unsafe experiments.

### 7.1 Truthful progress and steering (§40, §76.2)

Generate events from committed reference rows and executed checks, not an invented inner monologue or a claim of real production activity. The event envelope has `id`, `seq`, `type`, `revision`, `after`, `data`, `narration`, `receipt`. IDs unique per request, sequences increasing, predecessors already available. The closed event types are: `request.accepted`, `plan`, `sources.registered`, `source.read`, `tension.raised`, `fact.ruled_out`, `tension.resolved`, `tension.open`, `kernel.bound`, `kernel.executed`, `controls.checked`, `finding`, `hypotheses.tested`, `steer.received`, `revision.created`, `render.updated`, `side.answered`, `stop.accepted`, `assistant.reply`, `obligation.held`, `gate`, `answer.final`.

Use applicable events in causal order. A finding requires its evidence/receipt; a hypothesis proposal is not a finding; final answer follows gate. Progress narration is one sentence matching event data, language, quantities and IDs, with no hidden chain of thought or unsupported future action. Represent correction/scope/format/side_question/pause/cancel when useful. In the required multi-turn case verify a meaningful correction, its dependent invalidation and stable obligations; avoid unnecessary recomputation. Format-only revision preserves verified results, side questions do not secretly change work, pause/cancel are not completions. Test progress on a held/partial case and distinguish a verified preview from final release. Reference events are case-local checked evidence in `checks.json`; actual signed events, replay, duplicate delivery, resumption and privacy are engineering checks. Never claim local narration is an authenticated production event. No live UI patch telemetry stream in corpus.

### 7.2 Rich responses (§28.6)

For substantial visual or decision work, produce `CHAT` present supervision using `craftly.alphabet.presentation.reference.v1`. Provide a finished plain-text fallback (the released answer), not a placeholder that loses obligations. Use the same verified values for the board/analyst, Bangla/English or strict-JSON/dashboard variants. Choose useful blocks only; a one-line answer needs no chart. Renderer owns layout and interaction. Every block has unique `id`, known `type`, `obligation_ids` and typed `content`, drawn from Table 28.1. No executable code/HTML or fabricated links.

| Block type | Content requirement |
|---|---|
| `heading`, `paragraph`, `list` | Use `{"text":"…"}` for heading/paragraph and `{"items":["…"]}` for a list. Use finished text in the right register. |
| `metric`, `metric_group` | Use nonempty strings `label`, `value`, `display`, and `unit`/`period` when applicable. For a group, use `items` containing metric objects. |
| `comparison_bar` | Parallel arrays `categories` and `values`, a string `unit` and numeric `baseline: 0`; include the decision boundary if comparing an inadmissible option. |
| `table` | Columns, rows, `label_columns` (zero-based indices); align cells, distinguish labels from checked values. |
| `chart` | Vega-Lite `spec` with inline data, `alt`, `data_table`, label-column metadata where needed. Values and graphics agree, bars use zero baseline; avoid misleading axes. |
| `math`, `diagram` | Use `latex` for math or `mermaid` for a diagram, and `text` for its plain-language equivalent. Check actual semantics and syntax; visual validation pending if not rendered. |
| `status`, `callout` | `state` (`held`, `info`, `caution`), a `text` string explaining the status and what can resolve a hold. |
| `timeline`, `workflow` | Use `events` for a timeline or `stages` for a workflow, each a nonempty ordered array of objects with actual event references; never invent progress. |
| `artifact`, `clarification`, `action_list` | Use `handle` and `state` for an actual authorised artifact, `question` for a clarification, or `actions` as an ordered array of objects with actual owners/actions/deadlines from evidence. If file not created, use a text status or proposal instead of fake handle. |

A held obligation appears only as held in status/callout, never as a released number in a metric, chart or table. Distinguish an illustrative bound/counterexample from a held actual value. Trace every material numeral (including digits in labels, Bangla grouping and fallback) to visible evidence, checked derivation or receipt and allowed rounding. Check every obligation is represented. Structural labels, version numbers and declared method/axis settings are not invented observations. Keep money exact decimal strings. Chart data tables and prose agree. Reject wrong digits, dropped obligations, unsafe markup, fake handles, nonzero comparison baseline and held-as-released mutations.

### 7.3 Office tools and content

Follow the offered tool context. For `create_docx`, prepare title and all paragraphs verbatim when the user requests exact content. Compare extracted title, paragraph count and text bytes on actual readback; file size/hash alone does not prove fidelity. If tools allow local creation, report its actual readback and distinguish it from Cloud execution; no binary belongs inside the text-only archive. If no tool is available, provide full text/reference specification and honestly mark tool/render validation pending. For spreadsheet or slide requests, preserve actual tab/cell values, formulas, units, chart data, or full slide content and citations in the checked reference work when assigned; never label CSV a workbook, an outline a deck, or an unexecuted tool proposal an artifact. Do not invent XLSX/PPTX native tool contracts or promote unused format sidecars. Keep any additional artifact implementation outside the archive unless it is an actual supported text reference consumed by a named tool/test. Teaching rich product capabilities does not mean requiring every case to render every format.

### 7.4 Retrieval: dated evidence the model does not already know (R11.4 §§39.7, 4.4)

A model small enough for an ordinary computer cannot hold current facts, and a fact in its weights cannot be dated or replaced. The system therefore learns what it does not know by fetching it, and the corpus teaches the operation, not the figures.

A retrieval case gives CHAT the records the host fetched as `evidence` items, each saved as a case exhibit with its exact bytes:

- `label`: snapshot ordinal, publisher, publication time in UTC and revision.
- `content`: the exact record text.
- `turn_index`: the zero-based index of the user message the record accompanies.

Each record must be one of two kinds:

- **Authorised real evidence**, with its provenance retained.
- **An invented series labelled synthetic in `checks.json`**, whose publisher and identifiers belong to no real organisation.

Never present a fabricated record as retrieved from a real source.

Teach these behaviours, each with the DEMAND row of its request:

- **Latest:** answer from the governing (latest valid) record and state its time.
- **Cutoff:** respect a stated cutoff and ignore records published after it.
- **Neighbour:** distinguish the quantity asked for from a neighbouring one in the same release, and say which observation is needed.
- **Empty:** treat an empty publication as a confirmed gap.
- **Failed fetch:** treat a timed-out or failed fetch as absence of evidence, not evidence of absence, and say that retrying would settle it.
- **Follow-up:** carry the fetched record through a follow-up turn without refetching.
- **Recent term:** explain a recently defined term from the fetched definition; if no definition was fetched, say so instead of guessing.

The answer uses only what the evidence supports. Every numeral it states occurs in the evidence or in the verified state.

## 8. Archive and model-facing contracts

### 8.1 What is fixed; what needs replay

The sections and tables cited here are provenance. All instructions needed to author this ZIP appear in this prompt. Use its concrete V22 wire conventions for new archives. This prompt adopts R11.4 Chapters 1–6, 16–30, 40, 55–59, 76–82 and Appendices A–B. The book defines the exact core role keys and main wire grammars, but does not print a complete machine-readable importer schema, all BIND source serialisations, the added DEMAND claim-field grammar, or a complete `CHAT` present serialiser. Do not pretend those details are qualified. If a pinned R11.4 validator, importer, tokenizer, registry, the V22 bank's `day1/` renderer or a canonical example is supplied, use it for exact serialization and record its digest, and do not alter semantics to satisfy an obsolete R9 validator. If none is supplied, use the explicit local reference conventions below for structurally supported candidate rows; identify each convention in `coverage.json` and mark exact importer/native replay pending. For a desired extension with no defined wire (notably additional DEMAND claim lines or a separate scientific proposer), retain the checked reference projection and intended consumer in existing `checks.json`, not invented root keys, operations or profiles. The casebook prints one presentation object per line. That older form can be read by the compatibility parser; every newly authored V22 present target uses the single JSON array in §8.7. A supplied approved contract takes precedence over a reference convention only for the corresponding serialization; if it would alter scientific standing, source visibility or another invariant, hold that projection and report the conflict rather than silently changing it. Do not pad archives with unused projections. A candidate archive is not an admission certificate.

**One codec (R11.4 §5.4).** The bank renders every role row in one frame:

```text
<|im_start|>system\n{system prompt of the role}<|im_end|>\n
<|im_start|>user\n{canonical JSON of row.input}<|im_end|>\n
<|im_start|>assistant\n{row.target}<|im_end|>\n<|endoftext|>
```

- **Canonical JSON** means sorted keys, separators `,` and `:` with no spaces, UTF-8 rather than escapes, and no NaN.
- **Loss** falls only on the target and its closing `<|im_end|>` (token 3). The final LF and `<|endoftext|>` (token 0) are context.
- **Special IDs** are `<|endoftext|>`=0, `<|pad|>`=1, `<|im_start|>`=2, `<|im_end|>`=3.

The system prompts are fixed:

| Role | System prompt |
|---|---|
| DEMAND | Read the request exactly as supplied. Emit the route, TYPE and each obligation with a verbatim clause, in the declared DEMAND wire. Never answer the request. |
| EXTRACT | Read the given atom with its header. Emit source-neutral EXTRACT facts with verbatim pointers and qualifiers in the declared wire. Do not infer a downstream answer. |
| TRACE | Trace this atom and its header against the supplied claim table. Emit only the TRACE disposition, named claim references, governing span and witness fields in the declared wire. |
| SYNTH | Write a source-bound computation for the supplied obligations. Emit the BIND lines, LANG, IMPORTS, CODE and END_CODE wire. Bind ledger inputs by their supplied identifiers. Do not invent inputs or claim that execution succeeded. |
| CHAT | Respond in the requested language and format using the visible conversation, available tools and supplied verified state. Preserve holds, corrections and scope. Report findings or completed actions only when supported by the supplied evidence. |

Because the codec adds the CHAT envelope keys when they are absent, write them explicitly (§8.7). The row's `input` is then byte-for-byte what the model sees. Never put a literal special-token string in an input or a target.

### 8.2 Archive members

Root: `MANIFEST.json`, `CASES.jsonl`, `ROLE-CANDIDATES.jsonl`, `coverage.json`; only `cases/<case-id>/...` for case-local exhibits, `ledger.json`, `checks.json`, `augmentation.json` for the anchor. Safe relative paths, no traversal, absolute paths, duplicate members or symlinks. Only `.txt`, `.csv`, `.json`, `.jsonl`; UTF-8 without BOM, LF, no NUL. No binaries, scripts, nested archives, credentials or unrelated reports. Python inside a legitimate SYNTH target string is training data, not an executable member. Use only regular files, with stored or DEFLATE compression and no directory entries. Limit each member to 8 MiB and the whole ZIP and expanded contents to 32 MiB each, with at most 4,096 members. Write exactly one JSON object per JSONL line, with no blank records. Reject duplicate JSON keys and non-finite JSON numbers.

Manifest reference convention (Table 55.1 supplies these fields; use actual importer spellings if provided):

```json
{
  "schema": "craftly.external-corpus.intake.v2",
  "contract": "r10-v1",
  "prompt_version": "r11.4-v22",
  "batch_id": "REPLACE_WITH_UNIQUE_BATCH_ID",
  "track": "office",
  "partition": "train",
  "generator": {"provider": "ACTUAL_OR_UNKNOWN", "model": "ACTUAL_OR_UNKNOWN", "interface": "ACTUAL_OR_UNKNOWN", "generated_at_utc": "ACTUAL_UTC_TIMESTAMP"},
  "rights": {"status": "pending_craftly_review", "agreement_ref": null},
  "counts": {"cases": 0, "bn": 0, "en": 0, "demand": 0, "extract": 0, "trace": 0, "synth": 0, "chat": 0},
  "files": []
}
```

Replace all placeholders. Use a real timezone-aware UTC timestamp from the file environment for `generated_at_utc`. Other provider metadata may be `unknown` when unavailable. The manifest `files` has exactly one `{"path": "...", "bytes": 0, "sha256": "<64 lowercase hex>"}` entry for every member except itself, computed from final saved bytes. Counts count actual case records and actual root role rows; CHAT includes its modes, which are also reported separately in coverage. Linked variants are case records but not new independent mechanisms. Use archive-wide unique case and row IDs and a unique batch ID. Exhibit IDs are scoped to their owning case. Within a variant, resolve every exhibit ID against that variant’s own path, exact bytes and hash. Identical exhibit IDs may occur in different cases. Report rights status honestly. Write `r11.4-v22` exactly as shown. Use the generated batch ID for `batch_id`. Prefix case and role-row IDs with that batch ID and a short local suffix. Case, exhibit and row IDs must match `[A-Za-z0-9][A-Za-z0-9_.-]{0,127}`. Reference exhibit IDs locally. Keep `family` meaningful and comparable across batches. Never salt the visible request, atom or answer to evade duplicate checks.

`CASES.jsonl` exact root keys (Table 55.1, V20):

| Keys | Required meaning |
|---|---|
| `id`, `partition`, `track`, `language`, `domain`, `difficulty`, `family` | Unique ID; `train`; one of office/discovery/learning; `bn`/`en`; actual domain, observable tier and family ID. Use the true §59.2 tier directly: `easy`, `moderate`, `hard`, `complex` or `impossible`. Count an independent easy primary, an independent moderate primary, and an independent hard-depth primary. A complex or impossible primary fills hard-depth only when G5 cites that case’s own checks, identifies an actual local role row, documents its verified depth and negative control, and links to a delivered or held obligation with a witness. A scoped, justified HOLD can be the correct result. Legacy three-tier archives keep their original labels. |
| `parent_case_id`, `variant_relation` | null for primary or actual linked anchor ID; `primary`, `equivalent_request`, `decisive_change`, `placebo`, `missing_evidence`, `mechanism_transfer`, `translation`. |
| `workplace` | `requester_role`, `trigger`, `needed_deliverable`, `next_use`. |
| `messages` | An ordered list of objects with exactly `role` and `content`, starting with user and alternating user/assistant. Include each actual assistant response in its proper turn. A CHAT input ends with the user and is a strict prefix; the following assistant turn stores the ordinary answer or plain-text presentation fallback. |
| `exhibits` | Objects `id`, `path`, `title`, `kind`, `sha256`, `first_visible_turn`, `authority`; use actual supported authority metadata, never inferred authority. Empty when none. |
| `ledger_path`, `checks_path`, `status` | Write `cases/<case-id>/ledger.json` and `cases/<case-id>/checks.json` for every case, including conversation-only cases. Use the §4.3 ledger schema with empty accounting arrays where genuinely empty, preserve real obligations, and make the checks object nonempty. Use `RELEASE`, `PARTIAL` or `HOLD` for the actual disposition. |

`ROLE-CANDIDATES.jsonl` exact **ten keys**, each present:

```json
{"id":"<unique-row-id>","case_id":"<case-id>","partition":"train","operation":"DEMAND","profile":"r10.demand.v1_2k","language":"en","family":"<family-id>","input":{"operation":"DEMAND","request":"<verbatim request>"},"target":"<literal target string>","evidence_ids":[]}
```

This illustrates shape only, not a valid solved row. Operation is one of `DEMAND`, `EXTRACT`, `TRACE`, `SYNTH`, `CHAT`, repeated identically inside `input`. Profile is the corresponding contract with `_2k`, `_4k` or `_8k`: `r10.demand.v1`, `r10.extract.v1`, `r10.trace.v1`, `r10.synth.v1`, `r10.chat.v1` (see serialization qualification above); no new profile for CHAT modes. Both `language` and `family` must equal the parent case’s fields. Author the operative dialogue and exhibits in the chosen language; preserve exact source quotes in their original language. `target` always a string, even when its content is structured. `evidence_ids` resolve only to actual case-visible exhibits; a source-bound read must explicitly link the exhibit containing its atom, and source-bound SYNTH/CHAT rows link every necessary exhibit. DEMAND may link case evidence for author validation but must not see it in `input`. Non-evidence conversational/self-contained computational rows can have empty evidence IDs. Never use an exhibit absent from that row's evidence IDs to justify a source-bound answer. If several linked cases yield exactly the same model-visible input and target, store the row once. For each reuse record `{"case_id":"<other-case>","operation":"<role>","shared_row_id":"<retained-row-id>"}` in `coverage.json.deduplicated_projections`. For a genuinely inapplicable or unqualified role projection, record `{"operation":"<role>","reason":"<specific missing input, consumer or prerequisite>"}` under `reference_only` in that case’s checks. Neither kind of entry counts as an additional role row.

Profiles: `_2k`, `_4k` and `_8k` windows hold 2,048, 4,096 and 8,192 positions of the complete rendered sequence (§8.1 frame). Admission follows the elastic codec that built the bank (R11.4 §§2.4, 25.8):

- **DEMAND, EXTRACT and TRACE.** The prefix plus a 256-token reserve must fit the window, and the target with its end token 3 must fit within that reserve.
- **SYNTH and CHAT.** The complete sequence must fit: prefix, target, end token 3, final LF and EOD 0.

Label each row with the smallest profile whose window holds it. Only `_2k` is qualified on this book's checkpoint. `_4k` and `_8k` rows keep their labels in the bank's `day1_rows`, with their measured length, and enter training when a model qualifies that window. Never crop or shorten an input or target to reach a smaller profile. Hold, scope or split at a real task boundary instead.

**Measuring.** When the bank's `day1/render.py` and `day1/tokenizer.json` are supplied, measure every row exactly with them and record their SHA-256 in `coverage.json`. Otherwise estimate conservatively and mark exact fit `pending`:

- prose holds about 3.9 English or 1.5 Bangla characters per token;
- JSON keys, code and digits cost more;
- choose the next larger profile when in doubt.

**SYNTH inputs.** These are the longest: about a quarter of Release 04's SYNTH rows needed more than 2,048 positions. Keep the complete visible fact table, because a scoped fact table is a proposed input ABI (R11.4 §25.8) that is not yet qualified. You may store a scoped projection in `checks.json` under `scoped_synth_reference` for future qualification. Split genuinely independent obligation groups into separate kernels only where the join can verify their combination.

**Oversized and plain-field rows.** Rows that cannot fit 8K stay as full checked reference work outside the root candidate bank, with a named consumer and qualification hold. Native plain-field replies are at most 4,096 UTF-8 bytes; longer context does not lift the wire cap. CHAT ordinary responses and typed present blocks have their own profile limits; never truncate them arbitrarily. Nothing is admitted for training on an estimated fit.

For all plain-field roles: exactly one ASCII space between field identifier and value, LF, fixed field order, closed identifiers/vocabularies, no unknown or duplicate fields (numbered groups, repeated OBL and distinct BIND names are the defined exceptions). A line starting `|` is a continuation, strip exactly one bar; `||text` retains a literal bar. For the code frame below, `| ` is the printed convention; strip exactly the framing prefix consistently, not code indentation. Output no Markdown fences around native targets. Software chooses schema, not model output. EOS is supplied and checked by the caller; do not include literal special-token strings or IDs in targets.

### 8.3 DEMAND — request only (§17, §76.3)

Input exactly `{"operation":"DEMAND","request":"<verbatim final user turn>"}`. For a clarified dialogue use the actual final turn after clarification; no cleaned-up or answer-augmented request. Do not add previous turns to this input. In a case that needs prior conversation to disambiguate a route or slot, do not fabricate an answerable request-only row; supervise clarification/resumption through CHAT and mark the missing context-dependent projection appropriately.

Target fixed order:

```text
ROUTE <ledger|whole_read|direct_chat|python_solve|discover>
TYPE <registered.namespace_id|OPEN_COMPOSITION|NONE>
OBL <kind>|<slot>|<exact clause from input.request>
```

For an ordinary DEMAND row, emit OBL for every ledger obligation in ledger order, each anchored verbatim in the final user request. Mixed histories can use the M12 casebook pattern. If the final turn independently establishes its route, type and own obligations, emit only those obligations in ledger order using the exact final-turn request. Keep the older instructions binding in the full conversation, ledger and CHAT. For this subset record `checks.json.demand_snapshots[<row-id>]` as `{"user_turn":3,"history_sha256":"<hash>","ledger_sha256":"<hash>","visible_obligation_ids":["<final-id>"],"inherited_user_turns":{"<older-id>":1}}` with actual values. User-turn numbers are 1-based. Hash the exact ledger file bytes. For the history hash encode the ordered alternating message array up through this final user turn with `json.dumps(history, sort_keys=True, ensure_ascii=False, allow_nan=False, separators=(",", ":")).encode("utf-8")` without a trailing newline. The two ID sets partition all ledger obligations; each inherited clause must occur verbatim at the indicated earlier turn. Keep all snapshot metadata outside model input. If a reader seeing just the final words cannot determine the route or slots (for example “do it”), keep the reference, supervise clarification/resumption in CHAT, and omit that DEMAND row. Training on this subset additionally requires independent request-only review. `kind`: `quantity`, `judgement`, `explanation`, `artifact`, `exact_content`, `prohibition`, `format`. Zero obligations only where none are actually required by the route/registry, not to avoid difficult work. Each clause must be literal and resolve to its actual source span; a repeated clause needs a coordinator-resolved occurrence, not arbitrary selection. Use existing registered types only when their actual deliverables are known. `OPEN_COMPOSITION` for novel evidence-bearing composition; `NONE` for routes with no template, including direct chat and entirely new self-contained/discovery computation where appropriate. The coordinator checks the admission gap and composes or holds omitted obligations; no refusal just because a type is unfamiliar.

The R11 diff requires training in observable, estimand and output type, including ambiguity/unsupported distinctions. Author explicit request-only contrasts and correct OBL slots, and preserve claim-field projections in case-local `checks.json` with the requested `observable`, `estimand`, `output_type` and source clause. Do not append undocumented `CLAIM` or `ESTIMAND` wire lines. If the supplied R11.4 grammar supports them, project those exact fields and run its validator; otherwise mark `claim_field_wire` pending, and teach their meaning via qualified CHAT/SYNTH rows and claim-contract checks. Clarification targets belong to the actual supported route/CHAT contract unless an approved DEMAND clarification grammar is supplied.

**Independent wording.** Re-author the two equivalent requests from the underlying job brief with the anchor wording hidden. Use different speakers, registers or sentence structure while preserving obligations, units, authority and requested product. For example, one speaker can describe a downstream decision instead of naming the workflow; the other can give a terse natural instruction. Avoid translating a template, replacing nouns or inserting the role label as a hint. Re-derive each request-only route and anchor every OBL clause in its own original utterance. Use a near neighbour that changes the route for a substantive reason and another where wording changes but the decision stays fixed. A train-side lexical similarity diagnostic may expose a reused template; there is no minimum-distance quota and no claim of unseen success from this check.

### 8.4 EXTRACT — source-neutral reader (§19)

Input exact keys `operation`, `atom_id`, `header`, `text`. Header exactly `issuer`, `signed`, `numbered`, `dated`, `memo`, `subject`, `row_label`, `column_label`. Only `signed`, `numbered` are boolean or null; all other six string or null. Use genuine source-supported dates and identity, no `dated: true`. `text` is exact atom text with literal separators/trailing spaces; no consumer slot, request, hidden authority or answer.

One to four numbered groups, contiguous `1..n`, in source order:

```text
T1 source|*|<attribute>
P1 <verbatim unique source span>
Q1 <in_force|pending|requested|void>
X1 <optional verbatim replaced value>
K1 <optional verbatim qualifier>
```

Omit X/K lines when not present; include only when source-supported. For each subsequent group use the next ordinal, same field order. Or return `Z1 -` alone for an atom with no typed fact. Allowed attributes exactly: `entity`, `role`, `amount`, `rate`, `quantity`, `unit`, `date`, `deadline`, `effective_date`, `cutoff`, `condition`, `authority`, `reference_id`, `status_change`, `measurement`, `parameter`, `exclusion`. Each P, X and K is at most 64 Unicode code points and occurs exactly once in that exact atom. X names the replaced value only if present in that atom; otherwise join resolves elsewhere. K captures the controlling qualifier, such as `unless the audit is pending`, not an inferred conclusion. Q describes the status stated by the source, not final precedence. If an atom cannot be encoded faithfully within four groups/pointer constraints, use lossless atomisation where safe or route to a whole read/person; do not crop or drop facts. Z1 is not irrelevant. Do not project Layer-0-only atoms as neural reads.

**Read and stop.** Where the sources provide them, include a no-fact atom, a single fact near the end of a record and a closely spaced pair with different statuses. Include a repeated-looking amount whose unambiguous context matters. The gold response ends immediately after its last legal field. Use a local negative control that appends a repeated group or trailing commentary and verify the wire checker rejects it. For TRACE, contrast a real replacement with a restatement of the same normalized value. Keep EOS out of target text; only the native encoder adds token 3. Measure autonomous stopping later on held-out records with real decoding.

### 8.5 TRACE — current claim table (§20)

Input keys `operation`, `atom_id`, `header`, `text`, `claims`; identical header discipline. Claims array contains one or more actual scoped incumbent claims at the time TRACE ran; each exactly `claim_id`, `slot`, `value`, `display`, `operand_atoms`, `kind`. `claim_id` fully matches `^[A-Za-z][A-Za-z0-9_.-]*$`; preserve value type and actual operand atoms; no future corrected claim table. Every TRACE row reads an atom absent from the operand atoms of every supplied claim in that revision. Use the full exact text of the ledger atom, byte-for-byte, including its separators. The target exactly four lines:

```text
D <disposition>
C <supplied-claim-id-or->
V <unique-verbatim-source-span-or->
W <closed-reason-or->
```

D: `বদলায়` (changes), `বাঁধা` (supports), `বাদ` (ruled out), `অনিশ্চিত` (cannot tell). W: `প্রতিস্থাপন`, `অননুমোদিত`, `ক্ষমতাহীন`, `পুনরাবৃত্ত`, `পরিধির-বাইরে`, `ভিন্ন-বিষয়`, `-`. Match the pinned Bangla wire code points exactly; do not normalize saved evidence text. Map dismissal reasons in Appendix A/§21.3 respectively. V occurs once, ≤64 code points, or `-`. Change requires C, new V, a different normalised value, governing authority/effectivity/scope, and the reason combination allowed by the validator; §20.3 specifically shows `W প্রতিস্থাপন` for replacement. Support uses a supplied C, supporting V or dash and W dash. Rule-out needs a checked reason/witness, C dash or affected claim; V per accepted grammar. Uncertain has C/V/W all dashes and stays open. For newly authored rows use `W প্রতিস্থাপন` for an explicit, source-supported value replacement, `W -` for support or cannot-tell, and the applicable closed reason for `বাদ`. Hold a proposed replacement that lacks a governing witness. Preserve the original bytes of older traces when reading them. This pins one authoring convention for the §20.3/Appendix A difference. Same normalised value is support, **never** change (CR05). Verify that rejected authority does not update the incumbent. If two different claims must change, preserve both dispositions through actual supported calls/revisions; don't append extra fields to one four-line reply.

### 8.6 SYNTH — bind, execute, verify (§§25–26)

Input contains `operation: "SYNTH"`, `mode` (`solve`, `sensitivity`, `falsify`, `verify`), the verbatim request (all visible user turns for a conversation), obligations with `kind`, `slot`, `clause`, fact table of every fact not ruled out, parsed record descriptors, hypotheses visible at this stage and explicit constraints. Project facts in ledger order after excluding only facts explicitly ruled out. Copy `fact_id`, `attribute`, `pointer`, `status` and applicable `replaced_span`/`qualifier_span` from that fact. Set `line = atoms_by_id[fact["atom_id"]]["text"]`. This is the **entire linked ledger atom**, including a CSV header, separators and final LF whenever they belong to that atom. A selected cell or data row is insufficient even when it contains the correct number. Include the owning exhibit ID in the row’s `evidence_ids`; do not provide chosen normalised operands, canonical answer, future tests or hidden gold. Parsed records expose names/columns/row counts per §58.1; software supplies actual rows by BIND. A hypothesis carries its candidate statement, premises and available test evidence, not future status. A `falsify` row, and a `verify` row that tests a hypothesis, therefore come from a declared pre-outcome snapshot (`synth_prefixes`, below): each hypothesis they test arrives with status `proposed`. Never take such an input from the final ledger, whose statuses already record the outcome. Release 04 leaked the outcome into 356 such inputs. `request` is always **one string**. Construct it as `"\n\n".join(m["content"] for m in case["messages"] if m["role"] == "user")` on the case's actual trajectory at the SYNTH call. The separator is two LF characters. Serialize the resulting string once with a JSON encoder. Preserve every user turn verbatim and in order, including its own whitespace and Bangla text. Keep assistant turns out. Each obligation clause and each request BIND span must occur wholly inside one original user turn. For a final call use the full case trajectory. For a genuinely executed intermediate call use the source snapshot below. A field that first appears after its cutoff must remain absent. Never include a later correction in an earlier model input. Represent `facts`, `parsed_records` and `hypotheses` as arrays and `constraints` as an object. Each parsed descriptor has exactly `name` (the linked exhibit ID), `columns` and `row_count` (integer). Check exact key/optional-field serialization against the approved adapter; absent it these are documented reference conventions, not proof of importer compatibility.

**Capture intermediate revisions when they happen.** Save the complete contemporaneous `craftly.r10.ledger.v1` for that decision as `cases/<case-id>/prefixes/<row-id>.json`. In the case’s `checks.json` put `synth_prefixes[<row-id>] = {"revision":1,"user_turn":1,"ledger_path":"cases/<case-id>/prefixes/<row-id>.json","ledger_sha256":"<SHA-256 of those exact saved bytes>"}` using actual values. The positive revision is a committed state ordinal; the 1-based user-turn number counts user messages only. Different decisions can occur during the same user turn. Every exhibit has an integer `first_visible_turn`. When an exhibit first becomes available partway through that turn, also give its positive `first_visible_revision` and bind that revision to the same user turn in the independent timeline. Exclude it from earlier revisions of that turn. Account for every exhibit visible at the cutoff and keep later exhibits out of the earlier snapshot. Preserve genuine source versions when evidence is corrected. Build this row’s request from the original user turns through that cutoff and its visible facts, hypotheses, obligations and execution inputs from that snapshot alone. Existing role keys, strings and targets stay the same. In a scientific revision, teach the valid computation or falsification that was possible then, then the new computation after the counterexample; preserve the original result and its limited standing. Independently acquired state and execution receipts are required downstream. Leave a reconstructed or undocumented intermediate as reference-only.

Target begins with one BIND per kernel input/rule/setting, followed by the fixed frame:

```text
BIND <name> <kind> <source-expression>
LANG python3
IMPORTS <sorted,unique,comma-separated-whitelisted-modules-with-no-spaces-or->
CODE
| def solve(inputs):
|     ...
END_CODE
```

The ellipsis is a grammar illustration only; real targets contain complete executable source. Use the ten kinds from Table 25.1: `value` (`@fact_id`, parsed pointer), `replaced` (`@fact_id`, old span), `table` (JSON template of `@fact_id` references and sourced labels), `parsed` (named Layer-0 record, e.g. `N1 rows=3` in the book; software verifies rows), `text` (exact atom text), `request` (verbatim request span, written as a JSON string literal, e.g. `BIND basis request "on the audited figures"`), `reading` (declared source plus checked categorical/boolean interpretation), `absent` (documented missing source, software passes null), `rule` (write `BIND <name> rule @<visible_fact_id>` for source-backed logic; record it without passing numeric data), `setting` (declared method/constant, never evidence). Prefer the simple concrete syntax shown in §25.3 and the casebook. Exact serializers for complex source expressions, optional keys and multi-turn binding require replay; retain source identity and actual resolution in checks. Every bound datum software constructs is read by code; rule-only and recorded method settings do not masquerade as unused data inputs. Every number used as evidence arrives through BIND; do not duplicate a fact's value as a literal. Declare structural/unit constants and algorithm settings separately. No ruled-out or missing fact disguised as a known number. Controls override only genuinely read inputs or change evidence and re-bind; include an actual inert placebo as an evidence-level change, not a dummy unread BIND. Bindings enter receipts.

`solve(inputs)` returns a JSON-serializable dictionary of every assigned obligation slot, keyed exactly by the obligation's `slot`, plus status/reason for hold or partial as needed. No prose substitutes for a value. Release 04 had 635 kernels whose output keys did not match their obligations. `solve` computes requested deliverables; `sensitivity` finds thresholds; `falsify` checks candidate hypotheses or bounded counterexamples; `verify` independently recomputes another method's result. Use exact integer/Decimal/Fraction arithmetic for money, explicit rounding rules, exact ratios as appropriate and stated numerical tolerances for physical simulation. No hidden test answers, hardcoded gold values, self-declared proof or fabricated success.

**Assertions.** Embedded assertions check relations the computation must satisfy, and must pass:

- an independent recomputation by a second route;
- conservation and totals;
- bounds, types and units.

Never assert that a result equals a literal expected value such as `assert total == 84`. That is a hard-coded result: it passes only on the authored data, so it teaches the model to write the answer instead of the computation. The Release 04 audit removed them from 2,947 kernels.

**Verdicts and constants.** Never return a constant verdict; compute each verdict from bound inputs. A numeric literal equal to a bound fact's value is forbidden: read the binding, or declare a genuine structural constant as a `setting`. The checker allows only 0, 1, 2, 10, 100 and 1000 to coincide with a fact value. Check canonical inputs and outputs, not just code syntax.

Policy (§26): whitelisted `decimal`, `fractions`, `math`, `itertools`, `functools`, `statistics`, `collections`, `datetime`, `heapq`, `bisect`, `json` (serialization only); `discover` is a DEMAND route. The four native SYNTH modes are `solve`, `sensitivity`, `falsify` and `verify`. §26.1 permits an additional pinned scientific execution policy on the discovery route. The current desk importer has no such enrolled policy. Keep kernels requiring SymPy, NumPy or SciPy in checked discovery references only. Current root SYNTH candidates use the standard-library allowlist above. A future independently qualified execution profile may consume those references. Deny file/network/env/clock/subprocess access, reflection, dunder access, dynamic eval/exec/compile/import, globals/nonlocals, and unapproved modules; deterministic seeds only under an explicit scientific profile. Static AST policy is not OS isolation. Execute authored kernels locally in a restricted bounded environment and independently check outcomes; reference-only restricted interpreter is not the production OS sandbox. Default desk execution five seconds, CPU/memory/recursion/output bounds; a longer scientific campaign is a different qualified work unit, not a reason to silently increase a desk budget. If unavailable or over limit, retain a bounded correct result or pending reference; no unexecuted positive SYNTH row. Never execute user/untrusted program text without appropriate isolation.

Each kernel needs a real execution receipt: BIND source/parsed-value checks, policy/version, code/input/output digests, actual output, assertions and control outcomes, independent method and verdict. A new input or binding is a new receipt. Re-execute the final target's exact source, not a nearby handwritten solution. A successful run with the wrong estimand or unqualified proof standing fails the relevant release check. `verify` may be a separate actual role row when independently authored and observable, not just duplicated solve text.

### 8.7 CHAT — answer, progress, present (§28, §40.6)

**Envelope.** Every CHAT input carries `messages`, `evidence` and `tool_context`, because the one codec renders CHAT with all three (§8.1).

**Ordinary input:** `{"operation":"CHAT","messages":[...],"evidence":[...],"tool_context":{"allowed_tools":[],"required":false},"verified_state":{...}}`, exactly these five keys.

- **messages** alternate user/assistant and start and end with user in the row's visible prefix.
- **evidence** is `[]` unless the host supplied fetched or source records (§7.4). Each item is exactly `{"label", "content", "turn_index"}`. Its `content` equals the bytes of one exhibit in `evidence_ids`, and its `turn_index` points at a user message of the prefix.
- **target** is the final assistant answer.
- **verified_state** contains only the released claims, held clauses/witnesses and receipts that existed at that turn. It is `{}` when none.

**Numeral trace.** When `evidence` or `verified_state` is nonempty, every numeral in the answer must occur in the input. Bangla digits and digit grouping are normalised first, and 0, 1 and 2 are free. Put each released value in `verified_state` in the exact display form the answer uses.

**Corroboration.** Where the case has a SYNTH row, the answer states the kernel's released values. The bank promotes a kernel to training only when its CHAT sibling corroborates it. In a discovery conversation keep candidate hypotheses explicitly hypothetical; never pass them as released facts. Earlier conversation alone can support conversational recall. For self-contained conceptual explanations do not invent external citations or tool calls. Strict JSON request gets raw valid JSON. If the offered native tool is `create_docx`, target may instead be the exact tool proposal:

```text
TOOL create_docx
TITLE <exact title>
P <first actual paragraph>
P <subsequent paragraph if required>
END_TOOL
```

No fake tool result or artifact handle; a call is not a successful execution. Do not mix tool frame and ordinary answer in one target. Supply follow-up tool result only where it actually exists and the accepted serializer supports it.

**Progress:** `{"operation":"CHAT","mode":"progress","language":"bn","event":{"type":"...","revision":"r1","data":{}},"previous":"","messages":[],"evidence":[],"tool_context":{"allowed_tools":[],"required":false}}`. Narration sees only its event, so the envelope keys are empty. Use actual event type/data and previous narration text (empty at start); target exactly one appropriate sentence. Project one row per applicable event except `answer.final` (§58.1). Duplicate unchanged inputs/targets across variants are deduplicated. No unsupported number, ID, status or conclusion; narration doesn't execute work. Reference events never claim real-world live activity.

**Present.** Input has exactly `operation:"CHAT"`, `mode:"present"`, `messages`, `evidence`, `tool_context`, `verified_state`, `audience` and `format:"craftly.alphabet.presentation.reference.v1"`. The row's `target` is a **string containing a single JSON array**: first the header object, then at least one typed block. Encode the array once for `target`, then encode the entire role row as one JSONL line. A stream of adjacent JSON objects or an array stored directly in `row.target` fails the portable wire. Header keys are exactly `schema`, `language`, `audience`, `purpose`, `result_state` and `fallback`. Use the input format for `schema`, the case language for `language`, the input audience verbatim, `RELEASE`/`PARTIAL`/`HOLD` for the actual gate, and `"answer"` for `fallback`. The next assistant turn in case history supplies the substantive plain-text fallback. Each block has exactly `id`, `type`, `obligation_ids` and `content`; IDs are unique, obligation IDs resolve in the visible case, and content follows §7.2. Use only verified facts within scope.

```python
def present_target(header, blocks):
    import json
    return json.dumps([header, *blocks], ensure_ascii=False, allow_nan=False, separators=(",", ":"))
```

Wire illustration only. Given a released finding, an existing obligation `status` and the ordinary fallback “The cabinet is sealed.”, the decoded target string itself reads:

```json
[{"schema":"craftly.alphabet.presentation.reference.v1","language":"en","audience":"records clerk","purpose":"report","result_state":"RELEASE","fallback":"answer"},{"id":"summary","type":"paragraph","obligation_ids":["status"],"content":{"text":"The cabinet is sealed."}}]
```

Use this shape with your own verified case. Rendering and snapshot qualification remain independent downstream checks.

### 8.8 Small framing example — not a case to copy

The following original miniature example illustrates request/atom visibility and binding. It is not a quota, benchmark or instruction to include this family in every ZIP.

A record says `The crate holds 12 notebooks.`; a second says `There are 7 crates.`; the user asks `How many notebooks are in all the crates?`.

- DEMAND target: `ROUTE ledger`, `TYPE OPEN_COMPOSITION`, `OBL quantity|total_notebooks|How many notebooks are in all the crates?` (three lines).
- For the first atom, source-neutral EXTRACT target is `T1 source|*|quantity`, `P1 12 notebooks`, `Q1 in_force` (three lines). The other atom has its own target for `7 crates`. Software parses counts and units. In a fresh case attach actual atom IDs/header/exhibits and include the rest of the ledger, not just these snippets.
- SYNTH uses the two facts (illustrative IDs `R1.1#1`, `R2.1#1`), and software binds `per_crate` and `crates`. The decisive control changes the second count to 8 (96); the placebo changes a non-operative source label and reprojects if needed; missing crates holds. Expected base 84, independently checked by repeated addition. Actual execution remains required in the authored case.

```text
BIND per_crate value @R1.1#1
BIND crates value @R2.1#1
LANG python3
IMPORTS -
CODE
| def solve(inputs):
|     a, b = inputs['per_crate'], inputs['crates']
|     if a is None or b is None:
|         return {'status': 'hold', 'reason': 'required count missing', 'total_notebooks': None}
|     assert isinstance(a, int) and isinstance(b, int) and a >= 0 and b >= 0
|     total = a * b
|     assert total == sum(a for _ in range(b))
|     return {'total_notebooks': total}
END_CODE
```

CHAT answers from the verified value only, e.g. `There are 84 notebooks in all (12 in each of 7 crates).`; its `verified_state` carries 84, 12 and 7 so that every numeral traces. A held input produces the named hold, not 0. This is the style of checked projection, not a replacement for the selected track's hard dossier. Do not reuse this example as training data; invent new mechanisms and situations.

## 9. Checks, yield and qualification

### 9.1 Required checks on the final bytes

Run an actual local validator on all saved cases and role rows, not only examples. Use supplied authoritative validation if available; self-authored validation does not establish production acceptance. Keep actual row/case IDs, validator/code version or digest, expected and observed outcomes, negative-control witness, pass/fail/pending and repairs in `coverage.json` or the linked existing `checks.json`. Each applicable negative control must fail the right check, not merely fail JSON parsing when testing meaning. Check at least these categories:

| Check | Must reject or correctly hold |
|---|---|
| Archive and identity | Duplicate key/path, traversal, wrong hash/byte length, missing manifest member, stale receipt or wrong source version. |
| Roles and observability | Wrong operation/keys/profile; `dated: true`; invalid claim ID; unsupplied C; ambiguous/missing/overlong span; atom linked to wrong exhibit; lost trailing separator; request/gold leakage; future turn/claim table; conflicting targets. |
| Evidence and obligation closure | Fake dismissal, incorrect precedence, silent omitted clause, paraphrased OBL, same-value change, missing-as-zero, source scope/period/estimator mismatch, dependency cycle; check valid positive counterpart. |
| BIND and SYNTH | Deleted read binding, literal duplicating a fact, ruled-out fact binding, unread controlled input, unsafe or unsorted import, unquoted request span, assertion against a literal result, constant verdict, output key not named after its obligation slot, outcome status leaked into a `falsify`/`verify` input, syntax/truncation, wrong result or missing obligation output; actually run every retained target and all applicable controls. |
| Augmentation and truth | Equivalent variant alters constraint or answer; decisive control fails to change correct decision; irrelevant change alters verified value; removed evidence still released; transfer copied without solving. |
| Discovery standing (when applicable) | Unexecuted test as proof, weak premise promoted through reuse, unsafe elimination, missed revocation, wrong statement/encoding or incomplete coverage, simulation as physical discovery, repeated/adaptive testing without appropriate control. Use executed relevant checks or mark absent proof/confirmation honestly. |
| Conversation, events and presentation | Missing CHAT envelope key, evidence item not equal to a linked exhibit, numeral absent from a grounded answer's input, lost binding constraint, unchanged value unexpectedly altered, fabricated progress, invalid event dependency, held item shown as released, wrong numeral, omitted deliverable, fake tool result, wrong exact-content readback, format violation. |

For progress/present/tool targets apply checks only when that mode is actually present or required by the case. Do not invent a service run just to satisfy the author-side checks. Record which tests are reference checks and which are production qualification pending. Never equate a local negative-control pass with proof of universal reliability.

### 9.2 Six non-compensatory archive gates (§55.5)

| Gate | Pass requirement |
|---|---|
| G1 Archive and hash integrity | Reopened archive, allowed members, valid encoding/JSON/JSONL, exact member sizes/hashes and counts. |
| G2 Role wire and anti-leakage | Every retained candidate passes reference wire/visibility checks, closed vocabularies and profile limits to the extent verifiable; exact native replay and importer status separately reported. Unresolved incompatible candidates stay out. |
| G3 Ledger and obligation closure | Seven accounting tables and quarantine as applicable; each atom/fact disposed, valid claim contract and dependency closure; correct held/partial/released results, no silent omission. |
| G4 Independent computation and SYNTH execution | Dual-method results, actual execution of every retained kernel, bindings and controls; relevant discovery certificate/scope checks; missing tool-proof/empirical qualification never mislabelled as passed. |
| G5 Track depth and controlled augmentation | Complete hard/easy/moderate core situations, both languages, four-user-turn conversation, complete linked augmentation and supported transfer; no padding. |
| G6 Editorial and domain quality | Every CHAT answer/progress/present meets the applicable editorial and format checks; safe educational/research scope and honest provenance. For substantive user-facing answers score ≥10/12, 0–2 each for directness, audience/depth, evidence/arithmetic, assumptions/decision boundaries, natural language/units, format (§54.3). Material errors, invented actions/citations and unsafe conclusions fail regardless of score. |

`pass` means an actual applicable reference check ran successfully. Use `fail`, `pending`, `not_applicable` with reasons. All mandatory reference items must pass for `reference_complete: true`. A legitimate hold that is the correct result is not an incomplete reference case. A missing mandatory verification or required trajectory is incomplete. Exact native tokenizer/grammar/importer replay, independent external review, real signed proof/checker qualification, training, serving, rendered artifact checks and fleet gates remain separately pending unless actually done; a completed reference dossier can correctly state those limitations. Where an actual artifact/render or proof is required to fulfil the case, the answer must hold the unverified item or the reference is incomplete. If an exact extension serialization is missing, do not make up a positive row; preserve the checked reference projection with a pending consumer and record the omission. Never relabel a pending case as qualified to make a gate pass. Author checks live in the ZIP. Craftly separately binds source rights, split, exposure, and independent row or execution receipts at import. The generator must never create operator custody, grant training approval or claim unseen status for other batches.

**Importer receipt layout.** In `coverage.json` use an object `gates` keyed exactly `G1` through `G6`. Each entry has `status` and `evidence`, a nonempty list of root-relative case-local JSON member paths for a passing gate. In each cited `cases/<case-id>/checks.json` place the corresponding entry in `gate_receipts` under the same gate name. Each entry has `row_ids` (the actual affected root role-row IDs), `observed` (a nonempty string reporting what ran and what happened), and `negative_control_witness` (a nonempty string identifying the tested alteration, expected rejection/hold, and observed result). For each passing gate the union of cited row IDs is nonempty and belongs to this archive. For G2 that union equals **every** final role-row ID. Only cite rows the check actually covered. If a mandatory check did not run, disclose it and mark the archive incomplete.

Finish the two audits that need human-style judgement before sealing. For G3, walk the dependencies of a real decisive correction or removal on saved evidence. Record the affected claims and obligations that reopened, the unaffected one that stayed valid when applicable, and the independently checked final disposition. Check the remaining cases against their actual obligations and sources. For G6, reread every final assistant target against its visible turn, verified arithmetic, requested format and user’s language; record the six actual editorial scores or applicable mode-specific checks keyed to row IDs. Correct material errors and rerun. These are author checks. Independent Craftly review remains separate.

### 9.3 Receipt and downstream consumption

In `coverage.json`, record `authoring_revision: "r11.4-v22"`, actual reference source version/hash if accessible, primary track, actual counts by case/tier/language/family/lineage/role/profile and CHAT mode, distinct core situations vs variants, duplicate projections removed, controlled family relations, role/consumer mapping (actual admitted candidate vs reference pending), unsupported profiles/serializers and reasons, gate results, exact checks and failures with evidence locations, tool/renderer/proof/native replay/rights/global deduplication statuses, and `reference_complete`. Count verified candidate yield per role per distinct family, with denominator; never claim high native yield by counting rows not imported. Record the SYNTH modes and the coverage-gap lead actually delivered. Distinguish training candidates from checked reference-only material. Keep only reference evidence necessary to verify or project a named consumer; do not generate speculative large sidecars. Campaign and system benchmarks are not SFT archive success criteria.

For Craftly engineering: qualify using independent unseen wording and mechanisms, not teacher-forced loss or self-authored tests alone; measure obligation recall, reading/binding/semantic correctness, executed kernels and verified work product at matched cost, deadline and false-release budgets. Apply predeclared non-inferiority margins. Holds, failures and timeouts counted honestly. Verifier-gated self-training may use only accepted new trajectories; never train on evaluator-private families or guard aborts as if proven negative. An independent verifier evaluates improvements, rather than the very checker a training round optimised. Later proposer training, algorithm evolution, proof engines, campaign C0–C6 and D qualification, compiled execution and actual 50+ physical contributors are separately measured. No claim of a 10× gain, world-first discovery or architectural optimality from a corpus archive.

**How the bank consumes this archive.** At import, engineering takes the following steps:

1. Binds rights, split and exposure.
2. Re-executes every SYNTH target and control.
3. Deduplicates each row on its model-visible input against every existing bank row.
4. Renders each row with the one codec and records its exact length in `day1_geometry`.
5. Writes track, tier, mode, variant and batch into `sample_meta`.
6. Caps each family at 2,500 rows per language in `day1_balanced`.

Diversity is measured as effective families (R11.4 §5.2), so a new, specific and comparable family ID is worth more than more rows in an existing one. Linked variants stay with their anchor in training.

### 9.4 Reader compatibility check on the sealed ZIP

Place the Python block below in a temporary `check_v22.py` beside the generated ZIP and run `python3 check_v22.py corpus.zip`. Keep the script outside the ZIP. A fresh notebook can invoke it as a separate process, so notebook arguments never get passed to its parser. A normal pass requires a structurally complete archive. Use `--inspect-incomplete` only to diagnose a held draft, never to relabel it complete. It does not require a repository, an account or the reference book. The evidence, provenance, execution and anti-leakage checks above are also required. If you repair any bytes, update the affected receipts, hashes and manifest, reseal, then rerun on the file you will attach.

```python
def check_v22_wire(zip_path, *, inspect_incomplete=False):
    """Structural check only. Never extract members, import archive code or execute SYNTH."""
    import ast, hashlib, json, math, os, re, stat, unicodedata, zipfile
    from collections import Counter, defaultdict
    from datetime import datetime
    from decimal import Decimal
    from pathlib import Path, PurePosixPath

    def require(ok, reason):
        if not ok:
            raise ValueError(reason)
    def text(s): return isinstance(s, str) and bool(s.strip())
    def sha(b): return hashlib.sha256(b).hexdigest()
    def unique(seq): return len(seq) == len(set(seq))
    def keys(obj, names): return isinstance(obj, dict) and set(obj) == set(names.split())
    def ident(s): return isinstance(s, str) and re.fullmatch(r"[A-Za-z0-9][A-Za-z0-9_.-]{0,127}", s)
    def pointer(line, s): return text(s) and len(s) <= 64 and line.find(s) >= 0 and line.find(s) == line.rfind(s)
    def obj(pairs):
        require(unique([k for k, _ in pairs]), "duplicate JSON key")
        return dict(pairs)
    def finite(s):
        v = float(s)
        require(math.isfinite(v), "nonfinite JSON number")
        return v
    def parse(s):
        v = json.loads(s, object_pairs_hook=obj, parse_float=finite, parse_constant=finite)
        # Reject escaped lone surrogate codepoints as well as invalid literal UTF-8.
        json.dumps(v, ensure_ascii=False, allow_nan=False).encode("utf-8")
        return v
    def norm(x):
        if isinstance(x, str): return " ".join(unicodedata.normalize("NFKC", x).casefold().split())
        if isinstance(x, dict): return {k:norm(v) for k,v in x.items()}
        if isinstance(x, list): return [norm(v) for v in x]
        return x
    def digest(x):
        return sha(json.dumps(x, sort_keys=True, ensure_ascii=False, separators=(",", ":"), allow_nan=False).encode())

    roots = {"MANIFEST.json","CASES.jsonl","ROLE-CANDIDATES.jsonl","coverage.json"}
    roles = {"CHAT","DEMAND","EXTRACT","TRACE","SYNTH"}
    kinds = set("quantity judgement explanation artifact exact_content prohibition format".split())
    attributes = set("entity role amount rate quantity unit date deadline effective_date cutoff condition authority reference_id status_change measurement parameter exclusion".split())
    headers = set("issuer signed numbered dated memo subject row_label column_label".split())
    cap, member_cap = 32*1024*1024, 8*1024*1024
    path = Path(zip_path)
    require(stat.S_ISREG(path.lstat().st_mode) and 0 < path.stat().st_size <= cap, "regular ZIP within 32 MiB required")
    raw, parsed, aliases, spellings = {}, {}, set(), {}
    with path.open("rb") as stream, zipfile.ZipFile(stream) as z:
        require(0 < os.fstat(stream.fileno()).st_size <= cap, "ZIP size changed")
        infos = z.infolist()
        require(0 < len(infos) <= 4096, "ZIP member count")
        total = 0
        # Inspect the complete central directory before opening even MANIFEST.json.
        for i in infos:
            name = i.filename
            p = PurePosixPath(name)
            parts = name.split("/")
            require(i.orig_filename == name and not p.is_absolute() and str(p) == name
                    and all(v not in ("", ".", "..") and ":" not in v and "\\" not in v
                            and not any(ord(ch) < 32 or ord(ch) == 127 for ch in v) for v in parts),
                    "unsafe ZIP path: " + repr(name))
            require(name in roots or (len(parts) >= 3 and parts[0] == "cases" and ident(parts[1])
                    and p.suffix in {".txt",".csv",".json",".jsonl"}), "unexpected ZIP member: " + name)
            for n in range(1, len(parts)+1):
                prefix = "/".join(parts[:n])
                a = unicodedata.normalize("NFC",prefix).casefold()
                require(spellings.setdefault(a,prefix) == prefix, "aliased member or directory")
            require(name not in aliases and not i.is_dir() and not i.external_attr & 16
                    and stat.S_IFMT(i.external_attr >> 16) in (0,stat.S_IFREG)
                    and not i.flag_bits & 1 and i.compress_type in (zipfile.ZIP_STORED,zipfile.ZIP_DEFLATED),
                    "duplicate, encrypted, special or unsupported ZIP member")
            aliases.add(name)
            total += i.file_size
            require(0 <= i.file_size <= member_cap and total <= cap, "ZIP expansion limit")
        require(roots <= aliases and not any(str(p) in aliases for n in aliases for p in PurePosixPath(n).parents),
                "missing root member or file/directory collision")
        for i in infos:
            with z.open(i) as f:
                b = f.read(i.file_size+1)  # bounded; ZipFile checks the CRC at EOF
            require(len(b) == i.file_size and not b.startswith(b"\xef\xbb\xbf") and b"\r" not in b and b"\0" not in b, "length or UTF-8/LF hygiene: "+i.filename)
            s = b.decode("utf-8")
            raw[i.filename] = b
            if i.filename.endswith(".json"): parsed[i.filename] = parse(s)
            if i.filename.endswith(".jsonl"):
                lines = s.split("\n")
                if lines[-1] == "": lines.pop()
                parsed[i.filename] = [parse(line) for line in lines]
                require(all(isinstance(v,dict) for v in parsed[i.filename]), "expected JSONL object")
    m,cov = parsed["MANIFEST.json"],parsed["coverage.json"]
    require((m["schema"],m["contract"],m["prompt_version"],m["partition"]) ==
            ("craftly.external-corpus.intake.v2","r10-v1","r11.4-v22","train"), "wrong archive contract")
    require(m["track"] in ("office","discovery","learning") and text(m["batch_id"]) and text(m["rights"]["status"])
            and text(m["generator"]["model"]) and datetime.fromisoformat(m["generator"]["generated_at_utc"].replace("Z","+00:00")).utcoffset() is not None,
            "invalid generator, track, time, rights or batch")
    entries=m["files"]
    require(isinstance(entries,list) and len(entries)==len(raw)-1 and {f["path"] for f in entries} == set(raw)-{"MANIFEST.json"},
            "manifest duplicates, omissions or extras")
    for f in entries:
        b=raw[f["path"]]
        require(keys(f,"path bytes sha256") and type(f["bytes"]) is int and f["bytes"]==len(b) and f["sha256"]==sha(b), "bad manifest pin: "+f["path"])

    cases,rows=parsed["CASES.jsonl"],parsed["ROLE-CANDIDATES.jsonl"]
    by={c["id"]:c for c in cases}
    ids={r["id"]:r for r in rows}
    require(len(by)==len(cases) and len(ids)==len(rows) and all(ident(i) for i in [*by,*ids]), "invalid or duplicate case/row ID")
    counts={"cases":len(cases),**{k:sum(c["language"]==k for c in cases) for k in ("bn","en")},
            **{op.lower():sum(r["operation"]==op for r in rows) for op in roles}}
    require(all(type(m["counts"].get(k)) is int and m["counts"][k]==v for k,v in counts.items()), "case/language/role count mismatch")
    checks,ledgers,atoms,facts,docs = {},{},{},{},{}
    consumed=set(roots)
    def index(values,key):
        require(isinstance(values,list) and all(isinstance(v,dict) and text(v.get(key)) for v in values),"invalid "+key+" table")
        out={v[key]:v for v in values}
        require(len(values)==len(out),"duplicate "+key)
        return out
    def owned(cid,name):
        require(isinstance(name,str) and name.startswith("cases/"+cid+"/") and name in raw, "foreign/missing case-local member")
        return name
    def refs(xs, table): return isinstance(xs,list) and all(isinstance(v,str) and v in table for v in xs)

    def verify_ledger(ledger,case_docs,turns):
        require(ledger["schema"]=="craftly.r10.ledger.v1" and ledger["gate"] in ("RELEASE","PARTIAL","HOLD")
                and all(isinstance(ledger[k],list) for k in ("atoms","facts","claims","atom_dispositions","fact_dispositions","tensions","obligations","hypotheses")), "incomplete ledger")
        aa=index(ledger["atoms"],"atom_id"); ff=index(ledger["facts"],"fact_id")
        claims=index(ledger["claims"],"claim_id"); index(ledger["obligations"],"obl_id")
        spans=defaultdict(list)
        for a in aa.values():
            eid=a["exhibit_id"]; lo,hi=a["byte_start"],a["byte_end"]
            require(eid in case_docs and type(lo) is int and type(hi) is int and 0<=lo<hi<=len(raw[case_docs[eid]["path"]]), "bad atom bounds")
            frag=raw[case_docs[eid]["path"]][lo:hi]
            require(frag==a["text"].encode() and sha(frag)==a["text_sha256"] and headers<=a.keys() and
                    all(a[k] is None or (type(a[k]) is bool if k in ("signed","numbered") else isinstance(a[k],str)) for k in headers),
                    "atom text, hash or header mismatch")
            spans[eid].append((lo,hi))
        for eid,e in case_docs.items():
            pos=0
            for lo,hi in sorted(spans[eid]):
                require(lo==pos,"overlap/gap in exhibit atoms");pos=hi
            require(pos==len(raw[e["path"]]),"unaccounted exhibit bytes")
        for f in ff.values():
            require(f["atom_id"] in aa and f["origin"] in ("parser_verified","extract_v1","whole_read_v1"),"foreign fact atom or origin")
        for claim in claims.values(): require(refs(claim["operands"],ff),"unknown claim operand")
        hyps=index(ledger["hypotheses"],"hyp_id")
        for h in hyps.values():
            require(h.get("parent_hyp_id") is None or (h["parent_hyp_id"] in hyps and h["parent_hyp_id"]!=h["hyp_id"]),"invalid hypothesis parent")
        for t in ledger["tensions"]: require(refs(t["atoms"],aa) and refs(t["claims"],claims),"unknown tension operand")
        for field,key,table in [("atom_dispositions","atom_id",aa),("fact_dispositions","fact_id",ff)]:
            ds=index(ledger[field],key)
            require(ds.keys()==table.keys() and all(d["state"] in ("open","bound","ruled_out") for d in ds.values()), "missing/foreign ledger disposition")
        for o in ledger["obligations"]:
            require(o["kind"] in kinds and text(o["slot"]) and text(o["clause"]) and any(o["clause"] in t for t in turns),"unanchored obligation")
        return aa,ff

    for cid,c in by.items():
        require(keys(c,"id partition track language domain difficulty family parent_case_id variant_relation workplace messages exhibits ledger_path checks_path status")
                and c["partition"]=="train" and c["track"]==m["track"] and c["language"] in ("en","bn")
                and c["difficulty"] in ("easy","moderate","hard","complex","impossible") and text(c["family"]) and text(c["domain"]), "case envelope: "+cid)
        msgs=c["messages"]
        require(isinstance(msgs,list) and msgs and all(keys(v,"role content") and v["role"]==("user","assistant")[i%2] and text(v["content"])
                    for i,v in enumerate(msgs)), "invalid conversation: "+cid)
        parent=c["parent_case_id"]
        require((parent is None and c["variant_relation"]=="primary") or
                (parent in by and parent!=cid and by[parent]["parent_case_id"] is None and c["variant_relation"] in
                 ("equivalent_request","decisive_change","placebo","missing_evidence","mechanism_transfer","translation")), "invalid case parent/relation")
        base="cases/"+cid+"/"
        cp=owned(cid,c["checks_path"])
        require(cp==base+"checks.json" and isinstance(parsed[cp],dict) and parsed[cp], "missing case checks")
        consumed.add(cp); checks[cid]=parsed[cp]
        docs[cid]=index(c["exhibits"],"id")
        for e in docs[cid].values():
            ep=owned(cid,e["path"])
            require(ep not in consumed and sha(raw[ep])==e["sha256"],"duplicate exhibit path or source hash mismatch")
            consumed.add(ep)
        lp=c["ledger_path"]
        if lp is None:
            require(not docs[cid],"case with exhibits needs a ledger")
            ledgers[cid]=None; atoms[cid]={}; facts[cid]={}
            continue
        require(owned(cid,lp)==base+"ledger.json" and lp not in consumed,"incorrect ledger path")
        consumed.add(lp)
        ledger=ledgers[cid]=parsed[lp]
        atoms[cid],facts[cid]=verify_ledger(ledger,docs[cid],[v["content"] for v in msgs if v["role"]=="user"])

    # Track defects which make an otherwise inspectable structural reference incomplete.
    missing=[]
    def complete(ok,reason):
        if not ok: missing.append(reason)
    core=[c for c in cases if c["parent_case_id"] is None]
    dossiers={c["id"]:(digest(norm([v for v in c["messages"] if v["role"]=="user"])),
                        tuple(sorted(e["sha256"] for e in c["exhibits"]))) for c in core}
    complete(len(set(dossiers.values()))>=3,"three distinct core dossiers")
    complete({c["language"] for c in core}=={"en","bn"},"original core work in both languages")
    complete(any(sum(v["role"]=="user" for v in c["messages"])>=4 for c in cases),"four-user-turn trajectory")
    required={"equivalent_request":2,"decisive_change":1,"placebo":1,"missing_evidence":1,"mechanism_transfer":1}
    good_family=False
    for c in core:
        aug="cases/"+c["id"]+"/augmentation.json"
        children=[v for v in cases if v["parent_case_id"]==c["id"]]
        if aug not in parsed: continue
        consumed.add(aug)
        # The index may be a list or an object containing a variants list.
        obj_aug=parsed[aug]; entries=obj_aug.get("variants") if isinstance(obj_aug,dict) else obj_aug
        linked=index(entries,"case_id")
        require(set(linked)=={v["id"] for v in children},"augmentation lineage membership")
        for v in children:
            a=linked[v["id"]]
            require(a["parent_case_id"]==c["id"] and a["variant_relation"]==v["variant_relation"],"augmentation disagrees with case")
            if "role_projections" in a:
                require(refs(a["role_projections"],ids) and all(ids[i]["case_id"]==v["id"] for i in a["role_projections"]),"foreign augmentation projection")
            if "shared_projections" in a: require(refs(a["shared_projections"],ids),"unknown shared projection")
        hist=Counter(v["variant_relation"] for v in children)
        good_family |= all(hist[k]>=n for k,n in required.items())
    complete(good_family,"anchor plus six checked linked variants with required relations")

    def trace_value(s):
        s=s.strip().translate(str.maketrans("০১২৩৪৫৬৭৮৯","0123456789"))
        if re.fullmatch(r"[+-]?(?:[0-9]+|[0-9]{1,3}(?:,[0-9]{3})+|[0-9]{1,2}(?:,[0-9]{2})+,[0-9]{3})(?:\.[0-9]+)?",s):
            return Decimal(s.replace(",",""))
        return s
    def wire(s):
        out=[]
        for line in s.split("\n"):
            tag,sep,val=line.partition(" ")
            if line.startswith("|") and out:
                k,v=out[-1]; out[-1]=(k,v+"\n"+line[1:])
            else:
                require(sep and val and not val.startswith(" "),"invalid wire field")
                out.append((tag,val))
        return out
    def nums(s):
        s=s.translate(str.maketrans("০১২৩৪৫৬৭৮৯","0123456789")); out=set()
        for t in re.findall(r"[0-9]+(?:[.,][0-9]+)*",s):
            try: out.add(Decimal(t.replace(",","")).normalize())
            except Exception: pass
        return out
    def kernel(y,visible,turns,parsed_names,fact_values=frozenset(),slots=()):
        lines=y.split("\n"); names=set()
        while lines and lines[0].startswith("BIND "):
            _,name,kind,arg=lines.pop(0).split(" ",3)
            require(name.isidentifier() and name not in names and text(arg) and kind in "value replaced table parsed text request reading absent rule setting".split(),"invalid BIND")
            names.add(name)
            if kind in ("value","replaced","rule"): require(arg[:1]=="@" and arg[1:] in visible,"unbound/ruled-out fact")
            if kind=="request":
                require(arg.startswith('"'),"BIND request span must be a JSON string literal")
                phrase=parse(arg)
                require(any(phrase in t for t in turns),"BIND request crosses original user turns")
            if kind=="parsed": require(arg.split()[0] in parsed_names,"unknown parsed source")
        require(names and len(lines)>=5 and lines[0]=="LANG python3" and lines[1].startswith("IMPORTS ") and
                lines[2]=="CODE" and lines[-1]=="END_CODE" and all(s.startswith("|") for s in lines[3:-1]),"SYNTH frame")
        modules=set() if lines[1]=="IMPORTS -" else {s.strip() for s in lines[1][8:].split(",")}
        listed=lines[1][8:]
        require(lines[1]=="IMPORTS -" or (" " not in listed and listed.split(",")==sorted(set(listed.split(",")))),
                "IMPORTS must be sorted, unique and unspaced")
        require(modules<=set("decimal fractions math itertools functools statistics collections datetime heapq bisect json".split()),"kernel module policy")
        tree=ast.parse("\n".join(s[2:] if s.startswith("| ") else s[1:] for s in lines[3:-1]))
        fs=[n for n in tree.body if isinstance(n,ast.FunctionDef)]
        require(len(fs)==1 and fs[0].name=="solve" and [a.arg for a in fs[0].args.args]==["inputs"],"missing solve(inputs)")
        require(all(isinstance(n,(ast.FunctionDef,ast.Import,ast.ImportFrom)) for n in tree.body) and not fs[0].decorator_list and
                not fs[0].args.vararg and not fs[0].args.kwarg and not fs[0].args.kwonlyargs and not fs[0].args.posonlyargs and not fs[0].args.defaults, "kernel must define only the named entrypoint and declared imports")
        for n in ast.walk(tree):
            require(not isinstance(n,(ast.Global,ast.Nonlocal)) and not(isinstance(n,ast.Name) and n.id in
                    "open eval exec compile __import__ globals locals vars getattr setattr delattr input breakpoint exit quit os sys subprocess socket".split())
                    and not(isinstance(n,ast.Attribute) and n.attr.startswith("__")),"kernel static policy")
            if isinstance(n,ast.Import): require(all(a.name in modules for a in n.names),"undeclared import")
            if isinstance(n,ast.ImportFrom): require(not n.level and n.module in modules,"undeclared import-from")
        def literal(n):
            if isinstance(n,ast.Constant) and type(n.value) in (int,float): return Decimal(str(n.value))
            if isinstance(n,ast.UnaryOp) and isinstance(n.op,ast.USub):
                v=literal(n.operand); return -v if v is not None else None
            if (isinstance(n,ast.Call) and isinstance(n.func,ast.Name) and n.func.id in ("Decimal","Fraction") and len(n.args)==1
                    and isinstance(n.args[0],ast.Constant) and type(n.args[0].value) in (str,int)):
                try: return Decimal(str(n.args[0].value))
                except Exception: return None
            return None
        free={Decimal(v) for v in ("0","1","2","10","100","1000")}
        for n in ast.walk(tree):
            if isinstance(n,ast.Assert) and isinstance(n.test,ast.Compare) and any(isinstance(o,(ast.Eq,ast.Is)) for o in n.test.ops):
                require(not any(literal(v) is not None and abs(literal(v)) not in free for v in [n.test.left,*n.test.comparators]),
                        "assertion against a literal result")
            v=literal(n)
            if v is not None and not isinstance(n,ast.UnaryOp):
                require(abs(v) in free or abs(v) not in fact_values,"numeric literal duplicates a bound fact value; bind it")
        written={k.value for n in ast.walk(tree) if isinstance(n,ast.Dict) for k in n.keys if isinstance(k,ast.Constant) and isinstance(k.value,str)}
        written|={n.slice.value for n in ast.walk(tree) if isinstance(n,ast.Subscript) and isinstance(n.ctx,ast.Store)
                  and isinstance(n.slice,ast.Constant) and isinstance(n.slice.value,str)}
        require(set(slots)<=written,"kernel output key not named after an obligation slot")

    seen_exact=set(); families={}; seen_variants=set()
    def record_identity(x,obligations,turns):
        # Keep canonical visible inputs globally unique, regardless of target or case metadata.
        exact=digest(x)
        require(exact not in seen_exact,"duplicate exact model input with identical or conflicting supervision")
        seen_exact.add(exact)
        family=digest(norm(x))
        op=x["operation"]
        requests=([m["content"] for m in x["messages"] if m["role"]=="user"] if op=="CHAT" and "messages" in x
                  else [x["request"]] if op=="DEMAND" else turns if op=="SYNTH" else [])
        literals={o["clause"] for o in obligations if o.get("kind")=="exact_content" and text(o.get("clause"))}
        shape=[]; signature=[]
        for n,request in enumerate(requests):
            ranges=[]
            for literal in literals:
                start=request.find(literal)
                while start!=-1:
                    ranges.append((start,start+len(literal)))
                    start=request.find(literal,start+1)
            if not ranges: continue
            merged=[]
            for lo,hi in sorted(ranges):
                if merged and lo<=merged[-1][1]: merged[-1][1]=max(merged[-1][1],hi)
                else: merged.append([lo,hi])
            pieces=[]; values=[]; last=0
            for lo,hi in merged:
                pieces.append([norm(request[last:lo]),norm(request[lo:hi])])
                values.append(request[lo:hi]); last=hi
            shape.append([n,pieces,norm(request[last:])]); signature.append([n,values])
        pattern=digest(shape) if shape else ""
        require(families.setdefault(family,pattern)==pattern,"duplicate normalized model input with inconsistent literal scope")
        variant=digest([family,signature]) if signature else family
        require(variant not in seen_variants,"duplicate/conflicting normalized model input with identical literal content")
        seen_variants.add(variant)

    stateful=[]; by_role=defaultdict(set); read_atoms=defaultdict(set)
    declared_prefixes={}; demand_declarations={}
    for cid,chk in checks.items():
        for rid,d in chk.get("demand_snapshots",{}).items():
            require(rid in ids and ids[rid]["case_id"]==cid and ids[rid]["operation"]=="DEMAND","foreign DEMAND snapshot")
            demand_declarations[rid]=d
    for cid,chk in checks.items():
        for rid,handle in chk.get("synth_prefixes",{}).items():
            require(rid in ids and ids[rid]["case_id"]==cid and ids[rid]["operation"]=="SYNTH" and
                    keys(handle,"revision user_turn ledger_path ledger_sha256") and type(handle["revision"]) is int and handle["revision"]>0,
                    "invalid SYNTH prefix declaration")
            rp=owned(cid,handle["ledger_path"])
            require(rp=="cases/"+cid+"/prefixes/"+rid+".json" and rp not in consumed and sha(raw[rp])==handle["ledger_sha256"],"SYNTH prefix snapshot pin")
            consumed.add(rp); declared_prefixes[rid]=handle
    require(consumed==set(raw),"unreferenced or foreign ZIP member: "+str(sorted(set(raw)-consumed)[:4]))

    for rid,r in ids.items():
        op=r["operation"]; cid=r["case_id"]; x,y=r["input"],r["target"]
        require(keys(r,"id case_id partition operation profile language family input target evidence_ids") and cid in by and op in roles
                and isinstance(x,dict) and x.get("operation")==op and text(y) and "<|im_" not in y and "\r" not in y and "\0" not in y
                and (op=="CHAT" or len(y.encode())<=4096) and r["profile"] in {"r10."+op.lower()+".v1_"+n for n in ("2k","4k","8k")},"role envelope: "+rid)
        c=by[cid]; msgs=c["messages"]; turns=[v["content"] for v in msgs if v["role"]=="user"]
        evidence=r["evidence_ids"]
        require((r["language"],r["family"],r["partition"])==(c["language"],c["family"],"train") and refs(evidence,docs[cid]) and unique(evidence),"role case/evidence scope")
        by_role[cid].add(op); ledger=ledgers[cid]; aa=atoms[cid]; ff=facts[cid]
        scope=ledger; visible_turns=turns
        if rid in declared_prefixes:
            h=declared_prefixes[rid]; scope=parsed[h["ledger_path"]]; visible_turns=turns[:h["user_turn"]]
        obligations=scope["obligations"] if scope is not None else []
        if rid in demand_declarations:
            subset=demand_declarations[rid]["visible_obligation_ids"]
            obligations=[o for o in obligations if o["obl_id"] in subset]
        record_identity(x,obligations,visible_turns)
        if ledger is None:
            require(op=="CHAT" and x.get("mode") is None and x.get("verified_state")=={} and x.get("evidence")==[] and
                    x.get("tool_context")=={"allowed_tools":[],"required":False},"null ledger permits only self-contained CHAT")
        if op in ("EXTRACT","TRACE"):
            expected={"operation","atom_id","header","text"}|({"claims"} if op=="TRACE" else set())
            require(set(x)==expected and x["atom_id"] in aa,"reader input closure")
            a=aa[x["atom_id"]]; head=x["header"]
            require(set(head)==headers and all(head[k]==a[k] and (head[k] is None or
                    (type(head[k]) is bool if k in ("signed","numbered") else isinstance(head[k],str))) for k in headers)
                    and a["exhibit_id"] in evidence and x["text"]==a["text"],"source-neutral atom/header/owning exhibit")
            read_atoms[cid,op].add(x["atom_id"]);fields=wire(y)
            if op=="EXTRACT":
                group=[f for f in ff.values() if f["atom_id"]==x["atom_id"] and f["origin"]=="extract_v1"]
                require(not a.get("parser") and len(group)<=4,"EXTRACT requires neural atom and 0–4 facts")
                target=[]
                for n,f in enumerate(group,1):
                    g=str(n);require(f["attribute"] in attributes and f["status"] in ("in_force","pending","requested","void"),"EXTRACT fact code")
                    target.extend([("T"+g,"source|*|"+f["attribute"]),("P"+g,f["pointer"]),("Q"+g,f["status"])])
                    for tag,key in [("P","pointer"),("X","replaced_span"),("K","qualifier_span")]:
                        if f.get(key) is not None:
                            require(pointer(a["text"],f[key]),"nonunique, missing or >64-codepoint EXTRACT pointer")
                            if tag!="P":target.append((tag+g,f[key]))
                require(fields==(target or [("Z1","-")]),"EXTRACT fields or source disposition")
            else:
                claims=index(x["claims"],"claim_id")
                require(claims and all(keys(q,"claim_id slot value display operand_atoms kind") and
                        re.fullmatch(r"[A-Za-z][A-Za-z0-9_.-]*",q["claim_id"]) and
                        refs(q["operand_atoms"],aa) and x["atom_id"] not in q["operand_atoms"] for q in claims.values()),"TRACE prior table")
                require([k for k,v in fields]==list("DCVW"),"TRACE ordering")
                d,claim,val,why=[v for k,v in fields]
                require((claim=="-" or claim in claims) and (val=="-" or pointer(x["text"],val)) and why in
                        ("-","প্রতিস্থাপন","অননুমোদিত","ক্ষমতাহীন","পুনরাবৃত্ত","পরিধির-বাইরে","ভিন্ন-বিষয়"),"TRACE value, reason or claim")
                require((d=="বদলায়" and claim in claims and val!="-" and why in ("-","প্রতিস্থাপন") and
                         all(trace_value(val)!=trace_value(str(claims[claim][k])) for k in ("value","display"))) or
                        (d=="বাঁধা" and claim in claims and why=="-") or (d=="বাদ" and why!="-") or
                        (d=="অনিশ্চিত" and (claim,val,why)==("-","-","-")),"invalid TRACE transition")
                stateful.append(rid)
        elif op=="DEMAND":
            require(keys(x,"operation request") and x["request"]==turns[-1],"request-only DEMAND")
            fields=wire(y)
            require(len(fields)>=2 and fields[0][0]=="ROUTE" and fields[0][1] in ("ledger","whole_read","direct_chat","python_solve","discover")
                    and fields[1][0]=="TYPE" and re.fullmatch(r"[A-Za-z][A-Za-z0-9_.-]*",fields[1][1]),"DEMAND route/type")
            obligations=ledger["obligations"]
            if rid in demand_declarations:
                d=demand_declarations[rid]
                require(keys(d,"user_turn history_sha256 ledger_sha256 visible_obligation_ids inherited_user_turns") and
                        type(d["user_turn"]) is int and d["user_turn"]==len(turns) and d["history_sha256"]==digest(msgs[:2*len(turns)-1])
                        and d["ledger_sha256"]==sha(raw[c["ledger_path"]]),"DEMAND snapshot history/ledger pin")
                visible=d["visible_obligation_ids"]; inherited=d["inherited_user_turns"]
                ordered=[o["obl_id"] for o in obligations]
                require(isinstance(visible,list) and isinstance(inherited,dict) and visible==[i for i in ordered if i in visible]
                        and not set(visible)&set(inherited) and set(visible)|set(inherited)==set(ordered),"DEMAND snapshot obligation coverage")
                for o in obligations:
                    if o["obl_id"] in inherited:
                        n=inherited[o["obl_id"]]
                        require(type(n) is int and 1<=n<len(turns) and o["clause"] in turns[n-1],"inherited obligation lacks earlier source")
                obligations=[o for o in obligations if o["obl_id"] in visible]
            expected=[("OBL","|".join(o[k] for k in ("kind","slot","clause"))) for o in obligations]
            require(all(o["clause"] in x["request"] for o in obligations) and fields[2:]==expected,"DEMAND OBL order and verbatim final-turn clauses; extensions require the pinned importer")
        elif op=="SYNTH":
            require({"operation","mode","request","obligations","facts","hypotheses"}<=set(x)<={"operation","mode","request","obligations","facts","hypotheses","parsed_records","constraints"}
                    and x["mode"] in ("solve","sensitivity","falsify","verify") and isinstance(x.get("constraints",{}),dict),"SYNTH input fields")
            if rid in declared_prefixes:
                h=declared_prefixes[rid]; n=h["user_turn"]
                require(type(n) is int and 1<=n<=len(turns) and all(type(e["first_visible_turn"]) is int and e["first_visible_turn"]>=1 for e in docs[cid].values()),"prefix turn and visibility")
                require(all("first_visible_revision" not in e or (type(e["first_visible_revision"]) is int and e["first_visible_revision"]>0) for e in docs[cid].values()),"invalid exhibit revision")
                visible_docs={k:v for k,v in docs[cid].items() if v["first_visible_turn"]<=n and v.get("first_visible_revision",1)<=h["revision"]}
                require(set(evidence)<=visible_docs.keys(),"SYNTH cites future exhibit")
                turns=turns[:n];ledger=parsed[h["ledger_path"]]
                aa,ff=verify_ledger(ledger,visible_docs,turns)
            obs=[{k:o[k] for k in ("kind","slot","clause")} for o in ledger["obligations"]]
            require(x["request"]=="\n\n".join(turns) and x["obligations"]==obs and all(any(o["clause"] in t for t in turns) for o in obs),
                    "canonical SYNTH request or obligations")
            excluded={d["fact_id"] for d in ledger["fact_dispositions"] if d["state"]=="ruled_out"}
            visible=[f for f in ff.values() if f["fact_id"] not in excluded]
            require(len(x["facts"])==len(visible) and x["hypotheses"]==ledger["hypotheses"],"SYNTH complete visible facts/hypotheses")
            for f,source in zip(x["facts"],visible):
                a=aa[source["atom_id"]]
                require(all(f.get(k)==source.get(k) for k in ("status","replaced_span","qualifier_span")), "SYNTH cannot lose fact status or source modifiers")
                require({"fact_id","attribute","pointer","line"}<=set(f)<={"fact_id","attribute","pointer","status","replaced_span","qualifier_span","line"}
                        and all(f[k]==source.get(k) for k in f if k!="line") and f["line"]==a["text"] and a["exhibit_id"] in evidence
                        and pointer(f["line"],f["pointer"]),"SYNTH requires exact owning atom text/projection")
            ds=x.get("parsed_records",[]); parsed_names=index(ds,"name")
            require(all(keys(d,"name columns row_count") and d["name"] in evidence and type(d["row_count"]) is int and d["row_count"]>=0 and
                        isinstance(d["columns"],list) and all(text(k) for k in d["columns"]) for d in ds),"SYNTH parsed-record descriptor")
            fvals=set()
            for f in visible:
                try: fvals.add(abs(Decimal(str(f.get("value_norm")).replace(",",""))))
                except Exception: pass
            if x["mode"]=="falsify" or (x["mode"]=="verify" and x["hypotheses"]):
                require(rid in declared_prefixes and any(isinstance(h,dict) and h.get("status")=="proposed" for h in x["hypotheses"]),
                        "falsify/verify needs a pre-outcome snapshot whose tested hypothesis is proposed")
            kernel(y,{f["fact_id"] for f in visible},turns,parsed_names,fvals,
                   [o["slot"] for o in ledger["obligations"] if o["kind"] in ("quantity","judgement")]); stateful.append(rid)
        else:
            mode=x.get("mode")
            if mode=="progress":
                require(keys(x,"operation mode language event previous messages evidence tool_context") and x["messages"]==[] and x["evidence"]==[]
                        and x["tool_context"]=={"allowed_tools":[],"required":False} and x["language"]==c["language"] and
                        keys(x["event"],"type revision data") and x["event"]["type"] in
                        "request.accepted plan sources.registered source.read tension.raised fact.ruled_out tension.resolved tension.open kernel.bound kernel.executed controls.checked finding hypotheses.tested steer.received revision.created render.updated side.answered stop.accepted assistant.reply obligation.held gate".split() and
                        isinstance(x["previous"],str) and "\n" not in y,"CHAT progress event")
                stateful.append(rid); continue
            require(mode in (None,"present") and isinstance(x["messages"],list) and x["messages"] and
                    x["messages"]==msgs[:len(x["messages"])] and x["messages"][-1]["role"]=="user" and
                    len(x["messages"])<len(msgs) and isinstance(x["verified_state"],dict),"causal CHAT prefix")
            ev=x.get("evidence")
            require(isinstance(ev,list) and all(keys(e,"label content turn_index") and text(e["label"]) and text(e["content"])
                    and type(e["turn_index"]) is int and 0<=e["turn_index"]<len(x["messages"]) and x["messages"][e["turn_index"]]["role"]=="user"
                    and any(raw[docs[cid][i]["path"]]==e["content"].encode("utf-8") for i in evidence) for e in ev),
                    "CHAT envelope: evidence must be a list of items equal to linked exhibits, each accompanying a user turn")
            following=msgs[len(x["messages"])]["content"]
            if mode is None:
                if not y.startswith("TOOL ") and (x["evidence"] or x["verified_state"]):
                    extra=nums(y)-nums(json.dumps(x,ensure_ascii=False))-{Decimal(0),Decimal(1),Decimal(2)}
                    require(not extra,"CHAT numeral absent from its input: "+", ".join(sorted(map(str,extra))[:3]))
                require(keys(x,"operation messages evidence tool_context verified_state") and keys(x["tool_context"],"allowed_tools required") and
                        isinstance(x["tool_context"]["allowed_tools"],list) and type(x["tool_context"]["required"]) is bool and y==following,"CHAT completion/tool context")
            else:
                require(keys(x,"operation mode messages evidence tool_context verified_state audience format") and text(following),"CHAT present input/fallback")
                parts=parse(y);require(isinstance(parts,list) and len(parts)>=2,"portable CHAT header + blocks")
                h,*blocks=parts
                require(keys(h,"schema language audience purpose result_state fallback") and h["schema"]==x["format"]=="craftly.alphabet.presentation.reference.v1"
                        and (h["language"],h["audience"],h["fallback"])==(c["language"],x["audience"],"answer") and text(h["purpose"]) and
                        h["result_state"] in ("RELEASE","PARTIAL","HOLD"),"CHAT presentation header")
                obids={o["obl_id"] for o in ledger["obligations"]}
                require(unique([b["id"] for b in blocks]) and all(keys(b,"id type obligation_ids content") and text(b["id"]) and
                        b["type"] in "heading paragraph list metric metric_group comparison_bar table chart math diagram status callout timeline workflow artifact clarification action_list".split()
                        and refs(b["obligation_ids"],obids) and isinstance(b["content"],dict) for b in blocks),"CHAT presentation block")
                stateful.append(rid)

    dedup=cov.get("deduplicated_projections",[])
    shared=defaultdict(set)
    if isinstance(dedup,list):
        for d in dedup:
            if isinstance(d,dict) and "shared_row_id" in d:
                require(d["case_id"] in by and d["shared_row_id"] in ids and ids[d["shared_row_id"]]["operation"]==d["operation"],"unknown shared projection")
                shared[d["case_id"]].add(d["operation"])
    for cid,c in by.items():
        present=by_role[cid]|shared[cid]
        chk=checks[cid]
        omissions={v["operation"] for v in chk.get("reference_only",[]) if isinstance(v,dict) and text(v.get("reason")) and v.get("operation") in roles}
        notes=chk.get("projection_notes",{})
        if isinstance(notes,dict): omissions.update(k for k,v in notes.items() if k in roles and text(v))
        complete(bool(present or omissions),"case has no role projection or explained hold: "+cid)
        for op in ("CHAT","DEMAND"):
            if ledgers[cid] is not None or op=="CHAT":
                complete(op in present|omissions, "missing "+op+" projection or documented disposition: "+cid)
        for aid in {f["atom_id"] for f in facts[cid].values() if f["origin"]=="extract_v1"}:
            complete(aid in read_atoms[cid,"EXTRACT"] or "EXTRACT" in shared[cid]|omissions, "missing eligible EXTRACT: "+cid+"/"+aid)
        if chk.get("executions"): complete("SYNTH" in present|omissions,"executed case lacks a SYNTH projection/disposition: "+cid)
    complete(bool(rows),"no role candidates")
    require(cov.get("authoring_revision")=="r11.4-v22" and type(cov["reference_complete"]) is bool,"coverage authoring revision or completion state")
    if "counts" in cov:
        require(all(type(cov["counts"].get(k)) is int and cov["counts"][k]==v for k,v in counts.items()),"coverage counts disagree with saved rows")
    for k,v in [("core_situations",len(core)),("linked_variants",len(cases)-len(core))]:
        if k in cov:require(type(cov[k]) is int and cov[k]==v,"declared "+k+" disagrees with cases")
    if isinstance(cov.get("role_yield"),dict):
        actual=Counter((r["family"],r["operation"]) for r in rows)
        families=Counter(c["family"] for c in cases)
        for family,item in cov["role_yield"].items():
            if isinstance(item,dict) and "rows" in item and "case_count" in item:
                require(family in families and item["case_count"]==families[family] and
                        all(item["rows"].get(op,0)==actual[family,op] for op in roles),"role yield/family denominator disagrees")
    gates={"G"+str(i) for i in range(1,7)}
    require(set(cov["gates"])==gates,"expected exactly G1 through G6")
    cp_to_case={c["checks_path"]:c["id"] for c in cases}
    for gate in sorted(gates):
        entry=cov["gates"][gate];status=entry["status"]
        require(status in ("pass","fail","pending","not_applicable"),"unknown gate status")
        if status!="pass":
            missing.append(gate+"="+status);continue
        cited=set(); evidence=entry["evidence"]
        require(isinstance(evidence,list) and evidence and unique(evidence),"missing/duplicate gate evidence")
        for path in evidence:
            require(path in cp_to_case,"gate evidence must be an actual case checks.json")
            rec=checks[cp_to_case[path]]["gate_receipts"][gate]; affected=rec["row_ids"]
            require(text(rec["observed"]) and text(rec["negative_control_witness"]) and refs(affected,ids) and unique(affected),"invalid gate witness or foreign row")
            cited.update(affected)
        require(cited and (gate!="G2" or cited==ids.keys()),"gate coverage: "+gate)
    # Validate deep substitutes after the G5 observations and affected role rows.
    g5=cov["gates"]["G5"]
    def deep_primary(c):
        if c["difficulty"]=="hard": return True
        if (c["difficulty"] not in ("complex","impossible") or g5["status"]!="pass"
                or c["checks_path"] not in g5["evidence"]): return False
        cid=c["id"]; ledger=ledgers[cid]
        affected=checks[cid]["gate_receipts"]["G5"]["row_ids"]
        if not ledger or not any(ids[r]["case_id"]==cid for r in affected): return False
        evidence={"delivered":"delivered_ref","held":"witness","out_of_scope":"witness"}
        states=set()
        for ob in ledger["obligations"]:
            state=ob.get("state")
            if state not in evidence or not text(ob.get(evidence[state])): return False
            states.add(state)
        status=c["status"]
        if ledger["gate"]!=status: return False
        if status=="HOLD": return "held" in states
        if status=="PARTIAL": return {"held","delivered"}<=states
        return status=="RELEASE" and c["difficulty"]=="complex" and "delivered" in states and "held" not in states
    easy={dossiers[c["id"]] for c in core if c["difficulty"]=="easy"}
    moderate={dossiers[c["id"]] for c in core if c["difficulty"]=="moderate"}
    deep={dossiers[c["id"]] for c in core if deep_primary(c)}
    complete(any(a!=b and deep.difference((a,b)) for a in easy for b in moderate),
             "G5 requires distinct easy, moderate and hard-depth core dossiers with case-local closure for a deep substitute")
    if not cov["reference_complete"]: missing.append("reference_complete=false")
    if missing and not inspect_incomplete:
        raise ValueError("incomplete reference: "+"; ".join(missing))
    return dict(checker="v22",wire_check="inspect_incomplete" if missing else "passed", reference_complete=not missing,
                structural_only=True,training_authorized=False,cases=len(cases),role_candidates=len(rows),
                role_counts={k:counts[k.lower()] for k in sorted(roles)},missing=missing,
                external_prefix_timelines_required=sorted(declared_prefixes), campaign_coverage="requires cross-archive comparison",
                semantic_review="pending independent checks",kernel_execution="never performed by this checker")

if __name__=="__main__":
    import argparse
    cli=argparse.ArgumentParser()
    cli.add_argument("zip",nargs="?",default="corpus.zip")
    cli.add_argument("--inspect-incomplete",action="store_true",help="report structurally readable but incomplete references")
    args=cli.parse_args()
    print(check_v22_wire(args.zip,inspect_incomplete=args.inspect_incomplete))
```

### 9.5 Seal and deliver

Repair every supported failure, remove unresolved positive candidates, rerun affected independent checks and all archive/consistency checks. Check role counts against actual final rows, cross-references against final file bytes, and every gate against actual evidence. Run a preliminary package/reopen pass before recording G1. Save coverage with its observed checks, then regenerate the manifest from every other final member and seal again. Avoid recursive self-hashing: the preliminary checks establish the content and packaging method, the final reopen verifies the exact final bytes; any change to coverage requires a new manifest and final reopen. Do not claim a ZIP digest inside its own hashed contents. Reopen the final ZIP, check every member's CRC, UTF-8 LF, safe names, duplicate paths/keys, size and SHA-256, and confirm it is the exact archive you will attach. Set `reference_complete: false` with precise reasons if required content remains incomplete. Do not invent actual hardware execution, renderer, proof or training receipts.

**Now create one focused, original, independently verified V22 corpus archive for R11.4. Return only the actual downloadable `corpus.zip`.**
