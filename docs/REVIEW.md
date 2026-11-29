# EVOLVE: Academic Review, Novelty Assessment and Publication Plan

Reviewed manuscript: *EVOLVE: Tenant-Isolated Runtime Self-Evolution of Multi-Tenant SaaS with LLM Agents*
(conference draft, 7 pp., `paper/Evolve-paper.pdf`; journal draft, 10 pp., `paper/Evolve-journal.pdf`).
Author: Nitheesh D R. Review date: 29 Nov 2026.

**Evidence labels used throughout**

| Label | Meaning |
|---|---|
| **[V]** | Verified from the official record (arXiv abstract page, publisher page) during this review |
| **[S]** | Seen in search results that cite the official page, but the page itself was not opened |
| **[U]** | Unverified: the official page could not be accessed (login wall or HTTP 403) |
| **[A]** | My analysis or judgement |
| **[H]** | Hypothesis that needs evidence |

Data snapshot used for the audit: the raw result files in `tests/results/runs/*.json`, `attacks.json`, `web-security.json` and `core-upgrade-*.json`, read on 29 Nov 2026 while the evaluation was still running.

---

## 1. Executive assessment

EVOLVE is a working, well-engineered system that addresses a relevant and under-studied problem: letting LLM agents extend a *multi-tenant* SaaS product per tenant without affecting the shared core or other tenants. The architecture is coherent, the isolation design is sound in its main lines, and the implementation is real and testable. **[A]**

As a journal submission, the manuscript is **not ready**. Three problems dominate:

1. **The success metric is circular.** "Deployed" means the add-on passed tests that the same model wrote, plus a crash-free UI click-through. There is no independent check that an add-on does what the user asked. The reported 100% success therefore measures internal consistency, not correctness. **[A]**
2. **The evaluation is incomplete and small.**
   - The main study has 17 of 25 requests, with none from the *replace* and *workflow* categories.
   - All three ablations have 0 of 8 runs.
   - The model comparison overlaps on only 4 requests.
   - Every configuration ran once, and no baseline system was evaluated. **[V: result files]**
3. **The novelty claim must be narrowed.** Every individual mechanism has prior art or is standard practice: schema-per-tenant isolation, sandboxed execution, migration replay, test-driven full-stack generation with simulated user interaction, and GUI testing of user-requested features. What is new is their integration under multi-tenant constraints, plus the core-evolution impact analysis. That is a legitimate contribution, but a modest one, and the paper should say so. **[A]**

**Recommendation: Major Revision.** Do not submit yet. See Section 12.

---

## 2. Overall research quality assessment [A]

| Dimension | Rating | Comment |
|---|---|---|
| Problem relevance | Strong | Real pain point for SaaS vendors; clearly motivated with a concrete example |
| Novelty | Moderate | Integration contribution; components are known (Section 3) |
| Technical soundness | Good, with gaps | Isolation is database-enforced, which is correct. Data-integrity, worker trust and DoS aspects are under-analysed (Section 5) |
| Threat model | Fair | Clear trust boundaries; misses LLM-provider data exposure, insider risk in the worker, and resource exhaustion |
| Evaluation design | Weak | Circular oracle, no baselines, small n, single runs, incomplete RQ2 |
| Statistical rigour | Weak | No intervals, no repetitions, no tests; the paper admits this, but a journal will still reject on it |
| Reproducibility | Moderate | Code, Docker setup and generated numbers are good. Hosted model versions drift; there's no local-model run |
| Writing | Good | Clear, concrete and honest about incompleteness. Some claims are stronger than the evidence (Section 8) |

---

## 3. Novelty assessment with evidence

### 3.1 How the search was done
- Web search with academic phrasing for each of the eight areas you listed, then retrieval of official arXiv abstract pages for every arXiv paper cited below. **[V]**
- ACM Digital Library, Springer chapter pages and Google Scholar could not be opened automatically (HTTP 403 or login redirects). Those entries are marked **[U]** or **[S]**.
- **Limitation:** I could not query Google Scholar, Semantic Scholar, IEEE Xplore or the ACM DL directly. Before submitting, repeat the queries in Section 3.4 there by hand. The novelty conclusion below is conditional on that check.

### 3.2 Related work, with similarity and difference

**1. SelfEvolve.** Fahim, Adebayo, Ferrari, SEAMS 2026. arXiv:2604.16314, DOI 10.1145/3788550.3794870. **[V]**
- *Contribution:* an agentic pipeline that generates and integrates new functions at runtime from user requests.
- *Similarity:* user-triggered runtime extension with sandboxed tests.
- *Difference:* single application and single user; no tenancy, replica, core or cross-extension regression, or UI gate.

