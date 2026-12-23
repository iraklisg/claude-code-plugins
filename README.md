# claude-code-plugins

Claude Code plugins by Iraklis Georgas, published as the `iraklisg` marketplace.

| Plugin | Version | What it does |
|---|---|---|
| [zen](plugins/zen) | ![zen version](https://img.shields.io/badge/dynamic/json?url=https%3A%2F%2Fraw.githubusercontent.com%2Firaklisg%2Fclaude-code-plugins%2Fmain%2Fplugins%2Fzen%2F.claude-plugin%2Fplugin.json&query=%24.version&label=) | Focused transcript: hides tool noise and diffs, keeps the answer, failures, progress and test results |
| [speak](plugins/speak) | ![speak version](https://img.shields.io/badge/dynamic/json?url=https%3A%2F%2Fraw.githubusercontent.com%2Firaklisg%2Fclaude-code-plugins%2Fmain%2Fplugins%2Fspeak%2F.claude-plugin%2Fplugin.json&query=%24.version&label=) | Pick how Claude writes chat replies: pragmatic ASD-STE100 (clear, simple English), caveman (as short as possible), or off. Replaces `ste` |
| [devtools-lens](plugins/devtools-lens) | ![devtools-lens version](https://img.shields.io/badge/dynamic/json?url=https%3A%2F%2Fraw.githubusercontent.com%2Firaklisg%2Fclaude-code-plugins%2Fmain%2Fplugins%2Fdevtools-lens%2F.claude-plugin%2Fplugin.json&query=%24.version&label=) | A lens on the headless chrome-devtools MCP browser: the pages it visited since your last prompt, above the prompt |
| [chat-view](plugins/chat-view) | ![chat-view version](https://img.shields.io/badge/dynamic/json?url=https%3A%2F%2Fraw.githubusercontent.com%2Firaklisg%2Fclaude-code-plugins%2Fmain%2Fplugins%2Fchat-view%2F.claude-plugin%2Fplugin.json&query=%24.version&label=) | A chat-app transcript: your prompts as bubbles on the right, code in cards, and copy icons on prompts, replies and code |

## Install

At the prompt of a terminal session, install any plugin from the table by name:

```
/plugin install <plugin> --marketplace iraklisg/claude-code-plugins
```

For example, `/plugin install zen --marketplace iraklisg/claude-code-plugins`. Answer `y` to add the marketplace, then pick a scope (user scope loads it in every session). Once the marketplace is added, the others install with `/plugin install <plugin>@iraklisg`.

From a shell:

```
claude plugin marketplace add iraklisg/claude-code-plugins
claude plugin install zen@iraklisg
claude plugin install speak@iraklisg
claude plugin install devtools-lens@iraklisg
claude plugin install chat-view@iraklisg
```

Each plugin has its own version, and an update reaches you when that plugin's version changes. To get updates, turn on auto-update for `iraklisg` under Marketplaces in `/plugin`, or run `claude plugin update <plugin>@iraklisg`.

## Develop

Each plugin is self-contained under `plugins/<name>`, with its own README. To try a working copy, run from its folder:

```
claude --plugin-dir .
claude plugin validate .
claude plugin test .
```

`claude plugin validate .` at the repository root checks the marketplace file.

Release a plugin by bumping `version` in its `.claude-plugin/plugin.json` ([semver](https://semver.org)). Without a bump, nobody gets the change: Claude Code updates a plugin only when its version changes.

## License

MIT, see [LICENSE](LICENSE).
