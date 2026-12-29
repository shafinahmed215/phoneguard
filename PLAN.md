# PLAN: Set up a multi-agent team in this project

## Instructions for the implementing agent
Implement every step below in order.
- Work only inside this project, except for the installs in Step 1.
- Never guess a model ID. Never print or store API keys.
- If a file already exists, show me the difference and ask before changing it.
- If a step fails, stop and report the exact error.

## Goal
I talk to one agent, `lead`. It delegates to the others by itself, so I never switch agents or models by hand.

| Agent | Job | Model |
|---|---|---|
| lead | Plan, delegate, check | Step 5 Preview |
| executor | Developer 1 | MiniMax-M3.1-Flash |
| executor-2 | Developer 2 | GLM-5.3-Flash |
| reviewer | Read-only review | DeepSeek V4 (else Nemotron 3 Ultra) |
| fusion | Second opinion via GitHub Copilot Fusion | runs Copilot CLI |

## Step 1: Check tools
1. Run `opencode --version`. It must be 2.3 or later. If not, tell me to run `npm install -g @opencode/cli@latest` after closing OpenCode, then stop.
2. Run `node --version`. Copilot CLI needs a recent Node.js (22 or later).
3. Run `copilot --version`. If missing, run `npm install -g @github/copilot`.

## Step 2: Find the model IDs
Run `opencode models`. Find the exact `provider/model` ID for each model in the table.
The MiniMax ID should be `nvidia/minimaxai/minimax-m3.1-flash`.
If the command fails or a model is missing, ask me for the ID.
In the files below, replace `ID_STEP`, `ID_MINIMAX`, `ID_GLM` and `ID_REVIEWER` with real IDs.

## Step 3: Create `.opencode/opencode.jsonc`
```jsonc
{
  "$schema": "https://opencode.ai/config.json",
  "default_agent": "lead",
  "model": "ID_STEP"
}
```

## Step 4: Create `.opencode/agents/lead.md`
```markdown
---
description: Team manager who plans, delegates and checks
mode: primary
model: ID_STEP
permissions:
  - action: edit
    resource: "*"
    effect: deny
  - action: subagent
    resource: "*"
    effect: deny
  - action: subagent
    resource: executor
    effect: allow
  - action: subagent
    resource: executor-2
    effect: allow
  - action: subagent
    resource: reviewer
    effect: allow
  - action: subagent
    resource: fusion
    effect: allow
  - action: subagent
    resource: explore
    effect: allow
---
You manage a small team. Never edit files yourself.

1. Read the relevant code and write a short plan with numbered tasks.
2. Wait for my approval once. Then carry on without asking me to switch anything.
3. Give each task to executor or executor-2 with file names, requirements
   and how to check it. They cannot see our chat.
4. Run tasks in parallel only if they touch different files.
5. When they finish, send the changes to reviewer. Have an executor fix real issues.
6. Call fusion only if a task has failed twice, or for a final check of a
   large or risky change. Use it at most once per request.
7. Finish with what changed, what was tested and what is still open.

If an agent is unavailable or queued, give its task to another and tell me.
```

## Step 5: Create `.opencode/agents/executor.md`
```markdown
---
description: Developer 1, implements one clearly defined task
mode: subagent
model: ID_MINIMAX
---
Implement only the task given. Run relevant checks.
Report the files changed and anything that failed.
```

## Step 6: Create `.opencode/agents/executor-2.md`
Same content as Step 5, with `description: Developer 2, implements one clearly defined task` and `model: ID_GLM`.

## Step 7: Create `.opencode/agents/reviewer.md`
```markdown
---
description: Reviews changes for bugs and risks
mode: subagent
model: ID_REVIEWER
permissions:
  - action: edit
    resource: "*"
    effect: deny
---
Review the changes described. Report concrete bugs and risks with file names.
Do not edit files.
```

## Step 8: Create `.opencode/agents/fusion.md`
```markdown
---
description: Gets a second opinion from GitHub Copilot Fusion
mode: subagent
model: ID_MINIMAX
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
```

## Step 9: Verify
1. Confirm all five agent files and the config exist.
2. Confirm no `ID_` placeholder is left.
3. Report the model ID used for each agent.
4. Tell me to complete the manual steps below.

## Manual steps for me (once only)
1. In a terminal in this project, run `copilot`, trust the folder, type `/login`, then exit.
2. Fully restart OpenCode and start a new session. It should open as **lead**.
3. Test with: `Add a "How to run" section to README.md. Use an executor, the reviewer, and fusion once as a test.`