**2. ReqEvolve.** Fahim, Ferrari, ASE 2026. arXiv:2609.10590, DOI 10.1145/3832783.3834416. **[V]**
- *Contribution:* turns end-user requests into runtime functionality through automatic requirements engineering and test-driven development.
- *Similarity:* natural-language request to runtime feature, test-driven.
- *Difference:* no multi-tenancy or isolation analysis; the requirements-interpretation step is stronger than EVOLVE's.

**3. TDDev.** Wan, Liang, Xu, Xiao, Huo, Lyu, 2025. arXiv:2509.25297. **[V]**
- *Contribution:* a multi-agent, test-driven framework that generates full-stack web apps from requirements and simulates user interactions.
- *Similarity:* **very close to G5, G6 and the repair loop.** It also generates tests, generates front end and back end, simulates user interaction, and iterates.
- *Difference:* whole-app generation; no per-tenant deployment into a shared running product.

**4. FullStack-Agent.** Lu et al., 2026. arXiv:2602.03798. **[V]**
- *Contribution:* a full-stack coding agent with development-oriented testing, plus a full-stack benchmark.
- *Similarity:* full-stack generation validated by testing.
- *Difference:* no multi-tenant runtime deployment.

**5. WebGen-Bench.** Lu et al., 2025. arXiv:2505.03733. **[V]**
- *Contribution:* a benchmark of 647 test cases for generating functional websites.
- *Similarity:* evaluates generated interactive web functionality.
- *Difference:* a benchmark, not a deployment architecture. EVOLVE could reuse its evaluation ideas.

**6. From Prompt to Product.** Ortiz et al., 2025. arXiv:2512.18080. **[V]**
- *Contribution:* a human-rater benchmark of app generators (96 prompts).
- *Similarity:* human evaluation of generated apps, which EVOLVE lacks.
- *Difference:* evaluates commercial generators.

**7. ALADDIN.** Wang et al., 2026. arXiv:2604.02079. **[V]**
- *Contribution:* GUI test generation that checks user-requested features in malleable mobile apps.
- *Similarity:* validation of user-requested generated UI features.
- *Difference:* mobile apps, single user; testing rather than deployment.

**8. Self-Evolving Software Agents.** Robol, Giorgini, 2026. arXiv:2604.27264. **[V]**
- *Contribution:* a BDI and LLM architecture that evolves agents' goals and code.
- *Similarity:* runtime evolution driven by new requirements.
- *Difference:* agent systems; no tenancy or deployment validation.

**9. Generative and Malleable UIs.** Cao, Jiang, Xia, 2025. arXiv:2503.04084. **[V]**
- *Contribution:* AI-generated, task-driven data models for user-modifiable interfaces.
- *Similarity:* end users reshaping software with AI.
- *Difference:* an HCI focus; no isolation or validation pipeline.

**10. EvoMAC (Self-Evolving Multi-Agent Collaboration Networks).** Hu et al., 2024. arXiv:2410.16946. **[V]**
- *Contribution:* self-evolving multi-agent software development, plus the rSDE-Bench benchmark.
- *Similarity:* "self-evolving" terminology in LLM-based software engineering.
- *Difference:* the agent organisation evolves, not a deployed product.

**11. MetaGPT.** Hong et al., 2023. arXiv:2308.00352. **[V]**
- *Contribution:* a multi-agent framework built on standard operating procedures.
- *Similarity:* agentic software development.
- *Difference:* offline project generation.

**12. ChatDev.** Qian et al., ACL 2024. arXiv:2307.07924. **[V]**
- *Contribution:* communicative agents for software development.
- *Similarity and difference:* same as MetaGPT.

**13. SWE-bench.** Jimenez et al., ICLR 2024. arXiv:2310.06770. **[V]**
- *Contribution:* a benchmark of real GitHub issues.
- *Similarity:* methodological model for realistic task benchmarks with hidden tests.
- *Difference:* repository maintenance, not runtime extension.

**14. SWE-agent.** Yang et al., 2024. arXiv:2405.15793. **[V]**
- *Contribution:* an agent-computer interface for coding agents.
- *Similarity:* tool-using agents.
- *Difference:* developer-facing, offline.

**15. LLMs for Software Engineering: a systematic literature review.** Hou et al., 2023. arXiv:2308.10620. **[V]**
- *Contribution:* a review of 395 LLM-for-SE papers.
- *Use:* positioning within the field.

**16. IsolateGPT.** Wu, Roesner, Kohno, Zhang, Iqbal, NDSS 2025. arXiv:2403.04960. **[V]**
- *Contribution:* an execution-isolation architecture for LLM app ecosystems.
- *Similarity:* isolating untrusted, LLM-driven components.
- *Difference:* isolates third-party apps inside an LLM system. EVOLVE isolates LLM-generated code inside a SaaS product.

**17. SandboxEval.** Rabin et al., 2025 (working paper). arXiv:2504.00018. **[V]**
- *Contribution:* a test suite for sandboxes that run untrusted LLM-generated code.
- *Similarity:* directly relevant to RQ4. **Use its categories to extend the attack study.**

