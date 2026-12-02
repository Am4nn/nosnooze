# content/thoughts.json

Starter library of "daily thoughts": one short line shown for about 12 seconds the first time you stand at your desk each morning.

## Verification rule

Every line from a book must be an exact substring of a public-domain source text that was actually fetched (Project Gutenberg or Wikisource). No writing, paraphrasing or "improving". Only typographic quotes, apostrophes and dashes are straightened to ASCII and whitespace is collapsed. If a line cannot be matched exactly, it is dropped. At most 25 words, one complete sentence, no ellipsis, calm and morning-appropriate.

## Fields

| field | meaning |
|---|---|
| `id` | unique kebab-case slug |
| `text` | the exact line |
| `author` | e.g. "Marcus Aurelius"; your own lines use "You" or `null` |
| `work` | title of the source work |
| `translator` | translator name, or `null` |
| `locator` | book/letter/chapter/section, as precise as the source allows |
| `source` | URL of the fetched text; `null` for your own lines |
| `verified` | date the line was matched against the source (YYYY-MM-DD) |

## Adding a line

Append an object with all fields above. For a classic, fetch the text, confirm the line appears verbatim, then record the URL and today's date. For your own line, set `author` to "You" (or `null`), `source` to `null`, and `verified` to the date added.
