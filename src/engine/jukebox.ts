import { audioEngine } from './audio.ts';

const BGM_BASE_PATH = 'assets/audio/backgroundMusic';
const MENU_LEVEL = 0.42;
const SNIPPET_LEVEL = 0.68;

const BGM_TRACKS: readonly string[] = [
    'batchbug-better-day.mp3',
    'liqwyd-let-go.mp3',
    'roa-music-skywish.mp3',
    'tubebackr-get-away.mp3',
    './songs/massive-vtemo/audio.mp3', // same track as the playable song, kept once to avoid a 5 MB duplicate
];

export interface JukeboxSong {
    id: string;
    audio?: string | null;
    previewStart?: number | string | null;
    previewDuration?: number | string | null;
}

type Mode = 'idle' | 'menu' | 'snippet';

const finiteOr = (value: unknown, fallback: number): number => {
    const num = Number(value);
    return Number.isFinite(num) ? num : fallback;
};

const errorMessage = (err: unknown): string => (err instanceof Error ? err.message : String(err));

class Jukebox {
    private tracks: string[] = [];
    private failed = new Set<string>();
    private lastIndex = -1;
    private seq = 0;
    private mode: Mode = 'idle';
    private snippetId: string | null = null;
    private suspended = false;

    constructor(tracks: readonly string[] = BGM_TRACKS) {
        this.setTracks(tracks);
    }

    get snippetActive(): boolean {
        return this.mode === 'snippet';
    }

    setTracks(tracks: readonly string[]): void {
        this.failed.clear();
        this.tracks = Array.from(
            new Set(
                tracks
                    .map((entry) => this.normalizeUrl(entry))
                    .filter((url): url is string => Boolean(url)),
            ),
        );
    }

    private normalizeUrl(entry: string | null | undefined): string | null {
        if (!entry) return null;
        if (/^(\.\/|\.\.\/|\/|https?:\/\/|app:\/\/|file:\/\/)/.test(entry)) return entry;
        const clean = entry.replace(/^\/+/, '');
        return clean.startsWith(`${BGM_BASE_PATH}/`) ? clean : `${BGM_BASE_PATH}/${clean}`;
    }

    private pickIndex(count: number): number {
        if (count <= 0) return -1;
        if (count === 1) return 0;
        let next = Math.floor(Math.random() * count);
        if (next === this.lastIndex) {
            next = (next + 1 + Math.floor(Math.random() * (count - 1))) % count;
        }
        return next;
    }

    startMenu(): void {
        if (this.suspended || this.mode === 'menu') return;
        void this.playMenuTrack(++this.seq);
    }

    private async playMenuTrack(seq: number): Promise<void> {
        const available = this.tracks.filter((url) => !this.failed.has(url));
        if (!available.length) {
            this.mode = 'idle';
            return;
        }

        this.mode = 'menu';
        this.snippetId = null;

        const index = this.pickIndex(available.length);
        this.lastIndex = index;
        const url = available[index]!;

        try {
            const buffer = await audioEngine.loadBuffer(url);
            if (seq !== this.seq) return;

            audioEngine.music.play({
                buffer,
                level: MENU_LEVEL,
                fadeIn: 0.5,
                loop: available.length === 1,
                onEnded: () => {
                    if (seq === this.seq && this.mode === 'menu') void this.playMenuTrack(seq);
                },
            });
        } catch (err) {
            if (seq !== this.seq) return;
            console.warn('Could not load menu track:', url, errorMessage(err));
            this.failed.add(url);
            void this.playMenuTrack(seq);
        }
    }

    async playSnippet(song: JukeboxSong | null | undefined): Promise<void> {
        if (this.suspended) return;
        if (!song?.audio) {
            this.stopSnippet({ restoreMenu: true });
            return;
        }
        if (this.mode === 'snippet' && this.snippetId === song.id) return;

        const seq = ++this.seq;
        this.mode = 'snippet';
        this.snippetId = song.id;
        audioEngine.music.stop({ fade: 0.15 });

        try {
            const buffer = await audioEngine.loadBuffer(`songs/${song.id}/${song.audio}`);
            if (seq !== this.seq) return;

            const startSec = finiteOr(song.previewStart, 25);
            const durSec = finiteOr(song.previewDuration, 24);
            const safeStart = Math.min(startSec, Math.max(0, buffer.duration - 6));
            const safeEnd = Math.min(buffer.duration - 0.1, safeStart + Math.max(6, durSec));

            audioEngine.music.play({
                buffer,
                offset: safeStart,
                loop: { start: safeStart, end: safeEnd },
                level: SNIPPET_LEVEL,
                fadeIn: 0.45,
            });
        } catch (err) {
            if (seq !== this.seq) return;
            console.warn('Could not play song snippet:', errorMessage(err));
            this.stopSnippet({ restoreMenu: true });
        }
    }

    stopSnippet({ restoreMenu = false }: { restoreMenu?: boolean } = {}): void {
        if (this.mode !== 'snippet') {
            if (restoreMenu) this.startMenu();
            return;
        }

        this.seq++;
        audioEngine.music.stop({ fade: 0.2 });
        this.mode = 'idle';
        this.snippetId = null;
        if (restoreMenu) this.startMenu();
    }

    suspend(): void {
        this.suspended = true;
        this.seq++;
        this.mode = 'idle';
        this.snippetId = null;
        audioEngine.music.stop();
    }

    resume(screenName: string, song?: JukeboxSong | null): void {
        this.suspended = false;
        if (screenName === 'songs' && song) void this.playSnippet(song);
        else this.startMenu();
    }
}

export const jukebox = new Jukebox();