**18. Indirect prompt injection.** Greshake et al., 2023. arXiv:2302.12173. **[V]**
- *Contribution:* compromising LLM-integrated applications through injected data.
- *Similarity:* justifies EVOLVE's threat model.
- *Difference:* attack paper.

**19. Asleep at the Keyboard?** Pearce et al., IEEE S&P 2022. arXiv:2108.09293. **[V]**
- *Contribution:* about 40% of Copilot outputs in high-risk CWE scenarios were vulnerable.
- *Use:* motivates treating generated code as untrusted.

**20. Reimagining Self-Adaptation in the Age of LLMs.** Donakanti et al., 2024. arXiv:2404.09866. **[V]**
- *Contribution:* LLM-generated adaptation strategies (a vision paper).
- *Similarity:* LLMs inside self-adaptive loops.
- *Difference:* architectural adaptation, not functional extension.

**21. Generative AI for Self-Adaptive Systems: State of the Art and Research Roadmap.** Li, Zhang, Li, Weyns, Jin, Tei, 2025. arXiv:2512.04680; comment states "accepted by ACM TAAS". **[V]**
- *Contribution:* a survey and roadmap.
- *Use:* positioning, and venue evidence (Section 10).

**22. The Vision of Autonomic Computing.** Kephart, Chess, IEEE Computer, 2003. **[V: earlier fetch]**
- *Use:* the MAPE-K framing.

**23. Multi-Tenant Databases for SaaS: Schema-Mapping Techniques.** Aulbach, Grust, Jacobs, Kemper, Rittinger, SIGMOD 2008, pp. 1195–1206, DOI 10.1145/1376616.1376736. **[S]**
- *Contribution:* schema-mapping techniques (Chunk Folding) for multi-tenant databases.
- *Similarity:* tenant data layout and extension of tenant schemas.
- *Difference:* data layer only. It shows that tenant-specific schema extension itself is old.

**24. Design of the Force.com Multitenant Platform.** Weissman, Bobrowski, SIGMOD 2009, DOI 10.1145/1559845.1559942. **[S]**
- *Contribution:* metadata-driven multitenancy.
- *Similarity:* tenant customisation at scale.
- *Difference:* no generated code.

**25. Multi-Tenant SaaS Applications: Maintenance Dream or Nightmare?** Bezemer, Zaidman, IWPSE-EVOL 2010, DOI 10.1145/1862372.1862393. **[S]**
- *Contribution:* the maintenance costs of multi-tenant variability.
- *Use:* motivation.

**26. Walraven et al.: middleware for per-tenant customisation** (dependency injection per tenant, service lines; KU Leuven). **[U]**
- *Contribution:* per-tenant software variation injected through middleware.
- *Similarity:* **closest pre-LLM prior art for per-tenant code variation.**
- *Difference:* the variations are developer-written. The bibliographic details could not be verified, so check them in the ACM DL or Lirias before citing.

**27. PRISM, PRISM++.** Curino et al., PVLDB 2008; VLDB Journal 2013, DOI 10.1007/s00778-012-0302-X. **[S]**
- *Contribution:* tool support for schema evolution, with query rewriting.
- *Similarity:* RQ5 (core evolution against dependants).
- *Difference:* no LLM-generated dependants. Cite it in RQ5.

### 3.3 Feature comparison matrix

✓ = stated in the work's abstract or official description. "—" = **not stated in the abstract**, which does *not* prove the feature is absent. Columns:

| Code | Meaning |
|---|---|
| RT | runtime extension triggered by a user |
| MT | multi-tenant confinement |
| BE / UI | generated backend / generated UI |
| SBX | sandboxed execution of generated code |
| UIT | UI-level validation |
| REG | regression against earlier extensions or core |
| CORE | core-evolution impact analysis |
| DBI | database-enforced isolation |
| VER | per-tenant versioning and rollback |

| Work | RT | MT | BE | UI | SBX | UIT | REG | CORE | DBI | VER |
|---|---|---|---|---|---|---|---|---|---|---|
| SelfEvolve [1] | ✓ | — | ✓ | — | ✓ | — | — | — | — | — |
| ReqEvolve [2] | ✓ | — | ✓ | — | — | — | — | — | — | — |
| TDDev [3] | — | — | ✓ | ✓ | — | ✓ | — | — | — | — |
| FullStack-Agent [4] | — | — | ✓ | ✓ | — | ✓ | — | — | — | — |
| ALADDIN [7] | ✓ | — | — | ✓ | — | ✓ | — | — | — | — |
| Robol & Giorgini [8] | ✓ | — | ✓ | — | — | — | — | — | — | — |
| IsolateGPT [16] | — | — | — | — | ✓ | — | — | — | — | — |
| Aulbach et al. [23] | — | ✓ | — | — | — | — | — | — | ✓ | — |
| Walraven et al. [26] **[U]** | — | ✓ | ✓ (human-written) | — | — | — | — | — | — | — |
| PRISM [27] | — | — | — | — | — | — | — | ✓ (schema) | — | — |
| **EVOLVE** | ✓ | ✓ | ✓ | ✓ | ✓ | ✓ | ✓ | ✓ | ✓ | ✓ |

