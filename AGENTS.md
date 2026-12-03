<!-- BEGIN AgentFence safety section -->
## AgentFence Safety

- Treat `.agentignore` as the source of truth for files AI agents should not read, edit, summarize, or upload.
- Run `agentfence sync` after changing `.agentignore` so tool-specific ignore files stay aligned.
- Run `agentfence scan` before handing this repository to an AI coding agent.
- Do not expose secrets, credentials, private keys, cookies, local databases, or cloud account files to AI agents.
<!-- END AgentFence safety section -->
