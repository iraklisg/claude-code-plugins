# chat-view

![version](https://img.shields.io/badge/dynamic/json?url=https%3A%2F%2Fraw.githubusercontent.com%2Firaklisg%2Fclaude-code-plugins%2Fmain%2Fplugins%2Fchat-view%2F.claude-plugin%2Fplugin.json&query=%24.version&label=version)

**A chat-app transcript: your prompts as bubbles on the right, code in cards, and copy icons on prompts, replies and code.**

Like a chat app: your prompts sit on the right, Claude's replies on the left. A bubble is as wide as its text, up to three quarters of the transcript. Click the copy icon in its top right corner to copy the prompt as you sent it, without the line breaks that wrapping adds on screen.

Claude's replies get a copy icon under their last line, which copies the reply as Markdown. Text Claude writes between tool calls is a reply of its own, so it gets one too. Fenced code blocks are drawn in a rounded card, with an icon that copies the code alone. A block in a list or a quote keeps its usual look, and one still being written turns into a card when it is complete.

Selecting with the mouse highlights and copies the text alone, not the space around it. Very long prompts are the exception: there the highlight fills whole rows. This relies on how Claude Code treats line-number gutters, so an update could bring the whole-row highlight back.

The background is your theme's `userMessageBackground`, so change it there. Prompts over 10,000 characters are cut in the bubble; ctrl+o shows them whole, and the icon always copies all of it.

## Install

At the prompt of a terminal session:

```
/plugin install chat-view --marketplace iraklisg/claude-code-plugins
```

From a shell:

```
claude plugin marketplace add iraklisg/claude-code-plugins
claude plugin install chat-view@iraklisg
```

Update with `claude plugin update chat-view@iraklisg`. Turn it off with `/plugin`.

## Requirements and limits

- The terminal only: other surfaces keep their own look
- Clicking needs Claude Code's fullscreen layout (`CLAUDE_CODE_NO_FLICKER=1`) and a terminal that passes mouse clicks through
- A [Nerd Font](https://www.nerdfonts.com/) for the icon and the round ends, and a terminal that draws the "Symbols for Legacy Computing" characters for the corners of longer prompts (Ghostty, kitty, WezTerm and foot do)
- An image in a prompt is copied as its `[Image #1]` placeholder
- Requires a Claude Code build with mod support (written against 2.1.357)

## Develop

```
claude --plugin-dir .            # run a session with the working copy
claude plugin validate .
claude plugin test .
```
