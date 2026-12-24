import { romanize as romanizeHangul, standardizePronunciation } from "es-hangul";

// Local server run by the com.asakiyuki.kde.musicplayer widget (contents/code/romanizer.mjs). Japanese and Chinese only.
const ENGINE = "http://127.0.0.1:10770/romanize";

const KANA = /[\p{Script=Hiragana}\p{Script=Katakana}]/gu;
const HAN = /\p{Script=Han}/gu;
const HANGUL = /[가-힣]/g;
const count = (s, re) => s.match(re)?.length ?? 0;

// The timed units Cider draws: a word, or its syllables when it has them.
const leaves = (line) => line.words.flatMap((w) => (w.words?.length ? w.words : [w]));

export const hasRomanization = (lines) =>
    lines.some((l) => l.romanization || leaves(l).some((w) => w.romanization));

// info.language is unreliable (NetEase reports Japanese as "zh"), so go by script.
export function detectLanguages(lines, language = "") {
    const all = lines.map((l) => l.text).join("");
    const kana = count(all, KANA);
    const japanese = /^ja/i.test(language) || (kana > 0 && kana >= (kana + count(all, HAN)) * 0.1);
    const cantonese = /^yue|[-_](HK|MO)$/i.test(language); // Mandarin pinyin would be wrong
    return lines.map(({ text, isCredit }) => {
        if (isCredit) return null;
        if (count(text, HANGUL)) return "ko";
        const han = count(text, HAN);
        if (!han && !count(text, KANA)) return null;
        if (japanese || !han) return "ja";
        return cantonese ? null : "zh";
    });
}

const letters = (s) => s.normalize("NFKC").toLowerCase().replace(/[^\p{L}\p{M}\p{N}]/gu, "");
// Latin text needs no romanization of itself.
const unlessSame = (romanized, text) => (romanized && letters(romanized) !== letters(text) ? romanized : undefined);

const lineText = (line) =>
    (line.words.length
        ? line.words.map((w) => (w.words?.length ? w.words : [w]).map((s) => s.text.trim()).join("")).join(" ")
        : line.text
    ).normalize("NFC");

export function hangulSyllables(text) {
    const spoken = standardizePronunciation(text, { hardConversion: false });
    return [...spoken.matchAll(HANGUL)].map(({ 0: c, index }) => {
        const prev = spoken.charCodeAt(index - 1) - 0xac00;
        const afterL = prev >= 0 && prev < 11172 && prev % 28 === 8;
        return afterL ? romanizeHangul(c).replace(/^r/, "l") : romanizeHangul(c);
    });
}

// One reading per character, so word timing cannot cut a word's context (音|乐 is yuè, not lè).
function fillSyllables(line, syllables, re, gap) {
    const filler = () => {
        const next = syllables[Symbol.iterator]();
        return (s) => unlessSame(
            s.normalize("NFC").replace(re, () => gap + next.next().value + gap)
                .replace(/\s+/g, " ").replace(/ (?=[,.!?;:，。！？；：、」』）)])/g, "").trim(), s);
    };
    const source = lineText(line);
    if (count(source, re) !== syllables.length) return null;
    return { line: filler()(source), words: leaves(line).map((w) => w.text).map(filler()) };
}

async function engine(lang, lines) {
    if (!lines.length) return [];
    const res = await fetch(ENGINE, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ lang, lines }),
        signal: AbortSignal.timeout(60000),
    });
    if (!res.ok) throw new Error(`romanizer HTTP ${res.status}`);
    return (await res.json()).lines;
}

const ASCII_END = /[\x21-\x7e]$/;
const ASCII_START = /^[\x21-\x7e]/;
function japaneseRequest(line) {
    const words = leaves(line).map((w) => w.text.trim());
    if (!words.length) return { text: line.text };
    // Spaces between Japanese words would split tokens; the engine adds its own.
    const lastOfWord = line.words.flatMap((w) => (w.words?.length ? w.words.map((_, i) => i === w.words.length - 1) : [true]));
    return { text: line.text, words: words.map((text, i) => ({
        i, text: lastOfWord[i] && ASCII_END.test(text) && ASCII_START.test(words[i + 1] ?? "") ? text + " " : text,
    })) };
}

function japaneseResult(line, out) {
    const words = leaves(line);
    const readings = words.map(() => undefined);
    // Units that split one token come back merged, as the first unit's reading.
    for (const w of out.words ?? []) readings[w.i] = unlessSame(w.text, words[w.i].text);
    return { line: unlessSame(out.text, lineText(line)), words: readings };
}

// -> per line: null, or { line, words } with one reading (or undefined) per timed unit.
export async function romanizeLines(lines, language) {
    const langs = detectLanguages(lines, language);
    const pick = (lang) => lines.filter((_, i) => langs[i] === lang);
    const [ja, zh] = await Promise.all([
        engine("ja", pick("ja").map(japaneseRequest)),
        engine("zh", pick("zh").map((l) => ({ text: lineText(l).match(HAN).join("") }))),
    ]);
    return lines.map((line, i) => {
        if (langs[i] === "ja") return japaneseResult(line, ja.shift());
        if (langs[i] === "zh") return fillSyllables(line, zh.shift().text.split(" "), HAN, " ");
        if (langs[i] === "ko") return fillSyllables(line, hangulSyllables(lineText(line)), HANGUL, "");
        return null;
    });
}

// New objects, because Cider's lyric state is shallow and only notices replaced ones.
export function applyRomanization(lines, results) {
    return lines.map((line, i) => {
        const r = results[i];
        if (!r) return line;
        let n = 0;
        const unit = (w) => ({ ...w, romanization: r.words[n++] });
        return {
            ...line,
            romanization: r.line,
            words: line.words.map((w) => (w.words?.length ? { ...w, words: w.words.map(unit) } : unit(w))),
        };
    });
}
