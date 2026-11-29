"""Use Google's PaperOrchestra (github.com/google-research/paper-orchestra) for two jobs only:

  lit     Outline agent + literature agent: Google-Search-grounded discovery of related work,
          enriched and checked against Semantic Scholar. Output: candidate references.bib,
          citation_map.json and a DRAFT related-work section, for human verification. Nothing is
          copied into the papers automatically.
  review  AgentReview-style automated reviewer (3-review ensemble) on paper/Evolve-journal.pdf.

The section-writing agents are deliberately NOT run: the manuscript stays author-written.

Setup (once): PaperOrchestra cloned at ../paper-orchestra next to this repo, with a Python 3.11
venv in .venv and a .env there containing GEMINI_API_KEY (optional SEMANTIC_SCHOLAR_API_KEY).
Run:   ../paper-orchestra/.venv/bin/python paper/orchestra/run.py lit|review|all
Model: ORCH_MODEL (default gemini-3.1-pro-preview; gemini-2.5-flash works on the free tier).
"""
import json
import os
import sys

HERE = os.path.dirname(os.path.abspath(__file__))
REPO = os.path.abspath(os.path.join(HERE, "..", ".."))
PO = os.environ.get("PAPER_ORCHESTRA_DIR", os.path.abspath(os.path.join(REPO, "..", "paper-orchestra")))
sys.path.insert(0, PO)
os.chdir(PO)  # PaperOrchestra loads its .env relative to its own folder

MODEL = os.environ.get("ORCH_MODEL", "gemini-3.1-pro-preview")
CUTOFF = os.environ.get("ORCH_CUTOFF", "2026-11")
OUT = os.path.join(HERE, "out")
MAT = os.path.join(HERE, "materials")
TPL = os.path.join(HERE, "template")


def lit():
    from methods.agents.outline_agent import OutlineAgent
    from methods.agents.literature_review_agent import HybridLiteratureAgent

    os.makedirs(OUT, exist_ok=True)
    args = dict(
        idea=os.path.join(MAT, "idea_sparse.md"),
        log=os.path.join(MAT, "experimental_log.md"),
        tpl=os.path.join(TPL, "template.tex"),
        guide=os.path.join(TPL, "guidelines.md"),
    )
    outline = os.path.join(OUT, "outline.json")
    OutlineAgent(model_name=MODEL, cutoff_date=CUTOFF).run(
        idea_file=args["idea"], experimental_log_file=args["log"],
        latex_template_file=args["tpl"], conference_guidelines_file=args["guide"],
        output_filepath=outline,
    )
    HybridLiteratureAgent(
        idea_path=args["idea"], experimental_log_path=args["log"],
        latex_template_path=args["tpl"], conference_guidelines_path=args["guide"],
        output_dir=os.path.join(OUT, "literature"), model_name=MODEL, max_workers=3,
    ).run(outline_path=outline, cutoff_date=CUTOFF)
    print(f"\nCandidates for VERIFICATION in {OUT}/literature (references.bib, citation_map.json).")


def review():
    from utils.pdf_utils import load_paper
    from autoraters.agent_review import perform_review_agentreview

    os.makedirs(OUT, exist_ok=True)
    pdf = os.path.join(REPO, "paper", "Evolve-journal.pdf")
    text = load_paper(pdf)
    result = perform_review_agentreview(text, MODEL, num_review_ensemble=3)
    path = os.path.join(OUT, "agent-review.json")
    with open(path, "w") as f:
        json.dump(result, f, indent=2, default=str)
    print(f"\nAutomated review written to {path}")


if __name__ == "__main__":
    job = sys.argv[1] if len(sys.argv) > 1 else "all"
    if job in ("lit", "all"):
        lit()
    if job in ("review", "all"):
        review()
