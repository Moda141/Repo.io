"""How an AI agent's tool call goes through repoio-mcp with the prompt_shield sidecar (ADR-0025).
Request on the top row, response on the bottom row; personal data reaches the model only as tokens.

Writes docs/readme/mcp-shield.svg; render with node docs/readme/render-architecture.js <repo>.
"""
import os
from diagram_style import *  # noqa: F401,F403

W, H = 1600, 700
begin(W, H)

actor(120, 322, 190, "AI agent (LLM)")

group(240, 40, 1000, 640, "repoio-mcp pod", "(AKS · no outbound network · fails closed)", OUTER_FILL, OUTER_LINE, ty=664)

group(270, 80, 260, 540, "prompt_shield", "(sidecar)")
box(290, 130, 220, 90, "Restore tokens", "token → value\ninside the pod")
store(310, 285, 180, 120, "Session vault", "in memory · expires\nnever logged")
box(290, 470, 220, 120, "Detect · tokenize", "Arabic + English PII\nfields and free text\n⟦PHONE_3⟧ · ⟦EMAIL_2⟧")

group(570, 80, 640, 540, "MCP server", "(JDK)")
box(600, 130, 250, 90, "Tool registry", "per-user session\nEntra ID token")
box(930, 130, 250, 90, "Policy check", "OPA: grants · domains\ntools per role")
box(600, 480, 250, 90, "Tool response", "audited: tools, types,\ncounts — no values")
box(930, 480, 250, 90, "Mask", "classified fields ·\nrepository access")

# the rule, in the middle
add(f'<rect x="600" y="262" width="580" height="160" rx="10" fill="#ffffff" stroke="{OUTER_LINE}" stroke-width="1.2" stroke-dasharray="4 4"/>')
text(622, 296, "The rule", 16, 700, anchor="start")
for i, l in enumerate(["Personal data reaches the model only as tokens: the same value,",
                       "the same token for the whole session. Tokens are restored inside",
                       "the pod, only for a user OPA allows. If the shield is down,",
                       "the call fails — never unshielded data."]):
    text(622, 324 + i * 21, l, 14, 400, SUB, anchor="start")

box(1300, 270, 260, 110, "repoio-service", "golden records ·\nrequests · search")
store(1300, 470, 260, 150, "Apache Iceberg", "golden records")

# request (top row)
arrow([(120, 322), (120, 175), (290, 175)], "tool call\n(may hold tokens)", (200, 150))
arrow([(510, 175), (600, 175)])
arrow([(850, 175), (930, 175)])
arrow([(1180, 175), (1430, 175), (1430, 270)], "authorized call", (1305, 165))
arrow([(1430, 380), (1430, 470)], "read", (1460, 430))
# response (bottom row)
arrow([(1300, 360), (1270, 360), (1270, 525), (1180, 525)], "data", (1295, 448))
arrow([(930, 525), (850, 525)])
arrow([(600, 525), (510, 525)])
arrow([(290, 560), (120, 560), (120, 378)], "tokens only", (205, 550))
# vault
arrow([(400, 470), (400, 405)], "store", (432, 444))
arrow([(400, 285), (400, 220)], "look up", (438, 258))

end(os.path.join(os.path.dirname(os.path.abspath(__file__)), "mcp-shield.svg"))