### 3.4 Has this combination been proposed? [A]
I found **no** work that combines all of the following:
- LLM-generated, tenant-specific runtime extensions
- isolation enforced by database roles
- validation on replicas rebuilt by replaying migration history
- cross-extension regression
- a pre-deployment headless-browser UI gate
- per-tenant versioned deployment and rollback
- a core-evolution impact analysis

Because the searches did not cover Scholar, the ACM DL or IEEE Xplore directly, run these queries there before claiming "first":
- `"multi-tenant" LLM "code generation" extension`
- `"tenant-specific" "generated code" SaaS`
- `"runtime" "self-extension" "multi-tenant"`
- `LLM "low-code" "multi-tenant" customization`

**What not to claim:**
- novelty of schema-per-tenant isolation (decades-old practice; see Aulbach for the data-layer background);
- novelty of migration replay (standard in migration tools);
- novelty of UI testing of generated apps (TDDev, ALADDIN, WebGen-Bench);
- novelty of sandboxing (IsolateGPT, SandboxEval).

**Defensible claim:**
> "To our knowledge, the first architecture and empirical study of LLM-driven runtime extension under multi-tenant constraints, combining per-tenant replica validation, cross-extension regression and core-evolution impact analysis."

Even that needs the manual search above to back the "to our knowledge".

---

## 4. Related-work matrix
See Section 3.3. In the paper, use a version with explicit "not stated" entries rather than empty cells, and cite TDDev and ALADDIN prominently. They are the works a reviewer will raise first.

---

## 5. Technical weaknesses

**W1. Circular correctness oracle (critical). [A]** The model writes both the code and the tests, and the UI gate checks only that nothing crashes. The `R01–R15` results, for example, all "succeed", but nobody has checked that the GST field or invoice page does what the request asked. **Fix:** see experiment E1 (hidden acceptance tests).

**W2. "Core regression" is a smoke test. [V: code]** `coreRegression()` checks that core columns exist and runs about ten CRUD statements. That is not "the shared CRM still works". **Fix:** rename it "core contract smoke test", or run the CRM's real end-to-end suite (the browser tests in `tests/browser-crm.mjs`) on a replica-backed tenant.

**W3. Runtime data integrity is not protected. [V: code]** Requirement R2 is checked structurally, but a deployed handler can `UPDATE` or `DELETE` core rows of the tenant at runtime. A buggy add-on can therefore corrupt the tenant's own core data, and no gate detects this. **Fix:** either restrict add-ons to read-only access on core tables through a separate role or grants (the strongest option and easy in PostgreSQL), or measure the risk (E7) and state it as a limitation.

**W4. Trust concentrated in the worker. [V: code]** The worker's role has `CREATEROLE` and is granted SET and inherit membership in every tenant role it creates. It also parses untrusted model output (sucrase transform, `vm.Script` compile; no execution). A compromise of the worker means all tenants are compromised. **Fix:** state this in the threat model; split provisioning from the pipeline; consider a separate staging database cluster.

**W5. Resource exhaustion and noisy neighbours. [A]** There are limits: a per-tenant connection limit of 20, a 5-second statement timeout, per-call process timeouts, and job quotas. But generated code shares PostgreSQL, the sandbox and the UI gate across tenants, and there are no per-tenant CPU or IO quotas. RQ4's "run forever" attack shows only that the per-call timeout works. **Fix:** add DoS experiments (connection floods, expensive queries, large payloads) and per-tenant quotas.

**W6. The replica contains seed data, not tenant data. [V: code]** Migrations that pass on seed data can fail on real data; this is caught only at deploy time, as the `deploy` failure category. Generated tests also run on unrepresentative data. **Fix:** discuss the privacy trade-off; optionally build replicas from an anonymised sample of tenant data.

**W7. Isolation claims rest partly on unevaluated components. [V: tests]**
- The Node `vm` sandbox *is* escapable, as the paper's own attack shows. Containment comes from process, network and role isolation.
- **gVisor is listed as a layer but was never run or tested.**
- **Fix:** either evaluate under `runsc` or label gVisor clearly as a deployment recommendation, not part of the evaluated system.

**W8. Data sent to the LLM provider. [A]** The prompt contains each tenant's schema and the request text. That's a confidentiality and compliance issue for SaaS vendors (data-processing agreements, residency). It's missing from the threat model. **Fix:** state it, and evaluate a self-hosted model as an option (E10).

**W9. Expressiveness is limited by design. [A]** Five slots, iframe-only UI, no hooks into core workflows (for example "when a deal is won, create an invoice"). "Self-evolution" overstates this; "tenant-scoped runtime extension" is more accurate. **Fix:** adjust the terminology and title (Section 9). Discuss hooks as future work.

