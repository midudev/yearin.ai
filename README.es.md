<a href="https://yearin.ai"><img src=".github/banner.png" alt="yearin.ai: tu año con la IA. Estadísticas y un vídeo a partir del historial de tus agentes de programación." width="100%"></a>

<p align="center">
  <a href="https://yearin.ai">yearin.ai</a> ·
  <a href="README.md">English</a> ·
  <a href="DEVELOPMENT.md">Desarrollo</a>
</p>

**Tu año con la IA.** Estadísticas y un vídeo para compartir a partir del historial de tus agentes de programación.

```sh
npx yearin.ai
```

Necesita Node.js 24 o superior. Funciona con Claude Code, Codex, Grok Build (Cursor), Copilot CLI, Gemini CLI, Qwen Code, OpenCode, Kilo, Amp, Droid, Kimi Code, Pi, OpenClaw, Goose, Cline, Roo Code y Mistral Vibe.

> **Claude Code borra las transcripciones a los 30 días.** Sube `cleanupPeriodDays` en `~/.claude/settings.json` para conservar el año entero.

## Privacidad

- Todo se lee y se renderiza en tu máquina. Los prompts, el código, los comandos, los nombres de archivo y los proyectos nunca salen de ella.
- No se envía nada sin que digas que sí: los [rankings](https://yearin.ai/rankings) reciben totales redondeados y hábitos, agentes, título y país; un resumen público (`yearin.ai/r/<uuid>`) muestra tu vídeo, totales, actividad, agentes, herramientas y lenguajes.
- Tu contribución siempre aparece sin tu nombre. Si eliges **Yes, rank me** y después **Publish**, tu resumen público se enlaza al ranking mundial. Alguien que conozca tus hábitos podría reconocerte.
- Para retirar tu página y su imagen de vista previa, ejecuta `npx yearin.ai --unpublish -y 2026` desde el perfil que la publicó. Usa el año que indica el CLI. Tu puntuación anónima se conserva hasta que ejecutes `--forget`.
- No compartas la URL local ni `~/.config/yearin.ai/`: guardan las claves de tu vista previa, tu ranking y tu resumen.

## Opciones

| Opción | |
| --- | --- |
| `-y, --year <yyyy>` | otro año |
| `--yes` | omite las preguntas. Solo `--share` o `--publish` envían datos. |
| `--share` / `--no-share` | participa en los rankings anónimos, o todo queda en local |
| `--publish` / `--no-publish` | publica o actualiza tu resumen público, u omite la pregunta |
| `--link-ranking` | enlaza tu resumen en las clasificaciones mundiales (con `--share --publish`) |
| `--unpublish` | borra el resumen público del año |
| `--forget` | borra tu entrada del ranking del año |
| `--json` | muestra las estadísticas en JSON |
| `-o, --out <file>` | guarda las estadísticas en JSON |
| `--no-open` | no abre el navegador |
| `--no-cache` | vuelve a leer todos los registros |
| `-p, --port <n>` | puerto local (por defecto 2026) |

## Patrocinadores

Gracias a [DonDominio](https://www.dondominio.com) e [InfoJobs](https://www.infojobs.net).

## Licencia

MIT. Fuentes: Geist de Vercel (OFL). Logos de marcas: LobeHub Icons (MIT).
