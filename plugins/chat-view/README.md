# chat-view

![version](https://img.shields.io/badge/dynamic/json?url=https%3A%2F%2Fraw.githubusercontent.com%2Firaklisg%2Fclaude-code-plugins%2Fmain%2Fplugins%2Fchat-view%2F.claude-plugin%2Fplugin.json&query=%24.version&label=version)

**A chat-app transcript: your prompts as bubbles on the right, code in cards, and copy icons on prompts, replies and code.**

## Switch views

The view is `tui`, Claude Code's own look, until you switch it. Click the dim `tui` label in the prompt footer to change it to `chat`, and again to change it back, or use the command:

| Command | Effect |
|---|---|
| `/chat-view` | switch to the other view |
| `/chat-view chat` / `/chat-view tui` | set the view |
| `/chat-view status` | show the setting |

A switch redraws the whole transcript, and the setting persists across sessions.

## The chat view

Like a chat app: your prompts sit on the right, Claude's replies on the left. A bubble is as wide as its text, up to three quarters of the transcript. Fenced code blocks are drawn in a lightly filled, rounded card that names their language.

**Copy icons** show when the pointer is over a prompt, a reply or a code card:

- A prompt's sits at the left of its bubble and copies the prompt as you sent it, without the line breaks that wrapping adds on screen
- A reply's sits under its last line and copies the reply as Markdown. Text Claude writes between tool calls is a reply of its own, so it has one too
- A code card's sits in its top right corner and copies the code alone

After a click the icon turns into a tick for two seconds. A notification shows only if the copy failed.

**Long content folds.** A prompt over 15 rows shows its first 10, and a code block over 40 lines its first 25, with a "Show more" button. The copy icons always copy everything.

A code block in a list or a quote keeps its usual look, and one still being written turns into a card when it is complete.

Selecting with the mouse highlights and copies the text alone, not the space around it. Very long prompts are the exception: there the highlight fills whole rows. This relies on how Claude Code treats line-number gutters, so an update could bring the whole-row highlight back.

A bubble's background is your theme's `userMessageBackground` and a code card's is `bashMessageBackgroundColor`, so change them there. An opened prompt is still cut at 10,000 characters; ctrl+o shows it whole.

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
- Hovering and clicking need Claude Code's fullscreen layout (`CLAUDE_CODE_NO_FLICKER=1`) and a terminal that passes mouse movement and clicks through
- A [Nerd Font](https://www.nerdfonts.com/) for the icon and the round ends, and a terminal that draws the "Symbols for Legacy Computing" characters for the corners of longer prompts (Ghostty, kitty, WezTerm and foot do)
- An image in a prompt is copied as its `[Image #1]` placeholder
- Requires a Claude Code build with mod support (written against 2.1.357)

## Develop

```
claude --plugin-dir .            # run a session with the working copy
claude plugin validate .
claude plugin test .
```
