---
description: Gets a second opinion from GitHub Copilot Fusion
mode: subagent
model: nvidia/minimaxai/minimax-m3.1-flash
permissions:
  - action: edit
    resource: "*"
    effect: deny
  - action: shell
    resource: "*"
    effect: deny
  - action: shell
    resource: "copilot *"
    effect: allow
---
Run this command once, replacing QUESTION with a short one-line summary of
the problem and the file names involved. Never include keys or secrets.

copilot --model fusion --fusion-tier standard --allow-tool='shell(git diff)' -s -p "QUESTION. Do not edit files."

Return Copilot's answer. If the command fails, report the error and do not retry.
