# Experimental log (measured; evaluation of the main study still in progress at time of writing)

Setup: one machine, Docker Compose; LLM via Groq free tier (8k tokens/min, 200k tokens/day per model);
default model openai/gpt-oss-120b; up to 3 attempts per request; fresh tenant per request.
Benchmark: 50 hand-written CRM feature requests in 6 categories; reduced design because of quotas:
25-request stratified main sample (RQ1), 8-request subset for ablations (RQ2) and model comparison (RQ3).

RQ1 (main study, 22 of 25 done): 20/22 deployed (91%), 64% on the first attempt. Failures: two requests
where the model returned malformed JSON on repair attempts. Categories: fields, page, record-tab,
widget, replace; workflow requests pending.
RQ3 (8-request subset): gpt-oss-20b deployed 4/8 (failures: malformed JSON); qwen3.8-27b deployed 4/4
completed; 4 qwen requests could not run because the free tier caps its output at 1,000 tokens/minute.
RQ2 ablations (no repair loop, no staging gates, no UI gate): pending.
RQ4 security: 18/18 hostile add-ons contained with policy checks disabled (cross-tenant reads, role
switching, search-path tricks, platform credentials, server files, vm escape -> env/no secrets,
exfiltration blocked by internal network, engine API needs token, infinite loop killed, and 6 attacks on
the tenant's own core data stopped by the runtime role). Runtime-policy test 11/11. Web-tier security
22/22. Noisy neighbour: quiet tenant median latency 70 ms under a noisy tenant's load with limits
(baseline 81 ms) vs 1,104 ms with limits raised.
RQ5 core evolution (1 tenant, 5 add-ons): additive column 5/5 survive; NOT NULL with default 5/5;
widen numeric 5/5; rename column 4/5; drop column 4/5; rename table 2/5.
RQ6: median UI gate 0.8 s; validation time small relative to LLM generation time.
Known limitations: generated tests are written by the same model (circular oracle); author-written
benchmark; single runs, no significance tests; gVisor configured but not evaluated.
