import { beforeAll, afterAll, expect, test } from "bun:test";
import { createPinia, defineStore, setActivePinia } from "pinia";
import { ref, shallowRef } from "vue";
import { attach } from "../src/plugin.js";
import { applyRomanization, detectLanguages, hangulSyllables, romanizeLines } from "../src/romanize.js";

const L = (text, words = []) => ({ text, words, start: 0, end: 1 });
const W = (...units) => (units.length === 1 ? { text: units[0], words: [] } : { text: units.join(""), words: units.map((text) => ({ text, words: [] })) });

// Fake engine: ja echoes "<text>~", zh returns one syllable per character.
const realFetch = globalThis.fetch;
let calls = 0;
beforeAll(() => {
    globalThis.fetch = async (_url, { body }) => {
        calls++;
        const { lang, lines } = JSON.parse(body);
        return Response.json({ lines: lines.map((l) => lang === "zh"
            ? { text: [...l.text].map((c) => ({ 音: "yīn", 乐: "yuè" })[c] ?? "x").join(" ") }
            : { text: "roma " + l.text, words: l.words?.map((w) => ({ ...w, text: "r" + w.i })) }) });
    };
});
afterAll(() => { globalThis.fetch = realFetch; });

test("language by script, not by the provider's tag", () => {
    expect(detectLanguages([L("時既に遅くて"), L("命"), L("Hello"), L("")], "zh")).toEqual(["ja", "ja", null, null]);
    expect(detectLanguages([L("音乐很好听"), L("사랑해")], "en")).toEqual(["zh", "ko"]);
    expect(detectLanguages([L("我愛你")], "yue")).toEqual([null]);
});

test("korean sound changes", () => {
    const ko = (s) => hangulSyllables(s).join("");
    expect(ko("같이")).toBe("gachi");
    expect(ko("독립")).toBe("dongnip");
    expect(ko("신라")).toBe("silla");
    expect(ko("몰라")).toBe("molla");
});

test("word timing: one reading per unit, latin units left alone", async () => {
    const lines = [L("音乐 baby", [W("音", "乐"), W("baby")]), L("몰라 baby", [W("몰", "라"), W("baby")])];
    const [zh, ko] = applyRomanization(lines, await romanizeLines(lines, "zh"));
    expect(zh.romanization).toBe("yīn yuè baby");
    expect(zh.words[0].words.map((w) => w.romanization)).toEqual(["yīn", "yuè"]);
    expect(zh.words[1].romanization).toBeUndefined();
    expect(ko.romanization).toBe("molla baby");
    expect(ko.words[0].words.map((w) => w.romanization)).toEqual(["mol", "la"]);
});

test("store: fills in missing romanization once, keeps existing", async () => {
    setActivePinia(createPinia());
    const store = defineStore("lyric-store", () => {
        const lyricStore = shallowRef([]), refreshNonce = ref(0), refreshTrackId = ref(null);
        return { lyricStore, refreshNonce, refreshTrackId, addLyrics: (a) => { lyricStore.value = [...lyricStore.value, a]; } };
    })();
    attach(store, (e) => { throw e; });
    const answer = () => ({ songId: "1", info: { language: "ja" }, lyrics: [L("眠れない夜")] });

    store.addLyrics(answer());
    await Bun.sleep(20);
    expect(store.lyricStore[0].lyrics[0].romanization).toBe("roma 眠れない夜");
    expect([store.refreshNonce, store.refreshTrackId]).toEqual([1, "1"]);

    const before = calls;
    store.addLyrics(answer()); // cached: romanized before it is stored, no refresh loop
    expect(store.lyricStore[1].lyrics[0].romanization).toBe("roma 眠れない夜");
    store.addLyrics({ ...answer(), lyrics: [{ ...L("眠れない夜"), romanization: "official" }] });
    await Bun.sleep(20);
    expect(store.lyricStore[2].lyrics[0].romanization).toBe("official");
    expect([store.refreshNonce, calls]).toEqual([1, before]);
});