**W10. Static policy is regex-based. [V: code]** The paper says these rules are not a security boundary, which is good. Reviewers will still ask for the false-positive rate on legitimate add-ons. **Fix:** report how many attempts were rejected at G1 and why.

---

## 6. Experimental results audit

### 6.1 Claim-by-claim status

| # | Claim in manuscript | Status | Evidence / action |
|---|---|---|---|
| C1 | Abstract: results "on a stratified sample of 25" | **Fixed during this review.** The text is now generated and currently reads "first 16 completed of a planned 25" | Re-check when the run completes |
| C2 | "Stratified across all six categories" (RQ1) | **Not yet true.** 17/25 done: fields 5, page 5, record-tab 5, widget 2, replace 0, workflow 0 | Complete the run; report the per-category n |
| C3 | 100% deployed (RQ1) | True for the 17 completed requests, **but correctness is unverified** (W1) | E1 |
| C4 | First-try rate, target match | Computed from the data. Target match uses author labels | Have a second annotator label targets (E4) |
| C5 | RQ2 ablations | **0/8 for all three configurations.** The tables show n/a and the text says "pending" | Complete; add repetitions |
| C6 | RQ3 model comparison | **Only 4 requests overlap** across models; the 120b subset is incomplete | Complete the subset; add repetitions |
| C7 | RQ4: 12/12 attacks contained | Measured (`attacks.json`). The attacks are author-designed; static checks were disabled correctly | E5 |
| C8 | RQ4: "22 of 22" web checks | **Was a hand-typed fallback; fixed during this review.** Now read from `web-security.json` | — |
| C9 | gVisor as an isolation layer | **Not evaluated** | W7 |
| C10 | RQ5 core evolution | Measured, but 1 tenant, 5 hand-written add-ons, 6 hand-picked changes: anecdotal | E6 |
| C11 | RQ6 timings (generation, staging, UI gate medians) | Measured from job step timestamps; includes rate-limit waiting | E9 |
| C12 | Queue crash recovery | One trial, not in the paper's numbers | Repeat 10 times; report the distribution |
| C13 | Real-output figure (GST tab) | **Was generated by gpt-oss-20b, not the stated default model. Caption fixed during this review** | — |
| C14 | 50-request benchmark | Exists. Only 25 (main) and 8 (subset) are evaluated. Requests R06–R09 were also run in the main store but are excluded from the analysis | State this in the method |
| C15 | Excluded runs | 40 runs refused by the provider's quota were excluded and re-run | Report this explicitly in the method (currently described in general terms) |
| C16 | Lines of code, number of tables | Generated from the source | — |

### 6.2 Non-negotiable rule
Never report a configuration as "complete" until its result file shows n equal to the planned n. The generator already prints an "in progress" note; keep it until that's true.

---

## 7. Prioritised improvement checklist, with experiments

For each experiment below: what to test, why it matters, how to implement it, what to measure, and which results would support or weaken the hypothesis.

**P1. E1: Independent correctness oracle (critical).**
- *What:* does each deployed add-on actually satisfy its request?
- *Why:* removes the circularity in W1. Reviewers will reject without it.
- *How:* for each benchmark request, write 3–6 hidden acceptance tests by hand (API-level and Playwright UI-level), before running the system and without looking at generated code. Run them against each deployed add-on through the existing invoke and browser harness.
- *Metrics:* acceptance pass rate per request; the gap between "deployed" and "accepted".
- *Supports the hypothesis:* a high acceptance rate among deployed add-ons.
- *Weakens it:* a large gap, which means the gates pass wrong functionality. Report it either way.

**P2. E2: Complete the benchmark with repetitions.**
- *What:* all 50 requests, 3 runs each.
- *Why:* small n and single runs.
- *How:* the existing `run-eval.mjs` with a run index. This needs a paid tier or a local model (quota).
- *Metrics:* success rate with 95% Wilson intervals; per-category rates; variance across runs.
- *Analysis:* Cochran's Q or McNemar for paired ablations; Fisher's exact test for categories.
- *Result:* intervals that exclude the baseline's rate support the hypothesis.

**P3. E3: Baselines.**
- *What:* (a) single-shot generation with no gates and no repair; (b) a SelfEvolve-like pipeline using generated tests only, without replica, regression or UI gate; (c) optionally, a human developer's time on 5 requests.
- *Why:* there is nothing to compare against.
- *How:* configuration flags already exist for most of this (`EVOLVE_ABLATE_*`); add a "single-shot" mode.
- *Metrics:* deployed rate, E1 acceptance rate, harmful-deploy rate (broke the core or another add-on), cost.
- *Result:* EVOLVE should have a higher acceptance rate and near-zero harmful deploys. If baseline (b) is equal, the extra gates add little.

