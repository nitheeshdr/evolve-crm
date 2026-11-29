# Demo video script (2–3 minutes)

Record at 1440×900, Light theme, browser zoom 100%. Use two browser profiles for the two tenants.
Have `tests/results/summary.md` and one architecture diagram ready as slides.

| Time | Screen | Voice-over |
|---|---|---|
| 0:00–0:15 | Title slide: "Evolve CRM: a SaaS that changes itself, per customer" | "Multi-tenant SaaS gives every customer the same product. What if each customer could reshape their own copy, safely, just by asking?" |
| 0:15–0:35 | Sign up → create workspace "Menon Traders" → dashboard | "This is a full CRM: contacts, deals pipeline, quotes with GST, tickets with SLAs, reports. Every workspace gets its own isolated database schema." |
| 0:35–0:50 | Drag a deal to Won on the board; open Reports | "It works as a normal CRM out of the box." |
| 0:50–1:30 | Evolve Studio → type "Add a tab on each company listing its GST filings…" → watch progress steps | "Now the customer asks for something the product doesn't have. The AI designs a database change, backend and UI, then tests them on a private copy of this workspace's data: the core CRM must keep working, their earlier add-ons must keep working, and the new feature's tests must pass." |
| 1:30–1:50 | Open a company → new "GST filings" tab → add a filing | "It's live, but only here." |
| 1:50–2:05 | Second browser: tenant "Globex" → same company page has no tab | "Another customer on the same platform sees nothing. Their data and code are fully separate." |
| 2:05–2:20 | Studio → roll back to v1 / disable | "Every change is versioned and can be rolled back instantly." |
| 2:20–2:40 | Slide: architecture diagram + isolation layers | "Generated code never runs in the app: it runs in a sandbox with no secrets and no internet, logged in as that tenant's own database role. We attacked it with 12 hostile add-ons, and all were contained." |
| 2:40–3:00 | Slide: results table (success rate, ablations, core-upgrade survival) | "Across 50 realistic requests we measure success, the value of the repair loop and staging gates, and whether add-ons survive upgrades of the core. Code and benchmark are open source." |
