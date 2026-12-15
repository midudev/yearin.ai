<a href="https://yearin.ai"><img src=".github/banner.png" alt="yearin.ai: your year in AI. Stats and a video from your coding agents' history." width="100%"></a>

<p align="center">
  <a href="https://yearin.ai">yearin.ai</a> ·
  <a href="README.es.md">Español</a> ·
  <a href="DEVELOPMENT.md">Development</a>
</p>

**Your year in AI.** Stats and a shareable video from your coding agents' history.

```sh
npx yearin.ai
```

Requires Node.js 24+. Works with Claude Code, Codex, Grok Build (Cursor), Copilot CLI, Gemini CLI, Qwen Code, OpenCode, Kilo, Amp, Droid, Kimi Code, Pi, OpenClaw, Goose, Cline, Roo Code and Mistral Vibe.

> **Claude Code deletes transcripts after 30 days.** Raise `cleanupPeriodDays` in `~/.claude/settings.json` to keep the whole year.

## Privacy

- Everything is read and rendered on your machine. Prompts, code, commands, file names and projects never leave it.
- Nothing is sent unless you say yes: [rankings](https://yearin.ai/rankings) get rounded totals and habits, agents, title and country; a public recap (`yearin.ai/r/<uuid>`) shows your video, totals, activity, agents, tools and languages.
- Your name stays private. Choosing **Yes, rank me** and then **Publish** links your public recap to the world rankings. Someone who knows your activity may recognize it.
- To take down your page and preview image, run `npx yearin.ai --unpublish -y 2026` from the profile that published it. Use the year shown in the CLI. Your anonymous ranking stays until you run `--forget`.
- Don't share the local URL or `~/.config/yearin.ai/`: they hold the keys to your preview, ranking and recap.

## Options

| Flag | |
| --- | --- |
| `-y, --year <yyyy>` | another year |
| `--yes` | skip questions. Only `--share` or `--publish` send data. |
| `--share` / `--no-share` | join the anonymous rankings, or keep everything local |
| `--publish` / `--no-publish` | publish or update your public recap, or skip the question |
| `--link-ranking` | list your recap on the world boards (with `--share --publish`) |
| `--unpublish` | delete the public recap for the year |
| `--forget` | delete your ranking for the year |
| `--json` | print the stats as JSON |
| `-o, --out <file>` | save the stats JSON |
| `--no-open` | don't open the browser |
| `--no-cache` | re-read every log |
| `-p, --port <n>` | local port (default 2026) |

## Sponsors

Thanks to [DonDominio](https://www.dondominio.com) and [InfoJobs](https://www.infojobs.net).

## License

MIT. Fonts: Geist by Vercel (OFL). Brand marks: LobeHub Icons (MIT).