**P4. E4: An external benchmark.**
- *What:* requests written by others.
- *Why:* author bias (external validity).
- *How:* mine feature requests from public issue trackers of open-source CRMs (verify the licence and that the issues are public); or collect requests from 5–10 small-business users. Two annotators label the expected targets; report Cohen's kappa.
- *Metrics:* the same as E1 and E2.

**P5. E5: Expanded security evaluation.**
- *What:* attacks beyond the author's 12.
- *How:* map SandboxEval's categories [17] onto EVOLVE. Add:
  - prompt injection through the request and through tenant-controlled data;
  - DoS (connection floods, heavy SQL);
  - cross-add-on data tampering within a tenant;
  - postMessage spoofing;
  - running under gVisor.

  Optionally, an external security review.
- *Metrics:* attacks contained per layer; time to detect.
- *Result:* any leak is a finding to fix and report honestly.

**P6. E6: Core evolution at scale.**
- *What:* real core changes against real generated add-ons.
- *How:* take every add-on deployed in E2 (dozens across tenants). Apply candidate core changes either derived from a real CRM's migration history or a systematic set of schema-change operators (PRISM-style SMOs [27]).
- *Metrics:* survival rate per change type, broken add-ons per tenant, and automatic repair rate if repair is implemented.

**P7. E7: Data-integrity risk.**
- *What:* how often do generated handlers write to core tables?
- *How:* static analysis of the SQL in generated handlers plus runtime logging of statements on core tables.
- *Metrics:* share of add-ons with core writes; whether a read-only core grant breaks legitimate add-ons.
- *Result:* informs W3.

**P8. E8: Small user study.**
- *What:* can people who don't program get useful add-ons?
- *How:* 8–12 participants, 3 tasks each, think-aloud, plus the System Usability Scale.
- *Metrics:* task success judged by E1 tests, time, SUS score, qualitative issues.
- *Note:* needs ethics or IRB approval from your institution.

**P9. E9: Cost and latency without rate limits.**
- Run a subset on a paid tier or a local model; report tokens and money per request, and the latency split.

**P10. E10: Reproducible model.**
- Run the subset with an open-weights model served locally, so results don't depend on a hosted model that can change.

**P11. Fix W3 (read-only core grant) and W7 (gVisor), then re-run RQ4.**

---

## 8. Academic writing review

| Section | Assessment and specific changes [A] |
|---|---|
| Title | "Self-Evolution" overstates the scope (W9). See Section 9 |
| Abstract | Clear. Must state the actual n, the circular-oracle caveat, and that the results are preliminary until E1 and E2 are done |
| Introduction | The running example works well. Add one paragraph acknowledging that whole-app generators (TDDev, FullStack-Agent) exist, and why per-tenant extension of a *running* shared product is a different problem |
| Related work | Add TDDev, FullStack-Agent, WebGen-Bench, IsolateGPT, SandboxEval, Greshake, Pearce, Aulbach, Walraven (after verifying), PRISM, and the GenAI-for-SAS survey. Use the matrix in Section 3.3 |
| Research gap | State it as an integration gap, not a component gap |
| Contributions | Use the revised statements in Section 9 |
| Threat model | Add LLM-provider data exposure, worker compromise, DoS, and same-tenant data integrity |
| Architecture | Good. Rename "core regression" to "core contract smoke test" or broaden it. Mark gVisor as recommended, not evaluated |
| Methodology | Add: definitions of the hidden-test oracle; repetitions; statistics plan; quota-exclusion protocol and counts; the R06–R09 exclusion; model versions and dates |
| Implementation | Fine. Add model versions with access dates |
| Evaluation | Rebuild around E1–E3 |
| Discussion | The lessons are good. Add a "what the gates do not guarantee" paragraph |
| Limitations | Add W3, W5, W6 and W8 |
| Conclusion | Avoid "practical" until E1 supports it |
| References | All currently cited entries are verified. Add the ones above after checking each with its DOI |

---

## 9. Recommended title and revised contributions

**Titles (pick one):**
1. *Tenant-Scoped Runtime Extension of Multi-Tenant SaaS with LLM Agents: Architecture and Empirical Evaluation*
2. *Safely Letting Tenants Extend Shared SaaS Products with LLM Agents*
3. *EVOLVE: Validated, Tenant-Isolated LLM Extensions for Multi-Tenant SaaS*

**Revised contribution statements (only claims the evidence will support once E1–E3 are done):**
1. A problem formulation and threat model for LLM-generated, tenant-scoped extensions in multi-tenant SaaS, with five requirements covering confinement, core preservation, preservation of earlier customisations, isolation under hostile code, and reversibility.
2. An architecture that enforces isolation through database roles, process and network boundaries and browser sandboxing, and that confines extensions to five typed extension points.
3. A validation pipeline that tests each extension on a replica of the target tenant, rebuilt by replaying its migration history, with core, cross-extension, API and browser-level checks and an LLM repair loop.
4. An open implementation, a labelled benchmark of N requests with hidden acceptance tests, and an evaluation against baselines and ablations, reporting acceptance rates with confidence intervals.
5. An analysis of how changes to a shared core affect deployed tenant extensions, as an impact-analysis method for SaaS vendors.

