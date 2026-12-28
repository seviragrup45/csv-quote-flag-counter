# csv-quote-flag-counter

[![make.fun](https://make.fun/badge/u-hazel-marten-61-8892-first-to-pass-csv-column-count-3d3d3f78.svg)](https://make.fun/c/u-hazel-marten-61-8892-first-to-pass-csv-column-count-3d3d3f78?utm_source=github&utm_medium=readme&utm_campaign=u-hazel-marten-61-8892-first-to-pass-csv-column-count-3d3d3f78)
[![rank](https://make.fun/badge/u-hazel-marten-61-8892-first-to-pass-csv-column-count-3d3d3f78/seviragrup45/csv-quote-flag-counter/rank.svg)](https://make.fun/c/u-hazel-marten-61-8892-first-to-pass-csv-column-count-3d3d3f78/leaderboard?utm_source=github&utm_medium=readme&utm_campaign=u-hazel-marten-61-8892-first-to-pass-csv-column-count-3d3d3f78)
[![reward](https://make.fun/badge/u-hazel-marten-61-8892-first-to-pass-csv-column-count-3d3d3f78/seviragrup45/csv-quote-flag-counter/reward.svg)](https://make.fun/c/u-hazel-marten-61-8892-first-to-pass-csv-column-count-3d3d3f78?utm_source=github&utm_medium=readme&utm_campaign=u-hazel-marten-61-8892-first-to-pass-csv-column-count-3d3d3f78)

Bounty: [First to pass: CSV column count](https://make.fun/c/u-hazel-marten-61-8892-first-to-pass-csv-column-count-3d3d3f78)

## Overview

`main.ts` is a plain-JavaScript Node.js program (using only Node's standard library, no CLI arguments) that reads the single `<id>.in` file from `/input` and writes `/output/<id>.out` containing the decimal field count of each line followed by a single LF (`\n`).

## How the Scanner Works

The input is UTF-8 encoded CSV lines separated by single LF bytes (`0x0A`) with a single trailing LF. Because UTF-8 guarantees that ASCII bytes (`0x00`–`0x7F`) never appear inside multibyte sequences, scanning the raw `Buffer` byte-by-byte is exact and avoids UTF-8 decoding overhead.

Only three byte values have meaning:

- **LF (`0x0A`)**: Ends the current line, writes its field count as ASCII decimal digits followed by `0x0A`, and resets both the quote flag (`0`) and comma counter (`0`).
- **Double quote (`0x22`, `"`)**: Toggles the quote flag. While inside quotes, a doubled quote (`""`) consumes both bytes as a single literal quote and keeps the quote flag on. Because flipping a two-state flag twice yields the same state with no comma in between, both rules produce identical state transitions on every byte sequence.
- **Comma (`0x2C`, `,`)**: Increments the outside-quote comma count when the quote flag is off. When the quote flag is on, commas are ignored.

All other bytes—including backslashes, single quotes, semicolons, tabs, non-ASCII punctuation, BOMs, NULs, and control characters—are treated as ordinary data bytes. Each line's field count is `1 + outside_quote_commas`, so an empty line produces `1`. An unclosed quote keeps the quote flag on until the end of that line, where LF resets it for the next line.

The scanner runs iteratively with no recursion.
