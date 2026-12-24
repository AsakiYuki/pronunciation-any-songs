import { applyRomanization, detectLanguages, hasRomanization, romanizeLines } from "./romanize.js";

const RETRY_MS = 3000; // the widget may still be starting the engine
const RETRIES = 5;

const cache = new Map(); // lyric text -> romanizeLines result
const cacheKey = (lines) => JSON.stringify(lines.map((l) => [l.text, l.words.map((w) => [w.text, w.words?.map((s) => s.text)])]));

async function withRetry(fn) {
    for (let left = RETRIES; ; left--) {
        try {
            return await fn();
        } catch (err) {
            if (!left) throw err;
            await new Promise((r) => setTimeout(r, RETRY_MS));
        }
    }
}

export function attach(store, onError) {
    async function romanize(answer) {
        const { lyrics, info, songId } = answer;
        const results = await withRetry(() => romanizeLines(lyrics, info.language));
        cache.set(cacheKey(lyrics), results);
        if (!store.lyricStore.includes(answer)) return; // evicted or superseded meanwhile
        store.lyricStore = store.lyricStore.map((a) =>
            a === answer ? { ...a, lyrics: applyRomanization(lyrics, results) } : a);
        // What the store's own requestRefresh does, minus clearing the cache: views re-read the lyrics.
        store.refreshTrackId = songId;
        store.refreshNonce++;
    }

    function process(answer) {
        const { lyrics, info } = answer;
        if (hasRomanization(lyrics) || !detectLanguages(lyrics, info.language).some(Boolean)) return;
        const cached = cache.get(cacheKey(lyrics));
        // Runs before the action stores it, so no refresh is needed (and a provider retry cannot loop).
        if (cached) answer.lyrics = applyRomanization(lyrics, cached);
        else romanize(answer).catch(onError);
    }

    store.$onAction(({ name, args }) => {
        if (name === "addLyrics") process(args[0]);
    });
    for (const answer of store.lyricStore) process(answer);
}

let warned = false;

export default {
    name: "Pronunciation Any Songs",
    identifier: "com.asakiyuki.pronunciation",
    version: "1.0.0",
    pluginKitVersion: "4",
    setup({ Notifications }) {
        const onError = (err) => {
            console.error("[pronunciation]", err);
            if (warned) return;
            warned = true;
            Notifications?.notify({
                type: "warning",
                title: "Pronunciation Any Songs",
                subtitle: "Romanizer not reachable on port 10770. Is the music player widget running with romanization on?",
            });
        };
        const pinia = window.CiderApp.app.config.globalProperties.$pinia;
        const store = pinia._s.get("lyric-store");
        if (store) attach(store, onError);
        else pinia.use(({ store }) => { if (store.$id === "lyric-store") attach(store, onError); });
    },
};