---

## 10. Journal shortlist (verified facts only)

None of these journals requires conference attendance. All accept direct submissions; the IEEE Access and Automated Software Engineering facts were confirmed on their official pages.

| Journal | Fit [A] | Publishing model and fees | Indexing | Evidence |
|---|---|---|---|---|
| **Automated Software Engineering** (Springer) | Very good: automated SE techniques and tools | Hybrid. **No submission or publication fee** on the subscription route. Open access option: **£2,390 / $3,390 / €2,790** | Not checked on the official page | **[S]** journal pages: [aims and scope](https://link.springer.com/journal/10515/aims-and-scope), [how to publish](https://link.springer.com/journal/10515/how-to-publish-with-us) |
| **Journal of Systems and Software** (Elsevier) | Very good: systems and software engineering, with industry relevance | Hybrid. Subscription route has no fee. OA APC listed as **USD 3,850** on the OA options page, but **USD 3,670** on the Insights page (inconsistent; check at submission) | Not checked | **[S]** [OA options](https://www.sciencedirect.com/journal/journal-of-systems-and-software/publish/open-access-options), [Insights](https://www.sciencedirect.com/journal/journal-of-systems-and-software/about/insights) |
| **Information and Software Technology** (Elsevier) | Good | Hybrid. OA APC **USD 3,820** (OA options page) vs **USD 3,890** (Insights page) | Not checked | **[S]** [OA options](https://www.elsevier.com/journals/information-and-software-technology/0950-5849/open-access-options) |
| **IEEE Access** | Acceptable (broad, multidisciplinary) | **Fully open access, APC $2,160** plus local taxes; the official page states 4–6 weeks from submission to publication | **Official page lists SCIE, Scopus, Web of Science, Ei Compendex, Google Scholar** | **[V]** [homepage](https://ieeeaccess.ieee.org/), [APC page](https://ieeeaccess.ieee.org/about/article-processing-charges/), [bibliometrics](https://ieeeaccess.ieee.org/about/bibliometrics/) |
| **PeerJ Computer Science** | Acceptable | Fully open access, **APC $2,370** plus taxes (pricing page); lifetime membership is an alternative | Not checked | **[S]** [pricing](https://peerj.com/pricing) |
| **ACM Transactions on Autonomous and Adaptive Systems** | Good topical fit (self-adaptive systems); the GenAI-for-SAS survey [21] states it was accepted there | Not verified | Not verified | **[U]** (official page returned 403) |
| **ACM TOSEM / IEEE TSE** | Top tier; needs E1–E4 complete and strong | Not verified | Not verified | **[U]** |
| **Journal of Software: Evolution and Process**; **Software: Practice and Experience** (Wiley) | Good (evolution; practice) | Not verified | Not verified | **[U]** |

**Indexing vs Google Scholar.** Google Scholar discoverability is not indexing. It finds almost any publicly available PDF, including arXiv preprints. Scopus and Web of Science are curated indexes; check a journal's status in those databases directly, not from the journal's own claims. I could confirm the indexing claims only for IEEE Access (its own page). **Do not trust indexing claims you have not checked in Scopus or Web of Science.**

**Avoid predatory venues.** Warning signs:
- unsolicited invitations;
- promised acceptance or very short review times combined with fees;
- broad, generic scope;
- unverifiable indexing claims.

You can check a journal against the DOAJ and against Scopus's source list.

**AI-assistance policies.** Elsevier, Springer Nature and IEEE all publish policies on AI use in manuscripts (I didn't open the pages here). Read the policy of your chosen journal and disclose AI assistance accordingly. The journal draft already contains a disclosure statement.

---

## 11. Step-by-step publication roadmap [A]

| Step | Weeks | Work | Exit criterion |
|---|---|---|---|
| 1 | 1 | Fix W3 (read-only core grant), rename the core smoke test, document W4–W8 in the threat model | Tests pass; threat model updated |
| 2 | 1–2 | Write hidden acceptance tests for all 50 requests (E1), before any further runs | 50 × 3–6 tests, frozen and versioned |
| 3 | 1 | Get model access without the free-tier cap (paid tier or local open model), and record model versions and dates | Stable access |
| 4 | 2 | Run E2 (50 × 3), E3 baselines and the RQ2 ablations | Result files with planned n for every configuration |
| 5 | 1 | E5 security extension (SandboxEval categories, DoS, injection, gVisor) | Attack table with per-layer outcomes |
| 6 | 1 | E6 core evolution at scale; E7 data-integrity analysis | Tables generated |
| 7 | 1 | Statistics (Wilson intervals, McNemar or Cochran's Q); regenerate all tables with `npm run paper:journal` | No "pending" or "n/a" in the paper |
| 8 | 1 | Manual novelty search in Scholar, ACM DL and IEEE Xplore (queries in §3.4); finalise related work; verify every DOI | Verified bibliography |
| 9 | 1 | Rewrite the abstract, introduction and conclusion in your own words; ask your supervisor and one colleague to review | Internal review done |
| 10 | — | Optional: arXiv preprint (first-time submitters in some categories may need an endorser), then submit to Automated Software Engineering or JSS (subscription route has no fee), or IEEE Access if you need fast OA and have funding | Submission |
| Later | — | Optional E8 user study (needs ethics approval) for a stronger second paper or revision | — |

**Realistic timeline:** about 10–12 weeks of part-time work before submission, then the journal's own review time, which typically takes months.

---

## 12. Final recommendation

**Major Revision. Do not submit in the current state.**

The system and the problem are worth publishing. To clear a demanding review, the paper needs:
- an independent correctness oracle (E1);
- complete, repeated experiments with baselines and statistics (E2, E3);
- an honest, narrower novelty claim (Section 3.4);
- the threat-model and data-integrity gaps addressed (W3–W8).

With those in place, a hybrid software-engineering journal such as Automated Software Engineering or JSS is a realistic target, and its subscription route charges no publication fee.

---

## 13. Update (29 Nov 2026): weaknesses W2–W8 after hardening

Code changes were measured on an isolated copy of the stack (`docker compose -p evolve-hard`, no LLM key), and the results are saved in `tests/results/hardening/`. The running RQ1–RQ3 evaluation was left on the earlier build and was not touched. **[V: result files]**

| Weakness | Change | Evidence |
|---|---|---|
| W3: add-ons could change or delete the tenant's own core data | Add-on code now runs as a per-tenant **runtime role** (`src/server/evolve/access.ts`), never the owner role. The role can insert core rows and update only columns that add-ons added. It cannot update core columns, delete core rows, run DDL, or write the audit, settings or pipeline-stage tables. A `replace:<module>` add-on gets update and delete rights on its own module's tables only. | `runtime-policy.json`: 11/11 checks. `attacks.json`: 18/18 contained, including 6 new same-tenant integrity attacks. |
| W2: "core still works" overstated | G3 is now a **core contract check** (`contract.ts`): a catalog diff against a reference built from the core migrations alone, plus create/read/update/delete probes on all 12 core tables. Still not the CRM's full end-to-end suite, and the paper now says so. | Two migrations that pass the regex rules (a UNIQUE index and a CHECK on core columns) were rejected by G3. |
| W7: gVisor untested | The sandbox reports its runtime. With `SANDBOX_REQUIRE_GVISOR` (default true in the prod compose file), the engine refuses to start without gVisor. **Still not evaluated**: gVisor couldn't run on this Mac, and the papers say so. | `/status` reports `sandboxRuntime: host-kernel`. |
| W8: data sent to the LLM provider | Any OpenAI-compatible endpoint can now be used (`LLM_BASE_URL`), so a self-hosted model is an option. Emails, phone numbers, long digit runs and keys are redacted from the request text and error feedback. Each call is written to the audit log with its destination, size and redaction count. The Studio shows a notice of what is sent and where. | None of the benchmark requests contain anything the redaction rules match, so it doesn't change the study's prompts. |
| W4: trust concentrated in the worker | The engine role now has **SET-only** membership in tenant roles (no inherited access); existing installs are migrated at startup. Generated code is parsed and compiled in the sandbox, never in the worker. **Residual risk:** the worker holds the credential key, so compromising it still exposes every tenant. | The policy test confirms the engine role cannot read tenant tables without `SET ROLE`. |
| W5: noisy neighbours | Per-tenant limits: add-on call rate and concurrency (engine), sandbox child processes (globally and per tenant), and runtime-role database connections. Statement, lock and idle-transaction timeouts and `work_mem` are set on the runtime role. | `noisy-neighbour-limits-on.json` vs `-off.json`: the quiet tenant's median latency was 80 ms (baseline 81 ms) with the limits on, and 1,085 ms (p95 2,475 ms) with them raised. |

**Later the same day:** the old evaluation was stopped and archived in `tests/results/pre-hardening/`. The main stack was rebuilt on the hardened code, and every no-LLM suite was re-run on it with the same results. The full study (models, main study, ablations) was restarted on this single version, so the papers no longer need a version caveat. Earlier check: `hardening-replay.json` replayed the exact specs of all 23 add-ons deployed in the RQ1 sample through the hardened pipeline, with no LLM, and **all 23 were accepted**. Repair dynamics under the new runtime role were not re-measured; that needs a full re-run. W1 (the circular oracle), W6 (replicas built from seed data), W9 and W10 are unchanged.
