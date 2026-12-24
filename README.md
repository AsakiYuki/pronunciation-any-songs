# Pronunciation Any Songs

A [Cider](https://cider.sh) plugin that adds pronunciation to Japanese, Chinese and Korean lyrics that have none.

| Lyrics | Added pronunciation |
| --- | --- |
| 眠れない 夜 | nemurenai yoru |
| 音乐长大了 | yīn yuè zhǎng dà le |
| 사랑해 | saranghae |

It fills in Cider's own pronunciation field, so the text appears in the normal lyrics view and follows the **Show pronunciation** setting. Lyrics that already have pronunciation from Apple Music or the community are left alone.

## Requirements

- Cider with plugin support (written against 4.1.0 on Linux).
- For Japanese and Chinese: a romanizer server on `127.0.0.1:10770` (see below). Korean works without it.

## Install

Copy `plugin/plugin.yml` and `plugin/plugin.js` into a `com.asakiyuki.pronunciation` folder in Cider's plugins directory. On Linux:

```sh
mkdir -p ~/.config/cider/plugins/com.asakiyuki.pronunciation
cp plugin/plugin.yml plugin/plugin.js ~/.config/cider/plugins/com.asakiyuki.pronunciation/
```

Then turn it on in **Settings → Extensions → Plugins**, and make sure **Show pronunciation** is on in the lyrics settings.

## Romanizer server

Japanese and Chinese use the server bundled with the `com.asakiyuki.kde.musicplayer` KDE widget (`contents/code/romanizer.mjs`, built on kuroshiro and pinyin-pro). It runs while the widget is connected to Cider with lyrics and romanization enabled. It is not part of this repo.

Any server that answers the same request works:

```
POST http://127.0.0.1:10770/romanize
Content-Type: application/json

{ "lang": "ja", "lines": [{ "text": "眠れない夜" }] }
→ { "lines": [{ "text": "nemurenai yoru" }] }
```

- `lang` is `ja` or `zh`. For `zh`, return one space-separated syllable per character.
- Word-timed Japanese lines also carry `words: [{ "i": 0, "text": "…" }]`. Return `words` with the same `i` and the reading as `text`; words that form one token may be merged into the first.

If the server cannot be reached, the plugin retries for about 15 seconds, then shows one notification.

## Limitations

- Readings are automatic, so kanji sung with an unusual reading can be wrong.
- Cantonese lyrics are skipped, since Mandarin pinyin would be wrong for them.
- A community lyrics version picked by hand from Cider's list is not romanized.
- The plugin relies on Cider's internal lyrics store, so a Cider update can break it.

## Development

Needs [Bun](https://bun.sh).

```sh
bun install
bun run test
bun run build    # writes plugin/plugin.js
bun run deploy   # builds and copies into ~/.config/cider/plugins
```

`src/plugin.js` hooks Cider's lyrics store; `src/romanize.js` detects the language and maps readings onto lines and words.

## License

[MIT](LICENSE). The built plugin bundles es-hangul, also MIT ([notice](THIRD_PARTY_LICENSES)).
